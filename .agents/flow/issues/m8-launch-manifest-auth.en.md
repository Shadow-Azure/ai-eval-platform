# Fix template launches failing on the shard manifest's extra image-source auth field

English | [中文](m8-launch-manifest-auth.md)

```yaml flow
kind: issue
milestone: m8
priority: P1
status: in-progress
scope:
  - .agents/flow/issues/m8-launch-manifest-auth.*
  - backend/app/services/dataset_images.py
  - backend/app/services/evaluations.py
  - backend/app/services/case_attempts.py
  - tests/backend/**
adr: []
github:
  number: 485
  url: https://github.com/Shadow-Azure/ai-eval-platform/issues/485
```

## Background

After the 2026-12-02 19:45 UTC deployment, every eval-template launch failed at the `creating_run` stage and the console showed "error code: launch_worker_failed, background launch task failed, please retry"; `eval_launch.error_details_json` only kept `{"phase": "creating_run", "error_type": "EvaluationInvalid"}`. The last successful launch was at 15:21 UTC before the deployment; the four launches after it (including another deepseek template) all failed the same way.

The root cause is #481 (6f2c218), which added an `auth` field to `RegistrySource.as_dict()` for registry authentication while the shard manifest builds `image_sources` through `source_records()`. The manifest contract `runner-contract/schemas/v1/task-manifest.schema.json` sets `additionalProperties: false` on `image_sources` entries, so the extra `auth` makes `validate_payload("manifest", ...)` raise `ContractInvalid`, which is wrapped as `EvaluationInvalid` (shard contract validation failed) and finally mapped to the generic `launch_worker_failed`. The same applies to case retry and resume-budget manifests.

The manifest is persisted into outbox `payload_json` and served to Runners, so it must never carry registry credentials; the fix must therefore project only the contract fields (name/registry/prefix/enabled) instead of relaxing the contract. `auth` stays on the registry-source persistence and image-prep pull paths (#481's authentication capability).

## Goals

- The shard manifest's `image_sources` contains only contract fields and never `auth` or credentials.
- Manifest generation for template launches and case retries passes contract validation again.
- Add a regression test: a source with `auth` still yields a valid manifest.

## Acceptance

- A manifest built from `RegistrySource` entries with `auth` passes `validate_payload("manifest", ...)` and its `image_sources` contain no `auth`, `has_auth` or password.
- The existing template launch chain tests (`launch_template` → `consume_preparation` → `create_synthetic_evaluation`) pass.
- `pytest`, `npm test` and `npm run verify:flow` pass.
