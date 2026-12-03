from __future__ import annotations

import httpx
import pytest
from app.config import Settings
from app.services import dataset_images


def test_swebench_image_derives_from_instance_id() -> None:
    assert (
        dataset_images.image_for_case(
            "swebench",
            "astropy__astropy-12907",
            {"instance_id": "astropy__astropy-12907"},
        )
        == "swebench/sweb.eval.x86_64.astropy_1776_astropy-12907:latest"
    )
    assert dataset_images.image_for_case("swebench", "not-an-instance") is None


def test_explicit_image_wins() -> None:
    raw = {"instance_id": "astropy__astropy-12907", "docker_image": "mirror.example/custom:1"}
    assert dataset_images.image_for_case("swebench", "astropy__astropy-12907", raw) == (
        "mirror.example/custom:1"
    )


def test_registry_source_parsing() -> None:
    docker = dataset_images.parse_registry_source("https://docker.io/")
    assert docker is not None
    assert docker.registry == "registry-1.docker.io"
    assert docker.prefix == ""
    mirror = dataset_images.parse_registry_source("docker.m.daocloud.io")
    assert mirror is not None
    assert mirror.registry == "docker.m.daocloud.io"
    ghcr = dataset_images.parse_registry_source("ghcr.io/acme")
    assert ghcr is not None
    assert ghcr.prefix == "acme"


def _client(handler) -> httpx.Client:
    return httpx.Client(transport=httpx.MockTransport(handler), follow_redirects=True)


def test_probe_case_images_passes_on_first_source() -> None:
    seen: list[str] = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(str(request.url))
        return httpx.Response(200, content=b"{}")

    settings = Settings(
        dataset_image_registries="mirror.example",
        dataset_image_probe_timeout_seconds=2,
        dataset_image_probe_concurrency=2,
    )
    check = dataset_images.probe_case_images(
        {"astropy__astropy-12907": "swebench/sweb.eval.x86_64.astropy_1776_astropy-12907:latest"},
        settings=settings,
        client=_client(handler),
    )
    assert check["status"] == dataset_images.PASSED
    assert check["available"] == 1
    assert check["unavailable"] == []
    assert check["sources"][0]["status"] == dataset_images.FOUND
    assert "/v2/swebench/sweb.eval.x86_64.astropy_1776_astropy-12907/manifests/latest" in seen[0]


def test_probe_case_images_blocks_when_all_sources_404() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(404)

    settings = Settings(
        dataset_image_registries="mirror.example",
        dataset_image_probe_timeout_seconds=2,
    )
    check = dataset_images.probe_case_images(
        {"astropy__astropy-12907": "swebench/sweb.eval.x86_64.astropy_1776_astropy-12907:latest"},
        settings=settings,
        client=_client(handler),
    )
    assert check["status"] == dataset_images.BLOCKED
    assert check["available"] == 0
    assert check["unavailable"][0]["case_key"] == "astropy__astropy-12907"
    assert check["sources"][0]["status"] == dataset_images.NOT_FOUND


def test_probe_case_images_skips_without_sources() -> None:
    settings = Settings(dataset_image_registries="", dataset_image_check_enabled=False)
    check = dataset_images.probe_case_images(
        {"astropy__astropy-12907": "swebench/sweb.eval.x86_64.astropy_1776_astropy-12907:latest"},
        settings=settings,
    )
    assert check["status"] == dataset_images.SKIPPED
    assert check["checked"] == 1


def test_probe_case_images_blocks_when_sources_are_not_configured() -> None:
    settings = Settings(dataset_image_registries="", dataset_image_check_enabled=True)
    check = dataset_images.probe_case_images(
        {"astropy__astropy-12907": "swebench/sweb.eval.x86_64.astropy_1776_astropy-12907:latest"},
        settings=settings,
    )
    assert check["status"] == dataset_images.BLOCKED
    assert "未配置公开镜像源" in check["reason"]


def test_probe_source_auth_required_is_not_treated_as_missing() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.host == "auth.docker.io":
            return httpx.Response(200, json={"token": "test-token"})
        return httpx.Response(401)

    result = dataset_images.probe_source(
        "swebench/sweb.eval.x86_64.astropy_1776_astropy-12907:latest",
        dataset_images.parse_registry_source("docker.io"),  # type: ignore[arg-type]
        timeout=2,
        client=_client(handler),
    )
    assert result.status == dataset_images.AUTH_REQUIRED
    assert result.http_status == 401


# ---------------------------------------------------------------------------
# #481: source circuit breaker (cooldown) and authenticated sources
# ---------------------------------------------------------------------------


def _two_sources() -> list[dataset_images.RegistrySource]:
    return [
        dataset_images.parse_registry_source("docker.io"),
        dataset_images.parse_registry_source("ghcr.io/acme"),
    ]


def test_record_source_result_triggers_cooldown_after_consecutive_failures() -> None:
    dataset_images.reset_source_stats()
    name = "ghcr.io/acme"
    for index in range(2):
        dataset_images.record_source_result(
            name,
            seconds=1.0,
            bytes_transferred=0,
            success=False,
            failure_threshold=2,
            cooldown_seconds=600.0,
            now=1000.0 + index,
        )
    stats = dataset_images.source_stats_snapshot()
    assert stats[name]["consecutive_failures"] == 2
    assert stats[name]["cooldown_until"] == 1601.0
    assert dataset_images.cooling_source_names(stats, now=1001.0) == {name}
    assert dataset_images.cooling_source_names(stats, now=2000.0) == set()


def test_record_source_result_success_resets_the_cooldown() -> None:
    dataset_images.reset_source_stats()
    name = "docker.io"
    dataset_images.record_source_result(
        name,
        seconds=1.0,
        bytes_transferred=0,
        success=False,
        failure_threshold=1,
        cooldown_seconds=600.0,
        now=10.0,
    )
    assert dataset_images.cooling_source_names(
        dataset_images.source_stats_snapshot(), now=11.0
    ) == {name}
    dataset_images.record_source_result(
        name,
        seconds=5.0,
        bytes_transferred=1000,
        success=True,
        failure_threshold=1,
        cooldown_seconds=600.0,
        now=12.0,
    )
    stats = dataset_images.source_stats_snapshot()
    assert stats[name]["consecutive_failures"] == 0
    assert stats[name]["cooldown_until"] == 0.0
    assert dataset_images.cooling_source_names(
        dataset_images.source_stats_snapshot(), now=13.0
    ) == set()


def test_contract_source_records_drop_credentials_but_persistence_keeps_them() -> None:
    """Manifest projection must not carry auth; persistence still round-trips it."""

    source = dataset_images.RegistrySource(
        name="private",
        registry="1ms.run",
        prefix="cache",
        auth=dataset_images.RegistryAuth(username="robot", password="s3cret"),
    )
    contract = dataset_images.contract_source_records([source])
    assert contract == [
        {"name": "private", "registry": "1ms.run", "prefix": "cache", "enabled": True}
    ]
    assert "auth" not in contract[0]
    # ``as_dict`` is the persistence view: it must keep the credential so a
    # re-save of the source settings does not silently drop it.
    assert dataset_images.source_records([source])[0]["auth"] == {
        "username": "robot",
        "password": "s3cret",
    }


def test_order_sources_by_health_skips_cooling_sources(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    dataset_images.reset_source_stats()
    sources = _two_sources()
    stats = {
        "Docker Hub": {
            "successes": 0,
            "failures": 2,
            "total_seconds": 0.0,
            "total_bytes": 0,
            "consecutive_failures": 2,
            "cooldown_until": 9999999999.0,
        }
    }

    # Canned probes: the ordering helper must not touch the network in tests.
    def fake_probe(image, source, *, timeout):
        return dataset_images.SourceProbe(
            source=source, status=dataset_images.FOUND, http_status=200, elapsed_ms=1
        )

    monkeypatch.setattr(dataset_images, "probe_source", fake_probe)
    ordering = dataset_images.order_sources_by_health(
        "swebench/sweb.eval.x86_64.astropy_1776_astropy-12907:latest",
        sources,
        timeout=0.1,
        stats=stats,
        now=0.0,
    )

    # Docker Hub is cooling down: only ghcr.io remains, and the cooled source
    # is reported in ``skipped``.
    assert [source.name for source in ordering.sources] == ["ghcr.io/acme"]
    assert ordering.skipped == ["Docker Hub"]
    assert ordering.fallback is False


def test_order_sources_by_health_falls_back_when_all_sources_cool() -> None:
    dataset_images.reset_source_stats()
    sources = _two_sources()
    cooling = {
        "Docker Hub": {"consecutive_failures": 2, "cooldown_until": 9999999999.0},
        "ghcr.io/acme": {"consecutive_failures": 2, "cooldown_until": 9999999999.0},
    }

    ordering = dataset_images.order_sources_by_health(
        "swebench/sweb.eval.x86_64.astropy_1776_astropy-12907:latest",
        sources,
        timeout=0.1,
        stats=cooling,
        now=0.0,
    )

    # Every source is cooling: keep the configured order so the queue can
    # never starve behind a blanket cooldown.
    assert [source.name for source in ordering.sources] == [
        source.name for source in sources
    ]
    assert ordering.fallback is True


def test_registry_source_auth_round_trip_and_public_dict_masking() -> None:
    source = dataset_images.source_from_mapping(
        {
            "name": "ACR",
            "registry": "registry.example.cn",
            "prefix": "",
            "enabled": True,
            "auth": {"username": "puller", "password": "secret-token"},
        }
    )
    assert source.auth is not None
    assert source.auth.username == "puller"
    # Persistence keeps the credential; the API view never echoes it.
    assert source.as_dict()["auth"] == {"username": "puller", "password": "secret-token"}
    public = source.public_dict()
    assert public["has_auth"] is True
    assert public["auth"] == {"username": "puller"}
    assert "password" not in public["auth"]


def test_parse_source_records_inherits_stored_password_on_blank() -> None:
    previous = [
        dataset_images.source_from_mapping(
            {
                "name": "ACR",
                "registry": "registry.example.cn",
                "auth": {"username": "puller", "password": "stored-secret"},
            }
        )
    ]
    updated = dataset_images.parse_source_records(
        [
            {
                "name": "ACR",
                "registry": "registry.example.cn",
                "auth": {"username": "puller", "password": ""},
            }
        ],
        previous=previous,
    )
    assert updated[0].auth is not None
    assert updated[0].auth.password == "stored-secret"


def test_parse_source_records_rejects_blank_password_without_previous() -> None:
    import pytest

    with pytest.raises(ValueError, match="密码为空"):
        dataset_images.parse_source_records(
            [
                {
                    "name": "ACR",
                    "registry": "registry.example.cn",
                    "auth": {"username": "puller", "password": ""},
                }
            ]
        )


def test_probe_source_sends_basic_auth_when_configured() -> None:
    headers_seen: dict[str, str] = {}

    def handler(request: httpx.Request) -> httpx.Response:
        headers_seen.update(request.headers)
        return httpx.Response(200, content=b"{}")

    source = dataset_images.source_from_mapping(
        {
            "name": "ACR",
            "registry": "registry.example.cn",
            "auth": {"username": "puller", "password": "secret-token"},
        }
    )
    probe = dataset_images.probe_source(
        "swebench/sweb.eval.x86_64.astropy_1776_astropy-12907:latest",
        source,
        timeout=0.1,
        client=_client(handler),
    )
    assert probe.status == dataset_images.FOUND
    import base64

    expected = base64.b64encode(b"puller:secret-token").decode("ascii")
    assert headers_seen["authorization"] == f"Basic {expected}"


# ---------------------------------------------------------------------------
# #481 review §6.1: token-auth registries answer Basic/anonymous probes with a
# ``401 + WWW-Authenticate: Bearer …`` challenge; the probe must exchange it
# for a token and retry instead of reporting AUTH_REQUIRED (which would drop
# the source before ``docker login``/pull ever runs).
# ---------------------------------------------------------------------------


_CHALLENGE = (
    'Bearer realm="https://auth.example.cn/token",service="registry.example.cn",'
    'scope="repository:swebench/sweb.eval.x86_64.astropy_1776_astropy-12907:pull"'
)


def _bearer_challenge_source() -> dataset_images.RegistrySource:
    source = dataset_images.parse_registry_source("registry.example.cn")
    assert source is not None
    return source


def test_probe_source_exchanges_bearer_challenge_with_configured_auth() -> None:
    import base64

    requests: list[httpx.Request] = []
    expected_basic = base64.b64encode(b"puller:secret-token").decode("ascii")

    def handler(request: httpx.Request) -> httpx.Response:
        requests.append(request)
        if request.url.host == "auth.example.cn":
            # The token endpoint must carry the configured pull credentials as
            # HTTP Basic plus the challenge's service/scope.
            assert request.headers["authorization"] == f"Basic {expected_basic}"
            assert request.url.params["service"] == "registry.example.cn"
            assert request.url.params["scope"].startswith("repository:swebench/")
            return httpx.Response(200, json={"token": "challenge-token"})
        if len(requests) == 1:
            return httpx.Response(401, headers={"WWW-Authenticate": _CHALLENGE})
        assert request.headers["authorization"] == "Bearer challenge-token"
        return httpx.Response(200, content=b"{}")

    probe = dataset_images.probe_source(
        "swebench/sweb.eval.x86_64.astropy_1776_astropy-12907:latest",
        dataset_images.source_from_mapping(
            {
                "name": "ACR",
                "registry": "registry.example.cn",
                "auth": {"username": "puller", "password": "secret-token"},
            }
        ),
        timeout=0.1,
        client=_client(handler),
    )
    assert probe.status == dataset_images.FOUND
    assert probe.http_status == 200
    # Exactly one manifest retry: Basic probe -> 401 challenge, then Bearer.
    assert len([r for r in requests if r.url.host == "registry.example.cn"]) == 2


def test_probe_source_reports_auth_required_when_bearer_retry_still_401s() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.host == "auth.example.cn":
            return httpx.Response(200, json={"access_token": "bad-creds-token"})
        return httpx.Response(401, headers={"WWW-Authenticate": _CHALLENGE})

    probe = dataset_images.probe_source(
        "swebench/sweb.eval.x86_64.astropy_1776_astropy-12907:latest",
        dataset_images.source_from_mapping(
            {
                "name": "ACR",
                "registry": "registry.example.cn",
                "auth": {"username": "puller", "password": "wrong"},
            }
        ),
        timeout=0.1,
        client=_client(handler),
    )
    # Wrong credentials stay AUTH_REQUIRED so the source keeps being skipped.
    assert probe.status == dataset_images.AUTH_REQUIRED
    assert probe.http_status == 401


def test_probe_source_anonymous_bearer_challenge_fetches_token_without_basic() -> None:
    requests: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        requests.append(request)
        if request.url.host == "auth.example.cn":
            # Anonymous flow: no Basic header on the token request.
            assert "authorization" not in request.headers
            return httpx.Response(200, json={"token": "anon-token"})
        if len(requests) == 1:
            return httpx.Response(401, headers={"WWW-Authenticate": _CHALLENGE})
        assert request.headers["authorization"] == "Bearer anon-token"
        return httpx.Response(200, content=b"{}")

    probe = dataset_images.probe_source(
        "swebench/sweb.eval.x86_64.astropy_1776_astropy-12907:latest",
        _bearer_challenge_source(),
        timeout=0.1,
        client=_client(handler),
    )
    assert probe.status == dataset_images.FOUND
    assert probe.http_status == 200
