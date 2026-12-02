"""Synthetic evaluation console API (M2-05, design 04 §2 Eval rows).

Minimal CRUD surface: create (idempotent), list, detail, event cursor and
cancel. All errors use the shared {"error": {code, ...}} envelope.
"""

from __future__ import annotations

import json
import time
import uuid
from collections.abc import Iterator
from datetime import UTC, datetime
from decimal import Decimal
from typing import Annotated, Literal
from urllib.parse import urlparse

from fastapi import APIRouter, Depends, Header, HTTPException, Query, Request, Response
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field, field_validator, model_validator
from sqlalchemy.orm import Session, sessionmaker

from ..agent_timeout import MAX_AGENT_TIMEOUT_SECONDS, MIN_AGENT_TIMEOUT_SECONDS
from ..config import Settings, get_settings
from ..db import get_session
from ..models import EVAL_RUN_STATUSES, ModelConfig
from ..services import agent_assets as asset_service
from ..services import budget as budget_service
from ..services import eval_templates as template_service
from ..services import evaluations as evaluation_service
from ..services import identity
from ..services import preflight as preflight_service
from ..services import preparations as preparation_service
from ..services.model_limits import resolve_model_budget
from .dependencies import require_admin, require_session
from .errors import error_detail

router = APIRouter(tags=["evaluations"])


def _asset_http_error(error: Exception) -> HTTPException:
    if isinstance(error, asset_service.AgentAssetError):
        details: dict = {}
        if error.field:
            details["fields"] = {error.field: "invalid"}
        if error.details:
            details["context"] = error.details
        return HTTPException(
            status_code=error.status,
            detail=error_detail(error.code, str(error), details=details or None),
        )
    status = getattr(error, "status", None) or 422
    if status in (401, 403):
        status = 422
    return HTTPException(
        status_code=status,
        detail=error_detail(getattr(error, "code", "asset_resolve_failed"), str(error)),
    )


def _resolve_asset_snapshot(
    session: Session,
    *,
    asset_snapshot_id: str | None,
    asset_source_id: str | None,
    requested_ref: str | None,
    asset_paths: list[str] | None,
    asset_types: dict[str, str] | None,
    runtime_key: str,
    created_by: str,
    settings: Settings,
):
    """Return ``(snapshot, frozen_json)``; resolve a source when needed."""

    if asset_snapshot_id:
        try:
            snapshot = asset_service.get_snapshot(session, asset_snapshot_id)
        except asset_service.AgentAssetError as error:
            raise _asset_http_error(error) from error
        assets = asset_service.snapshot_assets(session, snapshot.id)
        return snapshot, asset_service.asset_snapshot_json(snapshot, assets)
    if asset_source_id and asset_paths:
        try:
            snapshot, assets, _created = asset_service.resolve_assets(
                session,
                source_id=asset_source_id,
                requested_ref=requested_ref,
                paths=asset_paths,
                types=asset_types or {},
                runtime_key=runtime_key,
                created_by=created_by,
                settings=settings,
            )
        except Exception as error:  # AgentAssetError | GitClientError
            raise _asset_http_error(error) from error
        return snapshot, asset_service.asset_snapshot_json(snapshot, assets)
    return None, None


class CaseSelectionRequest(BaseModel):
    """M5-04: all cases, the first N by ordinal, or an explicit case key list."""

    mode: Literal["all", "count", "cases"] = "all"
    count: int | None = Field(default=None, ge=1, le=100000)
    case_keys: list[str] | None = None


class ExecutionPolicyRequest(BaseModel):
    """Advanced execution policy frozen into the preparation snapshot."""

    concurrency: int | None = Field(default=None, ge=1, le=256)
    case_timeout_seconds: int | None = Field(default=None, ge=1, le=604800)
    max_attempts: int | None = Field(default=None, ge=1, le=10)
    model_budget_cny: float | None = Field(default=None, ge=0)
    shard_size: int | None = Field(default=None, ge=1, le=255)


class SelfEvolutionConfig(BaseModel):
    """M9 (#263): optional harness-evolution bad-case reporting target.

    ``enabled`` requires all three fields; disabled rejects any of them so a
    stale wizard form cannot leave a half-configured target behind. The token
    is encrypted onto the preparation/run rows and never appears in any
    response, log or snapshot.
    """

    enabled: bool = False
    base_url: str | None = Field(default=None, max_length=512)
    workspace_id: str | None = Field(
        default=None, min_length=1, max_length=64, pattern=r"^[A-Za-z0-9][A-Za-z0-9._-]+$"
    )
    token: str | None = Field(
        default=None, min_length=5, max_length=256, pattern=r"^whk_[A-Za-z0-9_-]+$"
    )

    @field_validator("base_url")
    @classmethod
    def _validate_base_url(cls, value: str | None) -> str | None:
        if value is None or not value.strip():
            return value
        candidate = value.strip()
        parsed = urlparse(candidate)
        if parsed.scheme not in ("http", "https") or not parsed.hostname:
            raise ValueError("self_evolution.base_url 必须是 http(s) 地址")
        return candidate

    @model_validator(mode="after")
    def _check_enabled_fields(self) -> SelfEvolutionConfig:
        fields = (self.base_url, self.workspace_id, self.token)
        if self.enabled:
            if any(not (value or "").strip() for value in fields):
                raise ValueError(
                    "self_evolution.enabled=true 时 base_url/workspace_id/token 均必填"
                )
        elif any((value or "").strip() for value in fields):
            raise ValueError("self_evolution.enabled=false 时 base_url/workspace_id/token 必须为空")
        return self


class PrepareRequest(BaseModel):
    dataset_version_id: str = Field(min_length=1, max_length=36)
    model_config_id: str = Field(min_length=1, max_length=36)
    model_name: str | None = Field(default=None, max_length=200)
    runtime_key: str = Field(default="claude-code", max_length=64)
    runtime_version: str | None = Field(default=None, max_length=64)
    resource_pool_id: str = Field(min_length=1, max_length=36)
    requested_concurrency: int = Field(default=1, ge=1, le=256)
    scoring_image_digest: str | None = Field(default=None, max_length=128)
    execution_image_digest: str | None = Field(default=None, max_length=128)
    assets_resolved: bool = True
    # M5-01: Prepare is a read-only check. The wizard resolves a snapshot via
    # the administrator-only /agent-assets/resolve endpoint first, then passes
    # only this id here; no source/ref/path is resolved from this endpoint.
    asset_snapshot_id: str | None = Field(default=None, max_length=36)
    # M5-04: case subset, execution policy and planning budget are frozen with
    # the preparation snapshot. Create then only sends the preparation id.
    case_selection: CaseSelectionRequest | None = None
    execution: ExecutionPolicyRequest | None = None
    model_budget_cny: float | None = Field(default=None, ge=0)
    shard_size: int | None = Field(default=None, ge=1, le=255)
    # M8-07: optional instructions appended to every case problem statement.
    prompt_suffix: str | None = Field(default=None, max_length=4000)
    # M8-31: optional Claude Code agentic turn cap; empty keeps the 200 default.
    max_turns: int | None = Field(default=None, ge=1, le=1000)
    # M8-32: optional Agent wall-clock override; empty inherits the dataset.
    agent_timeout_seconds: int | None = Field(
        default=None, ge=MIN_AGENT_TIMEOUT_SECONDS, le=MAX_AGENT_TIMEOUT_SECONDS
    )
    # M9 (#263): optional self-evolution reporting target frozen with the
    # snapshot; the workspace token is stored encrypted, never echoed.
    self_evolution: SelfEvolutionConfig | None = None


class CreateEvaluationRequest(BaseModel):
    name: str | None = Field(default=None, max_length=200)
    case_keys: list[str] | None = None
    # GitHub allows at most 256 jobs per workflow run; the prepare job plus one
    # matrix job per case must fit, so the shard cap is 255 (design 06 §3.1).
    shard_size: int | None = Field(default=None, ge=1, le=255)
    # M4-01: per-evaluation hard cap for simultaneously running cases.
    requested_concurrency: int | None = Field(default=None, ge=1, le=256)
    idempotency_key: str | None = Field(default=None, max_length=128)
    # M5-04: create from a server-rendered preparation snapshot. The client
    # sends it in the Idempotency-Key header, so a network retry is safe.
    preparation_id: str | None = Field(default=None, max_length=36)
    case_timeout_seconds: int | None = Field(default=None, ge=1)
    max_attempts: int | None = Field(default=None, ge=1)
    # M3-02: optional model binding so the runner can obtain a short-lived
    # gateway token from the shard manifest.
    model_config_id: str | None = Field(default=None, max_length=36)
    model_name: str | None = Field(default=None, max_length=200)
    model_budget_cny: float | None = Field(default=None, ge=0)
    # M3-04: real evaluation from an immutable dataset version.
    dataset_version_id: str | None = Field(default=None, max_length=36)
    runtime_key: str | None = Field(default=None, max_length=64)
    runtime_version: str | None = Field(default=None, max_length=64)
    resource_pool_id: str | None = Field(default=None, max_length=36)
    scoring_image_digest: str | None = Field(default=None, max_length=128)
    execution_image_digest: str | None = Field(default=None, max_length=128)
    assets_resolved: bool = True
    # M5-01: the wizard resolves a snapshot before creating the run; a source
    # + selection may still be sent so the server can freeze it itself.
    asset_snapshot_id: str | None = Field(default=None, max_length=36)
    asset_source_id: str | None = Field(default=None, max_length=36)
    requested_ref: str | None = Field(default=None, max_length=200)
    asset_paths: list[str] | None = None
    asset_types: dict[str, str] = Field(default_factory=dict)
    # M8-07: optional instructions appended to every case problem statement.
    prompt_suffix: str | None = Field(default=None, max_length=4000)
    # M8-31: optional Claude Code agentic turn cap; empty keeps the 200 default.
    max_turns: int | None = Field(default=None, ge=1, le=1000)
    # M8-32: optional Agent wall-clock override; empty inherits the dataset.
    agent_timeout_seconds: int | None = Field(
        default=None, ge=MIN_AGENT_TIMEOUT_SECONDS, le=MAX_AGENT_TIMEOUT_SECONDS
    )


class ResumeBudgetRequest(BaseModel):
    """M4-05: confirm adding budget to a paused evaluation."""

    additional_budget_cny: Decimal = Field(gt=0, max_digits=12, decimal_places=6)
    # The version the operator saw in the confirmation dialog; a stale value
    # is rejected so a double click/parallel request cannot add budget twice.
    budget_version: int = Field(ge=1)


@router.post("/api/v1/evaluations/prepare")
def prepare_evaluation(
    payload: PrepareRequest,
    session: Session = Depends(get_session),
    context: identity.AuthContext = Depends(require_session),
) -> dict:
    """Freeze a launch configuration into a short-lived preparation snapshot.

    Still side-effect free with respect to runs/cloud instances: it resolves
    the case subset, commit, credential and capacity, then stores a TTL-bound
    snapshot the confirmation step can show and the create call can consume.
    """

    execution = payload.execution
    execution_payload = {
        # ``requested_concurrency`` stays for older clients; an execution
        # policy, when present, wins.
        "concurrency": (
            execution.concurrency
            if execution is not None and execution.concurrency is not None
            else payload.requested_concurrency
        ),
        "case_timeout_seconds": execution.case_timeout_seconds if execution else None,
        "max_attempts": execution.max_attempts if execution else None,
        "model_budget_cny": (
            execution.model_budget_cny
            if execution is not None and execution.model_budget_cny is not None
            else payload.model_budget_cny
        ),
        "shard_size": (
            execution.shard_size
            if execution is not None and execution.shard_size is not None
            else payload.shard_size
        ),
        "execution_image_digest": payload.execution_image_digest,
        "scoring_image_digest": payload.scoring_image_digest,
    }
    result = preparation_service.build_preparation(
        session,
        dataset_version_id=payload.dataset_version_id,
        model_config_id=payload.model_config_id,
        model_name=payload.model_name,
        runtime_key=payload.runtime_key,
        runtime_version=payload.runtime_version,
        resource_pool_id=payload.resource_pool_id,
        asset_snapshot_id=payload.asset_snapshot_id,
        case_selection=(
            payload.case_selection.model_dump() if payload.case_selection is not None else None
        ),
        execution=execution_payload,
        assets_resolved=payload.assets_resolved,
        created_by=context.user.email,
        prompt_suffix=payload.prompt_suffix,
        max_turns=payload.max_turns,
        agent_timeout_seconds=payload.agent_timeout_seconds,
        self_evolution=(
            payload.self_evolution.model_dump() if payload.self_evolution is not None else None
        ),
    )
    return {"status": "ok", **result}


CAPACITY_FIELDS = (
    "requested_concurrency",
    "case_timeout_seconds",
    "max_attempts",
    "shard_size",
)


def _preparation_http_error(error: preparation_service.PreparationError) -> HTTPException:
    details = dict(error.details or {})
    if isinstance(error, preparation_service.PreparationBlocked):
        # The wizard maps capacity/timeout/retry violations to field errors and
        # everything else to the blocking-check panel (design 04 §3.2).
        capacity_blocked = any(
            blocker.get("code") == "capacity_invalid"
            or blocker.get("field") in CAPACITY_FIELDS
            for blocker in error.blockers
        )
        code = "capacity_invalid" if capacity_blocked else "preparation_blocked"
        fields = {
            blocker["field"]: "invalid"
            for blocker in error.blockers
            if blocker.get("field")
        }
        details["blockers"] = error.blockers
        if fields:
            details["fields"] = fields
        return HTTPException(
            status_code=422,
            detail=error_detail(code, "启动前一致性检查未通过", details=details),
        )
    if isinstance(error, preparation_service.ConfigurationChanged):
        details["changed"] = error.changed
    return HTTPException(
        status_code=error.status,
        detail=error_detail(error.code, str(error), details=details or None),
    )


@router.post("/api/v1/evaluations")
def create_evaluation(
    payload: CreateEvaluationRequest,
    response: Response,
    idempotency_header: Annotated[str | None, Header(alias="Idempotency-Key")] = None,
    session: Session = Depends(get_session),
    context: identity.AuthContext = Depends(require_admin),
) -> dict:
    settings = get_settings()
    idempotency_key = (idempotency_header or payload.idempotency_key or "").strip() or None
    if payload.preparation_id:
        if idempotency_key is None:
            raise HTTPException(
                status_code=422,
                detail=error_detail(
                    "idempotency_key_required",
                    "从准备快照创建评测必须提供 Idempotency-Key 请求头",
                ),
            )
        try:
            run, created = preparation_service.consume_preparation(
                session,
                preparation_id=payload.preparation_id,
                idempotency_key=idempotency_key,
                created_by=context.user.email,
                name=payload.name,
                settings=settings,
            )
        except preparation_service.PreparationError as error:
            raise _preparation_http_error(error) from error
        response.status_code = 201 if created else 200
        return _run_body(evaluation_service.evaluation_summary(run), created)
    if idempotency_key is None:
        idempotency_key = str(uuid.uuid4())
    requested_concurrency = (
        payload.requested_concurrency
        if payload.requested_concurrency is not None
        else settings.eval_default_requested_concurrency
    )
    scoring_image_digest = payload.scoring_image_digest
    execution_image_digest = payload.execution_image_digest
    snapshot, frozen_assets = _resolve_asset_snapshot(
        session,
        asset_snapshot_id=payload.asset_snapshot_id,
        asset_source_id=payload.asset_source_id,
        requested_ref=payload.requested_ref,
        asset_paths=payload.asset_paths,
        asset_types=payload.asset_types,
        runtime_key=payload.runtime_key or "claude-code",
        created_by=context.user.email,
        settings=settings,
    )
    asset_snapshot_id = snapshot.id if snapshot is not None else None
    if payload.dataset_version_id:
        if not (payload.model_config_id and payload.resource_pool_id):
            raise HTTPException(
                status_code=422,
                detail=error_detail(
                    "evaluation_invalid",
                    "真实评测必须指定模型配置与资源池",
                    details={"fields": {"model_config_id": "required", "resource_pool_id": "required"}},
                ),
            )
        check = preflight_service.check_preparation(
            session,
            dataset_version_id=payload.dataset_version_id,
            model_config_id=payload.model_config_id,
            model_name=payload.model_name,
            runtime_key=payload.runtime_key or "claude-code",
            runtime_version=payload.runtime_version,
            resource_pool_id=payload.resource_pool_id,
            requested_concurrency=requested_concurrency,
            scoring_image_digest=payload.scoring_image_digest,
            execution_image_digest=payload.execution_image_digest,
            assets_resolved=payload.assets_resolved,
            asset_snapshot_id=asset_snapshot_id,
            case_timeout_seconds=payload.case_timeout_seconds,
            max_attempts=payload.max_attempts,
            model_budget_cny=payload.model_budget_cny,
        )
        if check.blockers:
            raise HTTPException(
                status_code=422,
                detail=error_detail(
                    "preparation_blocked",
                    "启动前一致性检查未通过",
                    details={"blockers": check.payload()["blockers"], "warnings": check.payload()["warnings"]},
                ),
            )
        # M5-07: freeze the digests resolved from request, dataset version or
        # platform defaults, not just the raw request payload.
        scoring_image_digest = check.scoring_image_digest
        execution_image_digest = check.execution_image_digest
    else:
        if not payload.case_keys:
            raise HTTPException(
                status_code=422,
                detail=error_detail("evaluation_invalid", "合成评测必须提供 case_keys"),
            )
    model_config = (
        session.get(ModelConfig, payload.model_config_id)
        if payload.model_config_id
        else None
    )
    try:
        run, created = evaluation_service.create_synthetic_evaluation(
            session,
            name=payload.name or ("合成评测" if not payload.dataset_version_id else ""),
            case_keys=payload.case_keys or [],
            selected_case_keys=(payload.case_keys if payload.dataset_version_id else None),
            shard_size=payload.shard_size,
            requested_concurrency=requested_concurrency,
            case_timeout_seconds=payload.case_timeout_seconds,
            max_attempts=payload.max_attempts,
            idempotency_key=idempotency_key,
            created_by=context.user.email,
            model_config_id=payload.model_config_id,
            model_name=payload.model_name,
            model_limits_json=resolve_model_budget(model_config),
            model_budget_cny=payload.model_budget_cny,
            dataset_version_id=payload.dataset_version_id,
            runtime_key=payload.runtime_key,
            runtime_version=payload.runtime_version,
            resource_pool_id=payload.resource_pool_id,
            scoring_image_digest=scoring_image_digest,
            execution_image_digest=execution_image_digest,
            asset_snapshot_id=asset_snapshot_id,
            asset_snapshot_json=frozen_assets,
            consistency_json=check.payload() if payload.dataset_version_id else {},
            prompt_suffix=payload.prompt_suffix,
            max_turns=payload.max_turns,
            agent_timeout_seconds=payload.agent_timeout_seconds,
            settings=settings,
        )
    except evaluation_service.EvaluationInvalid as exc:
        raise HTTPException(
            status_code=422,
            detail=error_detail(
                "evaluation_invalid",
                str(exc),
                details={"fields": {exc.field: "invalid"}} if exc.field else None,
            ),
        ) from exc
    # Idempotent replay of an existing run answers 200, fresh creation 201.
    response.status_code = 201 if created else 200
    return _run_body(evaluation_service.evaluation_summary(run), created)


@router.get("/api/v1/evaluations")
def list_evaluations(
    limit: Annotated[int | None, Query(ge=1, le=200)] = None,
    offset: Annotated[int, Query(ge=0)] = 0,
    q: Annotated[str | None, Query(max_length=200)] = None,
    status: Annotated[str | None, Query(max_length=32)] = None,
    dataset_id: Annotated[str | None, Query(max_length=36)] = None,
    template_id: Annotated[str | None, Query(max_length=36)] = None,
    session: Session = Depends(get_session),
) -> dict:
    """M5-16: the list page filters and aggregates on the server.

    ``q`` matches run name/runtime/model and the dataset name/version;
    ``status`` is an exact run-status enum value (partial included).
    M10 (#394): ``template_id`` narrows the same read model to one template's
    launch history; an unknown template is a 404 rather than an empty page.
    """

    if template_id is not None:
        try:
            template_service.get_template(session, template_id)
        except template_service.TemplateNotFound as exc:
            raise HTTPException(
                status_code=404,
                detail=error_detail("template_not_found", "评测模板不存在"),
            ) from exc

    # The general list keeps its historical 50-row default; template history
    # is a paginated modal whose contract defaults to 10 rows.
    effective_limit = limit if limit is not None else (10 if template_id else 50)

    if status is not None and status not in EVAL_RUN_STATUSES:
        raise HTTPException(
            status_code=422,
            detail=error_detail(
                "evaluation_invalid",
                f"未知评测状态：{status}",
                details={"fields": {"status": "invalid"}},
            ),
        )
    rows, total = evaluation_service.list_evaluations(
        session,
        limit=effective_limit,
        offset=offset,
        search=q,
        status=status,
        dataset_id=dataset_id,
        template_id=template_id,
    )
    totals = evaluation_service.evaluation_case_totals(session, [row[0].id for row in rows])
    # M10 (#410): resolve each visible run's source template in one batched
    # query so the list can label template-launched runs without N+1 reads.
    templates = template_service.template_briefs(
        session, [row[0].template_id for row in rows]
    )
    now = datetime.now(UTC)
    items = []
    for run, dataset_name, dataset_version in rows:
        totals_for_run = totals.get(run.id, evaluation_service.EvaluationCaseTotals())
        summary = evaluation_service.evaluation_summary(
            run,
            dataset_name=dataset_name,
            dataset_version=dataset_version,
            resolved_count=totals_for_run.resolved,
            scored_count=totals_for_run.scored,
            valid_resolved_count=totals_for_run.valid_resolved,
            valid_case_count=totals_for_run.execution_succeeded,
            execution_failed_count=totals_for_run.execution_failed,
            now=now,
        )
        summary["template"] = templates.get(run.template_id) if run.template_id else None
        items.append(summary)
    response = {
        "status": "ok",
        "total": total,
        "items": items,
        "stats": evaluation_service.evaluation_list_stats(
            session,
            search=q,
            status=status,
            dataset_id=dataset_id,
            template_id=template_id,
        ),
        "limit": effective_limit,
        "offset": offset,
    }
    if template_id is not None:
        # The history modal needs every status count even while one status is
        # selected; one grouped query beats one list request per status.
        response["status_counts"] = evaluation_service.evaluation_status_counts(
            session, search=q, dataset_id=dataset_id, template_id=template_id
        )
    return response


@router.get("/api/v1/evaluations/{run_id}")
def get_evaluation(run_id: str, session: Session = Depends(get_session)) -> dict:
    try:
        run = evaluation_service.get_evaluation(session, run_id)
    except evaluation_service.EvaluationNotFound as exc:
        raise HTTPException(
            status_code=404,
            detail=error_detail("evaluation_not_found", "评测不存在"),
        ) from exc
    return evaluation_service.evaluation_detail(session, run)


@router.get("/api/v1/evaluations/{run_id}/events")
def list_evaluation_events(
    run_id: str,
    after_id: Annotated[int | None, Query(ge=0)] = None,
    before_id: Annotated[int | None, Query(ge=0)] = None,
    limit: Annotated[int, Query(ge=1, le=200)] = 50,
    session: Session = Depends(get_session),
) -> dict:
    try:
        evaluation_service.get_evaluation(session, run_id)
    except evaluation_service.EvaluationNotFound as exc:
        raise HTTPException(
            status_code=404,
            detail=error_detail("evaluation_not_found", "评测不存在"),
        ) from exc
    items, next_cursor, has_more, direction = evaluation_service.list_events(
        session,
        run_id,
        after_id=after_id,
        before_id=before_id,
        limit=limit,
    )
    return {
        "status": "ok",
        "items": items,
        "next_cursor": next_cursor,
        "has_more": has_more,
        "direction": direction,
    }


@router.get("/api/v1/evaluations/{run_id}/events/stream")
def stream_evaluation_events(
    run_id: str,
    request: Request,
    after_id: Annotated[int | None, Query(ge=0)] = None,
    session: Session = Depends(get_session),
):
    """SSE change feed (M3-04, design 04 §6).

    The browser first fetches the DB snapshot + cursor via ``/events`` and then
    connects here with ``Last-Event-ID`` (or ``after_id``). The server replays
    from the DB; a terminal run ends the stream after its final event.
    """

    try:
        evaluation_service.get_evaluation(session, run_id)
    except evaluation_service.EvaluationNotFound as exc:
        raise HTTPException(
            status_code=404,
            detail=error_detail("evaluation_not_found", "评测不存在"),
        ) from exc
    header_cursor = request.headers.get("last-event-id")
    try:
        cursor = after_id if after_id is not None else int(header_cursor or 0)
    except ValueError as exc:
        raise HTTPException(
            status_code=400,
            detail=error_detail("invalid_cursor", "Last-Event-ID 不是有效游标"),
        ) from exc

    bind = session.get_bind()
    # A long-lived SSE response must not pin the request-scoped connection for
    # its whole lifetime: every open detail tab would otherwise hold one pool
    # slot until it disconnects, and a handful of viewers can exhaust the
    # QueuePool (making every console request fail with a 500). The generator
    # opens its own short-lived session per poll below.
    session.close()
    stream_factory = sessionmaker(
        bind=bind, autoflush=False, expire_on_commit=False, class_=Session
    )

    def generate() -> Iterator[str]:
        position = cursor
        for _ in range(3600):
            with stream_factory() as stream_session:
                items, _next, _has_more, _direction = evaluation_service.list_events(
                    stream_session, run_id, after_id=position, limit=100
                )
                run = evaluation_service.get_evaluation(stream_session, run_id)
                terminal = run.status in evaluation_service.TERMINAL_RUN_STATUSES
            for item in items:
                position = item["id"]
                yield (
                    f"id: {item['id']}\n"
                    f"event: {item['event_type']}\n"
                    f"data: {json.dumps(item, ensure_ascii=False, default=str)}\n\n"
                )
            if terminal and not items:
                return
            time.sleep(1)

    return StreamingResponse(
        generate(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


@router.post("/api/v1/evaluations/{run_id}/cancel")
def cancel_evaluation(
    run_id: str,
    session: Session = Depends(get_session),
    _context: identity.AuthContext = Depends(require_admin),
) -> dict:
    try:
        run, replayed = evaluation_service.cancel_evaluation(session, run_id=run_id)
    except evaluation_service.EvaluationNotFound as exc:
        raise HTTPException(
            status_code=404,
            detail=error_detail("evaluation_not_found", "评测不存在"),
        ) from exc
    except evaluation_service.EvaluationAlreadyFinal as exc:
        raise HTTPException(
            status_code=409,
            detail=error_detail(
                "evaluation_already_final",
                f"评测已终态（{exc.args[0]}），不能取消",
            ),
        ) from exc
    return _run_body(evaluation_service.evaluation_summary(run), not replayed)


@router.post("/api/v1/evaluations/{run_id}/resume-budget")
def resume_budget(
    run_id: str,
    payload: ResumeBudgetRequest,
    session: Session = Depends(get_session),
    context: identity.AuthContext = Depends(require_admin),
) -> dict:
    """M4-05: add budget to a paused evaluation and re-dispatch unfinished cases."""

    try:
        run, attempts_created = budget_service.resume_budget(
            session,
            run_id=run_id,
            additional_budget_cny=payload.additional_budget_cny,
            expected_budget_version=payload.budget_version,
            actor_user_id=context.user.id,
            settings=get_settings(),
        )
    except evaluation_service.EvaluationNotFound as exc:
        raise HTTPException(
            status_code=404,
            detail=error_detail("evaluation_not_found", "评测不存在"),
        ) from exc
    except budget_service.BudgetPauseInProgress as exc:
        raise HTTPException(
            status_code=409,
            detail=error_detail("budget_pause_in_progress", str(exc)),
        ) from exc
    except budget_service.BudgetVersionConflict as exc:
        raise HTTPException(
            status_code=409,
            detail=error_detail(
                "budget_version_conflict",
                str(exc),
                details={"current_budget_version": exc.current_version},
            ),
        ) from exc
    except budget_service.BudgetNotPaused as exc:
        raise HTTPException(
            status_code=409,
            detail=error_detail(
                "evaluation_not_budget_paused",
                str(exc),
                details={"status": exc.status},
            ),
        ) from exc
    except budget_service.BudgetInvalid as exc:
        raise HTTPException(
            status_code=422,
            detail=error_detail("evaluation_invalid", str(exc)),
        ) from exc
    except evaluation_service.EvaluationInvalid as exc:
        raise HTTPException(
            status_code=422,
            detail=error_detail(
                "evaluation_invalid",
                str(exc),
                details={"fields": {exc.field: "invalid"}} if exc.field else None,
            ),
        ) from exc
    spent = evaluation_service.spent_cny(session, run.id)
    return {
        "resumed": True,
        "attempts_created": attempts_created,
        **evaluation_service.evaluation_summary(run, spent_cny=spent),
    }


def _run_body(summary: dict, created: bool) -> dict:
    return {"created": created, **summary}
