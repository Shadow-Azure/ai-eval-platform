/**
 * Map the frozen model budget from the tasks payload to the in-container
 * environment read by `scripts/claude-code-smoke.mjs` (issue #475).
 *
 * The platform freezes the effective budget on the run; the runner only
 * forwards it. An absent/non-positive value stays absent so an unconfigured
 * model keeps Claude Code's historical defaults.
 */
export function modelBudgetEnv(model) {
  const env = {};
  const output = Number(model?.max_output_tokens);
  const thinking = Number(model?.max_thinking_tokens);
  if (Number.isInteger(output) && output > 0) {
    env.CLAUDE_MAX_OUTPUT_TOKENS = String(output);
  }
  if (Number.isInteger(thinking) && thinking > 0) {
    env.CLAUDE_MAX_THINKING_TOKENS = String(thinking);
  }
  return env;
}
