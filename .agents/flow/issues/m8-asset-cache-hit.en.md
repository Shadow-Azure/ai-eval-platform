# [m8] Asset install hits the OSS artifact cache

English | [中文](m8-asset-cache-hit.md)

```yaml flow
kind: issue
milestone: m8
priority: P2
status: in-progress
scope:
  - .agents/flow/issues/m8-asset-cache-hit.*
  - .agents/flow/issues/m8-asset-install-retry-oss-cache.*
  - .agents/flow/issues/m8-resolve-rate-valid-metric.*
  - backend/app/api/agent_assets.py
  - backend/app/services/agent_assets.py
  - backend/app/services/asset_artifacts.py
  - runner/**
  - web/src/**
  - tests/runner/**
  - tests/backend/**
  - scripts/doc-budgets.manifest.json
  - docs/**
  - plans/**
adr: []
github:
  number: 452
  url: https://github.com/Shadow-Azure/ai-eval-platform/issues/452
```

## Background

In the fourth self-evolution evaluation, 25 cases in validation rounds 3/4 and the test baseline/final run failed after three consecutive asset-install timeouts. The root cause is that the #449 OSS artifact cache is explicit opt-in: the runner downloads and mounts the artifact only when the install command references `$ASSET_ARTIFACT_DIR`, while the existing CLI asset source still downloads the GitHub release tarball and then fetches dependencies from the default npm registry. The platform-wide `RUNTIME_ARTIFACTS` manifest also requires a new GitHub Secret entry for each new asset source, which is not a suitable fixed prerequisite for evolution objects.

## Goals

- Freeze artifact descriptors automatically from the install command when the asset snapshot freezes: download, verify sha256, mirror to OSS and store the descriptor in the snapshot; a new asset source needs no platform-wide Secret.
- Download and mount the snapshot artifacts for every install task that can use one, not only when the command text references `$ASSET_ARTIFACT_DIR`.
- Rewrite a legacy same-name tarball URL to prefer the read-only mount, keeping the original URL/default registry as the fallback when the cache is missing or the download fails.
- Keep `RUNTIME_ARTIFACTS` only as an optional fallback/prewarm for old snapshots, not a blocker for new sources.
- Use the same npm mirror as the runtime adapter during install (default `https://registry.npmmirror.com`), so a cached tarball does not still send dependencies to the public registry.
- Show the artifact-cache state on the asset-source page, with actionable guidance for unconfigured, unmatched and hit states.
- Record `asset_artifacts_ready`, the artifact source and the rewrite result in the case trace so operators can confirm an OSS hit.

## Acceptance

- Runner tests cover: a legacy GitHub URL is rewritten and mounted, an unconfigured cache keeps the original URL, a cache download failure keeps the original URL, the npm mirror env, and trace diagnostics.
- Backend tests cover the artifact-cache status; web typecheck/build passes; documentation and flow gates pass.
- Freeze a new asset source whose install command contains a tarball URL: the manifest gains `runtime_artifacts` and the object is written to OSS without adding a Secret.
- After deployment, rerun the same failed cases: the log contains `asset_artifacts_ready` and install no longer reaches the GitHub release; a missing cache still falls back.
