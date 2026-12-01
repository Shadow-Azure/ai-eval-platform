import assert from "node:assert/strict";
import test from "node:test";

import {
  AssetInstallError,
  assetInstallAttempts,
  assetInstallFailureCode,
  assetInstallTimeoutMs,
  isTransientAssetInstallFailure,
  parseBackoffMs,
  runAssetInstallWithRetry,
} from "../../runner/lib/asset-install-retry.mjs";

const transientSamples = [
  "npm error code E503\nnpm error 503 Service Unavailable - GET https://release-assets.githubusercontent.com/codespec.tgz",
  "npm error code EIDLETIMEOUT\nnpm error Idle timeout reached for host release-assets.githubusercontent.com:443",
  "network request to https://github.com/x failed, reason: socket hang up",
  "npm error code ECONNRESET",
  "npm error code EAI_AGAIN",
  "资产 install 执行失败：docker 执行失败：spawnSync docker ETIMEDOUT",
  "npm error code ERR_SOCKET_TIMEOUT",
];

const permanentSamples = [
  "npm error code E404\nnpm error 404 Not Found - GET https://github.com/x/codespec.tgz",
  "npm error code E401",
  "npm error code E403",
  "npm error code EACCES",
  "npm error code ENOSPC",
  "npm error code EEXIST",
  "资产 install 退出码 1：npm ERR! missing script: build",
  "certificate verify failed",
];

test("only transport-level install failures are retryable", () => {
  for (const sample of transientSamples) {
    assert.equal(isTransientAssetInstallFailure({ message: sample }), true, sample);
  }
  for (const sample of permanentSamples) {
    assert.equal(isTransientAssetInstallFailure({ message: sample }), false, sample);
  }
  assert.equal(isTransientAssetInstallFailure(null), false);
});

test("transient and permanent attempts map to distinct failure codes", () => {
  assert.equal(
    assetInstallFailureCode({ sourceCli: true, transient: true }),
    "asset_source_install_transient",
  );
  assert.equal(
    assetInstallFailureCode({ sourceCli: true, transient: false }),
    "asset_source_install_failed",
  );
  assert.equal(
    assetInstallFailureCode({ sourceCli: false, transient: true }),
    "asset_runtime_setup_transient",
  );
  assert.equal(
    assetInstallFailureCode({ sourceCli: false, transient: false }),
    "asset_runtime_setup_failed",
  );
});

test("retry budget, timeout and backoff are bounded and test-overridable", () => {
  assert.deepEqual(parseBackoffMs(undefined), [5_000, 15_000]);
  assert.deepEqual(parseBackoffMs("0,250"), [0, 250]);
  assert.deepEqual(parseBackoffMs("bogus"), [5_000, 15_000]);
  assert.deepEqual(parseBackoffMs([100]), [100]);
  assert.equal(assetInstallAttempts(undefined), 3);
  assert.equal(assetInstallAttempts("0"), 3);
  assert.equal(assetInstallAttempts("9"), 5);
  assert.equal(assetInstallTimeoutMs(undefined), 180_000);
  assert.equal(assetInstallTimeoutMs("10"), 30_000);
  assert.equal(assetInstallTimeoutMs("999999"), 600_000);
});

test("a transient failure retries after cleanup and succeeds", async () => {
  const attempts = [];
  const cleaned = [];
  const slept = [];
  const result = await runAssetInstallWithRetry({
    runAttempt: async ({ attempt }) => {
      attempts.push(attempt);
      if (attempt < 3) {
        throw Object.assign(new Error("npm error code E503"), {
          setupStderr: `attempt ${attempt} stderr`,
          phase: "install",
        });
      }
      return "installed";
    },
    cleanup: async ({ attempt }) => cleaned.push(attempt),
    sleep: async (ms) => slept.push(ms),
    attempts: 3,
    backoffMs: [10, 20],
    sourceCli: true,
  });
  assert.deepEqual(result, { output: "installed", attempts: 3, transientFailures: 2 });
  assert.deepEqual(attempts, [1, 2, 3]);
  assert.deepEqual(cleaned, [1, 2]);
  assert.deepEqual(slept, [10, 20]);
});

test("exhausted transient attempts carry every stderr and a retryable code", async () => {
  const errors = [];
  await assert.rejects(
    runAssetInstallWithRetry({
      runAttempt: async ({ attempt }) => {
        errors.push(attempt);
        throw Object.assign(new Error(`npm error code E503 (attempt ${attempt})`), {
          setupStderr: `stderr-${attempt}`,
        });
      },
      sleep: async () => {},
      attempts: 3,
      sourceCli: true,
    }),
    (error) => {
      assert.ok(error instanceof AssetInstallError);
      assert.equal(error.code, "asset_source_install_transient");
      assert.equal(error.retryable, true);
      assert.equal(error.transient, true);
      assert.equal(error.attempts, 3);
      assert.match(error.message, /第 1 次/);
      assert.match(error.message, /第 2 次/);
      assert.match(error.message, /第 3 次/);
      assert.match(error.setupStderr, /--- 第 1 次尝试 ---\nstderr-1/);
      assert.match(error.setupStderr, /stderr-2/);
      assert.match(error.setupStderr, /stderr-3/);
      assert.deepEqual(error.attemptDetails, [
        {
          attempt: 1,
          transient: true,
          code: "E503",
          summary: "[E503] npm error code E503 (attempt 1) — stderr-1",
        },
        {
          attempt: 2,
          transient: true,
          code: "E503",
          summary: "[E503] npm error code E503 (attempt 2) — stderr-2",
        },
        {
          attempt: 3,
          transient: true,
          code: "E503",
          summary: "[E503] npm error code E503 (attempt 3) — stderr-3",
        },
      ]);
      return true;
    },
  );
  assert.deepEqual(errors, [1, 2, 3]);
});

test("a mixed window keeps each attempt's code and classifies as transient", async () => {
  const attempts = [];
  await assert.rejects(
    runAssetInstallWithRetry({
      runAttempt: async ({ attempt }) => {
        attempts.push(attempt);
        if (attempt === 1) {
          throw Object.assign(new Error("资产 install 执行失败：docker 执行失败：spawnSync docker ETIMEDOUT"), {
            setupStderr: "",
          });
        }
        throw Object.assign(
          new Error("资产 install 退出码 1：npm error code E404\nnpm error 404 Not Found - GET https://github.com/x/codespec.tgz"),
          {
            setupStderr:
              "npm error code E404\nnpm error 404 Not Found - GET https://github.com/x/codespec.tgz\n" +
              "npm error A complete log of this run can be found in: /root/.npm/_logs/debug.log",
          },
        );
      },
      sleep: async () => {},
      attempts: 3,
      sourceCli: true,
    }),
    (error) => {
      assert.equal(error.code, "asset_source_install_transient");
      assert.equal(error.transient, true);
      assert.equal(error.retryable, true);
      assert.equal(error.attempts, 2);
      assert.equal(error.attemptDetails.length, 2);
      assert.deepEqual(
        error.attemptDetails.map(({ attempt, transient, code }) => ({ attempt, transient, code })),
        [
          { attempt: 1, transient: true, code: "ETIMEDOUT" },
          { attempt: 2, transient: false, code: "E404" },
        ],
      );
      assert.match(error.attemptDetails[0].summary, /ETIMEDOUT/);
      assert.match(error.attemptDetails[1].summary, /E404/);
      assert.match(error.attemptDetails[1].summary, /404 Not Found/);
      assert.doesNotMatch(error.attemptDetails[1].summary, /A complete log/);
      assert.match(error.message, /任一次瞬态/);
      assert.match(error.message, /第 1 次/);
      assert.match(error.message, /第 2 次/);
      assert.match(error.message, /\[E404\]/);
      return true;
    },
  );
  assert.deepEqual(attempts, [1, 2], "the deterministic attempt fails fast, no third try");
});

test("a single deterministic attempt exposes its real npm code, not the log path", async () => {
  await assert.rejects(
    runAssetInstallWithRetry({
      runAttempt: async () => {
        throw Object.assign(
          new Error("资产 install 退出码 1：npm error code E404"),
          {
            setupStderr:
              "npm error code E404\nnpm error 404 Not Found - GET https://github.com/x/codespec.tgz\n" +
              "npm error A complete log of this run can be found in: /root/.npm/_logs/debug.log",
          },
        );
      },
      attempts: 3,
      sourceCli: true,
    }),
    (error) => {
      assert.equal(error.code, "asset_source_install_failed");
      assert.equal(error.retryable, false);
      assert.equal(error.attempts, 1);
      assert.deepEqual(error.attemptDetails, [
        {
          attempt: 1,
          transient: false,
          code: "E404",
          summary:
            "[E404] npm error code E404 — npm error 404 Not Found - GET https://github.com/x/codespec.tgz",
        },
      ]);
      assert.match(error.message, /\[E404\]/);
      assert.doesNotMatch(error.message, /A complete log/);
      return true;
    },
  );
});

test("attempt summaries keep the error code but redact presigned URL queries", async () => {
  await assert.rejects(
    runAssetInstallWithRetry({
      runAttempt: async () => {
        throw Object.assign(
          new Error("资产 install 退出码 1：npm error code E403"),
          {
            setupStderr:
              "npm error code E403\n" +
              "npm error 403 Forbidden - GET https://oss.example.com/codespec.tgz?X-Amz-Signature=secret&Expires=1\n" +
              "npm error A complete log of this run can be found in: /root/.npm/_logs/debug.log",
          },
        );
      },
      attempts: 1,
      sourceCli: true,
    }),
    (error) => {
      const summary = error.attemptDetails[0].summary;
      assert.match(summary, /E403/);
      assert.match(summary, /https:\/\/oss\.example\.com\/codespec\.tgz/);
      assert.doesNotMatch(summary, /X-Amz-Signature|secret|Expires/);
      return true;
    },
  );
});

test("a single ETIMEDOUT attempt is transient and records the spawn error code", async () => {
  await assert.rejects(
    runAssetInstallWithRetry({
      runAttempt: async () => {
        throw Object.assign(
          new Error("资产 install 执行失败：docker 执行失败：spawnSync docker ETIMEDOUT"),
          { setupStderr: "" },
        );
      },
      attempts: 1,
      sourceCli: true,
    }),
    (error) => {
      assert.equal(error.code, "asset_source_install_transient");
      assert.equal(error.retryable, true);
      assert.equal(error.attemptDetails[0].code, "ETIMEDOUT");
      assert.equal(error.attemptDetails[0].transient, true);
      return true;
    },
  );
});

test("a deterministic failure fails fast without cleanup or sleep", async () => {
  let attempts = 0;
  let cleaned = 0;
  await assert.rejects(
    runAssetInstallWithRetry({
      runAttempt: async () => {
        attempts += 1;
        throw Object.assign(new Error("npm error code E404"), { setupStderr: "404" });
      },
      cleanup: async () => {
        cleaned += 1;
      },
      sleep: async () => {
        throw new Error("must not sleep");
      },
      attempts: 3,
      sourceCli: true,
    }),
    (error) => {
      assert.equal(error.code, "asset_source_install_failed");
      assert.equal(error.retryable, false);
      assert.equal(error.attempts, 1);
      return true;
    },
  );
  assert.equal(attempts, 1);
  assert.equal(cleaned, 0);
});

test("a cleanup failure never hides the original install failure", async () => {
  let attempts = 0;
  await assert.rejects(
    runAssetInstallWithRetry({
      runAttempt: async ({ attempt }) => {
        attempts += 1;
        if (attempt === 1) throw new Error("EIDLETIMEOUT");
        throw new Error("still EIDLETIMEOUT");
      },
      cleanup: async () => {
        throw new Error("docker unavailable");
      },
      sleep: async () => {},
      attempts: 2,
      sourceCli: true,
    }),
    (error) => {
      assert.equal(error.code, "asset_source_install_transient");
      assert.match(error.message, /第 2 次/);
      return true;
    },
  );
  assert.equal(attempts, 2);
});
