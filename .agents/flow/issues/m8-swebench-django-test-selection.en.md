# [m8] Fix SWE-bench Django test selection and report parsing

English | [中文](m8-swebench-django-test-selection.md)

```yaml flow
kind: issue
milestone: m8
priority: P2
status: in-progress
scope:
  - .agents/flow/issues/m8-swebench-django-test-selection.*
  - .agents/flow/issues/m8-egress-proxy-empty-password.*
  - runner/adapters/datasets/swebench.mjs
  - runner/scripts/real-task.mjs
  - backend/app/services/evaluations.py
  - backend/app/api/runners.py
  - tests/runner/**
  - tests/backend/**
  - plans/**
adr: []
github:
  number: 445
  url: https://github.com/Shadow-Azure/ai-eval-platform/issues/445
```

## Background

Django instances in the SWE-bench datasets store `FAIL_TO_PASS` / `PASS_TO_PASS` as unittest display names (for example `test_modelform_subclassed_model (model_forms.tests.ModelOneToOneFieldTests)`), but the runner appended them to `python -m pytest` verbatim. pytest treats those names as file paths and fails with `file or directory not found`, so no test runs; `parseReport` then marks every expected test as `failure`. Every Django case reports zero passes and `resolved=false` regardless of the patch. The production val mini and test mini runs reproduce it.

## Goals

- Derive test-selection arguments from the `test_patch` diff paths, following the official SWE-bench harness: Django paths become dotted module paths such as `model_forms.tests`; other repositories keep repository-relative file paths. Expected test names are only used for result comparison, never as command arguments.
- Run Django through `./tests/runtests.py --verbosity 2 --settings=test_sqlite --parallel 1` with the official locale environment; version 1.9 uses the official no-parallel variant. Pass the upstream `version` through the task payload to select the command.
- Choose the report parser per repository: port the official Django log parser (including docstring display names) and keep `PASSED` / `FAILED` / `ERROR` / `SKIPPED` for pytest.
- When the test command exits non-zero and no test status was parsed, report `scoring_failed` / `not_scored` instead of silently marking every expected test as failed.
- Add regression tests: a Django-style test id must go through the Django runner; Django log parsing; pytest parsing; no-output scoring failure.

## Acceptance

- `node --test tests/runner/*.test.mjs` and `npm test` pass, and PR CI is green.
- New regression cases cover: Django test_patch → `model_forms.tests`; the Django command contains `runtests.py` and no expected test name; correct, wrong and empty output yield resolved, unresolved and scoring_failed respectively.
- After deployment, rerun the Django cases under the issue #445 acceptance criteria: a correct patch is `resolved=true`, a wrong patch is `unresolved`, and P2P no longer reports zero passes. This PR only affects future evaluations.
