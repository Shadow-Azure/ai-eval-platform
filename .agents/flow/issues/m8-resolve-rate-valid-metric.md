# [m8] 修正 resolve rate 双计并新增有效执行口径

[English](m8-resolve-rate-valid-metric.en.md) | 中文

```yaml flow
kind: issue
milestone: m8
priority: P2
status: in-progress
scope:
  - .agents/flow/issues/m8-resolve-rate-valid-metric.*
  - .agents/flow/issues/m8-swebench-pytest-ansi-parsing.*
  - .agents/flow/issues/m8-asset-install-retry-oss-cache.*
  - backend/app/services/evaluations.py
  - backend/app/services/metrics.py
  - backend/app/services/comparison.py
  - backend/app/services/eval_templates.py
  - backend/app/scoring/service.py
  - backend/app/datasets/swebench.py
  - backend/app/api/results.py
  - backend/app/api/evaluations.py
  - web/src/api/evaluations.ts
  - web/src/api/evalTemplates.ts
  - web/src/pages/EvalDetailPage.tsx
  - web/src/pages/EvalsPage.tsx
  - web/src/pages/OverviewPage.tsx
  - web/src/pages/EvalTemplateDetailPage.tsx
  - web/src/components/TemplateHistoryModal.tsx
  - web/src/styles/eval-detail.css
  - tests/backend/**
  - docs/**
  - plans/**
adr: []
github:
  number: 456
  url: https://github.com/Shadow-Azure/ai-eval-platform/issues/456
```

## 背景

评测详情 overview 的 `progress.resolve_rate` 把 failed 用例重复加入分母，而 failed 用例的 `result_status` 已经是 `unresolved`，导致同一轮评测在详情与列表/指标卡显示两个不同的解决率。`resolved_rate_scored` 按 `resolved / (resolved + unresolved)` 计算，基础设施失败只要产出 `resolved=false` 的评分报告就会进入分母，因此无法回答“剔除安装失败、超时、崩溃后真实执行的效果”。#451 的验证集与测试集评测因此被基础设施失败系统性压低。

## 目标

- 详情 overview 的解决率改为 `resolved / (resolved + unresolved)`，与列表列和指标卡使用同一口径。
- 保留官方 `resolved_rate = resolved / selected_total` 的历史含义，新增 `resolved_rate_valid = valid_resolved / execution_succeeded`；分母只计 `execution_status=succeeded` 的用例。
- 在详情、列表、模板历史与状态轮询 API 同时暴露 official、scored、valid 三个口径及 `execution_failure_rate`，前端标注分母。
- 明确 `resolved_rate_scored` 的口径：基础设施失败被评分报告记为 unresolved 时仍进入分母，不能替代 valid 口径。
- 新增单测覆盖 failed 用例：详情与列表一致、valid 口径剔除执行失败、scored 口径保持在 graded 上。

## 验收

- 含 failed 用例的评测在详情、列表和状态接口返回一致的 `resolve_rate`，且 `resolved_rate_valid` 使用执行成功用例数作分母。
- `resolved_rate`、`resolved_rate_scored`、`resolved_rate_valid` 与 `execution_failure_rate` 均有明确的指标定义和文档说明。
- 后端 pytest、web typecheck/build、`npm test`、`npm run lint:docs` 与 `npm run verify:docs` 通过。
- PR 描述包含冒烟测试截图与 `prototype` 原型对照，截图不提交到代码仓。
