"""M10 (#378): evaluation template management and one-click launch API."""

from __future__ import annotations

import uuid
from typing import Annotated

from fastapi import (
    APIRouter,
    BackgroundTasks,
    Depends,
    Header,
    HTTPException,
    Query,
    Response,
)
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..agent_timeout import MAX_AGENT_TIMEOUT_SECONDS, MIN_AGENT_TIMEOUT_SECONDS
from ..config import Settings, get_settings
from ..db import get_session
from ..defaults import DEFAULT_TENANT_ID
from ..models import EvalLaunch
from ..services import dataset_image_artifacts as artifact_service
from ..services import eval_launches as launch_service
from ..services import eval_templates as template_service
from ..services import identity
from ..services import service_tokens as token_service
from .dependencies import Actor, require_admin, require_session, require_session_or_service
from .errors import error_detail
from .evaluations import CaseSelectionRequest, ExecutionPolicyRequest

router = APIRouter(tags=["eval-templates"])


class TemplateSelfEvolutionRequest(BaseModel):
    """M8 (#382): template-level bad-case reporting target.

    Field-level rules are validated in the template service so every failure
    maps to the same ``template_invalid`` envelope with
    ``details.fields.self_evolution = "invalid"`` as the rest of the launch
    selection. On update, ``token`` is optional: an omitted value keeps the
    stored ciphertext, while disabling clears it.
    """

    enabled: bool = False
    base_url: str | None = None
    workspace_id: str | None = None
    token: str | None = None


class TemplateCreateRequest(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    description: str | None = Field(default=None, max_length=1000)
    dataset_version_id: str = Field(min_length=1, max_length=36)
    runtime_key: str = Field(default="claude-code", max_length=64)
    runtime_version: str | None = Field(default=None, max_length=64)
    asset_source_id: str | None = Field(default=None, max_length=36)
    asset_ref: str | None = Field(default=None, max_length=200)
    asset_paths: list[str] | None = None
    asset_types: dict[str, str] = Field(default_factory=dict)
    model_config_id: str = Field(min_length=1, max_length=36)
    model_name: str | None = Field(default=None, max_length=200)
    resource_pool_id: str = Field(min_length=1, max_length=36)
    case_selection: CaseSelectionRequest | None = None
    execution: ExecutionPolicyRequest | None = None
    prompt_suffix: str | None = Field(default=None, max_length=4000)
    max_turns: int | None = Field(default=None, ge=1, le=1000)
    agent_timeout_seconds: int | None = Field(
        default=None, ge=MIN_AGENT_TIMEOUT_SECONDS, le=MAX_AGENT_TIMEOUT_SECONDS
    )
    self_evolution: TemplateSelfEvolutionRequest | None = None
    enabled: bool = True


class TemplateUpdateRequest(BaseModel):
    """PATCH: only the fields present in the request are updated."""

    name: str | None = Field(default=None, min_length=1, max_length=200)
    description: str | None = Field(default=None, max_length=1000)
    dataset_version_id: str | None = Field(default=None, max_length=36)
    runtime_key: str | None = Field(default=None, max_length=64)
    runtime_version: str | None = Field(default=None, max_length=64)
    asset_source_id: str | None = Field(default=None, max_length=36)
    asset_ref: str | None = Field(default=None, max_length=200)
    asset_paths: list[str] | None = None
    asset_types: dict[str, str] | None = None
    model_config_id: str | None = Field(default=None, max_length=36)
    model_name: str | None = Field(default=None, max_length=200)
    resource_pool_id: str | None = Field(default=None, max_length=36)
    case_selection: CaseSelectionRequest | None = None
    execution: ExecutionPolicyRequest | None = None
    prompt_suffix: str | None = Field(default=None, max_length=4000)
    max_turns: int | None = Field(default=None, ge=1, le=1000)
    agent_timeout_seconds: int | None = Field(
        default=None, ge=MIN_AGENT_TIMEOUT_SECONDS, le=MAX_AGENT_TIMEOUT_SECONDS
    )
    self_evolution: TemplateSelfEvolutionRequest | None = None
    enabled: bool | None = None


class AssetOverrideRequest(BaseModel):
    """M10 (#429): optional candidate asset selection for a machine launch.

    Whole-field replacement semantics: a field that is absent inherits the
    template; a field that is present replaces the template value entirely (no
    merging). ``commit`` is the authoritative identity and ``ref`` is display
    and audit only, so a candidate is always pinned by commit.
    """

    repo_url: str | None = Field(default=None, max_length=500)
    ref: str | None = Field(default=None, max_length=200)
    commit: str | None = Field(default=None, pattern="^[0-9a-f]{40}$")
    asset_paths: list[str] | None = None
    asset_types: dict[str, str] | None = None


class LaunchLineageRequest(BaseModel):
    """Caller provenance stored on the run; never part of evaluation semantics."""

    evolutionRunId: str | None = Field(default=None, max_length=64)
    evolutionRoundId: str | None = Field(default=None, max_length=64)
    roundSeq: int | None = Field(default=None, ge=1)
    parentCommit: str | None = Field(default=None, max_length=40)


class LaunchTemplateRequest(BaseModel):
    idempotency_key: str | None = Field(default=None, max_length=128)
    name: str | None = Field(default=None, max_length=200)
    asset_override: AssetOverrideRequest | None = None
    lineage: LaunchLineageRequest | None = None


class TemplateImageRetryRequest(BaseModel):
    """Issue #478: retry a subset of the template's selected case images.

    Omitted means every failed/missing image of the current selection; the
    service still intersects it with the resolved refs so a caller cannot reset
    an image that is not part of this template.
    """

    images: list[str] | None = Field(default=None, max_length=500)


def _http_error(
    error: template_service.TemplateError | token_service.ServiceTokenError,
) -> HTTPException:
    details = dict(error.details or {})
    if error.field:
        fields = dict(details.get("fields") or {})
        fields[error.field] = "invalid"
        details["fields"] = fields
    return HTTPException(
        status_code=error.status,
        detail=error_detail(error.code, str(error), details=details or None),
    )


def _create_payload(payload: TemplateCreateRequest) -> dict:
    data = payload.model_dump()
    data["case_selection"] = (
        payload.case_selection.model_dump() if payload.case_selection is not None else None
    )
    data["execution"] = (
        payload.execution.model_dump() if payload.execution is not None else None
    )
    return data


def _update_payload(payload: TemplateUpdateRequest) -> dict:
    changes = payload.model_dump(include=payload.model_fields_set)
    if "case_selection" in changes and payload.case_selection is not None:
        changes["case_selection"] = payload.case_selection.model_dump()
    if "execution" in changes and payload.execution is not None:
        changes["execution"] = payload.execution.model_dump()
    return changes


@router.get("/api/v1/eval-templates")
def list_eval_templates(
    limit: Annotated[int, Query(ge=1, le=100)] = 20,
    offset: Annotated[int, Query(ge=0)] = 0,
    q: Annotated[str | None, Query(max_length=200)] = None,
    status: Annotated[str | None, Query(max_length=16)] = None,
    dataset_version_id: Annotated[str | None, Query(max_length=36)] = None,
    session: Session = Depends(get_session),
    _context: identity.AuthContext = Depends(require_session),
) -> dict:
    """Console management list (not one of the three execution APIs)."""

    try:
        templates, total = template_service.list_templates(
            session,
            limit=limit,
            offset=offset,
            q=q,
            status=status,
            dataset_version_id=dataset_version_id,
        )
    except template_service.TemplateError as error:
        raise _http_error(error) from error
    return {
        "status": "ok",
        "items": [
            template_service.template_view(
                session, template, include_recent=True, recent_limit=1
            )
            for template in templates
        ],
        "total": total,
        "limit": limit,
        "offset": offset,
    }


@router.post("/api/v1/eval-templates", status_code=201)
def create_eval_template(
    payload: TemplateCreateRequest,
    session: Session = Depends(get_session),
    context: identity.AuthContext = Depends(require_admin),
) -> dict:
    try:
        template = template_service.create_template(
            session, _create_payload(payload), created_by=context.user.email
        )
    except template_service.TemplateError as error:
        raise _http_error(error) from error
    return {
        "status": "ok",
        "template": template_service.template_view(session, template, include_recent=True),
    }


@router.get("/api/v1/eval-templates/{template_id}")
def get_eval_template(
    template_id: str,
    session: Session = Depends(get_session),
    _context: identity.AuthContext = Depends(require_session),
) -> dict:
    try:
        template = template_service.get_template(session, template_id)
    except template_service.TemplateError as error:
        raise _http_error(error) from error
    return {
        "status": "ok",
        "template": template_service.template_view(
            session, template, include_recent=True
        ),
    }


@router.patch("/api/v1/eval-templates/{template_id}")
def update_eval_template(
    template_id: str,
    payload: TemplateUpdateRequest,
    version: Annotated[int | None, Query(ge=1)] = None,
    session: Session = Depends(get_session),
    _context: identity.AuthContext = Depends(require_admin),
) -> dict:
    try:
        template = template_service.update_template(
            session,
            template_id,
            _update_payload(payload),
            expected_version=version,
        )
    except template_service.TemplateError as error:
        raise _http_error(error) from error
    return {
        "status": "ok",
        "template": template_service.template_view(session, template),
    }


@router.delete("/api/v1/eval-templates/{template_id}", status_code=204)
def delete_eval_template(
    template_id: str,
    session: Session = Depends(get_session),
    _context: identity.AuthContext = Depends(require_admin),
) -> Response:
    try:
        template_service.delete_template(session, template_id)
    except template_service.TemplateError as error:
        raise _http_error(error) from error
    return Response(status_code=204)


# Issue #478: template-level image preflight for the launch modal. These reuse
# the wizard's readiness/retry ledger but resolve the template's selected cases
# on demand; none of them builds a preparation snapshot or a run.
@router.get("/api/v1/eval-templates/{template_id}/images")
def get_eval_template_images(
    template_id: str,
    recheck: Annotated[bool, Query()] = False,
    session: Session = Depends(get_session),
    settings: Settings = Depends(get_settings),
    _context: identity.AuthContext = Depends(require_session),
) -> dict:
    """Read-only image readiness for the template's selected cases."""

    try:
        template = template_service.get_template(session, template_id)
        return template_service.template_image_readiness(
            session, template, settings, recheck=recheck
        )
    except template_service.TemplateError as error:
        raise _http_error(error) from error


@router.post("/api/v1/eval-templates/{template_id}/images/warmup")
def warmup_eval_template_images(
    template_id: str,
    session: Session = Depends(get_session),
    settings: Settings = Depends(get_settings),
    _context: identity.AuthContext = Depends(require_admin),
) -> dict:
    """HEAD-check and enqueue the template's missing selected-case images."""

    try:
        template = template_service.get_template(session, template_id)
        result = template_service.template_image_readiness(
            session, template, settings, recheck=True, enqueue=True
        )
    except template_service.TemplateError as error:
        raise _http_error(error) from error
    session.commit()
    return result


@router.post("/api/v1/eval-templates/{template_id}/images/retry")
def retry_eval_template_images(
    template_id: str,
    payload: TemplateImageRetryRequest,
    session: Session = Depends(get_session),
    settings: Settings = Depends(get_settings),
    _context: identity.AuthContext = Depends(require_admin),
) -> dict:
    """Reset failed/missing template images so the worker retries them."""

    try:
        template = template_service.get_template(session, template_id)
        refs = template_service.template_image_refs(session, template, settings)
        result = artifact_service.retry_images(
            session, refs, settings, images=payload.images
        )
    except template_service.TemplateError as error:
        raise _http_error(error) from error
    session.commit()
    return result


def _prefers_async(prefer: str | None) -> bool:
    """``Prefer: respond-async`` opts into the 202 + progress contract.

    Old machine clients keep the synchronous contract (the response is still
    202, but it contains the created run). The console opts in so a gateway
    read timeout can never turn a successful launch into a bare 504.
    """

    return bool(prefer and "respond-async" in prefer.lower())


def _database_url(session: Session) -> str:
    """The URL a background task needs to open its own session."""

    return session.get_bind().url.render_as_string(hide_password=False)


def _launch_not_found() -> HTTPException:
    return HTTPException(
        status_code=404,
        detail=error_detail("eval_launch_not_found", "启动任务不存在"),
    )


@router.post("/api/v1/eval-templates/{template_id}/launch", status_code=202)
def launch_eval_template(
    template_id: str,
    payload: LaunchTemplateRequest,
    background_tasks: BackgroundTasks,
    idempotency_header: Annotated[str | None, Header(alias="Idempotency-Key")] = None,
    prefer: Annotated[str | None, Header(alias="Prefer")] = None,
    session: Session = Depends(get_session),
    context: Actor = Depends(require_session_or_service("eval:launch")),
) -> dict:
    key = (idempotency_header or payload.idempotency_key or "").strip()
    if not key:
        key = str(uuid.uuid4())
    asset_override = (
        payload.asset_override.model_dump(exclude_unset=True)
        if payload.asset_override is not None
        else None
    )
    lineage = (
        payload.lineage.model_dump(exclude_unset=True)
        if payload.lineage is not None
        else None
    )
    if _prefers_async(prefer):
        # M10 (#467): only cheap gates run before the 202. Asset resolution,
        # image readiness and run creation move to the background executor;
        # the caller polls ``progress_url`` instead of holding the connection.
        try:
            launch, created = launch_service.accept_launch(
                session,
                template_id,
                idempotency_key=key,
                created_by=context.label,
                name=(payload.name or "").strip() or None,
                asset_override=asset_override,
                lineage=lineage,
                service_token=context.service_token,
            )
        except (
            template_service.TemplateError,
            token_service.ServiceTokenError,
        ) as error:
            raise _http_error(error) from error
        if created:
            background_tasks.add_task(
                launch_service.execute_launch,
                launch.id,
                database_url=_database_url(session),
            )
        body = launch_service.launch_view(session, launch)
        body["created"] = created
        return body

    # Backward-compatible synchronous path for clients that do not send
    # ``Prefer: respond-async``. If the same key already belongs to an async
    # launch, do not start a second run behind it.
    existing_launch = launch_service.get_launch_by_key(
        session, created_by=context.label, idempotency_key=key
    )
    if existing_launch is not None and existing_launch.phase not in (
        "done",
        "failed",
    ):
        raise HTTPException(
            status_code=409,
            detail=error_detail(
                "idempotency_in_progress",
                "该幂等键的启动仍在后台执行，请查询启动进度",
                details={
                    "launch_id": existing_launch.id,
                    "progress_url": f"/api/v1/eval-launches/{existing_launch.id}",
                },
            ),
        )
    try:
        run, created, launch_meta = template_service.launch_template(
            session,
            template_id,
            idempotency_key=key,
            created_by=context.label,
            name=(payload.name or "").strip() or None,
            asset_override=asset_override,
            lineage=lineage,
            service_token=context.service_token,
        )
    except (
        template_service.TemplateError,
        token_service.ServiceTokenError,
    ) as error:
        raise _http_error(error) from error
    if existing_launch is not None:
        # The same key already had a terminal launch row (for example a
        # previous async attempt failed). Keep the launch read model in sync
        # with the run this synchronous retry has just created.
        launch_service.finish_from_run(
            session, existing_launch, run, launch_meta
        )
    body = {
        "run_id": run.id,
        "template_id": template_id,
        "status": run.status,
        "status_url": f"/api/v1/eval-runs/{run.id}/status",
        "result_url": f"/api/v1/eval-runs/{run.id}/results",
        "created": created,
    }
    # Console compatibility: the one-click launch never received an override,
    # so its 202 body stays byte-for-byte identical to the pre-#429 contract.
    # An empty override object carries no intent and is normalized to absent by
    # the service, so keying off the resolved identity (not the request field)
    # also keeps a mismatched replay from emitting ``"asset": null``.
    if launch_meta.get("asset") is not None:
        body["asset"] = launch_meta["asset"]
    warnings = launch_meta.get("warnings") or []
    if warnings:
        body["warnings"] = warnings
    return body


@router.get("/api/v1/eval-launches/{launch_id}")
def get_eval_launch(
    launch_id: str,
    session: Session = Depends(get_session),
    _actor: Actor = Depends(require_session_or_service("eval:read")),
) -> dict:
    """M10 (#467): poll one asynchronous launch's phase and terminal result."""

    launch = launch_service.get_launch(session, launch_id)
    if launch is None:
        raise _launch_not_found()
    return launch_service.launch_view(session, launch)


@router.get("/api/v1/eval-launches")
def list_eval_launches(
    template_id: str | None = Query(default=None, max_length=36),
    active: bool = Query(default=False),
    limit: int = Query(default=10, ge=1, le=50),
    session: Session = Depends(get_session),
    _actor: Actor = Depends(require_session_or_service("eval:read")),
) -> dict:
    """M10 (#467): resume the latest launch of a template after reopening."""

    statement = select(EvalLaunch).where(
        EvalLaunch.tenant_id == str(DEFAULT_TENANT_ID)
    )
    if template_id:
        statement = statement.where(EvalLaunch.template_id == template_id)
    if active:
        statement = statement.where(
            EvalLaunch.phase.not_in(("done", "failed"))
        )
    rows = list(
        session.scalars(
            statement.order_by(EvalLaunch.created_at.desc()).limit(limit)
        )
    )
    return {
        "items": [launch_service.launch_view(session, row) for row in rows],
        "total": len(rows),
    }
