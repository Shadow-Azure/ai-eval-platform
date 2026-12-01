# [m8] 评测快照保留运行时制品描述符

[English](m8-snapshot-preserve-runtime-artifacts.en.md) | 中文

```yaml flow
kind: issue
milestone: m8
priority: P2
status: in-progress
scope:
  - .agents/flow/issues/m8-snapshot-preserve-runtime-artifacts.*
  - backend/app/services/agent_assets.py
  - backend/app/services/asset_artifacts.py
  - backend/app/api/evaluations.py
  - backend/app/api/runners.py
  - runner/**
  - tests/backend/**
  - tests/runner/**
  - docs/**
  - plans/**
adr: []
github:
  number: 468
  url: https://github.com/Shadow-Azure/ai-eval-platform/issues/468
```

## 背景

2026-12-01 的 val mini 评测 9bc8b3bc 10/10 用例在资产 install 阶段失败，失败码为 `asset_source_install_transient` / `asset_source_install_failed`。生产 shard 日志显示 `asset_artifacts_unconfigured` 且 `error=null`：解析资产源时已经写入快照 manifest 的 `runtime_artifacts` 没有被 `asset_snapshot_json()` 冻结进 `eval_run`，任务下发只能回退到生产为空的全局 `RUNTIME_ARTIFACTS`，Runner 因此继续回源 GitHub release 与 npm CDN。

## 目标

- 评测快照冻结 `runtime_artifacts` 与 `runtime_artifacts_error`，只保留不可变 key、摘要与源地址，不冻结预签名 URL。
- Runner 任务 payload 按快照里的 key 逐任务签发 presigned URL，使 `asset_artifacts_ready(cache=oss)` 成为正常路径，而不是只依赖全局清单。
- pending 快照的下载错误随冻结链路可见，避免 Runner 只看到 `error:null`。
- 回归测试覆盖“解析 → 创建评测 → runner task payload”的完整链路，以及 pending 快照错误冻结。

## 验收

- 新增评测的 `asset_snapshot_json` 含 `runtime_artifacts` / `runtime_artifacts_error`，且描述符不含 `url`。
- 同一 run 的 task payload 能签出制品 URL、`filename` 与 install 命令匹配，Runner 可据此输出 `asset_artifacts_ready`。
- pending 快照的评测冻结 JSON 保留真实错误文本。
- 后端全量 pytest、`ruff check`、流程与文档门禁通过。
