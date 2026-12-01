/**
 * M8 (#375) structured failure record.
 *
 * Issue #453 adds the per-attempt install evidence: the runner's bounded retry
 * keeps each attempt's real code/status so the permanent/transient decision is
 * auditable instead of being hidden in a truncated npm log tail.
 */
export interface FailureAttempt {
  attempt: number;
  transient: boolean;
  code: string;
  summary: string;
}

export interface EvalFailure {
  code: string;
  message: string | null;
  phase: string | null;
  request_id: string | null;
  http_status: number | null;
  retryable: boolean | null;
  /** Empty for non-install failures and for rows written before #453. */
  attempts: FailureAttempt[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function optionalString(value: unknown): string | null {
  return typeof value === "string" && value ? value : null;
}

function parseFailureAttempts(value: unknown): FailureAttempt[] {
  if (!Array.isArray(value)) return [];
  const attempts: FailureAttempt[] = [];
  for (const raw of value.slice(0, 5)) {
    if (!isRecord(raw)) continue;
    const attempt = raw.attempt;
    const transient = raw.transient;
    const code = optionalString(raw.code);
    const summary = optionalString(raw.summary);
    if (
      typeof attempt !== "number" ||
      !Number.isInteger(attempt) ||
      attempt < 1 ||
      typeof transient !== "boolean" ||
      !code ||
      !summary
    ) {
      continue;
    }
    attempts.push({ attempt, transient, code, summary });
  }
  return attempts;
}

export function parseFailure(value: unknown): EvalFailure | null {
  if (!isRecord(value) || typeof value.code !== "string" || !value.code) return null;
  return {
    code: value.code,
    message: optionalString(value.message),
    phase: optionalString(value.phase),
    request_id: optionalString(value.request_id),
    http_status: typeof value.http_status === "number" ? value.http_status : null,
    retryable: typeof value.retryable === "boolean" ? value.retryable : null,
    attempts: parseFailureAttempts(value.attempts),
  };
}
