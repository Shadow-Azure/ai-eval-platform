# [m8] Fix double-counted resolve rate and add an execution-valid basis

English | [中文](m8-resolve-rate-valid-metric.md)

```yaml flow
kind: issue
milestone: m8
priority: P2
status: in-progress
scope:
  - .agents/flow/issues/m8-resolve-rate-valid-metric.*
  - .agents/flow/issues/m8-swebench-pytest-ansi-parsing.*
  - .agents/flow/issues/m8-asset-install-retry-oss-cache.*
  - backend/app/services/evaluations.py
  - backend/app/services/metrics.py
  - backend/app/services/comparison.py
  - backend/app/services/eval_templates.py
  - backend/app/scoring/service.py
  - backend/app/datasets/swebench.py
  - backend/app/api/results.py
  - backend/app/api/evaluations.py
  - web/src/api/evaluations.ts
  - web/src/api/evalTemplates.ts
  - web/src/pages/EvalDetailPage.tsx
  - web/src/pages/EvalsPage.tsx
  - web/src/pages/OverviewPage.tsx
  - web/src/pages/EvalTemplateDetailPage.tsx
  - web/src/components/TemplateHistoryModal.tsx
  - web/src/styles/eval-detail.css
  - tests/backend/**
  - docs/**
  - plans/**
adr: []
github:
  number: 456
  url: https://github.com/Shadow-Azure/ai-eval-platform/issues/456
```

## Background

The evaluation detail overview counts failed cases twice in `progress.resolve_rate`: their `result_status` is already `unresolved`, but the denominator also adds `failed`. The same run therefore shows two different resolve rates in the detail and in the list/metric cards. `resolved_rate_scored` is `resolved / (resolved + unresolved)`, and an infrastructure failure that still produces a `resolved=false` score report stays in that denominator, so it cannot answer "how did the cases that actually executed perform, after removing install failures, timeouts and crashes". The #451 validation and test runs were systematically depressed by infrastructure failures.

## Goals

- Change the detail overview resolve rate to `resolved / (resolved + unresolved)` so it matches the list column and metric cards.
- Keep the historical meaning of the official `resolved_rate = resolved / selected_total` and add `resolved_rate_valid = valid_resolved / execution_succeeded`, whose denominator only counts `execution_status=succeeded` cases.
- Expose the official, scored and valid bases plus `execution_failure_rate` in the detail, list, template history and status-poll APIs; the frontend labels each denominator.
- Document that `resolved_rate_scored` keeps infrastructure failures parsed as unresolved in its denominator and cannot replace the valid basis.
- Add unit tests with failed cases: detail and list agree, the valid basis excludes execution failures, and the scored basis stays on graded cases.

## Acceptance

- A run containing failed cases returns the same `resolve_rate` from detail, list and status APIs, and `resolved_rate_valid` uses the execution-succeeded count as its denominator.
- `resolved_rate`, `resolved_rate_scored`, `resolved_rate_valid` and `execution_failure_rate` have explicit metric definitions and documentation.
- Backend pytest, web typecheck/build, `npm test`, `npm run lint:docs` and `npm run verify:docs` pass.
- The PR description contains smoke-test screenshots compared with the `prototype`, and the screenshots are not committed to the repository.
