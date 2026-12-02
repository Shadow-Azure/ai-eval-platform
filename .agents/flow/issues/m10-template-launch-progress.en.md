# [m10] Asynchronous template launch: fast 202, launch-progress query, and step modal

English | [中文](m10-template-launch-progress.md)

```yaml flow
kind: issue
milestone: m10
priority: P0
status: in-progress
scope:
  - .agents/flow/issues/m10-template-launch-progress.md
  - .agents/flow/issues/m10-template-launch-progress.en.md
  - .agents/flow/issues/m10-template-launch-progress.i18n.yaml
  - prototype/**
  - backend/app/api/eval_templates.py
  - backend/app/services/eval_launches.py
  - backend/app/services/eval_templates.py
  - backend/app/services/preparations.py
  - backend/app/services/dataset_image_artifacts.py
  - backend/app/services/agent_assets.py
  - backend/app/services/service_tokens.py
  - backend/app/models/evaluation.py
  - backend/app/models/agent_asset.py
  - backend/app/models/__init__.py
  - backend/app/worker/main.py
  - backend/app/config.py
  - backend/migrations/**
  - tests/backend/**
  - web/src/api/evalTemplates.ts
  - web/src/components/TemplateLaunchModal.tsx
  - web/src/pages/EvalDetailPage.tsx
  - web/src/styles/templates.css
  - docs/design/eval-platform-architecture.md
  - docs/design/eval-platform-architecture.en.md
  - docs/design/eval-platform-architecture.i18n.yaml
  - scripts/doc-budgets.manifest.json
  - plans/**
adr: []
github:
  number: 467
  url: https://github.com/Shadow-Azure/ai-eval-platform/issues/467
```

## Background

When the production console one-click-launches an OpenSpec-generated template, `POST /api/v1/eval-templates/{id}/launch` synchronously resolves assets, checks image readiness, and creates the run; once it exceeds the 60-second read timeout in `web/nginx.conf`, nginx answers 504. The backend keeps running and may create the run, but the console shows only a generic error and cannot tell whether the launch was accepted, which stage is slow, or whether a retry is safe. Issue #467 confirmed the design and landed the prototype (`prototype/app.js` and `styles.css` contain the launch-progress state machine).

## Goals

- The console launch opts into `Prefer: respond-async`: the API performs only the idempotency key, permission, template existence/enabled, and reporting-target checks, records an `eval_launch`, and immediately returns 202 with `launch_id`, `phase`, and `progress_url`.
- Add the `GET /api/v1/eval-launches/{launch_id}` progress read model with `accepted → resolving_assets → checking_images → creating_run → done/failed`, per-stage timings, error code, and `retryable`; `GET /api/v1/eval-launches?template_id=&active=true` resumes after the modal is closed.
- The frontend enters the step modal immediately after confirmation and follows the prototype's four stages, spinner, elapsed time, progress bar, and "closing the window does not interrupt"; a 504 or disconnect queries or replays with the same idempotency key and never creates a second run; the done state offers "view evaluation" and the failed state shows the stage, error code, and retry.
- Reuse the existing prepare/create chain without changing execution, scheduling, scoring, or traces; repeated launches of the same template reuse the image-readiness result and the `(source, ref, commit)` asset-snapshot cache instead of HEADing twice or scanning Git again.

## Acceptance

- Within one second of clicking launch the console shows the progress modal; the launch request returns 202 quickly and no longer shows a bare 504 after the gateway's 60-second timeout.
- The progress API returns the four steps' current status, durations, error code, and `retryable`; replaying the same idempotency key returns the same launch, and once the run exists the same run.
- Reopening the template or evaluation detail after closing the modal resumes the same launch's progress or terminal state; a failure offers retry and never leaves a half-created task.
- Backend tests cover fast acceptance, phase advancement, idempotent replay, failure mapping, and repeated-launch dedupe; `npm test`, `npm run verify:flow`, `npm run verify:docs`, the `web` build, and PR CI pass.
- The PR description contains before/after screenshots or a prototype comparison proving the implementation UI matches `prototype`.

## Non-goals

- No change to evaluation execution, scheduling, scoring, the runner dispatch protocol, or capacity/budget admission semantics.
- No new evaluation execution state; `eval_launch` records only the launch-stage progress.
- The machine-trigger synchronous compatibility path stays: callers that do not send `Prefer: respond-async` keep the previous contract.
