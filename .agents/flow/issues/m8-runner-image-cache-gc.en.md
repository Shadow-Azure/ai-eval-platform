# [m8-496] Bounded dataset-image cache and cleanup for the fixed-linux runner

English | [中文](m8-runner-image-cache-gc.md)

```yaml flow
kind: issue
milestone: m8
priority: P2
status: in-progress
scope:
  - .agents/flow/issues/m8-runner-image-cache-gc.*
  - runner/**
  - tests/**
  - .github/workflows/**
  - plans/**
adr: []
github:
  number: 496
  url: https://github.com/Shadow-Azure/ai-eval-platform/issues/496
```

## Background

The fixed-linux runner keeps dataset images in the host Docker cache to speed up fixed-pool evaluations, and used to never remove them after a case. On 2026-12-05 a 100-case SWE-bench run loaded 44 images (4-15G each), about 70G in total, and filled the 79G `/data` disk; the scheduler worker then failed to write its heartbeat with `No space left on device`, and the remaining cases stayed queued. Existing cleanup only covers API/WEB/PROXY platform images and does not recognize `swebench/...`; the OSS image tarball is the only durable cache, but no host-side reclamation policy existed.

## Goals

- Bound the fixed runner's dataset-image cache by repository, age, count, and `/data` watermark, removing images not used by any container and outside the retention window.
- Keep images for the currently executing and upcoming fixed-pool cases; OSS tarballs remain the only durable cache, so the runner can download and load a removed image again from `image_tarball`.
- Make cleanup idempotent and observable (removed count, failures, freed space, `df -h /data`), and never let cleanup affect an evaluation.
- Cover `swebench/...` and other dataset repositories instead of only platform application images.

## Plan

- Add `runner/lib/image-cache-gc.mjs`: pure retention decisions plus Docker/df orchestration. Candidates are limited to dataset images whose repository matches a repository glob; images used by any container (including stopped/created), images with an unreadable creation time, and images still inside the grace window at normal disk pressure are never removed.
- Add the `runner/scripts/image-cache-gc.mjs` CLI: it reports removed/failed counts, estimated freed bytes, and `df` watermarks before and after, and supports `--dry-run` and `--record-path`; `RUNNER_IMAGE_GC_*` environment variables override the flags.
- Triggers: `.github/workflows/eval-shard.yml` runs it in an `always()` step after every case, and the new `.github/workflows/image-cache-gc.yml` runs it every six hours on the `pool-fixed-linux` host. Both are best effort and never change a case result.
- Defaults: at most 12 removable dataset images, a 7-day age cap, and a one-hour grace window at normal pressure; above 80% `/data` usage the grace shrinks to two minutes and the oldest removable images are deleted toward a 65% target. Platform application images remain owned by the deploy-time `deploy/common.sh` cleanup.

## Acceptance

- After repeated fixed-pool evaluations the host dataset-image count/usage stays bounded and `/data` remains below the watermark.
- Images used by running containers are never deleted; an unavailable tarball cannot cause the current image to be removed.
- Unit tests cover the keep/remove boundaries, watermark reclamation, dry-run, removal-failure continuation, and CLI idempotence; `node --test tests/runner/*.test.mjs` passes.
- Both the per-case step and the six-hour timer record removed count, freed space, and `df -h /data`; production verification records the cleanup log and watermark.
