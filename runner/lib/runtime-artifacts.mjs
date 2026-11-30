/**
 * Issue #446: platform-hosted runtime CLI artifacts.
 *
 * A CLI-generated asset source (CodeSpec/OpenSpec style) needs an install
 * command such as `npm install -g <codespec tarball>`. Downloading that
 * tarball from a GitHub release at eval time made every concurrent case
 * depend on the release asset host; a 503 window failed whole batches.
 *
 * The platform now mirrors administrator-declared artifacts into the private
 * object store and presigns a short-lived internal URL (with a public-endpoint
 * fallback for out-of-VPC fixed runners) in the task payload. The runner
 * downloads and verifies them before the container starts, mounts them
 * read-only at `/asset-artifacts` and exports `ASSET_ARTIFACT_DIR` to the
 * install command. An install command opts in by referencing
 * `$ASSET_ARTIFACT_DIR`; commands that do not (for example a CLI built from
 * the pinned source checkout) download nothing.
 */
import { createHash } from "node:crypto";
import { chmodSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const MAX_ARTIFACT_BYTES = 256 * 1024 * 1024;
const DEFAULT_DOWNLOAD_TIMEOUT_MS = 120_000;
const FILENAME_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
const SHA256_RE = /^[0-9a-f]{64}$/;

export const ASSET_ARTIFACT_DIR = "/asset-artifacts";

export class RuntimeArtifactError extends Error {
  constructor(message, { code = "asset_artifact_unavailable", filename = null } = {}) {
    super(message);
    this.name = "RuntimeArtifactError";
    this.code = code;
    this.filename = filename;
  }
}

/** True when the administrator-authored install command expects the mount. */
export function installReferencesArtifacts(command) {
  return typeof command === "string" && command.includes("ASSET_ARTIFACT_DIR");
}

function normalizeArtifact(entry, index) {
  if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
    throw new RuntimeArtifactError(`运行时制品第 ${index + 1} 项不是对象`);
  }
  const filename = typeof entry.filename === "string" ? entry.filename.trim() : "";
  if (!FILENAME_RE.test(filename) || filename === "." || filename === "..") {
    throw new RuntimeArtifactError(`运行时制品文件名非法：${filename || "(空)"}`);
  }
  const digest = String(entry.sha256 ?? "")
    .trim()
    .toLowerCase()
    .replace(/^sha256:/, "");
  if (!SHA256_RE.test(digest)) {
    throw new RuntimeArtifactError(`运行时制品 ${filename} 的 sha256 非法`);
  }
  const candidates = [];
  for (const value of [entry.url, entry.public_url]) {
    if (typeof value === "string" && /^https?:\/\//i.test(value.trim())) {
      candidates.push(value.trim());
    }
  }
  if (candidates.length === 0) {
    throw new RuntimeArtifactError(`运行时制品 ${filename} 缺少可下载的 http(s) 地址`);
  }
  return { filename, sha256: digest, candidates };
}

async function download(url, { fetchImpl, timeoutMs }) {
  const response = await fetchImpl(url, {
    signal: AbortSignal.timeout(timeoutMs),
    redirect: "follow",
  });
  if (!response.ok) {
    throw new Error(`HTTP ${response.status}`);
  }
  const bytes = Buffer.from(await response.arrayBuffer());
  if (bytes.length > MAX_ARTIFACT_BYTES) {
    throw new Error(`制品超过 ${MAX_ARTIFACT_BYTES} 字节上限`);
  }
  return bytes;
}

/**
 * Download and verify every runtime artifact into `destination`.
 *
 * The internal (VPC) URL is tried first; a fixed runner outside the VPC cannot
 * resolve it, so the presigned public URL is the fallback. Every byte is
 * checked against the frozen sha256 before it reaches the container, and the
 * directory is made world-readable because the install runs as `eval`, not as
 * the runner user.
 */
export async function fetchRuntimeArtifacts(
  artifacts,
  { destination, fetchImpl = fetch, timeoutMs = DEFAULT_DOWNLOAD_TIMEOUT_MS } = {},
) {
  if (!destination) throw new TypeError("destination 必须是目录");
  mkdirSync(destination, { recursive: true, mode: 0o755 });
  chmodSync(destination, 0o755);
  const entries = Array.isArray(artifacts) ? artifacts : [];
  if (entries.length === 0) {
    throw new RuntimeArtifactError("任务没有声明运行时制品");
  }
  const files = [];
  for (let index = 0; index < entries.length; index += 1) {
    const entry = normalizeArtifact(entries[index], index);
    let lastError = null;
    for (let candidateIndex = 0; candidateIndex < entry.candidates.length; candidateIndex += 1) {
      const url = entry.candidates[candidateIndex];
      try {
        const bytes = await download(url, { fetchImpl, timeoutMs });
        const actual = createHash("sha256").update(bytes).digest("hex");
        if (actual !== entry.sha256) {
          throw new Error(`sha256 不匹配（期望 ${entry.sha256}，实际 ${actual}）`);
        }
        const target = join(destination, entry.filename);
        writeFileSync(target, bytes, { mode: 0o644 });
        chmodSync(target, 0o644);
        files.push({
          filename: entry.filename,
          sha256: entry.sha256,
          size: bytes.length,
          source: candidateIndex === 0 ? "internal" : "public",
        });
        lastError = null;
        break;
      } catch (error) {
        lastError = error;
      }
    }
    if (lastError) {
      const cause = String(lastError?.message ?? lastError).slice(-300);
      throw new RuntimeArtifactError(`运行时制品 ${entry.filename} 下载失败：${cause}`, {
        filename: entry.filename,
      });
    }
  }
  return files;
}
