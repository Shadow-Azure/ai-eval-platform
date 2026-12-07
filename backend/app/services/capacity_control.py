"""Spot resource-pool capacity controller (M4-03 B, design 06 §6.1).

The controller keeps a pool's capacity in step with its queue:

    gap      = queued shards - idle runners - starting instances * runners/instance
    current  = online/busy runners + starting instances
    desired  = min(max_capacity, current + ceil(gap / runners/instance))

A tick either creates a bounded batch of instances through the provisioner
seam, releases idle instances above ``min_capacity`` or only records a waiting
reason. Two rules are load-bearing for the product:

1. **Waiting never fails work.** A price above threshold, missing inventory or
   a provider error only persist a stable reason and an event; evaluation
   cases stay queued and the retry loop keeps trying.
2. **Drain before release.** Scale-down marks the runner ``draining``, then
   deregisters it (``offline``), and only then releases its instance, so a
   released instance can never take a newly dispatched job with it.

Everything is idempotent across ticks: state events use a dedupe key derived
from the pool and the observable state, so repeated passes over an unchanged
pool add no rows.
"""

from __future__ import annotations

import math
from collections.abc import Mapping
from datetime import UTC, datetime, timedelta
from decimal import Decimal
from typing import Any

from sqlalchemy import and_, func, select
from sqlalchemy.orm import Session

from ..config import Settings
from ..models import (
    Connection,
    EvalCaseAttempt,
    EvalCaseRun,
    EvalRun,
    ProvisionedInstance,
    ResourceEvent,
    ResourcePool,
    Runner,
)
from ..money import Money, money_str
from . import spot_fallback
from .capacity import QUEUE_REASON_RUNNER_CALLBACK_UNREACHABLE
from .provisioning import (
    InstanceSpec,
    PriceQuote,
    Provisioner,
    ProvisionerError,
    get_provisioner,
)
from .runner_callback import probe_runner_callback

#: Reasons persisted on ``resource_pool.capacity_reason`` (design 06 §6.1).
REASON_PRICE_ABOVE_THRESHOLD = "resource_price_above_threshold"
REASON_INVENTORY_INSUFFICIENT = "resource_inventory_insufficient"
REASON_PROVISIONER_UNAVAILABLE = "provisioner_unavailable"
REASON_CAPACITY_SCALE_UP = "capacity_scale_up"
REASON_CAPACITY_SCALE_DOWN = "capacity_scale_down"
REASON_PROVISIONING_FAILED = "resource_provisioning_failed"
REASON_PROVIDER_AUTH_FAILED = "resource_provider_auth_failed"
REASON_ACCOUNT_BALANCE_INSUFFICIENT = "resource_account_balance_insufficient"
REASON_RUNNER_REGISTRATION_UNAVAILABLE = "runner_registration_unavailable"
#: The pool has queue demand and no live runner, but the address spot instances
#: use to download the runner and report heartbeats is not reachable (#499).
REASON_RUNNER_CALLBACK_UNREACHABLE = QUEUE_REASON_RUNNER_CALLBACK_UNREACHABLE

EVENT_CAPACITY_UPDATED = "resource.capacity.updated"
EVENT_CAPACITY_SCALED_DOWN = "resource.capacity.scaled_down"
EVENT_CAPACITY_RELEASED = "resource.capacity.released"
EVENT_PROVISIONING_FAILED = "resource.provisioning_failed"
EVENT_RELEASE_FAILED = "resource.release_failed"
EVENT_PROVISIONING_TESTED = "resource.provisioning_tested"
EVENT_INSTANCE_REGISTERED = "resource.instance.registered"
EVENT_INSTANCE_INTERRUPTED = "resource.instance.interrupted"
EVENT_INSTANCE_CREATE_TIMEOUT = "resource.instance.create_timeout"
EVENT_PROVIDER_SYNC_FAILED = "resource.provider.sync_failed"
#: One alert per callback outage window; the queue is stalled even though the
#: capacity controller keeps retrying instance creation.
EVENT_RUNNER_CALLBACK_UNREACHABLE = "resource.runner_callback.unreachable"

PROVISIONING_MODE_SPOT = "spot"
PROVISIONING_MODE_FIXED = "fixed"

#: Shards in these attempt states still wait for a runner. ``pending`` is the
#: state the dispatcher's capacity gate leaves an attempt in *before* it is
#: sent, so counting only ``queued`` deadlocks an empty spot pool: the gate
#: withholds the dispatch that would mark attempts queued, the controller sees
#: no gap, and never creates the first instance. Treat every not-yet-started
#: attempt as queue demand so the pool can bootstrap from zero.
WAITING_ATTEMPT_STATUSES = ("pending", "dispatching", "queued")
#: Provisioned instances that already reserve future runner capacity.
STARTING_INSTANCE_STATUSES = ("requested", "creating", "registering")
#: Runners that count towards the pool's current size.
LIVE_RUNNER_STATUSES = ("online", "busy")
#: Runner state that can be released by scale-down.
IDLE_RUNNER_STATUS = "online"
#: M8-48 (#313): offline/draining rows are history. They are kept for
#: diagnosis and cleaned by the runner retention pass, never counted as
#: capacity even if a stale heartbeat happens to look fresh.
HISTORICAL_RUNNER_STATUSES = ("offline", "draining")
DEFAULT_RUNNERS_PER_INSTANCE = 1
DEFAULT_INSTANCE_TYPE = "standard"


# ---------------------------------------------------------------------------
# Small normalization helpers (SQLite returns naive datetimes)
# ---------------------------------------------------------------------------


def _aware(value: datetime | None) -> datetime | None:
    if value is None or value.tzinfo is not None:
        return value
    return value.replace(tzinfo=UTC)


def _iso(value: datetime | None) -> str | None:
    aware = _aware(value)
    return None if aware is None else aware.isoformat(timespec="microseconds")


def _decimal_str(value: Decimal | None) -> str | None:
    return None if value is None else str(value)


def _json_safe(value: Any) -> Any:
    """Event payloads must stay JSON-serializable on both dialects."""

    if isinstance(value, Decimal):
        return _decimal_str(value)
    if isinstance(value, datetime):
        return _iso(value)
    if isinstance(value, Mapping):
        return {str(key): _json_safe(item) for key, item in value.items()}
    if isinstance(value, (list, tuple, set, frozenset)):
        return [_json_safe(item) for item in value]
    return value


def _instance_config(pool: ResourcePool) -> dict[str, Any]:
    return dict(pool.instance_config_json) if isinstance(pool.instance_config_json, dict) else {}


def runners_per_instance(pool: ResourcePool) -> int:
    """Runner slots one provisioned instance contributes (default 1)."""

    raw = _instance_config(pool).get("runners_per_instance", DEFAULT_RUNNERS_PER_INSTANCE)
    try:
        value = int(raw)
    except (TypeError, ValueError):
        return DEFAULT_RUNNERS_PER_INSTANCE
    return max(1, value)


#: Aliyun ``RunInstances`` accepts ``SpotDuration`` 0 or 1 only. One hour is
#: the longest protection the provider can guarantee today; a case timeout
#: beyond it is still handled by the spot interruption retry/fallback path.
SPOT_DURATION_MAX_HOURS = 1


def required_spot_duration_hours(session: Session, pool: ResourcePool) -> int:
    """M8-52: request the longest spot protection Aliyun actually supports.

    Aliyun ``RunInstances`` only accepts ``SpotDuration`` 0 or 1: 1 keeps the
    instance for the first hour, 0 has no guarantee. A case timeout longer
    than one hour is still requested as 1 and relies on the spot interruption
    retry/fallback path if the instance is reclaimed later.
    """

    statement = (
        select(func.max(EvalRun.case_timeout_seconds))
        .select_from(EvalCaseAttempt)
        .join(
            EvalCaseRun,
            and_(
                EvalCaseRun.tenant_id == EvalCaseAttempt.tenant_id,
                EvalCaseRun.id == EvalCaseAttempt.eval_case_run_id,
            ),
        )
        .join(
            EvalRun,
            and_(
                EvalRun.tenant_id == EvalCaseRun.tenant_id,
                EvalRun.id == EvalCaseRun.eval_run_id,
            ),
        )
        .where(
            func.coalesce(
                EvalCaseAttempt.resource_pool_id, EvalRun.resource_pool_id
            ) == pool.id,
            EvalCaseAttempt.status.in_(
                ("pending", "dispatching", "queued", "leased", "running", "scoring", "uploading")
            ),
        )
    )
    timeout = session.scalar(statement)
    if timeout is None:
        timeout = 3600
    requested = max(1, math.ceil(int(timeout) / 3600))
    return min(requested, SPOT_DURATION_MAX_HOURS)


def instance_spec(pool: ResourcePool, *, spot_duration_hours: int | None = None) -> InstanceSpec:
    """Provisioner request built from the pool's frozen instance config."""

    config = _instance_config(pool)
    instance_type = config.get("instance_type")
    if not isinstance(instance_type, str) or not instance_type.strip():
        instance_type = DEFAULT_INSTANCE_TYPE
    image_id = config.get("image_id")
    return InstanceSpec(
        instance_type=instance_type,
        image_id=image_id if isinstance(image_id, str) and image_id else None,
        spot=pool.provisioning_mode == PROVISIONING_MODE_SPOT,
        spot_duration_hours=spot_duration_hours,
    )


# ---------------------------------------------------------------------------
# State queries
# ---------------------------------------------------------------------------


def _queued_attempts(session: Session, pool: ResourcePool) -> int:
    """Shards of this pool's runs that are still waiting for a runner."""

    statement = (
        select(func.count())
        .select_from(EvalCaseAttempt)
        .join(
            EvalCaseRun,
            and_(
                EvalCaseRun.tenant_id == EvalCaseAttempt.tenant_id,
                EvalCaseRun.id == EvalCaseAttempt.eval_case_run_id,
            ),
        )
        .join(
            EvalRun,
            and_(
                EvalRun.tenant_id == EvalCaseRun.tenant_id,
                EvalRun.id == EvalCaseRun.eval_run_id,
            ),
        )
        .where(
            # M8-46 (#311): attribute a waiting attempt to the pool it will
            # actually run in. A run that moved to a fallback pool can still
            # have shards already dispatched to this spot pool; counting the
            # attempt's own pool keeps those jobs alive without also counting
            # them as fixed-pool demand.
            func.coalesce(
                EvalCaseAttempt.resource_pool_id, EvalRun.resource_pool_id
            ) == pool.id,
            EvalCaseAttempt.status.in_(WAITING_ATTEMPT_STATUSES),
        )
    )
    return int(session.scalar(statement) or 0)


def _runner_count(
    session: Session,
    pool: ResourcePool,
    *,
    settings: Settings,
    now: datetime,
    statuses: tuple[str, ...],
    exclude_busy: bool = False,
) -> int:
    stale_before = now - timedelta(seconds=settings.runner_heartbeat_timeout_seconds)
    conditions = [
        Runner.resource_pool_id == pool.id,
        Runner.status.in_(statuses),
        # M8-48: explicitly exclude historical rows as well as the allow-list;
        # an offline row must never contribute to current/desired capacity.
        Runner.status.not_in(HISTORICAL_RUNNER_STATUSES),
        Runner.last_heartbeat_at.is_(None) | (Runner.last_heartbeat_at >= stale_before),
    ]
    if exclude_busy:
        # M8-39: the cloud-init heartbeat reports "online" while a case is
        # running; the busy binding is the only reliable signal that this
        # runner is not idle. Counting it as idle made the controller retire a
        # running single-case spot job.
        conditions.append(Runner.busy_case_attempt_id.is_(None))
    statement = select(func.count()).select_from(Runner).where(*conditions)
    return int(session.scalar(statement) or 0)


def _starting_instances(session: Session, pool: ResourcePool) -> int:
    return int(
        session.scalar(
            select(func.count())
            .select_from(ProvisionedInstance)
            .where(
                ProvisionedInstance.resource_pool_id == pool.id,
                ProvisionedInstance.status.in_(STARTING_INSTANCE_STATUSES),
            )
        )
        or 0
    )


def _connection(session: Session, pool: ResourcePool) -> Connection | None:
    if not pool.connection_id:
        return None
    return session.get(Connection, pool.connection_id)


def _quote(
    pool: ResourcePool,
    *,
    session: Session,
    provisioner: Provisioner | None,
    connection: Connection | None,
    now: datetime,
) -> PriceQuote | None:
    """Spot quote, or ``None`` when no provisioner/connection can answer."""

    if provisioner is None:
        return None
    if pool.provisioning_mode == PROVISIONING_MODE_SPOT and connection is None:
        return None
    return provisioner.quote(
        connection=connection, pool=pool, now=now, session=session
    )


def _capacity_reason(
    pool: ResourcePool,
    *,
    gap: int,
    idle: int,
    quote: PriceQuote | None,
    provisioner: Provisioner | None,
    connection: Connection | None,
) -> str | None:
    """Stable reason for the state, ordered by what blocks creation first."""

    if gap > 0:
        threshold = pool.price_threshold_cny
        if quote is not None and threshold is not None:
            # Provisioners quote Decimals, but coerce defensively so a
            # provider returning a str/float cannot turn into a swallowed error.
            if Money.of(quote.price_cny) > Money.of(threshold):
                return REASON_PRICE_ABOVE_THRESHOLD
        if quote is not None and not quote.available:
            return REASON_INVENTORY_INSUFFICIENT
        if pool.provisioning_mode == PROVISIONING_MODE_SPOT and (
            provisioner is None or connection is None
        ):
            return REASON_PROVISIONER_UNAVAILABLE
        return REASON_CAPACITY_SCALE_UP
    if gap == 0 and idle > pool.min_capacity:
        return REASON_CAPACITY_SCALE_DOWN
    return None


def _build_state(
    session: Session,
    pool: ResourcePool,
    *,
    settings: Settings,
    now: datetime,
    provisioner: Provisioner | None,
    connection: Connection | None,
    quote: PriceQuote | None,
    quote_error: ProvisionerError | None = None,
    use_persisted_reason: bool = True,
) -> dict[str, Any]:
    queued = _queued_attempts(session, pool)
    idle = _runner_count(
        session,
        pool,
        settings=settings,
        now=now,
        statuses=(IDLE_RUNNER_STATUS,),
        exclude_busy=True,
    )
    live = _runner_count(
        session,
        pool,
        settings=settings,
        now=now,
        statuses=LIVE_RUNNER_STATUSES,
    )
    starting = _starting_instances(session, pool)
    slots = runners_per_instance(pool)
    # Queue demand beyond the runners already available (idle + in-flight
    # registrations), in runner slots.
    queue_gap = max(0, queued - idle - starting * slots)
    # M8-48 (#313): warm-pool floor. min_capacity is a runner count: keep at
    # least that much live capacity even when no shard is waiting. The default
    # (0) keeps the M8-34 zero-resident behaviour unchanged.
    warm_gap = max(0, int(pool.min_capacity) - live - starting * slots)
    # The controller acts on whichever deficit is larger; ``capacity_gap``
    # keeps its historical queue-only meaning for the console and tests.
    capacity_deficit = max(queue_gap, warm_gap)
    current_size = live + starting
    desired = min(pool.max_capacity, current_size + math.ceil(capacity_deficit / slots))
    reason = _capacity_reason(
        pool,
        gap=capacity_deficit,
        idle=idle,
        quote=quote,
        provisioner=provisioner,
        connection=connection,
    )
    if quote_error is not None:
        reason = _provisioning_reason(quote_error.code)
    # #499: keep showing the callback outage between reconcile ticks. The
    # persisted reason is only reused while the pool still has queue demand and
    # no live runner; a healthy registration or a fresh controller pass clears
    # it again. The controller itself always starts from the fresh reason so it
    # can clear a recovered outage.
    if (
        use_persisted_reason
        and pool.capacity_reason == REASON_RUNNER_CALLBACK_UNREACHABLE
        and queued > 0
        and live == 0
        and reason in (REASON_CAPACITY_SCALE_UP, None)
    ):
        reason = REASON_RUNNER_CALLBACK_UNREACHABLE
    price = quote.price_cny if quote is not None else None
    return {
        "pool_id": pool.id,
        "provisioning_mode": pool.provisioning_mode,
        "checked_at": _iso(now),
        "queued_attempts": queued,
        "idle_runners": idle,
        "live_runners": live,
        "starting_instances": starting,
        "runners_per_instance": slots,
        "min_capacity": pool.min_capacity,
        "max_capacity": pool.max_capacity,
        "current_size": current_size,
        "desired_capacity": desired,
        "capacity_gap": queue_gap,
        "capacity_deficit": capacity_deficit,
        "queue_gap": queue_gap,
        "warm_pool_gap": warm_gap,
        "price_cny": money_str(price),
        "price_threshold_cny": money_str(pool.price_threshold_cny),
        "price_available": quote.available if quote is not None else None,
        "provider_error": quote_error.code if quote_error is not None else None,
        "capacity_reason": reason,
        "last_checked_at": _iso(pool.last_checked_at),
        "next_check_at": _iso(pool.next_check_at),
    }


def pool_capacity_state(
    session: Session,
    pool: ResourcePool,
    *,
    settings: Settings,
    now: datetime | None = None,
    provisioner: Provisioner | None = None,
) -> dict[str, Any]:
    """Read-only capacity snapshot for ``pool`` (no writes, no events)."""

    now = now or datetime.now(UTC)
    connection = _connection(session, pool)
    quote_error: ProvisionerError | None = None
    try:
        quote = _quote(
            pool, session=session, provisioner=provisioner, connection=connection, now=now
        )
    except ProvisionerError as exc:
        quote = None
        quote_error = exc
    return _build_state(
        session,
        pool,
        settings=settings,
        now=now,
        provisioner=provisioner,
        connection=connection,
        quote=quote,
        quote_error=quote_error,
    )


# ---------------------------------------------------------------------------
# Event log
# ---------------------------------------------------------------------------


def append_resource_event(
    session: Session,
    pool: ResourcePool,
    event_type: str,
    payload: Mapping[str, Any] | None = None,
    *,
    dedupe_key: str | None = None,
) -> ResourceEvent | None:
    """Add one event unless ``dedupe_key`` was already recorded for the pool.

    The unique ``(tenant_id, dedupe_key)`` constraint is the durable dedupe:
    it survives process restarts and commits per pool, so an unchanged pool
    state never adds a second row on the next tick.
    """

    if dedupe_key is not None:
        existing = session.scalar(
            select(ResourceEvent.id).where(
                ResourceEvent.tenant_id == pool.tenant_id,
                ResourceEvent.dedupe_key == dedupe_key,
            )
        )
        if existing is not None:
            return None
    event = ResourceEvent(
        tenant_id=pool.tenant_id,
        resource_pool_id=pool.id,
        connection_id=pool.connection_id,
        event_type=event_type,
        payload_json=_json_safe(dict(payload or {})),
        dedupe_key=dedupe_key,
    )
    session.add(event)
    session.flush()
    return event


def _state_dedupe_key(pool: ResourcePool, state: Mapping[str, Any], reason: str | None) -> str:
    return (
        f"{pool.id}:capacity:{reason}:{state['capacity_deficit']}:{state['price_cny']}"
    )


def _provisioning_reason(code: str) -> str:
    """Map a provider error code to a stable user-facing pool reason."""

    if code == "runner_registration_unavailable":
        return REASON_RUNNER_REGISTRATION_UNAVAILABLE
    if code == "cloud_account_balance_insufficient":
        return REASON_ACCOUNT_BALANCE_INSUFFICIENT
    if code in ("aliyun_auth_failed", "connection_credential_invalid",
                "connection_credential_unreadable"):
        return REASON_PROVIDER_AUTH_FAILED
    return REASON_PROVISIONING_FAILED


# ---------------------------------------------------------------------------
# Scale up / scale down
# ---------------------------------------------------------------------------


def _record_provisioning_failure(
    session: Session,
    pool: ResourcePool,
    *,
    code: str,
    state: Mapping[str, Any],
    message: str | None = None,
) -> None:
    append_resource_event(
        session,
        pool,
        EVENT_PROVISIONING_FAILED,
        {
            "reason": pool.capacity_reason,
            "code": code,
            "message": message,
            "capacity_gap": state["capacity_gap"],
            "capacity_deficit": state["capacity_deficit"],
            "price_cny": state["price_cny"],
        },
        dedupe_key=(
            f"{pool.id}:provisioning_failed:{code}:"
            f"{state['capacity_deficit']}:{state['price_cny']}"
        ),
    )


def _scale_up(
    session: Session,
    pool: ResourcePool,
    *,
    state: Mapping[str, Any],
    provisioner: Provisioner,
    connection: Connection | None,
    settings: Settings,
    now: datetime,
) -> int:
    slots = int(state["runners_per_instance"])
    headroom = max(0, pool.max_capacity - int(state["current_size"]))
    needed = (
        math.ceil(int(state["capacity_deficit"]) / slots)
        if state["capacity_deficit"]
        else 0
    )
    batch = min(headroom, needed, max(0, int(settings.eval_capacity_batch_size)))
    if batch <= 0:
        return 0

    spot_duration = (
        required_spot_duration_hours(session, pool)
        if pool.provisioning_mode == PROVISIONING_MODE_SPOT
        else None
    )
    spec = instance_spec(pool, spot_duration_hours=spot_duration)
    created = 0
    for _ in range(batch):
        try:
            provisioner.create(
                session=session,
                connection=connection,
                pool=pool,
                spec=spec,
                now=now,
            )
        except ProvisionerError as exc:
            # Provider failures never fail cases: record the reason and let the
            # next tick (after next_check_at) try again.
            pool.capacity_reason = _provisioning_reason(exc.code)
            _record_provisioning_failure(
                session, pool, code=exc.code, state=state, message=exc.message
            )
            break
        created += 1
    return created


def _runner_instance(
    session: Session, pool: ResourcePool, runner: Runner
) -> ProvisionedInstance | None:
    return session.scalar(
        select(ProvisionedInstance)
        .where(
            ProvisionedInstance.resource_pool_id == pool.id,
            ProvisionedInstance.runner_id == runner.id,
            ProvisionedInstance.status != "released",
        )
        .order_by(ProvisionedInstance.created_at.desc(), ProvisionedInstance.id.desc())
    )


def _idle_runners_for_release(
    session: Session,
    pool: ResourcePool,
    *,
    settings: Settings,
    now: datetime,
    limit: int,
) -> list[Runner]:
    """Fresh idle runners, newest first, so the newest instance is retired.

    M8-48 (#313): a runner registered less than
    ``eval_spot_runner_min_idle_seconds`` ago is protected. In a zero-resident
    pool the controller otherwise sees a just-registered runner as surplus and
    releases the instance in the same tick the waiting shard is about to bind.
    """

    stale_before = now - timedelta(seconds=settings.runner_heartbeat_timeout_seconds)
    registered_before = now - timedelta(
        seconds=max(0, settings.eval_spot_runner_min_idle_seconds)
    )
    statement = (
        select(Runner)
        .where(
            Runner.resource_pool_id == pool.id,
            Runner.status == IDLE_RUNNER_STATUS,
            Runner.status.not_in(HISTORICAL_RUNNER_STATUSES),
            Runner.busy_case_attempt_id.is_(None),
            Runner.last_heartbeat_at.is_(None) | (Runner.last_heartbeat_at >= stale_before),
            func.coalesce(Runner.registered_at, Runner.created_at) <= registered_before,
        )
        .order_by(
            func.coalesce(Runner.registered_at, Runner.created_at).desc(),
            Runner.id.desc(),
        )
        .limit(limit)
    )
    return list(session.scalars(statement))


def _retry_pending_releases(
    session: Session,
    pool: ResourcePool,
    *,
    provisioner: Provisioner,
    now: datetime,
) -> int:
    """Retry instances whose release failed in an earlier tick (M4-03).

    The runner is already deregistered at that point, so it is no longer in
    ``_idle_runners_for_release``; without this pass a failed release would
    keep paying for the instance forever.
    """

    released = 0
    pending = list(
        session.scalars(
            select(ProvisionedInstance).where(
                ProvisionedInstance.resource_pool_id == pool.id,
                ProvisionedInstance.status == "draining",
            )
        )
    )
    for instance in pending:
        try:
            provisioner.release(session=session, instance=instance, now=now)
        except ProvisionerError as exc:
            append_resource_event(
                session,
                pool,
                EVENT_RELEASE_FAILED,
                {
                    "instance_id": instance.id,
                    "provider_instance_id": instance.provider_instance_id,
                    "code": exc.code,
                    "message": exc.message,
                    "retried": True,
                },
                dedupe_key=f"{pool.id}:release_failed:{instance.id}:{exc.code}",
            )
            continue
        instance.status = "released"
        instance.released_at = now
        append_resource_event(
            session,
            pool,
            EVENT_CAPACITY_RELEASED,
            {
                "instance_id": instance.id,
                "provider_instance_id": instance.provider_instance_id,
                "retried": True,
            },
            dedupe_key=f"{pool.id}:released:{instance.id}",
        )
        released += 1
    return released


def _scale_down(
    session: Session,
    pool: ResourcePool,
    *,
    state: Mapping[str, Any],
    provisioner: Provisioner,
    settings: Settings,
    now: datetime,
) -> int:
    # Keep idle runners that queued shards still need, and enough to honour
    # min_capacity after the busy ones. Releasing on `idle - min` alone frees
    # every runner as soon as it registers, even with work waiting, so the
    # spot runner never gets a chance to pick its job.
    idle = int(state["idle_runners"])
    live = int(state["live_runners"])
    queued = int(state["queued_attempts"])
    busy = max(0, live - idle)
    keep_for_min = max(0, int(pool.min_capacity) - busy)
    excess = idle - queued - keep_for_min
    if excess <= 0:
        return 0

    retired = 0
    for order, runner in enumerate(
        _idle_runners_for_release(
            session, pool, settings=settings, now=now, limit=excess
        ),
        start=1,
    ):
        # Drain first: never release an instance whose runner can still pick up
        # a job. The intermediate flush makes the ordering observable.
        runner.status = "draining"
        session.flush()
        runner.status = "offline"
        runner.deregistered_at = now
        session.flush()

        instance = _runner_instance(session, pool, runner)
        if instance is not None:
            try:
                provisioner.release(session=session, instance=instance, now=now)
            except ProvisionerError as exc:
                # Keep the instance for the next tick's retry pass; the runner is
                # already deregistered so it cannot accept new work. Do not count
                # this as a successful scale-down (the instance still costs).
                instance.status = "draining"
                session.flush()
                append_resource_event(
                    session,
                    pool,
                    EVENT_RELEASE_FAILED,
                    {
                        "runner_id": runner.id,
                        "instance_id": instance.id,
                        "provider_instance_id": instance.provider_instance_id,
                        "code": exc.code,
                        "message": exc.message,
                        "order": order,
                    },
                    dedupe_key=f"{pool.id}:release_failed:{instance.id}:{exc.code}",
                )
                continue
            instance.status = "released"
            instance.released_at = now
        append_resource_event(
            session,
            pool,
            EVENT_CAPACITY_SCALED_DOWN,
            {
                "runner_id": runner.id,
                "instance_id": instance.id if instance is not None else None,
                "provider_instance_id": (
                    instance.provider_instance_id if instance is not None else None
                ),
                "order": order,
                "released": True,
                "price_cny": state["price_cny"],
            },
            dedupe_key=f"{pool.id}:scaled_down:{runner.id}",
        )
        retired += 1
    return retired


# ---------------------------------------------------------------------------
# Reconciliation
# ---------------------------------------------------------------------------


def reconcile_pool(
    session: Session,
    pool: ResourcePool,
    *,
    settings: Settings,
    now: datetime | None = None,
    provisioner: Provisioner | None = None,
) -> dict[str, Any]:
    """One capacity pass over ``pool``; never raises for provider failures.

    Persists the price/capacity snapshot and ``last_checked_at`` /
    ``next_check_at``, then scales up or down when the state calls for it.
    Returns the state snapshot plus ``scaled_up``/``scaled_down`` counters.
    The caller owns the transaction (the worker commits per pool).
    """

    now = now or datetime.now(UTC)
    connection = _connection(session, pool)
    synced: dict[str, int] = {}
    if provisioner is not None and connection is not None:
        _retry_pending_releases(session, pool, provisioner=provisioner, now=now)
        try:
            synced = dict(
                provisioner.sync(
                    session=session, connection=connection, pool=pool, now=now
                )
            )
        except ProvisionerError:
            # The provider already recorded a deduped sync-failure event; the
            # tick continues with the last known local state so one bad cloud
            # call cannot stall price/scale-down bookkeeping.
            synced = {}
    quote_error: ProvisionerError | None = None
    try:
        quote = _quote(
            pool, session=session, provisioner=provisioner, connection=connection, now=now
        )
    except ProvisionerError as exc:
        # A broken credential/API must not crash the worker tick: record the
        # stable reason, keep cases queued and retry on the next interval.
        quote = None
        quote_error = exc
    state = _build_state(
        session,
        pool,
        settings=settings,
        now=now,
        provisioner=provisioner,
        connection=connection,
        quote=quote,
        quote_error=quote_error,
        use_persisted_reason=False,
    )

    reason = state["capacity_reason"]
    pool.price_cny = quote.price_cny if quote is not None else None
    pool.capacity_reason = reason
    pool.last_checked_at = now
    pool.next_check_at = now + timedelta(seconds=settings.eval_capacity_check_seconds)
    if quote_error is not None:
        _record_provisioning_failure(
            session,
            pool,
            code=quote_error.code,
            state=state,
            message=quote_error.message,
        )

    scaled_up = 0
    scaled_down = 0
    can_provision = (
        pool.provisioning_mode == PROVISIONING_MODE_SPOT
        and provisioner is not None
        and connection is not None
    )
    # M8-46 (#311): a run whose spot queue keeps hitting missing inventory or
    # a price above the threshold is a long availability outage, not a normal
    # wait. Count consecutive blocked ticks and switch the run to its configured
    # fallback pool when the threshold is reached.
    if reason in (REASON_INVENTORY_INSUFFICIENT, REASON_PRICE_ABOVE_THRESHOLD):
        for run in spot_fallback.waiting_runs_for_pool(session, pool):
            spot_fallback.record_supply_block(
                session,
                run=run,
                pool=pool,
                reason=str(reason),
                now=now,
                settings=settings,
            )
    if can_provision:
        if reason == REASON_CAPACITY_SCALE_UP:
            scaled_up = _scale_up(
                session,
                pool,
                state=state,
                provisioner=provisioner,
                connection=connection,
                settings=settings,
                now=now,
            )
        elif reason == REASON_CAPACITY_SCALE_DOWN:
            scaled_down = _scale_down(
                session,
                pool,
                state=state,
                provisioner=provisioner,
                settings=settings,
                now=now,
            )
        elif reason == REASON_INVENTORY_INSUFFICIENT:
            _record_provisioning_failure(
                session,
                pool,
                code="inventory_unavailable",
                state=state,
                message="provider reports no inventory for the requested instance type",
            )

    if scaled_up or reason in (None, REASON_CAPACITY_SCALE_DOWN):
        # The pool can add or already has enough capacity again; the outage is
        # no longer consecutive.
        for run in spot_fallback.waiting_runs_for_pool(session, pool):
            spot_fallback.reset_supply_blocks(session, run=run, now=now)

    # #499: while the controller is trying to add capacity but no runner ever
    # goes live, verify that spot instances can reach the callback entry. A
    # missing VPC binding otherwise looks like ordinary capacity_waiting until
    # every batch is reclaimed with register_timeout.
    timeouts = int(synced.get("timeouts", 0) or 0)
    if (
        settings.runner_callback_probe_enabled
        and state["queued_attempts"] > 0
        and state["live_runners"] == 0
        and (reason == REASON_CAPACITY_SCALE_UP or timeouts > 0)
    ):
        probe = probe_runner_callback(
            settings.runner_callback_base_url,
            timeout=settings.runner_callback_probe_timeout_seconds,
        )
        if probe.configured and probe.reachable is False:
            pool.capacity_reason = REASON_RUNNER_CALLBACK_UNREACHABLE
            append_resource_event(
                session,
                pool,
                EVENT_RUNNER_CALLBACK_UNREACHABLE,
                {
                    "reason": REASON_RUNNER_CALLBACK_UNREACHABLE,
                    "url": probe.url,
                    "host": probe.host,
                    "error": probe.error,
                    "status_code": probe.status_code,
                    "latency_ms": probe.latency_ms,
                    "register_timeouts": timeouts,
                    "queued_attempts": state["queued_attempts"],
                    "live_runners": state["live_runners"],
                    "starting_instances": state["starting_instances"],
                },
                dedupe_key=(
                    f"{pool.id}:runner_callback_unreachable:"
                    f"{probe.url}:{now:%Y-%m-%dT%H}"
                ),
            )
            state["runner_callback"] = {
                "url": probe.url,
                "host": probe.host,
                "reachable": probe.reachable,
                "status_code": probe.status_code,
                "error": probe.error,
            }

    reported_reason = pool.capacity_reason
    append_resource_event(
        session,
        pool,
        EVENT_CAPACITY_UPDATED,
        {
            "reason": reported_reason,
            "capacity_gap": state["capacity_gap"],
            "capacity_deficit": state["capacity_deficit"],
            "queue_gap": state["queue_gap"],
            "warm_pool_gap": state["warm_pool_gap"],
            "min_capacity": state["min_capacity"],
            "queued_attempts": state["queued_attempts"],
            "idle_runners": state["idle_runners"],
            "starting_instances": state["starting_instances"],
            "current_size": state["current_size"],
            "desired_capacity": state["desired_capacity"],
            "price_cny": state["price_cny"],
            "price_threshold_cny": state["price_threshold_cny"],
            "checked_at": _iso(now),
            "next_check_at": _iso(pool.next_check_at),
        },
        dedupe_key=_state_dedupe_key(pool, state, reported_reason),
    )

    state.update(
        {
            "capacity_reason": reported_reason,
            "last_checked_at": _iso(now),
            "next_check_at": _iso(pool.next_check_at),
            "scaled_up": scaled_up,
            "scaled_down": scaled_down,
            "provider_sync": synced,
        }
    )
    return state


def reconcile_pools(
    session: Session,
    *,
    settings: Settings,
    now: datetime | None = None,
    provisioners: Mapping[str, Provisioner] | None = None,
    now_after: datetime | None = None,
) -> dict[str, int]:
    """Reconcile every active spot pool, committing once per pool.

    ``provisioners`` overrides the module registry (tests, worker bootstrap).
    ``now_after`` skips pools whose ``next_check_at`` is still in the future —
    the worker passes the tick time, so a slow pass does not double-spend the
    check interval. One pool's failure never stops the sweep.
    """

    now = now or datetime.now(UTC)
    due = now_after if now_after is not None else now
    counts = {
        "scanned": 0,
        "scaled_up": 0,
        "scaled_down": 0,
        "waiting_price": 0,
        "errors": 0,
    }

    pools = list(
        session.scalars(
            select(ResourcePool)
            .where(
                ResourcePool.status == "active",
                ResourcePool.provisioning_mode == PROVISIONING_MODE_SPOT,
            )
            .order_by(ResourcePool.id)
        )
    )
    for pool in pools:
        # Re-read under a row lock: next_check_at is a read-decide-write field,
        # so without this two workers could both create instances for one gap.
        # Postgres honours FOR UPDATE; SQLite serialises writes anyway.
        locked = session.get(ResourcePool, pool.id, with_for_update=True)
        if locked is not None:
            pool = locked
        next_check = _aware(pool.next_check_at)
        if next_check is not None and next_check > _aware(due):
            continue
        counts["scanned"] += 1
        provisioner = (
            provisioners.get(pool.provider_key)
            if provisioners is not None
            else get_provisioner(pool.provider_key)
        )
        try:
            state = reconcile_pool(
                session, pool, settings=settings, now=now, provisioner=provisioner
            )
            session.commit()
        except Exception:  # pragma: no cover - one bad pool must not stop the sweep
            session.rollback()
            counts["errors"] += 1
            continue
        if state.get("scaled_up"):
            counts["scaled_up"] += 1
        if state.get("scaled_down"):
            counts["scaled_down"] += 1
        if state.get("capacity_reason") == REASON_PRICE_ABOVE_THRESHOLD:
            counts["waiting_price"] += 1
    return counts
