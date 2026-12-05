"""Agent asset source scanning, immutable snapshots and OSS bundles (M5-01).

The flow is deliberately two-phase:

1. ``scan_repository`` reads a Git tree and identifies Skill directories
   (``SKILL.md``), Command and Subagent files without executing anything.
2. ``resolve_assets`` freezes the selected assets into a deterministic gzip
   JSON bundle in OSS, records per-file digests and returns an immutable
   snapshot row. Re-resolving the same commit + selection returns the existing
   snapshot (idempotent), so repeated Prepare calls never create a new version.

The eval run stores the snapshot metadata (commit, tree digest, bundle key and
asset list), never a branch name, so moving the branch after launch cannot
change a running evaluation.
"""

from __future__ import annotations

import base64
import copy
import gzip
import hashlib
import io
import json
import os
import re
import secrets
import shutil
import signal
import subprocess
import tarfile
import tempfile
import threading
import time
from dataclasses import dataclass, field
from datetime import UTC, datetime
from pathlib import Path, PurePosixPath
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from ..config import Settings, get_settings
from ..defaults import DEFAULT_PROJECT_ID, DEFAULT_TENANT_ID
from ..models import AgentAsset, AgentAssetSnapshot, AgentAssetSource, Credential, new_id
from ..runtimes.base import AssetSnapshot
from ..runtimes.claude_code import ClaudeCodeAdapter, get_runtime_adapter
from ..secrets import SecretBoxError, get_secret_box, mask_secret
from .asset_artifacts import (
    RuntimeArtifactError,
    cache_runtime_artifacts_from_command,
    extract_artifact_urls,
    presign_cached_artifacts,
    presign_runtime_artifacts,
)
from .git_client import GitHubClient, TreeEntry, parse_repo_url
from .object_store import ObjectStore, ObjectStoreError

ASSET_BUNDLE_SCHEMA = "1.0"
MAX_ASSET_FILES = 256
MAX_ASSET_BYTES = 8 * 1024 * 1024
MAX_SCAN_UNCLASSIFIED = 200
SUPPORTED_RUNTIMES = ("claude-code",)

# M8-10: runtime prerequisites are administrator-configured shell commands.
# The load test executes them only in a fresh temporary HOME and keeps a
# bounded log/asset footprint so a runaway CLI cannot grow the database.
LOAD_TEST_TIMEOUT_SECONDS = 600
LOAD_TEST_TOKEN_TTL_SECONDS = 600
# M8-22: CLI-generated sources are built from the asset repository itself. The
# platform fetches the resolved commit once as a tarball, so the runner only
# downloads a short-lived presigned URL and never receives a Git credential.
MAX_SOURCE_ARCHIVE_BYTES = 128 * 1024 * 1024
MAX_SOURCE_ARCHIVE_ENTRIES = 50_000
MAX_SOURCE_EXTRACT_BYTES = 512 * 1024 * 1024
MAX_RUNTIME_COMMAND_LENGTH = 2000
MAX_RUNTIME_LABEL_LENGTH = 100
MAX_LOAD_TEST_LOG_TAIL = 20_000
# Issue #488: resolving a CLI-generated source re-runs install+init at the
# resolved commit. Bump the version whenever those validation semantics change:
# it is part of both resolve digests, so older snapshots and request-cache
# entries are re-resolved exactly once instead of being reused as if they had
# been validated at the current commit.
SOURCE_VALIDATION_VERSION = 1
# Issue #488: install+init each get 240s, so the worst case (480s) stays below
# the 600s launch timeout and a slow source surfaces the phase-aware validation
# error instead of a generic launch_timeout.
SOURCE_VALIDATION_TIMEOUT_SECONDS = 240
MAX_SOURCE_VALIDATION_LOG_CHARS = 2000
RUNTIME_PREREQUISITE_KEYS = ("install_command", "init_command", "runtime")
DEFAULT_SHELL_PATH = "/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"

# Preview tokens are intentionally process-local: they only bridge the add
# wizard's "test" click to the following create request. A multi-replica API
# may miss the cache on another instance, which falls back to requires_setup
# instead of trusting client-provided generated assets.
_LOAD_TEST_CACHE: dict[str, tuple[float, dict[str, Any]]] = {}
_LOAD_TEST_CACHE_LOCK = threading.Lock()

# Issue #493: resolve-time validation is keyed by source + commit + commands,
# not by the requested asset paths. A different launch selection over the same
# source/commit therefore reuses one install/init result instead of rebuilding.
# The cache is process-local: it removes duplicate work within an API worker,
# while the immutable snapshot request cache covers repeated identical
# selections. A failed validation is never cached, so the next resolve retries.
_SOURCE_VALIDATION_CACHE: dict[str, tuple[float, dict[str, Any]]] = {}
_SOURCE_VALIDATION_LOCKS: dict[str, threading.Lock] = {}
_SOURCE_VALIDATION_CACHE_LOCK = threading.Lock()
_SOURCE_VALIDATION_CACHE_TTL_SECONDS = 1800
_SOURCE_VALIDATION_CACHE_MAX_ENTRIES = 16



class AgentAssetError(Exception):
    """Stable asset-domain error surfaced as the shared API error envelope."""

    def __init__(
        self,
        code: str,
        message: str,
        *,
        status: int = 422,
        field: str | None = None,
        details: dict[str, Any] | None = None,
    ) -> None:
        self.code = code
        self.status = status
        self.field = field
        self.details = details or {}
        super().__init__(message)


@dataclass(frozen=True)
class ScannedAsset:
    path: str
    asset_type: str
    name: str
    content_digest: str
    metadata: dict[str, Any] = field(default_factory=dict)

    def as_dict(self) -> dict[str, Any]:
        return {
            "path": self.path,
            "asset_type": self.asset_type,
            "name": self.name,
            "content_digest": self.content_digest,
            "metadata": self.metadata,
        }


@dataclass(frozen=True)
class ScanResult:
    requested_ref: str
    resolved_commit: str
    assets: tuple[ScannedAsset, ...]
    unclassified: tuple[dict[str, Any], ...]
    warnings: tuple[str, ...]
    tree_entries: tuple[TreeEntry, ...] = ()
    blob_cache: dict[str, bytes] = field(default_factory=dict)

    def as_dict(self) -> dict[str, Any]:
        counts = asset_counts(self.assets)
        return {
            "resolved_commit": self.resolved_commit,
            "assets": [asset.as_dict() for asset in self.assets],
            "unclassified": list(self.unclassified),
            "counts": counts,
            "warnings": list(self.warnings),
        }


def _digest(data: bytes) -> str:
    return "sha256:" + hashlib.sha256(data).hexdigest()


def _normalize_paths(paths: list[str] | None) -> list[str]:
    cleaned: list[str] = []
    seen: set[str] = set()
    for raw in paths or []:
        value = str(raw or "").strip().strip("/")
        # "." explicitly means the repository root; the empty list already
        # means "scan everything", so normalize it rather than scope to "./".
        if not value or value == ".":
            continue
        candidate = PurePosixPath(value)
        if candidate.is_absolute() or any(part in ("", ".", "..") for part in candidate.parts):
            raise AgentAssetError("scan_path_invalid", f"扫描路径无效：{raw}", field="scan_paths")
        normalized = str(candidate)
        if normalized not in seen:
            seen.add(normalized)
            cleaned.append(normalized)
    return cleaned


def _in_scope(path: str, scan_paths: list[str]) -> bool:
    if not scan_paths:
        return True
    return any(path == prefix or path.startswith(prefix + "/") for prefix in scan_paths)


def _under_any(path: str, directories: set[str]) -> bool:
    return any(path.startswith(directory + "/") for directory in directories)


def _frontmatter(text: str) -> dict[str, str]:
    if not text.startswith("---"):
        return {}
    lines = text.splitlines()
    if not lines or lines[0].strip() != "---":
        return {}
    values: dict[str, str] = {}
    for line in lines[1:]:
        if line.strip() == "---":
            break
        if ":" not in line:
            continue
        key, _, value = line.partition(":")
        normalized = key.strip()
        if normalized in ("name", "description", "compatibility"):
            values[normalized] = value.strip().strip("\"'")
    return values


def _decode_text(content: bytes) -> str:
    return content.decode("utf-8", errors="replace")


_REQUIRES_CLI = re.compile(r"requires?\s+([A-Za-z0-9_.-]+)\s+cli\b", re.IGNORECASE)


def _runtime_prerequisites(*, path: str, front: dict[str, str], content: str) -> list[str]:
    """Return the CLI dependencies an asset declares or clearly references.

    The SKILL.md frontmatter is the authoritative source: an OpenSpec skill
    carries ``compatibility: Requires openspec CLI.``. Content/path keywords
    are the fallback for repositories that omit that field (for example the
    generated ``opsx/*`` commands). No prerequisites are invented when the
    manifest says nothing and the body does not mention a known CLI.
    """

    found: list[str] = []
    match = _REQUIRES_CLI.search(front.get("compatibility", ""))
    if match:
        found.append(f"{match.group(1)} CLI")
    lowered = f"{path}\n{content}".lower()
    if "openspec" in lowered and "openspec CLI" not in found:
        found.append("openspec CLI")
    return found


def _scan_status(assets: tuple[ScannedAsset, ...] | list[ScannedAsset]) -> str:
    """Map scanned assets onto the persisted source status.

    ``requires_setup`` means the assets exist but need runtime preparation
    (CLI and/or generated commands); an empty scan also stays
    ``requires_setup`` so the operator has to act instead of seeing a ready
    source with no assets.
    """

    if not assets:
        return "requires_setup"
    return "requires_setup" if any(asset.metadata.get("prerequisites") for asset in assets) else "ready"


def normalize_runtime_prerequisites(
    value: dict[str, Any] | None, *, field: str = "runtime_prerequisites"
) -> dict[str, str]:
    """Validate the optional runtime-prerequisite commands without semantics.

    The platform never interprets these strings; it only requires a non-empty
    install and init command pair so the load test can run them safely.
    """

    if value is None or value == {}:
        return {}
    if not isinstance(value, dict):
        raise AgentAssetError(
            "runtime_prerequisites_invalid", "运行时前置必须是对象", field=field
        )
    unknown = sorted(set(value) - set(RUNTIME_PREREQUISITE_KEYS))
    if unknown:
        raise AgentAssetError(
            "runtime_prerequisites_invalid",
            "运行时前置包含不支持的字段：" + ", ".join(unknown),
            field=field,
        )
    normalized: dict[str, str] = {}
    limits = {
        "install_command": MAX_RUNTIME_COMMAND_LENGTH,
        "init_command": MAX_RUNTIME_COMMAND_LENGTH,
        "runtime": MAX_RUNTIME_LABEL_LENGTH,
    }
    for key in RUNTIME_PREREQUISITE_KEYS:
        raw = value.get(key)
        if raw is None:
            continue
        if not isinstance(raw, str):
            raise AgentAssetError(
                "runtime_prerequisites_invalid", f"运行时前置 {key} 必须是字符串", field=field
            )
        text = raw.strip()
        if not text:
            raise AgentAssetError(
                "runtime_prerequisites_invalid", f"运行时前置 {key} 不能为空", field=field
            )
        if len(text) > limits[key]:
            raise AgentAssetError(
                "runtime_prerequisites_invalid",
                f"运行时前置 {key} 超过 {limits[key]} 个字符",
                field=field,
            )
        normalized[key] = text
    if not normalized:
        return {}
    if "install_command" not in normalized or "init_command" not in normalized:
        raise AgentAssetError(
            "runtime_prerequisites_incomplete",
            "运行时前置需要同时提供安装命令与初始化命令",
            field=field,
        )
    return normalized


def _has_prerequisites(source: AgentAssetSource) -> bool:
    return bool(source.runtime_prerequisites_json or {})


def _load_test_passed(source: AgentAssetSource) -> bool:
    return (source.load_test_json or {}).get("status") == "passed"


def _source_status(
    source: AgentAssetSource, assets: tuple[ScannedAsset, ...] | list[ScannedAsset]
) -> str:
    """A source with configured prerequisites is only ready after a pass."""

    if _has_prerequisites(source):
        return "ready" if _load_test_passed(source) else "requires_setup"
    if _load_test_passed(source):
        return "ready"
    return _scan_status(assets)



_RUNTIME_DIRS = (".claude", ".agents", ".codex", ".opencode", ".pi")


def _runtime_asset(path: str) -> tuple[str, str] | None:
    """Return ``(asset_type, runtime_path)`` for native runtime layouts only.

    A random ``src/commands`` folder is not a Claude Code command directory;
    unknown layouts stay unclassified so the operator must choose a type
    explicitly (design 02 §3.2 / 07 §4.1).
    """

    if not path.endswith(".md"):
        return None
    parts = PurePosixPath(path).parts
    for index in range(len(parts) - 2):
        if parts[index] in _RUNTIME_DIRS and parts[index + 1] in ("commands", "agents"):
            kind = "command" if parts[index + 1] == "commands" else "subagent"
            rest = parts[index + 2 :]
            if not rest:
                return None
            return kind, f"{parts[index + 1]}/" + "/".join(rest)
    if len(parts) >= 2 and parts[0] in ("commands", "agents"):
        kind = "command" if parts[0] == "commands" else "subagent"
        return kind, f"{parts[0]}/" + "/".join(parts[1:])
    return None


def _command_runtime_path(path: str) -> str:
    parts = PurePosixPath(path).parts
    if "commands" in parts[:-1]:
        index = parts.index("commands")
        return "commands/" + "/".join(parts[index + 1 :])
    return "commands/" + parts[-1]


def _subagent_runtime_path(path: str) -> str:
    return "agents/" + PurePosixPath(path).name


def _skill_name_from_path(path: str) -> str:
    return PurePosixPath(path).name


def asset_counts(assets: tuple[ScannedAsset, ...] | list[ScannedAsset]) -> dict[str, int]:
    counts = {"skill": 0, "command": 0, "subagent": 0}
    for asset in assets:
        if asset.asset_type in counts:
            counts[asset.asset_type] += 1
    return counts


# ---------------------------------------------------------------------------
# M8-10: isolated CLI load test and generated-asset scanning
# ---------------------------------------------------------------------------


def _decode_command_output(data: bytes | str | None) -> str:
    """Decode CLI output without ever failing the request.

    A CLI may print arbitrary bytes (progress bars, binary notices, a partially
    written multibyte character). ``subprocess`` in text mode decodes strictly
    with the locale codec and raises ``UnicodeDecodeError``; that is not a
    load-test outcome but a 500. Decode as UTF-8 with replacement instead.
    """

    if data is None:
        return ""
    if isinstance(data, str):
        return data
    return data.decode("utf-8", errors="replace")


def _kill_process_group(process: subprocess.Popen[bytes]) -> None:
    """Kill the shell and everything it spawned (npm spawns grandchildren)."""

    try:
        os.killpg(os.getpgid(process.pid), signal.SIGKILL)
    except (ProcessLookupError, PermissionError):
        try:
            process.kill()
        except ProcessLookupError:
            pass


def run_setup_command(
    command: str, *, cwd: str, env: dict[str, str], timeout: int
) -> subprocess.CompletedProcess[str]:
    """Execute one administrator-configured prerequisite command.

    Kept as a tiny module-level helper so tests can replace the shell without
    invoking npm/network access. Production always uses a login shell in the
    isolated temporary HOME, started in its own session so a timeout can kill
    the whole process tree instead of orphan child processes holding pipes.

    Output is captured as bytes and decoded with ``errors="replace"`` so no CLI
    output can turn into an unhandled ``UnicodeDecodeError``.
    """

    process = subprocess.Popen(
        ["/bin/sh", "-lc", command],
        cwd=cwd,
        env=env,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        start_new_session=True,
    )
    try:
        stdout, stderr = process.communicate(timeout=timeout)
    except subprocess.TimeoutExpired:
        _kill_process_group(process)
        # Reap the shell after SIGKILL; a descendant that escaped the group can
        # still hold the pipes, so this second wait is bounded.
        try:
            stdout, stderr = process.communicate(timeout=5)
        except subprocess.TimeoutExpired:
            stdout, stderr = b"", b""
        raise subprocess.TimeoutExpired(
            command, timeout, output=stdout, stderr=stderr
        ) from None
    return subprocess.CompletedProcess(
        args=command,
        returncode=process.returncode,
        stdout=_decode_command_output(stdout),
        stderr=_decode_command_output(stderr),
    )


def _log_tail(chunks: list[str]) -> str:
    text = "\n".join(chunk for chunk in chunks if chunk).strip()
    return text[-MAX_LOAD_TEST_LOG_TAIL:]


def _append_command_log(
    chunks: list[str],
    phase: str,
    command: str,
    output: str,
    *,
    include_command: bool = True,
) -> None:
    # Resolve-time validation hides the command text: the admin-only load-test
    # endpoints keep it, but a launch error must not echo the install command.
    header = f"$ {phase}: {command}" if include_command else f"$ {phase}:"
    body = (output or "").strip()
    if body:
        chunks.append(f"{header}\n{body}")
    else:
        chunks.append(header)


def _load_test_budget() -> dict[str, int]:
    return {"files": 0, "bytes": 0}


def _read_generated_file(path: Path, root: Path, budget: dict[str, int]) -> dict[str, Any]:
    resolved = path.resolve()
    try:
        resolved.relative_to(root.resolve())
    except ValueError as error:
        raise AgentAssetError(
            "generated_asset_invalid", f"生成的资产路径越界：{path}", status=422
        ) from error
    if path.is_symlink() or not path.is_file():
        raise AgentAssetError(
            "generated_asset_invalid", f"生成的资产不是普通文件：{path}", status=422
        )
    size = path.stat().st_size
    budget["files"] += 1
    budget["bytes"] += size
    if budget["files"] > MAX_ASSET_FILES or budget["bytes"] > MAX_ASSET_BYTES:
        raise AgentAssetError(
            "generated_assets_too_large",
            f"生成的资产超过上限（{MAX_ASSET_FILES} 个文件 / {MAX_ASSET_BYTES} 字节）",
            status=422,
        )
    data = path.read_bytes()
    return {
        "path": resolved.relative_to(root.resolve()).as_posix(),
        "content": _decode_text(data),
        "sha256": _digest(data),
        "size": len(data),
        "mode": "100644",
    }


def _walk_generated_files(
    directory: Path, root: Path, budget: dict[str, int], *, suffix: str | None = None
) -> list[dict[str, Any]]:
    """Read regular files under ``directory``; symlinks are never followed."""

    if not directory.is_dir() or directory.is_symlink():
        return []
    files: list[dict[str, Any]] = []
    for current, dirnames, filenames in os.walk(directory, followlinks=False):
        current_path = Path(current)
        dirnames[:] = sorted(
            name for name in dirnames if not (current_path / name).is_symlink()
        )
        for name in sorted(filenames):
            path = current_path / name
            if path.is_symlink() or (suffix is not None and path.suffix != suffix):
                continue
            files.append(_read_generated_file(path, root, budget))
    return files


def _generated_asset(
    *,
    asset_type: str,
    name: str,
    path: str,
    content: str,
    files: list[dict[str, Any]],
) -> dict[str, Any]:
    return {
        "asset_type": asset_type,
        "name": name,
        "path": path,
        "content": content,
        "files": files,
    }


def _scan_generated_assets(root: Path) -> list[dict[str, Any]]:
    """Find the ``.claude`` assets an install/init command generated.

    Skills own every file under ``.claude/skills/<name>/``; commands are
    recursive Markdown files; subagents are top-level Markdown files. Output is
    deterministic and bounded, and stays in the source's stored load-test JSON.
    """

    budget = _load_test_budget()
    generated: list[dict[str, Any]] = []
    claude = root / ".claude"

    skills_root = claude / "skills"
    if skills_root.is_dir() and not skills_root.is_symlink():
        for skill_dir in sorted(
            path
            for path in skills_root.iterdir()
            if path.is_dir() and not path.is_symlink()
        ):
            manifest = skill_dir / "SKILL.md"
            if not manifest.is_file() or manifest.is_symlink():
                continue
            files = _walk_generated_files(skill_dir, root, budget)
            manifest_file = next(
                (item for item in files if item["path"] == manifest.relative_to(root).as_posix()),
                None,
            )
            if manifest_file is None:
                continue
            generated.append(
                _generated_asset(
                    asset_type="skill",
                    name=skill_dir.name,
                    path=manifest.relative_to(root).parent.as_posix(),
                    content=manifest_file["content"],
                    files=files,
                )
            )

    commands_root = claude / "commands"
    for item in _walk_generated_files(commands_root, root, budget, suffix=".md"):
        relative = PurePosixPath(item["path"]).relative_to(".claude/commands")
        name = str(relative.with_suffix(""))
        generated.append(
            _generated_asset(
                asset_type="command",
                name=name,
                path=item["path"],
                content=item["content"],
                files=[item],
            )
        )

    agents_root = claude / "agents"
    if agents_root.is_dir() and not agents_root.is_symlink():
        for path in sorted(agents_root.iterdir()):
            if path.suffix != ".md" or path.is_symlink() or not path.is_file():
                continue
            item = _read_generated_file(path, root, budget)
            generated.append(
                _generated_asset(
                    asset_type="subagent",
                    name=path.stem,
                    path=item["path"],
                    content=item["content"],
                    files=[item],
                )
            )

    return sorted(generated, key=lambda item: (item["asset_type"], item["path"]))


def _load_test_counts(generated: list[dict[str, Any]]) -> dict[str, int]:
    counts = {"skill": 0, "command": 0, "subagent": 0}
    for item in generated:
        asset_type = item.get("asset_type")
        if asset_type in counts:
            counts[asset_type] += 1
    return counts


def load_test_view(result: dict[str, Any]) -> dict[str, Any]:
    """The API-facing result: counts and paths, never generated file bodies."""

    if not result:
        return {}
    generated = result.get("generated") or []
    if isinstance(generated, dict):
        counts = {key: int(generated.get(key) or 0) for key in ("skill", "command", "subagent")}
        assets: list[dict[str, Any]] = []
    else:
        counts = _load_test_counts(generated)
        assets = [
            {
                "asset_type": item.get("asset_type"),
                "name": item.get("name"),
                "path": item.get("path"),
            }
            for item in sorted(
                generated, key=lambda entry: (entry.get("asset_type", ""), entry.get("path", ""))
            )
        ]
    view: dict[str, Any] = {
        "status": result.get("status"),
        "duration_seconds": result.get("duration_seconds"),
        "ran_at": result.get("ran_at"),
        "install_command": result.get("install_command"),
        "init_command": result.get("init_command"),
        "generated": counts,
        "assets": assets,
        "log_tail": result.get("log_tail") or "",
    }
    if result.get("runtime"):
        view["runtime"] = result["runtime"]
    for key in ("repo_url", "requested_ref", "resolved_commit"):
        if result.get(key):
            view[key] = result[key]
    if result.get("error"):
        view["error"] = result["error"]
    return view


def runtime_setup_view(manifest: dict[str, Any] | None) -> dict[str, str]:
    """The frozen install/init commands a runner must execute before the run.

    Only the snapshot manifest is consulted: a later edit of the source's
    prerequisites cannot change what a frozen asset snapshot requires. The
    load-test result is the fallback for snapshots written before the
    prerequisites were mirrored into the manifest.
    """

    manifest = manifest or {}
    prerequisites = manifest.get("runtime_prerequisites") or {}
    load_test = manifest.get("load_test") or {}
    install_command = str(
        prerequisites.get("install_command") or load_test.get("install_command") or ""
    ).strip()
    init_command = str(
        prerequisites.get("init_command") or load_test.get("init_command") or ""
    ).strip()
    if not install_command or not init_command:
        return {}
    return {
        "install_command": install_command,
        "init_command": init_command,
    }


def extract_source_archive(data: bytes, destination: Path | str) -> Path:
    """Extract a GitHub commit tarball safely and return the repository root.

    M8-22: the platform downloads the asset repository at the resolved commit
    instead of asking the runner to clone it. GitHub tarballs wrap every entry
    in one ``<owner>-<repo>-<sha>/`` directory; stripping that wrapper is the
    equivalent of a checkout. The standard ``data`` filter rejects absolute
    paths, traversal and devices, so administrator-configured repositories
    cannot escape the temporary directory.
    """

    destination = Path(destination)
    destination.mkdir(parents=True, exist_ok=True)
    try:
        with tarfile.open(fileobj=io.BytesIO(data), mode="r:gz") as archive:
            members = archive.getmembers()
            if len(members) > MAX_SOURCE_ARCHIVE_ENTRIES:
                raise AgentAssetError(
                    "source_archive_too_large",
                    f"源码包条目 {len(members)} 超过上限 {MAX_SOURCE_ARCHIVE_ENTRIES}",
                )
            declared_bytes = sum(
                member.size for member in members if member.isfile()
            )
            if declared_bytes > MAX_SOURCE_EXTRACT_BYTES:
                raise AgentAssetError(
                    "source_archive_too_large",
                    f"源码包解压后大小 {declared_bytes} 超过上限 {MAX_SOURCE_EXTRACT_BYTES}",
                )
            for member in members:
                name = member.name.replace("\\", "/")
                while name.startswith("./"):
                    name = name[2:]
                if not name or name == ".":
                    continue
                candidate = PurePosixPath(name)
                if candidate.is_absolute() or any(
                    part in ("", ".", "..") for part in candidate.parts
                ):
                    raise AgentAssetError(
                        "source_archive_invalid", f"源码包路径非法：{member.name}"
                    )
            archive.extractall(destination, filter="data")
    except AgentAssetError:
        raise
    except (tarfile.TarError, OSError, ValueError) as error:
        raise AgentAssetError(
            "source_archive_invalid", f"源码包解压失败：{error}"
        ) from error
    roots = [path for path in destination.iterdir()]
    if len(roots) == 1 and roots[0].is_dir() and not roots[0].is_symlink():
        return roots[0]
    return destination


def _execute_load_test(
    prerequisites: dict[str, str],
    *,
    source_dir: Path | None = None,
    runner=None,
    timeout: int = LOAD_TEST_TIMEOUT_SECONDS,
    require_generated: bool = True,
    include_command: bool = True,
) -> tuple[dict[str, Any], bool]:
    """Run install then init in a temp HOME and scan the generated assets.

    M8-22: CLI-generated sources are validated inside a checkout of the asset
    repository, because a source-build install command (``npm ci && npm run
    build``) only works there. ``source_dir`` is that checkout; the caller
    keeps it alive for the duration of the call. When omitted the old isolated
    empty directory is used (internal callers only).

    Returns ``(stored_result, infrastructure_error)``. A non-zero exit or an
    empty generated tree is a normal failed test; a timeout/OSError is an
    infrastructure error surfaced as source.status=error.

    ``require_generated=False`` is used by resolve-time validation (#488): an
    init command may legitimately generate nothing when the launch only selects
    Git-scanned assets. The caller then reports the missing generated selection
    itself, so a source that only fails because nobody asked for generated
    assets is not rejected.

    SECURITY: this is process-level isolation, not a sandbox. The commands
    are administrator-configured and run as the API worker user with the host
    filesystem and network visible; only HOME/TMPDIR state is disposable.
    Do not expose this endpoint to untrusted roles.
    """

    runner = runner or run_setup_command
    started = time.monotonic()
    chunks: list[str] = []
    generated: list[dict[str, Any]] = []
    status = "passed"
    error: str | None = None
    infrastructure_error = False
    install_command = prerequisites["install_command"]
    init_command = prerequisites["init_command"]

    with tempfile.TemporaryDirectory(prefix="agent-asset-load-test-") as workdir:
        # HOME stays disposable and separate from the checkout so a CLI
        # installed under $HOME cannot pollute the repository being validated.
        cwd = str(source_dir) if source_dir is not None else workdir
        env = {
            "HOME": workdir,
            "PATH": os.environ.get("PATH") or DEFAULT_SHELL_PATH,
        }
        for phase, command in (("install", install_command), ("init", init_command)):
            header = f"$ {phase}: {command}" if include_command else f"$ {phase}:"
            try:
                completed = runner(
                    command,
                    cwd=cwd,
                    env=env,
                    timeout=timeout,
                )
            except subprocess.TimeoutExpired:
                status = "failed"
                error = "load_test_timeout"
                infrastructure_error = True
                chunks.append(f"{header}\n超时（{timeout}s）")
                break
            except (OSError, subprocess.SubprocessError) as exc:
                status = "failed"
                error = "load_test_execution_failed"
                infrastructure_error = True
                chunks.append(f"{header}\n执行失败：{exc}")
                break
            output = "\n".join(
                part.strip()
                for part in (
                    getattr(completed, "stdout", ""),
                    getattr(completed, "stderr", ""),
                )
                if part and part.strip()
            )
            _append_command_log(
                chunks, phase, command, output, include_command=include_command
            )
            if int(getattr(completed, "returncode", 1)) != 0:
                status = "failed"
                error = f"{phase}_command_failed"
                break

        if status == "passed":
            try:
                generated = _scan_generated_assets(Path(cwd))
            except AgentAssetError as exc:
                status = "failed"
                error = exc.code
                chunks.append(f"$ scan\n{exc}")
            else:
                if not generated:
                    if require_generated:
                        status = "failed"
                        error = "no_generated_assets"
                        chunks.append("$ scan\n命令执行成功，但未发现生成的 Skill/Command/Subagent")

    result: dict[str, Any] = {
        "status": status,
        "duration_seconds": round(time.monotonic() - started, 3),
        "ran_at": datetime.now(UTC).isoformat(timespec="seconds"),
        "install_command": install_command,
        "init_command": init_command,
        "generated": generated,
        "log_tail": _log_tail(chunks),
    }
    if prerequisites.get("runtime"):
        result["runtime"] = prerequisites["runtime"]
    if error:
        result["error"] = error
    return result, infrastructure_error


def _load_test_fingerprint(
    repo_url: str,
    requested_ref: str,
    scan_paths: list[str],
    prerequisites: dict[str, str],
) -> str:
    payload = json.dumps(
        {
            "repo_url": repo_url,
            "requested_ref": requested_ref,
            "scan_paths": scan_paths,
            "runtime_prerequisites": prerequisites,
        },
        ensure_ascii=False,
        sort_keys=True,
        separators=(",", ":"),
    )
    return "sha256:" + hashlib.sha256(payload.encode("utf-8")).hexdigest()


def _cache_load_test_result(token: str, fingerprint: str, result: dict[str, Any]) -> None:
    now = time.monotonic()
    with _LOAD_TEST_CACHE_LOCK:
        for key, (expires_at, _entry) in list(_LOAD_TEST_CACHE.items()):
            if expires_at <= now:
                _LOAD_TEST_CACHE.pop(key, None)
        _LOAD_TEST_CACHE[token] = (
            now + LOAD_TEST_TOKEN_TTL_SECONDS,
            {"fingerprint": fingerprint, "result": result},
        )


def _cached_load_test_result(token: str | None, fingerprint: str) -> dict[str, Any] | None:
    if not token:
        return None
    now = time.monotonic()
    with _LOAD_TEST_CACHE_LOCK:
        entry = _LOAD_TEST_CACHE.get(token)
        if entry is None:
            return None
        expires_at, payload = entry
        if expires_at <= now:
            _LOAD_TEST_CACHE.pop(token, None)
            return None
        if payload.get("fingerprint") != fingerprint:
            return None
        return payload.get("result")


def _run_load_test_from_checkout(
    client: GitHubClient,
    *,
    repo_url: str,
    requested_ref: str,
    prerequisites: dict[str, str],
    runner=None,
) -> dict[str, Any]:
    """Fetch the source commit, then run install/init inside that checkout."""

    owner, repo = parse_repo_url(repo_url)
    commit = client.resolve_commit(owner, repo, requested_ref)
    archive = client.archive(owner, repo, commit, max_bytes=MAX_SOURCE_ARCHIVE_BYTES)
    with tempfile.TemporaryDirectory(prefix="agent-asset-source-") as source_tmp:
        source_root = extract_source_archive(archive, Path(source_tmp))
        # The load test validates what install/init generate, not a committed
        # `.claude` tree: a clean workspace matches the eval-time init and keeps
        # the generated-asset inventory free of repository-provided files.
        shutil.rmtree(source_root / ".claude", ignore_errors=True)
        result, _infrastructure_error = _execute_load_test(
            prerequisites, source_dir=source_root, runner=runner
        )
    result["repo_url"] = repo_url.strip()
    result["requested_ref"] = requested_ref
    result["resolved_commit"] = commit
    return result


def _validation_log_tail(result: dict[str, Any]) -> str:
    return str(result.get("log_tail") or "")[-MAX_SOURCE_VALIDATION_LOG_CHARS:]


def _validation_diagnostic_line(log_tail: str) -> str:
    """The first output line after the last phase marker.

    The load-test tail starts with the install chunk, so scanning from the top
    would report install stdout as the "cause" of an init failure. Find the
    last ``$ install:``/``$ init:`` marker and use the first non-command line
    after it.
    """

    lines = [line.strip() for line in log_tail.splitlines()]
    start = 0
    for index, line in enumerate(lines):
        if line.startswith("$ install:") or line.startswith("$ init:"):
            start = index + 1
    for line in lines[start:]:
        if line and not line.startswith("$ "):
            return line
    for line in reversed(lines):
        if line and not line.startswith("$ "):
            return line
    return "未提供上游输出"


def _validation_phase(log_tail: str) -> str:
    """The phase whose command produced the last log chunk."""

    for line in reversed(log_tail.splitlines()):
        stripped = line.strip()
        if stripped.startswith("$ install:"):
            return "install"
        if stripped.startswith("$ init:"):
            return "init"
    return "init"


_INSTALL_TRANSIENT_MARKERS = (
    "econnreset",
    "etimedout",
    "eai_again",
    "enotfound",
    "npm err! network",
    "network request",
    "socket hang up",
    "fetch failed",
    "tls",
    "429",
    "502",
    "503",
    "504",
)


def _install_failure_is_transient(tail: str) -> bool:
    """Whether an install failure looks like a retryable network/npm blip."""

    lowered = tail.lower()
    return any(marker in lowered for marker in _INSTALL_TRANSIENT_MARKERS)


def _source_validation_failure(
    result: dict[str, Any], commit: str
) -> AgentAssetError:
    """Map a failed resolve-time load test to a stable, phase-aware asset error."""

    error = str(result.get("error") or "")
    tail = _validation_log_tail(result)
    phase = _validation_phase(tail)
    retryable = False
    if error == "load_test_timeout":
        code, status, retryable = "asset_source_validation_timeout", 503, True
    elif error == "load_test_execution_failed":
        # The shell could not even start: infrastructure, not a source bug.
        code, status, retryable = "asset_source_validation_unavailable", 503, True
    elif error == "install_command_failed":
        if _install_failure_is_transient(tail):
            # A transient npm/CDN/network failure must stay retryable; the
            # deterministic build error keeps the permanent install code.
            code, status, retryable, phase = (
                "asset_source_validation_unavailable",
                503,
                True,
                "install",
            )
        else:
            code, status, phase = "asset_source_install_failed", 422, "install"
    elif error == "init_command_failed":
        code, status, phase = "asset_source_init_failed", 422, "init"
    else:
        # A command-output/scan failure; no generated selection can exist.
        code, status, phase = "asset_source_init_incomplete", 422, "init"
    diagnostic = _validation_diagnostic_line(tail)
    message = (
        f"按所选版本构建资产失败（阶段：{phase}，commit {commit[:12]}）：{diagnostic}"
    )
    if tail and tail != diagnostic:
        message = f"{message}\n{tail}"
    details: dict[str, Any] = {
        # Never use the key ``phase``: the async launch read model reserves
        # ``details["phase"]`` for its own step key.
        "asset_phase": phase,
        "resolved_commit": commit,
        "log_tail": tail,
    }
    if retryable:
        details["retryable"] = True
    return AgentAssetError(code, message, status=status, details=details)


def _validate_source_setup(
    archive: bytes,
    *,
    prerequisites: dict[str, str],
    repo_url: str,
    requested_ref: str,
    commit: str,
) -> dict[str, Any]:
    """Run install+init in the resolved commit checkout before freezing.

    Issue #488: the stored load test may describe an older default-branch
    commit. Re-running the same commands against the archive that the runner
    will later build turns a broken source into a fast launch error instead of
    a run whose every case fails during asset initialization.
    """

    with tempfile.TemporaryDirectory(
        prefix="agent-asset-source-validation-"
    ) as source_tmp:
        source_root = extract_source_archive(archive, Path(source_tmp))
        # Match eval-time initialization: a committed ``.claude`` tree is not
        # part of the validation result, only what install/init generates.
        shutil.rmtree(source_root / ".claude", ignore_errors=True)
        result, _infrastructure_error = _execute_load_test(
            prerequisites,
            source_dir=source_root,
            timeout=SOURCE_VALIDATION_TIMEOUT_SECONDS,
            require_generated=False,
            include_command=False,
        )
    if result.get("status") != "passed":
        raise _source_validation_failure(result, commit)
    result["repo_url"] = repo_url.strip()
    result["requested_ref"] = requested_ref
    result["resolved_commit"] = commit
    return result


def preview_load_test(
    *,
    repo_url: str,
    requested_ref: str,
    scan_paths: list[str] | None = None,
    runtime_prerequisites: dict[str, Any] | None = None,
    session: Session | None = None,
    credential_id: str | None = None,
    access_token: str | None = None,
    settings: Settings | None = None,
    runner=None,
) -> tuple[dict[str, Any], str]:
    """Run the add-source load test without persisting a source row."""

    settings = settings or get_settings()
    parse_repo_url(repo_url)
    ref = (requested_ref or "").strip()
    if not ref:
        raise AgentAssetError("ref_required", "Ref 不能为空", field="requested_ref")
    prerequisites = normalize_runtime_prerequisites(runtime_prerequisites)
    if not prerequisites:
        raise AgentAssetError(
            "runtime_prerequisites_required",
            "请先配置 CLI 安装命令与初始化命令",
            field="runtime_prerequisites",
        )
    normalized_paths = _normalize_paths(scan_paths)
    token = (access_token or "").strip() or None
    if token is None and credential_id:
        if session is None:
            raise AgentAssetError("credential_not_found", "Git 凭据不存在", field="credential_id")
        token = _credential_token(session, credential_id)
    if token is None:
        token = settings.github_token
    client = GitHubClient(token=token, api_url=settings.github_api_url)
    try:
        result = _run_load_test_from_checkout(
            client,
            repo_url=repo_url,
            requested_ref=ref,
            prerequisites=prerequisites,
            runner=runner,
        )
    finally:
        client.close()
    load_test_token = secrets.token_urlsafe(24)
    fingerprint = _load_test_fingerprint(
        repo_url.strip(), ref, normalized_paths, prerequisites
    )
    _cache_load_test_result(load_test_token, fingerprint, result)
    return result, load_test_token


def run_load_test(
    session: Session, source_id: str, *, runner=None
) -> tuple[AgentAssetSource, dict[str, Any]]:
    """Execute and persist a source-scoped load test with status transitions."""

    source = get_source(session, source_id)
    settings = get_settings()
    prerequisites = normalize_runtime_prerequisites(source.runtime_prerequisites_json)
    if not prerequisites:
        raise AgentAssetError(
            "runtime_prerequisites_required",
            "该资产源未配置运行时前置命令",
            field="runtime_prerequisites",
        )
    client = GitHubClient(
        token=_client_token(session, source, settings),
        api_url=settings.github_api_url,
    )
    try:
        result = _run_load_test_from_checkout(
            client,
            repo_url=source.repo_url,
            requested_ref=source.default_ref,
            prerequisites=prerequisites,
            runner=runner,
        )
    finally:
        client.close()
    source.load_test_json = result
    if result.get("status") != "passed":
        source.status = "error" if result.get("error") in (
            "load_test_timeout",
            "load_test_execution_failed",
        ) else "requires_setup"
    else:
        source.status = "ready"
    session.commit()
    return source, result


def _generated_source_assets(
    source: AgentAssetSource,
) -> tuple[list[ScannedAsset], dict[str, bytes]]:
    """Convert the stored generated manifest into scan assets + file bytes."""

    return _generated_assets_from_load_test(source.load_test_json or {})


def _stated_generated_paths(source: AgentAssetSource) -> set[str]:
    """Paths the source's last passed load test claimed, for init diagnostics.

    Only used to explain a selection miss after resolve-time validation
    produced no generated asset; malformed entries are ignored because the
    stored result was validated when it was written.
    """

    load_test = source.load_test_json or {}
    if load_test.get("status") != "passed":
        return set()
    paths: set[str] = set()
    generated = load_test.get("generated")
    if not isinstance(generated, list):
        return paths
    for item in generated:
        if not isinstance(item, dict):
            continue
        path = str(item.get("path") or "").strip().strip("/")
        if path:
            paths.add(path)
        files = item.get("files")
        if not isinstance(files, list):
            continue
        for file_item in files:
            if isinstance(file_item, dict):
                file_path = str(file_item.get("path") or "").strip().strip("/")
                if file_path:
                    paths.add(file_path)
    return paths


def _expected_generated_selection_error(
    error: AgentAssetError,
    requested_paths: list[str],
    expected_paths: set[str],
) -> list[str]:
    """Expected generated paths that a selection miss after validation refers to.

    Resolve-time validation runs with ``require_generated=False`` so a source
    that only serves Git-scanned assets still launches. When the selection
    explicitly asks for a path the last passed load test used to generate, an
    empty fresh tree is instead an incomplete init: report it as such with the
    concrete missing paths.
    """

    if error.code not in (
        "asset_path_not_found",
        "skill_manifest_missing",
        "asset_type_unresolved",
    ):
        return []
    failing = str((error.details or {}).get("path") or "").strip().strip("/")
    candidates = [failing, *(str(path or "").strip().strip("/") for path in requested_paths)]
    if not expected_paths:
        # A source that was never successfully load-tested has no stored
        # generated path to compare with. A ``.claude`` selection is still
        # init-owned, so report it as incomplete rather than a generic miss.
        return sorted(
            {
                candidate
                for candidate in candidates
                if candidate == ".claude" or candidate.startswith(".claude/")
            }
        )
    missing: set[str] = set()
    for candidate in candidates:
        if not candidate:
            continue
        for expected in expected_paths:
            if expected == candidate or expected.startswith(candidate + "/"):
                missing.add(expected)
    return sorted(missing)


def _generated_assets_from_load_test(
    load_test: dict[str, Any] | None,
) -> tuple[list[ScannedAsset], dict[str, bytes]]:
    """Convert a load-test result into scan assets + file bytes."""

    load_test = load_test or {}
    if load_test.get("status") != "passed":
        return [], {}
    generated = load_test.get("generated") or []
    if not isinstance(generated, list):
        raise AgentAssetError(
            "generated_assets_invalid", "加载测试生成资产格式无效", status=422
        )
    assets: list[ScannedAsset] = []
    blobs: dict[str, bytes] = {}
    seen: set[tuple[str, str]] = set()
    for item in generated:
        if not isinstance(item, dict):
            raise AgentAssetError(
                "generated_assets_invalid", "加载测试生成资产格式无效", status=422
            )
        asset_type = item.get("asset_type")
        name = str(item.get("name") or "").strip()
        path = str(item.get("path") or "").strip().strip("/")
        if asset_type not in ("skill", "command", "subagent") or not name or not path:
            raise AgentAssetError(
                "generated_assets_invalid", "加载测试生成资产缺少类型、名称或路径", status=422
            )
        candidate = PurePosixPath(path)
        if candidate.is_absolute() or any(part in ("", ".", "..") for part in candidate.parts):
            raise AgentAssetError(
                "generated_assets_invalid", f"生成资产路径无效：{path}", status=422
            )
        key = (asset_type, path)
        if key in seen:
            raise AgentAssetError(
                "generated_assets_invalid", f"生成资产重复：{path}", status=422
            )
        seen.add(key)
        files = item.get("files")
        if not isinstance(files, list) or not files:
            raise AgentAssetError(
                "generated_assets_invalid", f"生成资产缺少文件：{path}", status=422
            )
        file_payloads: dict[str, bytes] = {}
        for file_item in files:
            if not isinstance(file_item, dict):
                raise AgentAssetError(
                    "generated_assets_invalid", f"生成资产文件格式无效：{path}", status=422
                )
            file_path = str(file_item.get("path") or "").strip().strip("/")
            file_candidate = PurePosixPath(file_path)
            if (
                not file_path
                or file_candidate.is_absolute()
                or any(part in ("", ".", "..") for part in file_candidate.parts)
            ):
                raise AgentAssetError(
                    "generated_assets_invalid", f"生成资产文件路径无效：{file_path}", status=422
                )
            content = file_item.get("content")
            if not isinstance(content, str):
                raise AgentAssetError(
                    "generated_assets_invalid", f"生成资产文件缺少内容：{file_path}", status=422
                )
            data = content.encode("utf-8")
            if file_path in blobs and blobs[file_path] != data:
                raise AgentAssetError(
                    "generated_asset_conflict", f"生成资产文件映射冲突：{file_path}", status=422
                )
            blobs[file_path] = data
            file_payloads[file_path] = data
        if not file_payloads:
            raise AgentAssetError(
                "generated_assets_invalid", f"生成资产没有文件：{path}", status=422
            )
        main_bytes = (
            _main_generated_file_bytes(asset_type, path, file_payloads, item.get("content"))
        )
        metadata: dict[str, Any] = {
            "description": _generated_description(main_bytes),
            "files": len(file_payloads),
            "size": sum(len(data) for data in file_payloads.values()),
            "runtime_path": _generated_runtime_path(asset_type, name),
            "prerequisites": [],
            "generated": True,
        }
        if asset_type == "skill":
            front = _frontmatter(_decode_text(main_bytes))
            metadata["display_name"] = front.get("name") or name
        assets.append(
            ScannedAsset(
                path=path,
                asset_type=asset_type,
                name=name,
                content_digest=_digest(main_bytes),
                metadata=metadata,
            )
        )
    return sorted(assets, key=lambda asset: (asset.asset_type, asset.path)), blobs


def _main_generated_file_bytes(
    asset_type: str, path: str, files: dict[str, bytes], content: str | None
) -> bytes:
    if isinstance(content, str):
        return content.encode("utf-8")
    if asset_type == "skill":
        manifest = f"{path}/SKILL.md"
        if manifest in files:
            return files[manifest]
    if path in files:
        return files[path]
    return next(iter(files.values()))


def _generated_runtime_path(asset_type: str, name: str) -> str:
    if asset_type == "skill":
        return f"skills/{name}"
    if asset_type == "command":
        return f"commands/{name}.md"
    return f"agents/{name}.md"


def _generated_description(content: bytes) -> str:
    front = _frontmatter(_decode_text(content))
    return front.get("description") or _command_description(content)


def _merge_tree_assets(
    git_assets: list[dict[str, Any]], generated_assets: list[dict[str, Any]]
) -> list[dict[str, Any]]:
    """Merge the Git scan with the load test's generated assets, path-unique.

    The wizard selects by path, and resolve maps the first asset with that path,
    so a Git asset keeps precedence if both describe the same file. Generated
    assets that Git did not scan are appended in manifest order.
    """

    merged: list[dict[str, Any]] = []
    seen: set[str] = set()
    for item in [*git_assets, *generated_assets]:
        path = str(item.get("path") or "").strip()
        if not path or path in seen:
            continue
        seen.add(path)
        merged.append(item)
    return merged


def asset_tree(source: AgentAssetSource) -> dict[str, Any]:
    """The wizard's selectable tree: Git scan plus the load test's assets.

    ``last_scan_json`` is the Git scan only, so a CLI-generated source (for
    example chenmr0/OpenSpec-cn, whose repository contains no assets) used to
    show an empty table and the wizard could prepare without an asset snapshot.
    A passed load test's generated manifest is merged in with
    ``metadata.generated=true``; counts cover the merged list.
    """

    scan = source.last_scan_json or {}
    git_assets = [
        item for item in (scan.get("assets") or []) if isinstance(item, dict)
    ]
    generated_assets: list[dict[str, Any]] = []
    if _load_test_passed(source):
        generated, _files = _generated_source_assets(source)
        generated_assets = [asset.as_dict() for asset in generated]
    assets = _merge_tree_assets(git_assets, generated_assets)
    counts = {"skill": 0, "command": 0, "subagent": 0}
    for item in assets:
        asset_type = item.get("asset_type")
        if asset_type in counts:
            counts[asset_type] += 1
    return {
        "source_id": source.id,
        "scanned": bool(scan),
        "requested_ref": scan.get("requested_ref") or source.default_ref,
        "resolved_commit": scan.get("resolved_commit") or source.last_scanned_commit,
        "assets": assets,
        "unclassified": scan.get("unclassified", []),
        "counts": counts,
        "warnings": scan.get("warnings", []),
        "scanned_at": scan.get("scanned_at"),
    }


def _credential_token(session: Session, credential_id: str) -> str:
    credential = session.get(Credential, credential_id)
    if credential is None or credential.tenant_id != str(DEFAULT_TENANT_ID):
        raise AgentAssetError("credential_not_found", "Git 凭据不存在", field="credential_id")
    try:
        return get_secret_box().decrypt(credential.ciphertext, credential.key_version)
    except SecretBoxError as error:
        raise AgentAssetError(
            "credential_unavailable", "Git 凭据解密失败", field="credential_id"
        ) from error


def _scan_payload(scan: ScanResult, requested_ref: str) -> dict[str, Any]:
    return {
        "requested_ref": requested_ref,
        "resolved_commit": scan.resolved_commit,
        "assets": [asset.as_dict() for asset in scan.assets],
        "unclassified": list(scan.unclassified),
        "counts": asset_counts(scan.assets),
        "warnings": list(scan.warnings),
        "scanned_at": datetime.now(UTC).isoformat(),
    }


def _client_token(session: Session, source: AgentAssetSource, settings: Settings) -> str | None:
    if source.credential_id:
        return _credential_token(session, source.credential_id)
    return settings.github_token


def preview_scan(
    session: Session,
    *,
    repo_url: str,
    requested_ref: str,
    scan_paths: list[str] | None = None,
    credential_id: str | None = None,
    access_token: str | None = None,
    settings: Settings | None = None,
) -> ScanResult:
    """Dry-run scan used by the add-source wizard before a source exists."""

    settings = settings or get_settings()
    token = (access_token or "").strip() or None
    if token is None and credential_id:
        token = _credential_token(session, credential_id)
    if token is None:
        token = settings.github_token
    client = GitHubClient(token=token, api_url=settings.github_api_url)
    try:
        return scan_repository(
            client=client,
            repo_url=repo_url,
            requested_ref=requested_ref,
            scan_paths=scan_paths,
        )
    finally:
        client.close()


def scan_repository(
    *,
    client: GitHubClient,
    repo_url: str,
    requested_ref: str,
    scan_paths: list[str] | None = None,
    commit: str | None = None,
) -> ScanResult:
    """Resolve a Ref and discover assets without writing anything.

    ``commit`` lets a caller that already resolved the ref (for the request
    cache lookup, issue #467) avoid a second resolution API call.
    """

    owner, repo = parse_repo_url(repo_url)
    ref = (requested_ref or "").strip()
    if not ref:
        raise AgentAssetError("ref_required", "Ref 不能为空", field="requested_ref")
    resolved = (commit or "").strip() or client.resolve_commit(owner, repo, ref)
    commit = resolved
    entries = client.tree(owner, repo, commit)
    blobs = {entry.path: entry for entry in entries if entry.entry_type == "blob"}
    paths = _normalize_paths(scan_paths)
    scoped = [path for path in blobs if _in_scope(path, paths)]
    root_skill = any(
        PurePosixPath(path).name == "SKILL.md" and str(PurePosixPath(path).parent) == "."
        for path in scoped
    )
    skill_dirs = {
        str(PurePosixPath(path).parent)
        for path in scoped
        if PurePosixPath(path).name == "SKILL.md"
        and str(PurePosixPath(path).parent) not in ("", ".")
    }
    blob_cache: dict[str, bytes] = {}

    def read_blob(path: str) -> bytes:
        entry = blobs[path]
        cached = blob_cache.get(entry.sha)
        if cached is None:
            cached = client.blob(owner, repo, entry.sha)
            blob_cache[entry.sha] = cached
        return cached

    assets: list[ScannedAsset] = []
    for directory in sorted(skill_dirs):
        manifest_path = f"{directory}/SKILL.md"
        content = read_blob(manifest_path)
        front = _frontmatter(_decode_text(content))
        # The directory name is the stable runtime path; frontmatter "name" is
        # display metadata only, so spaces/slashes cannot break the mapping.
        name = _skill_name_from_path(directory)
        owned = [
            path
            for path in blobs
            if path == directory or path.startswith(directory + "/")
        ]
        total_size = sum(blobs[path].size or 0 for path in owned)
        assets.append(
            ScannedAsset(
                path=directory,
                asset_type="skill",
                name=name,
                content_digest=_digest(content),
                metadata={
                    "description": front.get("description") or "",
                    "display_name": front.get("name") or name,
                    "files": len(owned),
                    "size": total_size,
                    "runtime_path": f"skills/{name}",
                    "prerequisites": _runtime_prerequisites(
                        path=directory, front=front, content=_decode_text(content)
                    ),
                },
            )
        )

    for path in sorted(scoped):
        if _under_any(path, skill_dirs):
            continue
        entry = blobs[path]
        runtime_asset = _runtime_asset(path)
        if runtime_asset is not None:
            asset_type, runtime_path = runtime_asset
            content = read_blob(path)
            name = runtime_path.split("/", 1)[1].removesuffix(".md")
            prerequisites = _runtime_prerequisites(
                path=path,
                front=_frontmatter(_decode_text(content)),
                content=_decode_text(content),
            )
            assets.append(
                ScannedAsset(
                    path=path,
                    asset_type=asset_type,
                    name=name,
                    content_digest=_digest(content),
                    metadata={
                        "description": _command_description(content),
                        "size": len(content),
                        "runtime_path": runtime_path,
                        "prerequisites": prerequisites if asset_type == "command" else [],
                    },
                )
            )

    classified = {asset.path for asset in assets}
    unclassified: list[dict[str, Any]] = []
    for path in sorted(scoped):
        if path in classified or _under_any(path, skill_dirs):
            continue
        if PurePosixPath(path).suffix.lower() not in (".md", ".toml", ".yaml", ".yml"):
            continue
        if len(unclassified) >= MAX_SCAN_UNCLASSIFIED:
            break
        entry = blobs[path]
        unclassified.append({"path": path, "size": entry.size or 0})

    warnings: list[str] = []
    if root_skill:
        warnings.append("根目录 SKILL.md 不能作为独立 Skill；请放入子目录后再扫描")
    counts = asset_counts(assets)
    if not assets:
        warnings.append("未发现可识别的 Skill、Command 或 Subagent")
    if unclassified:
        warnings.append(f"{len(unclassified)} 个文件无法自动识别类型，需要手动指定")
    if counts["command"] or counts["subagent"]:
        warnings.append("Command 与 Subagent 由所选 Runtime adapter 映射，跨 Runtime 不保证格式一致")
    return ScanResult(
        requested_ref=ref,
        resolved_commit=commit,
        assets=tuple(assets),
        unclassified=tuple(unclassified),
        warnings=tuple(warnings),
        tree_entries=tuple(entries),
        blob_cache=blob_cache,
    )


def _command_description(content: bytes) -> str:
    for line in _decode_text(content).splitlines():
        stripped = line.strip()
        if not stripped:
            continue
        if stripped.startswith("#"):
            return stripped.lstrip("#").strip()[:300]
        if not stripped.startswith("---"):
            return stripped[:300]
    return ""


# ---------------------------------------------------------------------------
# Source CRUD helpers
# ---------------------------------------------------------------------------


def create_source(
    session: Session,
    *,
    name: str,
    repo_url: str,
    default_ref: str,
    scan_paths: list[str] | None = None,
    selection_mode: str = "directory",
    description: str | None = None,
    credential_id: str | None = None,
    access_token: str | None = None,
    runtime_prerequisites: dict[str, Any] | None = None,
    load_test_token: str | None = None,
    settings: Settings | None = None,
) -> AgentAssetSource:
    tenant_id = str(DEFAULT_TENANT_ID)
    project_id = str(DEFAULT_PROJECT_ID)
    settings = settings or get_settings()
    name = (name or "").strip()
    if not name:
        raise AgentAssetError("source_name_required", "资产源名称不能为空", field="name")
    default_ref = (default_ref or "").strip()
    if not default_ref:
        raise AgentAssetError("ref_required", "默认 Ref 不能为空", field="default_ref")
    # Reject non-GitHub URLs before persisting a source that can never scan.
    parse_repo_url(repo_url)
    if selection_mode not in ("directory", "explicit"):
        raise AgentAssetError(
            "selection_mode_invalid", "选择方式必须是 directory 或 explicit", field="selection_mode"
        )
    scan_paths = _normalize_paths(scan_paths)
    prerequisites = normalize_runtime_prerequisites(runtime_prerequisites)
    # The preview token only bridges a load test that ran against this exact
    # source configuration; any changed field makes it unusable instead of
    # persisting a stale result for different commands.
    cached_load_test = None
    if load_test_token and prerequisites:
        cached_load_test = _cached_load_test_result(
            load_test_token,
            _load_test_fingerprint(
                repo_url.strip(), default_ref, scan_paths, prerequisites
            ),
        )
    if cached_load_test is not None:
        load_test_json = cached_load_test
        status = "ready" if cached_load_test.get("status") == "passed" else "requires_setup"
    else:
        load_test_json = {}
        status = "requires_setup" if prerequisites else "unverified"
    existing = session.scalar(
        select(AgentAssetSource).where(
            AgentAssetSource.tenant_id == tenant_id,
            AgentAssetSource.name == name,
        )
    )
    if existing is not None:
        raise AgentAssetError("source_name_conflict", "同名资产源已存在", status=409, field="name")
    if access_token and credential_id:
        raise AgentAssetError(
            "credential_conflict", "凭据只能选择已有凭据或填写新令牌", field="credential_id"
        )
    if credential_id:
        credential = session.get(Credential, credential_id)
        if credential is None or credential.tenant_id != tenant_id:
            raise AgentAssetError("credential_not_found", "Git 凭据不存在", field="credential_id")
    if access_token:
        token = access_token.strip()
        if not token:
            raise AgentAssetError("credential_invalid", "Git 访问令牌不能为空", field="access_token")
        ciphertext, key_version = get_secret_box().encrypt(token)
        credential = Credential(
            tenant_id=tenant_id,
            project_id=project_id,
            kind="resource",
            provider="github",
            ciphertext=ciphertext,
            key_version=key_version,
            secret_mask=mask_secret(token),
        )
        session.add(credential)
        session.flush()
        credential_id = credential.id
    source = AgentAssetSource(
        tenant_id=tenant_id,
        project_id=project_id,
        name=name,
        description=(description or "").strip() or None,
        repo_url=repo_url.strip(),
        provider="github",
        default_ref=default_ref,
        scan_paths_json=scan_paths,
        selection_mode=selection_mode,
        runtime_prerequisites_json=prerequisites,
        credential_id=credential_id,
        status=status,
        last_scan_json={},
        load_test_json=load_test_json,
    )
    session.add(source)
    session.commit()
    return source


def list_sources(session: Session, *, limit: int = 50, offset: int = 0) -> tuple[list[AgentAssetSource], int]:
    tenant_id = str(DEFAULT_TENANT_ID)
    rows = list(
        session.scalars(
            select(AgentAssetSource)
            .where(AgentAssetSource.tenant_id == tenant_id)
            .order_by(AgentAssetSource.created_at.desc(), AgentAssetSource.id)
            .limit(limit)
            .offset(offset)
        )
    )
    total = session.scalar(
        select(func.count()).select_from(AgentAssetSource).where(
            AgentAssetSource.tenant_id == tenant_id
        )
    )
    return rows, int(total or 0)


def get_source(session: Session, source_id: str) -> AgentAssetSource:
    source = session.get(AgentAssetSource, source_id)
    if source is None or source.tenant_id != str(DEFAULT_TENANT_ID):
        raise AgentAssetError("asset_source_not_found", "资产源不存在", status=404)
    return source


def get_snapshot(session: Session, snapshot_id: str) -> AgentAssetSnapshot:
    snapshot = session.get(AgentAssetSnapshot, snapshot_id)
    if snapshot is None or snapshot.tenant_id != str(DEFAULT_TENANT_ID):
        raise AgentAssetError("asset_snapshot_not_found", "资产快照不存在", status=404)
    return snapshot


def snapshot_assets(session: Session, snapshot_id: str) -> list[AgentAsset]:
    return list(
        session.scalars(
            select(AgentAsset)
            .where(AgentAsset.snapshot_id == snapshot_id)
            .order_by(AgentAsset.ordinal, AgentAsset.asset_type, AgentAsset.path)
        )
    )


def scan_source(
    session: Session,
    source_id: str,
    *,
    requested_ref: str | None = None,
    client: GitHubClient | None = None,
    settings: Settings | None = None,
) -> ScanResult:
    settings = settings or get_settings()
    source = get_source(session, source_id)
    ref = (requested_ref or source.default_ref).strip()
    owns_client = client is None
    if client is None:
        client = GitHubClient(
            token=_client_token(session, source, settings),
            api_url=settings.github_api_url,
        )
    try:
        result = scan_repository(
            client=client,
            repo_url=source.repo_url,
            requested_ref=ref,
            scan_paths=list(source.scan_paths_json or []),
        )
    finally:
        if owns_client:
            client.close()
    source.last_scanned_commit = result.resolved_commit
    source.status = _source_status(source, result.assets)
    source.last_scan_json = _scan_payload(result, ref)
    session.commit()
    return result


# ---------------------------------------------------------------------------
# Resolve + snapshot packaging
# ---------------------------------------------------------------------------


def _selection_digest(
    commit: str,
    runtime_key: str,
    assets: list[ScannedAsset],
    generated_files: dict[str, bytes] | None = None,
    source_mode: bool = False,
    runtime_artifact_urls: list[tuple[str, str]] | None = None,
    runtime_artifact_cache_state: str | None = None,
) -> str:
    document: dict[str, Any] = {
        "commit": commit,
        "runtime": runtime_key,
        "assets": sorted([asset.asset_type, asset.path] for asset in assets),
    }
    # Keep non-CLI snapshot digests identical to previous releases. A new load
    # test can keep the same paths but change generated contents; hashing the
    # files makes that produce a new frozen snapshot.
    if generated_files:
        document["generated"] = {
            path: _digest(content)
            for path, content in sorted(generated_files.items())
        }
    # M8-22: source mode changes how the runner builds `.claude`, so a
    # pre-m8-22 CLI snapshot must not satisfy the same selection. Only CLI
    # sources include this key, keeping command-less digests unchanged.
    if source_mode:
        document["source_mode"] = True
        # Issue #488: a snapshot must record that its generated assets were
        # validated from the resolved commit. Bumping the version invalidates
        # every snapshot frozen by the previous resolution pipeline.
        document["source_validation_version"] = SOURCE_VALIDATION_VERSION
    # Issue #452 follow-up: an artifact URL is part of the frozen preparation
    # input. Including it means an old snapshot without a cached artifact no
    # longer satisfies the same selection, so the next resolve creates a
    # cache-backed snapshot once instead of silently reusing the legacy one.
    if runtime_artifact_urls:
        document["runtime_artifacts"] = [
            {"filename": filename, "url": url}
            for filename, url in sorted(runtime_artifact_urls)
        ]
        # A failed artifact cache must retry on the next resolve. The pending
        # digest identifies the error snapshot; the ok digest identifies the
        # cache-backed one. Without this marker the first transient GitHub
        # failure would be frozen forever and the runner would fall back.
        if runtime_artifact_cache_state:
            document["runtime_artifact_cache"] = runtime_artifact_cache_state
    payload = json.dumps(
        document,
        ensure_ascii=False,
        separators=(",", ":"),
        sort_keys=True,
    ).encode("utf-8")
    return "sha256:" + hashlib.sha256(payload).hexdigest()


def _request_digest(
    source: AgentAssetSource,
    *,
    ref: str,
    commit: str,
    paths: list[str],
    types: dict[str, str] | None,
    runtime_key: str,
) -> str:
    """Cache key for the *requested* selection (issue #467).

    The snapshot rows already dedupe by the resolved selection digest, but
    that digest can only be computed after scanning the repository. This key is
    computable from the request plus the resolved commit, so a repeated launch
    of the same template can return the existing snapshot without another
    tree/blob scan. Every source input that changes generated assets or the
    selection is included; a source edit therefore misses the cache.
    """

    document: dict[str, Any] = {
        "source_id": source.id,
        "ref": ref,
        "commit": commit,
        "runtime": runtime_key,
        "paths": sorted(paths or []),
        "types": sorted((types or {}).items()),
        "scan_paths": sorted(source.scan_paths_json or []),
        "runtime_prerequisites": source.runtime_prerequisites_json or {},
        "load_test": source.load_test_json or {},
    }
    if source.runtime_prerequisites_json:
        # Issue #488: a request cache entry written before resolve-time source
        # validation must not satisfy the same request any more.
        document["source_validation_version"] = SOURCE_VALIDATION_VERSION
    payload = json.dumps(
        document,
        ensure_ascii=False,
        separators=(",", ":"),
        sort_keys=True,
    ).encode("utf-8")
    return "sha256:" + hashlib.sha256(payload).hexdigest()


def _validate_runtime(runtime_key: str) -> None:
    adapter = get_runtime_adapter(runtime_key)
    if adapter is None:
        raise AgentAssetError(
            "runtime_assets_unsupported",
            f"Runtime {runtime_key} 不支持 Agent 资产注入",
            field="runtime_key",
        )


def _source_path_size(
    path: str, blobs: dict[str, Any], generated_files: dict[str, bytes]
) -> int:
    if path in generated_files:
        return len(generated_files[path])
    entry = blobs.get(path)
    return int(entry.size or 0) if entry is not None else 0


def _asset_destinations(
    asset: ScannedAsset, blobs: dict[str, Any], generated_files: dict[str, bytes]
) -> list[str]:
    if asset.asset_type == "skill":
        source_paths = generated_files if asset.metadata.get("generated") else blobs
        owned = sorted(
            path
            for path in source_paths
            if path == asset.path or path.startswith(asset.path + "/")
        )
        return [f"skills/{asset.name}/{path[len(asset.path) + 1:]}" for path in owned]
    return [str(asset.metadata.get("runtime_path"))]


def _check_generated_conflicts(
    scan_assets: list[ScannedAsset] | tuple[ScannedAsset, ...],
    generated_assets: list[ScannedAsset],
    blobs: dict[str, Any],
    generated_files: dict[str, bytes],
) -> None:
    """Reject ambiguous bundle mappings instead of silently overriding files.

    Generated assets are merged into every snapshot. If the Git scan already
    defines the same runtime destination (even an unselected one), the load
    test output is ambiguous: generated assets win only when Git has none, and
    otherwise the operator gets a clear conflict instead of a silent override.
    """

    git_destinations: set[str] = set()
    for asset in scan_assets:
        if asset.metadata.get("generated"):
            continue
        git_destinations.update(
            _asset_destinations(asset, blobs, generated_files)
        )

    generated_destinations: set[str] = set()
    for asset in generated_assets:
        for destination in _asset_destinations(asset, blobs, generated_files):
            if destination in git_destinations:
                raise AgentAssetError(
                    "generated_asset_conflict",
                    f"生成资产与 Git 扫描资产路径冲突：{destination}",
                    details={"path": destination},
                )
            if destination in generated_destinations:
                raise AgentAssetError(
                    "generated_asset_conflict",
                    f"生成资产文件映射冲突：{destination}",
                    details={"path": destination},
                )
            generated_destinations.add(destination)


def _merge_generated_assets(
    selected: list[ScannedAsset], generated_assets: list[ScannedAsset]
) -> list[ScannedAsset]:
    """Generated assets are part of a CLI source's load test, not optional."""

    merged = list(selected)
    seen = {(asset.asset_type, asset.path) for asset in merged}
    for asset in generated_assets:
        key = (asset.asset_type, asset.path)
        if key not in seen:
            seen.add(key)
            merged.append(asset)
    return merged


def _select_assets(
    *,
    scan: ScanResult,
    blobs: dict[str, Any],
    paths: list[str],
    types: dict[str, str] | None,
    generated_assets: list[ScannedAsset] | None = None,
    generated_files: dict[str, bytes] | None = None,
) -> list[ScannedAsset]:
    types = types or {}
    generated_assets = generated_assets or []
    generated_files = generated_files or {}
    available = [*scan.assets, *generated_assets]
    selected: list[ScannedAsset] = []
    by_path: dict[str, ScannedAsset] = {}
    for asset in available:
        by_path.setdefault(asset.path, asset)
    seen: set[tuple[str, str]] = set()

    def add(asset: ScannedAsset) -> None:
        key = (asset.asset_type, asset.path)
        if key not in seen:
            seen.add(key)
            selected.append(asset)

    for raw in paths:
        path = str(raw or "").strip().strip("/")
        if not path:
            continue
        if path in by_path:
            add(by_path[path])
            continue
        prefix = path + "/"
        prefixed = [asset for asset in available if asset.path.startswith(prefix)]
        if prefixed:
            for asset in prefixed:
                add(asset)
            continue
        explicit = types.get(path)
        if explicit is None:
            raise AgentAssetError(
                "asset_type_unresolved",
                f"无法判断资产类型：{path}；请在请求中显式指定 asset_type",
                details={"path": path},
            )
        if explicit not in ("skill", "command", "subagent"):
            raise AgentAssetError("asset_type_invalid", f"未知资产类型：{explicit}", details={"path": path})
        if explicit == "skill":
            manifest = f"{path}/SKILL.md"
            if manifest not in blobs and manifest not in generated_files:
                raise AgentAssetError(
                    "skill_manifest_missing", f"Skill 目录缺少 SKILL.md：{path}", details={"path": path}
                )
            owned = sorted(
                candidate
                for candidate in [*blobs, *generated_files]
                if candidate == path or candidate.startswith(prefix)
            )
            if not owned:
                raise AgentAssetError("asset_path_not_found", f"资产路径不存在：{path}", details={"path": path})
            add(
                ScannedAsset(
                    path=path,
                    asset_type="skill",
                    name=_skill_name_from_path(path),
                    content_digest="",
                    metadata={
                        "files": len(owned),
                        "size": sum(
                            _source_path_size(candidate, blobs, generated_files)
                            for candidate in owned
                        ),
                        "runtime_path": f"skills/{_skill_name_from_path(path)}",
                        "prerequisites": [],
                        "explicit": True,
                    },
                )
            )
            continue
        if path not in blobs and path not in generated_files:
            raise AgentAssetError("asset_path_not_found", f"资产路径不存在：{path}", details={"path": path})
        if not path.endswith(".md"):
            raise AgentAssetError(
                "asset_extension_invalid", f"{explicit} 资产必须是 .md 文件：{path}", details={"path": path}
            )
        runtime_path = (
            _command_runtime_path(path) if explicit == "command" else _subagent_runtime_path(path)
        )
        add(
            ScannedAsset(
                path=path,
                asset_type=explicit,
                name=(
                    runtime_path.removeprefix("commands/").removesuffix(".md")
                    if explicit == "command"
                    else PurePosixPath(path).stem
                ),
                content_digest="",
                metadata={
                    "runtime_path": runtime_path,
                    "size": _source_path_size(path, blobs, generated_files),
                    "prerequisites": ["openspec CLI"] if "openspec" in path.lower() else [],
                    "explicit": True,
                },
            )
        )
    if not selected:
        raise AgentAssetError("asset_selection_empty", "至少选择一个 Agent 资产", field="paths")
    return selected


def _pack_assets(
    *,
    source: AgentAssetSource,
    commit: str,
    scan: ScanResult,
    blobs: dict[str, Any],
    selected: list[ScannedAsset],
    runtime_key: str,
    settings: Settings,
    client: GitHubClient,
    modes: dict[str, str],
    generated_files: dict[str, bytes] | None = None,
) -> tuple[dict[str, bytes], list[dict[str, Any]], str]:
    owner, repo = parse_repo_url(source.repo_url)
    generated_files = generated_files or {}
    planned: set[str] = set()
    for asset in selected:
        if asset.asset_type == "skill":
            source_paths = generated_files if asset.metadata.get("generated") else blobs
            planned.update(
                path
                for path in source_paths
                if path == asset.path or path.startswith(asset.path + "/")
            )
        else:
            planned.add(asset.path)
    # Bound before downloading: a large repository file must fail cheaply
    # instead of being fetched into memory and rejected afterwards.
    if len(planned) > MAX_ASSET_FILES:
        raise AgentAssetError(
            "asset_count_exceeded",
            f"资产文件数 {len(planned)} 超过上限 {MAX_ASSET_FILES}",
            details={"count": len(planned)},
        )
    planned_bytes = sum(
        _source_path_size(path, blobs, generated_files) for path in planned
    )
    if planned_bytes > MAX_ASSET_BYTES:
        raise AgentAssetError(
            "asset_size_exceeded",
            f"资产总大小 {planned_bytes} 超过上限 {MAX_ASSET_BYTES}",
            details={"bytes": planned_bytes},
        )
    files: dict[str, bytes] = {}
    assets_payload: list[dict[str, Any]] = []
    total_bytes = 0

    def read(path: str) -> bytes:
        if path in generated_files:
            return generated_files[path]
        entry = blobs[path]
        cached = scan.blob_cache.get(entry.sha)
        if cached is None:
            cached = client.blob(owner, repo, entry.sha)
            scan.blob_cache[entry.sha] = cached
        return cached

    for asset in sorted(selected, key=lambda item: (item.asset_type, item.path)):
        asset_files: list[dict[str, Any]] = []
        is_generated = bool(asset.metadata.get("generated"))
        mode_for = (lambda path: "100644") if is_generated else (lambda path: modes.get(path, "100644"))
        if asset.asset_type == "skill":
            source_paths = generated_files if is_generated else blobs
            owned = sorted(
                path
                for path in source_paths
                if path == asset.path or path.startswith(asset.path + "/")
            )
            for path in owned:
                relative = path[len(asset.path) + 1 :]
                destination = f"skills/{asset.name}/{relative}"
                content = read(path)
                if destination in files:
                    raise AgentAssetError(
                        "asset_path_conflict",
                        f"资产文件映射冲突：{destination}",
                        details={"path": destination},
                    )
                files[destination] = content
                total_bytes += len(content)
                asset_files.append(
                    {
                        "path": destination,
                        "sha256": _digest(content),
                        "size": len(content),
                        "mode": mode_for(path),
                    }
                )
        else:
            destination = str(asset.metadata["runtime_path"])
            content = read(asset.path)
            if destination in files:
                raise AgentAssetError(
                    "asset_path_conflict", f"资产文件映射冲突：{destination}", details={"path": destination}
                )
            files[destination] = content
            total_bytes += len(content)
            asset_files.append(
                {
                    "path": destination,
                    "sha256": _digest(content),
                    "size": len(content),
                    "mode": mode_for(asset.path),
                }
            )
        if not asset_files:
            raise AgentAssetError("asset_empty", f"资产没有文件：{asset.path}", details={"path": asset.path})
        content_digest = _digest(
            "\n".join(f"{item['path']}\0{item['sha256']}" for item in asset_files).encode("utf-8")
        )
        assets_payload.append(
            {
                **asset.as_dict(),
                "content_digest": content_digest,
                "files": asset_files,
                "metadata": {
                    **asset.metadata,
                    "file_count": len(asset_files),
                    "size": sum(item["size"] for item in asset_files),
                },
            }
        )
    if len(files) > MAX_ASSET_FILES:
        raise AgentAssetError(
            "asset_count_exceeded",
            f"资产文件数 {len(files)} 超过上限 {MAX_ASSET_FILES}",
            details={"count": len(files)},
        )
    if total_bytes > MAX_ASSET_BYTES:
        raise AgentAssetError(
            "asset_size_exceeded",
            f"资产总大小 {total_bytes} 超过上限 {MAX_ASSET_BYTES}",
            details={"bytes": total_bytes},
        )
    issues = ClaudeCodeAdapter().validate_assets(AssetSnapshot(files=files))
    if issues:
        raise AgentAssetError(
            "asset_invalid",
            "Agent 资产快照校验失败",
            details={"issues": [issue.__dict__ for issue in issues]},
        )
    tree_digest = _digest(
        "\n".join(
            f"{path}\0{_digest(files[path])}" for path in sorted(files)
        ).encode("utf-8")
    )
    return files, assets_payload, tree_digest


def _bundle_key(tenant_id: str, snapshot_id: str) -> str:
    return f"agent-assets/{tenant_id}/{snapshot_id}/bundle.json.gz"


def _source_archive_key(
    tenant_id: str, owner: str, repo: str, commit: str
) -> str:
    """Deduplicate source archives by commit so re-resolving reuses one object."""

    safe_owner = re.sub(r"[^A-Za-z0-9_.-]", "_", owner)
    safe_repo = re.sub(r"[^A-Za-z0-9_.-]", "_", repo)
    return f"agent-source-archives/{tenant_id}/{safe_owner}/{safe_repo}/{commit}.tar.gz"


def _object_store(settings: Settings) -> ObjectStore:
    if not (settings.s3_endpoint and settings.s3_access_key and settings.s3_secret_key):
        raise AgentAssetError(
            "object_store_unavailable",
            "对象存储未配置，无法冻结资产快照",
            status=503,
            field="asset_snapshot",
        )
    return ObjectStore(
        endpoint=settings.s3_endpoint,
        bucket=settings.s3_bucket,
        access_key=settings.s3_access_key,
        secret_key=settings.s3_secret_key,
        region=settings.s3_region,
        addressing_style=settings.s3_addressing_style,
    )


def _snapshot_validation_matches(
    snapshot: AgentAssetSnapshot, *, commit: str, source_mode: bool
) -> bool:
    """Whether a reusable snapshot carries current resolve-time validation.

    Digests already include the validation version; this guard is defensive
    so a hand-edited or pre-release manifest can never be reused as validated.
    """

    if not source_mode:
        return True
    validation = (snapshot.manifest_json or {}).get("source_validation") or {}
    return (
        validation.get("version") == SOURCE_VALIDATION_VERSION
        and validation.get("resolved_commit") == commit
        and validation.get("status") == "passed"
    )


# ---------------------------------------------------------------------------
# M8-22 / issue #493: base + overlay effective asset snapshots
# ---------------------------------------------------------------------------

# Bump when the merge identity, file selection or manifest shape changes. It is
# part of both effective digests, so a snapshot produced by older merge rules is
# never reused as if it had been merged the current way.
LAYER_MERGE_VERSION = 1


def _manifest_asset_payloads(
    snapshot: AgentAssetSnapshot, rows: list[AgentAsset]
) -> list[dict[str, Any]]:
    """The frozen asset descriptors, falling back to ``agent_asset`` rows."""

    payloads = (snapshot.manifest_json or {}).get("assets")
    if isinstance(payloads, list) and payloads:
        return [dict(item) for item in payloads if isinstance(item, dict)]
    reconstructed: list[dict[str, Any]] = []
    for row in rows:
        metadata = dict(row.metadata_json or {})
        files = metadata.pop("files", [])
        reconstructed.append(
            {
                "asset_type": row.asset_type,
                "name": row.name,
                "path": row.path,
                "content_digest": row.content_digest,
                "files": files if isinstance(files, list) else [],
                "metadata": metadata,
            }
        )
    return reconstructed


def _snapshot_bundle_files(
    snapshot: AgentAssetSnapshot,
    store: ObjectStore,
    *,
    layer: str,
) -> tuple[dict[str, bytes], dict[str, str]]:
    """Load one immutable snapshot bundle for control-plane layer merging."""

    layer_details = {"asset_layer": layer, "asset_snapshot_id": snapshot.id}
    try:
        raw = store.get_bytes(snapshot.bundle_key)
    except ObjectStoreError as error:
        raise AgentAssetError(
            "object_store_unavailable",
            f"资产包读取失败：{error}",
            status=503,
            field="asset_snapshot",
            details=layer_details,
        ) from error
    if _digest(raw) != snapshot.bundle_digest:
        raise AgentAssetError(
            "asset_bundle_invalid",
            "资产包 digest 不匹配",
            field="asset_snapshot",
            details=layer_details,
        )
    try:
        document = json.loads(gzip.decompress(raw).decode("utf-8"))
    except (OSError, UnicodeDecodeError, json.JSONDecodeError) as error:
        raise AgentAssetError(
            "asset_bundle_invalid",
            "资产包不是有效的 gzip JSON",
            field="asset_snapshot",
            details=layer_details,
        ) from error
    files: dict[str, bytes] = {}
    modes: dict[str, str] = {}
    for item in document.get("files") or []:
        if not isinstance(item, dict):
            raise AgentAssetError(
                "asset_bundle_invalid", "资产包条目无效", field="asset_snapshot"
            )
        path = str(item.get("path") or "")
        parts = PurePosixPath(path)
        if (
            not path
            or parts.is_absolute()
            or any(part in ("", ".", "..") for part in parts.parts)
        ):
            raise AgentAssetError(
                "asset_bundle_invalid", "资产包路径无效", field="asset_snapshot"
            )
        try:
            files[path] = base64.b64decode(item.get("content_base64") or "")
        except (ValueError, TypeError) as error:
            raise AgentAssetError(
                "asset_bundle_invalid", "资产包内容编码无效", field="asset_snapshot"
            ) from error
        modes[path] = str(item.get("mode") or "100644")
    return files, modes


def _agent_asset_identity(
    payload: dict[str, Any], files: dict[str, bytes]
) -> tuple[str, str]:
    """Stable cross-layer identity (issue #493).

    Skills merge by directory name, commands by their runtime path, and
    subagents by frontmatter ``name`` so two files with the same agent name at
    different paths cannot both be materialized.
    """

    asset_type = str(payload.get("asset_type") or "")
    metadata = payload.get("metadata") or {}
    if asset_type == "skill":
        name = str(payload.get("name") or metadata.get("runtime_path") or "")
        if not name:
            raise AgentAssetError(
                "asset_layer_invalid", "Skill 资产缺少名称", field="asset_snapshot"
            )
        return asset_type, name
    if asset_type == "command":
        runtime_path = str(metadata.get("runtime_path") or "")
        if not runtime_path:
            name = str(payload.get("name") or "").strip()
            runtime_path = f"commands/{name}.md" if name else ""
        if not runtime_path:
            raise AgentAssetError(
                "asset_layer_invalid", "Command 资产缺少路径", field="asset_snapshot"
            )
        return asset_type, runtime_path
    if asset_type == "subagent":
        runtime_path = str(metadata.get("runtime_path") or "")
        content = files.get(runtime_path) if runtime_path else None
        front = _frontmatter(_decode_text(content)) if content is not None else {}
        name = str(
            front.get("name")
            or payload.get("name")
            or PurePosixPath(runtime_path or str(payload.get("path") or "")).stem
        ).strip()
        if not name:
            raise AgentAssetError(
                "asset_layer_invalid", "Subagent 资产缺少名称", field="asset_snapshot"
            )
        return asset_type, name
    raise AgentAssetError(
        "asset_layer_invalid",
        f"未知资产类型：{asset_type}",
        field="asset_snapshot",
    )


def _layer_asset_map(
    layer: str,
    snapshot: AgentAssetSnapshot,
    files: dict[str, bytes],
    rows: list[AgentAsset],
) -> dict[tuple[str, str], dict[str, Any]]:
    mapped: dict[tuple[str, str], dict[str, Any]] = {}
    for payload in _manifest_asset_payloads(snapshot, rows):
        identity = _agent_asset_identity(payload, files)
        if identity in mapped:
            raise AgentAssetError(
                "asset_layer_merge_conflict",
                f"{layer} 层内资产身份冲突：{identity[0]}:{identity[1]}",
                details={
                    "layer": layer,
                    "asset_type": identity[0],
                    "identity": identity[1],
                },
            )
        mapped[identity] = payload
    return mapped


def _layer_descriptor(
    layer: str, snapshot: AgentAssetSnapshot
) -> dict[str, Any]:
    manifest = snapshot.manifest_json or {}
    return {
        "layer": layer,
        "source_id": snapshot.source_id,
        "repo_url": manifest.get("repo_url"),
        "requested_ref": snapshot.requested_ref,
        "resolved_commit": snapshot.resolved_commit,
        "asset_snapshot_id": snapshot.id,
        "bundle_digest": snapshot.bundle_digest,
        "tree_digest": snapshot.tree_digest,
        "bundle_size": snapshot.bundle_size,
        "asset_count": snapshot.asset_count,
        "file_count": snapshot.file_count,
        "source_mode": bool(manifest.get("source_mode")),
        "validation": manifest.get("source_validation"),
    }


def snapshot_asset_layers(snapshot: AgentAssetSnapshot) -> dict[str, Any]:
    """Layer provenance for status/results, synthesizing base-only snapshots.

    Snapshots frozen before issue #493 have no ``asset_layers`` block. They are
    still a valid base-only effective set, so the read model exposes one base
    layer instead of dropping provenance entirely.
    """

    layers = (snapshot.manifest_json or {}).get("asset_layers")
    if isinstance(layers, dict) and layers:
        return layers
    return {
        "version": LAYER_MERGE_VERSION,
        "base": _layer_descriptor("base", snapshot),
        "overlay": None,
        "effective": {
            "asset_count": snapshot.asset_count,
            "file_count": snapshot.file_count,
            "tree_digest": snapshot.tree_digest,
        },
        "synthesized": True,
    }


def _layer_request_digest(
    base: AgentAssetSnapshot | None,
    overlay: AgentAssetSnapshot,
    runtime_key: str,
) -> str:
    document = {
        "layer_merge_version": LAYER_MERGE_VERSION,
        "runtime": runtime_key,
        "base": (
            {
                "snapshot_id": base.id,
                "request_digest": base.request_digest,
                "selection_digest": base.selection_digest,
            }
            if base is not None
            else None
        ),
        "overlay": {
            "snapshot_id": overlay.id,
            "request_digest": overlay.request_digest,
            "selection_digest": overlay.selection_digest,
        },
    }
    payload = json.dumps(
        document, ensure_ascii=False, separators=(",", ":"), sort_keys=True
    ).encode("utf-8")
    return _digest(payload)


def _layer_prerequisites_digest(snapshot: AgentAssetSnapshot) -> dict[str, Any]:
    prerequisites = (snapshot.manifest_json or {}).get("runtime_prerequisites") or {}
    return {
        key: prerequisites.get(key)
        for key in ("install_command", "init_command", "runtime")
    }


def _layer_selection_digest(
    base: AgentAssetSnapshot | None,
    overlay: AgentAssetSnapshot,
    runtime_key: str,
) -> str:
    # The source ids and runtime prerequisites are part of the identity: two
    # registered sources may serve the same repository/commit with different
    # credentials or install/init commands, and their effective snapshots must
    # not collide on the (tenant, source, selection_digest) unique key.
    document = {
        "layer_merge_version": LAYER_MERGE_VERSION,
        "runtime": runtime_key,
        "base": (
            {
                "selection_digest": base.selection_digest,
                "source_id": base.source_id,
                "prerequisites": _layer_prerequisites_digest(base),
            }
            if base is not None
            else None
        ),
        "overlay": {
            "selection_digest": overlay.selection_digest,
            "source_id": overlay.source_id,
            "prerequisites": _layer_prerequisites_digest(overlay),
        },
    }
    payload = json.dumps(
        document, ensure_ascii=False, separators=(",", ":"), sort_keys=True
    ).encode("utf-8")
    return _digest(payload)


def _layer_snapshot_matches(
    snapshot: AgentAssetSnapshot,
    base: AgentAssetSnapshot | None,
    overlay: AgentAssetSnapshot,
) -> bool:
    layers = (snapshot.manifest_json or {}).get("asset_layers") or {}
    if layers.get("version") != LAYER_MERGE_VERSION:
        return False
    base_layer = layers.get("base") or {}
    overlay_layer = layers.get("overlay") or {}
    expected_base = base.id if base is not None else None
    return (
        base_layer.get("asset_snapshot_id") == expected_base
        and overlay_layer.get("asset_snapshot_id") == overlay.id
    )


def _layer_runtime_prerequisites(
    base: AgentAssetSnapshot | None, overlay: AgentAssetSnapshot
) -> dict[str, str]:
    """The effective runtime setup, merged per key with overlay precedence.

    The merged bundle is materialized as frozen files, so ``init`` is
    informational only; keeping the base install when the overlay declares no
    install preserves the CLI the base generated assets were produced with.
    """

    prerequisites: dict[str, str] = {}
    for snapshot in (base, overlay):
        if snapshot is None:
            continue
        layer_prerequisites = (snapshot.manifest_json or {}).get(
            "runtime_prerequisites"
        ) or {}
        for key in ("install_command", "init_command", "runtime"):
            if layer_prerequisites.get(key):
                prerequisites[key] = layer_prerequisites[key]
    return prerequisites


def _layer_runtime_artifacts(
    base: AgentAssetSnapshot | None, overlay: AgentAssetSnapshot
) -> tuple[list[dict[str, Any]], str | None]:
    entries: list[dict[str, Any]] = []
    seen: set[str] = set()
    error: str | None = None
    overlay_install = bool(
        ((overlay.manifest_json or {}).get("runtime_prerequisites") or {}).get(
            "install_command"
        )
    )
    # The layer whose install command wins must supply the matching artifact
    # when both declare the same filename.
    ordered = (overlay, base) if overlay_install else (base, overlay)
    for snapshot in ordered:
        if snapshot is None:
            continue
        manifest = snapshot.manifest_json or {}
        for entry in manifest.get("runtime_artifacts") or []:
            if not isinstance(entry, dict):
                continue
            filename = str(entry.get("filename") or "")
            if not filename or filename in seen:
                continue
            seen.add(filename)
            entries.append(dict(entry))
        if error is None and manifest.get("runtime_artifacts_error"):
            error = str(manifest["runtime_artifacts_error"])
    return entries, error


def merge_asset_layers(
    session: Session,
    *,
    base_snapshot_id: str | None,
    overlay_snapshot_id: str,
    runtime_key: str,
    created_by: str,
    object_store: ObjectStore | None = None,
    settings: Settings | None = None,
) -> tuple[AgentAssetSnapshot, list[AgentAsset], bool]:
    """Merge a base and an overlay snapshot into one effective asset snapshot.

    Both layers are immutable snapshots resolved and validated independently;
    the overlay wins on the stable identity (skill directory, command runtime
    path, subagent frontmatter name). The effective bundle is the only one the
    runner materializes, so Claude Code's native scope precedence never decides
    the winner.
    """

    settings = settings or get_settings()
    _validate_runtime(runtime_key)
    base = get_snapshot(session, base_snapshot_id) if base_snapshot_id else None
    overlay = get_snapshot(session, overlay_snapshot_id)
    for layer_name, snapshot in (("base", base), ("overlay", overlay)):
        if snapshot is None:
            continue
        if snapshot.tenant_id != str(DEFAULT_TENANT_ID):
            raise AgentAssetError(
                "asset_snapshot_missing", f"未知资产快照：{snapshot.id}", status=404
            )
        if snapshot.runtime_key != runtime_key:
            raise AgentAssetError(
                "asset_layer_invalid",
                f"{layer_name} 层运行时 {snapshot.runtime_key} 与请求 {runtime_key} 不一致",
                field="runtime_key",
            )

    # The effective snapshot is the candidate identity: the overlay source and
    # commit are what the caller requested. The base source/commit live in
    # ``asset_layers.base`` so run summaries, comparison and self-evolution see
    # the candidate commit, not the base commit.
    primary = overlay
    request_digest = _layer_request_digest(base, overlay, runtime_key)
    selection_digest = _layer_selection_digest(base, overlay, runtime_key)
    # Request digest is computed before any bundle read, but the base/overlay
    # snapshot rows can have their request digest backfilled by another launch
    # shape. The selection digest is content-stable, so check it too and never
    # re-merge an existing effective set.
    existing = session.scalar(
        select(AgentAssetSnapshot)
        .where(
            AgentAssetSnapshot.tenant_id == str(DEFAULT_TENANT_ID),
            AgentAssetSnapshot.source_id == primary.source_id,
            (
                (AgentAssetSnapshot.request_digest == request_digest)
                | (AgentAssetSnapshot.selection_digest == selection_digest)
            ),
        )
        .order_by(AgentAssetSnapshot.created_at.desc())
        .limit(1)
    )
    if existing is not None and _layer_snapshot_matches(existing, base, overlay):
        return existing, snapshot_assets(session, existing.id), False

    store = object_store or _object_store(settings)
    base_rows = snapshot_assets(session, base.id) if base is not None else []
    overlay_rows = snapshot_assets(session, overlay.id)
    base_files, base_modes = (
        _snapshot_bundle_files(base, store, layer="base")
        if base is not None
        else ({}, {})
    )
    overlay_files, overlay_modes = _snapshot_bundle_files(
        overlay, store, layer="overlay"
    )
    base_map = (
        _layer_asset_map("base", base, base_files, base_rows)
        if base is not None
        else {}
    )
    overlay_map = _layer_asset_map("overlay", overlay, overlay_files, overlay_rows)

    merged: dict[tuple[str, str], tuple[str, dict[str, Any]]] = {
        identity: ("base", payload) for identity, payload in base_map.items()
    }
    merged.update(
        {identity: ("overlay", payload) for identity, payload in overlay_map.items()}
    )

    files: dict[str, bytes] = {}
    modes: dict[str, str] = {}
    effective_assets: list[dict[str, Any]] = []
    for identity, (layer_name, payload) in sorted(
        merged.items(), key=lambda item: (item[0][0], item[0][1])
    ):
        layer_snapshot = base if layer_name == "base" else overlay
        layer_files = base_files if layer_name == "base" else overlay_files
        layer_modes = base_modes if layer_name == "base" else overlay_modes
        layer_manifest = layer_snapshot.manifest_json or {}
        asset_files: list[dict[str, Any]] = []
        for item in payload.get("files") or []:
            if not isinstance(item, dict):
                raise AgentAssetError(
                    "asset_bundle_invalid",
                    "资产文件描述无效",
                    field="asset_snapshot",
                )
            destination = str(item.get("path") or "")
            content = layer_files.get(destination)
            if content is None:
                raise AgentAssetError(
                    "asset_bundle_invalid",
                    f"资产包缺少文件：{destination}",
                    field="asset_snapshot",
                )
            if destination in files:
                raise AgentAssetError(
                    "asset_layer_merge_conflict",
                    f"跨层资产文件映射冲突：{destination}",
                    details={
                        "layer": layer_name,
                        "path": destination,
                        "identity": list(identity),
                    },
                )
            digest = _digest(content)
            files[destination] = content
            modes[destination] = layer_modes.get(
                destination, str(item.get("mode") or "100644")
            )
            asset_files.append(
                {
                    "path": destination,
                    "sha256": digest,
                    "size": len(content),
                    "mode": modes[destination],
                }
            )
        if not asset_files:
            raise AgentAssetError(
                "asset_empty",
                f"资产没有文件：{payload.get('path')}",
                details={"path": payload.get("path")},
            )
        provenance = {
            "layer": layer_name,
            "source_id": layer_snapshot.source_id,
            "repo_url": layer_manifest.get("repo_url"),
            "resolved_commit": layer_snapshot.resolved_commit,
            "asset_snapshot_id": layer_snapshot.id,
        }
        content_digest = _digest(
            "\n".join(
                f"{item['path']}\0{item['sha256']}" for item in asset_files
            ).encode("utf-8")
        )
        metadata = {
            **dict(payload.get("metadata") or {}),
            **provenance,
            "file_count": len(asset_files),
            "size": sum(item["size"] for item in asset_files),
        }
        effective_assets.append(
            {
                "asset_type": payload.get("asset_type"),
                "name": payload.get("name"),
                "path": payload.get("path"),
                "content_digest": content_digest,
                "files": asset_files,
                "metadata": metadata,
                **provenance,
            }
        )

    if len(files) > MAX_ASSET_FILES:
        raise AgentAssetError(
            "asset_count_exceeded",
            f"合并后的资产文件数 {len(files)} 超过上限 {MAX_ASSET_FILES}",
            details={"count": len(files)},
        )
    total_bytes = sum(len(content) for content in files.values())
    if total_bytes > MAX_ASSET_BYTES:
        raise AgentAssetError(
            "asset_size_exceeded",
            f"合并后的资产总大小 {total_bytes} 超过上限 {MAX_ASSET_BYTES}",
            details={"bytes": total_bytes},
        )
    issues = ClaudeCodeAdapter().validate_assets(AssetSnapshot(files=files))
    if issues:
        raise AgentAssetError(
            "asset_invalid",
            "合并后的 Agent 资产快照校验失败",
            details={"issues": [issue.__dict__ for issue in issues]},
        )
    tree_digest = _digest(
        "\n".join(
            f"{path}\0{_digest(files[path])}" for path in sorted(files)
        ).encode("utf-8")
    )

    snapshot_id = new_id()
    asset_files_manifest = [
        {
            "path": path,
            "sha256": _digest(files[path]),
            "size": len(files[path]),
            "mode": modes.get(path, "100644"),
        }
        for path in sorted(files)
    ]
    bundle_doc = {
        "schema_version": ASSET_BUNDLE_SCHEMA,
        "snapshot_id": snapshot_id,
        "resolved_commit": primary.resolved_commit,
        "tree_digest": tree_digest,
        "files": [
            {
                **item,
                "content_base64": base64.b64encode(files[item["path"]]).decode("ascii"),
            }
            for item in asset_files_manifest
        ],
    }
    raw = json.dumps(bundle_doc, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    bundle = gzip.compress(raw, compresslevel=9, mtime=0)
    bundle_digest = _digest(bundle)
    key = _bundle_key(str(DEFAULT_TENANT_ID), snapshot_id)
    try:
        store.put_bytes(key, bundle, content_type="application/gzip")
    except ObjectStoreError as error:
        raise AgentAssetError(
            "object_store_unavailable",
            f"资产包上传失败：{error}",
            status=503,
            field="asset_snapshot",
        ) from error

    runtime_prerequisites = _layer_runtime_prerequisites(base, overlay)
    runtime_artifacts, runtime_artifacts_error = _layer_runtime_artifacts(base, overlay)
    install_command = str(runtime_prerequisites.get("install_command") or "").strip()
    runtime_setup = (
        {
            "install_command": install_command,
            "init_command": str(runtime_prerequisites.get("init_command") or "").strip(),
        }
        if install_command
        else {}
    )
    layers_doc = {
        "version": LAYER_MERGE_VERSION,
        "base": _layer_descriptor("base", base) if base is not None else None,
        "overlay": _layer_descriptor("overlay", overlay),
        "effective": {
            "asset_count": len(effective_assets),
            "file_count": len(files),
            "tree_digest": tree_digest,
        },
    }
    overlay_manifest = overlay.manifest_json or {}
    base_manifest = (base.manifest_json or {}) if base is not None else {}
    manifest = {
        "schema_version": ASSET_BUNDLE_SCHEMA,
        "files": asset_files_manifest,
        "assets": effective_assets,
        "validation": {
            "runtime_key": runtime_key,
            "adapter_version": ClaudeCodeAdapter.adapter_version,
            "ok": True,
        },
        "tree_digest": tree_digest,
        "resolved_commit": primary.resolved_commit,
        "runtime_prerequisites": runtime_prerequisites,
        "runtime_setup": runtime_setup,
        "load_test": overlay_manifest.get("load_test") or base_manifest.get("load_test") or {},
        "runtime_artifacts": runtime_artifacts,
        "runtime_artifacts_error": runtime_artifacts_error,
        # The effective bundle is materialized as frozen files. The runner must
        # not rebuild a layer from source: only the merged tree is authoritative
        # and it already contains each layer's validated generated assets.
        "source_mode": False,
        "repo_url": overlay_manifest.get("repo_url") or base_manifest.get("repo_url"),
        "asset_layers": layers_doc,
    }
    snapshot = AgentAssetSnapshot(
        id=snapshot_id,
        tenant_id=str(DEFAULT_TENANT_ID),
        source_id=primary.source_id,
        requested_ref=primary.requested_ref,
        resolved_commit=primary.resolved_commit,
        selection_mode="explicit",
        scan_paths_json=list(primary.scan_paths_json or []),
        selection_json=[
            {
                "asset_type": asset["asset_type"],
                "path": asset["path"],
                "name": asset["name"],
                "layer": asset["layer"],
                "source_id": asset["source_id"],
                "resolved_commit": asset["resolved_commit"],
            }
            for asset in effective_assets
        ],
        selection_digest=selection_digest,
        request_digest=request_digest,
        tree_digest=tree_digest,
        bundle_key=key,
        bundle_digest=bundle_digest,
        bundle_size=len(bundle),
        file_count=len(files),
        asset_count=len(effective_assets),
        runtime_key=runtime_key,
        manifest_json=manifest,
        created_by=created_by[:128],
    )
    session.add(snapshot)
    session.flush()
    for index, asset in enumerate(effective_assets):
        session.add(
            AgentAsset(
                tenant_id=str(DEFAULT_TENANT_ID),
                snapshot_id=snapshot_id,
                asset_type=asset["asset_type"],
                name=asset["name"],
                path=asset["path"],
                content_digest=asset["content_digest"],
                metadata_json={
                    **asset["metadata"],
                    "description": asset["metadata"].get("description", ""),
                    "files": asset["files"],
                },
                ordinal=index,
            )
        )
    try:
        session.commit()
    except IntegrityError:
        session.rollback()
        winner = session.scalar(
            select(AgentAssetSnapshot).where(
                AgentAssetSnapshot.tenant_id == str(DEFAULT_TENANT_ID),
                AgentAssetSnapshot.source_id == primary.source_id,
                AgentAssetSnapshot.selection_digest == selection_digest,
            )
        )
        if winner is None or not _layer_snapshot_matches(winner, base, overlay):
            raise
        return winner, snapshot_assets(session, winner.id), False
    session.refresh(snapshot)
    return snapshot, snapshot_assets(session, snapshot.id), True


def _source_validation_cache_key(
    source_id: str, commit: str, prerequisites: dict[str, Any]
) -> str:
    document = {
        "version": SOURCE_VALIDATION_VERSION,
        "source_id": source_id,
        "commit": commit,
        "install_command": prerequisites.get("install_command"),
        "init_command": prerequisites.get("init_command"),
        "runtime": prerequisites.get("runtime"),
    }
    payload = json.dumps(
        document, ensure_ascii=False, separators=(",", ":"), sort_keys=True
    ).encode("utf-8")
    return _digest(payload)


def _cached_source_validation(key: str) -> dict[str, Any] | None:
    now = time.monotonic()
    with _SOURCE_VALIDATION_CACHE_LOCK:
        for candidate, (expires_at, _result) in list(
            _SOURCE_VALIDATION_CACHE.items()
        ):
            if expires_at <= now:
                _SOURCE_VALIDATION_CACHE.pop(candidate, None)
        entry = _SOURCE_VALIDATION_CACHE.get(key)
        if entry is None:
            return None
        return copy.deepcopy(entry[1])


def _store_source_validation(key: str, result: dict[str, Any]) -> None:
    with _SOURCE_VALIDATION_CACHE_LOCK:
        now = time.monotonic()
        for candidate, (expires_at, _result) in list(
            _SOURCE_VALIDATION_CACHE.items()
        ):
            if expires_at <= now:
                _SOURCE_VALIDATION_CACHE.pop(candidate, None)
        while len(_SOURCE_VALIDATION_CACHE) >= _SOURCE_VALIDATION_CACHE_MAX_ENTRIES:
            oldest = next(iter(_SOURCE_VALIDATION_CACHE), None)
            if oldest is None:
                break
            _SOURCE_VALIDATION_CACHE.pop(oldest, None)
        _SOURCE_VALIDATION_CACHE[key] = (
            now + _SOURCE_VALIDATION_CACHE_TTL_SECONDS,
            copy.deepcopy(result),
        )


def _source_validation_lock(key: str) -> threading.Lock:
    with _SOURCE_VALIDATION_CACHE_LOCK:
        return _SOURCE_VALIDATION_LOCKS.setdefault(key, threading.Lock())


def resolve_assets(
    session: Session,
    *,
    source_id: str,
    requested_ref: str | None,
    paths: list[str],
    types: dict[str, str] | None = None,
    runtime_key: str = "claude-code",
    created_by: str,
    client: GitHubClient | None = None,
    object_store: ObjectStore | None = None,
    settings: Settings | None = None,
) -> tuple[AgentAssetSnapshot, list[AgentAsset], bool]:
    """Freeze the selected assets; return ``(snapshot, assets, created)``."""

    settings = settings or get_settings()
    _validate_runtime(runtime_key)
    source = get_source(session, source_id)
    ref = (requested_ref or source.default_ref).strip()
    if not ref:
        raise AgentAssetError("ref_required", "评测 Ref 不能为空", field="requested_ref")
    owns_client = client is None
    if client is None:
        client = GitHubClient(
            token=_client_token(session, source, settings),
            api_url=settings.github_api_url,
        )
    try:
        owner, repo = parse_repo_url(source.repo_url)
        # Issue #467: resolve the ref once, then try the request cache before
        # the expensive tree/blob scan. A branch move produces a new commit and
        # therefore a cache miss; a source edit changes the digest inputs.
        commit = client.resolve_commit(owner, repo, ref)
        # A source with administrator-configured install/init commands is a
        # CLI-generated source. The runner rebuilds its `.claude` tree from the
        # resolved commit, so the source inputs must be known before the
        # generated assets and selection are computed (issue #488).
        runtime_prerequisites = dict(source.runtime_prerequisites_json or {})
        source_mode = bool(runtime_prerequisites)
        request_digest = _request_digest(
            source,
            ref=ref,
            commit=commit,
            paths=paths,
            types=types,
            runtime_key=runtime_key,
        )
        cached = session.scalar(
            select(AgentAssetSnapshot)
            .where(
                AgentAssetSnapshot.tenant_id == str(DEFAULT_TENANT_ID),
                AgentAssetSnapshot.source_id == source.id,
                AgentAssetSnapshot.request_digest == request_digest,
            )
            .order_by(AgentAssetSnapshot.created_at.desc())
            .limit(1)
        )
        if (
            cached is not None
            and not (cached.manifest_json or {}).get("runtime_artifacts_error")
            and _snapshot_validation_matches(
                cached, commit=commit, source_mode=source_mode
            )
        ):
            # A partial artifact snapshot is an intentional retry input (see
            # the pending digest below); never freeze its missing files in the
            # request cache. It is re-scanned and retried instead.
            # Keep the source's "last scanned" view fresh without touching the
            # snapshot itself or re-running the scan.
            source.last_scanned_commit = commit
            session.commit()
            return cached, snapshot_assets(session, cached.id), False
        scan = scan_repository(
            client=client,
            repo_url=source.repo_url,
            requested_ref=ref,
            scan_paths=list(source.scan_paths_json or []),
            commit=commit,
        )
        commit = scan.resolved_commit
        blobs = {entry.path: entry for entry in scan.tree_entries if entry.entry_type == "blob"}
        validation_result: dict[str, Any] | None = None
        source_archive: bytes | None = None
        expected_generated = _stated_generated_paths(source) if source_mode else set()
        if source_mode:
            # Issue #488: validation runs install/init for up to 240s per
            # command. Release the read transaction first so the API worker
            # does not sit idle-in-transaction for the whole build; the source
            # fields needed below are captured before the commit.
            source_repo_url = source.repo_url
            source_id = source.id
            session.commit()
            # The archive is downloaded once and uploaded only when a new
            # snapshot is actually created.
            source_archive = client.archive(
                owner, repo, commit, max_bytes=MAX_SOURCE_ARCHIVE_BYTES
            )
            # Issue #493: validation is keyed by source + commit + commands so
            # a different asset_paths selection over the same frozen commit
            # reuses one install/init result. The per-key lock makes concurrent
            # resolves for the same key single-flight in this process.
            validation_key = _source_validation_cache_key(
                source_id, commit, runtime_prerequisites
            )
            with _source_validation_lock(validation_key):
                validation_result = _cached_source_validation(validation_key)
                if validation_result is None:
                    validation_result = _validate_source_setup(
                        source_archive,
                        prerequisites=runtime_prerequisites,
                        repo_url=source_repo_url,
                        requested_ref=ref,
                        commit=commit,
                    )
                    if validation_result.get("status") == "passed":
                        _store_source_validation(validation_key, validation_result)
                else:
                    # The cached generated tree belongs to this source/commit,
                    # but the display ref is per request: never freeze the ref
                    # from the first launch that warmed the cache.
                    validation_result = dict(validation_result)
                    validation_result["repo_url"] = source_repo_url
                    validation_result["requested_ref"] = ref
                    validation_result["resolved_commit"] = commit
            generated_assets, generated_files = _generated_assets_from_load_test(
                validation_result
            )
        else:
            generated_assets, generated_files = _generated_source_assets(source)
        _check_generated_conflicts(scan.assets, generated_assets, blobs, generated_files)
        try:
            selected = _select_assets(
                scan=scan,
                blobs=blobs,
                paths=paths,
                types=types,
                generated_assets=generated_assets,
                generated_files=generated_files,
            )
        except AgentAssetError as error:
            missing = (
                _expected_generated_selection_error(error, paths, expected_generated)
                if source_mode
                else []
            )
            if not missing:
                raise
            validation_log = _validation_log_tail(validation_result or {})
            message = (
                "按所选版本构建资产失败（阶段：init，commit "
                f"{commit[:12]}）：初始化成功但未生成所选资产："
                + "、".join(missing[:5])
            )
            if validation_log and validation_log not in message:
                message = f"{message}\n{validation_log}"
            raise AgentAssetError(
                "asset_source_init_incomplete",
                message,
                status=422,
                details={
                    "asset_phase": "init",
                    "resolved_commit": commit,
                    "missing": missing[:20],
                    "log_tail": validation_log,
                },
            ) from error
        selected = _merge_generated_assets(selected, generated_assets)
        install_command = str(runtime_prerequisites.get("install_command") or "")
        runtime_artifact_urls = extract_artifact_urls(install_command)
        digest_ok = _selection_digest(
            commit,
            runtime_key,
            selected,
            generated_files,
            source_mode=source_mode,
            runtime_artifact_urls=runtime_artifact_urls,
            runtime_artifact_cache_state="ok" if runtime_artifact_urls else None,
        )
        existing = session.scalar(
            select(AgentAssetSnapshot).where(
                AgentAssetSnapshot.tenant_id == str(DEFAULT_TENANT_ID),
                AgentAssetSnapshot.source_id == source.id,
                AgentAssetSnapshot.selection_digest == digest_ok,
            )
        )
        pending: AgentAssetSnapshot | None = None
        pending_digest: str | None = None
        if existing is None and runtime_artifact_urls:
            # Snapshots frozen before the ok/pending split have neither marker.
            # A complete one is reusable; a partial/error one is the pending
            # input for the retry below, so rollover does not re-download the
            # already cached files.
            legacy_digest = _selection_digest(
                commit,
                runtime_key,
                selected,
                generated_files,
                source_mode=source_mode,
                runtime_artifact_urls=runtime_artifact_urls,
            )
            legacy = session.scalar(
                select(AgentAssetSnapshot).where(
                    AgentAssetSnapshot.tenant_id == str(DEFAULT_TENANT_ID),
                    AgentAssetSnapshot.source_id == source.id,
                    AgentAssetSnapshot.selection_digest == legacy_digest,
                )
            )
            if legacy is not None:
                legacy_manifest = legacy.manifest_json or {}
                legacy_artifacts = legacy_manifest.get("runtime_artifacts")
                if legacy_manifest.get("runtime_artifacts_error"):
                    pending = legacy
                    pending_digest = legacy_digest
                elif legacy_artifacts:
                    existing = legacy
        if existing is not None and not _snapshot_validation_matches(
            existing, commit=commit, source_mode=source_mode
        ):
            # Defensive: a snapshot without current validation must be
            # re-resolved and validated instead of reused.
            existing = None
        if existing is not None:
            # A repeated resolve is still a successful scan: keep the source
            # view consistent even when no new bundle is written. Backfill the
            # request cache key for rows created before this revision.
            existing.request_digest = request_digest
            source.last_scanned_commit = commit
            source.status = _source_status(source, scan.assets)
            source.last_scan_json = _scan_payload(scan, ref)
            session.commit()
            return existing, snapshot_assets(session, existing.id), False

        if pending is None and runtime_artifact_urls:
            pending_digest = _selection_digest(
                commit,
                runtime_key,
                selected,
                generated_files,
                source_mode=source_mode,
                runtime_artifact_urls=runtime_artifact_urls,
                runtime_artifact_cache_state="pending",
            )
            pending = session.scalar(
                select(AgentAssetSnapshot).where(
                    AgentAssetSnapshot.tenant_id == str(DEFAULT_TENANT_ID),
                    AgentAssetSnapshot.source_id == source.id,
                    AgentAssetSnapshot.selection_digest == pending_digest,
                )
            )
        if pending is not None and not _snapshot_validation_matches(
            pending, commit=commit, source_mode=source_mode
        ):
            # The pending artifact retry must also be validated at this commit.
            pending = None
            pending_digest = None

        snapshot_id = new_id()
        store = object_store or _object_store(settings)
        runtime_artifacts: list[dict] = []
        runtime_artifacts_error: str | None = None
        if source_mode and runtime_artifact_urls:
            # Issue #452 follow-up: mirror the CLI tarball named by this
            # source's own install command, so a new evolution object needs no
            # platform-wide GitHub Secret. A failed download records a pending
            # snapshot; the next resolve retries only the missing files.
            existing_entries: list[dict] = []
            if pending is not None:
                existing_entries = [
                    entry
                    for entry in (pending.manifest_json or {}).get("runtime_artifacts") or []
                    if isinstance(entry, dict)
                ]
            existing_filenames = {
                str(entry.get("filename"))
                for entry in existing_entries
                if entry.get("filename")
            }
            new_entries, runtime_artifacts_error = cache_runtime_artifacts_from_command(
                store,
                install_command,
                prefix=settings.runtime_artifact_prefix,
                skip_filenames=existing_filenames,
            )
            runtime_artifacts = existing_entries + new_entries
            if pending is not None and runtime_artifacts_error:
                # The retry failed again: reuse the pending snapshot rather
                # than creating one duplicate per resolve.
                source.last_scanned_commit = commit
                source.status = _source_status(source, scan.assets)
                source.last_scan_json = _scan_payload(scan, ref)
                session.commit()
                return pending, snapshot_assets(session, pending.id), False
            digest = digest_ok if runtime_artifacts_error is None else pending_digest
        else:
            digest = digest_ok
        # M8-22: a source with administrator-configured install/init commands is
        # a CLI-generated source. Its generated `.claude` tree depends on the
        # selected ref, so evaluation must rebuild it from the resolved commit
        # instead of injecting the load-test snapshot generated from the
        # default branch. Issue #488: the archive was downloaded before
        # validation; upload it only now that a new snapshot will be written.
        source_archive_key: str | None = None
        if source_mode and source_archive is not None:
            source_archive_key = _source_archive_key(
                str(DEFAULT_TENANT_ID), owner, repo, commit
            )
            try:
                store.put_bytes(
                    source_archive_key, source_archive, content_type="application/gzip"
                )
            except ObjectStoreError as error:
                raise AgentAssetError(
                    "object_store_unavailable",
                    f"源码包上传失败：{error}",
                    status=503,
                    field="asset_snapshot",
                ) from error
        modes = {entry.path: entry.mode for entry in scan.tree_entries}
        files, assets_payload, tree_digest = _pack_assets(
            source=source,
            commit=commit,
            scan=scan,
            blobs=blobs,
            selected=selected,
            runtime_key=runtime_key,
            settings=settings,
            client=client,
            modes=modes,
            generated_files=generated_files,
        )
        bundle_doc = {
            "schema_version": ASSET_BUNDLE_SCHEMA,
            "snapshot_id": snapshot_id,
            "resolved_commit": commit,
            "tree_digest": tree_digest,
            "files": [
                {
                    "path": path,
                    "sha256": _digest(files[path]),
                    "size": len(files[path]),
                    "mode": modes.get(path, "100644"),
                    "content_base64": base64.b64encode(files[path]).decode("ascii"),
                }
                for path in sorted(files)
            ],
        }
        raw = json.dumps(bundle_doc, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
        bundle = gzip.compress(raw, compresslevel=9, mtime=0)
        bundle_digest = _digest(bundle)
        key = _bundle_key(str(DEFAULT_TENANT_ID), snapshot_id)
        try:
            store.put_bytes(key, bundle, content_type="application/gzip")
        except ObjectStoreError as error:
            raise AgentAssetError(
                "object_store_unavailable",
                f"资产包上传失败：{error}",
                status=503,
                field="asset_snapshot",
            ) from error

        # Issue #488: a source-mode snapshot freezes the load test that actually
        # ran at the resolved commit; the source's stored result stays the
        # operator's default-ref record and is never overwritten here.
        load_test = load_test_view(
            validation_result if source_mode else (source.load_test_json or {})
        )
        source_validation = (
            {
                "version": SOURCE_VALIDATION_VERSION,
                "resolved_commit": commit,
                "status": "passed",
                "ran_at": (validation_result or {}).get("ran_at"),
                "duration_seconds": (validation_result or {}).get("duration_seconds"),
            }
            if source_mode
            else None
        )
        manifest = {
            "schema_version": ASSET_BUNDLE_SCHEMA,
            "files": [
                {
                    "path": path,
                    "sha256": _digest(files[path]),
                    "size": len(files[path]),
                    "mode": modes.get(path, "100644"),
                }
                for path in sorted(files)
            ],
            "assets": assets_payload,
            "validation": {
                "runtime_key": runtime_key,
                "adapter_version": ClaudeCodeAdapter.adapter_version,
                "ok": True,
            },
            "tree_digest": tree_digest,
            "resolved_commit": commit,
            "runtime_prerequisites": runtime_prerequisites,
            "load_test": load_test,
            # Issue #488: record that the generated assets were produced by
            # install+init at this exact commit. Omitted for non-source
            # snapshots so their manifest shape stays unchanged.
            **({"source_validation": source_validation} if source_validation else {}),
            # M8-10: the runner consumes this from the frozen run payload, so
            # freeze it here with the rest of the preparation inputs.
            "runtime_setup": runtime_setup_view(
                {"runtime_prerequisites": runtime_prerequisites, "load_test": load_test}
            ),
            # Issue #452 follow-up: the artifact set is frozen with the source
            # snapshot. The API presigns these immutable objects per task; no
            # global RUNTIME_ARTIFACTS entry is required.
            "runtime_artifacts": runtime_artifacts,
            "runtime_artifacts_error": runtime_artifacts_error,
            # M8-22: the runner rebuilds a CLI-generated `.claude` tree from
            # this pinned source archive instead of injecting `files`. The
            # archive is served through a short-lived presigned URL at dispatch
            # so no runner host ever stores a long-term Git credential.
            "source_mode": source_mode,
            "repo_url": source.repo_url,
            "source_archive_key": source_archive_key,
            "source_archive_digest": (
                _digest(source_archive) if source_archive is not None else None
            ),
            "source_archive_size": (
                len(source_archive) if source_archive is not None else None
            ),
        }
        snapshot = AgentAssetSnapshot(
            id=snapshot_id,
            tenant_id=str(DEFAULT_TENANT_ID),
            source_id=source.id,
            requested_ref=ref,
            resolved_commit=commit,
            selection_mode="explicit",
            scan_paths_json=list(source.scan_paths_json or []),
            selection_json=[
                {
                    "asset_type": asset.asset_type,
                    "path": asset.path,
                    "name": asset.name,
                    **({"generated": True} if asset.metadata.get("generated") else {}),
                }
                for asset in sorted(selected, key=lambda item: (item.asset_type, item.path))
            ],
            selection_digest=digest,
            request_digest=request_digest,
            tree_digest=tree_digest,
            bundle_key=key,
            bundle_digest=bundle_digest,
            bundle_size=len(bundle),
            file_count=len(files),
            asset_count=len(selected),
            runtime_key=runtime_key,
            manifest_json=manifest,
            created_by=created_by[:128],
        )
        session.add(snapshot)
        # Explicit flush: the composite FK (tenant_id, snapshot_id) is not
        # backed by a relationship, so insert the parent before its children.
        session.flush()
        for index, asset in enumerate(assets_payload):
            session.add(
                AgentAsset(
                    tenant_id=str(DEFAULT_TENANT_ID),
                    snapshot_id=snapshot_id,
                    asset_type=asset["asset_type"],
                    name=asset["name"],
                    path=asset["path"],
                    content_digest=asset["content_digest"],
                    metadata_json={
                        **asset["metadata"],
                        "description": asset["metadata"].get("description", ""),
                        "files": asset["files"],
                    },
                    ordinal=index,
                )
            )
        source.last_scanned_commit = commit
        source.status = _source_status(source, scan.assets)
        source.last_scan_json = _scan_payload(scan, ref)
        try:
            session.commit()
        except IntegrityError:
            # A parallel resolve won the unique(tenant, source, selection)
            # race; return the winner instead of a duplicate bundle row.
            session.rollback()
            winner = session.scalar(
                select(AgentAssetSnapshot).where(
                    AgentAssetSnapshot.tenant_id == str(DEFAULT_TENANT_ID),
                    AgentAssetSnapshot.source_id == source.id,
                    AgentAssetSnapshot.selection_digest == digest,
                )
            )
            if winner is None:
                raise
            return winner, snapshot_assets(session, winner.id), False
        session.refresh(snapshot)
        return snapshot, snapshot_assets(session, snapshot.id), True
    finally:
        if owns_client:
            client.close()


# ---------------------------------------------------------------------------
# Serialization for the console / eval run
# ---------------------------------------------------------------------------


def asset_dict(asset: AgentAsset) -> dict[str, Any]:
    return {
        "id": asset.id,
        "snapshot_id": asset.snapshot_id,
        "asset_type": asset.asset_type,
        "name": asset.name,
        "path": asset.path,
        "content_digest": asset.content_digest,
        "metadata": asset.metadata_json,
        "ordinal": asset.ordinal,
    }


def snapshot_dict(snapshot: AgentAssetSnapshot, assets: list[AgentAsset]) -> dict[str, Any]:
    return {
        "id": snapshot.id,
        "source_id": snapshot.source_id,
        "requested_ref": snapshot.requested_ref,
        "resolved_commit": snapshot.resolved_commit,
        "selection_mode": snapshot.selection_mode,
        "selection": snapshot.selection_json,
        "tree_digest": snapshot.tree_digest,
        "bundle_key": snapshot.bundle_key,
        "bundle_digest": snapshot.bundle_digest,
        "bundle_size": snapshot.bundle_size,
        "file_count": snapshot.file_count,
        "asset_count": snapshot.asset_count,
        "runtime_key": snapshot.runtime_key,
        "manifest": snapshot.manifest_json,
        "created_by": snapshot.created_by,
        "created_at": snapshot.created_at.isoformat(timespec="microseconds"),
        "assets": [asset_dict(asset) for asset in assets],
    }


def asset_snapshot_json(snapshot: AgentAssetSnapshot, assets: list[AgentAsset]) -> dict[str, Any]:
    """The frozen part stored on eval_run (no presigned URL)."""

    return {
        # Issue #472: the prepare path re-checks the snapshot by this id at
        # create time, so the frozen descriptor carries it for both the direct
        # create and the template prepare paths.
        "id": snapshot.id,
        "snapshot_id": snapshot.id,
        "source_id": snapshot.source_id,
        "requested_ref": snapshot.requested_ref,
        "resolved_commit": snapshot.resolved_commit,
        "tree_digest": snapshot.tree_digest,
        "bundle_key": snapshot.bundle_key,
        "bundle_digest": snapshot.bundle_digest,
        "bundle_size": snapshot.bundle_size,
        "file_count": snapshot.file_count,
        "asset_count": snapshot.asset_count,
        "runtime_key": snapshot.runtime_key,
        "runtime_prerequisites": (snapshot.manifest_json or {}).get(
            "runtime_prerequisites"
        )
        or {},
        "load_test": (snapshot.manifest_json or {}).get("load_test") or {},
        # M8-10: the runner executes this before starting the task, so it must
        # travel with the frozen snapshot rather than the live source row.
        # An effective base+overlay snapshot freezes an install-only setup; the
        # combined view is authoritative when present.
        "runtime_setup": (snapshot.manifest_json or {}).get("runtime_setup")
        or runtime_setup_view(snapshot.manifest_json),
        # Issue #468: the descriptors are frozen with the snapshot at resolve
        # time. task_asset_payload() presigns these immutable keys per task,
        # so the runner no longer falls back to the global RUNTIME_ARTIFACTS
        # (empty on production) and reports asset_artifacts_unconfigured.
        "runtime_artifacts": (snapshot.manifest_json or {}).get("runtime_artifacts") or [],
        "runtime_artifacts_error": (snapshot.manifest_json or {}).get(
            "runtime_artifacts_error"
        ),
        # M8-22: CLI-generated sources carry the pinned source archive instead
        # of executing the frozen `.claude` files. Older snapshots omit these
        # fields and keep the m8-11 frozen-injection behaviour.
        "source_mode": bool((snapshot.manifest_json or {}).get("source_mode")),
        "repo_url": (snapshot.manifest_json or {}).get("repo_url"),
        "source_archive_key": (snapshot.manifest_json or {}).get("source_archive_key"),
        "source_archive_digest": (snapshot.manifest_json or {}).get("source_archive_digest"),
        "source_archive_size": (snapshot.manifest_json or {}).get("source_archive_size"),
        # Issue #493: the frozen base/overlay provenance of an effective
        # snapshot; a base-only/legacy snapshot gets a synthesized base layer
        # so the runner diagnostics match the status/results read model.
        "asset_layers": snapshot_asset_layers(snapshot),
        "assets": [
            {
                "asset_type": asset.asset_type,
                "name": asset.name,
                "path": asset.path,
                "content_digest": asset.content_digest,
                "metadata": asset.metadata_json,
            }
            for asset in assets
        ],
    }


def source_dict(
    source: AgentAssetSource,
    *,
    credential_mask: str | None = None,
    uses_platform_token: bool = False,
    runtime_artifact_cache: dict[str, Any] | None = None,
) -> dict[str, Any]:
    scan = source.last_scan_json or {}
    return {
        "id": source.id,
        "name": source.name,
        "description": source.description,
        "repo_url": source.repo_url,
        "provider": source.provider,
        "default_ref": source.default_ref,
        "scan_paths": list(source.scan_paths_json or []),
        "selection_mode": source.selection_mode,
        "status": source.status,
        "runtime_prerequisites": source.runtime_prerequisites_json or {},
        "runtime_artifact_cache": runtime_artifact_cache
        or {
            "configured": False,
            "filenames": [],
            "mode": "none",
            "explicit_mount": False,
        },
        "load_test": load_test_view(source.load_test_json or {}),
        "last_scanned_commit": source.last_scanned_commit,
        "last_scan": scan,
        "counts": scan.get("counts", {"skill": 0, "command": 0, "subagent": 0}),
        "credential_mask": credential_mask,
        "uses_platform_token": uses_platform_token,
        "created_at": source.created_at.isoformat(timespec="microseconds"),
        "updated_at": source.updated_at.isoformat(timespec="microseconds"),
    }


def source_credential_mask(session: Session, source: AgentAssetSource) -> str | None:
    if not source.credential_id:
        return None
    credential = session.get(Credential, source.credential_id)
    return credential.secret_mask if credential is not None else None


def task_asset_payload(asset_snapshot: dict[str, Any] | None, settings: Settings) -> dict[str, Any]:
    """Add short-lived presigned URLs to the frozen snapshot metadata."""

    payload = dict(asset_snapshot or {})
    # M8-10: an older run row may predate runtime_setup; keep the key stable so
    # the runner can always check a single field before executing prerequisites.
    payload.setdefault("runtime_setup", {})
    payload.setdefault("source_mode", False)
    # Issue #452 follow-up: the artifact set frozen in the snapshot is
    # authoritative. The platform presigns it per task, so a new asset source
    # needs no platform-wide RUNTIME_ARTIFACTS entry. The global list remains a
    # fallback for old snapshots and an optional operator prewarm.
    install_command = str(
        (payload.get("runtime_setup") or {}).get("install_command")
        or (payload.get("runtime_prerequisites") or {}).get("install_command")
        or ""
    ).strip()
    if install_command:
        frozen_entries = payload.get("runtime_artifacts")
        payload.pop("runtime_artifacts", None)
        presigned: list[dict] = []
        if isinstance(frozen_entries, list) and frozen_entries:
            try:
                presigned = presign_cached_artifacts(settings, frozen_entries)
            except RuntimeArtifactError as error:
                payload["runtime_artifacts_error"] = str(error)
        if presigned:
            payload["runtime_artifacts"] = presigned
        else:
            try:
                artifacts = presign_runtime_artifacts(settings)
            except RuntimeArtifactError as error:
                payload["runtime_artifacts_error"] = str(error)
            else:
                if artifacts:
                    payload["runtime_artifacts"] = artifacts
    key = payload.get("bundle_key")
    source_key = payload.get("source_archive_key")
    if not key and not source_key:
        return payload
    try:
        store = _object_store(settings)
    except (AgentAssetError, ObjectStoreError):
        payload["bundle_error"] = "object_store_unavailable"
        return payload
    if key:
        try:
            payload["bundle_url"] = store.presign_get_url(str(key), expires=3600)
        except (AgentAssetError, ObjectStoreError):
            payload["bundle_error"] = "object_store_unavailable"
    if source_key:
        # M8-22: the runner downloads and extracts this pinned commit archive
        # instead of receiving a Git credential for the asset repository.
        try:
            payload["source_archive_url"] = store.presign_get_url(str(source_key), expires=3600)
        except (AgentAssetError, ObjectStoreError):
            payload["source_archive_error"] = "object_store_unavailable"
    return payload
