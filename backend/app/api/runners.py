"""Runner plane API (M2-04).

Routes consumed by the deployed fixed-runner heartbeat agent:

- POST /runner/v1/runners/heartbeat          — agent liveness + busy state
- GET  /runner/v1/runner-tarball/{version}.tar.gz — permanent runner archive proxy
- GET  /api/v1/runners, /api/v1/runners/{id} — console queries (status/labels/heartbeat/task)
"""

from __future__ import annotations

import hashlib
import json
import re
from datetime import UTC, datetime, timedelta
from typing import Annotated, Any, Literal
from urllib.parse import urlencode

from fastapi import APIRouter, Body, Depends, Header, HTTPException, Query, Response
from fastapi.responses import JSONResponse, StreamingResponse
from pydantic import BaseModel, Field, model_validator
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..agent_timeout import DEFAULT_AGENT_TIMEOUT_SECONDS
from ..config import Settings, get_settings
from ..db import get_session
from ..model_gateway.tokens import GatewayClaims, issue_gateway_token
from ..models import Dataset, DatasetVersion, EvalCaseAttempt, EvalCaseRun, EvalRun, ModelConfig, Outbox
from ..runner_contracts import ContractInvalid, validate_payload
from ..services import agent_assets as asset_service
from ..services import case_attempts, dataset_image_tarballs
from ..services import runners as runner_service
from ..services.case_attempts import CaseCallbackError
from ..services.evaluations import DEFAULT_MAX_TURNS, SHARD_DISPATCH_TOPIC
from ..services.model_limits import resolve_model_budget
from ..services.object_store import ObjectMissing, ObjectStoreError, object_store_from_settings
from ..services.runner_cache import runner_cache_key
from ..services.runner_scripts_cache import (
    runner_scripts_key,
    runner_scripts_path,
    valid_runner_scripts_name,
)
from ..services.short_token import ShortTokenInvalid, issue_short_token, verify_short_token
from .dependencies import require_session
from .errors import error_detail


def datetime_now_utc() -> datetime:
    return datetime.now(UTC)

router = APIRouter(tags=["runners"])


class HeartbeatRequest(BaseModel):
    runner_id: str = Field(min_length=1, max_length=128)
    name: str = Field(min_length=1, max_length=200)
    labels: list[str] = Field(default_factory=list, max_length=64)
    status: Literal["online", "busy", "offline"] = "online"
    current_case_attempt_id: str | None = Field(default=None, max_length=128)
    # M4-04 spot runners join the pool that created them; fixed runners omit
    # this field and keep joining the fixed pool.
    resource_pool_id: str | None = Field(default=None, max_length=36)

    @model_validator(mode="after")
    def _validate_attempt_binding(self) -> HeartbeatRequest:
        if self.status == "busy" and not self.current_case_attempt_id:
            raise ValueError("busy heartbeat 需要 current_case_attempt_id")
        if self.status != "busy" and self.current_case_attempt_id:
            raise ValueError("仅 busy 心跳可携带 current_case_attempt_id")
        return self


def require_runner_token(
    settings: Annotated[Settings, Depends(get_settings)],
    authorization: Annotated[str | None, Header()] = None,
) -> None:
    """Bearer RUNNER_HEARTBEAT_TOKEN check; open when no token is configured."""

    expected = settings.runner_heartbeat_token
    if not expected:
        return
    if authorization != f"Bearer {expected}":
        raise HTTPException(
            status_code=401,
            detail=error_detail("runner_token_invalid", "Runner 令牌无效"),
        )


@router.post("/runner/v1/runners/heartbeat", dependencies=[Depends(require_runner_token)])
def runner_heartbeat(
    payload: HeartbeatRequest,
    session: Session = Depends(get_session),
) -> dict:
    try:
        runner = runner_service.record_runner_heartbeat(
            session,
            runner_id=payload.runner_id,
            name=payload.name,
            labels=payload.labels,
            status=payload.status,
            current_case_attempt_id=payload.current_case_attempt_id,
            resource_pool_id=payload.resource_pool_id,
        )
    except runner_service.RunnerPoolNotFound as exc:
        raise HTTPException(
            status_code=404,
            detail=error_detail(
                "resource_pool_not_found",
                "Runner 心跳引用的资源池不存在或未启用",
                details={"resource_pool_id": str(exc)},
            ),
        ) from exc
    except runner_service.RunnerBusyConflict as exc:
        raise HTTPException(
            status_code=409,
            detail=error_detail(
                "runner_busy_conflict",
                "同一 Runner 同时只能执行一个 Job",
                details={
                    "bound_case_attempt_id": exc.runner.busy_case_attempt_id,
                    "incoming_case_attempt_id": exc.incoming_attempt,
                },
            ),
        ) from exc
    return {
        "ok": True,
        "status": runner.status,
        "runner_id": runner.provider_runner_id,
        "last_heartbeat_at": runner_service.runner_payload(runner)["last_heartbeat_at"],
    }


_RUNNER_TARBALL_NAME = re.compile(r"^(?P<version>\d+\.\d+\.\d+)\.tar\.gz$")


@router.get(
    "/runner/v1/runner-tarball/{filename}",
    dependencies=[Depends(require_runner_token)],
)
def runner_tarball(
    filename: str,
    settings: Settings = Depends(get_settings),
) -> StreamingResponse:
    """Stream the cached actions-runner archive through a permanent URL (M5-11).

    The deploy pipeline still caches one version-stable object in OSS, but spot
    cloud-init no longer receives a seven-day presigned URL: this endpoint reads
    the private object with the platform credentials and streams it, so the
    address stays valid across deploy gaps. The runner heartbeat token gates
    the download and the OSS bucket keeps no public-read access.
    """

    match = _RUNNER_TARBALL_NAME.fullmatch(filename)
    if match is None:
        raise HTTPException(
            status_code=404,
            detail=error_detail("runner_tarball_not_found", "Runner 安装包不存在"),
        )
    # Issue #489: spot instances all share the API's region/VPC, so read the
    # private object through the internal Aliyun endpoint; the public endpoint
    # would bill one egress copy per spot download. Non-Aliyun deployments keep
    # their configured endpoint because the internal one cannot be derived.
    store = object_store_from_settings(settings, internal=True)
    if store is None:
        raise HTTPException(
            status_code=503,
            detail=error_detail(
                "runner_tarball_unavailable", "平台未配置对象存储，无法提供 Runner 安装包"
            ),
        )
    key = runner_cache_key(match.group("version"))
    try:
        size = store.head_object(key)
    except ObjectMissing as exc:
        raise HTTPException(
            status_code=404,
            detail=error_detail("runner_tarball_not_found", "Runner 安装包不存在"),
        ) from exc
    except ObjectStoreError as exc:
        raise HTTPException(
            status_code=502,
            detail=error_detail("runner_tarball_unavailable", "对象存储读取失败"),
        ) from exc
    return StreamingResponse(
        store.iter_object(key),
        media_type="application/gzip",
        headers={
            "Content-Length": str(size),
            "Content-Disposition": f'attachment; filename="{filename}"',
        },
    )


@router.get("/api/v1/runners", dependencies=[Depends(require_session)])
def list_runners(
    session: Session = Depends(get_session),
    settings: Settings = Depends(get_settings),
) -> dict:
    runner_service.sweep_stale_runners(
        session, timeout_seconds=settings.runner_heartbeat_timeout_seconds
    )
    runners = [
        runner_service.runner_payload(runner)
        for runner in runner_service.list_runners(session)
    ]
    return {"status": "ok", "runners": runners}


@router.get("/api/v1/runners/{provider_runner_id}", dependencies=[Depends(require_session)])
def get_runner(
    provider_runner_id: str,
    session: Session = Depends(get_session),
    settings: Settings = Depends(get_settings),
) -> dict:
    runner_service.sweep_stale_runners(
        session, timeout_seconds=settings.runner_heartbeat_timeout_seconds
    )
    try:
        runner = runner_service.get_runner_by_provider_id(session, provider_runner_id)
    except runner_service.RunnerNotFound as exc:
        raise HTTPException(
            status_code=404,
            detail=error_detail("runner_not_found", "Runner 不存在"),
        ) from exc
    return runner_service.runner_payload(runner)


# --------------------------------------------------------------------------
# Case-contract callbacks (runner-contract/schemas/v1) + shard manifest.
#
# M2-05: callbacks persist the attempt/case/run state machine
# (services/case_attempts.py) after validating the payload against the v1
# schemas, the attempt number and the platform-issued short-term token
# (design 06 §4; M2-04 leftover b). The manifest endpoint serves the exact
# byte-stable manifest text recorded in the dispatch outbox and issues the
# attempt-bound token via X-Runner-Task-Token.
# --------------------------------------------------------------------------

CASE_ACTION_KINDS: dict[str, str] = {
    "started": "started",
    "heartbeat": "heartbeat",
    "uploads": "upload",
    "completed": "completion",
    "failed": "failure",
}

# Callbacks that prove the runner is executing the case (bind), and those
# that end it (release) — same single-job rule as M2-04.
CASE_BIND_ACTIONS = ("started", "heartbeat", "uploads")
CASE_RELEASE_ACTIONS = ("completed", "failed")

DEV_TASK_SECRET = "development-only-secret"


def effective_task_secret(settings: Settings) -> str | None:
    """Secret for platform-issued short-term tokens.

    None → case endpoints are open (development only). The dev fallback keeps
    local/CI loops working without configuration and is safe only because no
    real model keys or cloud credentials flow through the synthetic loop.
    """

    return settings.runner_task_secret or DEV_TASK_SECRET


def require_case_token(
    settings: Annotated[Settings, Depends(get_settings)],
    authorization: Annotated[str | None, Header()] = None,
) -> dict | None:
    """Bearer <platform-issued short-term token> for case callbacks.

    Unset RUNNER_TASK_SECRET keeps the endpoint open for development; when
    configured, signature + expiry are checked here and the attempt/shard
    bindings are checked against the DB row in the handler.
    """

    if not settings.runner_task_secret:
        return None
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(
            status_code=401,
            detail=error_detail("runner_token_invalid", "缺少平台签发的短期 token"),
        )
    token = authorization.removeprefix("Bearer ").strip()
    try:
        claims = verify_short_token(token, effective_task_secret(settings))
    except ShortTokenInvalid as exc:
        raise HTTPException(
            status_code=401,
            detail=error_detail("runner_token_invalid", f"短期 token 校验失败：{exc.reason}"),
        ) from exc
    if claims.get("scope") not in (None, "case"):
        raise HTTPException(
            status_code=403,
            detail=error_detail(
                "runner_token_scope_invalid", "该 token 类型不能用于用例回调"
            ),
        )
    return claims


def require_scripts_token(
    settings: Annotated[Settings, Depends(get_settings)],
    authorization: Annotated[str | None, Header()] = None,
) -> dict:
    """Bearer scripts token for the private bundle proxy.

    Unlike case callbacks this endpoint never opens in development when the
    secret is unset: the dev fallback secret still signs and verifies tokens,
    so a download always needs the metadata-issued capability.
    """

    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(
            status_code=401,
            detail=error_detail("runner_token_invalid", "缺少脚本包下载 token"),
        )
    token = authorization.removeprefix("Bearer ").strip()
    try:
        claims = verify_short_token(token, effective_task_secret(settings))
    except ShortTokenInvalid as exc:
        raise HTTPException(
            status_code=401,
            detail=error_detail("runner_token_invalid", f"脚本包 token 校验失败：{exc.reason}"),
        ) from exc
    if claims.get("scope") != "runner_scripts":
        raise HTTPException(
            status_code=403,
            detail=error_detail("runner_scripts_forbidden", "token 无权下载 Runner 脚本包"),
        )
    return claims


def _check_token_bindings(claims: dict | None, *, case_run, attempt) -> None:
    if claims is None:
        return
    mismatches = []
    if claims.get("eval_run_id") != case_run.eval_run_id:
        mismatches.append("eval_run_id")
    if claims.get("shard_id") != attempt.shard_id:
        mismatches.append("shard_id")
    if claims.get("attempt") != attempt.attempt_no:
        mismatches.append("attempt")
    if mismatches:
        raise HTTPException(
            status_code=403,
            detail=error_detail(
                "token_binding_mismatch",
                "token 与当前记录不一致",
                details={"mismatched": mismatches},
            ),
        )


def _runner_conflict(exc: runner_service.RunnerBusyConflict) -> HTTPException:
    return HTTPException(
        status_code=409,
        detail=error_detail(
            "runner_busy_conflict",
            "同一 Runner 同时只能执行一个 Job",
            details={
                "bound_case_attempt_id": exc.runner.busy_case_attempt_id,
                "incoming_case_attempt_id": exc.incoming_attempt,
            },
        ),
    )


def _callback_error(exc: CaseCallbackError) -> HTTPException:
    return HTTPException(
        status_code=exc.status_code,
        detail=error_detail(exc.code, str(exc)),
    )


class UploadObjectRequest(BaseModel):
    artifact_kind: Literal[
        "score", "trace", "trace_metadata", "trace_diagnostic", "artifact"
    ]
    sha256: str = Field(pattern=r"^[0-9a-f]{64}$")
    size: int = Field(ge=0)
    content_type: str = Field(min_length=1, max_length=128)


class UploadUrlsRequest(BaseModel):
    attempt: int = Field(ge=1)
    objects: list[UploadObjectRequest] = Field(min_length=1, max_length=128)


@router.post("/runner/v1/case-runs/{case_run_id}/upload-urls")
def case_upload_urls(
    case_run_id: str,
    payload: UploadUrlsRequest,
    session: Session = Depends(get_session),
    settings: Settings = Depends(get_settings),
    token_claims: dict | None = Depends(require_case_token),
) -> dict:
    """Exchange computed object digests for platform-owned keys and time-
    limited presigned PUT addresses (design 04 §5). Existence/size still gets
    verified at the uploads callback and at completion."""

    try:
        ctx = case_attempts.resolve_context(
            session, case_run_id=case_run_id, attempt_no=payload.attempt
        )
    except case_attempts.CaseNotFound as exc:
        raise _callback_error(exc) from exc
    except case_attempts.StaleAttempt as exc:
        raise _callback_error(exc) from exc
    _check_token_bindings(token_claims, case_run=ctx.case_run, attempt=ctx.attempt)

    store = object_store_from_settings(settings)
    if store is None:
        raise HTTPException(
            status_code=503,
            detail=error_detail("object_store_unavailable", "对象存储未配置（S3_* 环境变量缺失）"),
        )

    now = datetime_now_utc()
    uploads = []
    for item in payload.objects:
        object_key = (
            f"evaluations/{ctx.run.id}/{ctx.attempt.shard_id}"
            f"/attempt{payload.attempt}/{case_run_id}/{item.artifact_kind}/{item.sha256}"
        )
        uploads.append(
            {
                "artifact_kind": item.artifact_kind,
                "sha256": item.sha256,
                "size": item.size,
                "object_key": object_key,
                "upload_url": store.presign_put_url(object_key, expires=900, now=now),
                "expires_at": (now + timedelta(seconds=900)).isoformat(timespec="microseconds"),
                "method": "PUT",
                "headers": {"content-type": item.content_type},
            }
        )
    return {"ok": True, "case_run_id": case_run_id, "uploads": uploads}


# M2-04 遗留 b 收口：case 回调只认平台签发的短期 token（require_case_token）；
# runner 面共享 token 只守卫 /runner/v1/runners/heartbeat。
@router.post("/runner/v1/case-runs/{case_run_id}/{action}")
def case_callback(
    case_run_id: str,
    action: Literal["started", "heartbeat", "uploads", "completed", "failed"],
    payload: dict[str, Any] = Body(...),
    session: Session = Depends(get_session),
    settings: Settings = Depends(get_settings),
    token_claims: dict | None = Depends(require_case_token),
    x_runner_id: Annotated[str | None, Header()] = None,
) -> dict:
    kind = CASE_ACTION_KINDS[action]
    try:
        validate_payload(kind, payload)
    except ContractInvalid as exc:
        raise HTTPException(
            status_code=422,
            detail=error_detail("contract_invalid", f"{kind} 校验失败：{'; '.join(exc.errors)}"),
        ) from exc

    if payload.get("case_run_id") != case_run_id:
        raise HTTPException(
            status_code=422,
            detail=error_detail(
                "contract_invalid",
                f"payload.case_run_id ({payload.get('case_run_id')}) 与路径 case_run_id ({case_run_id}) 不一致",
            ),
        )

    # Resolve the attempt BEFORE touching runner state so unknown/old attempts
    # are rejected (409 stale_attempt) without side effects.
    try:
        ctx = case_attempts.resolve_context(
            session, case_run_id=case_run_id, attempt_no=payload["attempt"]
        )
    except case_attempts.CaseNotFound as exc:
        raise _callback_error(exc) from exc
    except case_attempts.StaleAttempt as exc:
        raise _callback_error(exc) from exc
    _check_token_bindings(token_claims, case_run=ctx.case_run, attempt=ctx.attempt)

    runner = None
    runner_ref = x_runner_id
    if runner_ref is None and action == "started":
        # M8-39: real-task now always sends RUNNER_NAME in the started payload,
        # but does not send X-Runner-Id. Bind from the payload so a running
        # spot runner stops looking idle to the capacity controller.
        payload_runner_id = payload.get("runner_id")
        if isinstance(payload_runner_id, str) and payload_runner_id.strip():
            runner_ref = payload_runner_id.strip()
    if runner_ref:
        try:
            runner = runner_service.get_runner_by_provider_id(session, runner_ref)
        except runner_service.RunnerNotFound as exc:
            if x_runner_id:
                raise HTTPException(
                    status_code=404,
                    detail=error_detail("runner_not_found", "Runner 不存在"),
                ) from exc
            # The payload fallback is best-effort: the heartbeat may not be
            # visible yet. Let the started callback record what it can instead
            # of failing the job; the reclaim path can still resolve the
            # Runner by cost_json.runner_name.
            runner = None
        else:
            try:
                if action in CASE_BIND_ACTIONS:
                    runner_service.bind_case(session, runner=runner, case_run_id=case_run_id)
                else:
                    runner_service.release_case(session, runner=runner)
            except runner_service.RunnerBusyConflict as exc:
                raise _runner_conflict(exc) from exc

    handler = {
        "started": case_attempts.handle_started,
        "heartbeat": case_attempts.handle_heartbeat,
        "uploads": case_attempts.handle_uploads,
        "completed": case_attempts.handle_completed,
        "failed": case_attempts.handle_failed,
    }[action]
    kwargs: dict[str, Any] = {"payload": payload}
    if action in ("failed", "completed"):
        kwargs["settings"] = settings
    try:
        result = handler(session, **kwargs)
    except case_attempts.CaseCallbackError as exc:
        # A rejected callback (e.g. 429 capacity_waiting on started) must not
        # leave the runner bound to a case it never started, or the next job on
        # that runner would fail with runner_busy_conflict and skip the gate.
        if (
            runner is not None
            and action in CASE_BIND_ACTIONS
            and runner.busy_case_attempt_id == case_run_id
        ):
            runner_service.release_case(session, runner=runner)
        raise _callback_error(exc) from exc

    return {
        "ok": True,
        "case_run_id": case_run_id,
        "runner_id": runner.provider_runner_id if runner is not None else None,
        "runner_status": runner.status if runner is not None else None,
        "run_id": ctx.run.id,
        **result,
    }


def _load_shard_dispatch(
    session: Session,
    *,
    shard_id: str,
    eval_run_id: str,
    attempt: int,
    dispatch_key: str,
) -> tuple[Outbox, EvalRun, list[EvalCaseAttempt]]:
    """Resolve one dispatch row and enforce its shard/run/attempt bindings.

    Shared by the manifest and runner-scripts metadata endpoints so a forged
    dispatch key cannot read another shard's manifest or bundle metadata.
    """

    row = session.scalar(
        select(Outbox).where(
            Outbox.topic == SHARD_DISPATCH_TOPIC,
            Outbox.dispatch_key == dispatch_key,
        )
    )
    expected_key = f"{eval_run_id}:{shard_id}:{attempt}"
    if (
        row is None
        or row.dispatch_key != expected_key
        or row.payload_json.get("shard_id") != shard_id
        or int(row.payload_json.get("attempt", -1)) != attempt
        or row.payload_json.get("client_payload", {}).get("eval_run_id") != eval_run_id
    ):
        raise HTTPException(
            status_code=404,
            detail=error_detail("shard_dispatch_not_found", "分片派发记录不存在"),
        )

    run = session.get(EvalRun, row.aggregate_id)
    attempts = list(
        session.scalars(
            select(EvalCaseAttempt).where(
                EvalCaseAttempt.eval_case_run_id.in_(
                    select(EvalCaseRun.id).where(EvalCaseRun.eval_run_id == eval_run_id)
                ),
                EvalCaseAttempt.shard_id == shard_id,
                EvalCaseAttempt.attempt_no == attempt,
            )
        )
    )
    not_dispatchable = (
        run is None
        or run.status in ("cancelling", "cancelled", "pausing_budget", "paused_budget")
        or (attempts and all(a.status not in case_attempts.ACTIVE_ATTEMPT_STATUSES for a in attempts))
    )
    if not_dispatchable:
        raise HTTPException(
            status_code=409,
            detail=error_detail(
                "shard_not_dispatchable",
                f"分片不可执行（run={run.status if run else 'missing'}）",
            ),
        )
    return row, run, attempts


CASE_TOKEN_MIN_TTL_SECONDS = 300
CASE_TOKEN_GRACE_SECONDS = 900


def _case_token_ttl(run: EvalRun) -> int:
    """M8-12: the case token must outlive the whole case plus upload grace.

    The previous fixed 300s killed every case longer than five minutes with a
    heartbeat timeout even though ``case_timeout_seconds`` defaults to an hour.
    """

    timeout = int(getattr(run, "case_timeout_seconds", 0) or 0)
    return max(CASE_TOKEN_MIN_TTL_SECONDS, timeout + CASE_TOKEN_GRACE_SECONDS)


def _model_token_ttl(run: EvalRun, settings: Settings) -> int:
    """M8-41: model tokens must outlive the agent, not just the image pull.

    The token is minted before the runner pulls the (large) SWE-bench image.
    With a fixed 900s TTL a 15-minute image pull plus a 30-minute agent left
    the agent calling the gateway with an expired token. Cover the agent
    timeout with a small grace, bounded by the case deadline.
    """

    agent_timeout = int(
        getattr(run, "agent_timeout_seconds", 0) or DEFAULT_AGENT_TIMEOUT_SECONDS
    )
    case_timeout = int(
        getattr(run, "case_timeout_seconds", 0)
        or settings.eval_execution_timeout_seconds
    )
    return max(
        1,
        min(case_timeout, max(settings.gateway_token_ttl_seconds, agent_timeout + 300)),
    )


def _load_case_attempt_for_token(
    session: Session,
    *,
    run: EvalRun,
    eval_run_id: str,
    shard_id: str,
    attempt: int,
    case_run_id: str,
) -> EvalCaseAttempt:
    """Resolve the exact case attempt a per-case model token is minted for.

    M8 (#358): the runner asks for the token with its own ``case_run_id``.
    The endpoint validates that the case belongs to this run and that the
    case attempt lives in this shard/attempt, so a token can never be minted
    for a sibling case just because it shares the shard.
    """

    case_run = session.scalar(
        select(EvalCaseRun).where(
            EvalCaseRun.id == case_run_id,
            EvalCaseRun.tenant_id == run.tenant_id,
            EvalCaseRun.eval_run_id == eval_run_id,
        )
    )
    if case_run is None:
        raise HTTPException(
            status_code=404,
            detail=error_detail("case_run_not_found", "用例不属于当前评测"),
        )
    case_attempt = session.scalar(
        select(EvalCaseAttempt).where(
            EvalCaseAttempt.eval_case_run_id == case_run_id,
            EvalCaseAttempt.tenant_id == run.tenant_id,
            EvalCaseAttempt.shard_id == shard_id,
            EvalCaseAttempt.attempt_no == attempt,
        )
    )
    if case_attempt is None:
        raise HTTPException(
            status_code=404,
            detail=error_detail("case_attempt_not_found", "用例不属于当前分片/attempt"),
        )
    if case_attempt.status not in case_attempts.ACTIVE_ATTEMPT_STATUSES:
        # Fail closed instead of handing out a token the gateway would reject
        # on first use. A retry mints a token for the new attempt row.
        raise HTTPException(
            status_code=409,
            detail=error_detail("stale_attempt", "case attempt 已结束，拒绝签发模型 token"),
        )
    return case_attempt


@router.get("/runner/v1/shards/{shard_id}/manifest")
def shard_manifest(
    shard_id: str,
    eval_run_id: Annotated[str, Query()],
    attempt: Annotated[int, Query(ge=1)],
    dispatch_key: Annotated[str, Query()],
    case_run_id: Annotated[str | None, Query(max_length=36)] = None,
    session: Session = Depends(get_session),
    settings: Settings = Depends(get_settings),
) -> Response:
    """Serve the byte-stable manifest recorded in the dispatch outbox and
    issue the attempt-bound short-term token (X-Runner-Task-Token).

    M8 (#358): when the runner passes ``case_run_id`` the model token is
    scoped to that case attempt. Without it the endpoint keeps issuing the
    legacy shard-level token only while the compatibility window is open.
    """

    row, run, _attempts = _load_shard_dispatch(
        session,
        shard_id=shard_id,
        eval_run_id=eval_run_id,
        attempt=attempt,
        dispatch_key=dispatch_key,
    )
    case_attempt = (
        _load_case_attempt_for_token(
            session,
            run=run,
            eval_run_id=eval_run_id,
            shard_id=shard_id,
            attempt=attempt,
            case_run_id=case_run_id,
        )
        if case_run_id
        else None
    )

    claims = {
        "eval_run_id": eval_run_id,
        "shard_id": shard_id,
        "attempt": attempt,
        "pool_id": run.resource_pool_id or "default",
        "scope": "case",
    }
    token = issue_short_token(claims, effective_task_secret(settings), ttl_seconds=_case_token_ttl(run))
    model_headers: dict[str, str] = {}
    model_issuable = run.model_config_id is not None
    if model_issuable:
        legacy_deadline = settings.gateway_legacy_token_deadline
        if legacy_deadline is not None and legacy_deadline.tzinfo is None:
            legacy_deadline = legacy_deadline.replace(tzinfo=UTC)
        if (
            case_attempt is None
            and legacy_deadline is not None
            and datetime_now_utc() >= legacy_deadline
        ):
            # The compatibility window is over. Keep serving the manifest (new
            # runners still need it before their per-case fetch) but stop
            # minting a shard-level model token, so an old runner fails closed
            # at agent start instead of spending through a stale grant.
            model_issuable = False
    if model_issuable:
        config = session.get(ModelConfig, run.model_config_id)
        if (
            config is None
            or config.tenant_id != run.tenant_id
            or not run.model_name
        ):
            raise HTTPException(
                status_code=409,
                detail=error_detail(
                    "model_config_unavailable",
                    "评测绑定的模型配置不可用，请联系管理员重新选择模型",
                ),
            )
        model_claims = GatewayClaims(
            tenant_id=run.tenant_id,
            model_config_id=config.id,
            allowed_models=(run.model_name,),
            eval_run_id=run.id,
            shard_id=shard_id,
            attempt=attempt,
            case_run_id=case_attempt.eval_case_run_id if case_attempt else None,
            case_attempt_id=case_attempt.id if case_attempt else None,
            budget_cny=float(run.model_budget_cny) if run.model_budget_cny is not None else None,
        )
        model_token = issue_gateway_token(
            model_claims,
            settings.gateway_secret,
            ttl_seconds=_model_token_ttl(run, settings),
        )
        gateway_base = settings.runner_callback_base_url.rstrip("/")
        model_headers = {
            "X-Runner-Model-Token": model_token,
            "X-Runner-Model-Name": run.model_name,
            "X-Runner-Model-Openai-Base-Url": f"{gateway_base}/model-gateway/v1",
            "X-Runner-Model-Anthropic-Base-Url": f"{gateway_base}/model-gateway/anthropic",
        }
    manifest_text = row.payload_json["manifest_text"]
    # M8-51 (#323) option C: minimal 1.1 dispatches do not carry the digest or
    # expiry, so the manifest response is the server descriptor the workflow
    # reads them from. Stored values stay authoritative (the endpoint serves
    # the exact manifest_text those values were computed from); older rows get
    # the same headers from the same outbox payload.
    manifest_digest = row.payload_json.get("manifest_digest")
    if not manifest_digest:
        manifest_digest = (
            "sha256:" + hashlib.sha256(manifest_text.encode()).hexdigest()
        )
    expires_at = row.payload_json.get("expires_at") or row.payload_json.get(
        "client_payload", {}
    ).get("expires_at")
    descriptor_headers = {"X-Manifest-Digest": manifest_digest}
    if expires_at:
        descriptor_headers["X-Manifest-Expires-At"] = str(expires_at)
    tasks_query = urlencode(
        {"eval_run_id": eval_run_id, "attempt": attempt, "dispatch_key": dispatch_key}
    )
    tasks_url = (
        f"{settings.runner_callback_base_url.rstrip('/')}"
        f"/runner/v1/shards/{shard_id}/tasks?{tasks_query}"
    )
    return Response(
        content=manifest_text,
        media_type="application/json",
        headers={
            "X-Runner-Task-Token": token,
            "X-Runner-Tasks-Url": tasks_url,
            "Cache-Control": "no-store",
            "X-Shard-Dispatch-Key": dispatch_key,
            **descriptor_headers,
            **model_headers,
        },
    )


@router.get("/runner/v1/shards/{shard_id}/scripts")
def shard_runner_scripts(
    shard_id: str,
    eval_run_id: Annotated[str, Query()],
    attempt: Annotated[int, Query(ge=1)],
    dispatch_key: Annotated[str, Query()],
    session: Session = Depends(get_session),
    settings: Settings = Depends(get_settings),
) -> JSONResponse:
    """Return the content-addressed scripts bundle and a short download token.

    The dispatch row is the authority: a forged key cannot point the runner at
    another shard's bundle. The token is scoped to this eval/shard/attempt and
    expires quickly; it is not a long-lived runner secret.
    """

    row, _run, _attempts = _load_shard_dispatch(
        session,
        shard_id=shard_id,
        eval_run_id=eval_run_id,
        attempt=attempt,
        dispatch_key=dispatch_key,
    )
    pinned = row.payload_json.get("scripts_bundle") or {}
    name = pinned.get("name") or settings.runner_scripts_bundle_name
    if not name or not valid_runner_scripts_name(name):
        raise HTTPException(
            status_code=404,
            detail=error_detail(
                "runner_scripts_not_configured",
                "平台尚未配置 Runner 脚本包",
            ),
        )
    store = object_store_from_settings(settings)
    if store is None:
        raise HTTPException(
            status_code=503,
            detail=error_detail(
                "runner_scripts_unavailable", "平台未配置对象存储，无法提供 Runner 脚本包"
            ),
        )
    try:
        size = store.head_object(runner_scripts_key(name))
    except ObjectMissing as exc:
        raise HTTPException(
            status_code=404,
            detail=error_detail(
                "runner_scripts_not_found", "Runner 脚本包不存在（发布流水线未上传？）"
            ),
        ) from exc
    except ObjectStoreError as exc:
        raise HTTPException(
            status_code=502,
            detail=error_detail("runner_scripts_unavailable", "对象存储读取失败"),
        ) from exc
    if size <= 0:
        raise HTTPException(
            status_code=404,
            detail=error_detail("runner_scripts_not_found", "Runner 脚本包为空"),
        )

    claims = {
        "eval_run_id": eval_run_id,
        "shard_id": shard_id,
        "attempt": attempt,
        "bundle": name,
        "scope": "runner_scripts",
    }
    token = issue_short_token(claims, effective_task_secret(settings), ttl_seconds=600)
    query = urlencode(
        {"eval_run_id": eval_run_id, "shard_id": shard_id, "attempt": attempt}
    )
    url = (
        f"{settings.runner_callback_base_url.rstrip('/')}"
        f"{runner_scripts_path(name)}?{query}"
    )
    # M8-47 (#312): give the runner a direct private-OSS GET as well. A spot
    # network path to the platform API can be flaky while the VPC/internet OSS
    # path works, and a job waiting on a proxy retry is exactly the startup
    # stall this issue targets. The private bucket stays private; the URL only
    # carries a short-lived SigV4 capability.
    presign_store = object_store_from_settings(settings, internal=True) or store
    oss_url = presign_store.presign_get_url(runner_scripts_key(name), expires=600)
    expires_at = (datetime.now(UTC) + timedelta(seconds=600)).isoformat(
        timespec="microseconds"
    ).replace("+00:00", "Z")
    md5 = pinned.get("md5") or settings.runner_scripts_bundle_md5 or name.removeprefix(
        "eval-runner-scripts-"
    ).removesuffix(".tar.gz")
    sha256 = pinned.get("sha256") or settings.runner_scripts_bundle_sha256
    return JSONResponse(
        content={
            "name": name,
            "url": url,
            "oss_url": oss_url,
            "md5": md5,
            "sha256": sha256,
            "size": size,
            "token": token,
            "expires_at": expires_at,
        },
        headers={"Cache-Control": "no-store"},
    )


@router.get("/runner/v1/scripts/{filename}")
def runner_scripts_proxy(
    filename: str,
    eval_run_id: Annotated[str, Query()],
    shard_id: Annotated[str, Query()],
    attempt: Annotated[int, Query(ge=1)],
    settings: Annotated[Settings, Depends(get_settings)],
    token_claims: Annotated[dict, Depends(require_scripts_token)],
) -> StreamingResponse:
    """Stream one content-addressed runner scripts bundle from private OSS.

    The short token is issued by the metadata endpoint, bound to the shard and
    attempt, and checked against the query parameters here. The bucket itself
    stays private; this route is the only runner-facing address.
    """

    if not valid_runner_scripts_name(filename):
        raise HTTPException(
            status_code=404,
            detail=error_detail("runner_scripts_not_found", "Runner 脚本包不存在"),
        )
    if token_claims.get("bundle") != filename:
        raise HTTPException(
            status_code=403,
            detail=error_detail(
                "runner_scripts_forbidden",
                "token 与请求的脚本包不一致",
                details={"mismatched": ["bundle"]},
            ),
        )
    for key, expected in (
        ("eval_run_id", eval_run_id),
        ("shard_id", shard_id),
        ("attempt", attempt),
    ):
        if token_claims.get(key) != expected:
            raise HTTPException(
                status_code=403,
                detail=error_detail(
                    "runner_scripts_forbidden",
                    "token 与请求的评测/分片/attempt 不一致",
                    details={"mismatched": [key]},
                ),
            )
    store = object_store_from_settings(settings)
    if store is None:
        raise HTTPException(
            status_code=503,
            detail=error_detail(
                "runner_scripts_unavailable", "平台未配置对象存储，无法提供 Runner 脚本包"
            ),
        )
    key = runner_scripts_key(filename)
    try:
        size = store.head_object(key)
    except ObjectMissing as exc:
        raise HTTPException(
            status_code=404,
            detail=error_detail("runner_scripts_not_found", "Runner 脚本包不存在"),
        ) from exc
    except ObjectStoreError as exc:
        raise HTTPException(
            status_code=502,
            detail=error_detail("runner_scripts_unavailable", "对象存储读取失败"),
        ) from exc
    return StreamingResponse(
        store.iter_object(key),
        media_type="application/gzip",
        headers={
            "Content-Length": str(size),
            "Content-Disposition": f'attachment; filename="{filename}"',
            "Cache-Control": "private, max-age=3600",
        },
    )


@router.get("/runner/v1/shards/{shard_id}/tasks")
def shard_tasks(
    shard_id: str,
    eval_run_id: Annotated[str, Query()],
    attempt: Annotated[int, Query(ge=1)],
    dispatch_key: Annotated[str, Query()],
    session: Session = Depends(get_session),
    settings: Settings = Depends(get_settings),
    token_claims: dict | None = Depends(require_case_token),
) -> dict:
    """Frozen per-case task view for the runner (M3-04).

    The task manifest stays contract v1 (opaque case IDs); this companion reads
    the problem statement, repo/base commit and scoring materials under the
    same attempt-bound short-term token.
    """

    row = session.scalar(
        select(Outbox).where(
            Outbox.topic == SHARD_DISPATCH_TOPIC,
            Outbox.dispatch_key == dispatch_key,
        )
    )
    expected_key = f"{eval_run_id}:{shard_id}:{attempt}"
    if (
        row is None
        or row.dispatch_key != expected_key
        or row.payload_json.get("shard_id") != shard_id
        or int(row.payload_json.get("attempt", -1)) != attempt
    ):
        raise HTTPException(
            status_code=404,
            detail=error_detail("shard_dispatch_not_found", "分片派发记录不存在"),
        )
    run = session.get(EvalRun, row.aggregate_id)
    if run is None:
        raise HTTPException(status_code=404, detail=error_detail("evaluation_not_found", "评测不存在"))
    cases = list(
        session.scalars(
            select(EvalCaseRun)
            .where(EvalCaseRun.eval_run_id == run.id)
            .order_by(EvalCaseRun.ordinal)
        )
    )
    shard_cases = [
        case
        for case in cases
        if session.scalar(
            select(EvalCaseAttempt.id).where(
                EvalCaseAttempt.eval_case_run_id == case.id,
                EvalCaseAttempt.shard_id == shard_id,
                EvalCaseAttempt.attempt_no == attempt,
            )
        )
        is not None
    ]
    if not shard_cases:
        raise HTTPException(status_code=404, detail=error_detail("shard_cases_not_found", "分片没有用例"))
    first_attempt = session.scalar(
        select(EvalCaseAttempt).where(
            EvalCaseAttempt.eval_case_run_id == shard_cases[0].id,
            EvalCaseAttempt.shard_id == shard_id,
            EvalCaseAttempt.attempt_no == attempt,
        )
    )
    _check_token_bindings(token_claims, case_run=shard_cases[0], attempt=first_attempt)
    gateway_base = settings.runner_callback_base_url.rstrip("/")
    dataset_version = session.get(DatasetVersion, run.dataset_version_id) if run.dataset_version_id else None
    dataset = session.get(Dataset, dataset_version.dataset_id) if dataset_version else None
    try:
        shard_manifest = json.loads(row.payload_json.get("manifest_text") or "{}")
    except (TypeError, ValueError):
        shard_manifest = {}
    # M8-14: the public listener authenticates with a short-lived token instead
    # of static proxy credentials. It reuses the case-token TTL so the
    # credential outlives the whole case plus the upload grace; the proxy only
    # checks signature/expiry/scope and never sees the run bindings.
    egress_proxy = settings.runner_egress_proxy or None
    egress_token = None
    if egress_proxy:
        egress_token = issue_short_token(
            {
                "eval_run_id": run.id,
                "shard_id": shard_id,
                "attempt": attempt,
                "pool_id": run.resource_pool_id or "default",
                "scope": "egress",
            },
            effective_task_secret(settings),
            ttl_seconds=_case_token_ttl(run),
        )
    def _case_task(case: EvalCaseRun) -> dict:
        # M8-25: SWE-bench needs one environment image per instance; the
        # version-level image remains the fallback. M8 (#273): the same
        # resolved image drives the OSS tarball descriptor so the runner can
        # load it before trying the public registry chain.
        image = (case.task_json or {}).get("environment_image") or (
            dataset_version.environment_image if dataset_version else None
        )
        return {
            "case_run_id": case.id,
            "case_key": case.case_key,
            "prompt": (case.task_json or {}).get("problem_statement", ""),
            # M8-07: the suffix frozen on the run is appended by the runner.
            "prompt_suffix": run.prompt_suffix or "",
            "repo": (case.task_json or {}).get("repo"),
            "base_commit": (case.task_json or {}).get("base_commit"),
            # Issue #445: the dataset adapter selects the repo test command
            # from the upstream version (Django 1.9 vs later).
            "version": (case.task_json or {}).get("version"),
            "environment_image": image,
            "image_tarball": dataset_image_tarballs.task_image_tarball(settings, image),
            "test_patch": (case.task_json or {}).get("test_patch"),
            "expected_metrics": (case.task_json or {}).get("expected_metrics", {}),
        }

    # M8 (#475): the budget is frozen on the run. Legacy rows created before
    # the column existed fall back to the live credential, which keeps the
    # aliyun-bailian provider default working without a backfill.
    budget_config = (
        session.get(ModelConfig, run.model_config_id)
        if run.model_config_id
        else None
    )
    model_budget = run.model_limits_json or resolve_model_budget(budget_config)
    return {
        "ok": True,
        "eval_run_id": run.id,
        "shard_id": shard_id,
        "attempt": attempt,
        "runtime": {
            "key": run.runtime_key or "claude-code",
            "version": run.runtime_version,
        },
        "model": {
            "name": run.model_name,
            "openai_base_url": f"{gateway_base}/model-gateway/v1",
            "anthropic_base_url": f"{gateway_base}/model-gateway/anthropic",
            "output_token_accounting": model_budget.get(
                "output_token_accounting", "provider_default"
            ),
            "max_output_tokens": model_budget.get("max_output_tokens"),
            "max_thinking_tokens": model_budget.get("max_thinking_tokens"),
        },
        # M8-31: run-wide agentic turn cap consumed by the runner env.
        "max_turns": run.max_turns or DEFAULT_MAX_TURNS,
        # M8-32: run-wide Agent wall-clock budget consumed by the runner env.
        "agent_timeout_seconds": (
            run.agent_timeout_seconds or DEFAULT_AGENT_TIMEOUT_SECONDS
        ),
        # M8-33: ordered public registry sources for runtime image fallback.
        "image_sources": shard_manifest.get("image_sources", []),
        "execution_image_digest": run.execution_image_digest,
        "scoring_image_digest": run.scoring_image_digest,
        "environment_image": dataset_version.environment_image if dataset_version else None,
        "adapter_key": dataset.adapter_key if dataset else "swebench",
        "asset_snapshot": asset_service.task_asset_payload(run.asset_snapshot_json, settings),
        # M8-14: run-wide forward proxy for GitHub egress plus its short-lived
        # credential. None keeps the runner on the direct-network path; the
        # token is only issued when the proxy is configured.
        "egress_proxy": egress_proxy,
        "egress_token": egress_token,
        "cases": [_case_task(case) for case in shard_cases],
    }
