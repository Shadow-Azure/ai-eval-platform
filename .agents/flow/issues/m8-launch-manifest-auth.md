# 修复模板启动失败：分片 manifest 误带镜像源 auth 字段

[English](m8-launch-manifest-auth.en.md) | 中文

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

## 背景

2026-12-02 19:45 UTC 部署后，所有评测模板启动在 `creating_run` 阶段失败，控制台显示「错误码：launch_worker_failed 启动后台任务异常，请重试」；`eval_launch.error_details_json` 只留下 `{"phase": "creating_run", "error_type": "EvaluationInvalid"}`。部署前 15:21 UTC 的最后一次启动成功，部署后 4 次启动（含另一个 deepseek 模板）全部同一错误。

根因是 #481（6f2c218）为镜像源认证给 `RegistrySource.as_dict()` 增加 `auth` 字段，而分片 manifest 通过 `source_records()` 生成 `image_sources`。manifest 契约 `runner-contract/schemas/v1/task-manifest.schema.json` 对 `image_sources` 条目设置 `additionalProperties: false`，多出的 `auth` 使 `validate_payload("manifest", ...)` 抛出 `ContractInvalid`，再被包装成 `EvaluationInvalid`（分片契约校验失败），最终由启动执行器映射为通用 `launch_worker_failed`。同理，case 重试与 resume-budget 的 manifest 生成也会失败。

manifest 会写入 outbox `payload_json` 并下发给 Runner，不能携带仓库凭据，因此修复方向不是放宽契约，而是让 manifest 只投影契约字段（name/registry/prefix/enabled）。`auth` 仍保留在镜像源持久化与镜像准备拉取路径上（#481 的认证能力）。

## 目标

- 分片 manifest 的 `image_sources` 只包含契约字段，永不携带 `auth` 或凭据。
- 模板启动与 case 重试的 manifest 生成恢复通过契约校验。
- 补回归测试：带 `auth` 的镜像源仍生成合法 manifest。

## 验收

- 带 `auth` 的 `RegistrySource` 构建的 manifest 通过 `validate_payload("manifest", ...)`，且 `image_sources` 不含 `auth`、`has_auth` 或密码。
- 模板启动链路（`launch_template` → `consume_preparation` → `create_synthetic_evaluation`）的现有单测全部通过。
- `pytest`、`npm test`、`npm run verify:flow` 通过。
