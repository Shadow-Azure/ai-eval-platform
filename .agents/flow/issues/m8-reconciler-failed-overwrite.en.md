# [m8] The reconciler must not overwrite a reported failed status with succeeded

English | [中文](m8-reconciler-failed-overwrite.md)

```yaml flow
kind: issue
milestone: m8
priority: P2
status: in-progress
scope:
  - .agents/flow/issues/m8-reconciler-failed-overwrite.*
  - .agents/flow/issues/m8-asset-install-retry-oss-cache.*
  - backend/app/services/case_attempts.py
  - backend/app/services/reconciler.py
  - tests/backend/**
  - plans/**
adr: []
github:
  number: 454
  url: https://github.com/Shadow-Azure/ai-eval-platform/issues/454
```

## Background

The test final evaluation case `django__django-11179` reported a failed completion, then 168ms later the reconciler's lost-callback backfill overwrote it with `succeeded`. The row carried `execution_status=succeeded` together with `failure.code=agent_crashed`, `failed_count` was short by one, and the case could never enter the retry-failed candidate set.

## Goal

- Guard the terminal write in the shared `finalize_completion` with a compare-and-set on the attempt status. The losing writer aborts without appending a second terminal event.
- Derive `execution_status=failed` from the score report's `failure`, legacy `error`, or `failure_reason`, and pass the failure detail through instead of defaulting to success.
- Cover the failed-report backfill, both race orders (callback first, backfill first), and rejection of a second terminal write in regression tests.

## Acceptance

- `django__django-11179` has `execution_status=failed`, and its run has `failed_count=21`.
- No row in the database has `execution_status=succeeded` with a non-null `failure_detail_json`.
- Targeted pytest, the full backend pytest suite, ruff, and PR CI pass; repeated reconciler passes do not change the terminal state.
