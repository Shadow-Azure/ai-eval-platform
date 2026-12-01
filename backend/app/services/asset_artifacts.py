"""Issue #446: runtime CLI artifacts mirrored into the private object store.

CLI-generated asset sources install a CLI from an administrator-declared
tarball. Downloading that tarball from a GitHub release inside every eval
container made batches fail together when the release host returned 503 or
idled out. The platform therefore mirrors each declared artifact into the
private OSS bucket under an immutable version+digest key, presigns a
short-lived internal URL (plus a public-endpoint fallback for fixed runners
outside the VPC) in the task payload, and the runner installs from the local
copy.

``RUNTIME_ARTIFACTS`` is a JSON array of:

``[{"filename": "codespec-1.3.1.tgz", "sha256": "<64 hex>", "url": "https://…"}]``

The deploy pipeline uses the same value to cache the object (``url`` required
there); the API only needs ``filename`` and ``sha256`` to presign the key. The
bucket stays private and no credential reaches a runner.
"""

from __future__ import annotations

import hashlib
import json
import re
import urllib.error
import urllib.request
from collections.abc import Callable
from dataclasses import dataclass
from urllib.parse import unquote, urlparse

from ..config import Settings
from .object_store import ObjectMissing, ObjectStore, ObjectStoreError, object_store_from_settings

RUNTIME_ARTIFACT_PREFIX = "runtime-artifacts/"
MIN_PRESIGN_TTL_SECONDS = 60
MAX_RUNTIME_ARTIFACTS = 8
MAX_RUNTIME_ARTIFACT_BYTES = 256 * 1024 * 1024
DOWNLOAD_TIMEOUT_SECONDS = 120
FILENAME_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$")
SHA256_RE = re.compile(r"^[0-9a-f]{64}$")
HTTP_URL_RE = re.compile(r"^https?://", re.IGNORECASE)
GZIP_SUFFIXES = (".tgz", ".tar.gz", ".gz")
ARCHIVE_SUFFIXES = (".tgz", ".tar.gz", ".tar", ".zip")
ARTIFACT_URL_RE = re.compile(r"https?://[^\s\"'`\\]+", re.IGNORECASE)


class RuntimeArtifactError(Exception):
    """The configured artifact list is invalid or an object is unusable."""


@dataclass(frozen=True)
class RuntimeArtifact:
    """One administrator-declared runtime artifact."""

    filename: str
    sha256: str
    url: str | None = None


@dataclass(frozen=True)
class CachedRuntimeArtifact:
    """Cache result for one artifact (printed by the deploy cache script)."""

    filename: str
    sha256: str
    key: str
    size: int
    uploaded: bool


def artifact_key(
    filename: str,
    sha256: str,
    *,
    prefix: str = RUNTIME_ARTIFACT_PREFIX,
) -> str:
    """Immutable object key: the digest pins the bytes, so updates add keys."""

    normalized = (filename or "").strip()
    digest = (sha256 or "").strip().lower().replace("sha256:", "")
    if not FILENAME_RE.fullmatch(normalized):
        raise RuntimeArtifactError(f"运行时制品文件名非法：{normalized or '(空)'}")
    if not SHA256_RE.fullmatch(digest):
        raise RuntimeArtifactError(f"运行时制品 {normalized} 的 sha256 非法")
    clean_prefix = prefix.strip("/")
    return f"{clean_prefix}/{digest}/{normalized}" if clean_prefix else f"{digest}/{normalized}"


def parse_runtime_artifacts(value: str | list | tuple | None) -> list[RuntimeArtifact]:
    """Validate ``RUNTIME_ARTIFACTS`` / a settings list into typed entries."""

    if value is None:
        return []
    entries: object = value
    if isinstance(value, str):
        text = value.strip()
        if not text:
            return []
        try:
            entries = json.loads(text)
        except json.JSONDecodeError as error:
            raise RuntimeArtifactError(f"RUNTIME_ARTIFACTS 不是合法 JSON：{error}") from error
    if not isinstance(entries, (list, tuple)):
        raise RuntimeArtifactError("RUNTIME_ARTIFACTS 必须是数组")
    if len(entries) > MAX_RUNTIME_ARTIFACTS:
        raise RuntimeArtifactError(f"RUNTIME_ARTIFACTS 最多 {MAX_RUNTIME_ARTIFACTS} 项")
    parsed: list[RuntimeArtifact] = []
    seen: dict[str, str] = {}
    for index, entry in enumerate(entries):
        if not isinstance(entry, dict):
            raise RuntimeArtifactError(f"RUNTIME_ARTIFACTS 第 {index + 1} 项必须是对象")
        filename = str(entry.get("filename") or "").strip()
        if not FILENAME_RE.fullmatch(filename):
            raise RuntimeArtifactError(f"RUNTIME_ARTIFACTS 第 {index + 1} 项文件名非法：{filename or '(空)'}")
        digest = str(entry.get("sha256") or "").strip().lower().removeprefix("sha256:")
        if not SHA256_RE.fullmatch(digest):
            raise RuntimeArtifactError(f"RUNTIME_ARTIFACTS 第 {index + 1} 项 {filename} 的 sha256 非法")
        previous = seen.get(filename)
        if previous is not None:
            raise RuntimeArtifactError(f"RUNTIME_ARTIFACTS 中 {filename} 重复")
        seen[filename] = digest
        url = entry.get("url")
        if url is not None:
            url = str(url).strip()
            if not HTTP_URL_RE.match(url):
                raise RuntimeArtifactError(f"RUNTIME_ARTIFACTS 第 {index + 1} 项 url 必须是 http(s)")
        parsed.append(RuntimeArtifact(filename=filename, sha256=digest, url=url or None))
    return parsed


def presign_ttl_seconds(configured: int | None = None) -> int:
    """One download window; the descriptor is fetched right before the case."""

    if configured is None:
        return 1800
    return max(MIN_PRESIGN_TTL_SECONDS, int(configured))


def presign_runtime_artifacts(settings: Settings) -> list[dict]:
    """Per-task descriptors with internal and (when different) public URLs.

    The internal Aliyun endpoint is preferred for spot runners in the same VPC.
    A fixed runner outside the VPC cannot resolve it, so the public endpoint is
    included and the runner falls back to it. Objects are immutable; a missing
    object makes the runner fail the case with a retryable code instead of
    silently installing from GitHub again.
    """

    try:
        artifacts = parse_runtime_artifacts(settings.runtime_artifacts)
    except RuntimeArtifactError:
        raise
    if not artifacts:
        return []
    internal = object_store_from_settings(settings, internal=True)
    if internal is None:
        return []
    public = object_store_from_settings(settings)
    ttl = presign_ttl_seconds(settings.runtime_artifact_ttl_seconds)
    descriptors: list[dict] = []
    for artifact in artifacts:
        key = artifact_key(
            artifact.filename,
            artifact.sha256,
            prefix=settings.runtime_artifact_prefix,
        )
        entry = {
            "filename": artifact.filename,
            "sha256": artifact.sha256,
            "key": key,
            "url": internal.presign_get_url(key, expires=ttl),
        }
        if public is not None and public.endpoint != internal.endpoint:
            entry["public_url"] = public.presign_get_url(key, expires=ttl)
        descriptors.append(entry)
    return descriptors


def extract_artifact_urls(command: str | None) -> list[tuple[str, str]]:
    """Return archive ``(filename, url)`` pairs referenced by an install command.

    Issue #452 follow-up: artifact caching must follow the asset source, not a
    platform-wide manifest. Only URLs whose path ends with an archive suffix are
    candidates, so an install command that only uses the npm registry or a
    source checkout does not trigger a download.
    """

    if not command:
        return []
    results: list[tuple[str, str]] = []
    seen: set[str] = set()
    for match in ARTIFACT_URL_RE.finditer(command):
        url = match.group(0).rstrip(".,;)]}")
        filename = unquote(urlparse(url).path.rsplit("/", 1)[-1])
        if not filename or not filename.lower().endswith(ARCHIVE_SUFFIXES):
            continue
        if not FILENAME_RE.fullmatch(filename):
            continue
        if url in seen:
            continue
        seen.add(url)
        results.append((filename, url))
    return results


def _artifact_content_type(filename: str) -> str:
    return "application/gzip" if filename.endswith(GZIP_SUFFIXES) else "application/octet-stream"


def cache_runtime_artifacts_from_command(
    store: ObjectStore,
    command: str | None,
    *,
    prefix: str = RUNTIME_ARTIFACT_PREFIX,
    downloader: Callable[[str], bytes] | None = None,
    skip_filenames: set[str] | None = None,
) -> tuple[list[dict], str | None]:
    """Mirror every archive URL in ``command`` into OSS and return descriptors.

    The snapshot freeze path calls this once. The digest is computed from the
    downloaded bytes, so a new asset source needs no pre-declared sha256 and no
    GitHub Secret; the immutable key keeps the same bytes for every eval using
    that frozen snapshot. A download or upload failure is returned as an error
    string instead of failing the source freeze, because the runner still has
    the original URL as its fallback.
    """

    download = downloader or download_artifact
    skip = skip_filenames or set()
    entries: list[dict] = []
    errors: list[str] = []
    seen_filenames: set[str] = set(skip)
    for filename, url in extract_artifact_urls(command):
        if filename in skip:
            continue
        if filename in seen_filenames:
            errors.append(f"{filename}: 多个 URL 使用同一文件名")
            continue
        seen_filenames.add(filename)
        try:
            payload = download(url)
            digest = hashlib.sha256(payload).hexdigest()
            key = artifact_key(filename, digest, prefix=prefix)
            size = 0
            try:
                size = store.head_object(key)
            except ObjectMissing:
                size = 0
            if size <= 0:
                store.put_bytes(key, payload, content_type=_artifact_content_type(filename))
            entries.append(
                {
                    "filename": filename,
                    "sha256": digest,
                    "key": key,
                    "upstream_url": url,
                }
            )
        except (RuntimeArtifactError, ObjectStoreError, OSError) as error:
            errors.append(f"{filename}: {error}")
    return entries, "; ".join(errors) if errors else None


def presign_cached_artifacts(settings: Settings, entries: list[dict]) -> list[dict]:
    """Presign snapshot-frozen artifacts for one task payload."""

    if not entries:
        return []
    internal = object_store_from_settings(settings, internal=True)
    if internal is None:
        return []
    public = object_store_from_settings(settings)
    ttl = presign_ttl_seconds(settings.runtime_artifact_ttl_seconds)
    descriptors: list[dict] = []
    for entry in entries:
        filename = str(entry.get("filename") or "").strip()
        digest = str(entry.get("sha256") or "").strip().lower().removeprefix("sha256:")
        if not FILENAME_RE.fullmatch(filename) or not SHA256_RE.fullmatch(digest):
            continue
        key = str(entry.get("key") or "").strip() or artifact_key(
            filename, digest, prefix=settings.runtime_artifact_prefix
        )
        item = {
            "filename": filename,
            "sha256": digest,
            "key": key,
            "url": internal.presign_get_url(key, expires=ttl),
        }
        if public is not None and public.endpoint != internal.endpoint:
            item["public_url"] = public.presign_get_url(key, expires=ttl)
        descriptors.append(item)
    return descriptors


def runtime_artifact_cache_status(install_command: str | None = None) -> dict:
    """Console-facing cache state for the asset-source page.

    A source is cacheable when its install command names an archive URL. The
    snapshot freeze then mirrors that URL automatically; the UI no longer has
    to ask for a platform-wide Secret.
    """

    command = install_command or ""
    filenames = [filename for filename, _ in extract_artifact_urls(command)]
    return {
        "configured": bool(filenames),
        "filenames": filenames,
        "mode": "snapshot" if filenames else "none",
        "explicit_mount": "ASSET_ARTIFACT_DIR" in command,
    }


def download_artifact(url: str, *, timeout: float = DOWNLOAD_TIMEOUT_SECONDS) -> bytes:
    """Read one upstream artifact with a hard byte cap."""

    request = urllib.request.Request(url, headers={"User-Agent": "ai-eval-platform-artifact-cache"})
    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:  # noqa: S310 - admin URL
            payload = response.read(MAX_RUNTIME_ARTIFACT_BYTES + 1)
    except (urllib.error.URLError, TimeoutError, OSError) as error:
        raise RuntimeArtifactError(f"下载 {url} 失败：{error}") from error
    if len(payload) > MAX_RUNTIME_ARTIFACT_BYTES:
        raise RuntimeArtifactError(
            f"运行时制品超过 {MAX_RUNTIME_ARTIFACT_BYTES} 字节上限：{url}"
        )
    return payload


def ensure_runtime_artifact(
    store: ObjectStore,
    artifact: RuntimeArtifact,
    *,
    prefix: str = RUNTIME_ARTIFACT_PREFIX,
    downloader: Callable[[str], bytes] = download_artifact,
) -> CachedRuntimeArtifact:
    """Ensure one immutable object exists; download and verify it on a miss.

    The deploy pipeline calls this before the API starts using the descriptor.
    A hit reuses the bytes, a miss downloads the upstream URL and refuses to
    upload a digest mismatch, so a mutable release URL cannot poison the cache.
    """

    key = artifact_key(artifact.filename, artifact.sha256, prefix=prefix)
    try:
        size = store.head_object(key)
        if size > 0:
            return CachedRuntimeArtifact(
                filename=artifact.filename,
                sha256=artifact.sha256,
                key=key,
                size=size,
                uploaded=False,
            )
        # A zero-byte object cannot be a valid artifact; replace it with a
        # verified upload instead of trusting a truncated cache entry.
    except ObjectMissing:
        pass
    except ObjectStoreError as error:
        raise RuntimeArtifactError(
            f"运行时制品 {artifact.filename} 的 HEAD 失败：{error}"
        ) from error
    if not artifact.url:
        raise RuntimeArtifactError(f"运行时制品 {artifact.filename} 未配置上游 url，无法缓存")
    payload = downloader(artifact.url)
    digest = hashlib.sha256(payload).hexdigest()
    if digest != artifact.sha256:
        raise RuntimeArtifactError(
            f"运行时制品 {artifact.filename} 的 sha256 不匹配（期望 {artifact.sha256}，实际 {digest}）"
        )
    content_type = (
        "application/gzip" if artifact.filename.endswith(GZIP_SUFFIXES) else "application/octet-stream"
    )
    try:
        store.put_bytes(key, payload, content_type=content_type)
    except ObjectStoreError as error:
        raise RuntimeArtifactError(f"运行时制品 {artifact.filename} 上传失败：{error}") from error
    return CachedRuntimeArtifact(
        filename=artifact.filename,
        sha256=artifact.sha256,
        key=key,
        size=len(payload),
        uploaded=True,
    )


__all__ = [
    "CachedRuntimeArtifact",
    "MAX_RUNTIME_ARTIFACT_BYTES",
    "RUNTIME_ARTIFACT_PREFIX",
    "RuntimeArtifact",
    "RuntimeArtifactError",
    "artifact_key",
    "ensure_runtime_artifact",
    "parse_runtime_artifacts",
    "presign_cached_artifacts",
    "presign_runtime_artifacts",
    "presign_ttl_seconds",
    "runtime_artifact_cache_status",
    "cache_runtime_artifacts_from_command",
    "extract_artifact_urls",
]
