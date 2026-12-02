# One-click template launch fails when images are not ready: reuse the wizard precheck and wait for readiness

English | [中文](m8-template-launch-image-wait.md)

```yaml flow
kind: issue
milestone: m8
priority: P1
status: ready
scope:
  - .agents/flow/issues/m8-template-launch-image-wait.*
  - backend/app/api/eval_templates.py
  - backend/app/services/dataset_image_artifacts.py
  - backend/app/services/eval_templates.py
  - backend/app/services/preparations.py
  - tests/backend/test_eval_templates.py
  - tests/backend/test_dataset_image_artifacts.py
  - tests/backend/test_template_image_readiness.py
  - web/src/api/evalTemplates.ts
  - web/src/api/evaluations.ts
  - web/src/components/TemplateLaunchModal.tsx
  - web/src/components/RuntimeImagePrepCard.tsx
  - web/src/components/TemplateBits.tsx
  - web/src/styles/templates.css
  - web/screenshots/**
  - docs/design/eval-platform-architecture.md
  - docs/design/eval-platform-architecture.en.md
  - docs/design/eval-platform-architecture.i18n.yaml
  - scripts/doc-budgets.manifest.json
  - plans/**
adr: []
github:
  number: 478
  url: https://github.com/Shadow-Azure/ai-eval-platform/issues/478
```

## Background

Production template `c0b70982-c276-4bdd-aecc-e8faeda9c09a` (SWE-bench train mini · qwen3.8-flash) failed its first two launches with `image_not_ready`: 6 of 10 case images were ready while the four newly added astropy images were still being prepared; the image-prep worker finished about 13 minutes later. The one-click template launch's `checking_images` performs a single readiness check and fails terminally when images are not ready. The wizard (manual evaluation) shows an image-prep card and disables launch until ready, but the template launch modal does not reuse that precheck and only validates execution/scoring digests. The first launch therefore always fails and the operator must wait and retry manually, which contradicts the expectation that clicking launch waits for images and continues.

## Goals

- Reuse the wizard's image readiness precheck in the template launch modal: show X/Y ready, preparing/failed/missing, and overall/per-image status.
- When not ready, enqueue preparation and poll; continue creating the evaluation automatically once all images are ready, without a manual retry.
- On terminal preparation failure, show per-image errors plus retry/recheck actions without creating an evaluation.
- Keep the async/sync launch contract unchanged: do not wait inside the launch job and do not change the machine caller's `image_not_ready` semantics.
- Closing the modal stops auto-continuation while server-side preparation continues; reopening shows the latest state.

## Acceptance

- Opening the launch modal for an unprewarmed template shows 6/10 ready and the four preparing images per image; confirming launch enters a waiting state instead of creating a failed launch first.
- Once preparation reaches 10/10, the evaluation is created automatically and enters the existing launch progress without a second click.
- On preparation failure or an offline worker, the modal shows the concrete reason and actionable controls and does not create an evaluation.
- Closing the modal leaves preparation running; reopening shows the latest readiness and does not duplicate the evaluation.
- New template readiness/warmup APIs have tests for auth, tenant, selected cases, and worker state; `npm test`, `npm run verify:flow`, `npm run lint:docs`, `npm run verify:docs`, and the `web` build pass.
- The PR description includes same-template, same-viewport before/after screenshots proving the modal waiting/auto-continue behavior matches the proposal.
