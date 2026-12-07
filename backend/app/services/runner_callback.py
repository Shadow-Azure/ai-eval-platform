"""Runner callback reachability probe (issue #499).

The API exposes a loopback port for the fixed runner on the API host and a VPC
port for ephemeral spot runners. A deployment that loses only the VPC binding
stays healthy on loopback while every spot instance fails cloud-init and is
reclaimed with ``register_timeout``. The platform therefore probes the exact
address it hands to runners (``RUNNER_CALLBACK_BASE_URL``) instead of trusting
local liveness.

The helper is transport-only: callers decide how to display or persist the
result. It never raises for an unreachable endpoint.
"""

from __future__ import annotations

from dataclasses import dataclass
from time import perf_counter
from urllib.error import HTTPError, URLError
from urllib.parse import urlparse
from urllib.request import Request, urlopen

DEFAULT_TIMEOUT_SECONDS = 2.0
READY_PATH = "/readyz"


@dataclass(frozen=True)
class RunnerCallbackProbe:
    """One reachability sample for the runner callback entry."""

    url: str
    host: str
    configured: bool
    reachable: bool | None
    status_code: int | None
    latency_ms: int | None
    error: str | None


def _empty_probe() -> RunnerCallbackProbe:
    return RunnerCallbackProbe(
        url="",
        host="",
        configured=False,
        reachable=None,
        status_code=None,
        latency_ms=None,
        error=None,
    )


def probe_runner_callback(
    base_url: str | None,
    *,
    timeout: float = DEFAULT_TIMEOUT_SECONDS,
) -> RunnerCallbackProbe:
    """GET ``<base_url>/readyz`` and report whether the entry is reachable.

    A connection error, timeout or non-2xx response is reported as
    ``reachable=False`` so the caller can surface a callback outage instead of
    a generic capacity wait. An empty base URL means the probe is not
    configured.
    """

    url = (base_url or "").strip().rstrip("/")
    if not url:
        return _empty_probe()

    host = urlparse(url).hostname or url
    target = f"{url}{READY_PATH}"
    started = perf_counter()
    status_code: int | None = None
    error: str | None = None
    try:
        request = Request(
            target,
            method="GET",
            headers={"User-Agent": "ai-eval-platform-runner-callback-probe"},
        )
        with urlopen(request, timeout=max(0.1, float(timeout))) as response:
            status = getattr(response, "status", None)
            if status is None:
                status = response.getcode()
            status_code = int(status)
    except HTTPError as exc:
        status_code = int(exc.code)
        error = f"HTTP {exc.code}"
    except (URLError, OSError, TimeoutError, ValueError) as exc:
        # ValueError covers a malformed configured URL (for example a missing
        # scheme); it must degrade the probe, never raise into the API.
        error = type(exc).__name__

    latency_ms = max(0, round((perf_counter() - started) * 1000))
    reachable = status_code is not None and 200 <= status_code < 300
    if error is None and not reachable:
        error = f"HTTP {status_code}"
    return RunnerCallbackProbe(
        url=url,
        host=host,
        configured=True,
        reachable=reachable,
        status_code=status_code,
        latency_ms=latency_ms,
        error=error,
    )
