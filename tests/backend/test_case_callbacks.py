"""M2-05 acceptance core: started/heartbeat/uploads/completed/failed callbacks.

验收 3 的钉子：
- 重复回调（同 event_id / 同 sequence）→ 幂等去重，不重复推进、不重复计数。
- 乱序回调（低 sequence 心跳、终态后的心跳/started、旧 attempt）→ 409 保持
  状态不回退。
- 对象缺失 → attempt artifact_missing + case failed，绝不标完整成功。
- Runner 失败（不可重试）→ case/run 失败；可重试且未达上限 → 新 attempt +
  新 dispatch（旧 attempt 保持 failed，不产生重复 attempt）。
- 平台短期 token（M2-04 遗留 b）：配置 RUNNER_TASK_SECRET 后回调必须携带
  与 attempt 绑定的平台签发 token。
"""

from __future__ import annotations

import json
from datetime import UTC, datetime, timedelta
from hashlib import sha256

from app.config import get_settings
from app.models import EvalCaseAttempt, EvalCaseRun, EvalEvent, EvalRun, Outbox, Runner
from app.seed import ensure_default_scope
from app.services import evaluations, reconciler
from app.services.short_token import issue_short_token
from case_helpers import (
    SECRET,
    auth,
    case_url,
    completion_body,
    failure_body,
    heartbeat_body,
    started_body,
    upload_body,
)
from fastapi.testclient import TestClient
from object_stub import StubObjectStore
from sqlalchemy.orm import Session


def attempt_rows(env: dict, case_run_id: str) -> list[EvalCaseAttempt]:
    env["session"].expire_all()  # callbacks commit in the app's session
    return (
        env["session"]
        .query(EvalCaseAttempt)
        .filter(EvalCaseAttempt.eval_case_run_id == case_run_id)
        .order_by(EvalCaseAttempt.attempt_no)
        .all()
    )


def run_row(env: dict) -> EvalRun:
    env["session"].expire_all()
    return env["session"].query(EvalRun).filter(EvalRun.id == env["run_id"]).one()


# ---------------------------------------------------------------------------
# Started / heartbeat
# ---------------------------------------------------------------------------


def test_started_moves_attempt_and_case_to_running(eval_env, client: TestClient) -> None:
    env = eval_env
    case_run_id = env["cases"]["case-a"]
    response = client.post(
        case_url(env, case_run_id, "started"),
        json=started_body(env, case_run_id),
        headers=auth(env),
    )
    assert response.status_code == 200, response.text
    assert response.json()["status"] == "running"

    attempt = attempt_rows(env, case_run_id)[0]
    assert attempt.status == "running"
    assert attempt.started_at is not None
    case = env["session"].query(EvalCaseRun).filter(EvalCaseRun.id == case_run_id).one()
    assert case.execution_status == "running"
    assert run_row(env).status == "running"

    # duplicate started (same event) is idempotent, no regression
    again = client.post(case_url(env, case_run_id, "started"), json=started_body(env, case_run_id), headers=auth(env))
    assert again.status_code == 200
    assert again.json()["deduped"] is True
    assert len(attempt_rows(env, case_run_id)) == 1


def test_started_binds_runner_from_payload_without_header(
    eval_env, client: TestClient
) -> None:
    """M8-39: the spot runner sends runner_id but no X-Runner-Id header."""

    env = eval_env
    case_run_id = env["cases"]["case-a"]
    headers = auth(env)
    headers.pop("X-Runner-Id", None)
    response = client.post(
        case_url(env, case_run_id, "started"),
        json=started_body(env, case_run_id),
        headers=headers,
    )
    assert response.status_code == 200, response.text

    env["session"].expire_all()
    runner = (
        env["session"]
        .query(Runner)
        .filter(Runner.provider_runner_id == "fixed-linux-eval")
        .one()
    )
    assert runner.busy_case_attempt_id == case_run_id
    assert runner.status == "busy"


def test_started_for_unknown_case_is_404(eval_env, client: TestClient) -> None:
    env = eval_env
    response = client.post(
        case_url(env, "ecr_missing", "started"), json=started_body(env, "ecr_missing"), headers=auth(env)
    )
    assert response.status_code == 404
    assert response.json()["detail"]["error"]["code"] == "case_run_not_found"


def test_heartbeat_updates_sequence_and_rejects_reordering(eval_env, client: TestClient) -> None:
    env = eval_env
    case_run_id = env["cases"]["case-a"]

    first = client.post(case_url(env, case_run_id, "heartbeat"), json=heartbeat_body(case_run_id, 1), headers=auth(env))
    assert first.status_code == 200
    attempt = attempt_rows(env, case_run_id)[0]
    assert attempt.sequence == 1
    assert attempt.status == "running"  # heartbeat on queued attempt promotes

    second = client.post(
        case_url(env, case_run_id, "heartbeat"),
        json=heartbeat_body(case_run_id, 2),
        headers=auth(env),
    )
    assert second.status_code == 200

    duplicate = client.post(
        case_url(env, case_run_id, "heartbeat"),
        json=heartbeat_body(case_run_id, 2),
        headers=auth(env),
    )
    assert duplicate.status_code == 200
    assert duplicate.json()["deduped"] is True

    stale = client.post(case_url(env, case_run_id, "heartbeat"), json=heartbeat_body(case_run_id, 1), headers=auth(env))
    assert stale.status_code == 409
    assert stale.json()["detail"]["error"]["code"] == "stale_sequence"

    attempt = attempt_rows(env, case_run_id)[0]
    assert attempt.sequence == 2  # no regression


def test_future_attempt_is_stale(eval_env, client: TestClient) -> None:
    env = eval_env
    case_run_id = env["cases"]["case-a"]
    response = client.post(
        case_url(env, case_run_id, "heartbeat"),
        json=heartbeat_body(case_run_id, 1, attempt=2),
        headers=auth(env, attempt=2),
    )
    assert response.status_code == 409
    assert response.json()["detail"]["error"]["code"] == "stale_attempt"


# ---------------------------------------------------------------------------
# Uploads + completion with object verification
# ---------------------------------------------------------------------------


def test_uploads_and_completion_close_the_case(eval_env, client: TestClient) -> None:
    env = eval_env
    case_run_id = env["cases"]["case-a"]

    uploads = client.post(case_url(env, case_run_id, "uploads"), json=upload_body(env, case_run_id), headers=auth(env))
    assert uploads.status_code == 200

    completed = client.post(
        case_url(env, case_run_id, "completed"), json=completion_body(env, case_run_id), headers=auth(env)
    )
    assert completed.status_code == 200
    assert completed.json()["status"] == "succeeded"

    attempt = attempt_rows(env, case_run_id)[0]
    assert attempt.status == "succeeded"
    assert attempt.ended_at is not None
    objects = attempt.artifact_manifest_json["objects"]
    assert len(objects) == 1

    case = env["session"].query(EvalCaseRun).filter(EvalCaseRun.id == case_run_id).one()
    assert case.execution_status == "succeeded"
    assert case.result_status == "resolved"
    assert case.duration_ms == 1200


def test_completed_releases_the_bound_runner(eval_env, client: TestClient) -> None:
    """#281: a successful completion frees the fixed Runner for the next run."""

    env = eval_env
    case_run_id = env["cases"]["case-a"]
    headers = auth(env)
    # The real Runner terminal callback carries no X-Runner-Id; the binding is
    # proven by the started callback and must be released by completion itself.
    headers.pop("X-Runner-Id", None)

    started = client.post(
        case_url(env, case_run_id, "started"),
        json=started_body(env, case_run_id),
        headers=headers,
    )
    assert started.status_code == 200, started.text
    env["session"].expire_all()
    runner = (
        env["session"]
        .query(Runner)
        .filter(Runner.provider_runner_id == "fixed-linux-eval")
        .one()
    )
    assert runner.busy_case_attempt_id == case_run_id
    assert runner.status == "busy"

    completed = client.post(
        case_url(env, case_run_id, "completed"),
        json=completion_body(env, case_run_id),
        headers=headers,
    )
    assert completed.status_code == 200, completed.text

    env["session"].expire_all()
    runner = (
        env["session"]
        .query(Runner)
        .filter(Runner.provider_runner_id == "fixed-linux-eval")
        .one()
    )
    assert runner.busy_case_attempt_id is None
    assert runner.status == "online"


def test_duplicate_completion_is_idempotent(eval_env, client: TestClient) -> None:
    env = eval_env
    case_run_id = env["cases"]["case-a"]
    body = completion_body(env, case_run_id)
    first = client.post(case_url(env, case_run_id, "completed"), json=body, headers=auth(env))
    assert first.status_code == 200
    run_before = run_row(env)
    succeeded_before = run_before.succeeded_count

    second = client.post(case_url(env, case_run_id, "completed"), json=body, headers=auth(env))
    assert second.status_code == 200
    assert second.json()["deduped"] is True
    run_after = run_row(env)
    assert run_after.succeeded_count == succeeded_before
    assert run_after.status == "queued"  # case-b still queued; run not final

    events = (
        env["session"]
        .query(EvalEvent)
        .filter(EvalEvent.eval_case_run_id == case_run_id, EvalEvent.event_type == "case.completed")
        .all()
    )
    assert len(events) == 1


def test_completion_with_missing_object_marks_artifact_missing(eval_env, client: TestClient) -> None:
    env = eval_env
    case_run_id = env["cases"]["case-a"]
    missing = {"object_key": "evaluations/ghost/objects/deadbeef", "sha256": "0" * 64, "size": 10}
    body = completion_body(env, case_run_id, score=missing)

    response = client.post(case_url(env, case_run_id, "completed"), json=body, headers=auth(env))
    assert response.status_code == 409
    assert response.json()["detail"]["error"]["code"] == "artifact_missing"

    attempt = attempt_rows(env, case_run_id)[0]
    assert attempt.status == "artifact_missing"
    case = env["session"].query(EvalCaseRun).filter(EvalCaseRun.id == case_run_id).one()
    assert case.execution_status == "failed"
    assert case.error_code == "artifact_missing"
    run = run_row(env)
    assert run.failed_count == 1  # diagnosable at case/attempt level, not silently queued
    assert run.status == "queued"  # case-b never dispatched in this scenario → run not final

    # Terminal: a retry with a valid object cannot resurrect the attempt.
    late = client.post(
        case_url(env, case_run_id, "completed"), json=completion_body(env, case_run_id), headers=auth(env)
    )
    assert late.status_code == 409
    assert attempt_rows(env, case_run_id)[0].status == "artifact_missing"


def test_completed_after_cancel_does_not_regress(
    eval_env, client: TestClient, configure_settings
) -> None:
    """M4-02 A2: a started attempt is force-cancelled after the cancel grace
    period; a late completion from that terminal attempt is stale, keeps the
    audit trail and never regresses the cancelled run."""

    env = eval_env
    configure_settings(GITHUB_TOKEN="gh-token")
    case_run_id = env["cases"]["case-a"]
    started = client.post(
        case_url(env, case_run_id, "started"),
        json=started_body(env, case_run_id),
        headers=auth(env),
    )
    assert started.status_code == 200, started.text

    session = env["session"]
    session.expire_all()
    run = session.get(EvalRun, env["run_id"])
    run.github_run_id = "4242"  # avoid a workflow-run lookup in this test
    session.commit()
    now = datetime.now(UTC)
    evaluations.cancel_evaluation(session, run_id=env["run_id"], now=now)
    assert session.get(EvalRun, env["run_id"]).status == "cancelling"
    assert attempt_rows(env, case_run_id)[0].status == "running"

    counts = reconciler.reconcile(
        session,
        settings=get_settings(),
        now=now + timedelta(seconds=get_settings().eval_cancel_grace_seconds + 1),
        transport=lambda _url, **_kwargs: (202, ""),
    )
    assert counts["cancelled"] == 1
    assert attempt_rows(env, case_run_id)[0].status == "cancelled"
    assert run_row(env).status == "cancelled"

    response = client.post(
        case_url(env, case_run_id, "completed"), json=completion_body(env, case_run_id), headers=auth(env)
    )
    assert response.status_code == 409
    assert response.json()["detail"]["error"]["code"] == "stale_attempt"
    assert run_row(env).status == "cancelled"
    assert attempt_rows(env, case_run_id)[0].status == "cancelled"

    # Audit: the original started event survives, no completion is recorded.
    session.expire_all()
    events = (
        session.query(EvalEvent)
        .filter(EvalEvent.eval_case_run_id == case_run_id)
        .all()
    )
    assert any(event.event_type == "case.started" for event in events)
    assert not any(event.event_type == "case.completed" for event in events)


# ---------------------------------------------------------------------------
# Runner failure + retryable new attempt
# ---------------------------------------------------------------------------


def test_non_retryable_runner_failure_fails_case_and_run(eval_env, client: TestClient) -> None:
    env = eval_env
    case_run_id = env["cases"]["case-a"]
    client.post(case_url(env, case_run_id, "started"), json=started_body(env, case_run_id), headers=auth(env))

    response = client.post(
        case_url(env, case_run_id, "failed"), json=failure_body(case_run_id), headers=auth(env)
    )
    assert response.status_code == 200
    assert response.json()["status"] == "failed"

    assert len(attempt_rows(env, case_run_id)) == 1  # no duplicate attempt
    attempt = attempt_rows(env, case_run_id)[0]
    assert attempt.status == "failed"
    assert attempt.error_code == "runtime_error"
    case = env["session"].query(EvalCaseRun).filter(EvalCaseRun.id == case_run_id).one()
    assert case.execution_status == "failed"
    run = run_row(env)
    assert run.status == "running"  # case-b not closed yet

    # close case-b successfully → mixed terminal outcome is partial
    case_b = env["cases"]["case-b"]
    ok = client.post(
        case_url(env, case_b, "completed"), json=completion_body(env, case_b), headers=auth(env)
    )
    assert ok.status_code == 200, ok.text
    run = run_row(env)
    assert run.status == "partial"
    assert run.succeeded_count == 1 and run.failed_count == 1


def test_retryable_failure_creates_exactly_one_new_attempt_and_dispatch(
    eval_env, client: TestClient
) -> None:
    env = eval_env
    case_run_id = env["cases"]["case-a"]
    client.post(case_url(env, case_run_id, "started"), json=started_body(env, case_run_id), headers=auth(env))
    body = failure_body(case_run_id, retryable=True, error_code="callback_retryable")

    first = client.post(case_url(env, case_run_id, "failed"), json=body, headers=auth(env))
    assert first.status_code == 200
    assert first.json()["retry_queued"] is True
    assert first.json()["status"] == "failed"  # attempt itself is terminal

    rows = attempt_rows(env, case_run_id)
    assert [r.attempt_no for r in rows] == [1, 2]
    assert rows[0].status == "failed"  # old attempt preserved for diagnosis
    assert rows[1].status == "pending"
    assert rows[1].dispatch_key != rows[0].dispatch_key

    case = env["session"].query(EvalCaseRun).filter(EvalCaseRun.id == case_run_id).one()
    assert case.execution_status == "queued"
    assert case.latest_attempt_no == 2

    # Exactly one new outbox row with a contract-valid payload for attempt 2.
    from app.runner_contracts import validate_payload

    retry_rows = env["session"].query(Outbox).all()
    retry = [r for r in retry_rows if r.payload_json.get("attempt") == 2]
    assert len(retry) == 1
    retry_payload = retry[0].payload_json
    retry_client_payload = retry_payload["client_payload"]
    validate_payload("dispatch", retry_client_payload)
    # M8-51 (#323) option C: a retry uses the same minimal 1.1 shape; the
    # digest/expiry stay on the outbox row for the manifest descriptor.
    assert retry_client_payload["schema_version"] == "1.1"
    assert set(retry_client_payload) == {
        "schema_version",
        "eval_run_id",
        "shard_id",
        "attempt",
        "dispatch_key",
        "manifest_url",
        "runs_on",
        "job_timeout_minutes",
    }
    assert "manifest_digest" not in retry_client_payload
    assert "expires_at" not in retry_client_payload
    assert retry_payload["manifest_digest"].startswith("sha256:")
    assert retry_payload["expires_at"]
    assert retry_client_payload["shard_id"].startswith(env["shard"])
    import json

    retry_manifest = json.loads(retry[0].payload_json["manifest_text"])
    # #485: retries rebuild the manifest too, so it must stay contract-valid
    # and never carry registry auth.
    validate_payload("manifest", retry_manifest)
    assert all("auth" not in source for source in retry_manifest["image_sources"])
    # M8-36: attempt 2 carries the same run-wide fields as attempt 1; leaving
    # image_sources out silently falls back to Docker Hub.
    assert "image_sources" in retry_manifest
    assert isinstance(retry_manifest["image_sources"], list)
    assert retry_manifest["max_turns"]
    assert retry_manifest["agent_timeout_seconds"] == 1800

    # duplicate retry callback (same event_id) must not create a third attempt
    duplicate = client.post(case_url(env, case_run_id, "failed"), json=body, headers=auth(env))
    assert duplicate.status_code == 200
    assert duplicate.json()["deduped"] is True
    assert [r.attempt_no for r in attempt_rows(env, case_run_id)] == [1, 2]


def test_retryable_failure_at_max_attempts_is_terminal(
    session: Session, client: TestClient, configure_settings
) -> None:
    configure_settings(RUNNER_TASK_SECRET=SECRET)
    ensure_default_scope(session)
    with StubObjectStore() as store:
        configure_settings(S3_ENDPOINT=store.endpoint, S3_ACCESS_KEY="ak", S3_SECRET_KEY="sk")
        run, _ = evaluations.create_synthetic_evaluation(
            session,
            name="max attempts",
            case_keys=["only"],
            idempotency_key="max-att",
            created_by="agent",
            settings=get_settings(),
        )
        case_run = session.query(EvalCaseRun).filter(EvalCaseRun.eval_run_id == run.id).one()
        assert run.max_attempts == 2

        def auth_for(attempt: int) -> dict:
            # Production shape: the runner fetches the retry manifest and gets a
            # token bound to the RETRY shard, not the original one.
            retry_shard = _shard_of(session, case_run.id) if attempt == 1 else (
                session.query(EvalCaseAttempt)
                .filter(EvalCaseAttempt.eval_case_run_id == case_run.id)
                .filter(EvalCaseAttempt.attempt_no == attempt)
                .one()
                .shard_id
            )
            token = issue_short_token(
                {"eval_run_id": run.id, "shard_id": retry_shard, "attempt": attempt},
                SECRET,
                ttl_seconds=600,
            )
            return {"Authorization": f"Bearer {token}"}

        first = client.post(
            f"/runner/v1/case-runs/{case_run.id}/failed",
            json=failure_body(case_run.id, attempt=1, retryable=True),
            headers=auth_for(1),
        )
        assert first.status_code == 200
        assert first.json()["retry_queued"] is True
        assert first.json()["status"] == "failed"

        second = client.post(
            f"/runner/v1/case-runs/{case_run.id}/failed",
            json=failure_body(case_run.id, attempt=2, retryable=True, event_id="evt_only_failed_2"),
            headers=auth_for(2),
        )
        assert second.status_code == 200
        assert second.json()["retry_queued"] is False  # max_attempts exhausted
        assert second.json()["status"] == "failed"

        attempt_numbers = [
            a.attempt_no
            for a in session.query(EvalCaseAttempt)
            .filter(EvalCaseAttempt.eval_case_run_id == case_run.id)
            .all()
        ]
        assert attempt_numbers == [1, 2]  # no attempt 3
        session.expire_all()  # callbacks committed in the app session
        run_row = session.query(EvalRun).filter(EvalRun.id == run.id).one()
        assert run_row.status == "failed"


def _shard_of(session: Session, case_run_id: str) -> str:
    return (
        session.query(EvalCaseAttempt)
        .filter(EvalCaseAttempt.eval_case_run_id == case_run_id)
        .one()
        .shard_id
    )


def _build_app():
    from app.main import app

    return app


# ---------------------------------------------------------------------------
# Short-term token enforcement (M2-04 leftover b)
# ---------------------------------------------------------------------------


def test_callbacks_require_platform_token_when_configured(eval_env, client: TestClient) -> None:
    env = eval_env
    case_run_id = env["cases"]["case-a"]
    body = heartbeat_body(case_run_id, 1)

    missing = client.post(case_url(env, case_run_id, "heartbeat"), json=body)
    assert missing.status_code == 401
    assert missing.json()["detail"]["error"]["code"] == "runner_token_invalid"

    wrong = client.post(
        case_url(env, case_run_id, "heartbeat"), json=body, headers={"Authorization": "Bearer v1.bad.bad"}
    )
    assert wrong.status_code == 401

    other_attempt = client.post(
        case_url(env, case_run_id, "heartbeat"),
        json=heartbeat_body(case_run_id, 1, attempt=3),
        headers=auth(env, attempt=3),
    )
    assert other_attempt.status_code in (403, 409)


# ---------------------------------------------------------------------------
# Manifest endpoint + token issuance
# ---------------------------------------------------------------------------


def test_manifest_endpoint_serves_stored_manifest_and_token(eval_env, client: TestClient) -> None:
    env = eval_env
    from app.models import Outbox

    dispatch_key = env["session"].query(Outbox).first().dispatch_key
    shard = env["shard"]

    response = client.get(
        f"/runner/v1/shards/{shard}/manifest",
        params={"eval_run_id": env["run_id"], "attempt": 1, "dispatch_key": dispatch_key},
    )
    assert response.status_code == 200
    served = response.content.decode()
    stored = env["session"].query(Outbox).first().payload_json["manifest_text"]
    assert served == stored  # byte-stable: digest stays valid for the runner
    validate = json.loads(served)
    assert validate["cases"][0]["case_run_id"] in env["cases"].values()

    token_header = response.headers.get("X-Runner-Task-Token")
    assert token_header
    from app.services.short_token import verify_short_token

    claims = verify_short_token(token_header, SECRET)
    assert claims["eval_run_id"] == env["run_id"]
    assert claims["shard_id"] == shard
    assert claims["attempt"] == 1
    assert claims["exp"] > datetime.now(UTC).timestamp() + 60


def test_manifest_endpoint_rejects_wrong_dispatch_key(eval_env, client: TestClient) -> None:
    env = eval_env
    response = client.get(
        f"/runner/v1/shards/{env['shard']}/manifest",
        params={"eval_run_id": env["run_id"], "attempt": 1, "dispatch_key": "forged"},
    )
    assert response.status_code in (404, 409)


def test_manifest_endpoint_refuses_cancelled_run(eval_env, client: TestClient) -> None:
    env = eval_env
    from app.models import Outbox

    evaluations.cancel_evaluation(env["session"], run_id=env["run_id"])
    dispatch_key = env["session"].query(Outbox).first().dispatch_key
    response = client.get(
        f"/runner/v1/shards/{env['shard']}/manifest",
        params={"eval_run_id": env["run_id"], "attempt": 1, "dispatch_key": dispatch_key},
    )
    assert response.status_code == 409


def test_case_callbacks_unified_on_platform_token(eval_env, client, configure_settings) -> None:
    """M2-04 遗留 b 收口：case 回调只认平台签发的短期 token——runner 面共享
    token（RUNNER_HEARTBEAT_TOKEN）不再守卫 case 端点（它只守卫 Runner 心跳）。"""

    env = eval_env
    case_run_id = env["cases"]["case-a"]
    configure_settings(RUNNER_HEARTBEAT_TOKEN="plane-token", RUNNER_TASK_SECRET=SECRET)

    # 平台短期 token：200（无需 runner 面 token）
    ok = client.post(
        case_url(env, case_run_id, "started"),
        json=started_body(env, case_run_id, event_id="evt_unified_started"),
        headers=auth(env),
    )
    assert ok.status_code == 200, ok.text

    # 只有 runner 面 token：401（case 端点不再接受它）
    plane_only = client.post(
        case_url(env, case_run_id, "heartbeat"),
        json=heartbeat_body(case_run_id, 1),
        headers={"Authorization": "Bearer plane-token"},
    )
    assert plane_only.status_code == 401
    assert plane_only.json()["detail"]["error"]["code"] == "runner_token_invalid"

    # 无 token：401
    missing = client.post(
        case_url(env, case_run_id, "heartbeat"), json=heartbeat_body(case_run_id, 1)
    )
    assert missing.status_code == 401


def test_completion_clears_case_error_fields(eval_env, client) -> None:
    """成功完成应清掉旧失败 attempt 遗留在 case 行上的 error 字段。"""

    env = eval_env
    case_run_id = env["cases"]["case-a"]
    client.post(case_url(env, case_run_id, "started"), json=started_body(env, case_run_id), headers=auth(env))
    failed = client.post(
        case_url(env, case_run_id, "failed"),
        json=failure_body(case_run_id, retryable=True),
        headers=auth(env),
    )
    assert failed.json()["retry_queued"] is True

    # 重试 attempt（attempt_no=2）成功完成——token 绑定重试分片（生产形态）
    retry_shard = (
        env["session"].query(EvalCaseAttempt)
        .filter(EvalCaseAttempt.eval_case_run_id == case_run_id)
        .filter(EvalCaseAttempt.attempt_no == 2)
        .one()
        .shard_id
    )
    retry_token = issue_short_token(
        {"eval_run_id": env["run_id"], "shard_id": retry_shard, "attempt": 2},
        SECRET,
        ttl_seconds=600,
    )
    completion = completion_body(env, case_run_id, attempt=2)
    completion["event_id"] = "evt_retry_completed"
    ok = client.post(
        case_url(env, case_run_id, "completed"),
        json=completion,
        headers={"Authorization": f"Bearer {retry_token}"},
    )
    assert ok.status_code == 200, ok.text

    env["session"].expire_all()
    case = env["session"].query(EvalCaseRun).filter(EvalCaseRun.id == case_run_id).one()
    assert case.execution_status == "succeeded"
    assert case.error_code is None
    assert case.error_summary is None


def test_manual_retry_started_is_not_a_sequence_conflict(
    eval_env, client: TestClient
) -> None:
    """M8-44 (#306): manual retry must not occupy the new attempt's sequence 0."""

    env = eval_env
    case_run_id = env["cases"]["case-a"]
    client.post(
        case_url(env, case_run_id, "started"),
        json=started_body(env, case_run_id),
        headers=auth(env),
    )
    failed = client.post(
        case_url(env, case_run_id, "failed"),
        json=failure_body(case_run_id, retryable=False),
        headers=auth(env),
    )
    assert failed.status_code == 200

    retried = client.post(f"/api/v1/eval-case-runs/{case_run_id}/retry")
    assert retried.status_code == 200, retried.text

    env["session"].expire_all()
    attempt2 = (
        env["session"].query(EvalCaseAttempt)
        .filter(EvalCaseAttempt.eval_case_run_id == case_run_id)
        .filter(EvalCaseAttempt.attempt_no == 2)
        .one()
    )
    retry_token = issue_short_token(
        {"eval_run_id": env["run_id"], "shard_id": attempt2.shard_id, "attempt": 2},
        SECRET,
        ttl_seconds=600,
    )
    headers = {"Authorization": f"Bearer {retry_token}"}
    started = client.post(
        case_url(env, case_run_id, "started"),
        json=started_body(env, case_run_id, attempt=2),
        headers=headers,
    )
    assert started.status_code == 200, started.text
    assert started.json()["deduped"] is False

    retry_event = (
        env["session"]
        .query(EvalEvent)
        .filter(EvalEvent.event_type == "case.retry_requested")
        .one()
    )
    assert retry_event.attempt_no == 2
    assert retry_event.sequence == 1_000_100
    assert retry_event.payload_json["new_attempt_no"] == 2

    # The console event reader accepts the reserved positive sequence.
    events_response = client.get(f"/api/v1/evaluations/{env['run_id']}/events")
    assert events_response.status_code == 200, events_response.text
    assert any(
        item["sequence"] == 1_000_100 and item["event_type"] == "case.retry_requested"
        for item in events_response.json()["items"]
    )

    completed = client.post(
        case_url(env, case_run_id, "completed"),
        json=completion_body(env, case_run_id, attempt=2),
        headers=headers,
    )
    assert completed.status_code == 200, completed.text


def test_started_recovers_legacy_retry_event_collision(
    eval_env, client: TestClient
) -> None:
    """Attempts created before the deploy still carry retry_requested at seq 0."""

    env = eval_env
    case_run_id = env["cases"]["case-a"]
    client.post(
        case_url(env, case_run_id, "started"),
        json=started_body(env, case_run_id),
        headers=auth(env),
    )
    client.post(
        case_url(env, case_run_id, "failed"),
        json=failure_body(case_run_id, retryable=False),
        headers=auth(env),
    )
    assert client.post(f"/api/v1/eval-case-runs/{case_run_id}/retry").status_code == 200

    env["session"].expire_all()
    attempt2 = (
        env["session"].query(EvalCaseAttempt)
        .filter(EvalCaseAttempt.eval_case_run_id == case_run_id)
        .filter(EvalCaseAttempt.attempt_no == 2)
        .one()
    )
    # Simulate a row written before the deploy: the manual retry event still
    # occupies sequence 0 on the new attempt.
    legacy_event = (
        env["session"]
        .query(EvalEvent)
        .filter(EvalEvent.event_type == "case.retry_requested")
        .one()
    )
    legacy_event.sequence = 0
    env["session"].commit()

    retry_token = issue_short_token(
        {"eval_run_id": env["run_id"], "shard_id": attempt2.shard_id, "attempt": 2},
        SECRET,
        ttl_seconds=600,
    )
    headers = {"Authorization": f"Bearer {retry_token}"}
    started = client.post(
        case_url(env, case_run_id, "started"),
        json=started_body(env, case_run_id, attempt=2),
        headers=headers,
    )
    assert started.status_code == 200, started.text

    # A relocation into heartbeat sequence 1 would now collide with the first
    # heartbeat; the reserved positive range must leave 1 free.
    heartbeat = client.post(
        case_url(env, case_run_id, "heartbeat"),
        json=heartbeat_body(case_run_id, sequence=1, attempt=2),
        headers=headers,
    )
    assert heartbeat.status_code == 200, heartbeat.text

    env["session"].expire_all()
    events = (
        env["session"]
        .query(EvalEvent)
        .filter(EvalEvent.eval_case_run_id == case_run_id)
        .filter(EvalEvent.attempt_no == 2)
        .order_by(EvalEvent.sequence)
        .all()
    )
    by_type = {event.event_type: event for event in events}
    assert by_type["case.started"].sequence == 0
    assert by_type["case.retry_requested"].sequence == 1_000_100
    assert by_type["case.heartbeat"].sequence == 1


def test_bootstrap_failure_before_started_retries_immediately(
    eval_env, client: TestClient
) -> None:
    """M8-44 (#306): a job that dies before started settles as retryable."""

    env = eval_env
    case_run_id = env["cases"]["case-a"]
    body = failure_body(
        case_run_id,
        retryable=True,
        error_code="runner_bootstrap_failed",
        event_id="evt_bootstrap_failed",
    )
    body["sequence"] = 1_000_002
    body["phase"] = "bootstrap"

    response = client.post(
        case_url(env, case_run_id, "failed"), json=body, headers=auth(env)
    )
    assert response.status_code == 200, response.text
    assert response.json()["retry_queued"] is True

    rows = attempt_rows(env, case_run_id)
    assert [row.attempt_no for row in rows] == [1, 2]
    assert rows[0].status == "failed"
    assert rows[0].error_code == "runner_bootstrap_failed"
    assert rows[0].phase == "bootstrap"
    assert rows[1].status == "pending"

    env["session"].expire_all()
    case = env["session"].query(EvalCaseRun).filter(EvalCaseRun.id == case_run_id).one()
    assert case.execution_status == "queued"
    event = (
        env["session"]
        .query(EvalEvent)
        .filter(EvalEvent.eval_case_run_id == case_run_id)
        .filter(EvalEvent.event_type == "case.failed")
        .one()
    )
    assert event.payload_json["error_code"] == "runner_bootstrap_failed"
    assert event.payload_json["phase"] == "bootstrap"
    assert event.payload_json["retryable"] is True


# ---------------------------------------------------------------------------
# M8 (#375): structured failure detail + retryable completed execution failure
# ---------------------------------------------------------------------------


def _completion_with_report(
    env: dict,
    case_run_id: str,
    report_entry: dict,
    *,
    failure: dict | None = None,
    execution_status: str = "failed",
) -> dict:
    """Register a real readable score report and return the completion body."""

    case = env["session"].query(EvalCaseRun).filter(EvalCaseRun.id == case_run_id).one()
    raw = json.dumps({case.case_key: report_entry}).encode()
    digest = sha256(raw).hexdigest()
    object_key = f"evaluations/{env['run_id']}/objects/{digest}"
    env["store"].add_bytes(object_key, raw)
    body = completion_body(
        env,
        case_run_id,
        score={"object_key": object_key, "sha256": digest, "size": len(raw)},
    )
    body["execution_status"] = execution_status
    body["result_status"] = "not_scored"
    if failure is not None:
        body["failure"] = failure
    return body


def test_quota_failure_detail_reaches_case_and_does_not_retry(
    eval_env, client: TestClient
) -> None:
    env = eval_env
    case_run_id = env["cases"]["case-a"]
    failure = {
        "code": "model_quota_exhausted",
        "message": "MiniMax 429 rate_limit_error：已达到 Token Plan 用量上限 (2056)",
        "phase": "executing",
        "request_id": "req-2056",
        "http_status": 429,
        "retryable": False,
    }
    body = _completion_with_report(
        env,
        case_run_id,
        {
            "resolved": False,
            "error": "model_quota_exhausted",
            "message": failure["message"],
            "failure": failure,
            "tests_status": {
                "FAIL_TO_PASS": {"success": [], "failure": []},
                "PASS_TO_PASS": {"success": [], "failure": []},
            },
        },
        failure=failure,
    )
    response = client.post(case_url(env, case_run_id, "completed"), json=body, headers=auth(env))
    assert response.status_code == 200, response.text
    assert response.json()["status"] == "failed"

    env["session"].expire_all()
    attempt = attempt_rows(env, case_run_id)[0]
    case = env["session"].query(EvalCaseRun).filter(EvalCaseRun.id == case_run_id).one()
    assert attempt.failure_detail_json == failure
    assert case.failure_detail_json == failure
    assert case.error_summary == failure["message"]
    assert case.execution_status == "failed"
    # Permanent quota exhaustion must not consume another attempt.
    assert len(attempt_rows(env, case_run_id)) == 1


def test_retryable_completed_failure_queues_exactly_one_new_attempt(
    eval_env, client: TestClient
) -> None:
    env = eval_env
    case_run_id = env["cases"]["case-a"]
    failure = {
        "code": "model_rate_limited",
        "message": "模型供应商 429 限流：请重试",
        "phase": "executing",
        "request_id": "req-429",
        "http_status": 429,
        "retryable": True,
    }
    body = _completion_with_report(
        env,
        case_run_id,
        {
            "resolved": False,
            "error": "model_rate_limited",
            "message": failure["message"],
            "failure": failure,
            "tests_status": {
                "FAIL_TO_PASS": {"success": [], "failure": []},
                "PASS_TO_PASS": {"success": [], "failure": []},
            },
        },
        failure=failure,
    )
    response = client.post(case_url(env, case_run_id, "completed"), json=body, headers=auth(env))
    assert response.status_code == 200, response.text

    rows = attempt_rows(env, case_run_id)
    assert [row.attempt_no for row in rows] == [1, 2]
    assert rows[0].status == "failed"
    assert rows[0].failure_detail_json == failure
    assert rows[1].status == "pending"
    case = env["session"].query(EvalCaseRun).filter(EvalCaseRun.id == case_run_id).one()
    assert case.execution_status == "queued"
    assert case.failure_detail_json == failure
    events = (
        env["session"]
        .query(EvalEvent)
        .filter(EvalEvent.eval_case_run_id == case_run_id)
        .all()
    )
    assert any(event.event_type == "case.retry_queued" for event in events)


def test_legacy_score_message_is_kept_in_error_summary(eval_env, client: TestClient) -> None:
    env = eval_env
    case_run_id = env["cases"]["case-a"]
    body = _completion_with_report(
        env,
        case_run_id,
        {
            "resolved": False,
            "error": "asset_source_install_failed",
            "message": "npm error code EEXIST：/testbed/node_modules already exists",
            "tests_status": {
                "FAIL_TO_PASS": {"success": [], "failure": []},
                "PASS_TO_PASS": {"success": [], "failure": []},
            },
        },
    )
    response = client.post(case_url(env, case_run_id, "completed"), json=body, headers=auth(env))
    assert response.status_code == 200, response.text

    env["session"].expire_all()
    case = env["session"].query(EvalCaseRun).filter(EvalCaseRun.id == case_run_id).one()
    assert "npm error code EEXIST" in (case.error_summary or "")
    assert case.failure_detail_json["code"] == "asset_source_install_failed"
    assert len(attempt_rows(env, case_run_id)) == 1
