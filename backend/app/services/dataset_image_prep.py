"""M8 (#290): dataset runtime image preparation worker.

The preflight ledger enqueues one row per missing tarball; this module performs
the actual ``pull -> save | gzip -> upload -> HEAD`` pipeline and, equally
important, removes the local image and temporary tarball afterwards.

Isolation: the worker expects a dedicated Docker-in-Docker daemon (compose
profile ``image-prep``). It never talks to the host Docker socket, so
``docker image rm`` cannot delete the fixed runner's cached images. The Docker
data root and ``dataset_image_prep_work_dir`` both live on the data disk; a
shortfall below ``dataset_image_prep_min_free_bytes`` fails before any pull.

Docker Hub pulls intentionally stay on the canonical reference and never use
the runner egress proxy (that proxy only allows GitHub). The compose service
does not receive ``RUNNER_EGRESS_PROXY``.
"""

from __future__ import annotations

import gzip
import hashlib
import os
import shutil
import subprocess
import tempfile
import threading
import time
from collections.abc import Callable
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Protocol

from sqlalchemy import and_, or_, select
from sqlalchemy.orm import Session

from ..config import Settings, get_settings
from ..defaults import DEFAULT_TENANT_ID
from ..models import DatasetImageArtifact
from .dataset_image_artifacts import claim_preparing_artifact, requeue_due_failed_artifacts
from .dataset_images import (
    RegistrySource,
    candidate_ref_pairs,
    effective_sources,
    order_sources_by_health,
    record_source_result,
    source_stats_snapshot,
)
from .object_store import ObjectMissing, ObjectStoreError, object_store_from_settings

PULL_TIMEOUT_SECONDS = 1800.0
TAG_TIMEOUT_SECONDS = 120.0
SAVE_TIMEOUT_SECONDS = 1800.0
REMOVE_TIMEOUT_SECONDS = 120.0
UPLOAD_TIMEOUT_SECONDS = 3600.0
# Failed rows become eligible for an automatic retry after an exponential
# backoff; after ``dataset_image_prep_max_attempts`` they stay failed until an
# administrator retries them from the console.
RETRY_BACKOFF_BASE_SECONDS = 60.0
RETRY_BACKOFF_CAP_SECONDS = 3600.0
# Startup/periodic residue sweep: temporary tarballs older than this are
# leftovers from a killed process and are deleted.
STALE_TAR_SECONDS = 3600.0
TARBALL_GLOB = "dataset-image-*.tar.gz"
TARBALL_CONTENT_TYPE = "application/gzip"


class PrepareError(Exception):
    """A preparation attempt failed with a user-facing reason."""


class DockerCommandError(PrepareError):
    """The docker CLI rejected a command or timed out."""


class ImagePreparer(Protocol):
    """The Docker operations the worker needs; tests inject an in-memory fake.

    ``login``/``clear_login`` are optional (#481): only sources with configured
    credentials use them, so offline test fakes can omit them.
    """

    def pull(self, ref: str, platform: str) -> None: ...

    def tag(self, src: str, dst: str) -> None: ...

    def export_gzip(
        self, ref: str, path: str, *, on_progress: Callable[[int], None] | None = None
    ) -> int: ...

    def image_size(self, ref: str) -> int | None: ...

    def remove_image(self, ref: str) -> None: ...


class DockerCliImagePreparer:
    """Default ``ImagePreparer`` backed by the docker CLI.

    ``DOCKER_HOST`` is inherited from the environment (the compose service
    points it at the isolated DinD daemon). Every command runs the CLI directly
    as an argument list, never through a shell, and the save stream is gzipped
    incrementally so a multi-GB image is never buffered in memory.

    #481: sources with credentials log in before the pull. The login writes a
    per-thread ``DOCKER_CONFIG`` so concurrent tasks pulling from different
    registries never race on one ``config.json``; the secret travels to the CLI
    via ``--password-stdin`` and is never logged or embedded in argv.
    """

    def __init__(self, settings: Settings) -> None:
        self.binary = (settings.dataset_image_prep_docker_bin or "docker").strip()
        self.platform = (settings.dataset_image_prep_platform or "").strip()
        self.pull_timeout = max(
            1.0, float(getattr(settings, "dataset_image_prep_pull_timeout_seconds", 1800.0) or 1800.0)
        )
        self._auth_configs: dict[int, str] = {}
        self._auth_configs_lock = threading.Lock()

    def _run(self, args: list[str], *, timeout: float, action: str, stdin_text: str | None = None, env: dict[str, str] | None = None):
        try:
            return subprocess.run(
                [self.binary, *args],
                capture_output=True,
                text=True,
                input=stdin_text,
                timeout=timeout,
                env=env,
            )
        except FileNotFoundError as exc:
            raise DockerCommandError(
                f"未找到 Docker CLI（{self.binary}）：{exc}；镜像准备服务需要 docker 命令"
            ) from exc
        except subprocess.TimeoutExpired as exc:
            raise DockerCommandError(f"{action}超时（{int(timeout)} 秒）") from exc

    def _checked(self, args: list[str], *, timeout: float, action: str, stdin_text: str | None = None, env: dict[str, str] | None = None):
        result = self._run(args, timeout=timeout, action=action, stdin_text=stdin_text, env=env)
        if result.returncode != 0:
            detail = (result.stderr or result.stdout or "").strip()
            raise DockerCommandError(f"{action}失败：{detail[:500]}")
        return result

    def _thread_auth_env(self) -> dict[str, str] | None:
        with self._auth_configs_lock:
            config_dir = self._auth_configs.get(threading.get_ident())
        if not config_dir:
            return None
        env = dict(os.environ)
        env["DOCKER_CONFIG"] = config_dir
        return env

    def login(self, registry: str, username: str, password: str) -> None:
        """Store pull credentials for this thread in an isolated DOCKER_CONFIG."""

        config_dir = tempfile.mkdtemp(prefix="image-prep-docker-cfg-")
        env = dict(os.environ)
        env["DOCKER_CONFIG"] = config_dir
        try:
            self._checked(
                ["login", "--username", username, "--password-stdin", registry],
                timeout=TAG_TIMEOUT_SECONDS,
                action=f"登录镜像源 {registry} ",
                stdin_text=password,
                env=env,
            )
        except Exception:
            shutil.rmtree(config_dir, ignore_errors=True)
            raise
        with self._auth_configs_lock:
            previous = self._auth_configs.get(threading.get_ident())
            self._auth_configs[threading.get_ident()] = config_dir
        if previous:
            shutil.rmtree(previous, ignore_errors=True)

    def clear_login(self) -> None:
        """Drop this thread's login state and its temporary config directory."""

        with self._auth_configs_lock:
            config_dir = self._auth_configs.pop(threading.get_ident(), None)
        if config_dir:
            shutil.rmtree(config_dir, ignore_errors=True)

    def pull(self, ref: str, platform: str) -> None:
        args = ["pull"]
        if platform:
            args.extend(["--platform", platform])
        args.append(ref)
        self._checked(
            args,
            timeout=self.pull_timeout,
            action=f"拉取镜像 {ref} ",
            env=self._thread_auth_env(),
        )

    def tag(self, src: str, dst: str) -> None:
        self._checked(
            ["tag", src, dst],
            timeout=TAG_TIMEOUT_SECONDS,
            action=f"标记镜像 {src} -> {dst} ",
        )

    def export_gzip(
        self, ref: str, path: str, *, on_progress: Callable[[int], None] | None = None
    ) -> int:
        target = Path(path)
        timed_out = threading.Event()
        with tempfile.TemporaryFile() as errors:
            try:
                process = subprocess.Popen(
                    [self.binary, "save", ref],
                    stdout=subprocess.PIPE,
                    stderr=errors,
                )
            except FileNotFoundError as exc:
                raise DockerCommandError(
                    f"未找到 Docker CLI（{self.binary}）：{exc}；镜像准备服务需要 docker 命令"
                ) from exc

            def _kill_on_timeout() -> None:
                timed_out.set()
                try:
                    process.kill()
                except OSError:
                    pass

            watchdog = threading.Timer(SAVE_TIMEOUT_SECONDS, _kill_on_timeout)
            watchdog.daemon = True
            watchdog.start()
            try:
                with (
                    target.open("wb") as raw,
                    gzip.GzipFile(fileobj=raw, mode="wb", compresslevel=1) as compressed,
                ):
                    assert process.stdout is not None
                    while chunk := process.stdout.read(1024 * 1024):
                        compressed.write(chunk)
                        if on_progress is not None:
                            on_progress(target.stat().st_size)
                try:
                    returncode = process.wait(timeout=60)
                except subprocess.TimeoutExpired as exc:
                    process.kill()
                    process.wait()
                    raise DockerCommandError(
                        f"导出镜像 {ref} 超时（进程未在 {int(SAVE_TIMEOUT_SECONDS)} 秒内退出）"
                    ) from exc
                if timed_out.is_set():
                    raise DockerCommandError(
                        f"导出镜像 {ref} 超时（{int(SAVE_TIMEOUT_SECONDS)} 秒）"
                    )
                if returncode != 0:
                    errors.seek(0)
                    detail = errors.read().decode("utf-8", "replace").strip()
                    raise DockerCommandError(f"导出镜像 {ref} 失败：{detail[:500]}")
                return target.stat().st_size
            finally:
                watchdog.cancel()
                if process.poll() is None:
                    process.kill()
                    process.wait()
                if process.stdout is not None:
                    process.stdout.close()

    def image_size(self, ref: str) -> int | None:
        """Local image size in bytes, used for pull throughput observability.

        ``docker image inspect`` is cheap and best-effort: a missing image or an
        unexpected output returns ``None`` instead of failing a successful pull.
        """

        result = self._run(
            ["image", "inspect", "--format", "{{.Size}}", ref],
            timeout=TAG_TIMEOUT_SECONDS,
            action=f"读取镜像大小 {ref} ",
        )
        if result.returncode != 0:
            return None
        try:
            size = int((result.stdout or "").strip())
        except ValueError:
            return None
        return size if size > 0 else None

    def remove_image(self, ref: str) -> None:
        result = self._run(
            ["image", "rm", "-f", ref],
            timeout=REMOVE_TIMEOUT_SECONDS,
            action=f"删除本地镜像 {ref} ",
        )
        if result.returncode == 0:
            return
        detail = (result.stderr or result.stdout or "").strip()
        # Removing an image that is already gone is the desired end state.
        lowered = detail.lower()
        if "no such image" in lowered or "not found" in lowered:
            return
        raise DockerCommandError(f"删除本地镜像 {ref} 失败：{detail[:500]}")


@dataclass
class PrepareOutcome:
    """Result of one ``prepare_one`` pass, used for worker logs and tests."""

    claimed: bool
    status: str | None = None
    image: str | None = None
    source: str | None = None
    size_bytes: int | None = None
    already_exists: bool = False
    local_cleanup: str | None = None
    cleanup_error: str | None = None
    error: str | None = None
    endpoint: str | None = None
    # M8 (#439): per-attempt observability. Times are wall-clock seconds for the
    # phase that actually ran; ``pull_bytes`` is the local image size reported by
    # ``docker image inspect`` after the pull (an approximation of downloaded
    # compressed bytes).
    pull_seconds: float | None = None
    pull_bytes: int | None = None
    save_seconds: float | None = None
    upload_seconds: float | None = None
    tar_bytes: int | None = None
    source_order: list[str] | None = None
    source_skipped: list[str] | None = None
    source_probes: list[dict] | None = None
    source_stats: dict[str, dict] | None = None


@dataclass
class SweepOutcome:
    cleaned: int = 0
    cleanup_failed: int = 0
    tarballs_removed: int = 0


def _free_bytes(path: str | os.PathLike[str]) -> int:
    """Free bytes on the filesystem holding ``path`` (the data disk)."""

    return shutil.disk_usage(path).free


def _image_digest(image: str) -> str:
    return hashlib.sha256((image or "").strip().encode("utf-8")).hexdigest()


def _image_size(docker: ImagePreparer, ref: str) -> int | None:
    """Best-effort local image size; old/fake preparers may not implement it."""

    getter = getattr(docker, "image_size", None)
    if getter is None:
        return None
    try:
        size = getter(ref)
    except Exception:
        return None
    return int(size) if size else None


def temp_tarball_path(work_dir: str | os.PathLike[str], image: str) -> Path:
    """Deterministic temporary tarball path under the worker work dir."""

    return Path(work_dir) / f"dataset-image-{_image_digest(image)}.tar.gz"


def _select_store(settings: Settings, object_key: str):
    """Pick the internal OSS endpoint, falling back to public when unreachable.

    The worker uploads with the same internal endpoint as
    ``python -m app.manage dataset-image`` / ``publish-dataset-image.sh``. A
    deployment without an Aliyun internal host (MinIO, another S3 vendor, or a
    cross-region bucket whose internal host is unreachable) falls back to the
    configured public endpoint. The HEAD probe is cheap and happens before any
    pull, so a broken internal route cannot waste a multi-GB download.
    """

    internal = object_store_from_settings(settings, internal=True)
    if internal is None:
        return None, None
    public = object_store_from_settings(settings)
    candidates = [internal]
    if public is not None and public.endpoint != internal.endpoint:
        candidates.append(public)
    errors: list[str] = []
    for candidate in candidates:
        try:
            return candidate, candidate.head_object(object_key)
        except ObjectMissing:
            return candidate, None
        except ObjectStoreError as exc:
            errors.append(f"{candidate.endpoint}: {exc}")
    raise PrepareError(f"检查 OSS 对象 {object_key} 失败：" + "；".join(errors))


def _retry_at(attempts: int, max_attempts: int, now: datetime) -> datetime | None:
    """Exponential backoff while attempts remain, ``None`` after the cap."""

    if attempts >= max_attempts:
        return None
    exponent = max(0, attempts - 1)
    delay = min(RETRY_BACKOFF_CAP_SECONDS, RETRY_BACKOFF_BASE_SECONDS * (2**exponent))
    return now + timedelta(seconds=delay)


# Substrings that mark a pull failure as transient (#481): the Docker daemon
# keeps completed layers, so retrying the same source resumes from them instead
# of paying the full download again on the next source.
_TRANSIENT_PULL_MARKERS = (
    "超时",
    "unexpected eof",
    "connection reset",
    "connection refused",
    "i/o timeout",
    "tls handshake timeout",
    "temporary failure",
    "client.timeout",
    "context deadline exceeded",
    "eof",
)


def _transient_pull_error(exc: Exception) -> bool:
    """True when the pull error is worth a same-source retry (layer resume)."""

    text = f"{type(exc).__name__} {exc}".lower()
    return any(marker in text for marker in _TRANSIENT_PULL_MARKERS)


def _cleanup(
    docker: ImagePreparer,
    tar_path: Path | None,
    refs: list[str],
) -> tuple[str, str | None]:
    """Best-effort removal of the temp tar and all local image refs.

    Returns ``("done", None)`` or ``("failed", message)``; never raises so a
    cleanup problem cannot turn a successful upload into a failed artifact.
    """

    errors: list[str] = []
    if tar_path is not None:
        try:
            tar_path.unlink(missing_ok=True)
        except OSError as exc:
            errors.append(f"删除临时 tar {tar_path} 失败：{exc}")
    seen: set[str] = set()
    for ref in refs:
        if not ref or ref in seen:
            continue
        seen.add(ref)
        try:
            docker.remove_image(ref)
        except Exception as exc:  # best effort; recorded on the ledger row
            errors.append(f"清理本地镜像 {ref} 失败：{exc}")
    if errors:
        return "failed", "；".join(errors)[:1000]
    return "done", None


def _mark_ready(
    row: DatasetImageArtifact,
    *,
    size: int | None,
    source: str | None,
    now: datetime,
) -> None:
    row.status = "ready"
    row.size_bytes = size
    row.prepared_at = now
    row.error = None
    row.next_attempt_at = None
    if source:
        row.source = source


def prepare_one(
    session: Session,
    settings: Settings,
    docker: ImagePreparer | None = None,
    store=None,
    progress: Callable[[str, int | None], None] | None = None,
    progress_factory: Callable[[Session, object], Callable[[str, int | None], None]]
    | None = None,
) -> PrepareOutcome:
    """Claim and prepare at most one dataset image tarball.

    The claim lease is committed immediately so the multi-minute pull does not
    hold a database transaction. On success the object is uploaded, HEADed and
    the row marked ``ready`` before local cleanup runs; a cleanup failure keeps
    ``ready`` and records ``local_cleanup=failed`` for the periodic sweep.

    ``progress`` (#481) receives ``("pull", None)``, ``("save", bytes_so_far)``
    and ``("upload", tar_size)`` notifications; ``progress_factory`` builds the
    callback from ``(session, claimed_row)`` after the claim (the worker uses it
    to persist the row's live stage) and takes precedence over ``progress``.
    """

    settings = settings or get_settings()
    docker = docker or DockerCliImagePreparer(settings)
    report = progress or (lambda _stage, _bytes: None)
    # Automatic retry: due failed rows become preparing again, then the normal
    # lease claim below serializes them. The update is one statement, so
    # concurrent workers cannot double-enqueue a row.
    requeue_due_failed_artifacts(session, settings)
    session.commit()
    row = claim_preparing_artifact(session, settings)
    if row is None:
        return PrepareOutcome(claimed=False)
    if progress_factory is not None:
        report = progress_factory(session, row)

    image = row.image_ref
    object_key = row.object_key
    attempts = row.attempts or 0
    session.commit()

    outcome = PrepareOutcome(claimed=True, image=image)
    work_dir = Path(settings.dataset_image_prep_work_dir)
    tar_path = temp_tarball_path(work_dir, image)
    candidates: list[tuple[RegistrySource, str]] = []
    errors: list[str] = []
    ready = False
    source_name: str | None = None
    attempted_sources: list[str] = []
    size_bytes: int | None = None
    pulled_ref: str | None = None

    try:
        if store is None:
            store, existing_size = _select_store(settings, object_key)
        else:
            try:
                existing_size = store.head_object(object_key)
            except ObjectMissing:
                existing_size = None
            except ObjectStoreError as exc:
                raise PrepareError(f"检查 OSS 对象 {object_key} 失败：{exc}") from exc
        if store is None:
            raise PrepareError(
                "未配置对象存储（S3_ENDPOINT/S3_ACCESS_KEY/S3_SECRET_KEY），无法上传镜像 tar"
            )
        outcome.endpoint = getattr(store, "endpoint", None)

        sources = effective_sources(session, settings)
        # ``effective_sources`` opens a read transaction; release it before the
        # manifest probes and multi-minute pull so no transaction stays open.
        session.rollback()
        outcome.source_order = [source.name for source in sources]

        if existing_size is not None:
            # A previous worker or the manual publish script already uploaded
            # this image; only stale local residue needs attention.
            ready = True
            size_bytes = existing_size
            outcome.already_exists = True
        else:
            if settings.dataset_image_prep_source_probe_enabled and sources:
                try:
                    ordering = order_sources_by_health(
                        image,
                        sources,
                        timeout=settings.dataset_image_prep_source_probe_timeout_seconds,
                        concurrency=settings.dataset_image_prep_source_probe_concurrency,
                        stats=source_stats_snapshot(),
                    )
                except Exception as exc:  # a probe must never block the pull
                    outcome.source_probes = [
                        {"error": f"镜像源探测失败：{exc}"}
                    ]
                else:
                    sources = ordering.sources
                    outcome.source_order = [source.name for source in sources]
                    outcome.source_skipped = ordering.skipped or None
                    outcome.source_probes = [
                        probe.as_dict() for probe in ordering.probes
                    ]
            candidates = candidate_ref_pairs(image, sources)
            try:
                work_dir.mkdir(parents=True, exist_ok=True)
            except OSError as exc:
                raise PrepareError(f"创建镜像准备工作目录 {work_dir} 失败：{exc}") from exc
            try:
                free = _free_bytes(work_dir)
            except OSError as exc:
                raise PrepareError(f"读取数据盘可用空间失败：{exc}") from exc
            minimum = max(0, int(settings.dataset_image_prep_min_free_bytes))
            if free < minimum:
                raise PrepareError(
                    f"磁盘可用空间不足：{work_dir} 所在数据盘仅剩 {free} 字节，"
                    f"低于最低要求 {minimum} 字节；请扩容数据盘后重试"
                )
            if not candidates:
                raise PrepareError(f"没有可用的镜像源，无法拉取 {image}")

            platform = (settings.dataset_image_prep_platform or "").strip()
            pull_errors: list[str] = []
            pull_started = time.monotonic()
            pull_attempt_seconds = 0.0
            attempts_per_source = max(
                1,
                int(
                    getattr(
                        settings,
                        "dataset_image_prep_pull_attempts_per_source",
                        2,
                    )
                    or 1,
                ),
            )
            failure_threshold = max(
                1,
                int(
                    getattr(
                        settings,
                        "dataset_image_prep_source_failure_threshold",
                        2,
                    )
                    or 1,
                ),
            )
            cooldown_seconds = max(
                0.0,
                float(
                    getattr(
                        settings,
                        "dataset_image_prep_source_cooldown_seconds",
                        600.0,
                    )
                    or 0.0,
                ),
            )
            supports_login = callable(getattr(docker, "login", None)) and callable(
                getattr(docker, "clear_login", None)
            )
            try:
                for source, candidate in candidates:
                    if source.name not in attempted_sources:
                        attempted_sources.append(source.name)
                    if source.auth is not None:
                        if not supports_login:
                            pull_errors.append(
                                f"{source.name} ({candidate})：镜像准备器不支持认证登录"
                            )
                            continue
                        login_started = time.monotonic()
                        try:
                            docker.login(  # type: ignore[union-attr]
                                source.registry,
                                source.auth.username,
                                source.auth.password,
                            )
                        except Exception as exc:
                            record_source_result(
                                source.name,
                                seconds=time.monotonic() - login_started,
                                bytes_transferred=0,
                                success=False,
                                failure_threshold=failure_threshold,
                                cooldown_seconds=cooldown_seconds,
                            )
                            pull_errors.append(
                                f"{source.name} ({candidate})：登录失败：{exc}"
                            )
                            continue
                    for attempt_index in range(attempts_per_source):
                        attempt_started = time.monotonic()
                        try:
                            report("pull", None)
                            docker.pull(candidate, platform)
                        except Exception as exc:
                            record_source_result(
                                source.name,
                                seconds=time.monotonic() - attempt_started,
                                bytes_transferred=0,
                                success=False,
                                failure_threshold=failure_threshold,
                                cooldown_seconds=cooldown_seconds,
                            )
                            pull_errors.append(f"{source.name} ({candidate})：{exc}")
                            # A retry on the same source resumes from the layers
                            # the DinD daemon already keeps; switching sources
                            # would throw that progress away.
                            if (
                                attempt_index + 1 < attempts_per_source
                                and _transient_pull_error(exc)
                            ):
                                continue
                            break
                        pull_attempt_seconds = time.monotonic() - attempt_started
                        pulled_ref = candidate
                        source_name = source.name
                        break
                    if pulled_ref is not None:
                        break
            finally:
                if supports_login:
                    docker.clear_login()  # type: ignore[union-attr]
            if pulled_ref is None:
                raise PrepareError(
                    "所有公开源均拉取失败：" + "；".join(pull_errors)
                )
            outcome.pull_seconds = time.monotonic() - pull_started

            canonical = image
            if pulled_ref != canonical:
                docker.tag(pulled_ref, canonical)
            outcome.pull_bytes = _image_size(docker, canonical)
            if source_name:
                record_source_result(
                    source_name,
                    seconds=pull_attempt_seconds,
                    bytes_transferred=outcome.pull_bytes or 0,
                    success=True,
                )
            outcome.source_stats = source_stats_snapshot()
            save_started = time.monotonic()
            report("save", 0)
            local_size = docker.export_gzip(
                canonical,
                str(tar_path),
                on_progress=lambda written: report("save", written),
            )
            report("save", local_size)
            outcome.save_seconds = time.monotonic() - save_started
            outcome.tar_bytes = local_size
            if local_size <= 0:
                raise PrepareError("导出的镜像 tar 为空")
            upload_started = time.monotonic()
            report("upload", local_size)
            store.put_file(
                object_key,
                tar_path,
                content_type=TARBALL_CONTENT_TYPE,
                timeout=UPLOAD_TIMEOUT_SECONDS,
            )
            outcome.upload_seconds = time.monotonic() - upload_started
            try:
                remote_size = store.head_object(object_key)
            except ObjectMissing as exc:
                raise PrepareError(f"上传后 HEAD 校验失败：对象 {object_key} 不存在") from exc
            except ObjectStoreError as exc:
                raise PrepareError(f"上传后 HEAD 校验失败：{exc}") from exc
            if remote_size != local_size:
                raise PrepareError(
                    f"上传校验失败：OSS 对象 {object_key} 大小 {remote_size} 字节，"
                    f"本地 tar 大小 {local_size} 字节"
                )
            ready = True
            size_bytes = local_size

        if ready:
            _mark_ready(row, size=size_bytes, source=source_name, now=datetime.now(UTC))
            # Commit the readiness before cleanup: a crash or slow ``docker rmi``
            # must not hide an already-uploaded tarball from the console.
            session.commit()
    except PrepareError as exc:
        errors.append(str(exc))
    except Exception as exc:  # unexpected docker/DB/store failure
        errors.append(f"镜像准备失败：{exc}")
    finally:
        refs = [image, *(candidate for _source, candidate in candidates)]
        cleanup_status, cleanup_error = _cleanup(docker, tar_path, refs)
        if ready:
            row.status = "ready"
            row.error = None
            row.next_attempt_at = None
        else:
            message = "；".join(errors) if errors else "镜像准备失败"
            row.status = "failed"
            row.error = message[:2000]
            # Keep the source that was reached (for example when the pull
            # succeeded but export/upload failed) so the console can diagnose.
            # When every source failed, record the attempted sources instead of
            # leaving a stale/null value next to the full error.
            if source_name:
                row.source = source_name
            elif attempted_sources:
                row.source = ", ".join(attempted_sources)
            row.next_attempt_at = _retry_at(
                attempts,
                max(1, int(settings.dataset_image_prep_max_attempts)),
                datetime.now(UTC),
            )
        row.local_cleanup = cleanup_status
        row.cleanup_error = cleanup_error
        # The attempt is over: no active stage may survive on a ready/failed
        # row, otherwise the readiness UI would keep rendering a live pull.
        row.stage = None
        row.stage_updated_at = None
        row.progress_bytes = None
        session.commit()
        outcome.status = row.status
        outcome.source = source_name or row.source
        outcome.size_bytes = size_bytes if ready else None
        outcome.local_cleanup = cleanup_status
        outcome.cleanup_error = cleanup_error
        outcome.error = row.error
        outcome.source_stats = source_stats_snapshot()
    return outcome


def sweep(
    session: Session,
    settings: Settings,
    docker: ImagePreparer | None = None,
    *,
    now: datetime | None = None,
    startup: bool = False,
) -> SweepOutcome:
    """Remove local residue for ready/failed rows and stale temporary tarballs.

    This runs at worker startup (to clear what an interrupted process left) and
    periodically. It only touches rows that still owe cleanup and files matching
    the worker's own ``dataset-image-*.tar.gz`` prefix, never platform images.

    ``startup=True`` additionally reclaims every ``preparing`` row (an
    interrupted pull leaves the status behind with a lease nobody owns), drops
    all temporary tarballs regardless of age, and sets ``next_attempt_at=now``
    after cleanup so the worker re-claims the row immediately. Periodic sweeps
    only touch expired leases and keep tarballs younger than
    ``STALE_TAR_SECONDS``.
    """

    settings = settings or get_settings()
    docker = docker or DockerCliImagePreparer(settings)
    now = now or datetime.now(UTC)
    outcome = SweepOutcome()
    lease_due = or_(
        DatasetImageArtifact.next_attempt_at.is_(None),
        DatasetImageArtifact.next_attempt_at <= now,
    )
    interrupted = DatasetImageArtifact.status == "preparing"
    if not startup:
        interrupted = and_(interrupted, lease_due)
    rows = list(
        session.scalars(
            select(DatasetImageArtifact).where(
                DatasetImageArtifact.tenant_id == str(DEFAULT_TENANT_ID),
                or_(
                    and_(
                        DatasetImageArtifact.status.in_(("ready", "failed")),
                        DatasetImageArtifact.local_cleanup != "done",
                    ),
                    interrupted,
                ),
            )
        )
    )
    sources: list[RegistrySource] = []
    if rows:
        try:
            sources = effective_sources(session, settings)
        except Exception:
            sources = []
        for row in rows:
            refs = [row.image_ref]
            try:
                for _source, candidate in candidate_ref_pairs(row.image_ref, sources):
                    if candidate not in refs:
                        refs.append(candidate)
            except Exception:
                pass
            cleanup_status, cleanup_error = _cleanup(docker, None, refs)
            row.local_cleanup = cleanup_status
            row.cleanup_error = cleanup_error
            if cleanup_status == "done":
                outcome.cleaned += 1
            else:
                outcome.cleanup_failed += 1
            if row.status == "preparing":
                # Keep the row claimable. A startup sweep is authoritative (the
                # previous process is gone), so the lease is reset to now; a
                # periodic sweep only cleans an already-expired lease and must
                # not move it.
                if startup:
                    row.next_attempt_at = now
                    row.claimed_at = None
                    row.lease_owner = None
                    # §6.7: the interrupted attempt is over — no live stage may
                    # survive the reclaim, otherwise the readiness UI would
                    # keep rendering a pull that no process is running.
                    row.stage = None
                    row.stage_updated_at = None
                    row.progress_bytes = None
            session.commit()

    work_dir = Path(settings.dataset_image_prep_work_dir)
    if work_dir.is_dir():
        cutoff = now.timestamp() - STALE_TAR_SECONDS
        for path in work_dir.glob(TARBALL_GLOB):
            try:
                if path.is_file() and (startup or path.stat().st_mtime < cutoff):
                    path.unlink()
                    outcome.tarballs_removed += 1
            except OSError:
                continue
    return outcome
