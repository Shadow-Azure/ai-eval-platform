import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { spawnSync } from "node:child_process";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import test from "node:test";

import { createScenario, repoRoot, runNode, taskSecret } from "./scenario-helpers.mjs";

/**
 * M8-10: CLI-generated Agent assets declare runtime prerequisites (CLI
 * install + init) that the platform freezes inside
 * `asset_snapshot.runtime_setup`.
 *
 * M8-11: at eval time the runner executes only `install_command` — `init`
 * would create `.claude` as the `eval` user and collide with the host-side
 * materialization of the frozen snapshot (EACCES on `.claude/agents`). The
 * frozen asset snapshot is the sole source of `.claude`: it is materialized
 * after the install, so it stays authoritative. A failing install aborts the
 * case with an explicit error code and trace diagnostic instead of running the
 * agent against an image without the CLI.
 */

const script = join(repoRoot, "runner", "scripts", "real-task.mjs");
const CASE_RUN_ID = "ecr_real";
// Commands mirror the backend load test: user-scoped install under $HOME, then
// the CLI invoked through the same $HOME in init. The init command must never
// reach the eval container any more.
const INSTALL_COMMAND = 'npm install --prefix "$HOME" --no-audit --no-fund @example/openspec-cli';
const INIT_COMMAND = '"$HOME/node_modules/.bin/openspec-cli" init --yes';
const LEGACY_INSTALL = 'npm install --prefix "$HOME" @example/legacy-cli';
const LEGACY_INIT = '"$HOME/node_modules/.bin/legacy-cli" init';
const SETUP_IDENTITY = "-u eval -e HOME=/home/eval -w /testbed";
const CHOWN_COMMAND = "chown -R eval:eval /testbed/.runtime-home/.claude";

const cases = [{ case_run_id: CASE_RUN_ID, case_key: "case-real", dataset_case_id: "case-real" }];

function tasksPayload({ runtimeSetup, runtimePrerequisites, assetSnapshot = {}, egressProxy = null, egressToken = null } = {}) {
  return {
    model: { name: "claude-sonnet-4", anthropic_base_url: "http://127.0.0.1:9" },
    adapter_key: "swebench",
    runtime: { key: "claude-code" },
    environment_image: "eval/swebench:test",
    egress_proxy: egressProxy,
    egress_token: egressToken,
    asset_snapshot: {
      snapshot_id: "snap-runtime",
      asset_count: 0,
      // The platform always sends the key; an empty object means "no setup".
      runtime_setup: {},
      ...assetSnapshot,
      ...(runtimeSetup ? { runtime_setup: runtimeSetup } : {}),
      ...(runtimePrerequisites ? { runtime_prerequisites: runtimePrerequisites } : {}),
    },
    cases: [
      {
        case_run_id: CASE_RUN_ID,
        case_key: "case-real",
        repo: "example/repo",
        base_commit: "deadbeefdeadbeefdeadbeefdeadbeefdeadbeef",
        prompt: "run the generated CLI workflow",
        environment_image: "eval/swebench:test",
        test_patch: "",
        expected_metrics: { fail_to_pass: ["tests/test_bug.py::test_fix"], pass_to_pass: [] },
      },
    ],
  };
}

/** A frozen `.claude` bundle: one command whose content must win over setup. */
function writeFrozenBundle(dir) {
  const files = { "commands/openspec-propose.md": "# frozen command\n" };
  const entries = Object.keys(files)
    .sort()
    .map((path) => ({
      path,
      sha256: `sha256:${createHash("sha256").update(files[path]).digest("hex")}`,
      size: Buffer.byteLength(files[path]),
      mode: "100644",
      content_base64: Buffer.from(files[path]).toString("base64"),
    }));
  const treeDigest = `sha256:${createHash("sha256")
    .update(entries.map((item) => `${item.path}\0${item.sha256}`).join("\n"))
    .digest("hex")}`;
  const document = {
    schema_version: "1.0",
    snapshot_id: "snap-frozen",
    resolved_commit: "c".repeat(40),
    tree_digest: treeDigest,
    files: entries,
  };
  const gzip = gzipSync(Buffer.from(JSON.stringify(document)));
  const bundlePath = join(dir, "asset-bundle.json.gz");
  writeFileSync(bundlePath, gzip);
  return {
    snapshot_id: "snap-frozen",
    resolved_commit: "c".repeat(40),
    tree_digest: treeDigest,
    asset_count: 1,
    bundle_url: `file://${bundlePath}`,
    bundle_digest: `sha256:${createHash("sha256").update(gzip).digest("hex")}`,
  };
}

/**
 * Fake `docker` binary that records every invocation (one line per call).
 * It simulates the things the assertions need:
 * - a setup command writing `.claude` in the bind-mounted workspace
 *   (`FAKE_WRITE_COMMAND`),
 * - the agent seeing (and recording) the workspace exactly when it starts,
 * - a failing install command, optionally only for its first N calls
 *   (`FAKE_FAIL_COMMAND` + `FAKE_FAIL_TIMES` + `FAKE_FAIL_STDERR`), and
 * - the read-only `:/asset-artifacts` mount and its contents.
 */
function installFakeBin() {
  const dir = mkdtempSync(join(tmpdir(), "fake-docker-runtime-setup-"));
  const docker = `#!/bin/sh
dir="$(dirname "$0")"
if [ -n "\${FAKE_DOCKER_LOG:-}" ]; then
  printf '%s\\n' "$(printf '%s' "$*" | tr '\\n' ' ')" >> "$FAKE_DOCKER_LOG"
fi
if [ -n "\${FAKE_WRITE_COMMAND:-}" ]; then
  case "$*" in
    *"$FAKE_WRITE_COMMAND"*)
      mkdir -p "$(cat "$dir/host")/.claude/commands"
      printf 'generated by setup\\n' > "$(cat "$dir/host")/.claude/commands/openspec-propose.md"
      printf 'setup-only\\n' > "$(cat "$dir/host")/.claude/commands/setup-only.md"
      printf 'setup-wrote:%s\\n' "$(cat "$(cat "$dir/host")/.claude/commands/openspec-propose.md")" \\
        >> "\${FAKE_DOCKER_LOG}"
      ;;
  esac
fi
if [ -n "\${FAKE_INIT_COMMAND:-}" ]; then
  case "$*" in
    *"$FAKE_INIT_COMMAND"*)
      host="$(cat "$dir/host")"
      mkdir -p "$host/.claude/commands/opsx"
      printf '# generated propose\\n' > "$host/.claude/commands/opsx/propose.md"
      printf 'init-wrote:%s\\n' "$host/.claude/commands/opsx/propose.md" >> "\${FAKE_DOCKER_LOG}"
      ;;
  esac
fi
if [ -n "\${FAKE_INSTALL_COMMAND:-}" ]; then
  case "$*" in
    *"$FAKE_INSTALL_COMMAND"*)
      artifact_dir=""
      if [ -f "$dir/artifacts" ]; then artifact_dir="$(cat "$dir/artifacts")"; fi
      printf 'install-artifacts:%s\\n' "$(ls "$artifact_dir" 2>/dev/null | tr '\\n' ',' || true)" \\
        >> "\${FAKE_DOCKER_LOG}"
      ;;
  esac
fi
case "$*" in
  "create "*) echo fake-container; exit 0 ;;
esac
if [ -n "\${FAKE_FAIL_COMMAND:-}" ]; then
  case "$*" in
    *"$FAKE_FAIL_COMMAND"*)
      count=1
      if [ -n "\${FAKE_FAIL_FILE:-}" ]; then
        if [ -f "$FAKE_FAIL_FILE" ]; then count=$(( $(cat "$FAKE_FAIL_FILE") + 1 )); fi
        printf '%s' "$count" > "$FAKE_FAIL_FILE"
      fi
      if [ -z "\${FAKE_FAIL_TIMES:-}" ] || [ "$count" -le "$FAKE_FAIL_TIMES" ]; then
        printf '%s\\n' "\${FAKE_FAIL_STDERR:-simulated setup failure}" >&2
        exit 1
      fi
      ;;
  esac
fi
# Issue #493: source mode moves the generated project tree into the user-level
# config dir. Simulate the container-side move on the bind-mounted workspace.
case "$*" in
  *"mv /testbed/.claude /testbed/.runtime-home/.claude"*)
    host="$(cat "$dir/host")"
    if [ ! -d "$host/.claude" ]; then
      printf 'missing generated .claude tree\n' >&2
      exit 42
    fi
    rm -rf "$host/.runtime-home/.claude"
    mkdir -p "$host/.runtime-home"
    mv "$host/.claude" "$host/.runtime-home/.claude"
    ;;
esac
case "$*" in
  *"claude-code-smoke.mjs"*)
    host="$(cat "$dir/host")"
    config="$host/.runtime-home/.claude"
    printf 'agent-sees:%s|setup-only:%s\\n' \\
      "$(cat "$config/commands/openspec-propose.md" 2>/dev/null || echo MISSING)" \\
      "$([ -f "$config/commands/setup-only.md" ] && echo PRESENT || echo MISSING)" \\
      >> "\${FAKE_DOCKER_LOG}"
    printf 'agent-source:static:%s|generated:%s\\n' \\
      "$([ -f "$config/skills/static-skill/SKILL.md" ] && echo PRESENT || echo MISSING)" \\
      "$([ -f "$config/commands/opsx/propose.md" ] && echo PRESENT || echo MISSING)" \\
      >> "\${FAKE_DOCKER_LOG}"
    exit 0
    ;;
  *"git"*" diff --cached"*) printf '%s\\n' "diff --git a/app.py b/app.py" "--- a/app.py" "+++ b/app.py" "+fixed"; exit 0 ;;
  *"claude --version"*) echo "2.1.278 (Claude Code)"; exit 0 ;;
esac
host=""
prev=""
for arg in "$@"; do
  if [ "$prev" = "-v" ]; then
    case "$arg" in
      *:/testbed) host="\${arg%:/testbed}" ;;
      *:/asset-artifacts:ro) printf '%s' "\${arg%:/asset-artifacts:ro}" > "$dir/artifacts" ;;
      *:/asset-artifacts) printf '%s' "\${arg%:/asset-artifacts}" > "$dir/artifacts" ;;
    esac
  fi
  prev="$arg"
done
case "$*" in
  *"-d --name"*) printf '%s' "$host" > "$dir/host" ;;
esac
exit 0
`;
  const git = `#!/bin/sh
if [ -n "\${FAKE_GIT_CHECKOUT_SLEEP:-}" ]; then
  case "$*" in
    *checkout*) sleep "$FAKE_GIT_CHECKOUT_SLEEP" ;;
  esac
fi
exit 0
`;
  for (const [name, body] of [["docker", docker], ["git", git]]) {
    const file = join(dir, name);
    writeFileSync(file, body, { mode: 0o755 });
    chmodSync(file, 0o755);
  }
  return dir;
}

const caseArgs = (ctx) => [
  "--dispatch", ctx.dispatchPath,
  "--case", CASE_RUN_ID,
  "--state-dir", ctx.stateDir,
  "--object-store-root", ctx.objectRoot,
];

function runCase(ctx, fakeBin, logPath, env = {}) {
  return runNode(script, caseArgs(ctx), {
    RUNNER_TASK_TOKEN: ctx.token,
    RUNNER_TASK_SECRET: taskSecret,
    RUNNER_HEARTBEAT_DISABLE: "1",
    // Issue #446: retries are exercised end to end; keep the backoff out of
    // the test runtime (the production default stays 5s/15s).
    REAL_TASK_ASSET_RETRY_BACKOFF_MS: "0",
    PATH: `${fakeBin}:${process.env.PATH}`,
    FAKE_DOCKER_LOG: logPath,
    ...env,
  });
}

const invocations = (logPath) =>
  readFileSync(logPath, "utf8").split("\n").filter((line) => line.length > 0);

const indexOf = (lines, needle) => {
  const index = lines.findIndex((line) => line.includes(needle));
  assert.notEqual(index, -1, `missing docker invocation containing ${needle}\n${lines.join("\n")}`);
  return index;
};

const stderrEvents = (result) =>
  result.stderr
    .split("\n")
    .flatMap((line) => {
      try {
        return [JSON.parse(line)];
      } catch {
        return [];
      }
    });

const requestsFor = (ctx, action) =>
  ctx.platform.requests.filter((request) => request.path === `/runner/v1/case-runs/${CASE_RUN_ID}/${action}`);

test("runtime_setup runs only install, with the eval identity/HOME, before the agent", async () => {
  const fakeBin = installFakeBin();
  const logPath = join(fakeBin, "docker.log");
  const ctx = await createScenario({
    cases,
    behavior: {
      tasks: tasksPayload({ runtimeSetup: { install_command: INSTALL_COMMAND, init_command: INIT_COMMAND } }),
      modelToken: "model-token-test",
    },
  });
  try {
    const result = await runCase(ctx, fakeBin, logPath);
    assert.equal(result.code, 0, result.stderr);

    const lines = invocations(logPath);
    const adapterInstall = indexOf(lines, "npm install -g @anthropic-ai/claude-code");
    const install = indexOf(lines, INSTALL_COMMAND);
    const agent = indexOf(lines, "claude-code-smoke.mjs");
    assert.ok(adapterInstall < install, "asset install must run after the runtime adapter install");
    assert.ok(install < agent, "the asset install must precede the agent run");
    // M8-11: the payload still carries an init command; the runner must not
    // execute it inside the eval container.
    assert.ok(!lines.some((line) => line.includes(INIT_COMMAND)), "init must never run at eval time");

    // The install runs in the mounted workspace, as the same $HOME owner the
    // load test used, so `npm install --prefix "$HOME"` is found by the agent.
    assert.ok(lines[install].includes(`exec ${SETUP_IDENTITY} `), lines[install]);

    const event = stderrEvents(result).find((item) => item.status === "runtime_setup");
    assert.ok(event, `missing runtime_setup event\n${result.stderr}`);
    assert.equal(event.install, true);
    assert.equal(event.init, false);
    assert.equal(event.snapshot_id, "snap-runtime");

    const completed = requestsFor(ctx, "completed");
    assert.equal(completed.length, 1);
    assert.equal(completed[0].body.execution_status, "succeeded");
  } finally {
    rmSync(fakeBin, { recursive: true, force: true });
    await ctx.close();
  }
});

test("an empty runtime_setup keeps the old behaviour and runs no setup", async () => {
  const fakeBin = installFakeBin();
  const logPath = join(fakeBin, "docker.log");
  const ctx = await createScenario({ cases, behavior: { tasks: tasksPayload(), modelToken: "model-token-test" } });
  try {
    const result = await runCase(ctx, fakeBin, logPath);
    assert.equal(result.code, 0, result.stderr);

    const lines = invocations(logPath);
    assert.ok(lines.some((line) => line.includes("claude-code-smoke.mjs")), "agent must still run");
    assert.ok(!lines.some((line) => line.includes(INSTALL_COMMAND)), "no setup install expected");
    assert.ok(!lines.some((line) => line.includes(INIT_COMMAND)), "no setup init expected");
    assert.equal(stderrEvents(result).some((item) => item.status === "runtime_setup"), false);
  } finally {
    rmSync(fakeBin, { recursive: true, force: true });
    await ctx.close();
  }
});

test("an init-only payload runs no setup: empty install means no setup", async () => {
  const fakeBin = installFakeBin();
  const logPath = join(fakeBin, "docker.log");
  const ctx = await createScenario({
    cases,
    behavior: {
      tasks: tasksPayload({ runtimeSetup: { init_command: INIT_COMMAND } }),
      modelToken: "model-token-test",
    },
  });
  try {
    const result = await runCase(ctx, fakeBin, logPath);
    assert.equal(result.code, 0, result.stderr);

    const lines = invocations(logPath);
    assert.ok(lines.some((line) => line.includes("claude-code-smoke.mjs")), "agent must still run");
    assert.ok(!lines.some((line) => line.includes(INIT_COMMAND)), "init must never run at eval time");
    assert.equal(stderrEvents(result).some((item) => item.status === "runtime_setup"), false);
    assert.equal(stderrEvents(result).some((item) => item.status === "runtime_setup_failed"), false);
  } finally {
    rmSync(fakeBin, { recursive: true, force: true });
    await ctx.close();
  }
});

test("the frozen asset snapshot is materialized after install and wins", async () => {
  const fakeBin = installFakeBin();
  const logPath = join(fakeBin, "docker.log");
  const frozen = writeFrozenBundle(fakeBin);
  const ctx = await createScenario({
    cases,
    behavior: {
      tasks: tasksPayload({
        runtimeSetup: { install_command: INSTALL_COMMAND, init_command: INIT_COMMAND },
        assetSnapshot: frozen,
      }),
      modelToken: "model-token-test",
    },
  });
  try {
    // Make the install command write a conflicting `.claude` tree: the frozen
    // snapshot must still be injected after it and replace/remove those files.
    const result = await runCase(ctx, fakeBin, logPath, { FAKE_WRITE_COMMAND: INSTALL_COMMAND });
    assert.equal(result.code, 0, result.stderr);

    const lines = invocations(logPath);
    const install = indexOf(lines, INSTALL_COMMAND);
    const chown = indexOf(lines, CHOWN_COMMAND);
    const agent = indexOf(lines, "claude-code-smoke.mjs");
    const agentSees = lines.find((line) => line.startsWith("agent-sees:"));
    assert.ok(agentSees, `agent never started\n${lines.join("\n")}`);
    assert.ok(install < chown && chown < agent, "install -> materialize/chown -> agent");
    // The install did write its own `.claude` first.
    assert.ok(
      lines.some((line) => line === "setup-wrote:generated by setup"),
      `the install did not write the workspace\n${lines.join("\n")}`,
    );
    // Frozen bundle wins: the install-written file is replaced and its extra
    // file is removed by materialization. Both prove install -> materialize.
    assert.match(agentSees, /agent-sees:# frozen command\|setup-only:MISSING/);
    // And the init command was never executed, so it cannot fight the snapshot.
    assert.ok(!lines.some((line) => line.includes(INIT_COMMAND)), "init must never run at eval time");

    const event = stderrEvents(result).find((item) => item.status === "assets_materialized");
    assert.ok(event, `missing assets_materialized event\n${result.stderr}`);
    assert.equal(event.snapshot_id, "snap-frozen");
    assert.equal(event.files, 1);
  } finally {
    rmSync(fakeBin, { recursive: true, force: true });
    await ctx.close();
  }
});

test("a failing install aborts the case with asset_runtime_setup_failed", async () => {
  const fakeBin = installFakeBin();
  const logPath = join(fakeBin, "docker.log");
  const ctx = await createScenario({
    cases,
    behavior: {
      tasks: tasksPayload({ runtimeSetup: { install_command: INSTALL_COMMAND, init_command: INIT_COMMAND } }),
      modelToken: "model-token-test",
      uploadUrls: true,
    },
  });
  try {
    const result = await runCase(ctx, fakeBin, logPath, {
      FAKE_FAIL_COMMAND: INSTALL_COMMAND,
      RUNNER_PRESIGN_UPLOADS: "1",
    });
    assert.equal(result.code, 0, result.stderr);

    const lines = invocations(logPath);
    assert.ok(lines.some((line) => line.includes(INSTALL_COMMAND)), "install must be attempted");
    assert.ok(!lines.some((line) => line.includes(INIT_COMMAND)), "init must not run after a failed install");
    assert.ok(!lines.some((line) => line.includes(CHOWN_COMMAND)), "no snapshot materialization chown expected");
    assert.ok(!lines.some((line) => line.includes("claude-code-smoke.mjs")), "the agent must not run");

    const failureEvent = stderrEvents(result).find((item) => item.status === "runtime_setup_failed");
    assert.ok(failureEvent, `missing runtime_setup_failed event\n${result.stderr}`);
    assert.equal(failureEvent.error_code, "asset_runtime_setup_failed");
    assert.equal(failureEvent.phase, "install");

    const completed = requestsFor(ctx, "completed");
    assert.equal(completed.length, 1);
    assert.equal(completed[0].body.execution_status, "failed");
    assert.equal(completed[0].body.result_status, "not_scored");
    assert.ok(
      (completed[0].body.trace_manifest?.objects ?? []).some(
        (object) => object.logical_path === "diagnostics/runtime-setup-failure.json",
      ),
      "the setup failure diagnostic must be part of the trace",
    );

    const score = JSON.parse(ctx.platform.objects.get(completed[0].body.score_manifest.object_key).toString("utf8"));
    assert.equal(score["case-real"].error, "asset_runtime_setup_failed");
    assert.equal(score["case-real"].resolved, false);
    assert.match(score["case-real"].message, /simulated setup failure/);
  } finally {
    rmSync(fakeBin, { recursive: true, force: true });
    await ctx.close();
  }
});

test("the legacy runtime_prerequisites field still drives an install-only setup", async () => {
  const fakeBin = installFakeBin();
  const logPath = join(fakeBin, "docker.log");
  const ctx = await createScenario({
    cases,
    behavior: {
      tasks: tasksPayload({
        runtimePrerequisites: { install_command: LEGACY_INSTALL, init_command: LEGACY_INIT },
      }),
      modelToken: "model-token-test",
    },
  });
  try {
    const result = await runCase(ctx, fakeBin, logPath);
    assert.equal(result.code, 0, result.stderr);

    const lines = invocations(logPath);
    const install = indexOf(lines, LEGACY_INSTALL);
    const agent = indexOf(lines, "claude-code-smoke.mjs");
    assert.ok(install < agent, "legacy setup must run before the agent");
    assert.ok(!lines.some((line) => line.includes(LEGACY_INIT)), "legacy init must never run at eval time");
    assert.ok(lines[install].includes(`exec ${SETUP_IDENTITY} `), lines[install]);

    const event = stderrEvents(result).find((item) => item.status === "runtime_setup");
    assert.ok(event, `missing runtime_setup event\n${result.stderr}`);
    assert.equal(event.install, true);
    assert.equal(event.init, false);
  } finally {
    rmSync(fakeBin, { recursive: true, force: true });
    await ctx.close();
  }
});

// ---------------------------------------------------------------------------
// M8-14: GitHub egress proxy injection
// ---------------------------------------------------------------------------

const EGRESS_PROXY = "http://10.0.0.10:3128";
// The platform signs tokens with `[A-Za-z0-9._-]` only, so the URL needs no escaping.
const EGRESS_TOKEN = "v1.eyJzY29wZSI6ImVncmVzcyJ9.c2lnbmF0dXJl";
// #442: Squid rejects an empty Basic password before calling the auth helper,
// so the password slot must carry a non-empty placeholder.
const EGRESS_PROXY_WITH_TOKEN = `http://${EGRESS_TOKEN}:x@10.0.0.10:3128`;

function proxyEnvFrom(line) {
  const values = {};
  const matches = line.matchAll(/-e (HTTPS_PROXY|HTTP_PROXY|NO_PROXY)=([^ ]*)/g);
  for (const match of matches) values[match[1]] = match[2];
  return values;
}

test("the egress proxy env reaches the asset install and the agent exec", async () => {
  const fakeBin = installFakeBin();
  const logPath = join(fakeBin, "docker.log");
  const tasks = tasksPayload({
    runtimeSetup: { install_command: INSTALL_COMMAND, init_command: INIT_COMMAND },
    egressProxy: EGRESS_PROXY,
    egressToken: EGRESS_TOKEN,
  });
  // Distinct platform/object-storage hosts prove NO_PROXY is derived from the
  // payload rather than hard-coded.
  tasks.model.anthropic_base_url = "http://model-gateway.vpc:8000/model-gateway/anthropic";
  tasks.asset_snapshot.bundle_url = "https://bucket.oss-cn-hangzhou.aliyuncs.com/asset-bundle.json.gz";
  // Issue #446: the install command and the runner's own fetch must bypass the
  // GitHub-only proxy for both the internal and public OSS hosts.
  tasks.asset_snapshot.runtime_artifacts = [
    {
      filename: "codespec-1.3.1.tgz",
      sha256: "a".repeat(64),
      url: "https://bucket.oss-cn-hangzhou-internal.aliyuncs.com/runtime-artifacts/codespec.tgz",
      public_url: "https://bucket.oss-cn-hangzhou.aliyuncs.com/runtime-artifacts/codespec.tgz",
    },
  ];
  const ctx = await createScenario({
    cases,
    behavior: { tasks, modelToken: "model-token-test" },
  });
  try {
    const result = await runCase(ctx, fakeBin, logPath);
    assert.equal(result.code, 0, result.stderr);

    const lines = invocations(logPath);
    const install = lines[indexOf(lines, INSTALL_COMMAND)];
    const agent = lines[indexOf(lines, "claude-code-smoke.mjs")];
    for (const line of [install, agent]) {
      const env = proxyEnvFrom(line);
      assert.equal(env.HTTPS_PROXY, EGRESS_PROXY_WITH_TOKEN, line);
      assert.equal(env.HTTP_PROXY, EGRESS_PROXY_WITH_TOKEN, line);
      for (const value of [env.HTTPS_PROXY, env.HTTP_PROXY]) {
        const credential = new URL(value);
        assert.equal(credential.username, EGRESS_TOKEN, line);
        // #442: an empty password makes Squid answer 407 without invoking the
        // auth helper, so this assertion is the regression guard for the bug.
        assert.notEqual(credential.password, "", `empty Basic password in ${value}`);
      }
      const noProxy = new Set((env.NO_PROXY ?? "").split(","));
      for (const host of [
        "localhost",
        "127.0.0.1",
        "::1",
        "registry.npmmirror.com",
        // Issue #472: npmmirror redirects tarballs to its CDN, which npm
        // requests separately after the 302.
        "cdn.npmmirror.com",
        "registry.npmjs.org",
        "model-gateway.vpc",
        "bucket.oss-cn-hangzhou.aliyuncs.com",
        "bucket.oss-cn-hangzhou-internal.aliyuncs.com",
      ]) {
        assert.ok(noProxy.has(host), `NO_PROXY is missing ${host}: ${line}`);
      }
    }
    // The existing exec identity/order is preserved; proxy flags come after it.
    assert.ok(install.includes(`exec ${SETUP_IDENTITY} `), install);
    assert.ok(agent.startsWith("exec -u eval -e HOME=/home/eval -e WORKSPACE=/testbed "), agent);
  } finally {
    rmSync(fakeBin, { recursive: true, force: true });
    await ctx.close();
  }
});

test("a configured npm registry contributes its host to NO_PROXY", async () => {
  // Issue #472: the mirror is configurable, so NO_PROXY must follow it instead
  // of relying on the static defaults alone.
  const fakeBin = installFakeBin();
  const logPath = join(fakeBin, "docker.log");
  const ctx = await createScenario({
    cases,
    behavior: {
      tasks: tasksPayload({ egressProxy: EGRESS_PROXY }),
      modelToken: "model-token-test",
    },
  });
  try {
    const result = await runCase(ctx, fakeBin, logPath, {
      REAL_TASK_ASSET_NPM_REGISTRY: "https://npm.mirror.example/",
    });
    assert.equal(result.code, 0, result.stderr);

    const lines = invocations(logPath);
    const agent = lines[indexOf(lines, "claude-code-smoke.mjs")];
    const noProxy = new Set((proxyEnvFrom(agent).NO_PROXY ?? "").split(","));
    assert.ok(noProxy.has("npm.mirror.example"), agent);
    assert.ok(noProxy.has("cdn.npmmirror.com"), agent);
  } finally {
    rmSync(fakeBin, { recursive: true, force: true });
    await ctx.close();
  }
});

test("a proxy without an egress token keeps the credential-free URL", async () => {
  // Backward compatibility: the VPC private listener has no auth, so an old
  // payload (or a deliberately credential-free proxy) still works unchanged.
  const fakeBin = installFakeBin();
  const logPath = join(fakeBin, "docker.log");
  const ctx = await createScenario({
    cases,
    behavior: {
      tasks: tasksPayload({ egressProxy: EGRESS_PROXY }),
      modelToken: "model-token-test",
    },
  });
  try {
    const result = await runCase(ctx, fakeBin, logPath);
    assert.equal(result.code, 0, result.stderr);

    const lines = invocations(logPath);
    const agent = lines[indexOf(lines, "claude-code-smoke.mjs")];
    const env = proxyEnvFrom(agent);
    assert.equal(env.HTTPS_PROXY, EGRESS_PROXY, agent);
    assert.equal(env.HTTP_PROXY, EGRESS_PROXY, agent);
  } finally {
    rmSync(fakeBin, { recursive: true, force: true });
    await ctx.close();
  }
});

test("no proxy configuration leaves install and agent exec unchanged", async () => {
  const fakeBin = installFakeBin();
  const logPath = join(fakeBin, "docker.log");
  const ctx = await createScenario({
    cases,
    behavior: {
      tasks: tasksPayload({ runtimeSetup: { install_command: INSTALL_COMMAND, init_command: INIT_COMMAND } }),
      modelToken: "model-token-test",
    },
  });
  try {
    const result = await runCase(ctx, fakeBin, logPath);
    assert.equal(result.code, 0, result.stderr);

    const lines = invocations(logPath);
    const install = lines[indexOf(lines, INSTALL_COMMAND)];
    const agent = lines[indexOf(lines, "claude-code-smoke.mjs")];
    for (const line of [install, agent]) {
      assert.equal(proxyEnvFrom(line).HTTPS_PROXY, undefined, line);
      assert.equal(line.includes("-e HTTP_PROXY="), false, line);
      assert.equal(line.includes("-e NO_PROXY="), false, line);
    }
    assert.ok(install.includes(`exec ${SETUP_IDENTITY} `), install);
  } finally {
    rmSync(fakeBin, { recursive: true, force: true });
    await ctx.close();
  }
});

// ---------------------------------------------------------------------------
// M8-22: CLI-generated source mode (pinned commit archive + install/init)
// ---------------------------------------------------------------------------

const SOURCE_INSTALL = "npm ci && npm run build";
const SOURCE_INIT = "codespec init --tools claude";

/** Build a GitHub-shaped tarball (one wrapper directory) for source mode. */
function writeSourceArchive(dir, files) {
  const parent = join(dir, "source-parent");
  const wrapper = "chenmr0-OpenSpec-cn-abcdef0";
  for (const [path, content] of Object.entries(files)) {
    const target = join(parent, wrapper, path);
    mkdirSync(join(target, ".."), { recursive: true });
    writeFileSync(target, content);
  }
  const archivePath = join(dir, "source.tar.gz");
  const tar = spawnSync("tar", ["-czf", archivePath, "-C", parent, wrapper], {
    encoding: "utf8",
  });
  assert.equal(tar.status, 0, `tar failed: ${tar.stderr}`);
  const bytes = readFileSync(archivePath);
  return {
    archivePath,
    digest: `sha256:${createHash("sha256").update(bytes).digest("hex")}`,
    size: bytes.length,
  };
}

test("source mode rebuilds .claude from the pinned archive and skips the frozen snapshot", async () => {
  const fakeBin = installFakeBin();
  const logPath = join(fakeBin, "docker.log");
  const staticSkill = "---\nname: static-skill\n---\n# static\n";
  const archive = writeSourceArchive(fakeBin, {
    "package.json": '{"name":"codespec","version":"1.3.1"}',
    "skills/static-skill/SKILL.md": staticSkill,
  });
  const skillSha = `sha256:${createHash("sha256").update(staticSkill).digest("hex")}`;
  const ctx = await createScenario({
    cases,
    behavior: {
      tasks: tasksPayload({
        runtimeSetup: { install_command: SOURCE_INSTALL, init_command: SOURCE_INIT },
        assetSnapshot: {
          // A broken bundle proves source mode never materializes the frozen
          // load-test snapshot generated from the default branch.
          snapshot_id: "snap-frozen-source",
          asset_count: 2,
          bundle_url: "file:///nonexistent-frozen-bundle",
          bundle_digest: `sha256:${"0".repeat(64)}`,
          source_mode: true,
          repo_url: "https://github.com/chenmr0/OpenSpec-cn",
          requested_ref: "main-copy-ar",
          resolved_commit: "a".repeat(40),
          source_archive_url: `file://${archive.archivePath}`,
          source_archive_digest: archive.digest,
          source_archive_size: archive.size,
          assets: [
            {
              asset_type: "skill",
              name: "static-skill",
              path: "skills/static-skill",
              metadata: {
                generated: false,
                files: [{ path: "skills/static-skill/SKILL.md", sha256: skillSha }],
              },
            },
            {
              asset_type: "command",
              name: "opsx/propose",
              path: ".claude/commands/opsx/propose.md",
              metadata: {
                generated: true,
                runtime_path: "commands/opsx/propose.md",
                files: [{ path: "commands/opsx/propose.md", sha256: "sha256:frozen" }],
              },
            },
          ],
        },
      }),
      modelToken: "model-token-test",
      uploadUrls: true,
    },
  });
  try {
    const result = await runCase(ctx, fakeBin, logPath, { FAKE_INIT_COMMAND: SOURCE_INIT });
    assert.equal(result.code, 0, result.stderr);

    const lines = invocations(logPath);
    const sourceMount = lines.find((line) => line.includes(":/asset-source"));
    assert.ok(sourceMount, `missing source mount\n${lines.join("\n")}`);
    const install = indexOf(lines, SOURCE_INSTALL);
    const init = indexOf(lines, SOURCE_INIT);
    const agent = indexOf(lines, "claude-code-smoke.mjs");
    assert.ok(lines[install].includes("-w /asset-source"), lines[install]);
    assert.ok(lines[install].includes("ASSET_SOURCE_ROOT=/asset-source"), lines[install]);
    assert.ok(lines[init].includes("-w /testbed"), lines[init]);
    assert.ok(install < init && init < agent, "install -> init -> agent");
    assert.ok(
      !lines.some((line) => line.includes("asset-bundle.json.gz")),
      "the frozen bundle must not be downloaded in source mode",
    );
    assert.ok(
      lines.some((line) => line.startsWith("init-wrote:")),
      `init did not run\n${lines.join("\n")}`,
    );
    const agentSource = lines.find((line) => line.startsWith("agent-source:"));
    assert.ok(agentSource, `agent never recorded source assets\n${lines.join("\n")}`);
    assert.match(agentSource, /agent-source:static:PRESENT\|generated:PRESENT/);

    const ready = stderrEvents(result).find((item) => item.status === "asset_source_ready");
    assert.ok(ready, `missing asset_source_ready event\n${result.stderr}`);
    assert.equal(ready.resolved_commit, "a".repeat(40));

    const completed = requestsFor(ctx, "completed");
    assert.equal(completed.length, 1);
    assert.ok(
      (completed[0].body.trace_manifest?.objects ?? []).some(
        (object) => object.logical_path === "diagnostics/asset-source.json",
      ),
      "the source build record must be part of the trace",
    );
    const traceObject = (completed[0].body.trace_manifest?.objects ?? []).find(
      (object) => object.logical_path === "diagnostics/asset-source.json",
    );
    assert.ok(traceObject, "source build record missing from trace manifest");
    assert.ok(Number(traceObject.size) > 0, "source build record is empty");
  } finally {
    rmSync(fakeBin, { recursive: true, force: true });
    await ctx.close();
  }
});

// ---------------------------------------------------------------------------
// Issue #446: bounded install retry + OSS-cached runtime artifacts
// ---------------------------------------------------------------------------

const TRANSIENT_INSTALL_STDERR =
  "npm error code E503\nnpm error 503 Service Unavailable - GET https://release-assets.githubusercontent.com/codespec-1.3.1.tgz";
const ARTIFACT_NAME = "codespec-1.3.1.tgz";
const ARTIFACT_BYTES = Buffer.from("codespec-tarball-bytes");
const ARTIFACT_DIGEST = createHash("sha256").update(ARTIFACT_BYTES).digest("hex");
const ARTIFACT_INSTALL =
  'npm install --prefix "$HOME" --no-audit --no-fund "$ASSET_ARTIFACT_DIR/codespec-1.3.1.tgz"';
const LEGACY_ARTIFACT_INSTALL =
  'npm install --prefix "$HOME" --no-audit --no-fund https://github.com/Shadow-Azure/ai-eval-platform/releases/download/m8-10-cli-assets-2026-11-12/codespec-1.3.1.tgz';

function startArtifactServer() {
  const server = createServer((request, response) => {
    if (request.url?.startsWith(`/${ARTIFACT_NAME}`)) {
      response.writeHead(200, { "content-type": "application/octet-stream" });
      response.end(ARTIFACT_BYTES);
      return;
    }
    response.writeHead(404);
    response.end("missing");
  });
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      resolve({
        url: `http://127.0.0.1:${server.address().port}/${ARTIFACT_NAME}`,
        close: () => new Promise((done) => server.close(done)),
      });
    });
  });
}

function artifactDescriptor(url) {
  return [{ filename: ARTIFACT_NAME, sha256: ARTIFACT_DIGEST, url }];
}

test("a transient install failure is retried inside the case and recovers", async () => {
  const fakeBin = installFakeBin();
  const logPath = join(fakeBin, "docker.log");
  const failFile = join(fakeBin, "fail-count");
  const ctx = await createScenario({
    cases,
    behavior: {
      tasks: tasksPayload({ runtimeSetup: { install_command: INSTALL_COMMAND, init_command: INIT_COMMAND } }),
      modelToken: "model-token-test",
    },
  });
  try {
    const result = await runCase(ctx, fakeBin, logPath, {
      FAKE_FAIL_COMMAND: INSTALL_COMMAND,
      FAKE_FAIL_TIMES: "2",
      FAKE_FAIL_FILE: failFile,
      FAKE_FAIL_STDERR: TRANSIENT_INSTALL_STDERR,
    });
    assert.equal(result.code, 0, result.stderr);

    const lines = invocations(logPath);
    const installs = lines.filter((line) => line.includes(INSTALL_COMMAND));
    assert.equal(installs.length, 3, `expected three install attempts\n${lines.join("\n")}`);
    const cleanups = lines.filter((line) => line.includes("pkill -9"));
    assert.equal(cleanups.length, 2, "each retry must clean residual npm processes");
    // Cleanup happens between attempts, before the successful install.
    const firstInstall = lines.findIndex((line) => line.includes(INSTALL_COMMAND));
    const firstCleanup = lines.findIndex((line) => line.includes("pkill -9"));
    assert.ok(firstInstall < firstCleanup, "cleanup must follow the failed attempt");
    assert.ok(lines.some((line) => line.includes("claude-code-smoke.mjs")), "the agent must run after recovery");

    const recovered = stderrEvents(result).find((event) => event.status === "asset_install_recovered");
    assert.ok(recovered, `missing recovered-retry signal\n${result.stderr}`);
    assert.equal(recovered.attempts, 3);
    assert.equal(recovered.transient_failures, 2);

    const completed = requestsFor(ctx, "completed");
    assert.equal(completed.length, 1);
    assert.equal(completed[0].body.execution_status, "succeeded");
  } finally {
    rmSync(fakeBin, { recursive: true, force: true });
    await ctx.close();
  }
});

test("a timeout cleans the container before retrying", async () => {
  const fakeBin = installFakeBin();
  const logPath = join(fakeBin, "docker.log");
  const failFile = join(fakeBin, "fail-count");
  const ctx = await createScenario({
    cases,
    behavior: {
      tasks: tasksPayload({ runtimeSetup: { install_command: INSTALL_COMMAND, init_command: INIT_COMMAND } }),
      modelToken: "model-token-test",
    },
  });
  try {
    const result = await runCase(ctx, fakeBin, logPath, {
      FAKE_FAIL_COMMAND: INSTALL_COMMAND,
      FAKE_FAIL_TIMES: "1",
      FAKE_FAIL_FILE: failFile,
      FAKE_FAIL_STDERR: "资产 install 执行失败：docker 执行失败：spawnSync docker ETIMEDOUT",
    });
    assert.equal(result.code, 0, result.stderr);

    const lines = invocations(logPath);
    assert.equal(lines.filter((line) => line.includes(INSTALL_COMMAND)).length, 2);
    assert.equal(lines.filter((line) => line.includes("pkill -9")).length, 1);
    assert.ok(lines.some((line) => line.includes("claude-code-smoke.mjs")));
  } finally {
    rmSync(fakeBin, { recursive: true, force: true });
    await ctx.close();
  }
});

test("exhausted transient install attempts report a retryable transient code", async () => {
  const fakeBin = installFakeBin();
  const logPath = join(fakeBin, "docker.log");
  const failFile = join(fakeBin, "fail-count");
  const archive = writeSourceArchive(fakeBin, {
    "package.json": '{"name":"codespec","version":"1.3.1"}',
  });
  const ctx = await createScenario({
    cases,
    behavior: {
      tasks: tasksPayload({
        runtimeSetup: { install_command: SOURCE_INSTALL, init_command: SOURCE_INIT },
        assetSnapshot: {
          snapshot_id: "snap-source-retry",
          asset_count: 0,
          source_mode: true,
          repo_url: "https://github.com/chenmr0/OpenSpec-cn",
          resolved_commit: "a".repeat(40),
          source_archive_url: `file://${archive.archivePath}`,
          source_archive_digest: archive.digest,
          source_archive_size: archive.size,
          assets: [],
        },
      }),
      modelToken: "model-token-test",
      uploadUrls: true,
    },
  });
  try {
    const result = await runCase(ctx, fakeBin, logPath, {
      FAKE_FAIL_COMMAND: SOURCE_INSTALL,
      FAKE_FAIL_TIMES: "3",
      FAKE_FAIL_FILE: failFile,
      FAKE_FAIL_STDERR: TRANSIENT_INSTALL_STDERR,
      RUNNER_PRESIGN_UPLOADS: "1",
    });
    assert.equal(result.code, 0, result.stderr);

    const lines = invocations(logPath);
    assert.equal(lines.filter((line) => line.includes(SOURCE_INSTALL)).length, 3);
    assert.equal(lines.filter((line) => line.includes("pkill -9")).length, 2);
    assert.ok(!lines.some((line) => line.includes(SOURCE_INIT)), "init must not run after a failed install");
    assert.ok(!lines.some((line) => line.includes("claude-code-smoke.mjs")), "the agent must not run");

    const completed = requestsFor(ctx, "completed");
    assert.equal(completed.length, 1);
    assert.equal(completed[0].body.execution_status, "failed");
    const failure = completed[0].body.failure;
    assert.equal(failure.code, "asset_source_install_transient");
    assert.equal(failure.retryable, true);
    assert.match(failure.message, /第 1 次/);
    assert.match(failure.message, /第 3 次/);
    assert.equal(failure.attempts.length, 3);
    assert.deepEqual(
      failure.attempts.map(({ attempt, transient, code }) => ({ attempt, transient, code })),
      [
        { attempt: 1, transient: true, code: "E503" },
        { attempt: 2, transient: true, code: "E503" },
        { attempt: 3, transient: true, code: "E503" },
      ],
    );
    assert.match(failure.attempts[0].summary, /E503/);
    assert.match(failure.attempts[0].summary, /503 Service Unavailable/);

    const score = JSON.parse(ctx.platform.objects.get(completed[0].body.score_manifest.object_key).toString("utf8"));
    assert.equal(score["case-real"].error, "asset_source_install_transient");
    assert.match(score["case-real"].message, /第 1 次/);
    assert.match(score["case-real"].message, /第 2 次/);
    assert.match(score["case-real"].message, /第 3 次/);
  } finally {
    rmSync(fakeBin, { recursive: true, force: true });
    await ctx.close();
  }
});

test("a deterministic install failure fails on the first attempt", async () => {
  const fakeBin = installFakeBin();
  const logPath = join(fakeBin, "docker.log");
  const ctx = await createScenario({
    cases,
    behavior: {
      tasks: tasksPayload({ runtimeSetup: { install_command: INSTALL_COMMAND, init_command: INIT_COMMAND } }),
      modelToken: "model-token-test",
    },
  });
  try {
    const result = await runCase(ctx, fakeBin, logPath, {
      FAKE_FAIL_COMMAND: INSTALL_COMMAND,
      FAKE_FAIL_STDERR: "npm error code E404\nnpm error 404 Not Found",
    });
    assert.equal(result.code, 0, result.stderr);

    const lines = invocations(logPath);
    assert.equal(lines.filter((line) => line.includes(INSTALL_COMMAND)).length, 1);
    assert.equal(lines.filter((line) => line.includes("pkill -9")).length, 0);

    const completed = requestsFor(ctx, "completed");
    assert.equal(completed[0].body.failure.code, "asset_runtime_setup_failed");
    assert.equal(completed[0].body.failure.retryable, false);
    assert.doesNotMatch(completed[0].body.failure.message, /连续/);
    assert.deepEqual(completed[0].body.failure.attempts, [
      {
        attempt: 1,
        transient: false,
        code: "E404",
        summary:
          "[E404] npm error code E404 — npm error 404 Not Found",
      },
    ]);
  } finally {
    rmSync(fakeBin, { recursive: true, force: true });
    await ctx.close();
  }
});

test("runtime artifacts are downloaded, mounted and exported to the install command", async () => {
  const fakeBin = installFakeBin();
  const logPath = join(fakeBin, "docker.log");
  const server = await startArtifactServer();
  const ctx = await createScenario({
    cases,
    behavior: {
      tasks: tasksPayload({
        runtimeSetup: { install_command: ARTIFACT_INSTALL, init_command: INIT_COMMAND },
        assetSnapshot: { runtime_artifacts: artifactDescriptor(server.url) },
      }),
      modelToken: "model-token-test",
    },
  });
  try {
    const result = await runCase(ctx, fakeBin, logPath, { FAKE_INSTALL_COMMAND: ARTIFACT_INSTALL });
    assert.equal(result.code, 0, result.stderr);

    const lines = invocations(logPath);
    const run = lines.find((line) => line.includes("-d --name"));
    assert.ok(run.includes(":/asset-artifacts:ro"), `missing read-only artifact mount\n${run}`);
    const install = lines.find((line) => line.includes(ARTIFACT_INSTALL));
    assert.ok(install.includes("-e ASSET_ARTIFACT_DIR=/asset-artifacts"), install);
    assert.ok(install.includes("-e NPM_CONFIG_FETCH_TIMEOUT=60000"), install);
    assert.ok(install.includes("-e NPM_CONFIG_REGISTRY=https://registry.npmmirror.com"), install);
    assert.ok(
      lines.includes(`install-artifacts:${ARTIFACT_NAME},`),
      `install did not see the artifact\n${lines.join("\n")}`,
    );
    assert.ok(
      stderrEvents(result).some(
        (event) =>
          event.status === "asset_artifacts_ready" &&
          event.cache === "oss" &&
          event.files?.[0]?.filename === ARTIFACT_NAME,
      ),
      `missing asset_artifacts_ready\n${result.stderr}`,
    );
    const completed = requestsFor(ctx, "completed");
    assert.equal(completed[0].body.execution_status, "succeeded");
  } finally {
    await server.close();
    rmSync(fakeBin, { recursive: true, force: true });
    await ctx.close();
  }
});

test("a legacy GitHub URL install hits the OSS artifact and keeps the URL fallback", async () => {
  const fakeBin = installFakeBin();
  const logPath = join(fakeBin, "docker.log");
  const server = await startArtifactServer();
  const ctx = await createScenario({
    cases,
    behavior: {
      tasks: tasksPayload({
        runtimeSetup: { install_command: LEGACY_ARTIFACT_INSTALL, init_command: INIT_COMMAND },
        assetSnapshot: { runtime_artifacts: artifactDescriptor(server.url) },
      }),
      modelToken: "model-token-test",
    },
  });
  try {
    const result = await runCase(ctx, fakeBin, logPath, {
      FAKE_INSTALL_COMMAND: 'npm install --prefix "$HOME"',
    });
    assert.equal(result.code, 0, result.stderr);

    const lines = invocations(logPath);
    const run = lines.find((line) => line.includes("-d --name"));
    assert.ok(run.includes(":/asset-artifacts:ro"), `missing read-only artifact mount\n${run}`);
    const install = lines.find((line) => line.includes("$_asset_artifact_0"));
    assert.ok(install, `the install command was not rewritten\n${lines.join("\n")}`);
    assert.ok(
      install.includes(`_asset_artifact_0="/asset-artifacts/${ARTIFACT_NAME}"`),
      install,
    );
    assert.ok(
      install.includes(
        `_asset_artifact_0="https://github.com/Shadow-Azure/ai-eval-platform/releases/download/m8-10-cli-assets-2026-11-12/codespec-1.3.1.tgz"`,
      ),
      install,
    );
    assert.ok(install.includes("-e ASSET_ARTIFACT_DIR=/asset-artifacts"), install);
    assert.ok(install.includes("-e NPM_CONFIG_REGISTRY=https://registry.npmmirror.com"), install);
    assert.ok(
      lines.includes(`install-artifacts:${ARTIFACT_NAME},`),
      `install did not see the artifact\n${lines.join("\n")}`,
    );
    const ready = stderrEvents(result).find((event) => event.status === "asset_artifacts_ready");
    assert.ok(ready, `missing asset_artifacts_ready\n${result.stderr}`);
    assert.equal(ready.cache, "oss");
    assert.equal(ready.install_command_rewritten, true);
    assert.equal(requestsFor(ctx, "completed")[0].body.execution_status, "succeeded");
  } finally {
    await server.close();
    rmSync(fakeBin, { recursive: true, force: true });
    await ctx.close();
  }
});

test("a legacy URL command keeps the public fallback when the cache is unconfigured", async () => {
  const fakeBin = installFakeBin();
  const logPath = join(fakeBin, "docker.log");
  const ctx = await createScenario({
    cases,
    behavior: {
      tasks: tasksPayload({
        runtimeSetup: { install_command: LEGACY_ARTIFACT_INSTALL, init_command: INIT_COMMAND },
      }),
      modelToken: "model-token-test",
    },
  });
  try {
    const result = await runCase(ctx, fakeBin, logPath, {
      FAKE_INSTALL_COMMAND: LEGACY_ARTIFACT_INSTALL,
    });
    assert.equal(result.code, 0, result.stderr);

    const lines = invocations(logPath);
    assert.ok(!lines.some((line) => line.includes("-d --name") && line.includes(":/asset-artifacts")), "no mount expected");
    assert.ok(
      lines.some((line) => line.includes(LEGACY_ARTIFACT_INSTALL)),
      `the original public URL must stay as the fallback\n${lines.join("\n")}`,
    );
    const event = stderrEvents(result).find((item) => item.status === "asset_artifacts_unconfigured");
    assert.ok(event, `missing asset_artifacts_unconfigured\n${result.stderr}`);
    assert.equal(event.references_artifacts, false);
    assert.equal(requestsFor(ctx, "completed")[0].body.execution_status, "succeeded");
  } finally {
    rmSync(fakeBin, { recursive: true, force: true });
    await ctx.close();
  }
});

test("a cache download failure keeps the public fallback for a legacy URL command", async () => {
  const fakeBin = installFakeBin();
  const logPath = join(fakeBin, "docker.log");
  const ctx = await createScenario({
    cases,
    behavior: {
      tasks: tasksPayload({
        runtimeSetup: { install_command: LEGACY_ARTIFACT_INSTALL, init_command: INIT_COMMAND },
        assetSnapshot: {
          runtime_artifacts: artifactDescriptor("http://127.0.0.1:1/codespec-1.3.1.tgz"),
        },
      }),
      modelToken: "model-token-test",
    },
  });
  try {
    const result = await runCase(ctx, fakeBin, logPath, {
      FAKE_INSTALL_COMMAND: LEGACY_ARTIFACT_INSTALL,
    });
    assert.equal(result.code, 0, result.stderr);

    const lines = invocations(logPath);
    assert.ok(!lines.some((line) => line.includes("-d --name") && line.includes(":/asset-artifacts")), "no mount expected");
    assert.ok(
      lines.some((line) => line.includes(LEGACY_ARTIFACT_INSTALL)),
      `the original public URL must stay as the fallback\n${lines.join("\n")}`,
    );
    const event = stderrEvents(result).find((item) => item.status === "asset_artifacts_unavailable");
    assert.ok(event, `missing asset_artifacts_unavailable\n${result.stderr}`);
    assert.equal(event.references_artifacts, false);
    assert.equal(event.retryable, true);
    assert.equal(requestsFor(ctx, "completed")[0].body.execution_status, "succeeded");
  } finally {
    rmSync(fakeBin, { recursive: true, force: true });
    await ctx.close();
  }
});

test("a source-build install with unrelated artifacts downloads nothing", async () => {
  const fakeBin = installFakeBin();
  const logPath = join(fakeBin, "docker.log");
  const server = await startArtifactServer();
  const ctx = await createScenario({
    cases,
    behavior: {
      tasks: tasksPayload({
        runtimeSetup: { install_command: INSTALL_COMMAND, init_command: INIT_COMMAND },
        assetSnapshot: { runtime_artifacts: artifactDescriptor(server.url) },
      }),
      modelToken: "model-token-test",
    },
  });
  try {
    const result = await runCase(ctx, fakeBin, logPath);
    assert.equal(result.code, 0, result.stderr);
    const lines = invocations(logPath);
    assert.ok(
      !lines.some((line) => line.includes("-d --name") && line.includes(":/asset-artifacts")),
      "an unrelated command must not mount a large artifact set",
    );
    const event = stderrEvents(result).find((item) => item.status === "asset_artifacts_unused");
    assert.ok(event, `missing asset_artifacts_unused\n${result.stderr}`);
    assert.equal(event.artifacts, 1);
    assert.equal(requestsFor(ctx, "completed")[0].body.execution_status, "succeeded");
  } finally {
    await server.close();
    rmSync(fakeBin, { recursive: true, force: true });
    await ctx.close();
  }
});

test("an install command referencing the artifact dir without artifacts fails fast", async () => {
  const fakeBin = installFakeBin();
  const logPath = join(fakeBin, "docker.log");
  const ctx = await createScenario({
    cases,
    behavior: {
      tasks: tasksPayload({ runtimeSetup: { install_command: ARTIFACT_INSTALL, init_command: INIT_COMMAND } }),
      modelToken: "model-token-test",
    },
  });
  try {
    const result = await runCase(ctx, fakeBin, logPath);
    assert.equal(result.code, 0, result.stderr);
    const lines = invocations(logPath);
    assert.ok(!lines.some((line) => line.includes("-d --name")), "the container must not start");
    const completed = requestsFor(ctx, "completed");
    assert.equal(completed[0].body.failure.code, "asset_source_install_failed");
    assert.match(completed[0].body.failure.message, /ASSET_ARTIFACT_DIR/);
  } finally {
    rmSync(fakeBin, { recursive: true, force: true });
    await ctx.close();
  }
});

test("model token is refreshed per case after image pull, just before the agent starts", async () => {
  const fakeBin = installFakeBin();
  const logPath = join(fakeBin, "docker.log");
  const ctx = await createScenario({
    cases,
    behavior: {
      tasks: tasksPayload(),
      modelToken: (requestUrl) =>
        requestUrl.includes(`case_run_id=${CASE_RUN_ID}`)
          ? "model-token-case"
          : "model-token-shard",
    },
  });
  try {
    const result = await runCase(ctx, fakeBin, logPath);
    assert.equal(result.code, 0, result.stderr);

    const manifestRequests = ctx.platform.requests.filter((request) =>
      request.path.startsWith("/manifest"),
    );
    assert.ok(manifestRequests.length >= 2, "manifest must be fetched again before the agent");
    assert.ok(
      manifestRequests.some((request) =>
        request.path.includes(`case_run_id=${CASE_RUN_ID}`),
      ),
      "the pre-agent refresh must request this case's token",
    );
    assert.ok(
      stderrEvents(result).some((event) => event.status === "model_token_refreshed"),
      `missing model_token_refreshed event\n${result.stderr}`,
    );

    const lines = invocations(logPath);
    const agent = lines.find((line) => line.includes("claude-code-smoke.mjs"));
    assert.ok(agent, `agent never started\n${lines.join("\n")}`);
    assert.ok(
      agent.includes("CLAUDE_GATEWAY_TOKEN=model-token-case"),
      `agent did not receive the case token\n${agent}`,
    );
    assert.ok(
      !agent.includes("CLAUDE_GATEWAY_TOKEN=model-token-shard"),
      "agent must not receive the shard-level token",
    );
  } finally {
    rmSync(fakeBin, { recursive: true, force: true });
    await ctx.close();
  }
});

test("the case refresh survives a server idle close after a slow checkout", async () => {
  const fakeBin = installFakeBin();
  const logPath = join(fakeBin, "docker.log");
  const ctx = await createScenario({
    cases,
    behavior: {
      tasks: tasksPayload(),
      modelToken: (requestUrl) =>
        requestUrl.includes(`case_run_id=${CASE_RUN_ID}`)
          ? "model-token-case"
          : "model-token-shard",
      // uvicorn closes idle keep-alive connections after five seconds; shrink
      // the window while the fake checkout blocks the runner's event loop.
      keepAliveTimeout: 100,
    },
  });
  try {
    const result = await runCase(ctx, fakeBin, logPath, { FAKE_GIT_CHECKOUT_SLEEP: "1" });
    assert.equal(result.code, 0, result.stderr);

    assert.ok(
      stderrEvents(result).some((event) => event.status === "model_token_refreshed"),
      `the refresh after the blocked checkout must succeed\n${result.stderr}`,
    );
    const agent = invocations(logPath).find((line) => line.includes("claude-code-smoke.mjs"));
    assert.ok(agent, `agent never started\n${result.stderr}`);
    assert.ok(agent.includes("CLAUDE_GATEWAY_TOKEN=model-token-case"));
  } finally {
    rmSync(fakeBin, { recursive: true, force: true });
    await ctx.close();
  }
});

test("a transport failure during the case refresh fails closed and reports its cause", async () => {
  const fakeBin = installFakeBin();
  const logPath = join(fakeBin, "docker.log");
  const ctx = await createScenario({
    cases,
    behavior: {
      tasks: tasksPayload(),
      modelToken: "model-token-test",
      uploadUrls: true,
      // The early shard manifest succeeds; the per-case refresh is reset to
      // reproduce the stale keep-alive transport failure from production.
      manifestReset: (requestUrl) => requestUrl.includes("case_run_id="),
    },
  });
  try {
    const result = await runCase(ctx, fakeBin, logPath, { RUNNER_PRESIGN_UPLOADS: "1" });
    assert.equal(result.code, 0, result.stderr);

    const lines = invocations(logPath);
    assert.equal(
      lines.find((line) => line.includes("claude-code-smoke.mjs")),
      undefined,
      `agent must not start after a failed refresh\n${lines.join("\n")}`,
    );

    const refreshFailure = stderrEvents(result).find(
      (event) => event.status === "model_token_refresh_failed",
    );
    assert.ok(refreshFailure, `missing model_token_refresh_failed event\n${result.stderr}`);
    assert.equal(refreshFailure.case_run_id, CASE_RUN_ID);
    assert.equal(refreshFailure.cause_code, "ECONNRESET");

    const completed = requestsFor(ctx, "completed");
    assert.equal(completed.length, 1);
    assert.equal(completed[0].body.execution_status, "failed");
    const score = JSON.parse(
      ctx.platform.objects.get(completed[0].body.score_manifest.object_key).toString("utf8"),
    );
    assert.equal(score["case-real"].error, "model_token_unavailable");
    assert.match(score["case-real"].message, /ECONNRESET/);
  } finally {
    rmSync(fakeBin, { recursive: true, force: true });
    await ctx.close();
  }
});

test("a missing case model token fails closed before the agent starts", async () => {
  const fakeBin = installFakeBin();
  const logPath = join(fakeBin, "docker.log");
  const ctx = await createScenario({
    cases,
    behavior: {
      tasks: tasksPayload(),
      // Simulate an old platform: it only mints the shard-level token. The
      // new runner must not fall back to it.
      modelToken: (requestUrl) =>
        requestUrl.includes("case_run_id=") ? null : "model-token-shard",
    },
  });
  try {
    const result = await runCase(ctx, fakeBin, logPath);
    assert.equal(result.code, 0, result.stderr);

    const lines = invocations(logPath);
    assert.equal(
      lines.find((line) => line.includes("claude-code-smoke.mjs")),
      undefined,
      `agent must not start without a case token\n${lines.join("\n")}`,
    );
    const completed = requestsFor(ctx, "completed");
    assert.equal(completed.length, 1);
    assert.equal(completed[0].body.execution_status, "failed");
    assert.ok(
      stderrEvents(result).some(
        (event) =>
          event.status === "case_failed" &&
          event.error_code === "model_token_unavailable",
      ),
      `missing model_token_unavailable diagnostic\n${result.stderr}`,
    );
  } finally {
    rmSync(fakeBin, { recursive: true, force: true });
    await ctx.close();
  }
});
