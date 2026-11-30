# [m8] Bounded asset-install retry and OSS-cached runtime CLI artifacts

English | [中文](m8-asset-install-retry-oss-cache.md)

```yaml flow
kind: issue
milestone: m8
priority: P2
status: in-progress
scope:
  - .agents/flow/issues/m8-asset-install-retry-oss-cache.*
  - .agents/flow/issues/m8-swebench-django-test-selection.*
  - .github/workflows/deploy.yml
  - deploy/**
  - backend/app/config.py
  - backend/app/services/agent_assets.py
  - backend/app/services/asset_artifacts.py
  - backend/app/services/lifecycle.py
  - backend/app/services/self_evolution.py
  - runner/**
  - web/src/utils/failure.ts
  - tests/runner/**
  - tests/backend/**
  - tests/deploy/**
  - scripts/cache-runtime-artifacts.py
  - scripts/doc-budgets.manifest.json
  - docs/**
  - plans/**
adr: []
github:
  number: 446
  url: https://github.com/Shadow-Azure/ai-eval-platform/issues/446
```

## Background

In the three val mini evaluations of 2026-11-29, 12 cases failed during asset installation: the CLI install command downloaded `codespec-1.3.1.tgz` from a GitHub release and saw 503, idle timeout or connection reset, and the only resolved case of the baseline disappeared for the same reason. The runner made exactly one 600-second install attempt, settled the failure as permanent, and kept only the last stderr.

## Goals

- Retry the install command inside the runner with a bounded budget: three attempts, 5s/15s backoff, 180 seconds per attempt, and only for 503, connection reset, idle timeout, DNS and docker-client timeout; 404/401/403/ENOSPC fail fast.
- Inject npm fast-fail settings per attempt; after a timeout, kill leftover npm/curl processes in the container before retrying, and accumulate every attempt's stderr.
- Mirror `RUNTIME_ARTIFACTS` CLI artifacts into the private OSS bucket as immutable sha256-addressed objects; the install task receives an internal presigned URL plus a public fallback, and the runner verifies sha256 before mounting the directory read-only as `$ASSET_ARTIFACT_DIR`.
- Report transient install exhaustion as `asset_source_install_transient` / `asset_runtime_setup_transient` in the retryable class; an unusable artifact uses `asset_artifact_unavailable`.

## Acceptance

- Runner tests cover transient recovery, exhausted retries, deterministic fast failure, timeout cleanup and artifact mounting; backend tests cover manifest validation, cache hit/miss, digest mismatch and task-payload presigning.
- `npm test`, `node --test tests/runner/*.test.mjs`, pytest and the deployment contract tests pass, and PR CI is green.
- After deployment, rerun the failed cases under issue #446: installation no longer reaches a GitHub release and transient faults recover within three attempts; this change only affects future evaluations.
