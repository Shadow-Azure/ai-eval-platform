# [m8] source mode 启动前按 resolved commit 校验资产构建并快速失败

[English](m8-source-launch-validation.en.md) | 中文

```yaml flow
kind: issue
milestone: m8
priority: P1
status: in-progress
scope:
  - .agents/flow/issues/m8-source-launch-validation.*
  - backend/app/services/agent_assets.py
  - backend/app/services/eval_templates.py
  - tests/backend/**
adr: []
github:
  number: 488
  url: https://github.com/Shadow-Azure/ai-eval-platform/issues/488
```

## 背景

- issue [#488](https://github.com/Shadow-Azure/ai-eval-platform/issues/488) 记录：生产模板启动后 100/100 用例在 init 阶段报 `asset_source_init_failed`，直接根因是源码构建缺少 `design.md`。
- `resolve_assets` 只用历史 load test 冻结生成资产，未在 resolved commit 上执行 install/init；分支前进后旧 ready 不失效，平台启动成功但 Runner 才失败。

## 目标

- source mode 在解析资产时按 resolved commit 执行 install/init，使用本次生成的资产冻结快照。
- 校验失败时启动快速失败，错误包含阶段和上游日志，不创建运行。
- 旧快照通过校验版本失效，分支前进后重新校验。
- 修复不改变非 source mode 行为。

## 验收

- 初始化失败时 resolve/launch 返回明确错误码，且不产生 snapshot/run。
- 快照 `source_validation` 记录版本与 resolved commit；同一 commit 复用快照，分支前进重新校验。
- 正常 source mode 生成的资产来自当前 commit，Runner 不再报 init ENOENT。
- 后端回归测试覆盖 install/init 失败、缺资产、超时和旧快照失效。
