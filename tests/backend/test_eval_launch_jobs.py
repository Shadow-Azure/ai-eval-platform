"""M10 (#467): asynchronous template launch jobs and progress read model.

The launch request used to hold the connection open until the prepare/create
chain finished. These tests pin the new contract: a cheap 202, a durable launch
row, phase advancement, terminal failure mapping, idempotent replay, stale-job
recovery, and the repeated-launch dedupe that avoids a second HEAD round.
"""

from __future__ import annotations

from datetime import UTC, datetime, timedelta

from app.models import EvalLaunch, EvalRun, EvalTemplate
from app.services import dataset_image_artifacts
from app.services import eval_launches as launch_service
from fastapi.testclient import TestClient
from sqlalchemy import func, select
from sqlalchemy.orm import Session
from test_eval_templates import create_template, seed_launch


def _async_launch(
    client: TestClient,
    template_id: str,
    *,
    key: str,
    name: str | None = None,
):
    return client.post(
        f"/api/v1/eval-templates/{template_id}/launch",
        headers={"Prefer": "respond-async", "Idempotency-Key": key},
        json={"name": name} if name else {},
    )


def test_async_launch_accepts_fast_then_progress_reaches_done(
    client: TestClient,
    session: Session,
    engine,
    monkeypatch,
) -> None:
    ids = seed_launch(session)
    template = create_template(client, ids)
    original = launch_service.execute_launch
    # Keep the background task from racing this test; the response must be the
    # fast-accept shape and no run may exist yet.
    monkeypatch.setattr(launch_service, "execute_launch", lambda *args, **kwargs: None)

    response = _async_launch(client, template["id"], key="async-done", name="异步回归")
    assert response.status_code == 202, response.text
    body = response.json()
    assert body["launch_id"]
    assert body["template_id"] == template["id"]
    assert body["phase"] == "accepted"
    assert body["created"] is True
    assert body["progress_url"] == f"/api/v1/eval-launches/{body['launch_id']}"
    assert body.get("run_id") is None
    assert (
        session.scalar(select(func.count()).select_from(EvalRun).where(EvalRun.template_id == template["id"]))
        == 0
    )

    progress = client.get(body["progress_url"])
    assert progress.status_code == 200, progress.text
    data = progress.json()
    assert data["phase"] == "accepted"
    assert [item["key"] for item in data["phases"]] == [
        "accepted",
        "resolving_assets",
        "checking_images",
        "creating_run",
    ]
    assert data["phases"][0]["status"] == "running"
    assert data["phases"][1]["status"] == "pending"

    original(
        body["launch_id"],
        database_url=engine.url.render_as_string(hide_password=False),
    )
    session.expire_all()
    done = client.get(body["progress_url"]).json()
    assert done["phase"] == "done"
    assert done["terminal"] is True
    assert done["run_id"]
    assert all(item["status"] == "done" for item in done["phases"])
    assert done["progress_percent"] == 100
    runs = list(
        session.scalars(select(EvalRun).where(EvalRun.template_id == template["id"]))
    )
    assert len(runs) == 1


def test_async_launch_replays_the_same_launch_and_run(
    client: TestClient,
    session: Session,
    engine,
    monkeypatch,
) -> None:
    ids = seed_launch(session)
    template = create_template(client, ids)
    original = launch_service.execute_launch
    monkeypatch.setattr(launch_service, "execute_launch", lambda *args, **kwargs: None)

    first = _async_launch(client, template["id"], key="async-replay")
    assert first.status_code == 202, first.text
    first_body = first.json()
    original(
        first_body["launch_id"],
        database_url=engine.url.render_as_string(hide_password=False),
    )
    session.expire_all()
    done = client.get(first_body["progress_url"]).json()
    assert done["phase"] == "done"

    replay = _async_launch(client, template["id"], key="async-replay")
    assert replay.status_code == 202, replay.text
    replay_body = replay.json()
    assert replay_body["launch_id"] == first_body["launch_id"]
    assert replay_body["run_id"] == done["run_id"]
    assert replay_body["phase"] == "done"
    assert replay_body["created"] is False
    assert (
        session.scalar(
            select(func.count()).select_from(EvalRun).where(
                EvalRun.template_id == template["id"]
            )
        )
        == 1
    )


def test_async_launch_failure_is_a_terminal_progress_state(
    client: TestClient,
    session: Session,
    engine,
    monkeypatch,
) -> None:
    ids = seed_launch(session)
    template = create_template(client, ids)
    original = launch_service.execute_launch
    monkeypatch.setattr(launch_service, "execute_launch", lambda *args, **kwargs: None)

    accepted = _async_launch(client, template["id"], key="async-failure")
    assert accepted.status_code == 202, accepted.text
    launch_id = accepted.json()["launch_id"]

    stored = session.get(EvalTemplate, template["id"])
    assert stored is not None
    stored.enabled = False
    session.commit()

    original(
        launch_id,
        database_url=engine.url.render_as_string(hide_password=False),
    )
    session.expire_all()
    progress = client.get(f"/api/v1/eval-launches/{launch_id}").json()
    assert progress["phase"] == "failed"
    assert progress["terminal"] is True
    assert progress["error"]["code"] == "template_disabled"
    assert progress["error"]["retryable"] is False
    assert progress["run_id"] is None
    assert progress["phases"][0]["status"] == "done"
    assert progress["phases"][1]["status"] == "failed"
    assert any(item["status"] == "failed" for item in progress["phases"])
    assert (
        session.scalar(
            select(func.count()).select_from(EvalRun).where(
                EvalRun.template_id == template["id"]
            )
        )
        == 0
    )


def test_async_launch_rejects_disabled_template_before_202(
    client: TestClient, session: Session
) -> None:
    ids = seed_launch(session)
    template = create_template(client, ids)
    disabled = client.patch(
        f"/api/v1/eval-templates/{template['id']}",
        json={"enabled": False},
    )
    assert disabled.status_code == 200, disabled.text

    response = _async_launch(client, template["id"], key="async-disabled")
    assert response.status_code == 409
    assert response.json()["detail"]["error"]["code"] == "template_disabled"
    assert (
        session.scalar(
            select(func.count()).select_from(EvalLaunch).where(
                EvalLaunch.idempotency_key == "async-disabled"
            )
        )
        == 0
    )


def test_stale_launch_is_failed_with_a_retryable_code(
    client: TestClient, session: Session
) -> None:
    ids = seed_launch(session)
    template = create_template(client, ids)
    session.expire_all()
    launch, created = launch_service.accept_launch(
        session,
        template["id"],
        idempotency_key="stale-job",
        created_by="admin@test.local",
    )
    assert created is True
    launch = session.get(EvalLaunch, launch.id)
    assert launch is not None
    launch.updated_at = datetime.now(UTC) - timedelta(hours=2)
    session.commit()

    recovered = launch_service.fail_stale_launches(
        session,
        now=datetime.now(UTC),
        stale_seconds=60,
    )
    assert recovered == 1
    session.expire_all()
    stored = session.get(EvalLaunch, launch.id)
    assert stored is not None
    assert stored.phase == "failed"
    assert stored.error_code == "launch_worker_lost"
    assert stored.retryable is True


def test_async_launches_can_be_listed_for_resume(
    client: TestClient,
    session: Session,
    monkeypatch,
) -> None:
    ids = seed_launch(session)
    template = create_template(client, ids)
    monkeypatch.setattr(launch_service, "execute_launch", lambda *args, **kwargs: None)

    first = _async_launch(client, template["id"], key="list-1")
    second = _async_launch(client, template["id"], key="list-2")
    assert first.status_code == 202 and second.status_code == 202

    listing = client.get(
        "/api/v1/eval-launches",
        params={"template_id": template["id"], "active": True},
    )
    assert listing.status_code == 200, listing.text
    items = listing.json()["items"]
    assert {item["launch_id"] for item in items} == {
        first.json()["launch_id"],
        second.json()["launch_id"],
    }
    assert all(item["terminal"] is False for item in items)


def test_template_launch_does_not_recheck_images_twice(
    client: TestClient, session: Session, monkeypatch
) -> None:
    ids = seed_launch(session)
    template = create_template(client, ids)
    calls: list[bool | None] = []
    original = dataset_image_artifacts.readiness

    def spy(*args, **kwargs):
        calls.append(kwargs.get("recheck"))
        return original(*args, **kwargs)

    monkeypatch.setattr(dataset_image_artifacts, "readiness", spy)
    response = client.post(
        f"/api/v1/eval-templates/{template['id']}/launch",
        headers={"Idempotency-Key": "sync-readiness"},
        json={},
    )
    assert response.status_code == 202, response.text
    assert True in calls
    assert False in calls


def test_sync_retry_reconciles_an_existing_failed_launch(
    client: TestClient,
    session: Session,
    monkeypatch,
) -> None:
    """A failed async row must not hide the run a same-key sync retry creates."""

    ids = seed_launch(session)
    template = create_template(client, ids)
    monkeypatch.setattr(launch_service, "execute_launch", lambda *args, **kwargs: None)

    accepted = _async_launch(client, template["id"], key="sync-after-async")
    assert accepted.status_code == 202, accepted.text
    launch_id = accepted.json()["launch_id"]
    launch = session.get(EvalLaunch, launch_id)
    assert launch is not None
    launch.phase = "failed"
    launch.error_code = "launch_worker_lost"
    launch.error_message = "启动后台任务已中断，请重试"
    launch.retryable = True
    session.commit()

    sync = client.post(
        f"/api/v1/eval-templates/{template['id']}/launch",
        headers={"Idempotency-Key": "sync-after-async"},
        json={},
    )
    assert sync.status_code == 202, sync.text
    run_id = sync.json()["run_id"]

    progress = client.get(f"/api/v1/eval-launches/{launch_id}").json()
    assert progress["phase"] == "done"
    assert progress["run_id"] == run_id
    assert progress["terminal"] is True
