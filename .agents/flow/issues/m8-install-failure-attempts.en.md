# [m8] Asset-install failure classification keeps every attempt and shows the real error

English | [中文](m8-install-failure-attempts.md)

```yaml flow
kind: issue
milestone: m8
priority: P2
status: ready
scope:
  - .agents/flow/issues/m8-install-failure-attempts.*
  - backend/app/scoring/swebench.py
  - docs/**
  - plans/**
  - runner-contract/**
  - runner/**
  - tests/backend/**
  - tests/runner/**
  - tests/failure-view.test.mjs
  - web/**
adr: []
github:
  number: 453
  url: https://github.com/Shadow-Azure/ai-eval-platform/issues/453
```

## Background

`asset_source_install_failed` (permanent) and `asset_source_install_transient` (retryable) looked only at the last attempt, and the summary preferred the npm log-path tail. A production window with two clear `docker spawnSync ETIMEDOUT` attempts and a third npm error was classified permanent, while the console could not show whether the third attempt was a 404, a 503 or another deterministic error; another case with a nearly identical visible summary was transient. The decision was not auditable and could be wrong.

## Goal

- Keep `attempt`, `transient`, the real `code` and `summary` for every install attempt; `code` is the npm error code, HTTP status or spawn error code, and the summary keeps that line instead of the tail log path.
- Classify the whole attempt window: any transient attempt uses the `*_transient` code, while a deterministic attempt still fails fast inside the runner.
- Failure detail, the console case drawer and the HE report read the same structured `failure` record; the console lists each attempt's transient flag, code and summary.

## Acceptance

- A three-attempt window such as `django-10999` / `django-11066` shows each attempt's `transient` flag and real error code in the case drawer; the final code follows "any transient is transient".
- A single deterministic failure (for example `E404`) stays permanent and shows `E404` in the summary and detail instead of only the npm log path.
- A single `ETIMEDOUT` is transient; a mixed window is visible attempt by attempt and classifies as transient.
- Runner, backend and frontend contract tests cover the structured attempts; PR CI is green.
