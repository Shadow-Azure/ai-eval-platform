# [m8] npm CDN egress and template artifact passthrough

English | [中文](m8-npm-cdn-egress-runtime-artifacts.md)

```yaml flow
kind: issue
milestone: m8
priority: P2
status: in-progress
scope:
  - .agents/flow/issues/m8-npm-cdn-egress-runtime-artifacts.*
  - runner/scripts/real-task.mjs
  - tests/runner/**
  - backend/app/services/agent_assets.py
  - backend/app/services/preflight.py
  - backend/app/services/preparations.py
  - tests/backend/**
  - docs/**
  - plans/**
adr: []
github:
  number: 472
  url: https://github.com/Shadow-Azure/ai-eval-platform/issues/472
```

## Background

All 10 cases of evaluation `8008c162` failed during asset install before the Agent started, with `asset_source_install_failed` and `npm error 403 Forbidden - GET https://cdn.npmmirror.com/...`. npm fetches package metadata from `registry.npmmirror.com`, then the tarball request is redirected with a 302 to `cdn.npmmirror.com`; the Runner's `NO_PROXY` listed only the registry host, so the new tarball connection entered the GitHub-only Squid and was denied.

The same shard log showed `asset_artifacts_unconfigured`: the template `prepare` path assembled `asset_snapshot` by hand and `_snapshot_asset()` copied another whitelist, both dropping `runtime_artifacts` / `runtime_artifacts_error`, so `codespec` had to fall back to the GitHub release.

## Goals

- With an egress proxy configured, `NO_PROXY` contains both the npm registry host and its tarball CDN host; the registry comes from `REAL_TASK_ASSET_NPM_REGISTRY`, and derivation cannot rely on the static defaults alone.
- Keep Squid's GitHub-only allowlist unchanged; the CDN connects directly through `NO_PROXY`.
- The template `prepare` path freezes the same `asset_snapshot_json` as direct create, including `runtime_artifacts` / `runtime_artifacts_error`.
- `task_asset_payload()` presigns URLs from the frozen immutable keys, so `asset_artifacts_ready(cache=oss)` is the normal path.
- Update the Chinese and English docs to explain that npm metadata and tarballs are two hosts, and regenerate the i18n records.

## Acceptance

- The runner unit test asserts that `NO_PROXY` contains both `registry.npmmirror.com` and `cdn.npmmirror.com` when a proxy is configured, and that a configured registry host is derived.
- The backend end-to-end test covers prepare → consume → `run.asset_snapshot_json` retaining both artifact fields, verifies the task payload presigns a URL, and proves `runtime_artifacts_error` is not swallowed into `null`.
- Backend pytest, runner tests, `npm test`, and the flow and docs gates pass.
- After deployment, rerun the same configuration and confirm zero install failures plus `asset_artifacts_ready(cache=oss)` in the shard log; that step needs the deployed environment and runs after merge.
