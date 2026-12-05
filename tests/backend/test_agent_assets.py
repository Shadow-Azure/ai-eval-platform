"""M5-01 Agent asset sources, immutable snapshots and eval freezing.

The GitHub client is faked at the service boundary: these tests assert the
platform's scan/selection/packaging contract, not GitHub's HTTP behaviour.
Snapshot bundles use the local S3 stub so the real presigned PUT/GET path runs.
"""

from __future__ import annotations

import base64
import gzip
import hashlib
import io
import json
import subprocess
import tarfile
import threading
import time
from dataclasses import dataclass
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from types import SimpleNamespace

import pytest
from app.config import get_settings
from app.models import AgentAssetSnapshot, AgentAssetSource, Credential, EvalRun
from app.seed import ensure_default_scope
from app.services import agent_assets, asset_artifacts
from app.services.git_client import TreeEntry
from fastapi.testclient import TestClient
from object_stub import StubObjectStore
from sqlalchemy.orm import Session

COMMIT_ONE = "a" * 40
COMMIT_TWO = "b" * 40


@dataclass
class FakeRepo:
    commit: str = COMMIT_ONE
    files: dict[str, bytes] | None = None
    # M8-22: the tarball the platform fetches for CLI-generated sources. Keep
    # it minimal by default so a load test scans only what init generates; a
    # test that needs repository static assets overrides it.
    archive_files: dict[str, bytes] | None = None

    def __post_init__(self) -> None:
        if self.files is None:
            self.files = {
                "skills/brainstorming/SKILL.md": (
                    b"---\nname: brainstorming\ndescription: Explore options\n---\n# Brainstorm\n"
                ),
                "skills/brainstorming/notes.md": b"notes\n",
                "skills/tdd/SKILL.md": b"# TDD\n",
                "skills/tdd/reference.md": b"reference\n",
                ".claude/commands/ship-check.md": b"# Ship check\n",
                ".claude/commands/opsx/propose.md": b"# openspec propose\n",
                ".claude/agents/test-runner.md": b"# Test runner\n",
                "docs/readme.md": b"# docs\n",
                "src/commands/deploy.md": b"# Not a runtime command\n",
                "SKILL.md": b"# Root skill manifest\n",
            }
        if self.archive_files is None:
            self.archive_files = {"package.json": b'{"name":"codespec","version":"1.3.1"}'}


class FakeGitHubClient:
    def __init__(self, repo: FakeRepo, token: str | None = None) -> None:
        self.repo = repo
        self.token = token
        self.closed = False
        self.blobs = {
            hashlib.sha1(path.encode()).hexdigest(): content
            for path, content in repo.files.items()
        }

    def close(self) -> None:
        self.closed = True

    def resolve_commit(self, owner: str, repo: str, ref: str) -> str:
        return self.repo.commit

    def tree(self, owner: str, repo: str, commit: str) -> list[TreeEntry]:
        return [
            TreeEntry(
                path=path,
                entry_type="blob",
                sha=hashlib.sha1(path.encode()).hexdigest(),
                size=len(content),
            )
            for path, content in self.repo.files.items()
        ]

    def blob(self, owner: str, repo: str, sha: str) -> bytes:
        return self.blobs[sha]

    def archive(
        self, owner: str, repo: str, commit: str, *, max_bytes: int = 128 * 1024 * 1024
    ) -> bytes:
        buffer = io.BytesIO()
        with tarfile.open(fileobj=buffer, mode="w:gz") as archive:
            for path, content in (self.repo.archive_files or {}).items():
                info = tarfile.TarInfo(f"{owner}-{repo}-{commit[:7]}/{path}")
                info.size = len(content)
                info.mode = 0o644
                archive.addfile(info, io.BytesIO(content))
        data = buffer.getvalue()
        assert len(data) <= max_bytes
        return data


@pytest.fixture
def repo() -> FakeRepo:
    return FakeRepo()


@pytest.fixture
def fake_git(monkeypatch: pytest.MonkeyPatch, repo: FakeRepo):
    factory = lambda token=None, **_kwargs: FakeGitHubClient(repo, token)  # noqa: E731
    monkeypatch.setattr(agent_assets, "GitHubClient", factory)
    return repo


@pytest.fixture
def asset_store(configure_settings):
    with StubObjectStore() as store:
        configure_settings(
            S3_ENDPOINT=store.endpoint,
            S3_BUCKET="eval-artifacts",
            S3_ACCESS_KEY="ak",
            S3_SECRET_KEY="sk",
            S3_ADDRESSING_STYLE="path",
        )
        yield store


@pytest.fixture
def seeded(session: Session) -> Session:
    ensure_default_scope(session)
    return session


def create_source(client: TestClient, **overrides: object) -> dict:
    payload = {
        "name": "superpowers",
        "repo_url": "https://github.com/obra/superpowers",
        "default_ref": "main",
        "scan_paths": ["skills", ".claude", "docs", "src"],
        "selection_mode": "explicit",
        "description": "workflow skills",
        **overrides,
    }
    response = client.post("/api/v1/agent-asset-sources", json=payload)
    assert response.status_code == 201, response.text
    return response.json()


def scan_source(client: TestClient, source_id: str) -> dict:
    response = client.post(f"/api/v1/agent-asset-sources/{source_id}/scan", json={})
    assert response.status_code == 200, response.text
    return response.json()


def resolve(client: TestClient, source_id: str, paths: list[str], **overrides: object) -> dict:
    response = client.post(
        "/api/v1/agent-assets/resolve",
        json={"source_id": source_id, "paths": paths, **overrides},
    )
    assert response.status_code in (200, 201), response.text
    return response.json()


def test_create_scan_and_tree_roundtrip(
    client: TestClient, seeded: Session, fake_git: FakeRepo
) -> None:
    source = create_source(client)
    assert source["status"] == "unverified"
    assert source["counts"] == {"skill": 0, "command": 0, "subagent": 0}

    scanned = scan_source(client, source["id"])
    assert scanned["resolved_commit"] == COMMIT_ONE
    assert scanned["counts"] == {"skill": 2, "command": 2, "subagent": 1}
    # A random src/commands folder is not a native runtime layout: it must stay
    # unclassified and require an explicit type.
    assert all(asset["path"] != "src/commands/deploy.md" for asset in scanned["assets"])
    names = {(asset["asset_type"], asset["path"]) for asset in scanned["assets"]}
    assert ("skill", "skills/brainstorming") in names
    assert ("command", ".claude/commands/opsx/propose.md") in names
    assert ("subagent", ".claude/agents/test-runner.md") in names
    command = next(asset for asset in scanned["assets"] if asset["name"] == "opsx/propose")
    assert command["metadata"]["prerequisites"] == ["openspec CLI"]

    tree = client.get(f"/api/v1/agent-asset-sources/{source['id']}/tree").json()
    assert tree["scanned"] is True
    assert tree["counts"]["skill"] == 2
    assert any(item["path"] == "docs/readme.md" for item in tree["unclassified"])
    assert any(item["path"] == "src/commands/deploy.md" for item in tree["unclassified"])
    # The opsx command declares a CLI dependency, so the source needs runtime
    # preparation even though the scan found assets.
    refreshed = client.get(f"/api/v1/agent-asset-sources/{source['id']}").json()
    assert refreshed["status"] == "requires_setup"


def test_source_response_exposes_runtime_artifact_cache_status(
    client: TestClient, seeded: Session
) -> None:
    source = create_source(
        client,
        runtime_prerequisites={
            "install_command": (
                "npm install -g https://github.com/example/codespec-1.3.1.tgz"
            ),
            "init_command": "codespec init --tools claude",
        },
    )
    assert source["runtime_artifact_cache"] == {
        "configured": True,
        "filenames": ["codespec-1.3.1.tgz"],
        "mode": "snapshot",
        "explicit_mount": False,
    }

    plain = create_source(client, name="plain-assets")
    assert plain["runtime_artifact_cache"] == {
        "configured": False,
        "filenames": [],
        "mode": "none",
        "explicit_mount": False,
    }


class _CliTarballHandler(BaseHTTPRequestHandler):
    payload = b"codespec-cli-tarball"

    def do_GET(self) -> None:  # noqa: N802
        if self.path == "/codespec.tgz":
            self.send_response(200)
            self.send_header("Content-Length", str(len(self.payload)))
            self.end_headers()
            self.wfile.write(self.payload)
            return
        self.send_response(404)
        self.end_headers()

    def log_message(self, *_args) -> None:
        return


def test_resolve_caches_the_install_command_tarball_without_a_global_manifest(
    client: TestClient,
    seeded: Session,
    fake_git: FakeRepo,
    asset_store,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    install_fake_setup(monkeypatch, files_by_command=CODESPEC_GENERATED_FILES)
    server = ThreadingHTTPServer(("127.0.0.1", 0), _CliTarballHandler)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        url = f"http://127.0.0.1:{server.server_address[1]}/codespec.tgz"
        digest = hashlib.sha256(_CliTarballHandler.payload).hexdigest()
        source = create_source(
            client,
            runtime_prerequisites={
                "install_command": f'npm install -g --prefix "$HOME" {url}',
                "init_command": "codespec init --tools claude",
            },
        )
        response = client.post(
            "/api/v1/agent-assets/resolve",
            json={"source_id": source["id"], "paths": ["skills/brainstorming"]},
        )
        assert response.status_code == 201, response.text
        snapshot = response.json()["snapshot"]
        manifest = snapshot["manifest"]
        assert manifest["source_mode"] is True
        assert manifest["runtime_artifacts_error"] is None
        assert manifest["runtime_artifacts"] == [
            {
                "filename": "codespec.tgz",
                "sha256": digest,
                "key": f"runtime-artifacts/{digest}/codespec.tgz",
                "upstream_url": url,
            }
        ]
        key = f"/eval-artifacts/runtime-artifacts/{digest}/codespec.tgz"
        assert asset_store.bodies[key] == _CliTarballHandler.payload

        payload = agent_assets.task_asset_payload(manifest, get_settings())
        assert payload["runtime_artifacts"][0]["key"] == f"runtime-artifacts/{digest}/codespec.tgz"
        assert payload["runtime_artifacts"][0]["url"].startswith("http://")

        # Issue #468: the eval run freezes the snapshot's artifact descriptors
        # so the runner task can presign them without the global
        # RUNTIME_ARTIFACTS list. This is the input of asset_artifacts_ready.
        created = client.post(
            "/api/v1/evaluations",
            json={"case_keys": ["case-a"], "asset_snapshot_id": snapshot["id"]},
        )
        assert created.status_code in (200, 201), created.text
        run = seeded.get(EvalRun, created.json()["id"])
        assert run is not None
        frozen = run.asset_snapshot_json["runtime_artifacts"]
        assert frozen == manifest["runtime_artifacts"]
        assert "url" not in frozen[0], "only the immutable key is frozen, never a presigned URL"
        task_payload = agent_assets.task_asset_payload(
            run.asset_snapshot_json, get_settings()
        )
        assert task_payload["runtime_setup"]["install_command"].endswith("codespec.tgz")
        assert task_payload["runtime_artifacts"][0]["filename"] == "codespec.tgz"
        assert task_payload["runtime_artifacts"][0]["url"].startswith("http://")
        assert task_payload["runtime_artifacts_error"] is None
    finally:
        server.shutdown()
        thread.join()


def test_resolve_retries_a_failed_artifact_cache_once(
    client: TestClient,
    seeded: Session,
    fake_git: FakeRepo,
    asset_store,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    install_fake_setup(monkeypatch, files_by_command=CODESPEC_GENERATED_FILES)
    server = ThreadingHTTPServer(("127.0.0.1", 0), _CliTarballHandler)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        url = f"http://127.0.0.1:{server.server_address[1]}/codespec.tgz"
        digest = hashlib.sha256(_CliTarballHandler.payload).hexdigest()
        source = create_source(
            client,
            runtime_prerequisites={
                "install_command": f'npm install -g --prefix "$HOME" {url}',
                "init_command": "codespec init --tools claude",
            },
        )
        real_download = asset_artifacts.download_artifact

        def fail(_url: str) -> bytes:
            raise asset_artifacts.RuntimeArtifactError("simulated GitHub reset")

        monkeypatch.setattr(asset_artifacts, "download_artifact", fail)
        first = client.post(
            "/api/v1/agent-assets/resolve",
            json={"source_id": source["id"], "paths": ["skills/brainstorming"]},
        )
        assert first.status_code == 201, first.text
        pending = first.json()["snapshot"]
        assert pending["manifest"]["runtime_artifacts"] == []
        assert "simulated GitHub reset" in pending["manifest"]["runtime_artifacts_error"]

        # Issue #468: a pending snapshot's error is frozen too, so the runner
        # logs the real cause instead of an empty asset_artifacts_unconfigured.
        created = client.post(
            "/api/v1/evaluations",
            json={"case_keys": ["case-a"], "asset_snapshot_id": pending["id"]},
        )
        assert created.status_code in (200, 201), created.text
        run = seeded.get(EvalRun, created.json()["id"])
        assert run is not None
        assert run.asset_snapshot_json["runtime_artifacts"] == []
        assert "simulated GitHub reset" in run.asset_snapshot_json["runtime_artifacts_error"]

        monkeypatch.setattr(asset_artifacts, "download_artifact", real_download)
        second = client.post(
            "/api/v1/agent-assets/resolve",
            json={"source_id": source["id"], "paths": ["skills/brainstorming"]},
        )
        assert second.status_code == 201, second.text
        retried = second.json()["snapshot"]
        assert retried["id"] != pending["id"]
        manifest = retried["manifest"]
        assert manifest["runtime_artifacts_error"] is None
        assert manifest["runtime_artifacts"] == [
            {
                "filename": "codespec.tgz",
                "sha256": digest,
                "key": f"runtime-artifacts/{digest}/codespec.tgz",
                "upstream_url": url,
            }
        ]
    finally:
        server.shutdown()
        thread.join()


def _install_repo(monkeypatch: pytest.MonkeyPatch, files: dict[str, bytes]) -> FakeRepo:
    repo = FakeRepo(files=files)
    factory = lambda token=None, **_kwargs: FakeGitHubClient(repo, token)  # noqa: E731
    monkeypatch.setattr(agent_assets, "GitHubClient", factory)
    return repo


OPENSPEC_FILES = {
    "skills/openspec-explore/SKILL.md": (
        b"---\n"
        b"name: openspec-explore\n"
        b"description: Explore OpenSpec changes\n"
        b"compatibility: Requires openspec CLI.\n"
        b"---\n# Explore\n"
    ),
    "skills/brainstorming/SKILL.md": (
        b"---\nname: brainstorming\ndescription: Explore options\n---\n# Brainstorm\n"
    ),
    ".claude/commands/opsx/propose.md": b"# openspec propose\n",
}

PLAIN_FILES = {
    "skills/plain/SKILL.md": (
        b"---\nname: plain\ndescription: No runtime dependency\n---\n# Plain\n"
    ),
}


def test_scan_marks_runtime_prerequisites(
    client: TestClient, seeded: Session, monkeypatch: pytest.MonkeyPatch
) -> None:
    _install_repo(monkeypatch, dict(OPENSPEC_FILES))
    source = create_source(
        client, name="openspec", scan_paths=["skills", ".claude"], selection_mode="directory"
    )
    scanned = scan_source(client, source["id"])
    assert scanned["counts"] == {"skill": 2, "command": 1, "subagent": 0}
    by_path = {asset["path"]: asset for asset in scanned["assets"]}
    assert by_path["skills/openspec-explore"]["metadata"]["prerequisites"] == ["openspec CLI"]
    assert by_path["skills/brainstorming"]["metadata"]["prerequisites"] == []
    assert by_path[".claude/commands/opsx/propose.md"]["metadata"]["prerequisites"] == [
        "openspec CLI"
    ]

    refreshed = client.get(f"/api/v1/agent-asset-sources/{source['id']}").json()
    assert refreshed["status"] == "requires_setup"


def test_scan_without_prerequisites_is_ready(
    client: TestClient, seeded: Session, monkeypatch: pytest.MonkeyPatch
) -> None:
    _install_repo(monkeypatch, dict(PLAIN_FILES))
    source = create_source(
        client, name="plain", scan_paths=["skills"], selection_mode="directory"
    )
    scan_source(client, source["id"])
    refreshed = client.get(f"/api/v1/agent-asset-sources/{source['id']}").json()
    assert refreshed["status"] == "ready"


def test_scan_preview_does_not_persist_source(
    client: TestClient, seeded: Session, fake_git: FakeRepo
) -> None:
    response = client.post(
        "/api/v1/agent-asset-sources/scan-preview",
        json={
            "repo_url": "https://github.com/obra/superpowers",
            "requested_ref": "main",
            "scan_paths": ["skills", ".claude", "docs", "src"],
        },
    )
    assert response.status_code == 200, response.text
    assert response.json()["counts"]["skill"] == 2
    assert client.get("/api/v1/agent-asset-sources").json()["items"] == []


def test_git_token_is_write_only_and_encrypted(
    client: TestClient, seeded: Session, fake_git: FakeRepo
) -> None:
    source = create_source(client, access_token="ghp_supersecret1234")
    assert source["credential_mask"] == "****1234"
    assert source["uses_platform_token"] is False
    # The response never carries the token; the credential row is a single
    # encrypted value with a mask, not the plaintext.
    stored = seeded.query(Credential).all()
    assert stored and all("ghp_supersecret" not in item.ciphertext for item in stored)
    assert source["credential_mask"] not in ("ghp_supersecret1234",)


def test_resolve_is_idempotent_and_bundles_assets(
    client: TestClient, seeded: Session, fake_git: FakeRepo, asset_store: StubObjectStore
) -> None:
    source = create_source(client)
    scan_source(client, source["id"])
    first = resolve(
        client,
        source["id"],
        ["skills/brainstorming", ".claude/commands/ship-check.md", ".claude/agents/test-runner.md"],
    )
    snapshot = first["snapshot"]
    assert first["created"] is True
    assert snapshot["resolved_commit"] == COMMIT_ONE
    assert snapshot["asset_count"] == 3
    assert snapshot["file_count"] == 4
    assert snapshot["bundle_digest"].startswith("sha256:")
    assert snapshot["tree_digest"].startswith("sha256:")
    assert asset_store.has(snapshot["bundle_key"])
    bundle = asset_store.bodies[f"/eval-artifacts/{snapshot['bundle_key']}"]
    assert bundle[:2] == b"\x1f\x8b"
    mapped = {asset["path"]: asset for asset in snapshot["assets"]}
    assert mapped["skills/brainstorming"]["metadata"]["file_count"] == 2
    assert mapped[".claude/commands/ship-check.md"]["metadata"]["runtime_path"] == "commands/ship-check.md"

    second = resolve(
        client,
        source["id"],
        ["skills/brainstorming", ".claude/commands/ship-check.md", ".claude/agents/test-runner.md"],
    )
    assert second["created"] is False
    assert second["snapshot"]["id"] == snapshot["id"]
    assert seeded.query(AgentAssetSnapshot).count() == 1


def test_repeated_resolve_skips_the_repository_scan(
    client: TestClient,
    seeded: Session,
    fake_git: FakeRepo,
    asset_store: StubObjectStore,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Issue #467: the request digest lets a repeat hit the frozen snapshot."""

    source = create_source(client)
    scan_source(client, source["id"])
    calls: list[dict] = []
    original = agent_assets.scan_repository

    def spy(**kwargs):
        calls.append(kwargs)
        return original(**kwargs)

    monkeypatch.setattr(agent_assets, "scan_repository", spy)
    first = resolve(client, source["id"], ["skills/brainstorming"])
    second = resolve(client, source["id"], ["skills/brainstorming"])
    assert len(calls) == 1
    assert second["created"] is False
    assert second["snapshot"]["id"] == first["snapshot"]["id"]
    assert seeded.query(AgentAssetSnapshot).count() == 1


def test_directory_selection_expands_to_all_assets(
    client: TestClient, seeded: Session, fake_git: FakeRepo, asset_store: StubObjectStore
) -> None:
    source = create_source(client)
    scan_source(client, source["id"])
    resolved = resolve(client, source["id"], ["skills"])
    assert resolved["snapshot"]["asset_count"] == 2


def test_unclassified_path_requires_explicit_type(
    client: TestClient, seeded: Session, fake_git: FakeRepo, asset_store: StubObjectStore
) -> None:
    source = create_source(client)
    scan_source(client, source["id"])
    response = client.post(
        "/api/v1/agent-assets/resolve",
        json={"source_id": source["id"], "paths": ["docs/readme.md"]},
    )
    assert response.status_code == 422
    assert response.json()["detail"]["error"]["code"] == "asset_type_unresolved"

    resolved = resolve(
        client,
        source["id"],
        ["docs/readme.md"],
        types={"docs/readme.md": "command"},
    )
    assert resolved["snapshot"]["assets"][0]["metadata"]["runtime_path"] == "commands/readme.md"


def test_snapshot_survives_branch_move_and_is_frozen_on_run(
    client: TestClient,
    seeded: Session,
    fake_git: FakeRepo,
    asset_store: StubObjectStore,
) -> None:
    source = create_source(client)
    scan_source(client, source["id"])
    snapshot_id = resolve(client, source["id"], ["skills/brainstorming"])["snapshot"]["id"]

    # The branch moves and files disappear; the frozen snapshot still points at
    # the original commit and its digest.
    fake_git.commit = COMMIT_TWO
    fake_git.files.pop("skills/brainstorming/notes.md", None)
    response = client.post(
        "/api/v1/evaluations",
        json={"case_keys": ["case-a"], "asset_snapshot_id": snapshot_id},
    )
    assert response.status_code in (200, 201), response.text
    body = response.json()
    assert body["asset_snapshot_id"] == snapshot_id
    assert body["asset_resolved_commit"] == COMMIT_ONE
    run = seeded.get(EvalRun, body["id"])
    assert run is not None
    assert run.asset_snapshot_id == snapshot_id
    assert run.asset_snapshot_json["resolved_commit"] == COMMIT_ONE
    assert run.asset_snapshot_json["asset_count"] == 1


def test_snapshot_view_and_task_presign(
    client: TestClient, seeded: Session, fake_git: FakeRepo, asset_store: StubObjectStore
) -> None:
    source = create_source(client)
    scan_source(client, source["id"])
    snapshot = resolve(client, source["id"], ["skills/brainstorming"])["snapshot"]
    detail = client.get(f"/api/v1/agent-asset-snapshots/{snapshot['id']}")
    assert detail.status_code == 200
    assert detail.json()["assets"][0]["name"] == "brainstorming"

    payload = agent_assets.task_asset_payload(
        {"bundle_key": snapshot["bundle_key"]}, get_settings()
    )
    assert payload["bundle_url"].startswith("http://")
    assert "X-Amz-Signature=" in payload["bundle_url"]


def test_object_store_missing_is_a_blocker(
    client: TestClient, seeded: Session, fake_git: FakeRepo, configure_settings
) -> None:
    configure_settings(S3_ENDPOINT="", S3_ACCESS_KEY="", S3_SECRET_KEY="")
    source = create_source(client)
    scan_source(client, source["id"])
    response = client.post(
        "/api/v1/agent-assets/resolve",
        json={"source_id": source["id"], "paths": ["skills/brainstorming"]},
    )
    assert response.status_code == 503
    assert response.json()["detail"]["error"]["code"] == "object_store_unavailable"


def test_root_skill_manifest_is_reported_not_crashed(monkeypatch: pytest.MonkeyPatch, repo: FakeRepo) -> None:
    monkeypatch.setattr(
        agent_assets, "GitHubClient", lambda token=None, **_kwargs: FakeGitHubClient(repo, token)
    )
    result = agent_assets.scan_repository(
        client=FakeGitHubClient(repo),
        repo_url="https://github.com/obra/superpowers",
        requested_ref="main",
        scan_paths=[],
    )
    assert any("根目录 SKILL.md" in warning for warning in result.warnings)
    assert all(asset.path != "." for asset in result.assets)


# ---------------------------------------------------------------------------
# M8-10: CLI-generated assets, runtime prerequisites and load tests
# ---------------------------------------------------------------------------

INSTALL_COMMAND = "npm install -g @fission-ai/openspec"
INIT_COMMAND = "openspec init"
PREREQUISITES = {
    "install_command": INSTALL_COMMAND,
    "init_command": INIT_COMMAND,
}

GENERATED_FILES = {
    INIT_COMMAND: {
        ".claude/skills/openspec-explore/SKILL.md": (
            "---\nname: openspec-explore\ndescription: Explore OpenSpec changes\n---\n# Explore\n"
        ),
        ".claude/skills/openspec-explore/reference.md": "extra skill file\n",
        ".claude/commands/opsx/propose.md": "# propose\n",
        ".claude/commands/opsx/apply.md": "# apply\n",
        ".claude/agents/spec-reviewer.md": (
            "---\nname: spec-reviewer\ndescription: Review specs\n---\n# Reviewer\n"
        ),
    }
}

# Issue #488: the artifact-cache tests configure a different init command, so
# their resolve-time validation needs its own fake generated tree (the Git
# scan already owns `.claude/commands/opsx/propose.md`, so use a fresh path).
CODESPEC_INIT_COMMAND = "codespec init --tools claude"
CODESPEC_GENERATED_FILES = {
    CODESPEC_INIT_COMMAND: {
        ".claude/commands/codespec/apply.md": "# codespec apply\n",
    }
}


def _write_generated(root: Path, files: dict[str, str]) -> None:
    for relative, content in files.items():
        target = root / relative
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(content, encoding="utf-8")


def install_fake_setup(
    monkeypatch: pytest.MonkeyPatch,
    *,
    files_by_command: dict[str, dict[str, str]] | None = None,
    returncode: int = 0,
    returncodes_by_command: dict[str, int] | None = None,
    error: Exception | None = None,
    stdout: str = "setup ok\n",
    stderr: str = "",
    stderr_by_command: dict[str, str] | None = None,
) -> list[dict]:
    """Replace command execution; optionally materialize generated files in cwd.

    Issue #488 needs an install that passes followed by an init that fails, so
    both the exit code and stderr can be overridden per command.
    """

    calls: list[dict] = []
    files_by_command = files_by_command or {}
    returncodes_by_command = returncodes_by_command or {}
    stderr_by_command = stderr_by_command or {}

    def fake_setup_command(command: str, *, cwd: str, env: dict[str, str], timeout: int):
        calls.append(
            {
                "command": command,
                "cwd": cwd,
                "env": dict(env),
                "timeout": timeout,
            }
        )
        if error is not None:
            raise error
        _write_generated(Path(cwd), files_by_command.get(command, {}))
        return SimpleNamespace(
            returncode=returncodes_by_command.get(command, returncode),
            stdout=stdout,
            stderr=stderr_by_command.get(command, stderr),
        )

    monkeypatch.setattr(agent_assets, "run_setup_command", fake_setup_command)
    return calls


def load_test_preview(
    client: TestClient,
    *,
    scan_paths: list[str] | None = None,
    prerequisites: dict | None = None,
) -> dict:
    response = client.post(
        "/api/v1/agent-asset-sources/load-test-preview",
        json={
            "repo_url": "https://github.com/chenmr0/OpenSpec-cn",
            "requested_ref": "main-copy-ar",
            "scan_paths": scan_paths or ["."],
            "runtime_prerequisites": PREREQUISITES if prerequisites is None else prerequisites,
        },
    )
    assert response.status_code == 200, response.text
    return response.json()


def create_generated_source(
    client: TestClient,
    *,
    prerequisites: dict | None = None,
    token: str | None = None,
    name: str = "openspec-cn",
) -> dict:
    overrides: dict[str, object] = {
        "name": name,
        "repo_url": "https://github.com/chenmr0/OpenSpec-cn",
        "default_ref": "main-copy-ar",
        "scan_paths": ["."],
        "selection_mode": "directory",
        "runtime_prerequisites": PREREQUISITES if prerequisites is None else prerequisites,
    }
    if token is not None:
        overrides["load_test_token"] = token
    return create_source(client, **overrides)


def test_runtime_prerequisites_are_validated(
    client: TestClient, seeded: Session, fake_git: FakeRepo
) -> None:
    response = client.post(
        "/api/v1/agent-asset-sources",
        json={
            "name": "bad-prerequisites",
            "repo_url": "https://github.com/chenmr0/OpenSpec-cn",
            "runtime_prerequisites": {"install_command": "  ", "init_command": "x init"},
        },
    )
    assert response.status_code == 422
    assert response.json()["detail"]["error"]["code"] == "runtime_prerequisites_invalid"

    response = client.post(
        "/api/v1/agent-asset-sources",
        json={
            "name": "missing-init",
            "repo_url": "https://github.com/chenmr0/OpenSpec-cn",
            "runtime_prerequisites": {"install_command": "npm i -g x"},
        },
    )
    assert response.status_code == 422
    assert response.json()["detail"]["error"]["code"] == "runtime_prerequisites_incomplete"

    source = create_source(client, runtime_prerequisites=PREREQUISITES)
    assert source["runtime_prerequisites"] == PREREQUISITES
    # Prerequisites alone never make a source ready: a load test must pass.
    assert source["status"] == "requires_setup"
    assert source["load_test"] == {}


def test_load_test_preview_runs_isolated_commands_and_returns_cached_token(
    client: TestClient,
    seeded: Session,
    monkeypatch: pytest.MonkeyPatch,
    fake_git: FakeRepo,
) -> None:
    calls = install_fake_setup(
        monkeypatch, files_by_command=GENERATED_FILES, stdout="installed across lines\n"
    )
    preview = load_test_preview(client)

    assert preview["status"] == "passed"
    assert preview["install_command"] == INSTALL_COMMAND
    assert preview["init_command"] == INIT_COMMAND
    assert preview["generated"] == {"skill": 1, "command": 2, "subagent": 1}
    assert {(item["asset_type"], item["name"], item["path"]) for item in preview["assets"]} == {
        ("skill", "openspec-explore", ".claude/skills/openspec-explore"),
        ("command", "opsx/propose", ".claude/commands/opsx/propose.md"),
        ("command", "opsx/apply", ".claude/commands/opsx/apply.md"),
        ("subagent", "spec-reviewer", ".claude/agents/spec-reviewer.md"),
    }
    assert preview["log_tail"]
    assert preview["load_test_token"]
    # A preview never writes a source row.
    assert client.get("/api/v1/agent-asset-sources").json()["items"] == []

    assert [call["command"] for call in calls] == [INSTALL_COMMAND, INIT_COMMAND]
    assert calls[0]["cwd"] == calls[1]["cwd"]
    # M8-22: the checkout is the working directory, while HOME stays a
    # disposable directory so a CLI installed under $HOME cannot pollute it.
    assert calls[0]["cwd"].endswith(COMMIT_ONE[:7])
    assert calls[0]["env"]["HOME"] != calls[0]["cwd"]
    assert calls[0]["env"]["PATH"]
    assert calls[0]["timeout"] == 600
    assert preview["repo_url"] == "https://github.com/chenmr0/OpenSpec-cn"
    assert preview["requested_ref"] == "main-copy-ar"
    assert preview["resolved_commit"] == COMMIT_ONE

    created = create_generated_source(client, token=preview["load_test_token"])
    assert created["status"] == "ready"
    assert created["load_test"]["status"] == "passed"
    assert created["load_test"]["generated"] == {"skill": 1, "command": 2, "subagent": 1}
    stored = seeded.get(AgentAssetSource, created["id"])
    assert stored is not None
    stored_result = stored.load_test_json
    assert stored_result["status"] == "passed"
    assert stored_result["install_command"] == INSTALL_COMMAND
    assert {item["asset_type"] for item in stored_result["generated"]} == {
        "skill",
        "command",
        "subagent",
    }
    skill = next(item for item in stored_result["generated"] if item["asset_type"] == "skill")
    assert {item["path"] for item in skill["files"]} == {
        ".claude/skills/openspec-explore/SKILL.md",
        ".claude/skills/openspec-explore/reference.md",
    }
    assert "# Explore" in skill["content"]


def test_create_without_valid_load_test_token_stays_requires_setup(
    client: TestClient, seeded: Session, monkeypatch: pytest.MonkeyPatch, fake_git: FakeRepo
) -> None:
    # The preview itself must never invoke npm: this test only proves that a
    # cached token cannot be replayed against a different command pair.
    install_fake_setup(monkeypatch, files_by_command=GENERATED_FILES)
    preview = load_test_preview(client)
    # A different install command is a different configuration: the cached
    # result must not be replayed against it.
    created = create_generated_source(
        client,
        prerequisites={
            "install_command": "npm install -g another-cli",
            "init_command": "another-cli init",
        },
        token=preview["load_test_token"],
    )
    assert created["status"] == "requires_setup"
    assert created["load_test"] == {}

    expired = create_generated_source(
        client, name="openspec-cn-expired", token="not-a-cached-token"
    )
    assert expired["status"] == "requires_setup"
    assert expired["load_test"] == {}


def test_create_persists_a_failed_preview_result(
    client: TestClient, seeded: Session, monkeypatch: pytest.MonkeyPatch, fake_git: FakeRepo
) -> None:
    install_fake_setup(monkeypatch, returncode=1, stderr="command not found\n")
    preview = load_test_preview(client)
    assert preview["status"] == "failed"
    created = create_generated_source(
        client, name="openspec-cn-failed", token=preview["load_test_token"]
    )
    assert created["status"] == "requires_setup"
    assert created["load_test"]["status"] == "failed"
    assert "command not found" in created["load_test"]["log_tail"]


def test_load_test_preview_requires_prerequisites(client: TestClient, seeded: Session) -> None:
    response = client.post(
        "/api/v1/agent-asset-sources/load-test-preview",
        json={
            "repo_url": "https://github.com/chenmr0/OpenSpec-cn",
            "requested_ref": "main-copy-ar",
            "scan_paths": ["."],
            "runtime_prerequisites": {},
        },
    )
    assert response.status_code == 422
    assert response.json()["detail"]["error"]["code"] == "runtime_prerequisites_required"


def test_source_load_test_persists_result_and_returns_source(
    client: TestClient, seeded: Session, monkeypatch: pytest.MonkeyPatch, fake_git: FakeRepo
) -> None:
    install_fake_setup(monkeypatch, files_by_command=GENERATED_FILES)
    source = create_generated_source(client)
    assert source["status"] == "requires_setup"

    response = client.post(f"/api/v1/agent-asset-sources/{source['id']}/load-test")
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["source"]["id"] == source["id"]
    assert body["source"]["status"] == "ready"
    assert body["source"]["load_test"]["status"] == "passed"
    assert body["load_test"]["generated"] == {"skill": 1, "command": 2, "subagent": 1}
    assert body["load_test"]["duration_seconds"] >= 0
    assert body["load_test"]["ran_at"]
    assert {item["path"] for item in body["load_test"]["assets"]} == {
        ".claude/skills/openspec-explore",
        ".claude/commands/opsx/propose.md",
        ".claude/commands/opsx/apply.md",
        ".claude/agents/spec-reviewer.md",
    }
    assert seeded.get(AgentAssetSource, source["id"]).status == "ready"


def test_failed_load_test_keeps_source_in_requires_setup(
    client: TestClient, seeded: Session, monkeypatch: pytest.MonkeyPatch, fake_git: FakeRepo
) -> None:
    install_fake_setup(
        monkeypatch,
        returncode=2,
        stdout="npm output\n",
        stderr="EACCES: permission denied\n",
    )
    source = create_generated_source(client)
    response = client.post(f"/api/v1/agent-asset-sources/{source['id']}/load-test")
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["load_test"]["status"] == "failed"
    assert body["source"]["status"] == "requires_setup"
    assert "EACCES" in body["load_test"]["log_tail"]
    stored = seeded.get(AgentAssetSource, source["id"])
    assert stored.load_test_json["status"] == "failed"
    assert stored.status == "requires_setup"


def test_load_test_without_generated_assets_is_a_failure(
    client: TestClient, seeded: Session, monkeypatch: pytest.MonkeyPatch, fake_git: FakeRepo
) -> None:
    install_fake_setup(monkeypatch, files_by_command={})
    source = create_generated_source(client)
    response = client.post(f"/api/v1/agent-asset-sources/{source['id']}/load-test")
    body = response.json()
    assert body["load_test"]["status"] == "failed"
    assert body["source"]["status"] == "requires_setup"
    assert body["load_test"]["error"] == "no_generated_assets"


def test_load_test_infra_error_marks_source_error(
    client: TestClient, seeded: Session, monkeypatch: pytest.MonkeyPatch, fake_git: FakeRepo
) -> None:
    install_fake_setup(monkeypatch, error=OSError("cannot spawn shell"))
    source = create_generated_source(client)
    response = client.post(f"/api/v1/agent-asset-sources/{source['id']}/load-test")
    body = response.json()
    assert body["load_test"]["status"] == "failed"
    assert body["load_test"]["error"] == "load_test_execution_failed"
    assert body["source"]["status"] == "error"
    assert seeded.get(AgentAssetSource, source["id"]).status == "error"


def test_scan_keeps_requires_setup_until_load_test_passes(
    client: TestClient, seeded: Session, monkeypatch: pytest.MonkeyPatch
) -> None:
    _install_repo(monkeypatch, {})
    install_fake_setup(monkeypatch, files_by_command=GENERATED_FILES)
    source = create_generated_source(client)
    scanned = scan_source(client, source["id"])
    # The Git tree has no assets, but the configured CLI still needs setup.
    assert scanned["counts"] == {"skill": 0, "command": 0, "subagent": 0}
    refreshed = client.get(f"/api/v1/agent-asset-sources/{source['id']}").json()
    assert refreshed["status"] == "requires_setup"

    client.post(f"/api/v1/agent-asset-sources/{source['id']}/load-test")
    scan_source(client, source["id"])
    refreshed = client.get(f"/api/v1/agent-asset-sources/{source['id']}").json()
    assert refreshed["status"] == "ready"


def _install_plain_repo(monkeypatch: pytest.MonkeyPatch) -> FakeRepo:
    return _install_repo(
        monkeypatch,
        {
            "skills/plain/SKILL.md": (
                b"---\nname: plain\ndescription: Git-scanned skill\n---\n# Plain\n"
            ),
        },
    )


def test_tree_includes_generated_assets_and_resolve_freezes_selected_paths(
    client: TestClient,
    seeded: Session,
    monkeypatch: pytest.MonkeyPatch,
    asset_store: StubObjectStore,
    tmp_path: Path,
) -> None:
    """The wizard tree must show CLI-generated assets, not just the Git scan."""

    _install_plain_repo(monkeypatch)
    install_fake_setup(monkeypatch, files_by_command=GENERATED_FILES)
    # No preview token: the source starts unverified and has no load-test
    # result yet, so the tree must stay Git-only until the test passes.
    source = create_generated_source(client)
    scan_source(client, source["id"])

    # Without a passed load test the tree keeps Git-only behaviour.
    before = client.get(f"/api/v1/agent-asset-sources/{source['id']}/tree").json()
    assert before["counts"] == {"skill": 1, "command": 0, "subagent": 0}
    assert [item["path"] for item in before["assets"]] == ["skills/plain"]
    assert all(not item["metadata"].get("generated") for item in before["assets"])

    client.post(f"/api/v1/agent-asset-sources/{source['id']}/load-test")
    tree = client.get(f"/api/v1/agent-asset-sources/{source['id']}/tree").json()
    assert tree["scanned"] is True
    assert tree["counts"] == {"skill": 2, "command": 2, "subagent": 1}
    generated = {
        (item["asset_type"], item["path"]): item
        for item in tree["assets"]
        if item["metadata"].get("generated")
    }
    assert set(generated) == {
        ("skill", ".claude/skills/openspec-explore"),
        ("command", ".claude/commands/opsx/propose.md"),
        ("command", ".claude/commands/opsx/apply.md"),
        ("subagent", ".claude/agents/spec-reviewer.md"),
    }
    assert generated[("skill", ".claude/skills/openspec-explore")]["metadata"]["runtime_path"] == (
        "skills/openspec-explore"
    )
    # Git-scanned assets stay in the merged list.
    assert ("skill", "skills/plain") in {
        (item["asset_type"], item["path"]) for item in tree["assets"]
    }

    # Selecting the tree's generated paths must work through resolve and be
    # frozen into the snapshot/bundle.
    selected_paths = [
        item["path"] for item in tree["assets"] if item["metadata"].get("generated")
    ]
    snapshot = resolve(client, source["id"], selected_paths)["snapshot"]
    assert snapshot["asset_count"] == 4
    assert {
        (item["asset_type"], item["path"]) for item in snapshot["assets"]
    } >= set(generated)
    manifest = snapshot["manifest"]
    assert manifest["load_test"]["status"] == "passed"
    assert manifest["load_test"]["generated"] == {"skill": 1, "command": 2, "subagent": 1}
    assert manifest["runtime_setup"] == {
        "install_command": INSTALL_COMMAND,
        "init_command": INIT_COMMAND,
    }
    # M8-22: a CLI-generated source freezes its resolved commit as a source
    # archive; the runner rebuilds `.claude` from it at eval time.
    assert manifest["source_mode"] is True
    assert manifest["repo_url"] == "https://github.com/chenmr0/OpenSpec-cn"
    assert manifest["source_archive_key"].endswith(f"{COMMIT_ONE}.tar.gz")
    assert manifest["source_archive_digest"].startswith("sha256:")
    assert manifest["source_archive_size"] > 0
    assert asset_store.has(manifest["source_archive_key"])
    archived = asset_store.bodies[f"/eval-artifacts/{manifest['source_archive_key']}"]
    extracted = agent_assets.extract_source_archive(archived, tmp_path / "source")
    assert (extracted / "package.json").is_file()

    stored = seeded.get(AgentAssetSnapshot, snapshot["id"])
    assert stored is not None
    frozen = agent_assets.asset_snapshot_json(
        stored, agent_assets.snapshot_assets(seeded, stored.id)
    )
    assert frozen["runtime_setup"] == {
        "install_command": INSTALL_COMMAND,
        "init_command": INIT_COMMAND,
    }
    assert frozen["load_test"]["status"] == "passed"
    assert frozen["source_mode"] is True
    assert frozen["source_archive_key"] == manifest["source_archive_key"]
    task_payload = agent_assets.task_asset_payload(frozen, get_settings())
    assert task_payload["runtime_setup"] == frozen["runtime_setup"]
    assert task_payload["bundle_url"].startswith("http://")
    assert task_payload["source_archive_url"].startswith("http://")
    assert task_payload["source_archive_digest"] == manifest["source_archive_digest"]


def test_extract_source_archive_rejects_oversized_tree(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    buffer = io.BytesIO()
    with tarfile.open(fileobj=buffer, mode="w:gz") as archive:
        info = tarfile.TarInfo("repo/package.json")
        payload = b"x" * 64
        info.size = len(payload)
        archive.addfile(info, io.BytesIO(payload))
    monkeypatch.setattr(agent_assets, "MAX_SOURCE_EXTRACT_BYTES", 32)
    with pytest.raises(agent_assets.AgentAssetError) as error:
        agent_assets.extract_source_archive(buffer.getvalue(), tmp_path / "source")
    assert error.value.code == "source_archive_too_large"


def test_extract_source_archive_rejects_traversal(tmp_path: Path) -> None:
    buffer = io.BytesIO()
    with tarfile.open(fileobj=buffer, mode="w:gz") as archive:
        info = tarfile.TarInfo("repo/../../escape.txt")
        payload = b"escaped"
        info.size = len(payload)
        archive.addfile(info, io.BytesIO(payload))
    with pytest.raises(agent_assets.AgentAssetError) as error:
        agent_assets.extract_source_archive(buffer.getvalue(), tmp_path / "source")
    assert error.value.code == "source_archive_invalid"
    assert not (tmp_path / "escape.txt").exists()


def test_run_setup_command_decodes_invalid_utf8_with_replacement(tmp_path: Path) -> None:
    completed = agent_assets.run_setup_command(
        "printf '\\377'",
        cwd=str(tmp_path),
        env={"HOME": str(tmp_path), "PATH": agent_assets.DEFAULT_SHELL_PATH},
        timeout=10,
    )
    assert completed.returncode == 0
    assert "\ufffd" in completed.stdout
    assert agent_assets._decode_command_output(b"caf\xe9") == "caf\ufffd"


def test_run_setup_command_timeout_kills_the_process_group(tmp_path: Path) -> None:
    started = time.monotonic()
    with pytest.raises(subprocess.TimeoutExpired):
        agent_assets.run_setup_command(
            "sleep 30",
            cwd=str(tmp_path),
            env={"HOME": str(tmp_path), "PATH": agent_assets.DEFAULT_SHELL_PATH},
            timeout=0.2,
        )
    # The 30s child must not keep the request (or its pipes) alive.
    assert time.monotonic() - started < 10


def test_resolve_merges_generated_assets_into_the_frozen_bundle(
    client: TestClient,
    seeded: Session,
    monkeypatch: pytest.MonkeyPatch,
    asset_store: StubObjectStore,
) -> None:
    _install_plain_repo(monkeypatch)
    install_fake_setup(monkeypatch, files_by_command=GENERATED_FILES)
    preview = load_test_preview(client)
    source = create_generated_source(
        client,
        prerequisites=PREREQUISITES,
        token=preview["load_test_token"],
    )
    scan_source(client, source["id"])

    resolved = resolve(client, source["id"], ["skills/plain"])
    snapshot = resolved["snapshot"]
    assert snapshot["asset_count"] == 5
    mapped = {(asset["asset_type"], asset["path"]): asset for asset in snapshot["assets"]}
    assert ("skill", "skills/plain") in mapped
    generated_skill = mapped[("skill", ".claude/skills/openspec-explore")]
    assert generated_skill["metadata"]["generated"] is True
    assert generated_skill["metadata"]["runtime_path"] == "skills/openspec-explore"
    assert generated_skill["metadata"]["file_count"] == 2
    assert ("command", ".claude/commands/opsx/propose.md") in mapped
    assert ("subagent", ".claude/agents/spec-reviewer.md") in mapped

    assert snapshot["manifest"]["load_test"]["status"] == "passed"
    assert snapshot["manifest"]["runtime_prerequisites"] == PREREQUISITES

    bundle = asset_store.bodies[f"/eval-artifacts/{snapshot['bundle_key']}"]
    document = json.loads(gzip.decompress(bundle))
    files = {item["path"]: item for item in document["files"]}
    assert files["skills/plain/SKILL.md"]
    assert files["skills/openspec-explore/SKILL.md"]
    assert files["skills/openspec-explore/reference.md"]
    assert files["commands/opsx/propose.md"]
    assert files["commands/opsx/apply.md"]
    assert files["agents/spec-reviewer.md"]
    assert snapshot["file_count"] == 6

    # Re-resolving the same commit, selection and load test is idempotent.
    again = resolve(client, source["id"], ["skills/plain"])
    assert again["created"] is False
    assert again["snapshot"]["id"] == snapshot["id"]


def test_resolve_generated_only_source_selects_generated_paths(
    client: TestClient,
    seeded: Session,
    monkeypatch: pytest.MonkeyPatch,
    asset_store: StubObjectStore,
) -> None:
    _install_repo(monkeypatch, {})
    install_fake_setup(monkeypatch, files_by_command=GENERATED_FILES)
    preview = load_test_preview(client)
    source = create_generated_source(client, token=preview["load_test_token"])
    assert source["status"] == "ready"
    scan_source(client, source["id"])

    resolved = resolve(client, source["id"], [".claude"])
    snapshot = resolved["snapshot"]
    assert snapshot["asset_count"] == 4
    assert {asset["asset_type"] for asset in snapshot["assets"]} == {
        "skill",
        "command",
        "subagent",
    }


def test_resolve_source_mode_validates_init_and_fails_before_snapshot(
    client: TestClient,
    seeded: Session,
    monkeypatch: pytest.MonkeyPatch,
    asset_store: StubObjectStore,
) -> None:
    """Issue #488: init runs at the resolved commit before a snapshot exists."""

    _install_plain_repo(monkeypatch)
    install_fake_setup(monkeypatch, files_by_command=GENERATED_FILES)
    preview = load_test_preview(client)
    source = create_generated_source(client, token=preview["load_test_token"])
    scan_source(client, source["id"])
    assert seeded.query(AgentAssetSnapshot).count() == 0

    install_fake_setup(
        monkeypatch,
        returncodes_by_command={INIT_COMMAND: 1},
        stdout="",
        stderr_by_command={
            INIT_COMMAND: (
                "node:fs:442\n"
                "Error: ENOENT: no such file or directory, open "
                "'/asset-source/dist/core/templates/workflows/design.md'\n"
            )
        },
    )
    response = client.post(
        "/api/v1/agent-assets/resolve",
        json={
            "source_id": source["id"],
            "paths": [".claude/commands/opsx/propose.md"],
        },
    )
    assert response.status_code == 422, response.text
    error = response.json()["detail"]["error"]
    assert error["code"] == "asset_source_init_failed"
    assert "init" in error["message"]
    assert "design.md" in error["message"]
    # The banner's first line is the init diagnostic, not the install stdout.
    assert "setup ok" not in error["message"].splitlines()[0]
    context = error["details"]["context"]
    assert context["asset_phase"] == "init"
    assert context["resolved_commit"] == COMMIT_ONE
    assert "design.md" in context["log_tail"]
    # The failure happens before any snapshot/bundle is frozen.
    assert seeded.query(AgentAssetSnapshot).count() == 0


def test_resolve_source_mode_reports_install_failure(
    client: TestClient,
    seeded: Session,
    monkeypatch: pytest.MonkeyPatch,
    asset_store: StubObjectStore,
) -> None:
    """Issue #488: a deterministic install failure is a permanent launch error."""

    _install_plain_repo(monkeypatch)
    install_fake_setup(monkeypatch, files_by_command=GENERATED_FILES)
    preview = load_test_preview(client)
    source = create_generated_source(client, token=preview["load_test_token"])
    scan_source(client, source["id"])

    install_fake_setup(
        monkeypatch,
        returncodes_by_command={INSTALL_COMMAND: 1},
        stdout="",
        stderr_by_command={INSTALL_COMMAND: "npm ERR! code ELIFECYCLE\n"},
    )
    response = client.post(
        "/api/v1/agent-assets/resolve",
        json={
            "source_id": source["id"],
            "paths": [".claude/commands/opsx/propose.md"],
        },
    )
    assert response.status_code == 422, response.text
    error = response.json()["detail"]["error"]
    assert error["code"] == "asset_source_install_failed"
    context = error["details"]["context"]
    assert context["asset_phase"] == "install"
    assert context["resolved_commit"] == COMMIT_ONE
    assert seeded.query(AgentAssetSnapshot).count() == 0


def test_resolve_source_mode_retries_transient_install_failure(
    client: TestClient,
    seeded: Session,
    monkeypatch: pytest.MonkeyPatch,
    asset_store: StubObjectStore,
) -> None:
    """Issue #488: an npm/network blip must stay retryable, not permanent."""

    _install_plain_repo(monkeypatch)
    install_fake_setup(monkeypatch, files_by_command=GENERATED_FILES)
    preview = load_test_preview(client)
    source = create_generated_source(client, token=preview["load_test_token"])
    scan_source(client, source["id"])

    install_fake_setup(
        monkeypatch,
        returncodes_by_command={INSTALL_COMMAND: 1},
        stdout="",
        stderr_by_command={
            INSTALL_COMMAND: "npm ERR! network request failed\nETIMEDOUT\n"
        },
    )
    response = client.post(
        "/api/v1/agent-assets/resolve",
        json={
            "source_id": source["id"],
            "paths": [".claude/commands/opsx/propose.md"],
        },
    )
    assert response.status_code == 503, response.text
    error = response.json()["detail"]["error"]
    assert error["code"] == "asset_source_validation_unavailable"
    context = error["details"]["context"]
    assert context["asset_phase"] == "install"
    assert context["retryable"] is True
    assert seeded.query(AgentAssetSnapshot).count() == 0


def test_resolve_source_mode_timeout_is_retryable(
    client: TestClient,
    seeded: Session,
    monkeypatch: pytest.MonkeyPatch,
    asset_store: StubObjectStore,
) -> None:
    """Issue #488: a command timeout maps to the retryable validation code."""

    _install_plain_repo(monkeypatch)
    install_fake_setup(monkeypatch, files_by_command=GENERATED_FILES)
    preview = load_test_preview(client)
    source = create_generated_source(client, token=preview["load_test_token"])
    scan_source(client, source["id"])

    install_fake_setup(
        monkeypatch,
        error=subprocess.TimeoutExpired("npm", 1),
    )
    response = client.post(
        "/api/v1/agent-assets/resolve",
        json={
            "source_id": source["id"],
            "paths": [".claude/commands/opsx/propose.md"],
        },
    )
    assert response.status_code == 503, response.text
    error = response.json()["detail"]["error"]
    assert error["code"] == "asset_source_validation_timeout"
    context = error["details"]["context"]
    assert context["retryable"] is True
    assert seeded.query(AgentAssetSnapshot).count() == 0


def test_source_mode_legacy_snapshot_without_validation_is_not_reused(
    client: TestClient,
    seeded: Session,
    monkeypatch: pytest.MonkeyPatch,
    asset_store: StubObjectStore,
) -> None:
    """Issue #488: the pre-fix snapshot shape cannot satisfy a new resolve."""

    _install_plain_repo(monkeypatch)
    install_fake_setup(monkeypatch, files_by_command=GENERATED_FILES)
    preview = load_test_preview(client)
    source = create_generated_source(client, token=preview["load_test_token"])
    scan_source(client, source["id"])

    first = resolve(client, source["id"], [".claude"])["snapshot"]
    stale = seeded.get(AgentAssetSnapshot, first["id"])
    assert stale is not None
    stale.request_digest = "sha256:legacy"
    stale.selection_digest = "sha256:legacy"
    manifest = dict(stale.manifest_json or {})
    manifest.pop("source_validation", None)
    stale.manifest_json = manifest
    seeded.commit()

    second = resolve(client, source["id"], [".claude"])
    assert second["created"] is True
    assert second["snapshot"]["id"] != first["id"]
    assert second["snapshot"]["manifest"]["source_validation"]["resolved_commit"] == COMMIT_ONE


def test_resolve_source_mode_maps_missing_claude_selection_to_incomplete(
    client: TestClient,
    seeded: Session,
    monkeypatch: pytest.MonkeyPatch,
    asset_store: StubObjectStore,
) -> None:
    """Issue #488: a never-load-tested source still reports init incomplete."""

    _install_repo(monkeypatch, {})
    install_fake_setup(monkeypatch, files_by_command={})
    source = create_generated_source(client)
    scan_source(client, source["id"])

    path = ".claude/commands/opsx/propose.md"
    response = client.post(
        "/api/v1/agent-assets/resolve",
        json={
            "source_id": source["id"],
            "paths": [path],
            "types": {path: "command"},
        },
    )
    assert response.status_code == 422, response.text
    error = response.json()["detail"]["error"]
    assert error["code"] == "asset_source_init_incomplete"
    context = error["details"]["context"]
    assert context["asset_phase"] == "init"
    assert context["missing"] == [path]
    assert seeded.query(AgentAssetSnapshot).count() == 0


def test_async_launch_records_source_validation_details(
    client: TestClient,
    seeded: Session,
    engine,
    monkeypatch: pytest.MonkeyPatch,
    asset_store: StubObjectStore,
) -> None:
    """Issue #488: async launch keeps the asset phase distinct from launch phase."""

    from app.models import EvalLaunch
    from app.services import eval_launches as launch_service
    from test_eval_templates import create_template, seed_launch

    _install_plain_repo(monkeypatch)
    install_fake_setup(monkeypatch, files_by_command=GENERATED_FILES)
    preview = load_test_preview(client)
    source = create_generated_source(client, token=preview["load_test_token"])
    scan_source(client, source["id"])
    ids = seed_launch(seeded)
    template = create_template(
        client,
        ids,
        asset_source_id=source["id"],
        asset_ref="main-copy-ar",
        asset_paths=[".claude/commands/opsx/propose.md"],
    )

    install_fake_setup(
        monkeypatch,
        returncodes_by_command={INIT_COMMAND: 1},
        stdout="",
        stderr_by_command={
            INIT_COMMAND: "Error: ENOENT: no such file or directory, open 'design.md'\n"
        },
    )
    response = client.post(
        f"/api/v1/eval-templates/{template['id']}/launch",
        headers={"Prefer": "respond-async", "Idempotency-Key": "source-init-async"},
        json={},
    )
    assert response.status_code == 202, response.text
    launch_id = response.json()["launch_id"]

    seeded.expire_all()
    launch = seeded.get(EvalLaunch, launch_id)
    if launch is None or launch.phase not in ("failed", "done"):
        launch_service.execute_launch(
            launch_id,
            database_url=engine.url.render_as_string(hide_password=False),
        )
        seeded.expire_all()
        launch = seeded.get(EvalLaunch, launch_id)
    assert launch is not None
    assert launch.phase == "failed"
    assert launch.error_code == "asset_source_init_failed"
    details = launch.error_details_json or {}
    assert details["phase"] == "resolving_assets"
    assert details["asset_phase"] == "init"
    assert "ENOENT" in (details.get("log_tail") or "")
    assert seeded.query(EvalRun).count() == 0


def test_resolve_source_mode_rebuilds_generated_assets_from_resolved_commit(
    client: TestClient,
    seeded: Session,
    monkeypatch: pytest.MonkeyPatch,
    asset_store: StubObjectStore,
) -> None:
    """Issue #488: the old load-test content must not masquerade as the current one."""

    _install_plain_repo(monkeypatch)
    install_fake_setup(monkeypatch, files_by_command=GENERATED_FILES)
    preview = load_test_preview(client)
    source = create_generated_source(client, token=preview["load_test_token"])
    scan_source(client, source["id"])

    install_fake_setup(
        monkeypatch,
        files_by_command={
            INIT_COMMAND: {
                ".claude/commands/opsx/propose.md": "# fresh propose\n",
                ".claude/commands/opsx/apply.md": "# fresh apply\n",
            }
        },
    )
    snapshot = resolve(client, source["id"], [".claude"])["snapshot"]
    assert snapshot["asset_count"] == 2
    assert snapshot["manifest"]["load_test"]["generated"] == {
        "skill": 0,
        "command": 2,
        "subagent": 0,
    }
    validation = snapshot["manifest"]["source_validation"]
    assert validation["version"] == agent_assets.SOURCE_VALIDATION_VERSION
    assert validation["resolved_commit"] == COMMIT_ONE
    assert validation["status"] == "passed"

    bundle = asset_store.bodies[f"/eval-artifacts/{snapshot['bundle_key']}"]
    document = json.loads(gzip.decompress(bundle))
    files = {item["path"]: item for item in document["files"]}
    assert base64.b64decode(files["commands/opsx/propose.md"]["content_base64"]) == (
        b"# fresh propose\n"
    )
    # The operator's default-ref load test record is not rewritten by resolve.
    stored_source = seeded.get(AgentAssetSource, source["id"])
    assert stored_source is not None
    assert len(stored_source.load_test_json["generated"]) == 4


def test_resolve_source_mode_revalidates_after_branch_move(
    client: TestClient,
    seeded: Session,
    monkeypatch: pytest.MonkeyPatch,
    asset_store: StubObjectStore,
) -> None:
    """Issue #488: a moved branch invalidates the previous commit's validation."""

    repo = _install_plain_repo(monkeypatch)
    calls = install_fake_setup(monkeypatch, files_by_command=GENERATED_FILES)
    preview = load_test_preview(client)
    source = create_generated_source(client, token=preview["load_test_token"])
    scan_source(client, source["id"])

    first = resolve(client, source["id"], [".claude"])
    calls_after_first = len(calls)
    assert first["created"] is True
    assert first["snapshot"]["manifest"]["source_validation"]["resolved_commit"] == COMMIT_ONE

    repo.commit = COMMIT_TWO
    second = resolve(client, source["id"], [".claude"])
    assert second["created"] is True
    assert second["snapshot"]["id"] != first["snapshot"]["id"]
    assert second["snapshot"]["manifest"]["source_validation"]["resolved_commit"] == COMMIT_TWO
    # install+init ran again for the new commit.
    assert len(calls) == calls_after_first + 2
    assert seeded.query(AgentAssetSnapshot).count() == 2


def test_resolve_source_mode_reports_init_incomplete_for_missing_generated_selection(
    client: TestClient,
    seeded: Session,
    monkeypatch: pytest.MonkeyPatch,
    asset_store: StubObjectStore,
) -> None:
    """An init that produces nothing only fails when the selection needs it."""

    _install_plain_repo(monkeypatch)
    install_fake_setup(monkeypatch, files_by_command=GENERATED_FILES)
    preview = load_test_preview(client)
    source = create_generated_source(client, token=preview["load_test_token"])
    scan_source(client, source["id"])

    # init succeeds but generates no assets; the Git-scanned skill still works.
    install_fake_setup(monkeypatch, files_by_command={})
    git_snapshot = resolve(client, source["id"], ["skills/plain"])["snapshot"]
    assert git_snapshot["asset_count"] == 1
    assert git_snapshot["manifest"]["load_test"]["generated"] == {
        "skill": 0,
        "command": 0,
        "subagent": 0,
    }

    response = client.post(
        "/api/v1/agent-assets/resolve",
        json={
            "source_id": source["id"],
            "paths": [".claude/commands/opsx/propose.md"],
        },
    )
    assert response.status_code == 422, response.text
    error = response.json()["detail"]["error"]
    assert error["code"] == "asset_source_init_incomplete"
    assert "init" in error["message"]
    context = error["details"]["context"]
    assert context["asset_phase"] == "init"
    assert context["missing"] == [".claude/commands/opsx/propose.md"]


def test_launch_maps_source_init_failure_to_a_launch_error(
    client: TestClient,
    seeded: Session,
    monkeypatch: pytest.MonkeyPatch,
    asset_store: StubObjectStore,
) -> None:
    """Issue #488: a broken source fails the launch, not 100 runner cases."""

    from test_eval_templates import create_template, seed_launch

    _install_plain_repo(monkeypatch)
    install_fake_setup(monkeypatch, files_by_command=GENERATED_FILES)
    preview = load_test_preview(client)
    source = create_generated_source(client, token=preview["load_test_token"])
    scan_source(client, source["id"])

    ids = seed_launch(seeded)
    template = create_template(
        client,
        ids,
        asset_source_id=source["id"],
        asset_ref="main-copy-ar",
        asset_paths=[".claude/commands/opsx/propose.md"],
    )
    install_fake_setup(
        monkeypatch,
        returncodes_by_command={INIT_COMMAND: 1},
        stderr_by_command={
            INIT_COMMAND: (
                "Error: ENOENT: no such file or directory, open "
                "'/asset-source/dist/core/templates/workflows/design.md'\n"
            )
        },
    )
    response = client.post(
        f"/api/v1/eval-templates/{template['id']}/launch",
        headers={"Idempotency-Key": "source-init-failure"},
        json={},
    )
    assert response.status_code == 422, response.text
    error = response.json()["detail"]["error"]
    assert error["code"] == "asset_source_init_failed"
    assert "init" in error["message"]
    assert "design.md" in error["message"]
    assert error["details"]["asset_phase"] == "init"
    assert seeded.query(EvalRun).count() == 0


def test_resolve_generated_asset_conflict_with_git_scan_fails_clearly(
    client: TestClient,
    seeded: Session,
    monkeypatch: pytest.MonkeyPatch,
    asset_store: StubObjectStore,
) -> None:
    _install_repo(
        monkeypatch,
        {".claude/commands/opsx/propose.md": b"# Git version\n"},
    )
    install_fake_setup(monkeypatch, files_by_command=GENERATED_FILES)
    preview = load_test_preview(client)
    source = create_generated_source(client, token=preview["load_test_token"])
    scan_source(client, source["id"])

    response = client.post(
        "/api/v1/agent-assets/resolve",
        json={
            "source_id": source["id"],
            "paths": [".claude/commands/opsx/propose.md"],
        },
    )
    assert response.status_code == 422, response.text
    error = response.json()["detail"]["error"]
    assert error["code"] == "generated_asset_conflict"
    assert error["details"]["context"]["path"] == "commands/opsx/propose.md"


def test_source_load_test_requires_configured_prerequisites(
    client: TestClient, seeded: Session, fake_git: FakeRepo
) -> None:
    source = create_source(client, name="plain-source")
    response = client.post(f"/api/v1/agent-asset-sources/{source['id']}/load-test")
    assert response.status_code == 422
    assert response.json()["detail"]["error"]["code"] == "runtime_prerequisites_required"


# ---------------------------------------------------------------------------
# Issue #493: base + overlay effective snapshots
# ---------------------------------------------------------------------------

LAYER_BASE_COMMIT = "1" * 40
LAYER_OVERLAY_COMMIT = "2" * 40


class CommitRepoClient:
    """Serve a different file tree per explicit commit, for layer tests."""

    def __init__(self, repos: dict[str, dict[str, bytes]]) -> None:
        self.repos = repos
        self.blobs = {
            f"{commit}:{path}": content
            for commit, files in repos.items()
            for path, content in files.items()
        }

    def close(self) -> None:
        return None

    def resolve_commit(self, owner: str, repo: str, ref: str) -> str:
        return ref

    def tree(self, owner: str, repo: str, commit: str) -> list[TreeEntry]:
        return [
            TreeEntry(
                path=path,
                entry_type="blob",
                sha=f"{commit}:{path}",
                size=len(content),
            )
            for path, content in self.repos[commit].items()
        ]

    def blob(self, owner: str, repo: str, sha: str) -> bytes:
        return self.blobs[sha]


def install_commit_repos(
    monkeypatch: pytest.MonkeyPatch, repos: dict[str, dict[str, bytes]]
) -> CommitRepoClient:
    client = CommitRepoClient(repos)
    monkeypatch.setattr(
        agent_assets,
        "GitHubClient",
        lambda **_kwargs: client,
    )
    return client


def _resolve_layer(
    session: Session,
    source_id: str,
    *,
    ref: str,
    paths: list[str],
) -> AgentAssetSnapshot:
    snapshot, _assets, _created = agent_assets.resolve_assets(
        session,
        source_id=source_id,
        requested_ref=ref,
        paths=paths,
        runtime_key="claude-code",
        created_by="tester",
        settings=get_settings(),
    )
    return snapshot


def _layer_sources(client: TestClient) -> tuple[dict, dict]:
    base = create_source(
        client,
        name="layer-base",
        repo_url="https://github.com/acme/base-assets",
    )
    overlay = create_source(
        client,
        name="layer-overlay",
        repo_url="https://github.com/acme/overlay-assets",
    )
    return base, overlay


def _layer_repos() -> dict[str, dict[str, bytes]]:
    base = {
        "skills/base-only/SKILL.md": b"---\nname: base-only\n---\n# base\n",
        "skills/shared/SKILL.md": b"---\nname: shared\n---\n# base shared\n",
        "skills/shared/old.md": b"base old\n",
        ".claude/agents/reviewer.md": (
            b"---\nname: reviewer\ndescription: Base reviewer\n---\n# base reviewer\n"
        ),
        ".claude/commands/ship.md": b"# base ship\n",
    }
    overlay = {
        "skills/shared/SKILL.md": b"---\nname: shared\n---\n# overlay shared\n",
        "skills/shared/new.md": b"overlay new\n",
        "skills/overlay-only/SKILL.md": b"---\nname: overlay-only\n---\n# overlay\n",
        # Same frontmatter name at a different filename: identity, not path,
        # decides that this replaces the base reviewer.
        ".claude/agents/reviewer-v2.md": (
            b"---\nname: reviewer\ndescription: Overlay reviewer\n---\n# overlay reviewer\n"
        ),
        ".claude/commands/ship.md": b"# overlay ship\n",
    }
    return {LAYER_BASE_COMMIT: base, LAYER_OVERLAY_COMMIT: overlay}


def test_merge_layers_overlays_by_identity_and_keeps_provenance(
    client: TestClient,
    seeded: Session,
    monkeypatch: pytest.MonkeyPatch,
    asset_store: StubObjectStore,
) -> None:
    install_commit_repos(monkeypatch, _layer_repos())
    base_source, overlay_source = _layer_sources(client)
    base = _resolve_layer(
        seeded,
        base_source["id"],
        ref=LAYER_BASE_COMMIT,
        paths=["skills", ".claude"],
    )
    overlay = _resolve_layer(
        seeded,
        overlay_source["id"],
        ref=LAYER_OVERLAY_COMMIT,
        paths=["skills", ".claude"],
    )

    effective, assets, created = agent_assets.merge_asset_layers(
        seeded,
        base_snapshot_id=base.id,
        overlay_snapshot_id=overlay.id,
        runtime_key="claude-code",
        created_by="tester",
        settings=get_settings(),
    )
    assert created is True
    manifest = effective.manifest_json
    assert manifest["source_mode"] is False
    assert manifest["asset_layers"]["base"]["asset_snapshot_id"] == base.id
    assert manifest["asset_layers"]["overlay"]["asset_snapshot_id"] == overlay.id

    by_name = {asset.name: asset for asset in assets}
    # The overlay's shared skill replaces the base directory wholesale: the
    # base-only extra file must not survive.
    shared = by_name["shared"]
    shared_paths = {item["path"] for item in shared.metadata_json["files"]}
    assert "skills/shared/SKILL.md" in shared_paths
    assert "skills/shared/new.md" in shared_paths
    assert "skills/shared/old.md" not in shared_paths
    assert shared.metadata_json["layer"] == "overlay"
    assert shared.metadata_json["source_id"] == overlay_source["id"]
    assert shared.metadata_json["resolved_commit"] == LAYER_OVERLAY_COMMIT
    # Base-only assets remain, and the overlay-only skill is added.
    assert "base-only" in by_name
    assert "overlay-only" in by_name
    # Subagent identity is frontmatter name: the overlay file replaces the
    # base reviewer even though its filename differs.
    reviewer = by_name["reviewer-v2"]
    reviewer_files = {item["path"] for item in reviewer.metadata_json["files"]}
    assert reviewer_files == {"agents/reviewer-v2.md"}
    assert reviewer.metadata_json["layer"] == "overlay"
    # Command overlay wins at the same destination.
    ship = by_name["ship"]
    assert {item["path"] for item in ship.metadata_json["files"]} == {"commands/ship.md"}
    assert ship.metadata_json["layer"] == "overlay"

    bundle = asset_store.bodies[f"/eval-artifacts/{effective.bundle_key}"]
    document = json.loads(gzip.decompress(bundle))
    files = {item["path"] for item in document["files"]}
    assert "skills/shared/old.md" not in files
    assert "skills/shared/new.md" in files
    assert "agents/reviewer.md" not in files
    assert "agents/reviewer-v2.md" in files

    # A second merge with the same layers is cached: no duplicate snapshot.
    again, _same_assets, created_again = agent_assets.merge_asset_layers(
        seeded,
        base_snapshot_id=base.id,
        overlay_snapshot_id=overlay.id,
        runtime_key="claude-code",
        created_by="tester",
        settings=get_settings(),
    )
    assert created_again is False
    assert again.id == effective.id


def test_merge_layers_rejects_duplicate_agent_names_within_one_layer(
    client: TestClient,
    seeded: Session,
    monkeypatch: pytest.MonkeyPatch,
    asset_store: StubObjectStore,
) -> None:
    base = {
        "skills/only/SKILL.md": b"---\nname: only\n---\n# only\n",
    }
    overlay = {
        "skills/only/SKILL.md": b"---\nname: only\n---\n# overlay\n",
        ".claude/agents/reviewer-a.md": b"---\nname: reviewer\n---\n# a\n",
        ".claude/agents/reviewer-b.md": b"---\nname: reviewer\n---\n# b\n",
    }
    install_commit_repos(
        monkeypatch, {LAYER_BASE_COMMIT: base, LAYER_OVERLAY_COMMIT: overlay}
    )
    base_source, overlay_source = _layer_sources(client)
    base_snapshot = _resolve_layer(
        seeded, base_source["id"], ref=LAYER_BASE_COMMIT, paths=["skills"]
    )
    overlay_snapshot = _resolve_layer(
        seeded,
        overlay_source["id"],
        ref=LAYER_OVERLAY_COMMIT,
        paths=["skills", ".claude"],
    )

    with pytest.raises(agent_assets.AgentAssetError) as error:
        agent_assets.merge_asset_layers(
            seeded,
            base_snapshot_id=base_snapshot.id,
            overlay_snapshot_id=overlay_snapshot.id,
            runtime_key="claude-code",
            created_by="tester",
            settings=get_settings(),
        )
    assert error.value.code == "asset_layer_merge_conflict"
    assert error.value.details["layer"] == "overlay"
    assert error.value.details["asset_type"] == "subagent"
    assert error.value.details["identity"] == "reviewer"


def test_source_validation_cache_is_shared_across_asset_paths(
    client: TestClient,
    seeded: Session,
    monkeypatch: pytest.MonkeyPatch,
    asset_store: StubObjectStore,
) -> None:
    """Issue #493: validation is keyed by source/commit/commands, not paths."""

    _install_plain_repo(monkeypatch)
    calls = install_fake_setup(monkeypatch, files_by_command=GENERATED_FILES)
    preview = load_test_preview(client)
    source = create_generated_source(client, token=preview["load_test_token"])
    calls.clear()

    first = resolve(client, source["id"], ["skills/plain"])
    assert first["created"] is True
    assert [call["command"] for call in calls] == [INSTALL_COMMAND, INIT_COMMAND]

    # A different selection over the same source + commit + commands must not
    # rebuild the source; it only freezes a new selection from the cached
    # validation result.
    second = resolve(
        client,
        source["id"],
        [".claude/commands/opsx/apply.md"],
        requested_ref="release-copy",
    )
    assert second["created"] is True
    assert second["snapshot"]["id"] != first["snapshot"]["id"]
    assert [call["command"] for call in calls] == [INSTALL_COMMAND, INIT_COMMAND]
    assert second["snapshot"]["manifest"]["source_validation"]["status"] == "passed"
    # A cache hit must not freeze the display ref from the first launch.
    assert (
        second["snapshot"]["manifest"]["load_test"]["requested_ref"]
        == "release-copy"
    )
