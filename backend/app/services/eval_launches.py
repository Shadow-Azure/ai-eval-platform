"""M10 (#467): durable asynchronous template-launch jobs.

The synchronous launch held the HTTP request open while it resolved Git
assets, checked image readiness and created the eval run. When that exceeded
the gateway's 60s read timeout the browser saw a 504 even though the work went
on, so the console could not tell "not created" from "created but the response
was lost".

This module keeps the existing prepare/create chain untouched but splits the
launch into two halves:

* :func:`accept_launch` performs only the cheap gates (permission, service
  token caps, template existence/enabled, reporting-target decryptability),
  records an :class:`~app.models.EvalLaunch` row and returns immediately.
* :func:`execute_launch` runs in the background, advances the phase per stage
  and persists the terminal outcome. A replayed idempotency key returns the
  same launch; once the run exists the replay also returns the same run.

``launch_view`` is the read model polled by the step modal. The synchronous
console path remains available for callers that do not opt in with
``Prefer: respond-async``, so existing machine integrations keep their
contract.
"""

from __future__ import annotations

import uuid
from datetime import UTC, datetime, timedelta
from typing import Any

from sqlalchemy import create_engine, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, sessionmaker

from ..config import Settings, get_settings
from ..db import SessionLocal
from ..defaults import DEFAULT_TENANT_ID
from ..models import (
    LAUNCH_PHASE_LABELS,
    EvalLaunch,
    EvalRun,
    EvalTemplate,
    ServiceToken,
)
from . import eval_templates as template_service

TERMINAL_PHASES = frozenset({"done", "failed"})
#: User-visible step order. ``done``/``failed`` are terminal markers, not steps.
STEP_ORDER = ("accepted", "resolving_assets", "checking_images", "creating_run")


class LaunchTimeout(Exception):
    """The background job exceeded ``eval_launch_timeout_seconds``."""


class LaunchStale(Exception):
    """The background job disappeared with its API process."""


def _now(now: datetime | None = None) -> datetime:
    return now or datetime.now(UTC)


def _as_utc(value: datetime | None) -> datetime | None:
    if value is None:
        return None
    return value if value.tzinfo is not None else value.replace(tzinfo=UTC)


def _iso(value: datetime | None) -> str | None:
    value = _as_utc(value)
    return value.isoformat().replace("+00:00", "Z") if value is not None else None


def _session_factory(database_url: str | None) -> tuple[sessionmaker, Any | None]:
    """A session factory bound to the caller's database.

    Production passes the same URL the request session uses; tests pass their
    per-test database because the module-level ``SessionLocal`` points at the
    default test file. A dedicated engine is disposed by the caller.
    """

    if not database_url:
        return SessionLocal, None
    engine = create_engine(database_url, pool_pre_ping=True, future=True)
    factory = sessionmaker(
        bind=engine, autoflush=False, expire_on_commit=False, class_=Session
    )
    return factory, engine


def _key(value: str | None) -> str:
    key = (value or "").strip()
    if not key:
        raise template_service.TemplateInvalid(
            "启动必须提供幂等键", field="idempotency_key"
        )
    return key[:128]


def _run_for_key(
    session: Session, *, created_by: str, idempotency_key: str
) -> EvalRun | None:
    return session.scalar(
        select(EvalRun).where(
            EvalRun.tenant_id == str(DEFAULT_TENANT_ID),
            EvalRun.created_by == created_by[:128],
            EvalRun.idempotency_key == idempotency_key[:128],
        )
    )


def _launch_for_key(
    session: Session, *, created_by: str, idempotency_key: str
) -> EvalLaunch | None:
    return session.scalar(
        select(EvalLaunch).where(
            EvalLaunch.tenant_id == str(DEFAULT_TENANT_ID),
            EvalLaunch.created_by == created_by[:128],
            EvalLaunch.idempotency_key == idempotency_key[:128],
        )
    )


def get_launch_by_key(
    session: Session, *, created_by: str, idempotency_key: str
) -> EvalLaunch | None:
    """Public replay lookup used by the synchronous compatibility path."""

    return _launch_for_key(
        session, created_by=created_by, idempotency_key=idempotency_key
    )


def get_launch(session: Session, launch_id: str) -> EvalLaunch | None:
    """Tenant-scoped launch lookup for the progress read endpoint."""

    launch = session.get(EvalLaunch, launch_id)
    if launch is None or launch.tenant_id != str(DEFAULT_TENANT_ID):
        return None
    return launch


def finish_from_run(
    session: Session,
    launch: EvalLaunch,
    run: EvalRun,
    meta: dict | None = None,
    *,
    settings: Settings | None = None,
    now: datetime | None = None,
) -> None:
    """Reconcile an existing launch row with a run created by the sync path.

    A client that first asked asynchronously and then retried synchronously
    with the same key should still see a terminal launch on the next async
    replay; otherwise the old failed/accepted row would hide the run.
    """

    _finish(
        session,
        launch,
        run,
        meta
        or {
            "asset": template_service.run_asset_identity(session, run),
            "warnings": [],
        },
        settings=settings or get_settings(),
        now=now,
    )


def accept_launch(
    session: Session,
    template_id: str,
    *,
    idempotency_key: str,
    created_by: str,
    name: str | None = None,
    asset_override: dict | None = None,
    lineage: dict | None = None,
    service_token: ServiceToken | None = None,
    settings: Settings | None = None,
    now: datetime | None = None,
) -> tuple[EvalLaunch, bool]:
    """Fast half of a launch: validate, record the intent, return immediately.

    ``created`` is false for a replay. Reusing a key for another template is a
    409 just like the synchronous path.
    """

    settings = settings or get_settings()
    now = _now(now)
    key = _key(idempotency_key)
    template = template_service.validate_launch_request(
        session,
        template_id,
        asset_override=asset_override,
        service_token=service_token,
        settings=settings,
    )
    existing = _launch_for_key(
        session, created_by=created_by, idempotency_key=key
    )
    if existing is not None:
        if existing.template_id != template.id:
            raise template_service.TemplateConflict(
                "幂等键已用于其他启动请求",
                details={"launch_id": existing.id, "template_id": existing.template_id},
                code="idempotency_conflict",
            )
        return existing, False

    # A mixed client may retry asynchronously after the same key already
    # created a run synchronously (or a previous worker finished just before
    # this request). Return a terminal launch instead of creating a second run.
    run = _run_for_key(session, created_by=created_by, idempotency_key=key)
    if run is not None:
        if run.template_id != template.id:
            raise template_service.TemplateConflict(
                "幂等键已用于其他启动请求",
                details={"run_id": run.id, "template_id": run.template_id},
                code="idempotency_conflict",
            )
        launch = EvalLaunch(
            id=str(uuid.uuid4()),
            tenant_id=str(DEFAULT_TENANT_ID),
            template_id=template.id,
            template_version=int(template.version or 1),
            idempotency_key=key,
            created_by=created_by[:128],
            name=name,
            request_json={
                "name": name,
                "asset_override": asset_override,
                "lineage": lineage,
            },
            phase="done",
            phase_timings_json={},
            run_id=run.id,
            asset_json=template_service.run_asset_identity(session, run) or {},
            finished_at=now,
        )
        session.add(launch)
        session.commit()
        return launch, False

    launch = EvalLaunch(
        id=str(uuid.uuid4()),
        tenant_id=str(DEFAULT_TENANT_ID),
        template_id=template.id,
        template_version=int(template.version or 1),
        idempotency_key=key,
        created_by=created_by[:128],
        name=name,
        request_json={
            "name": name,
            "asset_override": asset_override,
            "lineage": lineage,
        },
        phase="accepted",
        phase_timings_json={"accepted": {"started_at": _iso(now)}},
    )
    session.add(launch)
    try:
        session.commit()
    except IntegrityError as error:
        # Two fast requests raced on the same idempotency key: the unique
        # constraint picks one winner and the loser replays that launch.
        session.rollback()
        existing = _launch_for_key(
            session, created_by=created_by, idempotency_key=key
        )
        if existing is None:
            raise
        if existing.template_id != template.id:
            raise template_service.TemplateConflict(
                "幂等键已用于其他启动请求",
                details={"launch_id": existing.id, "template_id": existing.template_id},
                code="idempotency_conflict",
            ) from error
        return existing, False
    return launch, True


def execute_launch(
    launch_id: str,
    *,
    database_url: str | None = None,
    settings: Settings | None = None,
) -> None:
    """Background executor: run the existing prepare/create chain per phase."""

    settings = settings or get_settings()
    factory, engine = _session_factory(database_url)
    try:
        with factory() as session:
            launch = session.get(EvalLaunch, launch_id)
            if launch is None or launch.phase in TERMINAL_PHASES:
                return
            request = dict(launch.request_json or {})
            template = session.get(EvalTemplate, launch.template_id)
            if template is None:
                _fail(
                    session,
                    launch,
                    template_service.TemplateNotFound("模板不存在或已删除"),
                    settings=settings,
                )
                return
            if int(template.version or 1) != int(launch.template_version or 0):
                # The operator pinned a snapshot of the configuration; do not
                # silently launch an edited template under the old request.
                _fail(
                    session,
                    launch,
                    template_service.TemplateConflict(
                        "模板在启动排队期间已更新，请重新启动",
                        details={
                            "expected_version": launch.template_version,
                            "current_version": template.version,
                        },
                        code="template_version_conflict",
                    ),
                    settings=settings,
                )
                return
            try:
                _advance(session, launch, "resolving_assets", settings=settings)
                run, _created, meta = template_service.launch_template(
                    session,
                    launch.template_id,
                    idempotency_key=launch.idempotency_key,
                    created_by=launch.created_by,
                    name=request.get("name"),
                    asset_override=request.get("asset_override"),
                    lineage=request.get("lineage"),
                    # Caps were enforced by ``accept_launch`` before the fast
                    # 202; re-running them against a token row that may have
                    # been revoked meanwhile would make a lost response
                    # unrecoverable.
                    service_token=None,
                    phase_callback=lambda phase: _advance(
                        session, launch, phase, settings=settings
                    ),
                    recheck_images=False,
                    settings=settings,
                )
                _finish(session, launch, run, meta, settings=settings)
            except Exception as error:  # noqa: BLE001 - persisted, never exposed raw
                _fail(session, launch, error, settings=settings)
    finally:
        if engine is not None:
            engine.dispose()


def _advance(
    session: Session,
    launch: EvalLaunch,
    phase: str,
    *,
    settings: Settings,
    now: datetime | None = None,
) -> None:
    now = _now(now)
    created = _as_utc(launch.created_at)
    if created is not None and (
        now - created
    ).total_seconds() > settings.eval_launch_timeout_seconds:
        raise LaunchTimeout(
            f"启动超过 {settings.eval_launch_timeout_seconds} 秒仍未完成，请重试"
        )
    _close_phase(launch, now)
    launch.phase = phase
    timings = dict(launch.phase_timings_json or {})
    timings.setdefault(phase, {"started_at": _iso(now)})
    launch.phase_timings_json = timings
    session.commit()


def _close_phase(launch: EvalLaunch, now: datetime) -> None:
    if launch.phase not in STEP_ORDER:
        return
    timings = dict(launch.phase_timings_json or {})
    phase = timings.get(launch.phase) or {}
    if phase.get("started_at") and not phase.get("finished_at"):
        phase = {**phase, "finished_at": _iso(now)}
        timings[launch.phase] = phase
        launch.phase_timings_json = timings


def _finish(
    session: Session,
    launch: EvalLaunch,
    run: EvalRun,
    meta: dict,
    *,
    settings: Settings,
    now: datetime | None = None,
) -> None:
    now = _now(now)
    _close_phase(launch, now)
    launch.phase = "done"
    launch.run_id = run.id
    launch.asset_json = dict(meta.get("asset") or {})
    launch.warnings_json = list(meta.get("warnings") or [])
    launch.finished_at = now
    session.commit()


def _fail(
    session: Session,
    launch: EvalLaunch,
    error: Exception,
    *,
    settings: Settings,
    now: datetime | None = None,
) -> None:
    # An exception may have left the transaction open; start from a clean
    # snapshot before recording the terminal state.
    launch_id = launch.id
    session.rollback()
    launch = session.get(EvalLaunch, launch_id) or launch
    run = _run_for_key(
        session,
        created_by=launch.created_by,
        idempotency_key=launch.idempotency_key,
    )
    if run is not None:
        # The run was committed just before an unrelated failure (for example
        # the final launch-row update): the launch is successful, not failed.
        _finish(
            session,
            launch,
            run,
            {
                "asset": template_service.run_asset_identity(session, run),
                "warnings": [],
            },
            settings=settings,
            now=now,
        )
        return
    _mark_failed(launch, error, now=now)
    session.commit()


def _mark_failed(
    launch: EvalLaunch,
    error: Exception,
    *,
    now: datetime | None = None,
) -> None:
    now = _now(now)
    code, message, details, retryable = _error_info(error, phase=launch.phase)
    details = dict(details)
    details.setdefault("phase", launch.phase if launch.phase in STEP_ORDER else "accepted")
    _close_phase(launch, now)
    launch.phase = "failed"
    launch.error_code = code
    launch.error_message = message
    launch.error_details_json = details
    launch.retryable = retryable
    launch.finished_at = now


def _error_info(
    error: Exception, *, phase: str
) -> tuple[str, str, dict, bool]:
    if isinstance(error, LaunchTimeout):
        return "launch_timeout", str(error), {}, True
    if isinstance(error, LaunchStale):
        return "launch_worker_lost", str(error), {}, True
    if isinstance(error, template_service.TemplateError):
        code = str(error.code or "template_launch_blocked")
        status = int(getattr(error, "status", 422) or 422)
        details = dict(error.details or {})
        retryable = status == 503 or code in {
            "image_not_ready",
            "image_prep_unavailable",
            "template_version_conflict",
        }
        if code == "idempotency_conflict":
            retryable = False
        return code, str(error), details, retryable
    lowered = str(error).lower()
    if isinstance(error, (TimeoutError, OSError)) or "timeout" in lowered:
        code = (
            "asset_scan_timeout"
            if phase == "resolving_assets"
            else "image_check_timeout"
            if phase == "checking_images"
            else "launch_worker_failed"
        )
        return code, "启动阶段超时，请重试", {"error_type": type(error).__name__}, True
    # Never echo arbitrary exception text: it may contain repository URLs or
    # credential fragments. The type is enough for an operator to correlate.
    return (
        "launch_worker_failed",
        "启动后台任务异常，请重试",
        {"error_type": type(error).__name__},
        True,
    )


def fail_stale_launches(
    session: Session,
    *,
    now: datetime | None = None,
    stale_seconds: int | None = None,
    settings: Settings | None = None,
) -> int:
    """Recover launches whose background task vanished with its process.

    Called by the worker loop. It never retries automatically (that could
    duplicate side effects); it records a retryable failure so the console can
    offer "重试" and the user keeps control.
    """

    settings = settings or get_settings()
    now = _now(now)
    cutoff = now - timedelta(
        seconds=stale_seconds
        if stale_seconds is not None
        else settings.eval_launch_stale_seconds
    )
    ids = list(
        session.scalars(
            select(EvalLaunch.id).where(
                EvalLaunch.phase.notin_(tuple(TERMINAL_PHASES)),
                EvalLaunch.updated_at < cutoff,
            )
        )
    )
    for launch_id in ids:
        launch = session.get(EvalLaunch, launch_id)
        if launch is None or launch.phase in TERMINAL_PHASES:
            continue
        run = _run_for_key(
            session,
            created_by=launch.created_by,
            idempotency_key=launch.idempotency_key,
        )
        if run is not None:
            _finish(
                session,
                launch,
                run,
                {
                    "asset": template_service.run_asset_identity(session, run),
                    "warnings": [],
                },
                settings=settings,
                now=now,
            )
        else:
            _mark_failed(
                launch,
                LaunchStale("启动后台任务已中断，请重试"),
                now=now,
            )
            session.commit()
    return len(ids)


def launch_view(
    session: Session,
    launch: EvalLaunch,
    *,
    now: datetime | None = None,
) -> dict:
    """JSON-safe progress payload for ``GET /api/v1/eval-launches/{id}``."""

    now = _now(now)
    phase = launch.phase if launch.phase in STEP_ORDER else launch.phase
    terminal = phase in TERMINAL_PHASES
    failed_phase = "accepted"
    if phase == "failed":
        failed_phase = str(
            (launch.error_details_json or {}).get("phase") or "accepted"
        )
        if failed_phase not in STEP_ORDER:
            failed_phase = "accepted"
    current_index = (
        STEP_ORDER.index(phase) if phase in STEP_ORDER else len(STEP_ORDER) - 1
    )
    failed_index = (
        STEP_ORDER.index(failed_phase) if phase == "failed" else current_index
    )
    timings = dict(launch.phase_timings_json or {})
    phases: list[dict] = []
    for index, key in enumerate(STEP_ORDER):
        if phase == "done":
            status = "done"
        elif phase == "failed":
            status = (
                "done"
                if index < failed_index
                else "failed"
                if index == failed_index
                else "pending"
            )
        elif index < current_index:
            status = "done"
        elif index == current_index:
            status = "running"
        else:
            status = "pending"
        timing = timings.get(key) or {}
        started = _as_utc(_parse_iso(timing.get("started_at")))
        finished = _as_utc(_parse_iso(timing.get("finished_at")))
        duration = None
        if started is not None:
            end = finished or (now if status in ("running", "failed") else None)
            if end is not None:
                duration = max(0.0, round((end - started).total_seconds(), 1))
        phases.append(
            {
                "key": key,
                "label": LAUNCH_PHASE_LABELS[key],
                "status": status,
                "started_at": _iso(started),
                "finished_at": _iso(finished),
                "duration_seconds": duration,
            }
        )
    if phase == "done":
        percent = 100
    elif phase == "failed":
        percent = min(99, round(failed_index / len(STEP_ORDER) * 100))
    else:
        percent = min(96, round((current_index + 0.5) / len(STEP_ORDER) * 100))
    created = _as_utc(launch.created_at)
    end = _as_utc(launch.finished_at) or now
    elapsed = (
        max(0.0, round((end - created).total_seconds(), 1))
        if created is not None
        else 0.0
    )
    payload: dict[str, Any] = {
        "launch_id": launch.id,
        "template_id": launch.template_id,
        "template_version": launch.template_version,
        "name": launch.name,
        "created_by": launch.created_by,
        "phase": phase,
        "status": phase,
        "terminal": terminal,
        "created": True,
        "elapsed_seconds": elapsed,
        "progress_percent": percent,
        "phases": phases,
        "error": None,
        "run_id": launch.run_id,
        "status_url": f"/api/v1/eval-runs/{launch.run_id}/status"
        if launch.run_id
        else None,
        "result_url": f"/api/v1/eval-runs/{launch.run_id}/results"
        if launch.run_id
        else None,
        "progress_url": f"/api/v1/eval-launches/{launch.id}",
        "created_at": _iso(created),
        "updated_at": _iso(launch.updated_at),
        "finished_at": _iso(launch.finished_at),
    }
    if phase == "failed":
        payload["error"] = {
            "code": launch.error_code or "launch_worker_failed",
            "message": launch.error_message or "启动失败",
            "retryable": bool(launch.retryable),
            "details": dict(launch.error_details_json or {}),
        }
    if phase == "done":
        if launch.asset_json:
            payload["asset"] = dict(launch.asset_json)
        if launch.warnings_json:
            payload["warnings"] = list(launch.warnings_json)
    # ``session`` is accepted for symmetry with the other read models and so a
    # future enrichment does not change the call signature.
    return payload


def _parse_iso(value: Any) -> datetime | None:
    if not isinstance(value, str) or not value:
        return None
    text = value.replace("Z", "+00:00")
    try:
        return datetime.fromisoformat(text)
    except ValueError:
        return None
