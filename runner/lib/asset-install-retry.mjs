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

export class AssetInstallError extends Error {
  constructor(
    message,
    { code, phase = "install", transient = false, attempts = 1, setupStderr = "" } = {},
  ) {
    super(message);
    this.name = "AssetInstallError";
    this.code = code;
    this.phase = phase;
    this.transient = Boolean(transient);
    this.retryable = Boolean(transient);
    this.attempts = attempts;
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
  return `…${text.slice(-(limit - 1))}`;
}

function attemptSummary(error) {
  const stderr = typeof error?.setupStderr === "string" ? error.setupStderr : "";
  return oneLine(error?.message || stderr || "未知错误", MAX_ATTEMPT_SUMMARY_CHARS);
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
    return `资产 install 失败：${attemptSummary(failures[0]?.error)}`;
  }
  const detail = failures
    .map(({ attempt, error }) => `第 ${attempt} 次：${attemptSummary(error)}`)
    .join("；");
  const budget = totalAttempts > failures.length ? `（共 ${totalAttempts} 次预算，第 ${failures.length} 次为确定性错误）` : "";
  return `资产 install 连续 ${failures.length} 次尝试失败${budget}：${detail}`;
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
 * A deterministic failure exits after the first attempt even when attempts
 * remain, so a typo cannot burn the whole setup budget.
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
      const transient = isTransientAssetInstallFailure(error);
      failures.push({ attempt, error, transient });
      if (!transient || attempt === budget) {
        throw new AssetInstallError(buildFailureMessage(failures, budget), {
          code: assetInstallFailureCode({ sourceCli, transient }),
          phase: error?.phase || phase,
          transient,
          attempts: attempt,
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
