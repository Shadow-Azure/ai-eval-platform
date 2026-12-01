/**
 * Issue #446: bounded retry for asset install commands.
 *
 * Administrator-authored install commands download a CLI tarball from GitHub
 * releases. In November 2026 a 503 / idle-timeout window on
 * `release-assets.githubusercontent.com` failed every concurrent case at once,
 * and a single hung attempt consumed the whole ten-minute setup budget. The
 * install phase is therefore split from the one-shot `init` phase:
 *
 * - up to three attempts with a short per-attempt timeout (default 180s),
 * - retry only on transient transport failures (503, reset, idle timeout,
 *   DNS, docker client timeout) and fail fast on 401/403/404/ENOSPC,
 * - clean the container's leftover npm/curl child processes before retrying,
 * - keep every attempt's stderr so the final failure is diagnosable.
 *
 * The retry never consumes a case attempt: it happens inside one runner case.
 * Only when all attempts fail does the caller report a failure code; a
 * transient failure uses the `*_transient` code so the platform's lifecycle
 * classifier can retry the case when `max_attempts > 1`.
 */

export const ASSET_INSTALL_ATTEMPTS = 3;
export const ASSET_INSTALL_TIMEOUT_MS = 180_000;
export const DEFAULT_ASSET_RETRY_BACKOFF_MS = Object.freeze([5_000, 15_000]);

// Only transport-level faults are worth another download. A 404, a rejected
// credential, a certificate failure, ENOSPC or a command-level error such as
// EEXIST would fail identically on every attempt and must fail fast.
const TRANSIENT_ASSET_INSTALL_RE =
  /(?:E503|E502|E504|503\s+Service\s+Unavailable|502\s+Bad\s+Gateway|504\s+Gateway\s+Timeout|ECONNRESET|ECONNREFUSED|EIDLETIMEOUT|EAI_AGAIN|ENETUNREACH|EHOSTUNREACH|ETIMEDOUT|ERR_SOCKET_TIMEOUT|socket\s+hang\s+up|network\s+request\s+to\s+\S+\s+failed)/i;

const MAX_ATTEMPT_SUMMARY_CHARS = 220;
const MAX_ATTEMPT_STDERR_CHARS = 1_500;
const MAX_SETUP_STDERR_CHARS = 8_000;

// A failed install must be auditable from the failure detail alone. The npm
// transcript prints the cause on an early `npm error code ...` /
// `npm error 404 ...` line and ends with a log path, so the summary keeps the
// code/status line instead of blindly slicing the tail.
const NPM_ERROR_CODE_RE = /\bnpm (?:error|ERR!)\s+code\s+([A-Z][A-Z0-9_]{2,})\b/i;
const SPAWN_ERROR_CODE_RE = /spawnSync[^\n]*?\b(E[A-Z][A-Z0-9_]*)\b/;
const TRANSPORT_ERROR_CODE_RE =
  /\b(ETIMEDOUT|ECONNRESET|ECONNREFUSED|EIDLETIMEOUT|EAI_AGAIN|ENETUNREACH|EHOSTUNREACH|ERR_SOCKET_TIMEOUT|ENOSPC|EEXIST|EACCES|ENOENT)\b/;
const HTTP_STATUS_LINE_RE =
  /\b([1-5]\d{2})\s+(?:Not Found|Service Unavailable|Bad Gateway|Gateway Timeout|Unauthorized|Forbidden|Too Many Requests|Internal Server Error)\b/i;
const NPM_STATUS_RE = /\bnpm (?:error|ERR!)\s+([1-5]\d{2})\b/i;
const HTTP_PREFIX_RE = /\b(?:HTTP|status)\s*[:=]?\s*([1-5]\d{2})\b/i;
const NPM_LOG_LINE_RE = /a complete log of this run|\.npm[/\\]_logs[/\\]/i;

function httpStatusFrom(text) {
  const match =
    HTTP_STATUS_LINE_RE.exec(text) || NPM_STATUS_RE.exec(text) || HTTP_PREFIX_RE.exec(text);
  if (!match) return null;
  const status = Number(match[1]);
  return status >= 100 && status <= 599 ? status : null;
}

/** Real error code/status carried by one attempt, never the runner category. */
function attemptErrorCode(text) {
  const npm = NPM_ERROR_CODE_RE.exec(text);
  if (npm) return npm[1];
  const spawned = SPAWN_ERROR_CODE_RE.exec(text);
  if (spawned) return spawned[1];
  const transport = TRANSPORT_ERROR_CODE_RE.exec(text);
  if (transport) return transport[1];
  const status = httpStatusFrom(text);
  return status ? `HTTP ${status}` : null;
}

function redactUrlQueries(text) {
  // Presigned artifact URLs carry short-lived signatures in the query string.
  // Keep the host/path for diagnosis but never copy the credentials into the
  // case drawer or the HE report.
  return String(text ?? "").replace(/(https?:\/\/[^\s"'<>）)]+)\?[^\s"'<>）)]*/gi, "$1");
}

function attemptSummaryText(text, code) {
  const lines = String(text ?? "")
    .split(/\r?\n/)
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter(Boolean);
  // A log path is not a cause. Keep it out of the signal candidates so the
  // 220-character budget is spent on the npm error code/status instead.
  const meaningful = lines.filter((line) => !NPM_LOG_LINE_RE.test(line));
  const codeLine = meaningful.find((line) => NPM_ERROR_CODE_RE.test(line));
  const statusLine = meaningful.find(
    (line) => HTTP_STATUS_LINE_RE.test(line) || NPM_STATUS_RE.test(line),
  );
  const transportLine = meaningful.find((line) =>
    /spawnSync|ETIMEDOUT|ECONNRESET|ECONNREFUSED|EIDLETIMEOUT|EAI_AGAIN|ENETUNREACH|EHOSTUNREACH|ERR_SOCKET_TIMEOUT/i.test(
      line,
    ),
  );
  const errorLine = meaningful.find((line) => /\bnpm (?:error|ERR!)\b|(?:^|\s)Error[:：]/i.test(line));
  const picked = [];
  for (const line of [codeLine, statusLine, transportLine, errorLine, meaningful[0]]) {
    if (!line || picked.includes(line)) continue;
    picked.push(line);
    if (picked.length >= 2) break;
  }
  const excerpt = redactUrlQueries(picked.join(" — ") || "未知错误");
  const tag = code && code !== "unknown" ? `[${code}] ` : "";
  return oneLine(`${tag}${excerpt}`, MAX_ATTEMPT_SUMMARY_CHARS);
}

function attemptRecord(error, attempt) {
  const text = [error?.setupStderr, error?.message]
    .filter((part) => typeof part === "string" && part.trim())
    .join("\n");
  const code = attemptErrorCode(text) ?? "unknown";
  return {
    attempt,
    transient: isTransientAssetInstallFailure(error),
    code,
    summary: attemptSummaryText(text, code),
  };
}

export class AssetInstallError extends Error {
  constructor(
    message,
    {
      code,
      phase = "install",
      transient = false,
      attempts = 1,
      attemptDetails = [],
      setupStderr = "",
    } = {},
  ) {
    super(message);
    this.name = "AssetInstallError";
    this.code = code;
    this.phase = phase;
    this.transient = Boolean(transient);
    this.retryable = Boolean(transient);
    this.attempts = attempts;
    this.attemptDetails = attemptDetails;
    this.setupStderr = setupStderr;
  }
}

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Parse `REAL_TASK_ASSET_RETRY_BACKOFF_MS` ("5000,15000") or an array. */
export function parseBackoffMs(raw = process.env.REAL_TASK_ASSET_RETRY_BACKOFF_MS) {
  if (Array.isArray(raw)) {
    const values = raw.map((value) => Number(value)).filter((value) => Number.isFinite(value) && value >= 0);
    return values.length > 0 ? values : [...DEFAULT_ASSET_RETRY_BACKOFF_MS];
  }
  if (raw === undefined || raw === null || String(raw).trim() === "") {
    return [...DEFAULT_ASSET_RETRY_BACKOFF_MS];
  }
  const values = String(raw)
    .split(",")
    .map((part) => Number(part.trim()))
    .filter((value) => Number.isFinite(value) && value >= 0);
  return values.length > 0 ? values : [...DEFAULT_ASSET_RETRY_BACKOFF_MS];
}

/** Parse `REAL_TASK_ASSET_INSTALL_ATTEMPTS` (default 3, bounded 1..5). */
export function assetInstallAttempts(raw = process.env.REAL_TASK_ASSET_INSTALL_ATTEMPTS) {
  const value = Number(raw);
  if (!Number.isFinite(value) || value < 1) return ASSET_INSTALL_ATTEMPTS;
  return Math.min(5, Math.floor(value));
}

/** Parse `REAL_TASK_ASSET_INSTALL_TIMEOUT_MS` (default 180s, bounded 30s..600s). */
export function assetInstallTimeoutMs(raw = process.env.REAL_TASK_ASSET_INSTALL_TIMEOUT_MS) {
  const value = Number(raw);
  if (!Number.isFinite(value) || value <= 0) return ASSET_INSTALL_TIMEOUT_MS;
  return Math.min(600_000, Math.max(30_000, Math.floor(value)));
}

/** Whether a failed attempt is an infrastructure fault worth retrying. */
export function isTransientAssetInstallFailure(error) {
  const text = [error?.setupStderr, error?.message, error?.code]
    .filter((part) => typeof part === "string" && part.trim())
    .join("\n");
  return TRANSIENT_ASSET_INSTALL_RE.test(text);
}

/**
 * Failure code for one exhausted install.
 *
 * Source-mode installs keep the existing permanent code and gain a transient
 * sibling; frozen runtime prerequisites do the same. Both transient codes are
 * classified as retryable by `backend/app/services/lifecycle.py`.
 */
export function assetInstallFailureCode({ sourceCli = false, transient = false } = {}) {
  if (sourceCli) {
    return transient ? "asset_source_install_transient" : "asset_source_install_failed";
  }
  return transient ? "asset_runtime_setup_transient" : "asset_runtime_setup_failed";
}

function oneLine(value, limit) {
  const text = String(value ?? "")
    .replace(/\s+/g, " ")
    .trim();
  if (text.length <= limit) return text;
  return `${text.slice(0, limit - 1)}…`;
}

function attemptStderr(error, attempt) {
  const text =
    typeof error?.setupStderr === "string" && error.setupStderr.trim()
      ? error.setupStderr
      : String(error?.message ?? error ?? "");
  const tail =
    text.length > MAX_ATTEMPT_STDERR_CHARS
      ? `…${text.slice(-(MAX_ATTEMPT_STDERR_CHARS - 1))}`
      : text;
  return `--- 第 ${attempt} 次尝试 ---\n${tail}`;
}

function buildFailureMessage(failures, totalAttempts) {
  if (failures.length <= 1) {
    return `资产 install 失败：${failures[0]?.summary ?? "未知错误"}`;
  }
  const detail = failures
    .map(({ attempt, summary }) => `第 ${attempt} 次：${summary}`)
    .join("；");
  const mixed = failures.some(({ transient }) => transient) &&
    failures.some(({ transient }) => !transient);
  const timedOut = failures.every(({ transient }) => transient);
  const policy = mixed
    ? "（任一次瞬态即按瞬态归类）"
    : timedOut
      ? "（全部为瞬态）"
      : "";
  const budget =
    totalAttempts > failures.length
      ? `（共 ${totalAttempts} 次预算，第 ${failures.length} 次为确定性错误）`
      : "";
  return `资产 install 连续 ${failures.length} 次尝试失败${budget}${policy}：${detail}`;
}

function buildSetupStderr(failures) {
  return failures
    .map(({ attempt, error }) => attemptStderr(error, attempt))
    .join("\n")
    .slice(-MAX_SETUP_STDERR_CHARS);
}

/**
 * Run the install command with bounded retries and container cleanup.
 *
 * `runAttempt` and `cleanup` may return sync values or promises; the retry
 * loop awaits both so a future async `docker exec` needs no caller change.
 * A deterministic failure exits after the first deterministic attempt even
 * when attempts remain, so a typo cannot burn the whole setup budget. The final
 * code follows the whole attempt window: one transient attempt is enough to
 * classify the install as transient, because a flaky mirror can turn a later
 * attempt into a deterministic-looking E404/EINTEGRITY. The bounded platform
 * retry then re-runs the case once; a genuinely deterministic fault fails
 * fast again and stays permanent.
 */
export async function runAssetInstallWithRetry({
  runAttempt,
  cleanup = null,
  sleep = wait,
  attempts = assetInstallAttempts(),
  backoffMs = parseBackoffMs(),
  sourceCli = false,
  phase = "install",
} = {}) {
  if (typeof runAttempt !== "function") throw new TypeError("runAttempt 必须是函数");
  const budget = Math.min(5, Math.max(1, Math.floor(Number(attempts) || ASSET_INSTALL_ATTEMPTS)));
  const backoffs = parseBackoffMs(backoffMs);
  const failures = [];
  for (let attempt = 1; attempt <= budget; attempt += 1) {
    try {
      const output = await runAttempt({ attempt, attempts: budget });
      return { output, attempts: attempt, transientFailures: failures.length };
    } catch (error) {
      const record = attemptRecord(error, attempt);
      const transient = record.transient;
      failures.push({ attempt, error, ...record });
      if (!transient || attempt === budget) {
        const classifiedTransient = failures.some((failure) => failure.transient);
        throw new AssetInstallError(buildFailureMessage(failures, budget), {
          code: assetInstallFailureCode({ sourceCli, transient: classifiedTransient }),
          phase: error?.phase || phase,
          transient: classifiedTransient,
          attempts: attempt,
          attemptDetails: failures.map(({ attempt: number, transient: flag, code, summary }) => ({
            attempt: number,
            transient: flag,
            code,
            summary,
          })),
          setupStderr: buildSetupStderr(failures),
        });
      }
      if (cleanup) {
        try {
          await cleanup({ attempt, error });
        } catch (cleanupError) {
          console.error(`资产 install 清理失败（第 ${attempt} 次）：${cleanupError?.message || cleanupError}`);
        }
      }
      const delay = backoffs[Math.min(attempt - 1, backoffs.length - 1)];
      if (delay > 0) await sleep(delay);
    }
  }
  // Unreachable: the loop either returns or throws on its last iteration.
  throw new AssetInstallError("资产 install 重试未返回结果", {
    code: assetInstallFailureCode({ sourceCli, transient: false }),
    phase,
  });
}
