"""Effective concurrency for one evaluation (M4-01, design 06 §1).

The platform derives the real parallelism from what can actually run:

    effective = min(requested_concurrency, online pool runners, pool max)

`tenant_remaining_quota` and "GitHub remaining scheduling capacity" also
appear in the design formula but have no data source in this milestone; they
are intentionally left unbounded, while GitHub's own limits (matrix 256,
24h queue, 5d job) remain the outer envelope.
"""

from __future__ import annotations

from datetime import UTC, datetime, timedelta

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..config import Settings
from ..models import EvalCaseAttempt, EvalCaseRun, EvalRun, ResourcePool, Runner

# Values persisted on ``eval_run.queue_reason``; NULL means "not waiting".
QUEUE_REASON_CAPACITY_WAITING = "capacity_waiting"
QUEUE_REASON_CONCURRENCY_CAP = "concurrency_cap"
# #499: the pool has demand but no runner can register because the callback
# entry (runner tarball download + heartbeat) is unreachable.
QUEUE_REASON_RUNNER_CALLBACK_UNREACHABLE = "runner_callback_unreachable"
QUEUE_REASONS = (
    QUEUE_REASON_CAPACITY_WAITING,
    QUEUE_REASON_CONCURRENCY_CAP,
    QUEUE_REASON_RUNNER_CALLBACK_UNREACHABLE,
)

# Attempt states that prove a shard has already been released to GitHub.
# ``pending`` means "not released yet" and must not consume capacity.
RELEASED_ATTEMPT_STATUSES = (
    "dispatching",
    "queued",
    "leased",
    "running",
    "scoring",
    "uploading",
)


def combine_effective_concurrency(
    requested: int, runner_capacity: int, pool_max: int | None
) -> int:
    """Pure formula shared by the dispatcher, preflight and callbacks."""

    cap = max(0, int(requested or 0))
    cap = min(cap, max(0, int(runner_capacity or 0)))
    if pool_max is not None:
        cap = min(cap, max(0, int(pool_max)))
    return max(0, cap)


def pool_max_capacity(pool: ResourcePool | None) -> int | None:
    """Read the pool's max capacity (M4-03 column).

    Migration 0012 backfills legacy ``labels_json["max_capacity"]`` values into
    this column, so scheduling has a single source of truth; a missing/invalid
    value means "no platform-side pool bound" and the runner count binds.
    """

    if pool is None:
        return None
    value = getattr(pool, "max_capacity", None)
    if isinstance(value, bool) or not isinstance(value, int) or value <= 0:
        return None
    return value


def pool_runner_capacity(
    session: Session,
    pool: ResourcePool,
    *,
    settings: Settings,
    now: datetime | None = None,
) -> int:
    """Online/busy runners with a fresh heartbeat inside the pool."""

    now = now or datetime.now(UTC)
    stale_before = now - timedelta(seconds=settings.runner_heartbeat_timeout_seconds)
    return int(
        session.scalar(
            select(func.count())
            .select_from(Runner)
            .where(
                Runner.resource_pool_id == pool.id,
                Runner.status.in_(("online", "busy")),
                (Runner.last_heartbeat_at.is_(None))
                | (Runner.last_heartbeat_at >= stale_before),
            )
        )
        or 0
    )


def pool_in_flight(
    session: Session, pool: ResourcePool, *, exclude_run_id: str | None = None
) -> int:
    """Attempts already released to this pool, optionally ignoring one run.

    ``effective_concurrency`` is per evaluation, so two evaluations used to
    each receive the full pool capacity and oversubscribe it. A released
    attempt (dispatching → uploading) reserves the slot for its run until it
    reaches a terminal state; other runs subtract that reservation before they
    are allowed to release more shards (M8-44 #306).
    """

    statement = (
        select(func.count())
        .select_from(EvalCaseAttempt)
        .join(EvalCaseRun, EvalCaseRun.id == EvalCaseAttempt.eval_case_run_id)
        .join(EvalRun, EvalRun.id == EvalCaseRun.eval_run_id)
        .where(
            # M8-46 (#311): attribute a released attempt to the pool it was
            # actually dispatched to. After a run moves to its fallback pool,
            # its still-running spot attempts must keep consuming spot
            # capacity, not throttle the fixed fallback pool.
            func.coalesce(
                EvalCaseAttempt.resource_pool_id, EvalRun.resource_pool_id
            ) == pool.id,
            # A stale attempt of a terminal run must not reserve capacity for
            # every other run until the reaper clears it.
            EvalRun.status.in_(("queued", "running")),
            EvalCaseAttempt.status.in_(RELEASED_ATTEMPT_STATUSES),
        )
    )
    if exclude_run_id:
        statement = statement.where(EvalRun.id != exclude_run_id)
    return int(session.scalar(statement) or 0)


def pool_started_attempts(session: Session, pool: ResourcePool) -> int:
    """Attempts currently consuming an Agent slot across the whole pool."""

    return int(
        session.scalar(
            select(func.count())
            .select_from(EvalCaseAttempt)
            .join(EvalCaseRun, EvalCaseRun.id == EvalCaseAttempt.eval_case_run_id)
            .join(EvalRun, EvalRun.id == EvalCaseRun.eval_run_id)
            .where(
                func.coalesce(
                    EvalCaseAttempt.resource_pool_id, EvalRun.resource_pool_id
                ) == pool.id,
                EvalRun.status.in_(("queued", "running")),
                EvalCaseAttempt.status.in_(("running", "scoring", "uploading")),
            )
        )
        or 0
    )


def lock_pool(session: Session, pool_id: str) -> None:
    """Serialize cross-run capacity checks on PostgreSQL.

    SQLite ignores ``FOR UPDATE``; the caller already flushes a write (the
    run's ``effective_concurrency``) before counting, which takes its database
    write lock.
    """

    session.execute(
        select(ResourcePool.id).where(ResourcePool.id == pool_id).with_for_update()
    ).scalar_one_or_none()


def effective_concurrency(
    session: Session,
    run: EvalRun,
    *,
    settings: Settings,
    now: datetime | None = None,
) -> int:
    """Effective cap for ``run``; runs without a pool stay ungated.

    Synthetic/legacy runs have no ``resource_pool_id``; the pre-M4 path lets
    the GitHub queue schedule them and the runner count remains the real
    bound. Pool-backed runs (the M4 product path) are gated.
    """

    requested = int(run.requested_concurrency or 0)
    if not run.resource_pool_id:
        return max(0, requested)
    pool = session.get(ResourcePool, run.resource_pool_id)
    if pool is None or pool.status != "active":
        return 0
    pool_max = pool_max_capacity(pool)
    cap = combine_effective_concurrency(
        requested,
        pool_runner_capacity(session, pool, settings=settings, now=now),
        pool_max,
    )
    if pool_max is not None:
        # Pool-level in-flight reservation: a second evaluation sees only the
        # capacity the first evaluation's released attempts have not claimed.
        reserved_by_others = pool_in_flight(session, pool, exclude_run_id=run.id)
        cap = min(cap, max(0, pool_max - reserved_by_others))
    return cap
