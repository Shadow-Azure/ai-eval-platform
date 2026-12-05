#!/usr/bin/env node
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { materializeSnapshot } from "../lib/asset-bundle.mjs";
import {
  assetInstallAttempts,
  assetInstallTimeoutMs,
  runAssetInstallWithRetry,
} from "../lib/asset-install-retry.mjs";
import {
  ASSET_ARTIFACT_DIR,
  fetchRuntimeArtifacts,
  installReferencesArtifacts,
  rewriteInstallCommandForArtifacts,
} from "../lib/runtime-artifacts.mjs";
import {
  downloadSourceArchive,
  extractSourceArchive,
  injectSourceAssets,
  missingSourceAssets,
} from "../lib/source-archive.mjs";
import { verifyToken } from "../lib/auth.mjs";
import { runAgentExec } from "../lib/agent-exec.mjs";
import { postCallback } from "../lib/callback-client.mjs";
import { buildCancellationFailure } from "../lib/cancellation.mjs";
import { buildSigtermDiagnostics } from "../lib/diagnostics.mjs";
import {
  buildFailureDetail,
  classifyAgentFailure,
} from "../lib/failure-classify.mjs";
import { requireValid, validateDispatch, validateManifest, validateStarted } from "../lib/contracts.mjs";
import { DispatchGuard } from "../lib/dispatch-guard.mjs";
import {
  dispatchExpiresAt,
  dispatchManifestDigest,
  isExpired,
} from "../lib/dispatch-descriptor.mjs";
import { ContractError } from "../lib/errors.mjs";
import { fetchManifest, manifestErrorDetail, sha256 } from "../lib/manifest-source.mjs";
import { LocalObjectStore } from "../lib/object-store.mjs";
import { getDatasetAdapter, getRuntimeAdapter } from "../lib/adapters.mjs";
import { composePrompt } from "../lib/prompt.mjs";
import { startHeartbeatSidecar, stopHeartbeatSidecar } from "./heartbeat-agent.mjs";
import { buildCaseTasks } from "../lib/task-payload.mjs";
import { modelBudgetEnv } from "../lib/model-budget.mjs";
import { imageCandidates, sourceLabel } from "../lib/image-sources.mjs";
import { loadImageTarballWithRefresh } from "../lib/image-tarball.mjs";
import { runCommand } from "../lib/run-command.mjs";
import {
  collectTraceBundle,
  dedupeTraceObjects,
  traceManifestFromBundle,
  writeDiagnostic,
} from "../lib/trace-capture.mjs";

// The heartbeat sidecar owns monotonically increasing sequence numbers while
// the synchronous Docker call blocks this process. Terminal callbacks are sent
// only after the sidecar stops, so reserve high sequence numbers instead of
// colliding with heartbeat 2/3 on any run longer than one beat.
const TERMINAL_SEQUENCE = 1_000_000;
const TERMINAL_FAILURE_SEQUENCE = TERMINAL_SEQUENCE + 1;

function parseArgs(argv) {
  const args = { dispatch: null, stateDir: ".runner-state", objectRoot: ".runner-objects", token: null, caseRunId: null };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    const next = argv[index + 1];
    if (arg === "--dispatch") { args.dispatch = next; index += 1; }
    else if (arg === "--state-dir") { args.stateDir = next; index += 1; }
    else if (arg === "--object-store-root") { args.objectRoot = next; index += 1; }
    else if (arg === "--token") { args.token = next; index += 1; }
    else if (arg === "--case") { args.caseRunId = next; index += 1; }
    else if (arg === "--help") { args.help = true; }
    else throw new Error(`未知参数：${arg}`);
  }
  return args;
}

/**
 * Per-case claims (M4-01) live on the job-local state dir. A retryable exit
 * must leave that dir reusable, so release the claim there; `callback_permanent`
 * keeps it so a replay cannot duplicate a rejected attempt, and the
 * `stale_attempt` exit (code 3) keeps today's behaviour.
 */
const CLAIM_KEEPING_CODES = new Set(["callback_permanent"]);
let releaseClaim = null;

function fail(message, code = "runtime_error", exitCode = 2) {
  if (releaseClaim && exitCode !== 0 && !CLAIM_KEEPING_CODES.has(code)) {
    try {
      releaseClaim();
    } catch (error) {
      console.error(`claim 释放失败：${error.message}`);
    }
    releaseClaim = null;
  }
  console.error(JSON.stringify({ status: "rejected", error_code: code, message }, null, 2));
  process.exit(exitCode);
}

const CAPACITY_WAIT_INITIAL_MS = 5_000;
const CAPACITY_WAIT_MAX_MS = 60_000;
const CAPACITY_WAIT_DEFAULT_SECONDS = 1_800;

/** Hard per-evaluation cap wait budget; 0 disables waiting (tests/fast fail). */
function capacityWaitSeconds(defaultSeconds = CAPACITY_WAIT_DEFAULT_SECONDS) {
  const raw = Number(process.env.RUNNER_CAPACITY_WAIT_SECONDS ?? defaultSeconds);
  return Number.isFinite(raw) && raw >= 0 ? raw : defaultSeconds;
}

/**
 * A 429 from `started` means the platform is at the evaluation's hard
 * concurrency cap (capacity_waiting). The attempt must stay queued, so retry
 * the same started event (same event_id) with bounded exponential backoff
 * (5s, 10s, ... capped at 60s) until RUNNER_CAPACITY_WAIT_SECONDS elapses.
 * Returns the last 429 result when the budget is exhausted.
 */
async function postStartedWithCapacityWait(url, payload, { eventId, token, waitSeconds }) {
  const deadline = Date.now() + waitSeconds * 1000;
  let delayMs = CAPACITY_WAIT_INITIAL_MS;
  for (;;) {
    // Hand 429 back to this loop so the first capacity retry waits 5s, not the
    // callback client's millisecond retry.
    const result = await postCallback(url, payload, { eventId, token, retryOn429: false });
    if (result.ok || result.stale || result.status !== 429) return result;
    const remainingMs = deadline - Date.now();
    if (remainingMs <= 0) return result;
    await new Promise((resolve) => setTimeout(resolve, Math.min(delayMs, remainingMs)));
    delayMs = Math.min(delayMs * 2, CAPACITY_WAIT_MAX_MS);
  }
}

/** Decode v1.<body>.<sig> claims without signature verification (dev mode). */
function parseTokenClaims(token) {
  const parts = String(token ?? "").split(".");
  if (parts.length !== 3 || parts[0] !== "v1") return null;
  try {
    return JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8"));
  } catch {
    return null;
  }
}

function deterministicCase(dispatch, item) {
  const digest = createHash("sha256").update(`${dispatch.dispatch_key}\n${item.case_key}`).digest();
  const value = digest.readUInt32BE(0) % 1000;
  const score = {
    case_run_id: item.case_run_id,
    case_key: item.case_key,
    execution_status: "succeeded",
    result_status: "resolved",
    resolved: true,
    checks: [{ name: "deterministic-value", expected: value, actual: value }],
  };
  const trace = [
    { type: "case.start", case_key: item.case_key, resolved: false, value: null },
    { type: "case.end", case_key: item.case_key, resolved: true, value },
  ]
    .map((line) => JSON.stringify(line))
    .join("\n") + "\n";
  return { score, trace };
}

// #363 converts the image-tarball commands and checkout; dockerRun stays a
// synchronous wrapper. The registry-pull fallback can still block the loop, so
// #362's non-pooled manifest refresh is still required as the deterministic
// guarantee until the whole case orchestration is migrated.
function dockerRun(args, { allowFailure = false, timeout = 1_200_000 } = {}) {
  const result = spawnSync("docker", args, {
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
    timeout,
  });
  if (result.error) throw Object.assign(new Error(`docker 执行失败：${result.error.message}`), { code: "runtime_error" });
  if (result.status !== 0 && !allowFailure) {
    throw Object.assign(new Error(`docker 失败（${result.status}）：${(result.stderr || "").slice(-800)}`), {
      code: "runtime_error",
    });
  }
  return { status: result.status, stdout: result.stdout || "", stderr: result.stderr || "" };
}

/**
 * M8-33: resolve one case image across the frozen public registry sources.
 *
 * A cold spot instance has no local image. Docker Hub may be unreachable while
 * a configured mirror works; try the local cache first, then each source ref
 * with a bounded pull. The resolved ref is used for every later Docker command
 * so the scoring step does not silently fall back to Docker Hub.
 */
function resolveRuntimeImage(image, sources, { traceDir = null } = {}) {
  const timeoutMs = Number(process.env.REAL_TASK_IMAGE_PULL_TIMEOUT_MS || 180_000) || 180_000;
  const budgetMs = Number(process.env.REAL_TASK_IMAGE_RESOLVE_BUDGET_MS || 300_000) || 300_000;
  const deadline = Date.now() + budgetMs;
  const candidates = imageCandidates(image, sources);
  const attempts = [];
  const record = (entry) => {
    attempts.push(entry);
    if (traceDir) {
      try {
        writeFileSync(join(traceDir, "image-sources.json"), `${JSON.stringify({ image, sources, attempts }, null, 2)}\n`);
      } catch {
        // Diagnostics must never fail the case; the attempt summary still
        // reaches the error message.
      }
    }
  };
  for (const ref of candidates) {
    const remaining = deadline - Date.now();
    if (remaining <= 0) {
      record({ ref, source: sourceLabel(ref, sources), result: "budget_exhausted" });
      break;
    }
    const local = dockerRun(["image", "inspect", ref], { allowFailure: true, timeout: Math.min(15_000, remaining) });
    if (local.status === 0) {
      record({ ref, source: sourceLabel(ref, sources), result: "local" });
      return { image: ref, attempts };
    }
    const startedAt = Date.now();
    let pull;
    try {
      pull = dockerRun(["pull", ref], {
        allowFailure: true,
        timeout: Math.min(timeoutMs, Math.max(1_000, deadline - Date.now())),
      });
    } catch (error) {
      record({
        ref,
        source: sourceLabel(ref, sources),
        result: "error",
        elapsed_ms: Date.now() - startedAt,
        error: String(error?.message || error).slice(0, 400),
      });
      continue;
    }
    record({
      ref,
      source: sourceLabel(ref, sources),
      result: pull.status === 0 ? "pulled" : "failed",
      elapsed_ms: Date.now() - startedAt,
      stderr: pull.status === 0 ? undefined : (pull.stderr || "").slice(-400),
    });
    if (pull.status === 0) return { image: ref, attempts };
  }
  const summary = attempts.map((entry) => `${entry.ref}=${entry.source}:${entry.result}`).join(", ");
  throw Object.assign(new Error(`image_unavailable: 所有镜像源均不可用（${summary}）`), {
    code: "image_unavailable",
    attempts,
  });
}

/**
 * M8-14: evaluation containers use host networking, so their GitHub egress is
 * the runner host's egress. When the platform sends a forward proxy in the
 * run-wide task payload, the asset install and the agent exec run behind it;
 * the short-lived `egress_token` rides in the Basic username slot for the
 * public listener. When the proxy field is absent or empty, no `-e` flag is
 * added and behaviour is exactly the previous direct-network path.
 *
 * NO_PROXY keeps platform and mirror traffic off the proxy: the model
 * gateway/callback host, object storage (the asset bundle presign), loopback,
 * the npm mirror used by the runtime adapter and the default registry an
 * admin-authored install command may use. Hosts are derived from the payload
 * URLs; the remaining entries are the documented defaults. The npm registry's
 * tarball CDN is added from the configured registry by assetNpmNoProxyHosts().
 */
const DEFAULT_NO_PROXY = [
  "localhost",
  "127.0.0.1",
  "::1",
  "registry.npmmirror.com",
  "cdn.npmmirror.com",
  "registry.npmjs.org",
];

// Issue #472: npm package metadata comes from the registry host, but npmmirror
// answers a tarball request with a 302 to its CDN host. npm follows that
// redirect as a new request, so listing only the registry leaves the tarball
// download inside the GitHub-only proxy and it fails with E403. Keep the
// registry/CDN pair together and derive it from the configured registry so a
// future mirror switch cannot silently reintroduce the split.
const ASSET_NPM_TARBALL_CDN_HOSTS = new Map([
  ["registry.npmmirror.com", ["cdn.npmmirror.com"]],
]);

function assetNpmNoProxyHosts() {
  const registryHost = hostnameOf(assetNpmRegistry());
  if (!registryHost) return [];
  return [registryHost, ...(ASSET_NPM_TARBALL_CDN_HOSTS.get(registryHost) ?? [])];
}

function normalizeEgressProxy(value) {
  if (typeof value !== "string") return null;
  const proxy = value.trim();
  return proxy ? proxy : null;
}

const EGRESS_TOKEN_RE = /^[A-Za-z0-9._-]+$/;

function normalizeEgressToken(value) {
  if (typeof value !== "string") return null;
  const token = value.trim();
  return EGRESS_TOKEN_RE.test(token) ? token : null;
}

// Squid refuses a Basic credential whose password is empty before it ever
// invokes auth_param, so the password slot must carry a non-empty placeholder
// even though the helper only verifies the token in the username slot.
const EGRESS_PROXY_PASSWORD = "x";

/**
 * Compose the credential-bearing proxy URL for the container. The public
 * listener authenticates with HTTP Basic, so the short-lived token rides in
 * the username slot and a non-empty placeholder occupies the password slot:
 * `http://<egress_token>:x@<proxy-host>:<port>`. Squid rejects empty Basic
 * passwords (407) without calling the auth helper, which is why the password
 * must not be empty. Without a token the payload's credential-free URL is kept
 * (private listener has no auth); a malformed token is ignored instead of
 * being spliced into a URL.
 */
function credentialedEgressProxy(proxy, token) {
  if (!token) return proxy;
  try {
    const parsed = new URL(proxy);
    const defaultPort = parsed.protocol === "https:" ? "443" : "80";
    const authority = parsed.port ? parsed.host : `${parsed.host}:${defaultPort}`;
    return `${parsed.protocol}//${token}:${EGRESS_PROXY_PASSWORD}@${authority}`;
  } catch {
    return proxy;
  }
}

function hostnameOf(value) {
  if (typeof value !== "string" || !value) return null;
  try {
    return new URL(value).hostname || null;
  } catch {
    return null;
  }
}

function egressNoProxy(task, callbackBaseUrl) {
  const hosts = new Set(DEFAULT_NO_PROXY);
  for (const host of assetNpmNoProxyHosts()) hosts.add(host);
  for (const candidate of [
    task?.model?.anthropic_base_url,
    task?.model?.openai_base_url,
    callbackBaseUrl,
    task?.asset_snapshot?.bundle_url,
    task?.asset_snapshot?.source_archive_url,
  ]) {
    const host = hostnameOf(candidate);
    if (host) hosts.add(host);
  }
  // M8 (#446): the install command may still fetch the artifact directly (for
  // example as a fallback), and the runner itself downloads into the container
  // mount. Both the internal and public OSS hosts must bypass the GitHub-only
  // Squid, otherwise the presigned GET is denied.
  for (const artifact of task?.asset_snapshot?.runtime_artifacts ?? []) {
    for (const candidate of [artifact?.url, artifact?.public_url]) {
      const host = hostnameOf(candidate);
      if (host) hosts.add(host);
    }
  }
  return [...hosts].join(",");
}

function egressProxyEnvArgs(task, callbackBaseUrl) {
  const proxy = normalizeEgressProxy(task?.egress_proxy);
  if (!proxy) return [];
  const target = credentialedEgressProxy(proxy, normalizeEgressToken(task?.egress_token));
  const noProxy = egressNoProxy(task, callbackBaseUrl);
  return ["-e", `HTTPS_PROXY=${target}`, "-e", `HTTP_PROXY=${target}`, "-e", `NO_PROXY=${noProxy}`];
}

/**
 * M8-10: CLI-generated assets (OpenSpec/CodeSpec style) declare runtime
 * prerequisites — an install command for the CLI plus an init command that
 * generates the Skill/Command tree. The platform freezes the pair inside the
 * frozen asset snapshot as `runtime_setup` (an empty object when the snapshot
 * has none); older frozen snapshots may only carry `runtime_prerequisites`,
 * so accept that as a fallback. Both fields come from the admin-controlled
 * asset source, never from case data.
 *
 * M8-11: for frozen snapshots only the install command runs. `init` creates
 * `.claude` as the `eval` user, which conflicts with the host-side
 * materialization of the frozen snapshot (EACCES) and would compete for the
 * same tree. The frozen snapshot is the sole source of `.claude` there.
 *
 * M8-22: CLI-generated snapshots are different. Their source archive is
 * extracted from the platform-pinned commit, install builds the CLI from that
 * checkout, and init regenerates `.claude` inside `/testbed`. Those snapshots
 * never materialize the frozen bundle.
 *
 * The commands run verbatim inside the agent container, so the runner host
 * never installs the CLI. An empty install means "no setup" (old behaviour).
 */
const RUNTIME_SETUP_TIMEOUT_MS = 600_000;
const RUNTIME_SETUP_PATH = "/opt/miniconda3/envs/testbed/bin:/opt/node/bin";
const SOURCE_CLI_PATH =
  "/asset-source/node_modules/.bin:/home/eval/node_modules/.bin:/home/eval/bin:/home/eval/.local/bin";

function runtimeSetupFromSnapshot(assetSnapshot) {
  // `runtime_setup` is the frozen contract; fall back to the legacy field only
  // when the new one carries no command at all.
  for (const setup of [assetSnapshot?.runtime_setup, assetSnapshot?.runtime_prerequisites]) {
    if (!setup || typeof setup !== "object") continue;
    const install = typeof setup.install_command === "string" ? setup.install_command.trim() : "";
    const init = typeof setup.init_command === "string" ? setup.init_command.trim() : "";
    if (!install) continue;
    return { install, init };
  }
  return null;
}

/**
 * Execute one administrator-configured command as the workspace owner.
 *
 * It runs in the agent container with HOME=/home/eval so a CLI installed under
 * `$HOME` is found again by the agent. The command is frozen,
 * administrator-controlled text (never case data) and runs verbatim; only a
 * fixed PATH prefix is added so node/npm from the runtime install are visible.
 * M8-14 appends the proxy env flags after the existing exec options; an unset
 * proxy leaves the argument list unchanged.
 *
 * Issue #446: the install phase additionally receives the read-only artifact
 * mount (`ASSET_ARTIFACT_DIR`) and npm fast-fail settings, so a hung download
 * fails in ~60s instead of occupying the whole setup budget. The retry loop
 * passes a shorter per-attempt timeout; `init` keeps the full budget.
 *
 * Issue #452: the asset install also uses the same npm mirror as the runtime
 * adapter. The cached tarball only covers the CLI package itself; its direct
 * and transitive dependencies otherwise still hit the default public npm
 * registry during every install.
 */
const DEFAULT_ASSET_NPM_REGISTRY = "https://registry.npmmirror.com";
const NPM_FAST_FAIL_ENV = [
  "NPM_CONFIG_FETCH_TIMEOUT=60000",
  "NPM_CONFIG_FETCH_RETRIES=2",
  "NPM_CONFIG_FETCH_RETRY_MINTIMEOUT=5000",
  "NPM_CONFIG_FETCH_RETRY_MAXTIMEOUT=20000",
];

function assetNpmRegistry() {
  const configured = process.env.REAL_TASK_ASSET_NPM_REGISTRY;
  if (configured === undefined) return DEFAULT_ASSET_NPM_REGISTRY;
  return String(configured).trim();
}

function assetInstallEnv() {
  const values = [...NPM_FAST_FAIL_ENV];
  const registry = assetNpmRegistry();
  if (registry) values.push(`NPM_CONFIG_REGISTRY=${registry}`);
  return values;
}

function runAssetCommand(
  agentName,
  {
    command,
    cwd,
    phase,
    errorCode,
    egressArgs = [],
    sourceCli = false,
    artifactDir = false,
    timeoutMs = RUNTIME_SETUP_TIMEOUT_MS,
  },
) {
  const path = sourceCli ? `${SOURCE_CLI_PATH}:${RUNTIME_SETUP_PATH}` : RUNTIME_SETUP_PATH;
  const script = [
    `export PATH=${path}:$PATH`,
    "export ASSET_SOURCE_ROOT=/asset-source",
    command,
  ].join("\n");
  const args = ["exec", "-u", "eval", "-e", "HOME=/home/eval", "-w", cwd];
  if (artifactDir) args.push("-e", `ASSET_ARTIFACT_DIR=${ASSET_ARTIFACT_DIR}`);
  if (phase === "install") {
    for (const value of assetInstallEnv()) args.push("-e", value);
  }
  args.push(...egressArgs, agentName, "bash", "-lc", script);
  let result;
  try {
    result = dockerRun(args, { allowFailure: true, timeout: timeoutMs });
  } catch (error) {
    throw Object.assign(new Error(`资产 ${phase} 执行失败：${error.message}`), {
      code: errorCode,
      phase,
      setupStderr: String(error.message ?? error),
    });
  }
  const output = [result.stdout || "", result.stderr || ""]
    .filter((part) => part.trim())
    .join("\n");
  if (result.status !== 0) {
    throw Object.assign(
      new Error(`资产 ${phase} 退出码 ${result.status}：${output.slice(-800)}`),
      { code: errorCode, phase, setupStderr: output.slice(-4000) },
    );
  }
  return output;
}

/**
 * Kill residual npm/curl processes from a timed-out install before retrying.
 *
 * `spawnSync` only ends the local docker client; the npm child inside the
 * container can keep the install directory and npm cache busy. The next
 * attempt must not race it, and the cleanup itself must never fail the case.
 */
function cleanupAssetInstall(agentName) {
  try {
    dockerRun(
      [
        "exec",
        "-u",
        "root",
        agentName,
        "sh",
        "-lc",
        "pkill -9 -f '[n]pm-cli|[n]pm (ci|install)|[c]url .*runtime-artifacts' >/dev/null 2>&1 || true",
      ],
      { allowFailure: true, timeout: 30_000 },
    );
  } catch (error) {
    console.error(`资产 install 残留进程清理失败：${error.message}`);
  }
}

/** Run one install command with the bounded retry from issue #446. */
async function runAssetInstall(agentName, options) {
  const install = await runAssetInstallWithRetry({
    runAttempt: () =>
      runAssetCommand(agentName, {
        ...options,
        timeoutMs: assetInstallTimeoutMs(),
      }),
    cleanup: () => cleanupAssetInstall(agentName),
    sourceCli: options.sourceCli === true,
    attempts: assetInstallAttempts(),
    phase: "install",
  });
  if (install.attempts > 1) {
    // A recovered retry is not a failure, but operators need the signal that
    // the download window was flaky. Never include the command or URLs.
    console.error(
      JSON.stringify({
        status: "asset_install_recovered",
        attempts: install.attempts,
        transient_failures: install.transientFailures,
      }),
    );
  }
  return install.output;
}

function runAssetRuntimeSetup(agentName, { install }, egressArgs = [], options = {}) {
  return runAssetInstall(agentName, {
    command: install,
    cwd: "/testbed",
    phase: "install",
    errorCode: "asset_runtime_setup_failed",
    egressArgs,
    ...options,
  });
}


/**
 * Execute one SWE-bench-style case: clone the repo, run Claude Code through
 * the gateway, capture the diff, apply the official test patch and run the
 * F2P/P2P tests inside the scoring image. Returns the official report payload
 * plus the trace bytes and terminal statuses.
 */
async function realCase(
  dispatch,
  item,
  task,
  { runnerRoot, callbackBaseUrl, maxTurns, agentTimeoutSeconds, refreshTask = null },
) {
  const datasetAdapter = getDatasetAdapter(task.adapter_key);
  const runtimeAdapter = getRuntimeAdapter(task.runtime_key);
  const egressArgs = egressProxyEnvArgs(task, callbackBaseUrl);
  // M8-32: the frozen manifest value wins; the task payload/1800s cover older
  // platforms. REAL_TASK_TIMEOUT_MS remains the operator escape hatch.
  const agentTimeoutMs =
    (Number(agentTimeoutSeconds || task.agent_timeout_seconds || 1800) || 1800) *
    1000;
  const startedAt = Date.now();
  const workdir = mkdtempSync(join(tmpdir(), "eval-case-"));
  const testPatchPath = join(tmpdir(), `eval-test-${item.case_run_id}.patch`);
  // Declared outside the try so the cleanup branch can remove the M8-22
  // checkout even when extraction fails part-way through.
  let sourceDir = null;
  // Issue #446: host-side runtime artifact cache mounted read-only at
  // /asset-artifacts for the install command.
  let artifactDir = null;
  try {
    if (!task.repo || !task.base_commit) throw new Error("真实用例缺少 repo/base_commit");
    if (!task.prompt) throw new Error("真实用例缺少 problem_statement");
    const environmentImage = datasetAdapter.environmentImage(task);
    if (!environmentImage) throw new Error("真实用例缺少 dataset environment image");
    if (!task.model?.anthropic_base_url) throw new Error("tasks 未返回模型网关地址");

    // M8-33: create the trace dir before resolving the image so the attempt
    // chain can be recorded even when every source fails.
    const imageTraceDir = join(workdir, "trace");
    mkdirSync(imageTraceDir, { recursive: true, mode: 0o777 });
    // M8 (#273): a cold spot runner tries the OSS tarball first. A miss,
    // timeout, corrupt tar or load failure falls back to the frozen public
    // registry chain with the same diagnostics directory.
    //
    // M8-54 (#371): the descriptor was fetched after capacity admission, so a
    // 401/403 means the URL still aged past its download-only TTL (clock skew,
    // slow queue handoff). Refresh `/tasks` and retry exactly once before
    // treating the tarball as unavailable.
    let tarballImage = null;
    if (task.image_tarball?.url) {
      const loaded = await loadImageTarballWithRefresh(
        task.image_tarball,
        refreshTask ? async () => (await refreshTask())?.image_tarball ?? null : null,
        { traceDir: imageTraceDir },
      );
      if (loaded.ok) {
        tarballImage = loaded.image || environmentImage;
        console.error(
          JSON.stringify({
            status: "image_tarball_loaded",
            key: task.image_tarball.key,
            elapsed_ms: loaded.elapsed_ms,
            refreshed: Boolean(loaded.refreshed),
          }),
        );
      } else {
        console.error(
          JSON.stringify({
            status: "image_tarball_fallback",
            key: task.image_tarball.key,
            stage: loaded.stage,
            http_status: loaded.httpStatus ?? null,
            cause:
              loaded.httpStatus === 404
                ? "object_missing"
                : loaded.httpStatus === 401 || loaded.httpStatus === 403
                  ? "auth_failed"
                  : loaded.stage === "download"
                    ? "download_failed"
                    : "load_failed",
            retried: Boolean(loaded.refreshed),
            refresh_error: loaded.refreshError ?? null,
            error: loaded.error,
          }),
        );
      }
    }
    const resolvedEnvironmentImage =
      tarballImage ||
      (Array.isArray(task.image_sources) && task.image_sources.length > 0
        ? resolveRuntimeImage(environmentImage, task.image_sources, { traceDir: imageTraceDir }).image
        : environmentImage);

    // The SWE-bench scoring image already contains the repo checkout at the
    // instance base commit; copy it out instead of cloning from GitHub, which
    // is not reliably reachable from the fixed runner network.
    const source = dockerRun(["create", resolvedEnvironmentImage]).stdout.trim();
    try {
      dockerRun(["cp", `${source}:/testbed/.`, workdir], { timeout: 300_000 });
    } finally {
      dockerRun(["rm", "-f", source], { allowFailure: true });
    }
    // M8-27: create the agent-writable directories *before* the recursive
    // chmod. Creating trace afterwards made its mode depend on the runner
    // process umask (0022 -> 0755) and owner, so a non-root eval user could
    // not write the agent trace/diagnostics.
    // Issue #493: the config dir is host-side materialized; never follow a
    // repository-provided symlink out of the workspace.
    rmSync(join(workdir, ".runtime-home"), { recursive: true, force: true });
    mkdirSync(join(workdir, ".runtime-home"), { recursive: true, mode: 0o777 });
    mkdirSync(join(workdir, "trace"), { recursive: true, mode: 0o777 });
    await runCommand("chmod", ["-R", "a+rwX", workdir], { timeout: 120_000 });
    let runtimeVersion = runtimeAdapter.runtimeVersion ?? null;
    const collectCapture = (fallbackText = null) => {
      const capture = () =>
        collectTraceBundle({
          runtimeHome: join(workdir, ".runtime-home"),
          traceDir: join(workdir, "trace"),
          runtimeKey: "claude-code",
          runtimeVersion,
          adapterVersion: runtimeAdapter.adapterVersion ?? "claude-code-1.0",
        });
      let bundle = capture();
      if (bundle.files.length === 0) {
        writeDiagnostic(join(workdir, "trace"), "execution.log", fallbackText ?? "no trace output\n");
        bundle = capture();
      }
      return bundle;
    };
    const failCase = (
      code,
      message,
      { phase = null, diagnostic = "asset-source-failure.json", extra = {}, retryable = false } = {},
    ) => {
      console.error(message);
      writeDiagnostic(
        join(workdir, "trace"),
        diagnostic,
        `${JSON.stringify({ type: "trace.failed", code, phase, message, ...extra })}\n`,
      );
      console.error(JSON.stringify({ status: "case_failed", error_code: code, phase, retryable }));
      // Issue #453: the structured per-attempt evidence belongs in the failure
      // detail (and therefore the case drawer), not only in the diagnostic.
      const attempts = Array.isArray(extra.attempts) ? extra.attempts : [];
      const failure = buildFailureDetail({
        code,
        message,
        phase,
        retryable,
        ...(attempts.length > 0 ? { extra: { attempts } } : {}),
      });
      return {
        score: {
          [task.case_key]: {
            resolved: false,
            error: code,
            message,
            failure,
            tests_status: {
              FAIL_TO_PASS: { success: [], failure: [] },
              PASS_TO_PASS: { success: [], failure: [] },
            },
          },
        },
        traceBundle: collectCapture(),
        failure,
        executionStatus: "failed",
        resultStatus: "not_scored",
        durationMs: Date.now() - startedAt,
      };
    };
    const checkout = await runCommand("git", ["-C", workdir, "checkout", task.base_commit], {
      timeout: 120_000,
    });
    if (checkout.error || checkout.status !== 0) {
      throw new Error(
        `checkout 失败：${(checkout.stderr || checkout.error?.message || "").slice(-500)}`,
      );
    }

    // M8-41: the manifest was fetched before the image pull. Re-fetch it now,
    // after the image is ready and just before the agent starts, so a slow
    // SWE-bench image cannot consume the token TTL.
    //
    // M8 (#358): the refresh asks for this case's token. A missing case token
    // is fail-closed; the shard-level token from the early fetch is never a
    // fallback, otherwise a stale sibling could still run against the shard.
    let refreshError = null;
    const refreshedManifest = await fetchManifest(dispatch.manifest_url, {
      caseRunId: item.case_run_id,
    }).catch((error) => {
      refreshError = error;
      const detail = manifestErrorDetail(error);
      console.error(
        JSON.stringify({
          status: "model_token_refresh_failed",
          case_run_id: item.case_run_id,
          message: String(error?.message ?? error).slice(0, 300),
          cause_code: detail.causeCode,
          cause_message: detail.causeMessage,
        }),
      );
      return null;
    });
    const agentModelToken = refreshedManifest?.modelToken;
    if (!agentModelToken) {
      // M8 (#362): keep the transport cause in the case summary too, so the
      // failure is diagnosable from the case row without the runner log.
      const detail = refreshError ? manifestErrorDetail(refreshError) : null;
      const reason = refreshError
        ? [detail?.causeCode, String(refreshError.message ?? refreshError)]
            .filter(Boolean)
            .join(": ")
        : null;
      return failCase(
        "model_token_unavailable",
        `manifest 未签发 case 级 model token，拒绝启动 Agent${reason ? `（${reason.slice(0, 200)}）` : ""}`,
        { phase: "executing" },
      );
    }
    console.error(
      JSON.stringify({
        status: "model_token_refreshed",
        case_run_id: item.case_run_id,
      }),
    );

    const env = {
      WORKSPACE: "/testbed",
      RUNTIME_HOME: "/testbed/.runtime-home",
      CLAUDE_GATEWAY_BASE_URL: task.model.anthropic_base_url,
      CLAUDE_GATEWAY_TOKEN: agentModelToken,
      CLAUDE_MODEL: task.model.name,
      ...modelBudgetEnv(task.model),
      PROMPT: runtimeAdapter.buildPrompt({
        problem: composePrompt(task.prompt, task.prompt_suffix),
        workspace: datasetAdapter.workspacePath(),
        constraints: datasetAdapter.constraints(task),
      }),
      // M8-31: the frozen manifest cap is authoritative; the task payload is a
      // fallback for older platforms and 200 covers legacy rows.
      MAX_TURNS: process.env.REAL_TASK_MAX_TURNS || String(maxTurns || task.max_turns || 200),
      TIMEOUT_MS: process.env.REAL_TASK_TIMEOUT_MS || String(agentTimeoutMs),
      EXECUTION_IMAGE_DIGEST: environmentImage,
    };
    const agentName = `eval-agent-${item.case_run_id.slice(0, 8)}-${process.pid}`;
    const sourceMode = Boolean(task.asset_snapshot?.source_mode);
    let sourceRoot = null;
    let agent;
    let containerPatch = "";
    if (sourceMode) {
      try {
        const bytes = await downloadSourceArchive(task.asset_snapshot);
        sourceDir = mkdtempSync(join(tmpdir(), "eval-source-"));
        sourceRoot = extractSourceArchive(bytes, join(sourceDir, "repo"));
        await runCommand("chmod", ["-R", "a+rwX", sourceRoot], { timeout: 120_000 });
        // M8-22: init owns the generated `.claude` tree. Remove the dataset
        // repository's own copy so the agent only sees assets built from the
        // selected ref.
        rmSync(join(workdir, ".claude"), { recursive: true, force: true });
      } catch (error) {
        return failCase(
          error.code || "source_archive_invalid",
          `按所选版本获取源码失败：${error.message}`,
          { phase: "checkout" },
        );
      }
    }
    const runtimeSetup = runtimeSetupFromSnapshot(task.asset_snapshot);
    // Issue #446: the platform mirrors the CLI tarball into OSS and presigns a
    // short-lived URL per case. Issue #452: download it whenever the command
    // can consume an artifact (explicit `$ASSET_ARTIFACT_DIR` or a declared
    // filename), not only when it mentions the variable. Existing asset
    // sources still contain the GitHub release URL, so the runner rewrites a
    // matching URL to prefer the mounted copy and keeps the public URL as the
    // fallback when the cache is not configured or unavailable.
    let artifactFiles = [];
    let artifactArgs = [];
    let artifactRewrite = {
      command: runtimeSetup?.install ?? "",
      substitutions: [],
    };
    if (runtimeSetup?.install) {
      const artifacts = Array.isArray(task.asset_snapshot?.runtime_artifacts)
        ? task.asset_snapshot.runtime_artifacts
        : [];
      const referencesArtifacts = installReferencesArtifacts(runtimeSetup.install);
      const matchedArtifacts = artifacts.filter(
        (artifact) =>
          typeof artifact?.filename === "string" &&
          artifact.filename.length > 0 &&
          runtimeSetup.install.includes(artifact.filename),
      );
      if (artifacts.length > 0 && !referencesArtifacts && matchedArtifacts.length === 0) {
        // A source-build install (for example `npm ci && npm run build`) does
        // not use a published tarball. Never download a potentially large
        // artifact set that the command cannot consume.
        console.error(
          JSON.stringify({
            status: "asset_artifacts_unused",
            case_run_id: item.case_run_id,
            artifacts: artifacts.length,
          }),
        );
      }
      if (artifacts.length === 0) {
        const configError = task.asset_snapshot?.runtime_artifacts_error
          ? String(task.asset_snapshot.runtime_artifacts_error).slice(0, 200)
          : null;
        console.error(
          JSON.stringify({
            status: "asset_artifacts_unconfigured",
            case_run_id: item.case_run_id,
            references_artifacts: referencesArtifacts,
            error: configError,
          }),
        );
        if (referencesArtifacts) {
          return failCase(
            "asset_source_install_failed",
            `安装命令引用 ASSET_ARTIFACT_DIR，但任务没有运行时制品（检查 RUNTIME_ARTIFACTS 与对象存储配置）${configError ? `：${configError}` : ""}`,
            { phase: "install" },
          );
        }
      } else if (referencesArtifacts || matchedArtifacts.length > 0) {
        artifactDir = mkdtempSync(join(tmpdir(), "eval-artifacts-"));
        try {
          artifactFiles = await fetchRuntimeArtifacts(artifacts, { destination: artifactDir });
        } catch (error) {
          rmSync(artifactDir, { recursive: true, force: true });
          artifactDir = null;
          console.error(
            JSON.stringify({
              status: "asset_artifacts_unavailable",
              case_run_id: item.case_run_id,
              references_artifacts: referencesArtifacts,
              retryable: true,
              error: String(error?.message ?? error).slice(-300),
            }),
          );
          if (referencesArtifacts) {
            return failCase(
              error.code || "asset_artifact_unavailable",
              `运行时制品准备失败：${error.message}`,
              {
                phase: "install",
                retryable: true,
                diagnostic: "asset-artifact-failure.json",
              },
            );
          }
          // The command still names an upstream URL, so keep the public
          // fallback path instead of failing a run that can proceed.
        }
        if (artifactFiles.length > 0) {
          artifactArgs = ["-v", `${artifactDir}:${ASSET_ARTIFACT_DIR}:ro`];
          artifactRewrite = rewriteInstallCommandForArtifacts(
            runtimeSetup.install,
            artifactFiles,
          );
          writeDiagnostic(
            join(workdir, "trace"),
            "asset-artifacts.json",
            `${JSON.stringify({
              type: "asset.artifacts",
              cache: "oss",
              files: artifactFiles.map((file) => ({
                filename: file.filename,
                size: file.size,
                source: file.source,
              })),
              install_command_rewritten: artifactRewrite.substitutions.length > 0,
              substitutions: artifactRewrite.substitutions.map((item) => item.filename),
            })}\n`,
          );
          console.error(
            JSON.stringify({
              status: "asset_artifacts_ready",
              case_run_id: item.case_run_id,
              cache: "oss",
              files: artifactFiles.map((file) => ({
                filename: file.filename,
                size: file.size,
                source: file.source,
              })),
              install_command_rewritten: artifactRewrite.substitutions.length > 0,
            }),
          );
        }
      }
    }
    try {
      const runArgs = [
        "run", "-d", "--name", agentName, "--network", "host",
        "-v", `${workdir}:/testbed`, "-v", `${runnerRoot}:/runner:ro`,
      ];
      if (sourceRoot) runArgs.push("-v", `${sourceRoot}:/asset-source`);
      runArgs.push(...artifactArgs);
      runArgs.push(resolvedEnvironmentImage, "tail", "-f", "/dev/null");
      dockerRun(runArgs);
      // The dataset image is fixed; the generic agent runtime is installed
      // after start from Alibaba npm/PyPI sources. No per-agent image.
      dockerRun(["exec", agentName, "bash", "-lc", runtimeAdapter.installScript()], { timeout: 600_000 });
      // M8-19: install commands install into $HOME and not every dataset image
      // pre-creates the agent home. Create it as root first and log the state
      // so the eval-user install can never fail with ENOENT /home/eval/lib.
      dockerRun(
        [
          "exec",
          agentName,
          "sh",
          "-c",
          "mkdir -p /home/eval && chown eval:eval /home/eval && id && ls -ld /home /home/eval",
        ],
        { timeout: 60_000 },
      );
      if (sourceMode) {
        // M8-22: build the CLI from the selected ref, regenerate `.claude` in
        // the evaluation workspace, and materialize the repository's selected
        // static assets from the same checkout. The frozen load-test snapshot
        // is deliberately not used: it was generated from the default branch.
        if (!runtimeSetup?.install || !runtimeSetup?.init) {
          return failCase(
            "asset_source_setup_missing",
            "CLI 生成类资产缺少安装或初始化命令，无法按所选版本重建资产",
          );
        }
        let installLog = "";
        let initLog = "";
        try {
          installLog = await runAssetInstall(agentName, {
            command: artifactRewrite.command,
            cwd: "/asset-source",
            phase: "install",
            errorCode: "asset_source_install_failed",
            egressArgs,
            sourceCli: true,
            artifactDir: artifactFiles.length > 0,
          });
          initLog = runAssetCommand(agentName, {
            command: runtimeSetup.init,
            cwd: "/testbed",
            phase: "init",
            errorCode: "asset_source_init_failed",
            egressArgs,
            sourceCli: true,
          });
        } catch (error) {
          return failCase(
            error.code || "asset_source_setup_failed",
            `按所选版本构建资产失败：${error.message}`,
            {
              phase: error.phase ?? null,
              retryable: error.retryable === true,
              extra: {
                stderr: (error.setupStderr || "").slice(-8000),
                attempts: Array.isArray(error.attemptDetails) ? error.attemptDetails : [],
              },
            },
          );
        }
        // init runs as `eval`; make the generated tree writable by the runner
        // user that injects the repository's selected static assets next.
        dockerRun(["exec", agentName, "chmod", "-R", "a+rwX", "/testbed/.claude"], {
          allowFailure: true,
          timeout: 60_000,
        });
        let staticFiles = 0;
        try {
          staticFiles = injectSourceAssets(task.asset_snapshot, sourceRoot, workdir);
        } catch (error) {
          return failCase(
            error.code || "asset_source_inject_failed",
            `源码资产注入失败：${error.message}`,
            { phase: "assets" },
          );
        }
        const missing = missingSourceAssets(task.asset_snapshot, workdir);
        if (missing.length > 0) {
          return failCase(
            "asset_source_init_incomplete",
            `init 未生成选中资产：${missing.slice(0, 5).join(", ")}`,
            { phase: "init" },
          );
        }
        // Static files are written by the runner user after init created the
        // rest as `eval`; hand the whole tree back so the agent can load it.
        dockerRun(["exec", agentName, "chown", "-R", "eval:eval", "/testbed/.claude"], {
          allowFailure: true,
          timeout: 60_000,
        });
        // Issue #493: Claude Code loads assets from its user-level config dir.
        // Move the generated tree there and remove the project scope so the
        // native skill/subagent precedence never decides what is loaded.
        const generatedTree = dockerRun(
          ["exec", agentName, "sh", "-c", "test -d /testbed/.claude"],
          { allowFailure: true, timeout: 60_000 },
        );
        if (generatedTree.status !== 0) {
          return failCase(
            "asset_source_init_incomplete",
            "init 未生成 /testbed/.claude 资产目录，无法迁移到用户级配置目录",
            { phase: "init" },
          );
        }
        try {
          dockerRun(
            [
              "exec", agentName, "sh", "-c",
              "rm -rf /testbed/.runtime-home/.claude && " +
                "mkdir -p /testbed/.runtime-home && " +
                "mv /testbed/.claude /testbed/.runtime-home/.claude && " +
                "chown -R eval:eval /testbed/.runtime-home/.claude",
            ],
            { timeout: 60_000 },
          );
        } catch {
          return failCase(
            "asset_source_init_failed",
            "生成资产迁移到用户级配置目录失败",
            { phase: "init" },
          );
        }
        // The trace records the pinned version and bounded build/init output
        // (never a credential): a failed run is diagnosable from the UI.
        writeDiagnostic(
          join(workdir, "trace"),
          "asset-source.json",
          `${JSON.stringify({
            type: "asset.source",
            repo_url: task.asset_snapshot?.repo_url ?? null,
            requested_ref: task.asset_snapshot?.requested_ref ?? null,
            resolved_commit: task.asset_snapshot?.resolved_commit ?? null,
            source_archive_size: task.asset_snapshot?.source_archive_size ?? null,
            install_command: runtimeSetup.install,
            install_command_effective: artifactRewrite.command,
            install_command_rewritten: artifactRewrite.substitutions.length > 0,
            init_command: runtimeSetup.init,
            install_log_tail: installLog.slice(-8000),
            init_log_tail: initLog.slice(-8000),
            static_files: staticFiles,
            asset_layers: task.asset_snapshot?.asset_layers ?? null,
            assets: (task.asset_snapshot?.assets ?? []).map((asset) => ({
              asset_type: asset.asset_type,
              path: asset.path,
              layer: asset.metadata?.layer ?? null,
              generated: Boolean(asset.metadata?.generated),
            })),
          })}\n`,
        );
        console.error(
          JSON.stringify({
            status: "asset_source_ready",
            snapshot_id: task.asset_snapshot?.snapshot_id,
            resolved_commit: task.asset_snapshot?.resolved_commit,
            static_files: staticFiles,
          }),
        );
      } else {
        // M8-11: frozen snapshots run only the install command (CLI
        // availability) and then materialize exactly the frozen `.claude`
        // tree. `init_command` is deliberately ignored here: it would create
        // `.claude` as `eval` and collide with the host-side materialization.
        if (runtimeSetup) {
          try {
            await runAssetRuntimeSetup(
              agentName,
              { ...runtimeSetup, install: artifactRewrite.command },
              egressArgs,
              {
                artifactDir: artifactFiles.length > 0,
              },
            );
          } catch (error) {
            const code = error.code || "asset_runtime_setup_failed";
            const message = `资产运行时前置失败：${error.message}`;
            const attemptDetails = Array.isArray(error.attemptDetails)
              ? error.attemptDetails
              : [];
            const failure = buildFailureDetail({
              code,
              message,
              phase: error.phase ?? "install",
              retryable: error.retryable === true,
              ...(attemptDetails.length > 0 ? { extra: { attempts: attemptDetails } } : {}),
            });
            console.error(message);
            writeDiagnostic(
              join(workdir, "trace"),
              "runtime-setup-failure.json",
              `${JSON.stringify({
                type: "trace.failed",
                code,
                phase: error.phase ?? null,
                message,
                attempts: attemptDetails,
                stderr: error.setupStderr ?? "",
              })}\n`,
            );
            console.error(
              JSON.stringify({
                status: "runtime_setup_failed",
                error_code: code,
                phase: error.phase ?? null,
                retryable: failure.retryable,
                attempts: attemptDetails.length,
              }),
            );
            return {
              score: {
                [task.case_key]: {
                  resolved: false,
                  error: code,
                  message,
                  failure,
                  tests_status: {
                    FAIL_TO_PASS: { success: [], failure: [] },
                    PASS_TO_PASS: { success: [], failure: [] },
                  },
                },
              },
              traceBundle: collectCapture(),
              failure,
              executionStatus: "failed",
              resultStatus: "not_scored",
              durationMs: Date.now() - startedAt,
            };
          }
          console.error(
            JSON.stringify({
              status: "runtime_setup",
              snapshot_id: task.asset_snapshot?.snapshot_id,
              install: true,
              init: false,
              artifacts: artifactFiles.length,
              install_command_rewritten: artifactRewrite.substitutions.length > 0,
            }),
          );
        }
        // M5-01: apply exactly the frozen snapshot to <workspace>/.claude AFTER
        // the runtime install runs. A missing/invalid bundle fails the case
        // explicitly; it never silently falls back to repository/host assets.
        let assetsWritten = [];
        try {
          // Issue #493: materialize the effective merged bundle under the
          // user-level config dir (the same tree Claude Code reads).
          assetsWritten = await materializeSnapshot(task.asset_snapshot, workdir, {
            configDir: join(workdir, ".runtime-home", ".claude"),
          });
        } catch (error) {
          const message = `资产快照加载失败：${error.message}`;
          console.error(message);
          writeDiagnostic(
            join(workdir, "trace"),
            "asset-failure.json",
            `${JSON.stringify({ type: "trace.failed", code: error.code || "asset_invalid", message })}\n`,
          );
          return {
            score: {
              [task.case_key]: {
                resolved: false,
                error: "asset_invalid",
                message,
                tests_status: {
                  FAIL_TO_PASS: { success: [], failure: [] },
                  PASS_TO_PASS: { success: [], failure: [] },
                },
              },
            },
            traceBundle: collectCapture(),
            executionStatus: "failed",
            resultStatus: "not_scored",
            durationMs: Date.now() - startedAt,
          };
        }
        if (assetsWritten.length > 0) {
          // The host-side materializer writes as the runner user, after the
          // adapter install chowned the workspace to `eval`; hand the frozen
          // tree back so the non-root agent can traverse/load it.
          dockerRun(
            ["exec", agentName, "chown", "-R", "eval:eval", "/testbed/.runtime-home/.claude"],
            {
              allowFailure: true,
              timeout: 60_000,
            },
          );
          console.error(
            JSON.stringify({
              status: "assets_materialized",
              snapshot_id: task.asset_snapshot?.snapshot_id,
              files: assetsWritten.length,
              asset_layers: task.asset_snapshot?.asset_layers ?? null,
            }),
          );
        }
      }
      const execArgs = ["exec", "-u", "eval", "-e", "HOME=/home/eval"];
      for (const [key, value] of Object.entries(env)) execArgs.push("-e", `${key}=${value}`);
      execArgs.push(...egressArgs);
      execArgs.push(
        agentName,
        "bash",
        "-lc",
        runtimeAdapter.agentScript(),
      );
      const agentOutcome = await runAgentExec(execArgs, {
        agentName,
        // M8-32: the outer container kill must outlive the inner Agent timeout.
        timeout: Number(
          process.env.REAL_TASK_AGENT_TIMEOUT_MS ||
            Math.max(1_900_000, agentTimeoutMs + 120_000),
        ),
      });
      if (agentOutcome.cancelled) {
        // M8-43 (#304): a job timeout/cancel sends SIGTERM. Stop the Agent,
        // keep the partial trace and return it to main so it can upload and
        // post a terminal callback before GitHub SIGKILLs the step.
        const message = `Runner 收到 ${agentOutcome.signal}，job 在 Agent 执行阶段被取消`;
        console.error(message);
        writeDiagnostic(
          join(workdir, "trace"),
          "runner-cancelled.json",
          `${JSON.stringify({
            type: "trace.failed",
            code: "runner_lost",
            phase: "executing",
            signal: agentOutcome.signal,
            message,
          })}\n`,
        );
        return {
          cancelled: true,
          errorCode: "runner_lost",
          errorSummary: message,
          traceBundle: collectCapture(),
          executionStatus: "failed",
          resultStatus: "not_scored",
          durationMs: Date.now() - startedAt,
        };
      }
      agent = agentOutcome;
      const version = dockerRun(
        ["exec", agentName, "bash", "-lc", "claude --version 2>/dev/null || true"],
        { allowFailure: true, timeout: 15_000 },
      );
      const versionMatch = /(\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?)/.exec(version.stdout || "");
      if (versionMatch) runtimeVersion = versionMatch[1];
      dockerRun(
        ["exec", "-u", "eval", agentName, "git", "-C", "/testbed", "add", "-A", "--", ".", ":(exclude).runtime-home", ":(exclude)trace", ":(exclude).claude"],
        { allowFailure: true, timeout: 60_000 },
      );
      containerPatch = dockerRun(
        ["exec", "-u", "eval", agentName, "git", "-C", "/testbed", "diff", "--cached", "--", ".", ":(exclude).runtime-home", ":(exclude)trace", ":(exclude).claude"],
        { allowFailure: true, timeout: 60_000 },
      ).stdout || "";
    } catch (error) {
      agent = { status: 1, stdout: "", stderr: error.message };
    } finally {
      // Claude Code may create session files with restrictive modes. The
      // scoring and trace-capture steps run on the host, so normalize access
      // while the container still exists and root can traverse every path.
      dockerRun(
        ["exec", agentName, "chmod", "-R", "a+rwX", "/testbed"],
        { allowFailure: true, timeout: 60_000 },
      );
      dockerRun(["rm", "-f", agentName], { allowFailure: true });
    }

    const tracePath = join(workdir, "trace", "claude-stream.jsonl");
    const traceBytes = existsSync(tracePath) ? readFileSync(tracePath) : Buffer.from("");
    // The workspace is chowned to the non-root agent user; host-side git
    // commands run as root and otherwise fail with "dubious ownership",
    // which silently produced empty patches even though the agent edited code.
    // Prefer the container-side capture: it runs as the workspace owner and
    // cannot hit host "dubious ownership" or index-permission failures.
    let patch = containerPatch.trim();
    if (!patch) {
      const safe = ["-c", `safe.directory=${workdir}`];
      spawnSync("git", [...safe, "-C", workdir, "add", "-A", "--", ".", ":(exclude).runtime-home", ":(exclude)trace", ":(exclude).claude"], {
        encoding: "utf8",
        timeout: 60_000,
      });
      const diff = spawnSync(
        "git",
        [...safe, "-C", workdir, "diff", "--cached", "--", ".", ":(exclude).runtime-home", ":(exclude)trace", ":(exclude).claude"],
        { encoding: "utf8", timeout: 60_000 },
      );
      patch = (diff.stdout || "").trim();
    }
    if (agent.status !== 0) {
      const claudeStderrPath = join(workdir, "trace", "claude-stderr.log");
      const claudeStderr = existsSync(claudeStderrPath) ? readFileSync(claudeStderrPath, "utf8") : "";
      const failureDetail = `agent exit ${agent.status}\n${claudeStderr.slice(-6000)}\n${(agent.stderr || "").slice(-4000)}\n${(agent.stdout || "").slice(-2000)}`;
      console.error(failureDetail);
      const failure = classifyAgentFailure({
        traceText: traceBytes.toString("utf8"),
        stderr: `${claudeStderr}\n${agent.stderr || ""}`,
        stdout: agent.stdout || "",
        exitStatus: agent.status,
        timedOut: Boolean(agent.timedOut) || agent.status === null,
        phase: "executing",
        modelName: task.model?.name,
        maxOutputTokens: task.model?.max_output_tokens,
      });
      console.error(JSON.stringify({ status: "case_failed", ...failure }));
      return {
        score: {
          [task.case_key]: {
            resolved: false,
            error: failure.code,
            message: failure.message,
            failure,
            tests_status: { FAIL_TO_PASS: { success: [], failure: [] }, PASS_TO_PASS: { success: [], failure: [] } },
          },
        },
        traceBundle: collectCapture(failureDetail),
        failure,
        executionStatus: "failed",
        resultStatus: "not_scored",
        durationMs: Date.now() - startedAt,
      };
    }
    if (!patch) {
      return {
        score: {
          [task.case_key]: {
            resolved: false,
            error: "empty_patch",
            tests_status: { FAIL_TO_PASS: { success: [], failure: [] }, PASS_TO_PASS: { success: [], failure: [] } },
          },
        },
        traceBundle: collectCapture(traceBytes.toString("utf8")),
        executionStatus: "succeeded",
        resultStatus: "unresolved",
        durationMs: Date.now() - startedAt,
      };
    }

    try {
      writeFileSync(testPatchPath, task.test_patch || "");
      dockerRun(datasetAdapter.applyTestPatchArgs(resolvedEnvironmentImage, workdir, testPatchPath), { timeout: 120_000 });
      const testResult = dockerRun(
        datasetAdapter.testArgs(resolvedEnvironmentImage, workdir, task),
        { allowFailure: true, timeout: 1_800_000 },
      );
      const report = datasetAdapter.parseReport(task, `${testResult.stdout}\n${testResult.stderr}`, {
        exitStatus: testResult.status,
      });
      return {
        score: report.score,
        traceBundle: collectCapture(traceBytes.toString("utf8")),
        executionStatus: "succeeded",
        resultStatus: report.resultStatus,
        durationMs: Date.now() - startedAt,
      };
    } catch (error) {
      const message = error?.message || String(error);
      console.error(`评分阶段失败：${message}`);
      writeDiagnostic(
        join(workdir, "trace"),
        "scoring-failure.json",
        `${JSON.stringify({ error: message })}\n`,
      );
      const failure = buildFailureDetail({
        code: "scoring_failed",
        message: `评分阶段失败：${message}`,
        phase: "scoring",
      });
      return {
        score: {
          [task.case_key]: {
            resolved: false,
            error: "scoring_failed",
            message,
            failure,
            tests_status: { FAIL_TO_PASS: { success: [], failure: [] }, PASS_TO_PASS: { success: [], failure: [] } },
          },
        },
        traceBundle: collectCapture(traceBytes.toString("utf8")),
        failure,
        executionStatus: "failed",
        resultStatus: "not_scored",
        durationMs: Date.now() - startedAt,
      };
    }
  } finally {
    try {
      rmSync(workdir, { recursive: true, force: true });
    } catch (error) {
      console.error(`workdir cleanup failed: ${error.message}`);
    }
    if (sourceDir) {
      try {
        rmSync(sourceDir, { recursive: true, force: true });
      } catch (error) {
        console.error(`source checkout cleanup failed: ${error.message}`);
      }
    }
    if (artifactDir) {
      try {
        rmSync(artifactDir, { recursive: true, force: true });
      } catch (error) {
        console.error(`runtime artifact cleanup failed: ${error.message}`);
      }
    }
    try {
      rmSync(testPatchPath, { force: true });
    } catch (error) {
      console.error(`test patch cleanup failed: ${error.message}`);
    }
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help || !args.dispatch) {
    console.log("用法：node runner/scripts/real-task.mjs --dispatch <file> [--state-dir dir] [--object-store-root dir] [--token token] [--case caseRunId]");
    return 0;
  }

  const secret = process.env.RUNNER_TASK_SECRET;
  const presignUploads = process.env.RUNNER_PRESIGN_UPLOADS === "1";

  let dispatch;
  try {
    dispatch = JSON.parse(readFileSync(resolve(args.dispatch), "utf8"));
  } catch (error) {
    fail(`dispatch 读取失败：${error.message}`, "manifest_invalid");
  }

  const dispatchCheck = validateDispatch(dispatch);
  if (!dispatchCheck.ok) fail(`dispatch 校验失败：${dispatchCheck.errors.join("; ")}`, "manifest_invalid");

  if (isExpired(dispatch.expires_at)) fail("dispatch 已过期", "token_invalid");

  // Manifest fetch doubles as the token issuance point for the platform mode.
  const manifestResponse = await fetchManifest(dispatch.manifest_url).catch((error) =>
    fail(error.message, "manifest_invalid")
  );
  const { bytes: manifestBytes, tokenHeader, tasksUrl } = manifestResponse;
  // M8-51 (#323) option C: a 1.1 dispatch omits digest/expiry; the manifest
  // response is the server descriptor for both.
  if (isExpired(dispatchExpiresAt(dispatch, manifestResponse))) {
    fail("dispatch 已过期", "token_invalid");
  }
  const expectedDigest = dispatchManifestDigest(dispatch, manifestResponse);
  if (!expectedDigest) fail("manifest digest 缺失", "manifest_digest_mismatch");
  if (sha256(manifestBytes) !== expectedDigest) {
    fail("manifest digest 不匹配", "manifest_digest_mismatch");
  }

  // Explicit --token beats env, env beats the platform header; empty values
  // fall through (workflow files may export empty strings).
  const token = args.token || process.env.RUNNER_TASK_TOKEN || tokenHeader;
  if (!token) fail("缺少任务 token（环境 RUNNER_TASK_TOKEN 或平台 X-Runner-Task-Token）", "token_invalid");

  if (secret) {
    try {
      verifyToken(token, {
        secret,
        eval_run_id: dispatch.eval_run_id,
        shard_id: dispatch.shard_id,
        attempt: dispatch.attempt,
      });
    } catch (error) {
      fail(error.message, error.code ?? "token_invalid");
    }
  } else {
    // No shared secret configured (platform token over loopback): still
    // enforce the bindings the platform claims for this dispatch.
    const claims = parseTokenClaims(token);
    if (!claims) fail("token 无法解析", "token_invalid");
    for (const key of ["eval_run_id", "shard_id", "attempt"]) {
      if (claims[key] !== dispatch[key]) fail(`token 与 ${key} 不匹配`, "token_invalid");
    }
  }

  let manifest;
  try {
    manifest = JSON.parse(manifestBytes.toString("utf8"));
  } catch (error) {
    fail(`manifest 不是 JSON：${error.message}`, "manifest_invalid");
  }
  const manifestCheck = validateManifest(manifest);
  if (!manifestCheck.ok) fail(`manifest 校验失败：${manifestCheck.errors.join("; ")}`, "manifest_invalid");

  for (const key of ["eval_run_id", "shard_id", "attempt", "dispatch_key"]) {
    if (manifest[key] !== dispatch[key]) fail(`manifest.${key} 与 dispatch 不一致`, "attempt_mismatch");
  }
  if (Date.parse(manifest.deadline) < Date.now()) fail("manifest 已过 deadline", "token_invalid");

  // M8-54 (#371): `/tasks` is NOT fetched here. The platform signs a
  // per-case image tarball URL when it serves that response, and this job may
  // still wait a long time on the `started` capacity callback. Fetching early
  // aged the URL out of its download-only TTL. The case loop fetches it after
  // `started` returns 2xx; the manifest (and its shard token) still arrives
  // early because the token and deadline checks need it.
  const fetchTasks = async () => {
    if (!tasksUrl) return new Map();
    const response = await fetch(tasksUrl, {
      headers: { authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(10000),
    });
    if (!response.ok) {
      throw Object.assign(new Error(`tasks 拉取失败：HTTP ${response.status}`), {
        code: response.status === 0 || response.status >= 500 ? "callback_retryable" : "runtime_error",
        httpStatus: response.status,
      });
    }
    const taskPayload = await response.json().catch(() => null);
    if (!taskPayload) {
      throw Object.assign(new Error("tasks 响应不是 JSON"), { code: "runtime_error" });
    }
    return buildCaseTasks(taskPayload);
  };
  const runnerRoot = resolve(process.env.RUNNER_ROOT || "runner");

  let cases = manifest.cases;
  if (args.caseRunId) {
    cases = cases.filter((item) => item.case_run_id === args.caseRunId);
    if (cases.length === 0) fail(`manifest 中不存在 case ${args.caseRunId}`, "manifest_invalid");
  }

  const guard = new DispatchGuard(resolve(args.stateDir));
  // One matrix job executes one case, so the claim key is per case; a whole
  // shard keeps the bare dispatch_key (backward compatible for non-matrix
  // callers and the synthetic flow). The platform stays the idempotency
  // authority across machines.
  const claimKey = args.caseRunId ? `${dispatch.dispatch_key}:${args.caseRunId}` : dispatch.dispatch_key;
  const claim = guard.claim(claimKey, {
    eval_run_id: dispatch.eval_run_id,
    shard_id: dispatch.shard_id,
    attempt: dispatch.attempt,
    ...(args.caseRunId ? { case_run_id: args.caseRunId } : {}),
  });
  if (!claim.claimed) {
    console.log(JSON.stringify({ status: "duplicate_dispatch", dispatch_key: dispatch.dispatch_key }));
    return 0;
  }
  releaseClaim = () => guard.release(claim.claimPath);
  // Wait at least one full case timeout (+5 min) so a case queued behind the
  // hard cap is not abandoned while the running cases are still legitimate.
  const capacityWait = capacityWaitSeconds((Number(manifest.case_timeout_seconds) || 3600) + 300);

  const store = new LocalObjectStore(resolve(args.objectRoot));
  const objects = [];

  const requestUploadUrls = async (item, pendingObjects) => {
    let lastError = null;
    for (let attempt = 1; attempt <= 5; attempt += 1) {
      try {
        const response = await fetch(
          `${manifest.callback_base_url}/runner/v1/case-runs/${item.case_run_id}/upload-urls`,
          {
            method: "POST",
            headers: {
              "content-type": "application/json",
              authorization: `Bearer ${token}`,
              "idempotency-key": `evt_${item.case_run_id}_upload_urls_${dispatch.attempt}`,
            },
            body: JSON.stringify({
              attempt: dispatch.attempt,
              objects: pendingObjects.map(({ artifact_kind, sha256: digest, size, content_type }) => ({
                artifact_kind,
                sha256: digest,
                size,
                content_type,
              })),
            }),
            signal: AbortSignal.timeout(10000),
          },
        );
        const payload = await response.json().catch(() => null);
        if (!response.ok || !payload?.uploads?.length) {
          lastError = Object.assign(new Error(`upload-urls 换取失败：HTTP ${response.status}`), {
            code: "upload_failed",
            httpStatus: response.status,
          });
        } else {
          return payload.uploads;
        }
      } catch (error) {
        lastError = error;
      }
      if (attempt < 5) await new Promise((resolve) => setTimeout(resolve, 1000 * attempt));
    }
    throw lastError ?? new Error("upload-urls 换取失败");
  };

  const uploadFields = (file, bundle) => ({
    logical_path: file.logical_path,
    native_format: file.native_format,
    runtime_version: file.runtime_version ?? bundle.runtime_version ?? "unknown",
    format_version: file.format_version ?? "1",
  });

  /** Upload presigned objects and return the platform-reported object list. */
  const publishCaseObjects = async (item, pendingObjects) => {
    let reportedObjects = pendingObjects;
    if (presignUploads) {
      const uploads = await requestUploadUrls(item, pendingObjects);
      const keyOf = (kind, digest) => `${kind}\0${digest}`;
      const pendingByKey = new Map(
        pendingObjects.map((pending) => [keyOf(pending.artifact_kind, pending.sha256), pending]),
      );
      for (const upload of uploads) {
        const pending = pendingByKey.get(keyOf(upload.artifact_kind, upload.sha256));
        if (!pending) {
          throw Object.assign(
            new Error(`upload-urls 返回未知对象 ${upload.artifact_kind}/${upload.sha256}`),
            { code: "upload_failed" },
          );
        }
        const bytes = store.get(pending.object_key);
        let putError = null;
        for (let attempt = 1; attempt <= 5; attempt += 1) {
          try {
            const putResponse = await fetch(upload.upload_url, {
              method: "PUT",
              headers: upload.headers ?? {},
              body: bytes,
              signal: AbortSignal.timeout(30000),
            });
            if (putResponse.ok) {
              putError = null;
              break;
            }
            putError = Object.assign(new Error(`对象上传失败：HTTP ${putResponse.status}`), {
              code: "upload_failed",
            });
          } catch (error) {
            putError = error;
          }
          if (attempt < 5) await new Promise((resolve) => setTimeout(resolve, 1000 * attempt));
        }
        if (putError) throw putError;
      }
      reportedObjects = pendingObjects.map((pending) => {
        const upload = uploads.find(
          (candidate) =>
            candidate.artifact_kind === pending.artifact_kind && candidate.sha256 === pending.sha256,
        );
        if (!upload) {
          throw Object.assign(
            new Error(`upload-urls 缺少对象 ${pending.artifact_kind}/${pending.sha256}`),
            { code: "upload_failed" },
          );
        }
        return {
          ...pending,
          object_key: upload.object_key,
          sha256: upload.sha256,
          size: upload.size,
          content_type: upload.headers?.["content-type"] ?? pending.content_type,
        };
      });
    }
    return reportedObjects;
  };

  const postUploads = async (item, reportedObjects) => {
    const uploadObject = ({ artifact_kind, object_key, sha256: digest, size, content_type, logical_path, native_format, runtime_version, format_version }) => ({
      artifact_kind,
      object_key,
      sha256: digest,
      size,
      content_type,
      ...(logical_path ? { logical_path } : {}),
      ...(native_format ? { native_format } : {}),
      ...(runtime_version ? { runtime_version } : {}),
      ...(format_version ? { format_version } : {}),
    });
    const upload = requireValid("upload", {
      schema_version: "1.0",
      case_run_id: item.case_run_id,
      attempt: dispatch.attempt,
      objects: reportedObjects.map(uploadObject),
    });
    return postCallback(
      `${manifest.callback_base_url}/runner/v1/case-runs/${item.case_run_id}/uploads`,
      upload,
      { eventId: `evt_${item.case_run_id}_uploads_${dispatch.attempt}`, token },
    );
  };

  /**
   * M8-43 (#304): upload the partial trace kept from a cancelled Agent and
   * report a terminal failure before the job is killed. Failures here are
   * logged only: the platform-side heartbeat/execution reaper still settles
   * the attempt, but the callback is the fast, diagnosable path.
   */
  const reportCancelledCase = async (item, caseResult) => {
    const failureEventId = `evt_${item.case_run_id}_failed_${dispatch.attempt}`;
    try {
      // M8-53: capture the local stop scene before the terminal callback. The
      // structured line is zero-dependency and lands in the job log even when
      // the OSS upload is cut off; the artifact is the durable copy.
      const diagnostics = buildSigtermDiagnostics();
      console.error(JSON.stringify(diagnostics));
      const diagnosticsBytes = Buffer.from(JSON.stringify(diagnostics, null, 2), "utf8");
      const caseBundle = caseResult.traceBundle ?? { files: [] };
      const traceFiles = dedupeTraceObjects(caseBundle.files ?? []);
      let traceManifest = null;
      const pendingObjects = [
        ...traceFiles.map((file) => ({
          artifact_kind: file.artifact_kind,
          ...store.putBytes(file.bytes, { contentType: file.content_type }),
          ...uploadFields(file, caseBundle),
        })),
        {
          artifact_kind: "artifact",
          ...store.putBytes(diagnosticsBytes, { contentType: "application/json" }),
          logical_path: "diagnostics/sigterm.json",
          native_format: "json",
          format_version: "1",
        },
      ];
      if (pendingObjects.length > 0) {
        // GitHub escalates SIGTERM to SIGKILL in ~7.5s. Spend at most 3s on the
        // upload and still send the terminal failure if it is too slow.
        const uploaded = await Promise.race([
          (async () => {
            const reportedObjects = await publishCaseObjects(item, pendingObjects);
            const uploadResult = await postUploads(item, reportedObjects);
            if (!uploadResult.ok) {
              console.error(
                `cancelled trace/diagnostics uploads callback failed: HTTP ${uploadResult.status}`,
              );
              return null;
            }
            return traceManifestFromBundle(caseBundle, reportedObjects);
          })().catch((error) => {
            console.error(`cancelled trace/diagnostics upload failed: ${error?.message || error}`);
            return null;
          }),
          new Promise((resolve) =>
            setTimeout(() => {
              console.error("cancelled trace/diagnostics upload budget exhausted");
              resolve(null);
            }, 3_000).unref?.(),
          ),
        ]);
        traceManifest = uploaded;
      }
      const failure = requireValid(
        "failure",
        buildCancellationFailure({
          caseRunId: item.case_run_id,
          attempt: dispatch.attempt,
          eventId: failureEventId,
          sequence: TERMINAL_FAILURE_SEQUENCE,
          errorCode: caseResult.errorCode || "runner_lost",
          summary: caseResult.errorSummary,
          traceManifest,
        }),
      );
      const result = await postCallback(
        `${manifest.callback_base_url}/runner/v1/case-runs/${item.case_run_id}/failed`,
        failure,
        { eventId: failureEventId, token },
      );
      console.error(
        JSON.stringify({
          status: result.ok ? "terminal_callback_sent" : "terminal_callback_failed",
          case_run_id: item.case_run_id,
          attempt: dispatch.attempt,
          execution_status: "failed",
          error_code: failure.error_code,
          phase: "executing",
          trace_objects: traceManifest?.objects?.length ?? 0,
          callback_status: result.status,
          callback_attempts: result.attempts,
        }),
      );
    } catch (error) {
      console.error(`cancellation callback error: ${error?.message || error}`);
    }
  };

  try {
    for (const item of cases) {
      const started = requireValid("started", {
        schema_version: "1.0",
        event_id: `evt_${dispatch.shard_id}_${item.case_run_id}_started_${dispatch.attempt}`,
        case_run_id: item.case_run_id,
        attempt: dispatch.attempt,
        // runner_id is optional in the contract; omit (not undefined) when the
        // agent env does not provide one, or schema validation rejects it.
        // GitHub Actions always exposes RUNNER_NAME; cloud-init only sets
        // RUNNER_ID inside heartbeat.sh, which the job does not inherit.
        ...(process.env.RUNNER_ID || process.env.RUNNER_NAME
          ? { runner_id: process.env.RUNNER_ID || process.env.RUNNER_NAME }
          : {}),
        occurred_at: new Date().toISOString(),
      });
      const startedResult = await postStartedWithCapacityWait(
        `${manifest.callback_base_url}/runner/v1/case-runs/${item.case_run_id}/started`,
        started,
        { eventId: started.event_id, token, waitSeconds: capacityWait },
      );
      if (startedResult.status === 429) {
        // Capacity budget exhausted: the attempt is still `queued` on the
        // platform. Never post a failed callback here; release the claim and
        // let a re-run pick the case up. The marker tells the workflow's
        // failure settlement step to leave the attempt queued as well.
        try {
          mkdirSync(args.stateDir, { recursive: true });
          writeFileSync(join(args.stateDir, `.capacity-wait-${item.case_run_id}`), "1\n");
        } catch {
          // Best effort: the platform queue timeout still covers this case.
        }
        fail(
          `评测并发已满：started 回调在 ${capacityWait}s 内持续 429，attempt 保持 queued`,
          "callback_retryable",
          1,
        );
      }
      if (startedResult.stale) {
        // Another Runner owns this attempt (cross-machine duplicate Job), or
        // the attempt is already terminal. Never start the agent.
        console.log(
          JSON.stringify({
            status: "stale_attempt",
            case_run_id: item.case_run_id,
            attempt: dispatch.attempt,
          }),
        );
        if (releaseClaim) {
          releaseClaim();
          releaseClaim = null;
        }
        return 0;
      }
      if (!startedResult.ok && !startedResult.stale) {
        fail(
          `started 回调失败：HTTP ${startedResult.status}`,
          startedResult.status === 0 || startedResult.status >= 500 || startedResult.status === 429
            ? "callback_retryable"
            : "callback_permanent",
          1,
        );
      }

      // A pre-started failure may be settled as runner_bootstrap_failed by the
      // workflow; a post-started crash must not be. The marker keeps the two
      // cases distinguishable without another platform callback.
      try {
        mkdirSync(args.stateDir, { recursive: true });
        writeFileSync(join(args.stateDir, `.started-${item.case_run_id}`), "1\n");
      } catch {
        // Ambient marker only; the heartbeat/reaper still cover a lost runner.
      }

      const heartbeat = requireValid("heartbeat", {
        schema_version: "1.0",
        event_id: `evt_${dispatch.shard_id}_${item.case_run_id}_heartbeat_1`,
        case_run_id: item.case_run_id,
        attempt: dispatch.attempt,
        sequence: 1,
        phase: "executing",
        progress: { completed: 0, total: 1 },
        occurred_at: new Date().toISOString(),
      });
      await postCallback(`${manifest.callback_base_url}/runner/v1/case-runs/${item.case_run_id}/heartbeat`, heartbeat, {
        eventId: heartbeat.event_id,
        token,
      });

      let task = null;
      let heartbeatSidecar = null;
      let caseResult;
      try {
        // M8-54 (#371): capacity has been admitted (started 2xx), so this is
        // the first moment the platform may sign the per-case image tarball
        // URL. Fetch `/tasks` here — after the queue wait and immediately
        // before the image pull — so the URL only has to cover the download.
        const taskByCase = await fetchTasks();
        task = taskByCase.get(item.case_run_id) ?? null;
        if (tasksUrl && !task) {
          throw Object.assign(new Error("tasks 未返回当前用例"), { code: "runtime_error" });
        }
        // M4-02: `realCase` blocks this process inside spawnSync("docker", …)
        // for the whole agent execution, so keep proving liveness from a
        // sidecar process. Only the real-repo path needs it; the deterministic
        // synthetic path stays exactly as before. The token travels via env
        // only and a sidecar failure must never change the case result.
        heartbeatSidecar = task?.repo
          ? startHeartbeatSidecar({
              callbackBaseUrl: manifest.callback_base_url,
              token,
              caseRunId: item.case_run_id,
              attempt: dispatch.attempt,
              shardId: dispatch.shard_id,
              runnerRoot,
            })
          : null;
        caseResult = task?.repo
          ? await realCase(dispatch, item, task, {
              runnerRoot,
              callbackBaseUrl: manifest.callback_base_url,
              maxTurns: manifest.max_turns,
              agentTimeoutSeconds: manifest.agent_timeout_seconds,
              // M8-54 (#371): a 401/403 on the first tarball GET refreshes the
              // descriptor once; only this callback asks the platform to sign
              // a fresh URL, and only after capacity admission.
              refreshTask: async () => {
                const refreshed = await fetchTasks();
                const refreshedTask = refreshed.get(item.case_run_id) ?? null;
                if (!refreshedTask) throw new Error("刷新 tasks 后缺少当前用例");
                return refreshedTask;
              },
            })
          : { ...deterministicCase(dispatch, item), executionStatus: "succeeded", resultStatus: "resolved", durationMs: 0 };
      } catch (error) {
        // M8-36: an image/pull/exec setup failure used to exit the shard
        // without a terminal callback. The platform then waited for the
        // heartbeat timeout, hiding the real error. Report the case failure
        // before releasing the claim so the run fails fast and diagnosably.
        const code = error?.code || "runtime_error";
        const message = String(error?.message || error).slice(0, 1000);
        console.log(`case failed before completion (${code}): ${message}`);
        try {
          const failureResult = await postCallback(`${manifest.callback_base_url}/runner/v1/case-runs/${item.case_run_id}/failed`, requireValid("failure", {
            schema_version: "1.0",
            event_id: `evt_${item.case_run_id}_failed_${dispatch.attempt}`,
            case_run_id: item.case_run_id,
            attempt: dispatch.attempt,
            sequence: TERMINAL_FAILURE_SEQUENCE,
            error_code: code,
            retryable: false,
            error_summary: message,
            phase: "executing",
          }), { eventId: `evt_${item.case_run_id}_failed_${dispatch.attempt}`, token });
          console.error(JSON.stringify({
            status: "terminal_callback_sent",
            case_run_id: item.case_run_id,
            attempt: dispatch.attempt,
            execution_status: "failed",
            error_code: code,
            phase: "executing",
            callback_status: failureResult.status,
            callback_attempts: failureResult.attempts,
          }));
        } catch (callbackError) {
          console.error(`failed callback error: ${callbackError?.message || callbackError}`);
        }
        // Keep the shard's historical failure semantics: the finally block
        // stops the heartbeat sidecar and main() turns the error into a
        // non-zero exit. The platform already has the per-case failure.
        throw error;
      } finally {
        // Stopped on both success and exception: SIGTERM, up to 5s, then SIGKILL.
        try {
          // GitHub gives ~7.5s after SIGTERM; leave most of it for the partial
          // trace upload and terminal callback.
          await stopHeartbeatSidecar(heartbeatSidecar, {
            timeoutMs: caseResult?.cancelled ? 500 : 5_000,
          });
        } catch {
          // Best-effort liveness only.
        }
      }
      if (caseResult.cancelled) {
        // The agent was interrupted by SIGTERM. Upload the partial trace and
        // send a terminal failure before GitHub escalates to SIGKILL.
        await reportCancelledCase(item, caseResult);
        fail(
          caseResult.errorSummary || "job cancelled",
          caseResult.errorCode || "runner_lost",
          1,
        );
      }
      const { score } = caseResult;
      const caseBundle = caseResult.traceBundle ?? {
        schema_version: "1.0",
        runtime_key: "synthetic",
        runtime_version: "1.0",
        adapter_version: "synthetic-1.0",
        capture_status: "partial",
        incomplete_reasons: ["synthetic_trace"],
        files: [
          {
            logical_path: "synthetic/case.jsonl",
            artifact_kind: "trace",
            content_type: "application/x-ndjson",
            native_format: "synthetic.case+jsonl",
            format_version: "1",
            runtime_version: "1.0",
            bytes: Buffer.from(caseResult.trace, "utf8"),
          },
        ],
      };
      const traceFiles = dedupeTraceObjects(caseBundle.files);
      const scoreObject = store.putJson(score);
      const pendingObjects = [
        { artifact_kind: "score", ...scoreObject },
        ...traceFiles.map((file) => ({
          artifact_kind: file.artifact_kind,
          ...store.putBytes(file.bytes, { contentType: file.content_type }),
          ...uploadFields(file, caseBundle),
        })),
      ];
      const reportedObjects = await publishCaseObjects(item, pendingObjects);
      objects.push(...reportedObjects);
      const uploadResult = await postUploads(item, reportedObjects);
      if (!uploadResult.ok) {
        const retryable = uploadResult.status === 0 || uploadResult.status >= 500 || uploadResult.status === 429;
        await postCallback(`${manifest.callback_base_url}/runner/v1/case-runs/${item.case_run_id}/failed`, requireValid("failure", {
          schema_version: "1.0",
          event_id: `evt_${item.case_run_id}_failed_${dispatch.attempt}`,
          case_run_id: item.case_run_id,
          attempt: dispatch.attempt,
          sequence: TERMINAL_FAILURE_SEQUENCE,
          error_code: retryable ? "callback_retryable" : "upload_failed",
          retryable,
          error_summary: `上传清单回调失败：HTTP ${uploadResult.status} ${String(uploadResult.body || "").slice(0, 300)}`,
          phase: "uploading",
        }), { eventId: `evt_${item.case_run_id}_failed_${dispatch.attempt}`, token });
        fail(
          `上传清单回调失败：HTTP ${uploadResult.status} ${String(uploadResult.body || "").slice(0, 300)}`,
          retryable ? "callback_retryable" : "upload_failed",
          1,
        );
      }

      const scoreReport = reportedObjects.find((object) => object.artifact_kind === "score");
      const traceManifest = traceManifestFromBundle(caseBundle, reportedObjects);
      const completion = requireValid("completion", {
        schema_version: "1.0",
        event_id: `evt_${dispatch.shard_id}_${item.case_run_id}_completed`,
        case_run_id: item.case_run_id,
        attempt: dispatch.attempt,
        sequence: TERMINAL_SEQUENCE,
        execution_status: caseResult.executionStatus,
        result_status: caseResult.resultStatus,
        score_manifest: {
          object_key: scoreReport.object_key,
          sha256: scoreReport.sha256,
          size: scoreReport.size,
        },
        ...(traceManifest.objects.length > 0 ? { trace_manifest: traceManifest } : {}),
        ...(caseResult.failure ? { failure: caseResult.failure } : {}),
        summary: { duration_ms: caseResult.durationMs, input_tokens: 0, output_tokens: 0 },
      });
      const result = await postCallback(
        `${manifest.callback_base_url}/runner/v1/case-runs/${item.case_run_id}/completed`,
        completion,
        { eventId: completion.event_id, token },
      );
      if (!result.ok) {
        if (result.stale) {
          console.error(JSON.stringify({ status: "stale_attempt", case_run_id: item.case_run_id, attempt: dispatch.attempt }));
          process.exit(3);
        }
        const retryable = result.status === 0 || result.status >= 500 || result.status === 429;
        await postCallback(`${manifest.callback_base_url}/runner/v1/case-runs/${item.case_run_id}/failed`, requireValid("failure", {
          schema_version: "1.0",
          event_id: `evt_${item.case_run_id}_failed_${dispatch.attempt}`,
          case_run_id: item.case_run_id,
          attempt: dispatch.attempt,
          sequence: TERMINAL_FAILURE_SEQUENCE,
          error_code: retryable ? "callback_retryable" : "callback_permanent",
          retryable,
          error_summary: `完成回调失败：HTTP ${result.status}`,
          phase: "scoring",
        }), { eventId: `evt_${item.case_run_id}_failed_${dispatch.attempt}`, token });
        fail(`完成回调失败：HTTP ${result.status}`, retryable ? "callback_retryable" : "callback_permanent", 1);
      }
      console.error(JSON.stringify({
        status: "terminal_callback_sent",
        case_run_id: item.case_run_id,
        attempt: dispatch.attempt,
        execution_status: caseResult.executionStatus,
        result_status: caseResult.resultStatus,
        phase: "completed",
        callback_status: result.status,
        callback_attempts: result.attempts,
      }));
    }

    guard.complete(claim.claimPath);
    console.log(JSON.stringify({
      status: "completed",
      eval_run_id: dispatch.eval_run_id,
      shard_id: dispatch.shard_id,
      attempt: dispatch.attempt,
      cases: cases.length,
      objects: objects.map(({ object_key, sha256: digest, size }) => ({ object_key, sha256: digest, size })),
    }));
    return 0;
  } catch (error) {
    if (error instanceof ContractError) {
      fail(error.message, error.code, 1);
    }
    if (error?.code === "image_unavailable") {
      fail(String(error.message ?? error), "image_unavailable", 1);
    }
    if (error?.code === "callback_retryable" || error?.code === "callback_permanent" || error?.code === "upload_failed") {
      const retryable = error.code !== "callback_permanent";
      await postCallback(`${manifest.callback_base_url}/runner/v1/case-runs/${cases[0]?.case_run_id ?? "unknown"}/failed`, requireValid("failure", {
        schema_version: "1.0",
        event_id: `evt_${dispatch.shard_id}_failed_${dispatch.attempt}`,
        case_run_id: cases[0]?.case_run_id ?? "unknown",
        attempt: dispatch.attempt,
        sequence: TERMINAL_FAILURE_SEQUENCE,
        error_code: error.code,
        retryable,
        error_summary: String(error.message ?? error).slice(0, 1000),
        phase: "uploading",
      }), { eventId: `evt_${dispatch.shard_id}_failed_${dispatch.attempt}`, token }).catch(() => {});
      fail(String(error.message ?? error), error.code, 1);
    }
    fail(String(error.message ?? error), "runtime_error", 1);
  }
}

main().then((code) => process.exit(code)).catch((error) => {
  console.error(error);
  process.exit(1);
});
