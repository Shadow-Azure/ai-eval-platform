# [m8] Model credential output and thinking budget

English | [中文](m8-model-output-budget.md)

```yaml flow
kind: issue
milestone: m8
priority: P1
status: in-progress
scope:
  - .agents/flow/issues/m8-model-output-budget.*
  - .agents/flow/issues/m8-spot-oss-image-tarball.*
  - backend/app/api/model_configs.py
  - backend/app/api/evaluations.py
  - backend/app/api/runners.py
  - backend/app/models/evaluation.py
  - backend/app/services/model_limits.py
  - backend/app/services/evaluations.py
  - backend/app/services/preparations.py
  - backend/app/services/lifecycle.py
  - backend/app/services/self_evolution.py
  - backend/migrations/versions/0038_model_budget.py
  - runner/**
  - tests/runner/**
  - tests/runtime-claude-code.test.mjs
  - tests/backend/**
  - web/src/**
  - docs/**
  - plans/**
  - scripts/doc-budgets.manifest.json
adr: []
github:
  number: 475
  url: https://github.com/Shadow-Azure/ai-eval-platform/issues/475
```

## Background

All 10 cases of evaluation b6c192fb ended as `agent_crashed`. qwen3.8-flash counts reply and thinking tokens against the same `max_tokens` window, while the Runner kept Claude Code's default 32000 output budget; the failure classifier then treated `output token maximum` as a permanent Agent crash.

## Goals

- Model credentials gain optional budget fields: output accounting, max output tokens and max thinking tokens; leaving them empty keeps existing models unchanged.
- Preparation and the run freeze the effective budget; the tasks API delivers it to the Runner.
- The Runner writes the budget to `CLAUDE_CODE_MAX_OUTPUT_TOKENS` and `MAX_THINKING_TOKENS`; when unconfigured, aliyun-bailian defaults to 131072 / 32768.
- The classifier reports output-limit errors as `model_output_limit` with the model name, current limit and suggested action.

## Acceptance

- The model config API validates the three budget fields and the combined accounting relation, and both sides point errors at the concrete form field.
- The model credential drawer follows the prototype for budget input, summary and remaining reply budget; an empty budget sends no new fields.
- A new run's record and tasks response carry the frozen budget; editing a model config does not change a started run.
- Runner tests assert the task-budget to environment mapping and the aliyun-bailian defaults; an output-limit trace fixture classifies as `model_output_limit`.
- Backend, Runner, Web, flow and docs gates pass.
