# Fix SWE-bench report parsing misjudged by pytest ANSI color codes

English | [中文](m8-swebench-pytest-ansi-parsing.md)

```yaml flow
kind: issue
milestone: m8
priority: P2
status: in-progress
scope:
  - .agents/flow/issues/m8-swebench-pytest-ansi-parsing.*
  - .agents/flow/issues/m8-asset-install-retry-oss-cache.*
  - runner/adapters/datasets/swebench.mjs
  - tests/runner/**
  - tests/fixtures/runner/**
  - plans/**
adr: []
github:
  number: 455
  url: https://github.com/Shadow-Azure/ai-eval-platform/issues/455
```

## Background

The test-baseline case `astropy__astropy-14598` is recorded as `scoring_failed` ("the test command produced no parseable test result"), yet the same shard output clearly contains `PASSED`, `FAILED` and `1 failed, 175 passed`. The cause is ANSI colour codes in the pytest output: `parsePytestLog` / `parseDjangoLog` match `^PASSED` after `trim()`, so the leading `\x1b[32m` makes the regex fail; `parseReport` then turns the empty status set into a scoring failure.

## Goals

- Strip ANSI SGR colour codes before parsing, shared by the pytest and Django parsers.
- Disable colour explicitly in the test command (`NO_COLOR=1`, `PY_COLORS=0` and pytest `--color=no`) so parsing no longer depends on the fallback.
- Add a regression case from the real ANSI output of `astropy-14598`, asserting a non-empty status set, `resolved=false`, and no `scoring_failed`.

## Acceptance

- The ANSI pytest output parses to 1 failed / 175 passed: F2P counts as failure, P2P as success, `resultStatus=unresolved`.
- Django ANSI output parses too, and existing Django and pytest parser cases do not regress.
- `node --test tests/runner/*.test.mjs`, `npm test`, `npm run verify:flow` and `npm run lint:docs` pass.
