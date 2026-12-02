import assert from "node:assert/strict";
import test from "node:test";

import { modelBudgetEnv } from "../../runner/lib/model-budget.mjs";

test("maps the frozen model budget to the container env", () => {
  assert.deepEqual(
    modelBudgetEnv({ max_output_tokens: 131072, max_thinking_tokens: 32768 }),
    {
      CLAUDE_MAX_OUTPUT_TOKENS: "131072",
      CLAUDE_MAX_THINKING_TOKENS: "32768",
    },
  );
});

test("omits missing or non-positive budget values", () => {
  assert.deepEqual(modelBudgetEnv({}), {});
  assert.deepEqual(modelBudgetEnv(undefined), {});
  assert.deepEqual(modelBudgetEnv({ max_output_tokens: null, max_thinking_tokens: 0 }), {});
  assert.deepEqual(modelBudgetEnv({ max_output_tokens: "131072" }), {
    CLAUDE_MAX_OUTPUT_TOKENS: "131072",
  });
});
