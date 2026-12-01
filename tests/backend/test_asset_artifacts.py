"""Issue #446: OSS-cached runtime CLI artifacts for asset install.

The stub object store exercises the real presigned GET path; the upstream
download is injected so the tests never touch GitHub.
"""

from __future__ import annotations

import hashlib
import json
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import pytest
from app.config import get_settings
from app.services import agent_assets, asset_artifacts
from object_stub import StubObjectStore

PAYLOAD = b"codespec-tarball-bytes"
DIGEST = hashlib.sha256(PAYLOAD).hexdigest()
URL = "https://github.com/Shadow-Azure/ai-eval-platform/releases/download/m8/codespec-1.3.1.tgz"


@pytest.fixture
def asset_store(configure_settings):
    """Local S3 stub driven through the real presigned PUT/HEAD path."""

    with StubObjectStore() as store:
        configure_settings(
            S3_ENDPOINT=store.endpoint,
            S3_BUCKET="eval-artifacts",
            S3_ACCESS_KEY="ak",
            S3_SECRET_KEY="sk",
            S3_ADDRESSING_STYLE="path",
        )
        yield store


def descriptor(**overrides: object) -> dict:
    entry = {"filename": "codespec-1.3.1.tgz", "sha256": DIGEST, "url": URL}
    entry.update(overrides)
    return entry


def test_parse_runtime_artifacts_validates_and_deduplicates() -> None:
    parsed = asset_artifacts.parse_runtime_artifacts(json.dumps([descriptor()]))
    assert len(parsed) == 1
    assert parsed[0].filename == "codespec-1.3.1.tgz"
    assert parsed[0].sha256 == DIGEST
    assert parsed[0].url == URL

    # An absent value is simply "no artifacts".
    assert asset_artifacts.parse_runtime_artifacts("") == []
    assert asset_artifacts.parse_runtime_artifacts(None) == []

    with pytest.raises(asset_artifacts.RuntimeArtifactError):
        asset_artifacts.parse_runtime_artifacts("not-json")
    for invalid in [
        [{"filename": "../x.tgz", "sha256": DIGEST}],
        [{"filename": "x.tgz", "sha256": "zzz"}],
        [{"filename": "x.tgz", "sha256": DIGEST, "url": "file:///etc/passwd"}],
        [descriptor(), descriptor()],
        [descriptor()]
        + [descriptor(filename=f"x{index}.tgz") for index in range(8)],
        ["not-an-object"],
    ]:
        with pytest.raises(asset_artifacts.RuntimeArtifactError):
            asset_artifacts.parse_runtime_artifacts(invalid)


def test_runtime_artifact_cache_status_follows_the_install_command() -> None:
    command = f'npm install -g --prefix "$HOME" --no-audit --no-fund {URL}'
    assert asset_artifacts.runtime_artifact_cache_status(command) == {
        "configured": True,
        "filenames": ["codespec-1.3.1.tgz"],
        "mode": "snapshot",
        "explicit_mount": False,
    }

    explicit = asset_artifacts.runtime_artifact_cache_status(
        'npm install -g "$ASSET_ARTIFACT_DIR/codespec-1.3.1.tgz"'
    )
    assert explicit["configured"] is False
    assert explicit["explicit_mount"] is True

    plain = asset_artifacts.runtime_artifact_cache_status("npm ci && npm run build")
    assert plain == {
        "configured": False,
        "filenames": [],
        "mode": "none",
        "explicit_mount": False,
    }


def test_extract_artifact_urls_only_keeps_archives() -> None:
    command = (
        f'npm i -g {URL} && '
        f'curl -fsSL "{URL}?download=1" && '
        "npm i -g https://example.test/pkg.tar.gz && "
        f'echo {URL.replace(".tgz", ".json")}'
    )
    assert asset_artifacts.extract_artifact_urls(command) == [
        ("codespec-1.3.1.tgz", URL),
        ("codespec-1.3.1.tgz", f"{URL}?download=1"),
        ("pkg.tar.gz", "https://example.test/pkg.tar.gz"),
    ]
    assert asset_artifacts.extract_artifact_urls("npm ci") == []


def test_cache_runtime_artifacts_from_command_uploads_once(asset_store) -> None:
    store = asset_artifacts.object_store_from_settings(get_settings())
    assert store is not None
    entries, error = asset_artifacts.cache_runtime_artifacts_from_command(
        store,
        f"npm install -g {URL}",
        downloader=lambda _url: PAYLOAD,
    )
    assert error is None
    assert entries == [
        {
            "filename": "codespec-1.3.1.tgz",
            "sha256": DIGEST,
            "key": f"runtime-artifacts/{DIGEST}/codespec-1.3.1.tgz",
            "upstream_url": URL,
        }
    ]
    body_key = f"/eval-artifacts/runtime-artifacts/{DIGEST}/codespec-1.3.1.tgz"
    assert asset_store.bodies[body_key] == PAYLOAD

    # A second freeze reuses the immutable object instead of re-uploading.
    before = dict(asset_store.bodies)
    entries, error = asset_artifacts.cache_runtime_artifacts_from_command(
        store,
        f"npm install -g {URL}",
        downloader=lambda _url: PAYLOAD,
    )
    assert error is None and entries
    assert asset_store.bodies == before


def test_cache_runtime_artifacts_from_command_keeps_a_download_error(asset_store) -> None:
    store = asset_artifacts.object_store_from_settings(get_settings())
    assert store is not None

    def fail(_url: str) -> bytes:
        raise asset_artifacts.RuntimeArtifactError("boom")

    entries, error = asset_artifacts.cache_runtime_artifacts_from_command(
        store, f"npm install -g {URL}", downloader=fail
    )
    assert entries == []
    assert error is not None and "codespec-1.3.1.tgz" in error and "boom" in error


def test_artifact_key_is_immutable_and_path_safe() -> None:
    key = asset_artifacts.artifact_key("codespec-1.3.1.tgz", f"sha256:{DIGEST}")
    assert key == f"runtime-artifacts/{DIGEST}/codespec-1.3.1.tgz"
    assert asset_artifacts.artifact_key(
        "codespec-1.3.1.tgz", DIGEST, prefix="custom/"
    ) == f"custom/{DIGEST}/codespec-1.3.1.tgz"
    for filename in ("../escape", "a/b", "", ".hidden"):
        with pytest.raises(asset_artifacts.RuntimeArtifactError):
            asset_artifacts.artifact_key(filename, DIGEST)


def test_ensure_runtime_artifact_uploads_on_miss_and_reuses_on_hit(asset_store) -> None:
    artifact = asset_artifacts.RuntimeArtifact(
        filename="codespec-1.3.1.tgz", sha256=DIGEST, url=URL
    )
    calls: list[str] = []

    def downloader(url: str) -> bytes:
        calls.append(url)
        return PAYLOAD

    store = asset_artifacts.object_store_from_settings(get_settings())
    assert store is not None
    first = asset_artifacts.ensure_runtime_artifact(store, artifact, downloader=downloader)
    assert first.uploaded is True
    assert first.size == len(PAYLOAD)
    assert asset_store.has(first.key)
    assert asset_store.bodies[f"/eval-artifacts/{first.key}"] == PAYLOAD

    second = asset_artifacts.ensure_runtime_artifact(store, artifact, downloader=downloader)
    assert second.uploaded is False
    assert calls == [URL], "a cache hit must not re-download"


def test_ensure_runtime_artifact_refuses_a_digest_mismatch(asset_store) -> None:
    artifact = asset_artifacts.RuntimeArtifact(
        filename="codespec-1.3.1.tgz", sha256="a" * 64, url=URL
    )
    store = asset_artifacts.object_store_from_settings(get_settings())
    assert store is not None
    with pytest.raises(asset_artifacts.RuntimeArtifactError, match="sha256 不匹配"):
        asset_artifacts.ensure_runtime_artifact(store, artifact, downloader=lambda _url: PAYLOAD)
    assert not asset_store.has(asset_artifacts.artifact_key(artifact.filename, artifact.sha256))


class _ArtifactHandler(BaseHTTPRequestHandler):
    def do_GET(self) -> None:  # noqa: N802
        if self.path == "/codespec.tgz":
            self.send_response(200)
            self.send_header("Content-Length", str(len(PAYLOAD)))
            self.end_headers()
            self.wfile.write(PAYLOAD)
            return
        self.send_response(404)
        self.end_headers()

    def log_message(self, *_args) -> None:
        return


def test_ensure_runtime_artifact_downloads_over_http_without_injection(asset_store) -> None:
    server = ThreadingHTTPServer(("127.0.0.1", 0), _ArtifactHandler)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        url = f"http://127.0.0.1:{server.server_address[1]}/codespec.tgz"
        artifact = asset_artifacts.RuntimeArtifact(
            filename="codespec-1.3.1.tgz", sha256=DIGEST, url=url
        )
        store = asset_artifacts.object_store_from_settings(get_settings())
        assert store is not None
        result = asset_artifacts.ensure_runtime_artifact(store, artifact)
        assert result.uploaded is True
        assert asset_store.bodies[f"/eval-artifacts/{result.key}"] == PAYLOAD
    finally:
        server.shutdown()
        thread.join()


def test_ensure_runtime_artifact_replaces_a_zero_byte_object(asset_store) -> None:
    artifact = asset_artifacts.RuntimeArtifact(
        filename="codespec-1.3.1.tgz", sha256=DIGEST, url=URL
    )
    key = asset_artifacts.artifact_key(artifact.filename, artifact.sha256)
    asset_store.add(key, 0)
    store = asset_artifacts.object_store_from_settings(get_settings())
    assert store is not None
    result = asset_artifacts.ensure_runtime_artifact(
        store, artifact, downloader=lambda _url: PAYLOAD
    )
    assert result.uploaded is True
    assert asset_store.bodies[f"/eval-artifacts/{key}"] == PAYLOAD


def test_ensure_runtime_artifact_requires_an_upstream_url(asset_store) -> None:
    artifact = asset_artifacts.RuntimeArtifact(filename="codespec-1.3.1.tgz", sha256=DIGEST)
    store = asset_artifacts.object_store_from_settings(get_settings())
    assert store is not None
    with pytest.raises(asset_artifacts.RuntimeArtifactError, match="未配置上游 url"):
        asset_artifacts.ensure_runtime_artifact(store, artifact)


def test_task_payload_presigns_artifacts_only_for_install_tasks(
    asset_store, configure_settings
) -> None:
    configure_settings(RUNTIME_ARTIFACTS=json.dumps([descriptor()]))
    settings = get_settings()
    payload = agent_assets.task_asset_payload(
        {"runtime_setup": {"install_command": "npm install -g \"$ASSET_ARTIFACT_DIR/x.tgz\""}},
        settings,
    )
    artifacts = payload["runtime_artifacts"]
    assert len(artifacts) == 1
    assert artifacts[0]["filename"] == "codespec-1.3.1.tgz"
    assert artifacts[0]["key"] == f"runtime-artifacts/{DIGEST}/codespec-1.3.1.tgz"
    assert artifacts[0]["url"].startswith("http://")
    assert "X-Amz-Signature=" in artifacts[0]["url"]
    assert "public_url" not in artifacts[0], "same endpoint needs no public fallback"

    # A snapshot without an install command downloads nothing.
    plain = agent_assets.task_asset_payload({"runtime_setup": {}}, settings)
    assert "runtime_artifacts" not in plain
    legacy = agent_assets.task_asset_payload(
        {"runtime_prerequisites": {"install_command": "npm i"}}, settings
    )
    assert "runtime_artifacts" in legacy, "legacy runtime_prerequisites still install"


def test_task_payload_prefers_snapshot_artifacts_without_a_global_secret(
    asset_store, configure_settings
) -> None:
    # No RUNTIME_ARTIFACTS is configured: the frozen snapshot carries the
    # descriptor produced when the source was resolved.
    settings = get_settings()
    key = f"runtime-artifacts/{DIGEST}/codespec-1.3.1.tgz"
    payload = agent_assets.task_asset_payload(
        {
            "runtime_setup": {"install_command": f"npm install -g {URL}"},
            "runtime_artifacts": [
                {"filename": "codespec-1.3.1.tgz", "sha256": DIGEST, "key": key}
            ],
        },
        settings,
    )
    artifacts = payload["runtime_artifacts"]
    assert len(artifacts) == 1
    assert artifacts[0]["filename"] == "codespec-1.3.1.tgz"
    assert artifacts[0]["key"] == key
    assert artifacts[0]["url"].startswith("http://")


def test_task_payload_presigns_public_fallback_when_internal_differs(configure_settings) -> None:
    with StubObjectStore() as public, StubObjectStore() as internal:
        configure_settings(
            S3_ENDPOINT=public.endpoint,
            S3_INTERNAL_ENDPOINT=internal.endpoint,
            S3_BUCKET="eval-artifacts",
            S3_ACCESS_KEY="ak",
            S3_SECRET_KEY="sk",
            S3_ADDRESSING_STYLE="path",
            RUNTIME_ARTIFACTS=json.dumps([descriptor()]),
        )
        payload = agent_assets.task_asset_payload(
            {"runtime_setup": {"install_command": "npm i"}}, get_settings()
        )
    artifacts = payload["runtime_artifacts"]
    assert len(artifacts) == 1
    assert artifacts[0]["url"].startswith(internal.endpoint)
    assert artifacts[0]["public_url"].startswith(public.endpoint)
    assert artifacts[0]["url"] != artifacts[0]["public_url"]


def test_task_payload_reports_an_invalid_runtime_artifacts_value(
    asset_store, configure_settings
) -> None:
    configure_settings(RUNTIME_ARTIFACTS="[not-json")
    payload = agent_assets.task_asset_payload(
        {"runtime_setup": {"install_command": "npm i"}}, get_settings()
    )
    assert "runtime_artifacts" not in payload
    assert "RUNTIME_ARTIFACTS" in payload["runtime_artifacts_error"]
