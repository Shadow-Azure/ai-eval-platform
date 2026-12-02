"""Issue #290: image prepare worker (pull → save → upload → cleanup).

Docker and object storage are faked (except one end-to-end PUT/HEAD case
through the real streaming ``ObjectStore.put_file`` and the local S3 stub), so
these tests never need a Docker daemon or OSS credentials.
"""

from __future__ import annotations

import os
import subprocess
import threading
import time
from datetime import UTC, datetime, timedelta
from pathlib import Path
from concurrent.futures import Future
from types import SimpleNamespace

import pytest
from app.config import Settings
from app.seed import ensure_default_scope
from app.services import dataset_image_artifacts as artifacts
from app.services import dataset_image_prep as prep
from app.services.dataset_image_prep import DockerCommandError, prepare_one, sweep
from app.services.dataset_images import (
    FOUND,
    NOT_FOUND,
    RegistrySource,
    SourceOrdering,
    SourceProbe,
)
from app.services.object_store import ObjectMissing
from app.worker import image_prep as worker
from object_stub import StubObjectStore
from sqlalchemy.orm import Session

IMAGE = "swebench/sweb.eval.x86_64.astropy_1776_astropy-12907:latest"
MIRROR = "ghcr.io/acme/swebench/sweb.eval.x86_64.astropy_1776_astropy-12907:latest"
PAYLOAD = b"compressed-tar-bytes" * 32


class FakeDocker:
    """In-memory ``ImagePreparer`` recording the worker's command sequence.

    ``transient_fail_refs`` fail exactly once per ref with a transient
    (timeout/EOF) error so #481's same-source retry is exercised; ``fail_pulls``
    / ``fail_pull_refs`` always fail with a non-transient message.
    """

    def __init__(
        self,
        *,
        fail_pulls: bool = False,
        fail_pull_refs: set[str] | None = None,
        transient_fail_refs: set[str] | None = None,
        fail_removes: bool = False,
        export_bytes: bytes = PAYLOAD,
        image_size_bytes: int | None = None,
    ) -> None:
        self.fail_pulls = fail_pulls
        self.fail_pull_refs = fail_pull_refs or set()
        self.transient_fail_refs = transient_fail_refs or set()
        self._transient_failed: set[str] = set()
        self.fail_removes = fail_removes
        self.export_bytes = export_bytes
        self.image_size_bytes = image_size_bytes
        self.pull_calls: list[tuple[str, str]] = []
        self.tag_calls: list[tuple[str, str]] = []
        self.export_calls: list[tuple[str, str]] = []
        self.remove_calls: list[str] = []
        self.login_calls: list[tuple[str, str, str]] = []
        self.clear_login_calls = 0
        self.images: set[str] = set()

    def pull(self, ref: str, platform: str) -> None:
        self.pull_calls.append((ref, platform))
        if self.fail_pulls or ref in self.fail_pull_refs:
            raise DockerCommandError(f"模拟拉取失败：{ref}")
        if ref in self.transient_fail_refs and ref not in self._transient_failed:
            self._transient_failed.add(ref)
            raise DockerCommandError("拉取镜像超时：unexpected EOF")
        self.images.add(ref)

    def login(self, registry: str, username: str, password: str) -> None:
        self.login_calls.append((registry, username, password))

    def clear_login(self) -> None:
        self.clear_login_calls += 1

    def tag(self, src: str, dst: str) -> None:
        self.tag_calls.append((src, dst))
        self.images.add(dst)

    def export_gzip(self, ref: str, path: str, *, on_progress=None) -> int:
        target = Path(path)
        target.write_bytes(self.export_bytes)
        if on_progress is not None:
            on_progress(len(self.export_bytes))
        self.export_calls.append((ref, str(target)))
        return len(self.export_bytes)

    def image_size(self, ref: str) -> int | None:
        return self.image_size_bytes

    def remove_image(self, ref: str) -> None:
        self.remove_calls.append(ref)
        if self.fail_removes:
            raise DockerCommandError(f"模拟删除失败：{ref}")
        self.images.discard(ref)


class FakeStore:
    """In-memory object store with the two methods the worker uses."""

    def __init__(
        self,
        *,
        objects: dict[str, bytes] | None = None,
        head_size_override: int | None = None,
    ) -> None:
        self.objects = dict(objects or {})
        self.head_size_override = head_size_override
        self.put_calls: list[tuple[str, int, str]] = []

    def head_object(self, object_key: str) -> int:
        if object_key not in self.objects:
            raise ObjectMissing(object_key)
        if self.head_size_override is not None:
            return self.head_size_override
        return len(self.objects[object_key])

    def put_file(self, object_key, path, *, content_type="application/octet-stream", timeout=1800):
        data = Path(path).read_bytes()
        self.objects[object_key] = data
        self.put_calls.append((object_key, len(data), content_type))
        return len(data)


def _settings(work_dir: Path, *, sources: str = "docker.io", **overrides) -> Settings:
    values = {
        "dataset_image_prep_work_dir": str(work_dir),
        "dataset_image_prep_min_free_bytes": 0,
        "dataset_image_registries": sources,
        "dataset_image_tarball_prefix": "dataset-images/",
    }
    values.update(overrides)
    return Settings(**values)


def _queue(
    session: Session,
    settings: Settings,
    image: str = IMAGE,
    *,
    attempts: int = 0,
    due_in_seconds: float = -1,
    status: str = "preparing",
) -> None:
    ensure_default_scope(session)
    row = artifacts.get_or_create_artifact(session, image, settings)
    row.status = status
    row.attempts = attempts
    row.next_attempt_at = datetime.now(UTC) + timedelta(seconds=due_in_seconds)
    row.local_cleanup = "pending"
    row.cleanup_error = None
    session.commit()


def _row(session: Session, image: str = IMAGE):
    session.expire_all()
    row = session.query(artifacts.DatasetImageArtifact).filter_by(image_ref=image).one()
    return row


def _utc(value: datetime | None) -> datetime | None:
    if value is None:
        return None
    return value if value.tzinfo is not None else value.replace(tzinfo=UTC)


# ---------------------------------------------------------------------------
# Success paths
# ---------------------------------------------------------------------------


def test_prepare_one_pulls_saves_uploads_and_cleans_up(
    session: Session, tmp_path: Path
) -> None:
    work_dir = tmp_path / "work"
    with StubObjectStore() as stub:
        settings = Settings(
            dataset_image_prep_work_dir=str(work_dir),
            dataset_image_prep_min_free_bytes=0,
            dataset_image_registries="docker.io",
            dataset_image_tarball_prefix="dataset-images/",
            s3_endpoint=stub.endpoint,
            s3_bucket=stub.bucket,
            s3_access_key="ak",
            s3_secret_key="sk",
            s3_addressing_style="path",
        )
        _queue(session, settings)
        docker = FakeDocker()

        outcome = prepare_one(session, settings, docker=docker)

        key = artifacts.object_key_for_image(IMAGE, settings)
        row = _row(session)
        assert outcome.claimed is True
        assert outcome.status == "ready"
        assert outcome.already_exists is False
        assert outcome.source == "Docker Hub"
        assert outcome.size_bytes == len(PAYLOAD)
        assert row.status == "ready"
        assert row.attempts == 1
        assert row.size_bytes == len(PAYLOAD)
        assert row.source == "Docker Hub"
        assert row.error is None
        assert row.next_attempt_at is None
        assert row.prepared_at is not None
        assert row.local_cleanup == "done"
        assert row.cleanup_error is None
        # Pull happens once with the configured platform; Docker Hub needs no
        # retag and the upload goes through the real streaming put_file.
        assert docker.pull_calls == [(IMAGE, "linux/amd64")]
        assert docker.tag_calls == []
        assert [ref for ref, _path in docker.export_calls] == [IMAGE]
        exported = Path(docker.export_calls[0][1])
        assert exported.name.startswith("dataset-image-")
        assert exported.name.endswith(".tar.gz")
        assert exported.parent == work_dir
        assert not exported.exists()
        assert stub.known[f"/{stub.bucket}/{key}"] == len(PAYLOAD)
        assert docker.images == set()
        assert list(work_dir.glob("dataset-image-*.tar.gz")) == []


def test_prepare_one_uses_the_manifest_probe_order_and_records_phase_metrics(
    session: Session, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    settings = _settings(
        tmp_path / "work",
        sources="docker.io,ghcr.io/acme",
        dataset_image_prep_source_probe_enabled=True,
        dataset_image_prep_source_probe_timeout_seconds=0.1,
    )
    hub = RegistrySource(name="Docker Hub", registry="registry-1.docker.io")
    ghcr = RegistrySource(name="ghcr.io/acme", registry="ghcr.io", prefix="acme")
    ordering = SourceOrdering(
        sources=[ghcr, hub],
        probes=[
            SourceProbe(source=hub, status=NOT_FOUND),
            SourceProbe(source=ghcr, status=FOUND, elapsed_ms=12),
        ],
        skipped=["Docker Hub"],
    )
    monkeypatch.setattr(prep, "order_sources_by_health", lambda *_args, **_kwargs: ordering)
    _queue(session, settings)
    docker = FakeDocker(image_size_bytes=12_345)

    outcome = prepare_one(session, settings, docker=docker, store=FakeStore())

    assert outcome.status == "ready"
    assert [ref for ref, _platform in docker.pull_calls] == [MIRROR]
    assert outcome.source == "ghcr.io/acme"
    assert outcome.source_order == ["ghcr.io/acme", "Docker Hub"]
    assert outcome.source_skipped == ["Docker Hub"]
    assert outcome.source_probes is not None
    assert outcome.pull_seconds is not None
    assert outcome.pull_bytes == 12_345
    assert outcome.save_seconds is not None
    assert outcome.tar_bytes == len(PAYLOAD)
    assert outcome.upload_seconds is not None


def test_prepare_one_falls_back_to_a_mirror_and_tags_the_canonical_ref(
    session: Session, tmp_path: Path
) -> None:
    settings = _settings(tmp_path / "work", sources="docker.io,ghcr.io/acme")
    store = FakeStore()
    docker = FakeDocker(fail_pull_refs={IMAGE})
    _queue(session, settings)

    outcome = prepare_one(session, settings, docker=docker, store=store)

    assert outcome.status == "ready"
    assert outcome.source == "ghcr.io/acme"
    assert [ref for ref, _platform in docker.pull_calls] == [IMAGE, MIRROR]
    assert docker.tag_calls == [(MIRROR, IMAGE)]
    assert [ref for ref, _path in docker.export_calls] == [IMAGE]
    row = _row(session)
    assert row.status == "ready"
    assert row.source == "ghcr.io/acme"
    assert row.local_cleanup == "done"
    assert docker.images == set()
    assert store.put_calls and len(store.objects) == 1


def test_prepare_one_marks_ready_without_pulling_when_the_object_exists(
    session: Session, tmp_path: Path
) -> None:
    settings = _settings(tmp_path / "work", sources="docker.io")
    _queue(session, settings)
    key = artifacts.object_key_for_image(IMAGE, settings)
    store = FakeStore(objects={key: b"0" * 1234})
    docker = FakeDocker()

    outcome = prepare_one(session, settings, docker=docker, store=store)

    row = _row(session)
    assert outcome.status == "ready"
    assert outcome.already_exists is True
    assert outcome.size_bytes == 1234
    assert docker.pull_calls == []
    assert docker.export_calls == []
    assert store.put_calls == []
    assert row.status == "ready"
    assert row.size_bytes == 1234
    assert row.local_cleanup == "done"
    assert row.next_attempt_at is None


def test_prepare_one_uses_the_internal_oss_endpoint(session: Session, tmp_path: Path) -> None:
    work_dir = tmp_path / "work"
    with StubObjectStore() as stub:
        settings = Settings(
            dataset_image_prep_work_dir=str(work_dir),
            dataset_image_prep_min_free_bytes=0,
            dataset_image_registries="docker.io",
            dataset_image_tarball_prefix="dataset-images/",
            # The public endpoint is unreachable; only the internal one works,
            # proving the worker did not fall back silently.
            s3_endpoint="http://127.0.0.1:1",
            s3_internal_endpoint=stub.endpoint,
            s3_bucket=stub.bucket,
            s3_access_key="ak",
            s3_secret_key="sk",
            s3_addressing_style="path",
        )
        _queue(session, settings)

        outcome = prepare_one(session, settings, docker=FakeDocker())

        key = artifacts.object_key_for_image(IMAGE, settings)
        assert outcome.status == "ready"
        assert outcome.endpoint == stub.endpoint
        assert stub.known[f"/{stub.bucket}/{key}"] == len(PAYLOAD)


def test_prepare_one_falls_back_to_the_public_endpoint(session: Session, tmp_path: Path) -> None:
    work_dir = tmp_path / "work"
    with StubObjectStore() as stub:
        settings = Settings(
            dataset_image_prep_work_dir=str(work_dir),
            dataset_image_prep_min_free_bytes=0,
            dataset_image_registries="docker.io",
            dataset_image_tarball_prefix="dataset-images/",
            s3_endpoint=stub.endpoint,
            s3_internal_endpoint="http://127.0.0.1:1",
            s3_bucket=stub.bucket,
            s3_access_key="ak",
            s3_secret_key="sk",
            s3_addressing_style="path",
        )
        _queue(session, settings)

        outcome = prepare_one(session, settings, docker=FakeDocker())

        assert outcome.status == "ready"
        assert outcome.endpoint == stub.endpoint


# ---------------------------------------------------------------------------
# Failure paths and cleanup
# ---------------------------------------------------------------------------


def test_prepare_one_reports_pull_failures_and_removes_all_local_state(
    session: Session, tmp_path: Path
) -> None:
    settings = _settings(tmp_path / "work", sources="docker.io,ghcr.io/acme")
    store = FakeStore()
    docker = FakeDocker(fail_pulls=True)
    _queue(session, settings)

    outcome = prepare_one(session, settings, docker=docker, store=store)

    row = _row(session)
    assert outcome.status == "failed"
    assert "所有公开源均拉取失败" in (outcome.error or "")
    assert "Docker Hub" in (outcome.error or "")
    assert "ghcr.io/acme" in (outcome.error or "")
    assert row.status == "failed"
    assert row.attempts == 1
    assert "所有公开源均拉取失败" in (row.error or "")
    # Every attempted source is recorded so the console can explain the failure.
    assert row.source == "Docker Hub, ghcr.io/acme"
    assert _utc(row.next_attempt_at) > datetime.now(UTC)
    assert row.local_cleanup == "done"
    assert row.cleanup_error is None
    assert store.put_calls == []
    assert docker.images == set()
    assert list((tmp_path / "work").glob("dataset-image-*.tar.gz")) == []


def test_prepare_one_refuses_to_pull_when_the_data_disk_is_too_small(
    session: Session, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    settings = _settings(
        tmp_path / "work",
        dataset_image_prep_min_free_bytes=8 * 1024**3,
    )
    monkeypatch.setattr(prep, "_free_bytes", lambda _path: 1024)
    docker = FakeDocker()
    _queue(session, settings)

    outcome = prepare_one(session, settings, docker=docker, store=FakeStore())

    row = _row(session)
    assert outcome.status == "failed"
    assert "磁盘可用空间不足" in (outcome.error or "")
    assert "请扩容" in (outcome.error or "")
    assert docker.pull_calls == []
    assert row.status == "failed"
    assert row.local_cleanup == "done"
    assert _utc(row.next_attempt_at) > datetime.now(UTC)


def test_prepare_one_fails_clearly_without_object_storage(
    session: Session, tmp_path: Path
) -> None:
    settings = _settings(tmp_path / "work", s3_endpoint="", s3_access_key="", s3_secret_key="")
    docker = FakeDocker()
    _queue(session, settings)

    outcome = prepare_one(session, settings, docker=docker, store=None)

    assert outcome.status == "failed"
    assert "未配置对象存储" in (outcome.error or "")
    assert docker.pull_calls == []


def test_prepare_one_stays_ready_when_only_local_cleanup_fails(
    session: Session, tmp_path: Path
) -> None:
    settings = _settings(tmp_path / "work", sources="docker.io")
    store = FakeStore()
    docker = FakeDocker(fail_removes=True)
    _queue(session, settings)

    outcome = prepare_one(session, settings, docker=docker, store=store)

    row = _row(session)
    assert outcome.status == "ready"
    assert row.status == "ready"
    assert row.local_cleanup == "failed"
    assert "模拟删除失败" in (row.cleanup_error or "")
    assert row.error is None
    assert store.put_calls
    # The temp tar is still removed even when docker image removal fails.
    assert list((tmp_path / "work").glob("dataset-image-*.tar.gz")) == []
    # Residue remains for the periodic sweep to retry and is visible on the row.
    assert IMAGE in docker.images


def test_prepare_one_fails_when_upload_head_size_mismatches(
    session: Session, tmp_path: Path
) -> None:
    settings = _settings(tmp_path / "work", sources="docker.io")
    store = FakeStore(head_size_override=len(PAYLOAD) + 1)
    docker = FakeDocker()
    _queue(session, settings)

    outcome = prepare_one(session, settings, docker=docker, store=store)

    row = _row(session)
    assert outcome.status == "failed"
    assert "上传校验失败" in (outcome.error or "")
    assert row.status == "failed"
    assert row.local_cleanup == "done"
    assert store.put_calls
    assert docker.images == set()


# ---------------------------------------------------------------------------
# Claim lease and retry/backoff
# ---------------------------------------------------------------------------


def test_prepare_one_skips_a_row_whose_claim_lease_is_still_active(
    session: Session, tmp_path: Path
) -> None:
    settings = _settings(tmp_path / "work")
    docker = FakeDocker()
    _queue(session, settings, due_in_seconds=300)

    outcome = prepare_one(session, settings, docker=docker, store=FakeStore())

    row = _row(session)
    assert outcome.claimed is False
    assert docker.pull_calls == []
    assert row.status == "preparing"
    assert row.attempts == 0


def test_prepare_one_backs_off_then_stops_retrying_at_max_attempts(
    session: Session, tmp_path: Path
) -> None:
    settings = _settings(
        tmp_path / "work",
        sources="docker.io",
        dataset_image_prep_max_attempts=2,
    )
    docker = FakeDocker(fail_pulls=True)
    _queue(session, settings)

    first = prepare_one(session, settings, docker=docker, store=FakeStore())
    row = _row(session)
    first_retry = _utc(row.next_attempt_at)
    assert first.status == "failed"
    assert row.attempts == 1
    assert first_retry is not None
    assert first_retry > datetime.now(UTC)

    # Simulate the retry endpoint requeueing the failed row.
    row.status = "preparing"
    row.next_attempt_at = datetime.now(UTC) - timedelta(seconds=1)
    session.commit()

    second = prepare_one(session, settings, docker=docker, store=FakeStore())
    row = _row(session)
    assert second.status == "failed"
    assert row.attempts == 2
    assert row.next_attempt_at is None


def test_prepare_one_requeues_due_failed_rows_but_not_maxed_or_backed_off_ones(
    session: Session, tmp_path: Path
) -> None:
    settings = _settings(
        tmp_path / "work",
        sources="docker.io",
        dataset_image_prep_max_attempts=2,
    )
    docker = FakeDocker(fail_pulls=True)
    _queue(session, settings)

    first = prepare_one(session, settings, docker=docker, store=FakeStore())
    row = _row(session)
    assert first.status == "failed"
    assert row.attempts == 1
    assert _utc(row.next_attempt_at) > datetime.now(UTC)
    pulls_after_first = len(docker.pull_calls)

    # Still inside the backoff window: the worker neither requeues nor pulls.
    early = prepare_one(session, settings, docker=docker, store=FakeStore())
    assert early.claimed is False
    assert _row(session).status == "failed"
    assert len(docker.pull_calls) == pulls_after_first

    # Backoff elapsed: the worker requeues and claims the row automatically.
    row = _row(session)
    row.next_attempt_at = datetime.now(UTC) - timedelta(seconds=1)
    session.commit()
    second = prepare_one(session, settings, docker=docker, store=FakeStore())
    row = _row(session)
    assert second.claimed is True
    assert row.attempts == 2
    assert row.status == "failed"
    assert row.next_attempt_at is None
    assert len(docker.pull_calls) == pulls_after_first + 1

    # The attempt cap is terminal: a null next_attempt_at must not revive it.
    third = prepare_one(session, settings, docker=docker, store=FakeStore())
    assert third.claimed is False
    assert _row(session).status == "failed"
    assert len(docker.pull_calls) == pulls_after_first + 1


# ---------------------------------------------------------------------------
# Startup/periodic sweep
# ---------------------------------------------------------------------------


def test_sweep_cleans_pending_rows_and_stale_tarballs_only(
    session: Session, tmp_path: Path
) -> None:
    work_dir = tmp_path / "work"
    work_dir.mkdir()
    settings = _settings(work_dir, sources="docker.io")
    _queue(session, settings, image=IMAGE, status="ready")
    failed_image = "registry.example/eval/runtime-b:latest"
    _queue(session, settings, image=failed_image, status="failed")
    failed_row = _row(session, failed_image)
    failed_row.local_cleanup = "failed"
    failed_row.cleanup_error = "old failure"
    done_image = "registry.example/eval/runtime-c:latest"
    _queue(session, settings, image=done_image, status="ready")
    done_row = _row(session, done_image)
    done_row.local_cleanup = "done"
    session.commit()

    stale = work_dir / "dataset-image-stale.tar.gz"
    fresh = work_dir / "dataset-image-fresh.tar.gz"
    stale.write_bytes(b"stale")
    fresh.write_bytes(b"fresh")
    old = (datetime.now(UTC) - timedelta(hours=2)).timestamp()
    os.utime(stale, (old, old))
    docker = FakeDocker()

    result = sweep(session, settings, docker=docker, now=datetime.now(UTC))

    assert result.cleaned == 2
    assert result.cleanup_failed == 0
    assert result.tarballs_removed == 1
    assert not stale.exists()
    assert fresh.exists()
    assert _row(session).local_cleanup == "done"
    assert _row(session, failed_image).local_cleanup == "done"
    assert _row(session, failed_image).cleanup_error is None
    assert IMAGE in docker.remove_calls
    assert failed_image in docker.remove_calls
    assert done_image not in docker.remove_calls
    assert docker.images == set()


def test_sweep_records_cleanup_failure_and_keeps_the_row_retryable(
    session: Session, tmp_path: Path
) -> None:
    settings = _settings(tmp_path / "work", sources="docker.io")
    _queue(session, settings, status="failed")
    docker = FakeDocker(fail_removes=True)

    result = sweep(session, settings, docker=docker)

    row = _row(session)
    assert result.cleaned == 0
    assert result.cleanup_failed == 1
    assert row.local_cleanup == "failed"
    assert "模拟删除失败" in (row.cleanup_error or "")


def test_startup_sweep_cleans_an_interrupted_preparing_row_and_fresh_tarball(
    session: Session, tmp_path: Path
) -> None:
    work_dir = tmp_path / "work"
    work_dir.mkdir()
    settings = _settings(work_dir, sources="docker.io")
    _queue(session, settings, status="preparing")
    row = _row(session)
    row.next_attempt_at = datetime.now(UTC) - timedelta(minutes=5)
    row.claimed_at = datetime.now(UTC) - timedelta(minutes=5)
    row.lease_owner = "old-host:1"
    row.local_cleanup = "pending"
    # §6.7: the interrupted attempt leaves stage residue behind; the startup
    # reclaim must clear it along with the lease.
    row.stage = "pull"
    row.stage_updated_at = datetime.now(UTC) - timedelta(minutes=5)
    row.progress_bytes = 4096
    session.commit()
    # Interrupted pulls leave a fresh tar behind; startup must not wait for the
    # 1h stale cutoff.
    fresh = work_dir / "dataset-image-interrupted.tar.gz"
    fresh.write_bytes(b"partial")
    docker = FakeDocker()
    now = datetime.now(UTC)

    result = sweep(session, settings, docker=docker, now=now, startup=True)

    row = _row(session)
    assert result.tarballs_removed == 1
    assert not fresh.exists()
    assert IMAGE in docker.remove_calls
    assert row.status == "preparing"
    assert row.local_cleanup == "done"
    # The row is immediately re-claimable by the worker, and the dead process
    # no longer owns it.
    assert _utc(row.next_attempt_at) is not None
    assert abs((_utc(row.next_attempt_at) - now).total_seconds()) < 1
    assert row.claimed_at is None
    assert row.lease_owner is None
    assert row.stage is None
    assert row.stage_updated_at is None
    assert row.progress_bytes is None


def test_startup_sweep_reclaims_an_active_lease_but_periodic_does_not(
    session: Session, tmp_path: Path
) -> None:
    work_dir = tmp_path / "work"
    work_dir.mkdir()
    settings = _settings(work_dir, sources="docker.io")
    _queue(session, settings, status="preparing", due_in_seconds=300)
    lease = _utc(_row(session).next_attempt_at)
    fresh = work_dir / "dataset-image-active.tar.gz"
    fresh.write_bytes(b"in-progress")
    docker = FakeDocker()

    periodic = sweep(session, settings, docker=docker, startup=False)

    assert periodic.cleaned == 0
    assert periodic.tarballs_removed == 0
    assert fresh.exists()
    assert _utc(_row(session).next_attempt_at) == lease

    startup = sweep(session, settings, docker=docker, startup=True)

    row = _row(session)
    assert startup.cleaned == 1
    assert startup.tarballs_removed == 1
    assert not fresh.exists()
    assert row.status == "preparing"
    assert _utc(row.next_attempt_at) < lease


def test_periodic_sweep_cleans_an_expired_preparing_row_but_keeps_its_lease(
    session: Session, tmp_path: Path
) -> None:
    settings = _settings(tmp_path / "work", sources="docker.io")
    _queue(session, settings, status="preparing", due_in_seconds=-60)
    lease = _utc(_row(session).next_attempt_at)
    docker = FakeDocker()

    result = sweep(session, settings, docker=docker, startup=False)

    row = _row(session)
    assert result.cleaned == 1
    assert row.status == "preparing"
    assert row.local_cleanup == "done"
    assert _utc(row.next_attempt_at) == lease


def test_run_sweep_passes_the_startup_flag(monkeypatch: pytest.MonkeyPatch) -> None:
    calls: list[bool] = []

    class DummySession:
        def __enter__(self):
            return object()

        def __exit__(self, *_args) -> bool:
            return False

    monkeypatch.setattr(worker, "SessionLocal", DummySession)
    monkeypatch.setattr(
        worker,
        "sweep",
        lambda _session, _settings, docker=None, startup=False: (
            calls.append(startup)
            or SimpleNamespace(cleaned=0, cleanup_failed=0, tarballs_removed=0)
        ),
    )

    worker.run_sweep(SimpleNamespace(), SimpleNamespace(), startup=True)
    worker.run_sweep(SimpleNamespace(), SimpleNamespace())

    assert calls == [True, False]


# ---------------------------------------------------------------------------
# Heartbeat
# ---------------------------------------------------------------------------


def test_write_heartbeat_updates_the_healthcheck_file(tmp_path: Path) -> None:
    path = tmp_path / "heartbeat"
    worker.write_heartbeat(path)
    assert float(path.read_text(encoding="utf-8")) > 0


def test_heartbeat_thread_keeps_writing_until_stopped(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    path = tmp_path / "heartbeat"
    written = threading.Event()
    calls: list[Path] = []

    def fake_write(target: Path) -> None:
        calls.append(target)
        written.set()

    monkeypatch.setattr(worker, "write_heartbeat", fake_write)
    thread, stop = worker.start_heartbeat(path, interval=0.01)
    try:
        assert thread.daemon is True
        assert written.wait(2.0), "heartbeat thread never wrote"
    finally:
        stop.set()
        thread.join(timeout=2.0)

    assert calls and calls[0] == path
    assert not thread.is_alive()


def test_write_db_heartbeat_uses_a_session_and_never_raises(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    calls: list[object] = []

    class DummySession:
        def __enter__(self) -> object:
            return "session"

        def __exit__(self, *_args) -> bool:
            return False

    monkeypatch.setattr(worker, "SessionLocal", lambda: DummySession())
    monkeypatch.setattr(
        worker,
        "record_image_prep_heartbeat",
        lambda session, **_kwargs: calls.append(session),
    )
    worker.write_db_heartbeat()
    assert calls == ["session"]

    def fail(_session: object, **_kwargs) -> None:
        raise RuntimeError("database down")

    monkeypatch.setattr(worker, "record_image_prep_heartbeat", fail)
    worker.write_db_heartbeat()
    assert calls == ["session"]


def test_disabled_worker_writes_heartbeat_and_idles_until_stopped(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """``restart: unless-stopped`` must not restart-loop a disabled worker."""

    heartbeat = tmp_path / "image-prep-heartbeat"
    settings = SimpleNamespace(
        dataset_image_prep_enabled=False,
        dataset_image_prep_heartbeat_path=str(heartbeat),
        dataset_image_prep_poll_seconds=0.01,
    )
    monkeypatch.setattr(worker, "get_settings", lambda: settings)
    # signal.signal() only works on the main thread; the test runs main() in a
    # helper thread to be able to stop it.
    monkeypatch.setattr(worker.signal, "signal", lambda *_args: None)
    monkeypatch.setattr(worker, "_STOP", False)
    result: dict[str, int] = {}

    thread = threading.Thread(target=lambda: result.update(code=worker.main()))
    thread.start()
    try:
        deadline = time.monotonic() + 2.0
        while not heartbeat.exists() and time.monotonic() < deadline:
            time.sleep(0.01)
        assert heartbeat.exists(), "disabled worker never wrote a heartbeat"
        first = float(heartbeat.read_text(encoding="utf-8"))
        assert first > 0
        # Keep idling (fresh heartbeat) rather than returning 0 immediately.
        time.sleep(0.05)
        assert float(heartbeat.read_text(encoding="utf-8")) >= first
        assert thread.is_alive()
    finally:
        worker._STOP = True
        thread.join(timeout=2.0)

    assert not thread.is_alive()
    assert result["code"] == 0


# ---------------------------------------------------------------------------
# Default docker CLI implementation
# ---------------------------------------------------------------------------


def test_cli_preparer_pull_passes_platform_and_docker_bin(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    calls: list[list[str]] = []

    def fake_run(command, **_kwargs):
        calls.append(command)
        return SimpleNamespace(returncode=0, stdout="", stderr="")

    monkeypatch.setattr(subprocess, "run", fake_run)
    settings = Settings(
        dataset_image_prep_docker_bin="/usr/local/bin/docker",
        dataset_image_prep_platform="linux/amd64",
    )

    prep.DockerCliImagePreparer(settings).pull(IMAGE, "linux/amd64")

    assert calls == [["/usr/local/bin/docker", "pull", "--platform", "linux/amd64", IMAGE]]


def test_cli_preparer_treats_an_already_removed_image_as_clean(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(
        subprocess,
        "run",
        lambda *_args, **_kwargs: SimpleNamespace(
            returncode=1,
            stdout="",
            stderr="Error response from daemon: No such image: swebench/x:latest",
        ),
    )
    settings = Settings(dataset_image_prep_docker_bin="docker")

    # The desired end state is "image absent", so a missing image is success.
    prep.DockerCliImagePreparer(settings).remove_image(IMAGE)


def test_preparation_concurrency_is_bounded() -> None:
    assert worker.preparation_concurrency(SimpleNamespace(dataset_image_prep_concurrency=0)) == 1
    assert worker.preparation_concurrency(SimpleNamespace(dataset_image_prep_concurrency=2)) == 2
    assert worker.preparation_concurrency(SimpleNamespace(dataset_image_prep_concurrency=9)) == 4


# ---------------------------------------------------------------------------
# #481: same-source retry, auth login and live progress notifications
# ---------------------------------------------------------------------------


def _save_override_sources(session: Session, records: list[dict]) -> None:
    from app.services.dataset_images import parse_source_records, save_override

    save_override(session, parse_source_records(records), updated_by="test")
    session.commit()


def test_prepare_one_retries_a_transient_pull_on_the_same_source(
    session: Session, tmp_path: Path
) -> None:
    """A transient EOF/timeout retries the same ref (DinD keeps its layers)."""

    settings = _settings(
        tmp_path / "work",
        sources="docker.io,ghcr.io/acme",
        dataset_image_prep_pull_attempts_per_source=2,
    )
    _queue(session, settings)
    docker = FakeDocker(transient_fail_refs={IMAGE})

    outcome = prepare_one(session, settings, docker=docker, store=FakeStore())

    assert outcome.status == "ready"
    assert outcome.source == "Docker Hub"
    # Same ref pulled twice (first attempt failed transiently), then success:
    # no fall through to the ghcr.io mirror.
    assert docker.pull_calls == [(IMAGE, "linux/amd64"), (IMAGE, "linux/amd64")]
    assert docker.tag_calls == []


def test_prepare_one_moves_to_the_next_source_on_a_permanent_pull_error(
    session: Session, tmp_path: Path
) -> None:
    settings = _settings(
        tmp_path / "work",
        sources="docker.io,ghcr.io/acme",
        dataset_image_prep_pull_attempts_per_source=2,
    )
    _queue(session, settings)
    docker = FakeDocker(fail_pull_refs={IMAGE})

    outcome = prepare_one(session, settings, docker=docker, store=FakeStore())

    assert outcome.status == "ready"
    assert outcome.source == "ghcr.io/acme"
    # A non-transient failure is not retried on the same source.
    assert docker.pull_calls == [(IMAGE, "linux/amd64"), (MIRROR, "linux/amd64")]
    assert docker.tag_calls == [(MIRROR, IMAGE)]


def test_prepare_one_logs_in_for_an_authenticated_source(
    session: Session, tmp_path: Path
) -> None:
    settings = _settings(tmp_path / "work", sources="docker.io")
    _queue(session, settings)
    _save_override_sources(
        session,
        [
            {
                "name": "ACR",
                "registry": "registry.example.cn",
                "prefix": "",
                "enabled": True,
                "auth": {"username": "puller", "password": "secret-token"},
            }
        ],
    )
    docker = FakeDocker()

    outcome = prepare_one(session, settings, docker=docker, store=FakeStore())

    assert outcome.status == "ready"
    # Login happens before the pull against that registry, credentials travel
    # verbatim to the fake preparer, and the thread-local login is cleared.
    assert docker.login_calls == [("registry.example.cn", "puller", "secret-token")]
    assert docker.clear_login_calls == 1
    row = _row(session)
    assert row.source == "ACR"


def test_prepare_one_reports_stage_progress_notifications(
    session: Session, tmp_path: Path
) -> None:
    settings = _settings(tmp_path / "work", sources="docker.io")
    _queue(session, settings)
    docker = FakeDocker()
    notifications: list[tuple[str, int | None]] = []

    outcome = prepare_one(
        session,
        settings,
        docker=docker,
        store=FakeStore(),
        progress=lambda stage, written: notifications.append((stage, written)),
    )

    assert outcome.status == "ready"
    assert notifications == [
        ("pull", None),
        ("save", 0),
        ("save", len(PAYLOAD)),
        ("save", len(PAYLOAD)),
        ("upload", len(PAYLOAD)),
    ]
    row = _row(session)
    # The attempt is terminal: no stage may survive on a ready row.
    assert row.stage is None
    assert row.stage_updated_at is None
    assert row.progress_bytes is None


def test_prepare_one_progress_factory_persists_stage_on_the_row(
    session: Session, tmp_path: Path
) -> None:
    settings = _settings(tmp_path / "work", sources="docker.io")
    _queue(session, settings)
    docker = FakeDocker()

    outcome = prepare_one(
        session,
        settings,
        docker=docker,
        store=FakeStore(),
        progress_factory=lambda _session, _row: lambda stage, _written: None,
    )

    assert outcome.status == "ready"
    row = _row(session)
    assert row.stage is None


def test_stage_progress_throttles_mid_stage_writes() -> None:
    row = SimpleNamespace(stage=None, stage_updated_at=None, progress_bytes=None)
    commits: list[int] = []

    class FakeSession:
        def commit(self) -> None:
            commits.append(1)

        def rollback(self) -> None:
            pass

    ticks = iter(range(1000))
    progress = worker.StageProgress(
        FakeSession(), row, interval=10.0, clock=lambda: next(ticks)
    )

    progress("pull", None)  # first stage -> written
    progress("pull", None)  # 1 tick later -> throttled
    progress("save", 1024)  # stage change -> written
    progress("save", 2048)  # 1 tick later -> throttled
    progress("upload", 4096)  # stage change -> written

    assert row.stage == "upload"
    assert row.progress_bytes == 4096
    assert row.stage_updated_at is not None
    assert len(commits) == 3


def test_refresh_stage_heartbeats_touches_claimed_rows(
    session: Session, monkeypatch: pytest.MonkeyPatch
) -> None:
    class _CtxSession:
        def __init__(self, target: Session) -> None:
            self._target = target

        def __enter__(self) -> Session:
            return self._target

        def __exit__(self, *_args) -> bool:
            return False

    monkeypatch.setattr(worker, "SessionLocal", lambda: _CtxSession(session))
    settings = Settings()
    _queue(session, settings)
    row = _row(session)
    row.claimed_at = datetime.now(UTC)
    row.stage = "pull"
    stale = datetime.now(UTC) - timedelta(seconds=120)
    row.stage_updated_at = stale
    session.commit()

    refreshed = worker.refresh_stage_heartbeats()

    assert refreshed == 1
    session.expire_all()
    fresh = (
        session.query(artifacts.DatasetImageArtifact)
        .filter_by(image_ref=row.image_ref)
        .one()
    )
    assert fresh.stage_updated_at is not None
    # SQLite returns naive datetimes; compare on the UTC axis.
    assert _utc(fresh.stage_updated_at) > stale


# ---------------------------------------------------------------------------

# ---------------------------------------------------------------------------
# #481: injectable main loop (run_loop) — refill, empty-queue pacing, sweep
# ---------------------------------------------------------------------------


class ScriptedExecutor:
    """Executor stub resolving each submitted task from a scripted outcome.

    A script entry is a ``PrepareOutcome`` (the task completes with it) or
    ``None`` (the task stays pending forever — a long in-flight pull).
    """

    def __init__(self, script: list) -> None:
        self.script = list(script)
        self.submitted = 0

    def submit(self, _fn, *_args):
        index = self.submitted
        self.submitted += 1
        future = Future()
        outcome = (
            self.script[index]
            if index < len(self.script)
            else prep.PrepareOutcome(claimed=False)
        )
        if outcome is not None:
            future.set_result(outcome)
        return future


def test_run_loop_refills_free_lanes_while_a_long_pull_is_in_flight() -> None:
    """The old idle flag stopped submitting behind one long task; run_loop
    must keep every lane busy as soon as a slot frees up."""

    # Lane 1 claims an image, lane 2 stays in flight forever, later claims
    # find an empty queue. One empty-claim sleep then stops the loop.
    executor = ScriptedExecutor(
        [
            prep.PrepareOutcome(claimed=True),
            None,  # long pull, never finishes
            prep.PrepareOutcome(claimed=True),
            prep.PrepareOutcome(claimed=False),
        ]
    )
    sleeps: list[float] = []
    state = {"sleeps": 0, "stop": False}

    def sleep(seconds: float) -> None:
        sleeps.append(seconds)
        state["sleeps"] += 1
        if state["sleeps"] >= 1:
            state["stop"] = True

    worker.run_loop(
        SimpleNamespace(),
        object(),
        pool=executor,
        should_stop=lambda: state["stop"],
        poll_seconds=0.01,
        concurrency=2,
        clock=lambda: 0.0,
        sleep=sleep,
    )

    # Two initial submissions, then two refills that happened while the long
    # pull (entry 1) was still in flight — the queue never stalled behind it.
    assert executor.submitted == 4
    assert sleeps == [0.01]


def test_run_loop_paces_an_empty_queue_instead_of_hot_claiming() -> None:
    executor = ScriptedExecutor(
        [prep.PrepareOutcome(claimed=False), prep.PrepareOutcome(claimed=False)]
    )
    sleeps: list[float] = []
    state = {"sleeps": 0, "stop": False}

    def sleep(seconds: float) -> None:
        sleeps.append(seconds)
        state["sleeps"] += 1
        if state["sleeps"] >= 1:
            state["stop"] = True

    worker.run_loop(
        SimpleNamespace(),
        object(),
        pool=executor,
        should_stop=lambda: state["stop"],
        poll_seconds=0.02,
        concurrency=2,
        clock=lambda: 0.0,
        sleep=sleep,
    )

    # One batch of empty claims, then a poll-paced sleep — no resubmission.
    assert executor.submitted == 2
    assert sleeps == [0.02]


def test_run_loop_sweeps_only_after_draining_active_tasks() -> None:
    """While a task is in flight the due sweep waits (drain first), and no new
    task is submitted once the sweep window opened."""

    executor = ScriptedExecutor([None])  # one task, in flight forever
    sweeps: list[bool] = []
    iterations = {"count": 0}

    def clock() -> float:
        iterations["count"] += 1
        # Call 1 is the next_sweep initializer, call 2 is iteration 1 (t=0,
        # sweep not due); later iterations are far past due.
        return 0.0 if iterations["count"] <= 2 else 100.0

    def should_stop() -> bool:
        return iterations["count"] >= 4

    worker.run_loop(
        SimpleNamespace(),
        object(),
        pool=executor,
        should_stop=should_stop,
        poll_seconds=0.005,
        concurrency=1,
        sweep_interval=5.0,
        clock=clock,
        sleep=lambda _seconds: None,
        sweeper=lambda *_args, **_kwargs: sweeps.append(True),
    )

    assert executor.submitted == 1  # nothing submitted after the drain began
    assert sweeps == []  # the in-flight task blocked the sweep


def test_run_loop_sweeps_after_drain_and_pauses_refill_until_reset() -> None:
    executor = ScriptedExecutor([prep.PrepareOutcome(claimed=True)])
    sweeps: list[bool] = []

    def sweeper(*_args, **_kwargs) -> None:
        sweeps.append(True)

    iterations = {"count": 0}

    def clock() -> float:
        iterations["count"] += 1
        # Call 1 initialises next_sweep at t=0; iteration 1 runs at t=0 too
        # (sweep not due), later iterations are past due.
        return 0.0 if iterations["count"] <= 2 else 100.0

    def should_stop() -> bool:
        return len(sweeps) >= 1

    worker.run_loop(
        SimpleNamespace(),
        object(),
        pool=executor,
        should_stop=should_stop,
        poll_seconds=0.005,
        concurrency=1,
        sweep_interval=5.0,
        clock=clock,
        sleep=lambda _seconds: None,
        sweeper=sweeper,
    )

    # The claimed task finished, the queue drained and the due sweep ran once.
    assert executor.submitted == 1
    assert len(sweeps) == 1
