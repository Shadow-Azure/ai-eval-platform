import assert from "node:assert/strict";
import test from "node:test";

import { buildCaseTask, buildCaseTasks } from "../../runner/lib/task-payload.mjs";

const payload = {
  model: { name: "MiniMax-M2.7", anthropic_base_url: "http://gateway/anthropic" },
  execution_image_digest: "sha256:" + "a".repeat(64),
  scoring_image_digest: "sha256:" + "b".repeat(64),
  environment_image: "swebench/env:latest",
  adapter_key: "swebench",
  runtime: { key: "claude-code", version: "2.x" },
  asset_snapshot: {
    snapshot_id: "snap-1",
    resolved_commit: "c".repeat(40),
    asset_count: 1,
    bundle_url: "http://objects/bundle.json.gz",
    bundle_digest: "sha256:" + "d".repeat(64),
  },
  cases: [
    { case_run_id: "case-1", case_key: "a", prompt: "fix" },
    { case_run_id: "case-2", case_key: "b", prompt: "fix" },
  ],
};

test("run-wide asset snapshot is copied onto every case task", () => {
  const tasks = buildCaseTasks(payload);
  assert.equal(tasks.size, 2);
  for (const task of tasks.values()) {
    assert.equal(task.asset_snapshot.snapshot_id, "snap-1");
    assert.equal(task.asset_snapshot.bundle_url, "http://objects/bundle.json.gz");
    assert.equal(task.runtime_key, "claude-code");
    assert.equal(task.model.name, "MiniMax-M2.7");
  }
  assert.equal(tasks.get("case-2").case_key, "b");
});

test("missing asset snapshot is an explicit empty object, never undefined", () => {
  const task = buildCaseTask({ case_run_id: "case-1" }, { cases: [] });
  assert.deepEqual(task.asset_snapshot, {});
  assert.equal(task.max_turns, null);
  assert.equal(task.egress_proxy, null);
  assert.equal(task.egress_token, null);
  assert.equal(task.adapter_key, "swebench");
  assert.equal(task.runtime_key, "claude-code");
});

test("run-wide model budget is copied onto every case task", () => {
  const tasks = buildCaseTasks({
    ...payload,
    model: {
      ...payload.model,
      output_token_accounting: "combined",
      max_output_tokens: 131072,
      max_thinking_tokens: 32768,
    },
  });
  for (const task of tasks.values()) {
    assert.equal(task.model.output_token_accounting, "combined");
    assert.equal(task.model.max_output_tokens, 131072);
    assert.equal(task.model.max_thinking_tokens, 32768);
  }
});

test("run-wide max turns is copied onto every case task", () => {
  const tasks = buildCaseTasks({ ...payload, max_turns: 640 });
  for (const task of tasks.values()) {
    assert.equal(task.max_turns, 640);
  }
});

test("run-wide agent timeout is copied onto every case task", () => {
  const tasks = buildCaseTasks({ ...payload, agent_timeout_seconds: 4500 });
  for (const task of tasks.values()) {
    assert.equal(task.agent_timeout_seconds, 4500);
  }
  // Legacy payloads stay explicit instead of becoming undefined.
  for (const task of buildCaseTasks(payload).values()) {
    assert.equal(task.agent_timeout_seconds, null);
  }
});

test("run-wide egress proxy is copied onto every case task", () => {
  const tasks = buildCaseTasks({ ...payload, egress_proxy: "http://10.0.0.10:3128" });
  for (const task of tasks.values()) {
    assert.equal(task.egress_proxy, "http://10.0.0.10:3128");
    assert.equal(task.egress_token, null);
  }
});

test("run-wide egress token is copied onto every case task", () => {
  const token = "v1.eyJzY29wZSI6ImVncmVzcyJ9.c2lnbmF0dXJl";
  const tasks = buildCaseTasks({
    ...payload,
    egress_proxy: "http://10.0.0.10:3128",
    egress_token: token,
  });
  for (const task of tasks.values()) {
    assert.equal(task.egress_token, token);
  }
});

test("case-level environment image overrides the run-wide fallback", () => {
  const tasks = buildCaseTasks({
    ...payload,
    cases: [
      {
        case_run_id: "case-1",
        case_key: "a",
        environment_image: "swebench/sweb.eval.x86_64.astropy_1776_astropy-12907:latest",
      },
      { case_run_id: "case-2", case_key: "b" },
    ],
  });
  assert.equal(
    tasks.get("case-1").environment_image,
    "swebench/sweb.eval.x86_64.astropy_1776_astropy-12907:latest",
  );
  assert.equal(tasks.get("case-2").environment_image, "swebench/env:latest");
});

test("per-case image tarball descriptor survives the run-wide merge", () => {
  const tarball = {
    url: "https://bucket.oss-cn-hangzhou-internal.aliyuncs.com/dataset-images/x.tar.gz?sig=1",
    key: "dataset-images/x.tar.gz",
    image: "swebench/env:latest",
    format: "tar.gz",
  };
  const tasks = buildCaseTasks({
    ...payload,
    cases: [{ case_run_id: "case-1", case_key: "a", image_tarball: tarball }],
  });
  assert.deepEqual(tasks.get("case-1").image_tarball, tarball);
});
