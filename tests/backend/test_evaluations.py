"""M2-05 minimal synthetic evaluation CRUD + transactional shard outbox.

Creating an evaluation writes run/case/attempt/outbox rows in ONE transaction:
the outbox rows already carry the contract-valid repository_dispatch payload
and the byte-stable manifest text, so a crash right after commit can be
reconciled without regenerating anything (验收 2：事务 outbox 生成分片派发).
"""

from __future__ import annotations

import json
from datetime import UTC, datetime, timedelta

import pytest
from app.config import get_settings
from app.defaults import DEFAULT_PROJECT_ID, DEFAULT_TENANT_ID
from app.models import (
    ATTEMPT_STATUSES,
    Dataset,
    DatasetCase,
    DatasetVersion,
    EvalCaseAttempt,
    EvalCaseRun,
    EvalEvent,
    EvalRun,
    Outbox,
    ResourcePool,
)
from app.runner_contracts import validate_payload
from app.seed import ensure_default_scope
from app.services import dataset_images, evaluations
from app.services.runner_labels import RunnerLabelsMissing
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

CASE_KEYS = ["case-alpha", "case-beta", "case-gamma"]


@pytest.fixture
def seeded(session: Session) -> Session:
    ensure_default_scope(session)
    return session


def create_eval(
    session: Session,
    *,
    case_keys: list[str] | None = None,
    shard_size: int | None = None,
    idempotency_key: str | None = None,
    max_turns: int | None = None,
    agent_timeout_seconds: int | None = None,
    dataset_version_id: str | None = None,
    now: datetime | None = None,
):
    settings = get_settings()
    return evaluations.create_synthetic_evaluation(
        session,
        name="合成冒烟",
        case_keys=case_keys or CASE_KEYS,
        shard_size=shard_size,
        idempotency_key=idempotency_key,
        created_by="agent",
        max_turns=max_turns,
        agent_timeout_seconds=agent_timeout_seconds,
        dataset_version_id=dataset_version_id,
        settings=settings,
        now=now,
    )


def seed_dataset_version(
    session: Session, *, agent_timeout_seconds: int = 1800
) -> DatasetVersion:
    tenant, _workspace, project = ensure_default_scope(session)
    dataset = Dataset(
        tenant_id=tenant.id,
        project_id=project.id,
        slug="dataset-timeout",
        name="Timeout dataset",
        adapter_key="swebench",
    )
    session.add(dataset)
    session.flush()
    version = DatasetVersion(
        tenant_id=tenant.id,
        dataset_id=dataset.id,
        version="v1",
        source_uri="fixture://timeout",
        source_revision="rev-timeout",
        adapter_version="1.0",
        case_count=2,
        status="active",
        agent_timeout_seconds=agent_timeout_seconds,
    )
    session.add(version)
    session.flush()
    for index in range(2):
        session.add(
            DatasetCase(
                tenant_id=tenant.id,
                dataset_version_id=version.id,
                case_key=f"timeout-case-{index}",
                ordinal=index,
                repo="django/django",
                base_commit="c" * 40,
                problem_statement="fix it",
            )
        )
    session.commit()
    return version


# ---------------------------------------------------------------------------
# Creation: one transaction builds run/case/attempt/outbox
# ---------------------------------------------------------------------------


def test_create_builds_run_cases_attempts_and_contract_outbox(
    seeded: Session, configure_settings
) -> None:
    configure_settings(RUNNER_CALLBACK_BASE_URL="http://127.0.0.1:8000")
    run, created = create_eval(seeded, shard_size=2, idempotency_key="idem-1")
    assert created is True
    assert run.status == "queued"
    assert run.total_cases == 3
    assert run.queued_count == 3

    cases = seeded.query(EvalCaseRun).filter(EvalCaseRun.eval_run_id == run.id).all()
    assert [c.case_key for c in sorted(cases, key=lambda c: c.ordinal)] == CASE_KEYS

    attempts = seeded.query(EvalCaseAttempt).all()
    assert len(attempts) == 3
    for attempt in attempts:
        assert attempt.attempt_no == 1
        assert attempt.status == "pending"
        assert attempt.shard_id
        assert attempt.dispatch_key
    assert len({a.dispatch_key for a in attempts}) == 3

    outbox_rows = seeded.query(Outbox).all()
    assert len(outbox_rows) == 2  # 3 cases / shard_size 2 → shards [2, 1]
    for row in outbox_rows:
        assert row.topic == "eval.shard.dispatch"
        assert row.status == "pending"
        assert row.aggregate_id == run.id

        payload = row.payload_json
        client_payload = payload["client_payload"]
        validate_payload("dispatch", client_payload)
        # M8-51 (#323) option C: the dispatch carries exactly the eight fields
        # a job needs before it starts; digest/expiry stay in the outbox row.
        assert client_payload["schema_version"] == "1.1"
        assert set(client_payload) == {
            "schema_version",
            "eval_run_id",
            "shard_id",
            "attempt",
            "dispatch_key",
            "manifest_url",
            "runs_on",
            "job_timeout_minutes",
        }
        assert "manifest_digest" not in client_payload
        assert "expires_at" not in client_payload
        assert client_payload["runs_on"] == ["self-hosted", "linux", "eval"]
        assert client_payload["eval_run_id"] == run.id
        assert client_payload["attempt"] == 1
        assert client_payload["dispatch_key"] == row.dispatch_key

        manifest_text = payload["manifest_text"]
        manifest = json.loads(manifest_text)
        validate_payload("manifest", manifest)
        assert manifest["runs_on"] == ["self-hosted", "linux", "eval"]
        # M8-33: the runtime fallback list is frozen into the manifest.
        assert isinstance(manifest["image_sources"], list)
        assert all({"name", "registry"} <= set(source) for source in manifest["image_sources"])
        import hashlib

        assert payload["manifest_digest"] == (
            "sha256:" + hashlib.sha256(manifest_text.encode()).hexdigest()
        )
        assert payload["expires_at"] > datetime.now(UTC).isoformat()
        assert client_payload["manifest_url"].startswith("http://127.0.0.1:8000/runner/v1/shards/")

        shard_cases = manifest["cases"]
        assert len(shard_cases) >= 1
        for item in shard_cases:
            case_run = seeded.query(EvalCaseRun).filter(EvalCaseRun.id == item["case_run_id"]).one()
            assert case_run.case_key == item["case_key"]
            attempt = (
                seeded.query(EvalCaseAttempt)
                .filter(EvalCaseAttempt.eval_case_run_id == case_run.id)
                .one()
            )
            assert attempt.shard_id == client_payload["shard_id"]

    events = seeded.query(EvalEvent).filter(EvalEvent.eval_run_id == run.id).all()
    assert [e.event_type for e in events] == ["eval.created"]


def test_dispatch_freezes_custom_pool_labels(seeded: Session, configure_settings) -> None:
    """M5-08: a custom-label spot pool must receive its own execute jobs."""

    configure_settings()
    run, _ = create_eval(seeded, shard_size=8, idempotency_key="custom-labels")
    pool = ResourcePool(
        id="pool-custom-labels",
        tenant_id=str(DEFAULT_TENANT_ID),
        project_id=str(DEFAULT_PROJECT_ID),
        name="custom-labels",
        provider_key="aliyun",
        provisioning_mode="spot",
        labels_json={"runs_on": ["self-hosted", "gpu", "eval"]},
    )
    seeded.add(pool)
    seeded.flush()
    run.resource_pool_id = pool.id
    seeded.flush()

    cases = list(
        seeded.scalars(
            select(EvalCaseRun)
            .where(EvalCaseRun.eval_run_id == run.id)
            .order_by(EvalCaseRun.ordinal)
        )
    )
    bundle = evaluations.build_case_dispatches(
        seeded,
        run=run,
        case_runs=cases,
        attempt_no=2,
        shard_size=8,
        shard_prefix="labels",
        settings=get_settings(),
        now=datetime.now(UTC),
    )

    assert bundle.outbox_rows
    for row in bundle.outbox_rows:
        client_payload = row.payload_json["client_payload"]
        manifest = json.loads(row.payload_json["manifest_text"])
        validate_payload("dispatch", client_payload)
        validate_payload("manifest", manifest)
        assert client_payload["runs_on"] == ["self-hosted", "gpu", "eval"]
        assert manifest["runs_on"] == ["self-hosted", "gpu", "eval"]


def test_dispatch_ignores_legacy_fixed_pool_marker(
    seeded: Session, configure_settings
) -> None:
    """A legacy ``{"kind": "fixed"}`` marker must fail, not borrow defaults."""

    configure_settings()
    run, _ = create_eval(seeded, shard_size=8, idempotency_key="legacy-fixed-labels")
    pool = ResourcePool(
        id="pool-legacy-fixed",
        tenant_id=str(DEFAULT_TENANT_ID),
        project_id=str(DEFAULT_PROJECT_ID),
        name="legacy-fixed",
        provider_key="fixed",
        provisioning_mode="fixed",
        labels_json={"kind": "fixed"},
    )
    seeded.add(pool)
    seeded.flush()
    run.resource_pool_id = pool.id
    seeded.flush()

    cases = list(
        seeded.scalars(
            select(EvalCaseRun)
            .where(EvalCaseRun.eval_run_id == run.id)
            .order_by(EvalCaseRun.ordinal)
        )
    )
    with pytest.raises(RunnerLabelsMissing):
        evaluations.build_case_dispatches(
            seeded,
            run=run,
            case_runs=cases,
            attempt_no=2,
            shard_size=8,
            shard_prefix="legacy-fixed",
            settings=get_settings(),
            now=datetime.now(UTC),
        )


def test_fixed_and_spot_job_labels_are_not_subsets(
    seeded: Session, configure_settings
) -> None:
    """#414 regression: fixed jobs must not match any spot runner labels."""

    configure_settings()
    fixed = ResourcePool(
        id="pool-fixed-regression",
        tenant_id=str(DEFAULT_TENANT_ID),
        project_id=str(DEFAULT_PROJECT_ID),
        name="fixed-regression",
        provider_key="fixed",
        provisioning_mode="fixed",
        labels_json={"runs_on": ["self-hosted", "linux", "eval", "pool-fixed-regression"]},
    )
    spot = ResourcePool(
        id="pool-spot-regression",
        tenant_id=str(DEFAULT_TENANT_ID),
        project_id=str(DEFAULT_PROJECT_ID),
        name="spot-regression",
        provider_key="aliyun",
        provisioning_mode="spot",
        labels_json={"runs_on": ["self-hosted", "linux", "eval", "m5-08-spot"]},
    )
    seeded.add_all([fixed, spot])
    seeded.flush()

    run, _ = create_eval(seeded, shard_size=8, idempotency_key="pool-subset-regression")
    run.resource_pool_id = fixed.id
    seeded.flush()
    cases = list(
        seeded.scalars(
            select(EvalCaseRun)
            .where(EvalCaseRun.eval_run_id == run.id)
            .order_by(EvalCaseRun.ordinal)
        )
    )
    bundle = evaluations.build_case_dispatches(
        seeded,
        run=run,
        case_runs=cases,
        attempt_no=2,
        shard_size=8,
        shard_prefix="pool-subset",
        settings=get_settings(),
        now=datetime.now(UTC),
    )

    fixed_labels = set(bundle.outbox_rows[0].payload_json["client_payload"]["runs_on"])
    spot_labels = set(spot.labels_json["runs_on"])
    assert not fixed_labels <= spot_labels
    assert not spot_labels <= fixed_labels


def test_create_with_pool_without_labels_is_invalid(
    seeded: Session, configure_settings
) -> None:
    configure_settings()
    pool = ResourcePool(
        tenant_id=str(DEFAULT_TENANT_ID),
        project_id=str(DEFAULT_PROJECT_ID),
        name="pool-no-labels",
        provider_key="fixed",
        provisioning_mode="fixed",
        labels_json={"kind": "fixed"},
    )
    seeded.add(pool)
    seeded.flush()

    with pytest.raises(evaluations.EvaluationInvalid):
        evaluations.create_synthetic_evaluation(
            seeded,
            name="无标签池",
            case_keys=["case-a"],
            idempotency_key="pool-no-labels",
            created_by="agent",
            resource_pool_id=pool.id,
            settings=get_settings(),
        )


def test_create_is_idempotent_on_client_key(seeded: Session, configure_settings) -> None:
    configure_settings()
    first, created_first = create_eval(seeded, idempotency_key="same-key")
    second, created_second = create_eval(seeded, idempotency_key="same-key")

    assert created_first is True
    assert created_second is False
    assert second.id == first.id
    assert seeded.query(Outbox).count() == 1
    assert seeded.query(EvalCaseRun).count() == len(CASE_KEYS)


@pytest.mark.parametrize(
    "payload",
    [
        {"case_keys": []},
        {"case_keys": ["ok", ""]},
        {"case_keys": [123]},
        {"case_keys": ["x"] * 1001},
        {"shard_size": 0},
        {"shard_size": 300},
    ],
)
def test_api_rejects_invalid_create_payload(seeded: Session, client: TestClient, payload) -> None:
    response = client.post("/api/v1/evaluations", json={"name": "x", **payload})
    assert response.status_code == 422


def test_api_create_returns_run_summary(seeded: Session, client: TestClient) -> None:
    response = client.post(
        "/api/v1/evaluations",
        json={"name": "冒烟", "case_keys": CASE_KEYS, "shard_size": 2, "idempotency_key": "api-1"},
    )
    assert response.status_code == 201
    body = response.json()
    assert body["status"] == "queued"
    assert body["total_cases"] == 3
    assert body["queued_count"] == 3
    assert body["name"] == "冒烟"

    replay = client.post(
        "/api/v1/evaluations",
        json={"name": "冒烟", "case_keys": CASE_KEYS, "shard_size": 2, "idempotency_key": "api-1"},
    )
    assert replay.status_code == 200
    assert replay.json()["id"] == body["id"]


def test_api_create_stores_and_returns_prompt_suffix(
    seeded: Session, client: TestClient
) -> None:
    suffix = "非交互评测；不要向用户提问，自主决策并继续。"
    response = client.post(
        "/api/v1/evaluations",
        json={
            "name": "附加指令",
            "case_keys": ["case-a"],
            "idempotency_key": "api-prompt-suffix",
            "prompt_suffix": suffix,
        },
    )
    assert response.status_code == 201, response.text
    body = response.json()
    assert body["prompt_suffix"] == suffix
    stored = seeded.get(EvalRun, body["id"])
    assert stored is not None
    assert stored.prompt_suffix == suffix

    default = client.post(
        "/api/v1/evaluations",
        json={"case_keys": ["case-b"], "idempotency_key": "api-no-prompt-suffix"},
    )
    assert default.status_code == 201, default.text
    assert default.json()["prompt_suffix"] == ""


def test_api_create_strips_prompt_suffix(seeded: Session, client: TestClient) -> None:
    """Direct create normalizes like the preparation path (M8-07 review 6.1)."""

    response = client.post(
        "/api/v1/evaluations",
        json={
            "case_keys": ["case-a"],
            "idempotency_key": "api-prompt-suffix-trim",
            "prompt_suffix": "  非交互评测；不要提问。 \n",
        },
    )
    assert response.status_code == 201, response.text
    assert response.json()["prompt_suffix"] == "非交互评测；不要提问。"
    stored = seeded.get(EvalRun, response.json()["id"])
    assert stored is not None
    assert stored.prompt_suffix == "非交互评测；不要提问。"

    blank = client.post(
        "/api/v1/evaluations",
        json={
            "case_keys": ["case-b"],
            "idempotency_key": "api-prompt-suffix-blank",
            "prompt_suffix": "   \n\t ",
        },
    )
    assert blank.status_code == 201, blank.text
    assert blank.json()["prompt_suffix"] == ""


def test_api_rejects_prompt_suffix_over_limit(seeded: Session, client: TestClient) -> None:
    response = client.post(
        "/api/v1/evaluations",
        json={"case_keys": ["case-a"], "prompt_suffix": "x" * 4001},
    )
    assert response.status_code == 422


# ---------------------------------------------------------------------------
# M8-31: per-evaluation Claude Code max turns
# ---------------------------------------------------------------------------


def test_api_create_defaults_max_turns_to_200(seeded: Session, client: TestClient) -> None:
    response = client.post(
        "/api/v1/evaluations",
        json={"case_keys": ["case-a"], "idempotency_key": "api-max-turns-default"},
    )
    assert response.status_code == 201, response.text
    assert response.json()["max_turns"] == 200
    stored = seeded.get(EvalRun, response.json()["id"])
    assert stored is not None
    assert stored.max_turns == 200


def test_api_create_stores_custom_max_turns(seeded: Session, client: TestClient) -> None:
    response = client.post(
        "/api/v1/evaluations",
        json={
            "case_keys": ["case-a"],
            "idempotency_key": "api-max-turns-custom",
            "max_turns": 750,
        },
    )
    assert response.status_code == 201, response.text
    body = response.json()
    assert body["max_turns"] == 750
    stored = seeded.get(EvalRun, body["id"])
    assert stored is not None
    assert stored.max_turns == 750

    detail = client.get(f"/api/v1/evaluations/{body['id']}")
    assert detail.status_code == 200, detail.text
    assert detail.json()["max_turns"] == 750


@pytest.mark.parametrize("max_turns", [0, -1, 1001])
def test_api_rejects_max_turns_out_of_range(
    seeded: Session, client: TestClient, max_turns: int
) -> None:
    response = client.post(
        "/api/v1/evaluations",
        json={
            "case_keys": ["case-a"],
            "idempotency_key": f"api-max-turns-{max_turns}",
            "max_turns": max_turns,
        },
    )
    assert response.status_code == 422


def test_summary_falls_back_to_200_when_row_has_no_max_turns(seeded: Session) -> None:
    """Rows created before 0026 report the platform default instead of None."""

    run, _created = create_eval(seeded, idempotency_key="api-max-turns-legacy")
    run.max_turns = None
    try:
        with seeded.no_autoflush:
            summary = evaluations.evaluation_summary(run)
    finally:
        # Restore the in-memory value so the NOT NULL column never flushes NULL.
        run.max_turns = 200
    assert summary["max_turns"] == 200


def test_manifest_freezes_max_turns(seeded: Session, configure_settings) -> None:
    configure_settings(RUNNER_CALLBACK_BASE_URL="http://127.0.0.1:8000")
    run, _created = create_eval(seeded, shard_size=2, max_turns=750)

    rows = seeded.query(Outbox).filter(Outbox.aggregate_id == run.id).all()
    assert rows
    for row in rows:
        manifest = json.loads(row.payload_json["manifest_text"])
        validate_payload("manifest", manifest)
        assert manifest["max_turns"] == 750


def test_manifest_defaults_max_turns_to_200(seeded: Session, configure_settings) -> None:
    configure_settings(RUNNER_CALLBACK_BASE_URL="http://127.0.0.1:8000")
    run, _created = create_eval(seeded, shard_size=2)

    rows = seeded.query(Outbox).filter(Outbox.aggregate_id == run.id).all()
    assert rows
    for row in rows:
        manifest = json.loads(row.payload_json["manifest_text"])
        assert manifest["max_turns"] == 200


def test_manifest_strips_registry_auth_from_image_sources(
    seeded: Session, configure_settings, monkeypatch: pytest.MonkeyPatch
) -> None:
    """#485 regression: an authenticated source must not break the manifest.

    ``RegistrySource.as_dict`` keeps ``auth`` for persistence, but the shard
    manifest contract forbids extra properties and the manifest is stored in
    the dispatch outbox and served to Runners, so the credential must never
    reach it.
    """

    configure_settings(RUNNER_CALLBACK_BASE_URL="http://127.0.0.1:8000")
    source = dataset_images.RegistrySource(
        name="private",
        registry="1ms.run",
        prefix="cache",
        auth=dataset_images.RegistryAuth(username="robot", password="s3cret"),
    )
    monkeypatch.setattr(
        evaluations, "effective_sources", lambda *_args, **_kwargs: [source]
    )

    run, _created = create_eval(seeded, shard_size=2)

    rows = seeded.query(Outbox).filter(Outbox.aggregate_id == run.id).all()
    assert rows
    for row in rows:
        manifest = json.loads(row.payload_json["manifest_text"])
        validate_payload("manifest", manifest)
        assert manifest["image_sources"] == [
            {"name": "private", "registry": "1ms.run", "prefix": "cache", "enabled": True}
        ]
        assert "auth" not in row.payload_json["manifest_text"]
        assert "s3cret" not in row.payload_json["manifest_text"]


# ---------------------------------------------------------------------------
# M8-32: dataset default + launch override Agent wall-clock timeout
# ---------------------------------------------------------------------------


def test_api_create_defaults_agent_timeout_to_1800(
    seeded: Session, client: TestClient
) -> None:
    response = client.post(
        "/api/v1/evaluations",
        json={"case_keys": ["case-a"], "idempotency_key": "api-agent-timeout-default"},
    )
    assert response.status_code == 201, response.text
    assert response.json()["agent_timeout_seconds"] == 1800
    stored = seeded.get(EvalRun, response.json()["id"])
    assert stored is not None
    assert stored.agent_timeout_seconds == 1800


def test_create_inherits_dataset_version_agent_timeout(seeded: Session) -> None:
    version = seed_dataset_version(seeded, agent_timeout_seconds=2400)
    run, _created = create_eval(
        seeded,
        case_keys=[],
        dataset_version_id=version.id,
        idempotency_key="agent-timeout-dataset-default",
    )
    assert run.agent_timeout_seconds == 2400


def test_create_override_wins_over_dataset_agent_timeout(seeded: Session) -> None:
    version = seed_dataset_version(seeded, agent_timeout_seconds=2400)
    run, _created = create_eval(
        seeded,
        case_keys=[],
        dataset_version_id=version.id,
        agent_timeout_seconds=4500,
        idempotency_key="agent-timeout-override",
    )
    assert run.agent_timeout_seconds == 4500


@pytest.mark.parametrize("agent_timeout_seconds", [59, 0, -1, 86401])
def test_api_rejects_agent_timeout_out_of_range(
    seeded: Session, client: TestClient, agent_timeout_seconds: int
) -> None:
    response = client.post(
        "/api/v1/evaluations",
        json={
            "case_keys": ["case-a"],
            "idempotency_key": f"api-agent-timeout-{agent_timeout_seconds}",
            "agent_timeout_seconds": agent_timeout_seconds,
        },
    )
    assert response.status_code == 422


def test_summary_falls_back_to_1800_when_row_has_no_agent_timeout(
    seeded: Session,
) -> None:
    """Rows created before 0027 report the platform default instead of NULL."""

    run, _created = create_eval(seeded, idempotency_key="agent-timeout-legacy")
    run.agent_timeout_seconds = None
    try:
        with seeded.no_autoflush:
            summary = evaluations.evaluation_summary(run)
    finally:
        # Restore the in-memory value so the NOT NULL column never flushes NULL.
        run.agent_timeout_seconds = 1800
    assert summary["agent_timeout_seconds"] == 1800


def test_manifest_freezes_agent_timeout(seeded: Session, configure_settings) -> None:
    configure_settings(RUNNER_CALLBACK_BASE_URL="http://127.0.0.1:8000")
    version = seed_dataset_version(seeded, agent_timeout_seconds=2400)
    run, _created = create_eval(
        seeded,
        case_keys=[],
        dataset_version_id=version.id,
        shard_size=2,
        idempotency_key="agent-timeout-manifest",
    )

    rows = seeded.query(Outbox).filter(Outbox.aggregate_id == run.id).all()
    assert rows
    for row in rows:
        manifest = json.loads(row.payload_json["manifest_text"])
        validate_payload("manifest", manifest)
        assert manifest["agent_timeout_seconds"] == 2400


# ---------------------------------------------------------------------------
# Queries: list / detail / events cursor
# ---------------------------------------------------------------------------


def test_api_lists_evaluations_with_counts(seeded: Session, client: TestClient) -> None:
    client.post("/api/v1/evaluations", json={"case_keys": ["a", "b"], "idempotency_key": "l1"})
    client.post("/api/v1/evaluations", json={"case_keys": ["c"], "idempotency_key": "l2"})

    body = client.get("/api/v1/evaluations").json()
    assert body["total"] == 2
    assert len(body["items"]) == 2
    statuses = {item["status"] for item in body["items"]}
    assert statuses == {"queued"}
    assert body["stats"]["total"] == 2
    assert body["stats"]["active"] == 2
    assert body["stats"]["avg_resolve_rate"] is None
    # M10 (#410): a custom run has no source template to label.
    assert all(item["template"] is None for item in body["items"])


def test_api_list_filters_and_searches_on_server(seeded: Session, client: TestClient) -> None:
    """M5-16: q/status/dataset filters and pagination run in the query."""

    for index, name in enumerate(("Codex × SWE-bench", "Claude 合成", "Claude 合成")):
        created = client.post(
            "/api/v1/evaluations",
            json={"name": name, "case_keys": [f"case-{index}"], "idempotency_key": f"filter-{index}"},
        )
        assert created.status_code == 201

    by_name = client.get("/api/v1/evaluations", params={"q": "codex"}).json()
    assert by_name["total"] == 1
    assert by_name["items"][0]["name"] == "Codex × SWE-bench"
    assert by_name["stats"]["total"] == 1

    by_agent = client.get("/api/v1/evaluations", params={"q": "claude"}).json()
    assert by_agent["total"] == 2
    assert by_agent["stats"]["total"] == 2

    empty = client.get("/api/v1/evaluations", params={"q": "missing"}).json()
    assert empty["total"] == 0
    assert empty["items"] == []
    assert empty["stats"]["total"] == 0

    queued = client.get("/api/v1/evaluations", params={"status": "queued"}).json()
    assert queued["total"] == 3
    assert {item["status"] for item in queued["items"]} == {"queued"}

    completed = client.get("/api/v1/evaluations", params={"status": "completed"}).json()
    assert completed["total"] == 0

    paged = client.get("/api/v1/evaluations", params={"limit": 1, "offset": 1}).json()
    assert paged["total"] == 3
    assert len(paged["items"]) == 1
    assert paged["items"][0]["id"] in {
        item["id"] for item in client.get("/api/v1/evaluations").json()["items"]
    }

    invalid = client.get("/api/v1/evaluations", params={"status": "nope"})
    assert invalid.status_code == 422
    assert invalid.json()["detail"]["error"]["code"] == "evaluation_invalid"


def test_api_list_exposes_dataset_agent_stats_and_resolve_rate(
    seeded: Session, client: TestClient
) -> None:
    """M5-16: list columns and stat cards are server aggregates, partial included."""

    tenant, _workspace, project = ensure_default_scope(seeded)
    dataset = Dataset(
        tenant_id=tenant.id,
        project_id=project.id,
        slug="swe-bench-verified",
        name="SWE-bench Verified",
        adapter_key="swebench",
    )
    seeded.add(dataset)
    seeded.flush()
    version = DatasetVersion(
        tenant_id=tenant.id,
        dataset_id=dataset.id,
        version="v2026.10",
        source_uri="fixture://swebench",
        source_revision="abcdef123456",
        adapter_version="1.0",
        case_count=2,
        status="active",
    )
    seeded.add(version)
    seeded.flush()

    now = datetime.now(UTC)
    partial = EvalRun(
        tenant_id=tenant.id,
        project_id=project.id,
        name="Codex × SWE-bench Verified",
        status="partial",
        dataset_version_id=version.id,
        runtime_key="codex",
        model_name="deepseek-v4.1",
        idempotency_key="stats-partial",
        created_by="tester",
        total_cases=2,
        succeeded_count=1,
        failed_count=1,
        started_at=now - timedelta(hours=4),
        finished_at=now - timedelta(hours=2),
    )
    running = EvalRun(
        tenant_id=tenant.id,
        project_id=project.id,
        name="Claude 实时评测",
        status="running",
        runtime_key="claude-code",
        model_name="glm-5",
        idempotency_key="stats-running",
        created_by="tester",
        total_cases=2,
        running_count=2,
        started_at=now - timedelta(minutes=30),
    )
    seeded.add_all([partial, running])
    seeded.flush()
    for ordinal, (case_key, result_status) in enumerate(
        (("case-a", "resolved"), ("case-b", "unresolved")), start=1
    ):
        seeded.add(
            EvalCaseRun(
                tenant_id=tenant.id,
                eval_run_id=partial.id,
                dataset_case_id=f"{version.id}-{case_key}",
                case_key=case_key,
                ordinal=ordinal,
                execution_status="succeeded",
                result_status=result_status,
            )
        )
    for ordinal, case_key in enumerate(("case-c", "case-d"), start=1):
        seeded.add(
            EvalCaseRun(
                tenant_id=tenant.id,
                eval_run_id=running.id,
                dataset_case_id=f"{version.id}-{case_key}",
                case_key=case_key,
                ordinal=ordinal,
                execution_status="running",
                result_status="not_scored",
            )
        )
    seeded.commit()

    body = client.get("/api/v1/evaluations").json()
    assert body["total"] == 2
    by_id = {item["id"]: item for item in body["items"]}

    partial_item = by_id[partial.id]
    assert partial_item["status"] == "partial"
    assert partial_item["dataset_name"] == "SWE-bench Verified"
    assert partial_item["dataset_version"] == "v2026.10"
    assert partial_item["runtime_key"] == "codex"
    assert partial_item["model_name"] == "deepseek-v4.1"
    assert partial_item["resolved_count"] == 1
    assert partial_item["scored_count"] == 2
    assert partial_item["resolve_rate"] == 50.0
    assert partial_item["duration_seconds"] == 7200

    running_item = by_id[running.id]
    assert running_item["resolve_rate"] is None
    assert running_item["duration_seconds"] >= 1700

    assert body["stats"] == {
        "total": 2,
        "active": 1,
        "running_cases": 2,
        "resolved_cases": 1,
        "scored_cases": 2,
        "avg_resolve_rate": 50.0,
        "avg_duration_seconds": 7200,
    }

    by_dataset = client.get("/api/v1/evaluations", params={"dataset_id": dataset.id}).json()
    assert by_dataset["total"] == 1
    assert by_dataset["items"][0]["id"] == partial.id
    assert by_dataset["stats"]["total"] == 1

    by_dataset_name = client.get("/api/v1/evaluations", params={"q": "Verified"}).json()
    assert by_dataset_name["total"] == 1

    by_model = client.get("/api/v1/evaluations", params={"q": "glm-5"}).json()
    assert by_model["total"] == 1
    assert by_model["items"][0]["id"] == running.id

    by_runtime = client.get("/api/v1/evaluations", params={"q": "claude-code"}).json()
    assert by_runtime["total"] == 1

    partial_only = client.get("/api/v1/evaluations", params={"status": "partial"}).json()
    assert partial_only["total"] == 1
    assert partial_only["items"][0]["resolve_rate"] == 50.0


def test_detail_and_list_share_resolve_rate_with_failed_cases(
    seeded: Session, client: TestClient
) -> None:
    """#456: failed cases are already unresolved and must not be counted twice."""

    created = client.post(
        "/api/v1/evaluations",
        json={"case_keys": CASE_KEYS, "idempotency_key": "resolve-rate-456"},
    ).json()
    run_id = created["id"]
    cases = list(
        seeded.scalars(
            select(EvalCaseRun)
            .where(EvalCaseRun.eval_run_id == run_id)
            .order_by(EvalCaseRun.ordinal)
        )
    )
    specs = [
        ("succeeded", "resolved"),
        ("succeeded", "unresolved"),
        ("failed", "unresolved"),
    ]
    for case, (execution_status, result_status) in zip(cases, specs, strict=True):
        case.execution_status = execution_status
        case.result_status = result_status
        case.latest_attempt_no = 1
    seeded.commit()

    body = client.get(f"/api/v1/evaluations/{run_id}").json()
    assert body["case_counts"]["resolved"] == 1
    assert body["case_counts"]["unresolved"] == 2
    assert body["case_counts"]["failed"] == 1
    # 1 / (1 + 2), not 1 / (1 + 2 + 1).
    assert body["progress"]["resolve_rate"] == 33.3
    assert body["resolve_rate"] == 33.3
    assert body["scored_count"] == 3
    assert body["progress"]["resolved_rate_official"] == 33.3
    # The failed case is excluded from the execution-valid basis.
    assert body["progress"]["valid_case_count"] == 2
    assert body["progress"]["valid_resolved_count"] == 1
    assert body["progress"]["resolved_rate_valid"] == 50.0
    assert body["progress"]["execution_failed_count"] == 1
    assert body["progress"]["execution_failure_rate"] == 33.3

    listing = client.get("/api/v1/evaluations").json()
    item = next(row for row in listing["items"] if row["id"] == run_id)
    assert item["resolve_rate"] == body["progress"]["resolve_rate"]
    assert item["resolved_rate_valid"] == body["progress"]["resolved_rate_valid"]
    assert item["valid_case_count"] == 2

    # The template/he poll model exposes the same auxiliary basis.
    status = client.get(f"/api/v1/eval-runs/{run_id}/status").json()
    assert status["resolve_rate"] == 33.3
    assert status["resolved_rate_valid"] == 50.0
    assert status["valid_case_count"] == 2
    assert status["execution_failure_rate"] == 33.3


def test_api_detail_includes_cases_and_shards(seeded: Session, client: TestClient) -> None:
    created = client.post(
        "/api/v1/evaluations", json={"case_keys": CASE_KEYS, "shard_size": 2, "idempotency_key": "d1"}
    ).json()

    body = client.get(f"/api/v1/evaluations/{created['id']}").json()
    assert body["id"] == created["id"]
    assert len(body["cases"]) == 3
    case = body["cases"][0]
    assert case["execution_status"] == "queued"
    assert case["latest_attempt_no"] == 1
    assert len(body["shards"]) == 2
    shard = body["shards"][0]
    assert shard["status"] == "pending"
    assert shard["dispatch_key"]
    assert shard["manifest_digest"].startswith("sha256:")

    assert client.get("/api/v1/evaluations/missing-run").status_code == 404


def test_api_events_cursor(seeded: Session, client: TestClient) -> None:
    created = client.post("/api/v1/evaluations", json={"case_keys": ["a"], "idempotency_key": "e1"}).json()
    run_id = created["id"]
    # extra events beyond eval.created
    for sequence in range(1, 4):
        seeded.add(
            EvalEvent(
                tenant_id=run_id and seeded.query(EvalRun).filter(EvalRun.id == run_id).one().tenant_id,
                eval_run_id=run_id,
                sequence=sequence,
                event_type="eval.note",
                payload_json={"n": sequence},
            )
        )
    seeded.commit()

    legacy = client.get(f"/api/v1/evaluations/{run_id}/events", params={"limit": 2}).json()
    # M5-05: no cursor opens the newest window so long runs show their tail.
    assert [item["sequence"] for item in legacy["items"]] == [2, 3]
    assert legacy["direction"] == "older"
    assert legacy["has_more"] is True

    older = client.get(
        f"/api/v1/evaluations/{run_id}/events",
        params={"before_id": legacy["next_cursor"], "limit": 2},
    ).json()
    assert [item["sequence"] for item in older["items"]] == [0, 1]
    assert older["next_cursor"] is None

    # after_id stays the forward/SSE replay contract.
    forward = client.get(
        f"/api/v1/evaluations/{run_id}/events",
        params={"after_id": older["items"][-1]["id"], "limit": 2},
    ).json()
    assert [item["sequence"] for item in forward["items"]] == [2, 3]
    assert forward["direction"] == "newer"
    assert forward["next_cursor"] is None


# ---------------------------------------------------------------------------
# Cancel
# ---------------------------------------------------------------------------


def test_cancel_closes_pending_dispatch_and_attempts(seeded: Session, client: TestClient) -> None:
    created = client.post("/api/v1/evaluations", json={"case_keys": CASE_KEYS, "idempotency_key": "c1"}).json()
    run_id = created["id"]

    response = client.post(f"/api/v1/evaluations/{run_id}/cancel")
    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "cancelled"

    run = seeded.query(EvalRun).filter(EvalRun.id == run_id).one()
    assert run.status == "cancelled"
    assert seeded.query(EvalCaseAttempt).filter(EvalCaseAttempt.status != "cancelled").count() == 0
    for row in seeded.query(Outbox).all():
        assert row.status == "cancelled"
        assert row.payload_json.get("last_error") == "run_cancelled"

    again = client.post(f"/api/v1/evaluations/{run_id}/cancel")
    assert again.status_code == 200
    assert again.json()["status"] == "cancelled"

    events = (
        seeded.query(EvalEvent)
        .filter(EvalEvent.eval_run_id == run_id, EvalEvent.event_type == "eval.cancelled")
        .all()
    )
    assert len(events) == 1


def test_cancel_terminal_run_is_rejected(seeded: Session, client: TestClient) -> None:
    created = client.post("/api/v1/evaluations", json={"case_keys": ["a"], "idempotency_key": "c2"}).json()
    run = seeded.query(EvalRun).filter(EvalRun.id == created["id"]).one()
    run.status = "failed"
    seeded.commit()

    response = client.post(f"/api/v1/evaluations/{created['id']}/cancel")
    assert response.status_code == 409
    assert response.json()["detail"]["error"]["code"] == "evaluation_already_final"


def test_outbox_cancelled_status_is_persisted(seeded: Session) -> None:
    """The outbox CHECK gains 'cancelled' via migration for cancellation bookkeeping."""

    # The service marks cancelled outbox rows; make sure the column constraint
    # accepts the value on this migrated schema.
    run, _ = create_eval(seeded, idempotency_key="ob1")
    evaluations.cancel_evaluation(seeded, run_id=run.id)
    statuses = {row.status for row in seeded.query(Outbox).all()}
    assert statuses == {"cancelled"}


def test_attempt_statuses_cover_new_loop_states(seeded: Session) -> None:
    """dispatch_failed / artifact_missing are pre-existing CHECK members."""

    for value in ("dispatch_failed", "artifact_missing", "queued", "running"):
        assert value in ATTEMPT_STATUSES
