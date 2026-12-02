# Image warmup stuck at 10/100: worker refill, slow-source timeouts and accelerations

English | [中文](m8-image-prep-acceleration.md)

```yaml flow
kind: issue
milestone: m8
priority: P1
status: in-progress
scope:
  - .agents/flow/issues/m8-image-prep-acceleration.*
  - backend/app/config.py
  - backend/app/services/dataset_images.py
  - backend/app/services/dataset_image_prep.py
  - backend/app/services/dataset_image_artifacts.py
  - backend/app/services/image_prep_health.py
  - backend/app/models/dataset.py
  - backend/app/api/dataset_image_sources.py
  - backend/app/worker/image_prep.py
  - backend/migrations/versions/0039*
  - deploy/docker-compose.prod.yml
  - tests/backend/**
  - tests/deploy/**
  - web/src/api/evaluations.ts
  - web/src/api/datasetImageSources.ts
  - web/src/pages/DatasetImageSourcesPage.tsx
  - web/src/components/RuntimeImagePrepCard.tsx
  - web/src/components/TemplateLaunchModal.tsx
  - web/src/pages/DatasetsPage.tsx
  - web/src/styles/**
  - docs/**
  - scripts/doc-budgets.manifest.json
  - plans/**
adr: []
github:
  number: 481
  url: https://github.com/Shadow-Azure/ai-eval-platform/issues/481
```

## Background

The production template `SWE-bench train · qwen3.8-flash × contended × OpenSpec concurrency 5` (100 cases, 100 1:1 images) left the launch modal stuck at "image preparation 10/100". #440 already shipped 4-way concurrency, source probing and version warmup, but three problems cancelled it out:

1. **Worker refill starvation (head-of-line blocking)**: the main loop's `idle` refill logic stopped submitting tasks after a batch containing one long task plus a few empty tasks finished, so only 1 of the 4 configured lanes actually ran and one slow image (per-source pull timeout 1800s) blocked the whole 90-image queue.
2. **Slow/broken sources burn 30 minutes each**: sources have no circuit breaker; 1Panel/VVVV/HubFast each consumed the full timeout. After a pull timeout the same source is not retried first (DinD already keeps completed layers), the worker just moves to the next source and starts over.
3. **No authenticated fast source**: source config only carries name/registry/prefix/enabled. Sources that require auth (1ms.run/ACR) are probed as `auth_required` and skipped; DinD also lacks the registry mirror the host Docker already has.
4. **Weak observability**: the UI shows no per-image phase/byte progress or queue ETA and still says "serial preparation", which contradicts the actual 4-way concurrency and amplifies the "stuck" impression.

See issue #481 for the production read-only snapshot and the full diagnosis.

## Goals

- Refactor the worker main loop into an injectable `run_loop()` (executor/clock/stop predicate) with unit tests; keep every free slot busy so a long task never blocks the queue.
- Source circuit breaker: sources with consecutive failures/timeouts beyond a threshold enter a cooldown window and are skipped (fallback to configured order when every source is cooling); reuse the existing rolling throughput stats for ranking.
- Pull fast-fail with resume: configurable per-source timeout; retry the same source once on transient errors (timeout/EOF/connection reset) before switching, reusing DinD's downloaded layers.
- Source authentication: `RegistrySource` gains optional auth (username/password); manifest probes send Basic auth and pulls run `docker login` via `--password-stdin` with a per-thread `DOCKER_CONFIG`; the API and settings page configure it and only echo `has_auth`, never the password.
- DinD can be configured with a registry mirror (optional deploy knob).
- Progress/ETA: the artifacts table records the per-image phase (pull/save/upload), phase timestamp and save byte progress; readiness carries phase, byte progress, queue ETA and the worker concurrency.
- UI: the launch-modal image prep card and detail drawer show phase/byte progress and ETA; "serial preparation" copy is replaced with the actual concurrency; layout follows the `prototype` screens.

## Acceptance

- Unit tests cover: no hot polling on an empty queue, continuous refill while a long task is in flight, sweep after drain, cooling sources skipped with fallback when all are cooling, same-source retry, auth login with per-thread isolation, progress heartbeat writes.
- `pytest`, `npm test`, `npm run lint:docs`, `npm run verify:docs`, `npm run verify:flow` and the web build all pass.
- The readiness response includes `phase`/`phase_updated_at`/`progress_bytes`/`eta_seconds` and the worker concurrency; the launch-modal card and drawer render them and the copy matches the concurrency.
- The image sources settings page can configure auth per source; GET responses only return `has_auth` and never the password.
- The PR description attaches smoke-test screenshots compared side-by-side with the `prototype` screens at the same viewport.
