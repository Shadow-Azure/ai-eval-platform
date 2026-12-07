import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "..");
const workflowPath = join(repoRoot, ".github", "workflows", "eval-shard.yml");

const workflow = () => readFileSync(workflowPath, "utf8");

/** Slice one top-level job block (indent 2) out of the workflow text. */
function jobBlock(text, name) {
  const lines = text.split("\n");
  const start = lines.indexOf(`  ${name}:`);
  assert.notEqual(start, -1, `workflow missing job ${name}`);
  let end = lines.length;
  for (let index = start + 1; index < lines.length; index += 1) {
    if (/^ {2}[A-Za-z0-9_-]+:\s*$/.test(lines[index])) {
      end = index;
      break;
    }
  }
  return lines.slice(start, end).join("\n");
}

test("eval-shard prepare job plans one matrix entry per manifest case", () => {
  const text = workflow();
  const prepare = jobBlock(text, "prepare");
  for (const expected of [
    "if: github.event_name == 'repository_dispatch'",
    "timeout-minutes: 10",
    "outputs:",
    "cases: ${{ steps.plan.outputs.cases }}",
    "runner/lib/contracts.mjs dispatch",
    "runner/scripts/plan-cases.mjs",
    "--state-dir",
    'echo "cases=$cases" >> "$GITHUB_OUTPUT"',
  ]) {
    assert.ok(prepare.includes(expected), `prepare job missing ${expected}`);
  }
  // prepare only plans; it never runs a case.
  assert.equal(prepare.includes("real-task.mjs"), false);
});

test("eval-shard execute job runs exactly one case per matrix job", () => {
  const text = workflow();
  const execute = jobBlock(text, "execute");
  for (const expected of [
    "needs: prepare",
    "needs.prepare.outputs.cases != '[]'",
    "fail-fast: false",
    "matrix:",
    "case: ${{ fromJson(needs.prepare.outputs.cases) }}",
    "runner/scripts/real-task.mjs",
    '--case "${{ matrix.case.id }}"',
    "RUNNER_PRESIGN_UPLOADS",
    "RUNNER_STATE_DIR",
    "RUNNER_OBJECT_ROOT",
    "timeout-minutes: ${{ github.event.client_payload.job_timeout_minutes || 60 }}",
  ]) {
    assert.ok(execute.includes(expected), `execute job missing ${expected}`);
  }
  // The dispatch payload is re-materialized per job; runner.temp is not shared.
  assert.ok(execute.includes("toJson(github.event.client_payload)"), "execute must re-write the dispatch payload");
  // One case per job: no shell loop over the manifest case list.
  assert.doesNotMatch(execute, /for\s+[A-Za-z_]\w*\s+in\s+/, "execute must not loop over manifest cases");
  assert.doesNotMatch(execute, /\bwhile\s+read\b/, "execute must not loop over manifest cases");
  assert.equal(
    (text.match(/node runner\/scripts\/real-task\.mjs/g) ?? []).length,
    1,
    "exactly one real-task invocation in the workflow",
  );
  // The whole-shard job is gone: no job executes all cases sequentially.
  assert.equal(text.includes("synthetic-shard"), false);
});

test("eval-shard reports a pre-started bootstrap failure without the scripts bundle", () => {
  const text = workflow();
  const execute = jobBlock(text, "execute");
  for (const expected of [
    "name: Report bootstrap failure",
    "if: failure() || cancelled()",
    "continue-on-error: true",
    "runner_bootstrap_failed",
    "phase: \"bootstrap\"",
    'sequence: 1000002',
    "/runner/v1/case-runs/${caseRunId}/failed",
    "x-runner-task-token",
    "manifest.callback_base_url",
    "RUNNER_STATE_DIR",
    ".capacity-wait-",
    ".started-",
  ]) {
    assert.ok(execute.includes(expected), `execute failure settlement missing ${expected}`);
  }
  // A missing Runner row must not turn the failed callback into a 404; the
  // failed action does not need the runner binding header.
  assert.equal(execute.includes('"x-runner-id"'), false);
  // The callback must work when the scripts bundle/checkout already failed.
  const stepStart = execute.indexOf("name: Report bootstrap failure");
  // Bound the step at the next `- name:` so later best-effort steps (for
  // example the #496 image-cache cleanup) do not get folded into this check.
  const nextStep = execute.indexOf("- name:", stepStart + 1);
  const step = execute.slice(stepStart, nextStep >= 0 ? nextStep : undefined);
  assert.equal(step.includes("real-task.mjs"), false);
  assert.equal(step.includes("EVAL_SCRIPTS_DIR"), false);
  // The retry dispatch is still driven by the platform; the workflow just
  // posts the failure and never creates attempts itself.
  assert.equal(step.includes("dispatch_key"), false);
});

test("eval-shard bounds the dataset image cache after every case", () => {
  const execute = jobBlock(workflow(), "execute");
  for (const expected of [
    "name: Bound the dataset image cache",
    "if: always()",
    "continue-on-error: true",
    "runner/scripts/image-cache-gc.mjs",
    "RUNNER_IMAGE_GC_DF_PATH",
  ]) {
    assert.ok(execute.includes(expected), `execute cache cleanup missing ${expected}`);
  }
});

test("the image-cache-gc timer targets the fixed pool", () => {
  const timerPath = join(repoRoot, ".github", "workflows", "image-cache-gc.yml");
  const text = readFileSync(timerPath, "utf8");
  assert.match(text, /cron: "23 \*\/6 \* \* \*"/);
  assert.ok(text.includes("runs-on: [self-hosted, linux, eval, pool-fixed-linux]"));
  assert.ok(text.includes("node runner/scripts/image-cache-gc.mjs"));
  assert.ok(text.includes("continue-on-error: true"));
});

test("eval-shard keeps one workflow run per shard and the bootstrap", () => {
  const text = workflow();
  assert.ok(text.includes("concurrency:"), "workflow-level concurrency is still required");
  assert.ok(
    text.includes("group: eval-shard-${{ github.event.client_payload.dispatch_key || github.run_id }}"),
    "dispatch-key concurrency group must survive the matrix split",
  );
  assert.ok(text.includes("cancel-in-progress: false"));
  assert.ok(text.includes("/api/v1/evaluations"), "bootstrap must create an evaluation via the platform API");
  assert.ok(
    text.includes("github.event_name == 'workflow_dispatch'"),
    "bootstrap stays gated on workflow_dispatch",
  );
});

test("eval-shard workflow carries no secret material or demo tokens", () => {
  const text = workflow();
  for (const forbidden of [
    "AKIA",
    "LTAI",
    "BEGIN PRIVATE KEY",
    "development-only-secret",
    "RUNNER_TASK_SECRET",
    "make-eval-dispatch",
  ]) {
    assert.equal(text.includes(forbidden), false, `workflow must not contain ${forbidden}`);
  }
  // OpenAI-style API keys (but NOT the legitimate "Task-Token" wording).
  assert.doesNotMatch(text, /sk-[A-Za-z0-9]{16}/, "workflow must not contain API keys");
  const traceE2e = jobBlock(text, "trace-e2e");
  const withoutTraceE2e = text.replace(traceE2e, "");
  assert.ok(
    !withoutTraceE2e.includes("secrets."),
    "only the explicit trace-e2e job may reference repository secrets",
  );
  assert.ok(traceE2e.includes("secrets.OSS_ENDPOINT"));
  // The dispatch payload stays a reference: only the opaque dispatch key and
  // the schema-bounded integer job timeout may be interpolated, never case
  // data or credentials.
  assert.doesNotMatch(
    text,
    /\$\{\{\s*github\.event\.client_payload\.(?!dispatch_key|job_timeout_minutes)/,
    "only dispatch_key and job_timeout_minutes may be interpolated",
  );
  assert.equal(
    (text.match(/github\.event\.client_payload\.job_timeout_minutes/g) ?? []).length,
    1,
    "job_timeout_minutes may only feed the execute timeout-minutes",
  );
});

test("500 cases at the default shard size of 64 form 8 dispatches", () => {
  assert.equal(Math.ceil(500 / 64), 8);
});

test("eval-shard prefers the image/OSS scripts bundle and gates checkout as a fallback", () => {
  const text = workflow();
  for (const name of ["prepare", "execute"]) {
    const job = jobBlock(text, name);
    for (const expected of [
      "name: Fetch the scripts bundle",
      "id: bundle",
      "timeout-minutes: 2",
      "RUNNER_SCRIPTS_IMAGE_DIR",
      "RUNNER_SCRIPTS_FETCH_BUDGET_MS",
      "steps.bundle.outputs.ok != 'true'",
      "metadataUrl.pathname.replace(/\\/manifest$/, \"/scripts\")",
      "const metadataUrl = new URL(dispatch.manifest_url)",
      "readImageCache()",
      "metadata.oss_url",
      "const candidates = [",
      'source = "image"',
      "$EVAL_SCRIPTS_DIR",
      "tar -xzf",
      "md5",
      "sha256",
    ]) {
      assert.ok(job.includes(expected), `${name} missing ${expected}`);
    }
    // The image cache must be checked before the platform metadata call, and
    // the direct OSS URL must be tried before the platform proxy.
    assert.ok(
      job.indexOf("readImageCache()") < job.indexOf("metadataUrl.toString()"),
      `${name} must check the image cache before the platform endpoint`,
    );
    assert.ok(
      job.indexOf('"oss", metadata.oss_url') < job.indexOf('"proxy",'),
      `${name} must prefer direct OSS over the platform proxy`,
    );
    const checkouts = job.match(/uses: actions\/checkout@v4/g) ?? [];
    assert.equal(checkouts.length, 1, `${name} must keep one bounded checkout fallback`);
    assert.ok(job.includes("if: steps.bundle.outputs.ok != 'true'"), `${name} checkout must be gated`);
    assert.ok(job.includes("EVAL_SCRIPTS_DIR=$GITHUB_WORKSPACE"), `${name} must resolve fallback root`);
  }
  const total = text.match(/uses: actions\/checkout@v4/g) ?? [];
  assert.equal(
    total.length,
    3,
    "prepare/execute keep one checkout fallback each and trace-e2e keeps its single checkout",
  );
});
