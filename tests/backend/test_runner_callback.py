"""#499: transport-only tests for the Runner callback reachability probe."""

from __future__ import annotations

from urllib.error import HTTPError, URLError

import pytest
from app.services import runner_callback


class _Response:
    status = 200

    def __enter__(self) -> _Response:
        return self

    def __exit__(self, *_exc: object) -> bool:
        return False


def test_probe_is_disabled_without_a_base_url() -> None:
    probe = runner_callback.probe_runner_callback("")

    assert probe.configured is False
    assert probe.reachable is None
    assert probe.url == ""


def test_probe_reports_a_200_readyz_as_reachable(monkeypatch: pytest.MonkeyPatch) -> None:
    targets: list[str] = []

    def _urlopen(request, timeout):  # type: ignore[no-untyped-def]
        targets.append(request.full_url)
        assert timeout == 0.5
        return _Response()

    monkeypatch.setattr(runner_callback, "urlopen", _urlopen)

    probe = runner_callback.probe_runner_callback(
        "http://172.30.39.143:8000/", timeout=0.5
    )

    assert targets == ["http://172.30.39.143:8000/readyz"]
    assert probe.configured is True
    assert probe.reachable is True
    assert probe.status_code == 200
    assert probe.host == "172.30.39.143"
    assert probe.error is None
    assert probe.latency_ms is not None


def test_probe_reports_a_non_2xx_as_unreachable(monkeypatch: pytest.MonkeyPatch) -> None:
    def _urlopen(request, timeout):  # type: ignore[no-untyped-def]
        raise HTTPError(request.full_url, 503, "Service Unavailable", {}, None)

    monkeypatch.setattr(runner_callback, "urlopen", _urlopen)

    probe = runner_callback.probe_runner_callback("http://10.0.0.5:8000")

    assert probe.reachable is False
    assert probe.status_code == 503
    assert probe.error == "HTTP 503"


def test_probe_reports_a_connection_error_as_unreachable(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    def _urlopen(request, timeout):  # type: ignore[no-untyped-def]
        raise URLError("Connection refused")

    monkeypatch.setattr(runner_callback, "urlopen", _urlopen)

    probe = runner_callback.probe_runner_callback("http://127.0.0.1:8000")

    assert probe.reachable is False
    assert probe.status_code is None
    assert probe.error == "URLError"


def test_probe_treats_a_malformed_url_as_unreachable(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    def _urlopen(request, timeout):  # type: ignore[no-untyped-def]
        raise ValueError("unknown url type")

    monkeypatch.setattr(runner_callback, "urlopen", _urlopen)

    probe = runner_callback.probe_runner_callback("172.30.39.143:8000")

    assert probe.reachable is False
    assert probe.status_code is None
    assert probe.error == "ValueError"

