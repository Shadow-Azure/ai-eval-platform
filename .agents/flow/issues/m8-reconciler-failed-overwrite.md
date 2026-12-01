# [m8] reconciler 不再把已上报的 failed 覆盖成 succeeded

[English](m8-reconciler-failed-overwrite.en.md) | 中文

```yaml flow
kind: issue
milestone: m8
priority: P2
status: in-progress
scope:
  - .agents/flow/issues/m8-reconciler-failed-overwrite.*
  - .agents/flow/issues/m8-asset-install-retry-oss-cache.*
  - backend/app/services/case_attempts.py
  - backend/app/services/reconciler.py
  - tests/backend/**
  - plans/**
adr: []
github:
  number: 454
  url: https://github.com/Shadow-Azure/ai-eval-platform/issues/454
```

## 背景

test 终评的 `django__django-11179` 已完成失败回调，168ms 后又被 reconciler 的丢失回调补写覆盖成 `succeeded`：`execution_status=succeeded` 与 `failure.code=agent_crashed` 同时存在，`failed_count` 少计 1，且该用例永远不会进入 retry-failed 的候选集合。

## 目标

- 完成回调与 reconciler 补写共用的 `finalize_completion` 用 attempt 状态条件更新（CAS）守卫终态写入；后写者发现 attempt 已终态时放弃，不追加第二个终态事件。
- 补写逻辑从 score report 的 `failure` / 旧 `error` / `failure_reason` 推导 `execution_status=failed`，并透传 failure detail，不再默认成功。
- 回归测试覆盖失败报告补写、回调先提交、补写先提交两种竞态顺序，以及二次终态写入被拒绝。

## 验收

- `django__django-11179` 为 `execution_status=failed`，该 run `failed_count=21`。
- 全库不存在 `execution_status=succeeded` 且 `failure_detail_json` 非空的记录。
- 定向 pytest、全量 backend pytest、ruff 与 PR CI 通过；reconciler 重复执行不改变终态。
