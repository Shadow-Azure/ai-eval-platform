"""M8 (#290): dedicated dataset image preparation worker.

Runs in its own compose service behind the ``image-prep`` profile and talks to
a dedicated Docker-in-Docker daemon (``DOCKER_HOST``), never the host socket.
It runs 1-4 independent preparation tasks (``DATASET_IMAGE_PREP_CONCURRENCY``),
each with its own DB session; the claim uses SKIP LOCKED so two tasks never pull
the same image. A sweep only runs when no task is active, so it cannot delete a
temporary tarball a concurrent save is writing. Startup and periodic sweeps
clear residue left by an interrupted process. Exceptions are caught per task so
one bad image never stops the loop.

#481: the main loop is ``run_loop()``, refactored to keep every configured lane
busy whenever a slot frees up — the previous ``idle`` flag let one long pull
starve the whole queue. The executor, clock, sleep and stop predicate are
injectable so the refill behaviour has deterministic unit tests. A
``StageProgress`` reporter persists the claimed row's live stage/bytes and a
refresh thread keeps ``stage_updated_at`` warm during multi-minute pulls, so
the launch modal can render real progress instead of a frozen counter.

A daemon thread refreshes the healthcheck file every ``HEARTBEAT_INTERVAL``
seconds. A single pull can take minutes, so writing the heartbeat only between
passes would let the container healthcheck go stale mid-pull.
"""

from __future__ import annotations

import json
import signal
import threading
import time
from concurrent.futures import FIRST_COMPLETED, Future, ThreadPoolExecutor, wait
from datetime import UTC, datetime
from pathlib import Path
from types import FrameType

from sqlalchemy import update

from ..config import get_settings
from ..db import SessionLocal
from ..models import DatasetImageArtifact
from ..services.dataset_image_prep import (
    DockerCliImagePreparer,
    PrepareOutcome,
    prepare_one,
    sweep,
)
from ..services.image_prep_health import record_image_prep_heartbeat

SWEEP_INTERVAL_SECONDS = 600.0
HEARTBEAT_INTERVAL_SECONDS = 10.0
DB_HEARTBEAT_INTERVAL_SECONDS = 30.0
DEFAULT_STAGE_INTERVAL_SECONDS = 10.0

_STOP = False


def _handle_signal(_signum: int, _frame: FrameType | None) -> None:
    global _STOP
    _STOP = True


def write_heartbeat(path: Path) -> None:
    """Best-effort healthcheck timestamp; a failure is logged, never fatal."""

    try:
        path.write_text(str(time.time()), encoding="utf-8")
    except OSError as exc:  # pragma: no cover - healthcheck reports staleness
        print(f"image-prep: heartbeat write failed: {exc}", flush=True)


def heartbeat_loop(
    path: Path,
    stop: threading.Event,
    *,
    interval: float = HEARTBEAT_INTERVAL_SECONDS,
) -> None:
    """Write ``path`` every ``interval`` seconds until ``stop`` is set."""

    while not stop.wait(interval):
        write_heartbeat(path)


def start_heartbeat(
    path: Path,
    *,
    interval: float = HEARTBEAT_INTERVAL_SECONDS,
) -> tuple[threading.Thread, threading.Event]:
    """Start the daemon heartbeat thread and return it with its stop event."""

    stop = threading.Event()
    thread = threading.Thread(
        target=heartbeat_loop,
        args=(path, stop),
        kwargs={"interval": interval},
        name="image-prep-heartbeat",
        daemon=True,
    )
    thread.start()
    return thread, stop


def write_db_heartbeat() -> None:
    """Best-effort DB liveness row; the API/launch gate reads this instead of
    the container-local healthcheck file. A failure is logged, never fatal."""

    try:
        with SessionLocal() as session:
            record_image_prep_heartbeat(session, concurrency=None)
    except Exception as exc:  # pragma: no cover - retried every interval
        print(f"image-prep: db heartbeat failed: {exc}", flush=True)


def db_heartbeat_loop(
    stop: threading.Event,
    *,
    interval: float = DB_HEARTBEAT_INTERVAL_SECONDS,
) -> None:
    while not stop.wait(interval):
        write_db_heartbeat()


def start_db_heartbeat(
    *,
    interval: float = DB_HEARTBEAT_INTERVAL_SECONDS,
) -> tuple[threading.Thread, threading.Event]:
    stop = threading.Event()
    thread = threading.Thread(
        target=db_heartbeat_loop,
        args=(stop,),
        kwargs={"interval": interval},
        name="image-prep-db-heartbeat",
        daemon=True,
    )
    thread.start()
    return thread, stop


def run_sweep(settings, docker, *, startup: bool = False) -> None:
    """Best-effort residue cleanup; a failure is logged, never fatal.

    ``startup=True`` is used for the first pass, which reclaims interrupted
    ``preparing`` rows and every temporary tarball; periodic passes are
    conservative and keep active leases and fresh tarballs.
    """

    try:
        with SessionLocal() as session:
            result = sweep(session, settings, docker=docker, startup=startup)
        if result.cleaned or result.cleanup_failed or result.tarballs_removed:
            print(
                "image-prep: sweep "
                f"startup={startup} "
                f"cleaned={result.cleaned} "
                f"cleanup_failed={result.cleanup_failed} "
                f"tarballs_removed={result.tarballs_removed}",
                flush=True,
            )
    except Exception as exc:  # pragma: no cover - retried on the next sweep
        print(f"image-prep: sweep failed: {exc}", flush=True)


def preparation_concurrency(settings) -> int:
    """Bounded worker pool size; 1 keeps the historical serial behaviour."""

    raw = getattr(settings, "dataset_image_prep_concurrency", 1) or 1
    return max(1, min(4, int(raw)))


class StageProgress:
    """Persist the claimed row's live preparation stage for the readiness UI.

    ``prepare_one`` invokes this synchronously at stage boundaries and, during
    the save stage, for every exported chunk. Writes are throttled to one
    commit per ``interval`` seconds unless the stage itself changes, so a
    multi-GB export does not hammer the database. The shared row/session mean
    ``prepare_one``'s final cleanup (which clears the stage) always wins.
    """

    def __init__(
        self,
        session,
        row,
        *,
        interval: float = DEFAULT_STAGE_INTERVAL_SECONDS,
        clock=time.monotonic,
    ) -> None:
        self._session = session
        self._row = row
        self._interval = max(0.0, float(interval))
        self._clock = clock
        self._stage: str | None = None
        self._last_write: float | None = None

    def __call__(self, stage: str, bytes_done: int | None) -> None:
        now = self._clock()
        changed = stage != self._stage
        if (
            not changed
            and self._last_write is not None
            and now - self._last_write < self._interval
        ):
            return
        self._stage = stage
        self._last_write = now
        self._row.stage = stage
        self._row.stage_updated_at = datetime.now(UTC)
        self._row.progress_bytes = bytes_done
        try:
            self._session.commit()
        except Exception as exc:  # progress is best-effort, never fatal
            print(f"image-prep: stage write failed: {exc}", flush=True)
            self._session.rollback()


def _stage_progress_factory(settings):
    """Build the per-attempt progress reporter for ``prepare_one``."""

    interval = max(
        2.0,
        float(
            getattr(
                settings,
                "dataset_image_prep_progress_interval_seconds",
                DEFAULT_STAGE_INTERVAL_SECONDS,
            )
            or DEFAULT_STAGE_INTERVAL_SECONDS,
        ),
    )

    def factory(session, row) -> StageProgress:
        return StageProgress(session, row, interval=interval)

    return factory


def refresh_stage_heartbeats() -> int:
    """Keep claimed rows' ``stage_updated_at`` warm while long pulls run.

    ``StageProgress`` only writes at stage boundaries, so a 30-minute pull
    would otherwise look stale. This bulk refresh (own short session) touches
    every claimed row with an active stage; the readiness UI flags rows whose
    ``stage_updated_at`` is much older than the worker's interval.
    """

    try:
        with SessionLocal() as session:
            result = session.execute(
                update(DatasetImageArtifact)
                .where(
                    DatasetImageArtifact.status == "preparing",
                    DatasetImageArtifact.claimed_at.is_not(None),
                    DatasetImageArtifact.stage.is_not(None),
                )
                .values(stage_updated_at=datetime.now(UTC))
                .execution_options(synchronize_session=False)
            )
            session.commit()
            return int(result.rowcount or 0)
    except Exception as exc:  # pragma: no cover - retried every interval
        print(f"image-prep: stage refresh failed: {exc}", flush=True)
        return 0


def stage_refresh_loop(
    stop: threading.Event,
    *,
    interval: float = DEFAULT_STAGE_INTERVAL_SECONDS,
) -> None:
    while not stop.wait(max(1.0, float(interval))):
        refresh_stage_heartbeats()


def start_stage_refresh(
    *,
    interval: float = DEFAULT_STAGE_INTERVAL_SECONDS,
) -> tuple[threading.Thread, threading.Event]:
    stop = threading.Event()
    thread = threading.Thread(
        target=stage_refresh_loop,
        args=(stop,),
        kwargs={"interval": interval},
        name="image-prep-stage-refresh",
        daemon=True,
    )
    thread.start()
    return thread, stop


def _prepare_task(settings, docker) -> PrepareOutcome:
    """One preparation attempt with its own DB session (pool worker)."""

    progress_factory = _stage_progress_factory(settings)
    with SessionLocal() as session:
        return prepare_one(
            session,
            settings,
            docker=docker,
            progress_factory=progress_factory,
        )


def log_prepare_outcome(outcome: PrepareOutcome) -> None:
    """Emit one searchable line per image plus its source-probe evidence."""

    if not outcome.claimed:
        return
    print(
        "image-prep: prepare "
        f"image={outcome.image} status={outcome.status} "
        f"source={outcome.source} size={outcome.size_bytes} "
        f"endpoint={outcome.endpoint} "
        f"pull_s={_seconds(outcome.pull_seconds)} "
        f"pull_bytes={outcome.pull_bytes} "
        f"save_s={_seconds(outcome.save_seconds)} "
        f"upload_s={_seconds(outcome.upload_seconds)} "
        f"tar_bytes={outcome.tar_bytes} "
        f"source_order={outcome.source_order or []} "
        f"source_skipped={outcome.source_skipped or []} "
        f"cleanup={outcome.local_cleanup} "
        f"error={(outcome.error or '')[:200]}",
        flush=True,
    )
    if outcome.source_probes:
        print(
            "image-prep: source-probe "
            + json.dumps(outcome.source_probes, ensure_ascii=False),
            flush=True,
        )
    if outcome.source_stats:
        print(
            "image-prep: source-stats "
            + json.dumps(outcome.source_stats, ensure_ascii=False),
            flush=True,
        )


def _seconds(value: float | None) -> str:
    return "?" if value is None else f"{value:.1f}"


def _handle_finished(future: Future) -> bool:
    """Log one finished task; return whether it claimed an image."""

    try:
        outcome = future.result()
    except Exception as exc:  # one bad image must not stop the loop
        print(f"image-prep: prepare failed: {exc}", flush=True)
        return False
    log_prepare_outcome(outcome)
    return bool(outcome.claimed)


def run_loop(
    settings,
    docker,
    *,
    pool,
    should_stop,
    poll_seconds: float,
    concurrency: int,
    sweep_interval: float = SWEEP_INTERVAL_SECONDS,
    clock=time.monotonic,
    sleep=time.sleep,
    sweeper=None,
) -> None:
    """Consume the preparation queue until ``should_stop`` turns true.

    #481 refill contract: while a lane is idle and a sweep is not due, submit a
    replacement task immediately — the previous ``idle`` flag stopped refilling
    after a batch that mixed long pulls with empty claims, so one slow source
    starved the other lanes and the whole queue behind them. A batch that finds
    nothing to claim (empty queue) paces its replacement at ``poll_seconds``
    instead of hot-claiming the database.

    The sweep only runs when ``pending`` is empty (drain first), so it can
    never delete a temporary tarball a concurrent save is writing; a
    continuously busy queue is swept as soon as it drains. ``pool``,
    ``should_stop``, ``clock``, ``sleep`` and ``sweeper`` are injectable for
    deterministic tests.
    """

    drain = sweeper or run_sweep
    pending: set[Future] = set()
    next_sweep = clock() + sweep_interval
    while not should_stop():
        sweep_due = clock() >= next_sweep
        if sweep_due and not pending:
            drain(settings, docker)
            next_sweep = clock() + sweep_interval
            continue
        if not sweep_due:
            while len(pending) < concurrency and not should_stop():
                pending.add(pool.submit(_prepare_task, settings, docker))
        if not pending:
            sleep(poll_seconds)
            continue
        done, pending = wait(
            pending, timeout=poll_seconds, return_when=FIRST_COMPLETED
        )
        claimed_any = False
        for future in done:
            claimed_any = _handle_finished(future) or claimed_any
        if done and not claimed_any:
            # The freshest claim pass found an empty queue. Pace the next
            # refill at the poll interval; lanes still in flight keep running
            # and a batch that does claim work skips this sleep entirely.
            sleep(poll_seconds)


def main() -> int:
    settings = get_settings()
    signal.signal(signal.SIGTERM, _handle_signal)
    signal.signal(signal.SIGINT, _handle_signal)

    heartbeat = Path(settings.dataset_image_prep_heartbeat_path)
    heartbeat.parent.mkdir(parents=True, exist_ok=True)
    poll_seconds = max(0.1, float(settings.dataset_image_prep_poll_seconds))

    if not settings.dataset_image_prep_enabled:
        # Compose uses ``restart: unless-stopped`` and a healthcheck on this
        # file. Exiting 0 here would restart the container in a loop and never
        # turn the healthcheck green, so a disabled worker idles and keeps
        # writing the heartbeat until SIGTERM stops it.
        print("image-prep: disabled (DATASET_IMAGE_PREP_ENABLED=false)", flush=True)
        write_heartbeat(heartbeat)
        while not _STOP:
            time.sleep(poll_seconds)
            write_heartbeat(heartbeat)
        return 0

    docker = DockerCliImagePreparer(settings)

    heartbeat_thread, heartbeat_stop = start_heartbeat(heartbeat)
    db_heartbeat_thread, db_heartbeat_stop = start_db_heartbeat()
    stage_thread, stage_stop = start_stage_refresh(
        interval=max(
            2.0,
            float(
                getattr(
                    settings,
                    "dataset_image_prep_progress_interval_seconds",
                    DEFAULT_STAGE_INTERVAL_SECONDS,
                )
                or DEFAULT_STAGE_INTERVAL_SECONDS,
            ),
        )
    )
    # Make the worker visible to the launch gate immediately, before the first
    # (potentially multi-minute) pull starts.
    write_db_heartbeat()
    concurrency = preparation_concurrency(settings)
    print(f"image-prep: starting concurrency={concurrency}", flush=True)
    try:
        # Clear whatever a previous process left before claiming new work. The
        # startup sweep also reclaims preparing rows whose worker was killed.
        run_sweep(settings, docker, startup=True)
        with ThreadPoolExecutor(
            max_workers=concurrency, thread_name_prefix="image-prep"
        ) as pool:
            run_loop(
                settings,
                docker,
                pool=pool,
                should_stop=lambda: _STOP,
                poll_seconds=poll_seconds,
                concurrency=concurrency,
            )
    finally:
        stage_stop.set()
        stage_thread.join(timeout=5.0)
        heartbeat_stop.set()
        heartbeat_thread.join(timeout=max(1.0, poll_seconds + 1.0))
        write_heartbeat(heartbeat)
        db_heartbeat_stop.set()
        db_heartbeat_thread.join(timeout=5.0)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
