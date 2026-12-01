# [m8] Preserve runtime artifact descriptors in evaluation snapshots

English | [中文](m8-snapshot-preserve-runtime-artifacts.md)

```yaml flow
kind: issue
milestone: m8
priority: P2
status: in-progress
scope:
  - .agents/flow/issues/m8-snapshot-preserve-runtime-artifacts.*
  - backend/app/services/agent_assets.py
  - backend/app/services/asset_artifacts.py
  - backend/app/api/evaluations.py
  - backend/app/api/runners.py
  - runner/**
  - tests/backend/**
  - tests/runner/**
  - docs/**
  - plans/**
adr: []
github:
  number: 468
  url: https://github.com/Shadow-Azure/ai-eval-platform/issues/468
```

## Background

The val mini evaluation 9bc8b3bc failed all 10 cases during asset install on 2026-12-01, with `asset_source_install_transient` / `asset_source_install_failed`. Production shard logs showed `asset_artifacts_unconfigured` with `error=null`: the `runtime_artifacts` already written to the snapshot manifest at resolve time were not frozen into `eval_run` by `asset_snapshot_json()`, so task dispatch fell back to the empty global `RUNTIME_ARTIFACTS` and the runner kept downloading from the GitHub release and npm CDN.

## Goals

- Freeze `runtime_artifacts` and `runtime_artifacts_error` into the evaluation snapshot, keeping only immutable keys, digests and the upstream URL, never presigned URLs.
- Let the runner task payload presign per-task URLs from the snapshot keys, so `asset_artifacts_ready(cache=oss)` is the normal path instead of depending on the global list.
- Surface a pending snapshot's download error through the freeze chain instead of reporting `error:null`.
- Add a regression test for the full resolve → create evaluation → runner task payload flow, plus error freezing for a pending snapshot.

## Acceptance

- A new evaluation's `asset_snapshot_json` contains `runtime_artifacts` / `runtime_artifacts_error`, and the descriptors contain no `url`.
- The same run's task payload presigns artifact URLs whose `filename` matches the install command, so the runner can emit `asset_artifacts_ready`.
- A pending snapshot's evaluation keeps the real error text in its frozen JSON.
- The full backend pytest suite, `ruff check`, and the flow and docs gates pass.
