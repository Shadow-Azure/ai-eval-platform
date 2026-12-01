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
 * install command.
 *
 * Issue #452: the mount is unconditional for an install task. A command that
 * already references `$ASSET_ARTIFACT_DIR` uses the mount directly; a legacy
 * command that still names the upstream tarball URL is rewritten to prefer the
 * mounted file and fall back to that URL when the cache is unavailable. The
 * rewrite keeps existing source configurations working without a database
 * migration and never removes the public fallback.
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

const SAFE_URL_RE = /^https?:\/\/[^\s"'`\\$]+$/;

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Number of single quotes before `index`.
 *
 * Shell single quotes do not expand variables, so a URL inside them cannot be
 * replaced by a local path variable. Counting the preceding quotes is enough
 * to detect that context for the simple administrator-authored commands this
 * runner accepts.
 */
function singleQuotesBefore(text, index) {
  let count = 0;
  for (let position = 0; position < index; position += 1) {
    if (text[position] === "'") count += 1;
  }
  return count;
}

function doubleQuotesBefore(text, index) {
  let count = 0;
  for (let position = 0; position < index; position += 1) {
    if (text[position] === '"') count += 1;
  }
  return count;
}

/**
 * Issue #452: make a legacy install command use the mounted OSS artifact.
 *
 * The artifact list is platform-wide and the runner downloads it on the host,
 * but #446 only did so when the frozen install command referenced
 * `$ASSET_ARTIFACT_DIR`. Existing CLI asset sources still contain the GitHub
 * release URL, so the cache was never used. Instead of requiring every source
 * to be re-authored, replace a URL that ends with a declared artifact filename
 * by a variable that prefers the local mount and falls back to the original
 * URL when the file is absent.
 *
 * The replacement is deliberately quoted (`"$_asset_artifact_0"`) so it works
 * both bare (the common `npm install -g <url>` form) and inside an existing
 * double-quoted argument; a single-quoted URL is replaced as a whole quoted
 * literal. A command that already references `$ASSET_ARTIFACT_DIR` is left
 * untouched.
 */
export function rewriteInstallCommandForArtifacts(command, files) {
  const text = typeof command === "string" ? command : "";
  const entries = Array.isArray(files) ? files : [];
  if (!text || entries.length === 0) return { command: text, substitutions: [] };
  if (installReferencesArtifacts(text)) return { command: text, substitutions: [] };
  let rewritten = text;
  const prelude = [];
  const substitutions = [];
  entries.forEach((file, index) => {
    const filename = typeof file?.filename === "string" ? file.filename : "";
    if (!filename) return;
    const pattern = new RegExp(
      `https?://[^\\s"'\\\`\\\\$]*${escapeRegExp(filename)}(?:[?#][^\\s"'\\\`\\\\$]*)?`,
      "g",
    );
    let fallbackUrl = null;
    // A URL inside single quotes cannot expand a variable; replace the whole
    // quoted literal (quotes included) with the double-quoted variable.
    let updated = rewritten.replace(
      new RegExp(`'https?://[^'\\s]*${escapeRegExp(filename)}(?:[?#][^'\\s]*)?'`, "g"),
      (literal, offset) => {
        const url = literal.slice(1, -1);
        if (!SAFE_URL_RE.test(url)) return literal;
        fallbackUrl ??= url;
        // A Python `-c "... urlretrieve('URL', ...)"` keeps the single quote
        // as a literal character inside the shell double quote. Replacing the
        // whole literal with plain double quotes would drop the Python quotes;
        // close/reopen the shell quote around the variable and keep them.
        return doubleQuotesBefore(rewritten, offset) % 2 === 1
          ? `'"$_asset_artifact_${index}"'`
          : `"$_asset_artifact_${index}"`;
      },
    );
    updated = updated.replace(pattern, (url, offset) => {
      if (singleQuotesBefore(updated, offset) % 2 === 1) return url;
      if (!SAFE_URL_RE.test(url)) return url;
      fallbackUrl ??= url;
      // Inside double quotes the replacement must not add another pair.
      const before = updated[offset - 1];
      const after = updated[offset + url.length];
      return before === '"' && after === '"'
        ? `$_asset_artifact_${index}`
        : `"$_asset_artifact_${index}"`;
    });
    if (!fallbackUrl) return;
    rewritten = updated;
    prelude.push(
      `_asset_artifact_${index}="${ASSET_ARTIFACT_DIR}/${filename}"`,
      `[ -f "$_asset_artifact_${index}" ] || _asset_artifact_${index}="${fallbackUrl}"`,
    );
    substitutions.push({
      filename,
      fallback_url: fallbackUrl,
      source: file.source ?? null,
    });
  });
  if (substitutions.length === 0) return { command: text, substitutions: [] };
  return {
    command: `${prelude.join("\n")}\n${rewritten}`,
    substitutions,
  };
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
