# [m8] SWE-bench Django 用例的测试选择与报告解析修正

[English](m8-swebench-django-test-selection.en.md) | 中文

```yaml flow
kind: issue
milestone: m8
priority: P2
status: in-progress
scope:
  - .agents/flow/issues/m8-swebench-django-test-selection.*
  - .agents/flow/issues/m8-egress-proxy-empty-password.*
  - runner/adapters/datasets/swebench.mjs
  - runner/scripts/real-task.mjs
  - backend/app/services/evaluations.py
  - backend/app/api/runners.py
  - tests/runner/**
  - tests/backend/**
  - plans/**
adr: []
github:
  number: 445
  url: https://github.com/Shadow-Azure/ai-eval-platform/issues/445
```

## 背景

SWE-bench 数据集里 Django 用例的 `FAIL_TO_PASS` / `PASS_TO_PASS` 是 unittest 展示名（如 `test_modelform_subclassed_model (model_forms.tests.ModelOneToOneFieldTests)`），runner 却把它们原样作为 `python -m pytest` 的参数。pytest 把这些名字当文件路径，直接报 `file or directory not found`，一个测试都不跑；`parseReport` 再把全部期望测试标成 `failure`，导致 Django 用例无论补丁对错都 0 通过、`resolved=false`。生产 val mini / test mini 的 Django 用例均已复现。

## 目标

- 按官方 SWE-bench 口径从 `test_patch` 的 diff 路径生成测试选择参数；Django 转成 `model_forms.tests` 这类模块路径，其他仓库保留文件路径。期望测试名只用于结果比对，不再拼进命令。
- Django 走 `./tests/runtests.py --verbosity 2 --settings=test_sqlite --parallel 1` 并补齐 locale 环境；1.9 使用官方 no-parallel 变体。task payload 透传上游 `version` 供命令选择。
- `parseReport` 按仓库选择解析器：移植官方 Django 日志解析（含 docstring 展示名），pytest 保留 `PASSED` / `FAILED` / `ERROR` / `SKIPPED`。
- 测试命令非 0 且没有解析出任何测试状态时返回 `scoring_failed` / `not_scored`，不再静默把全部期望测试标为失败。
- 增加回归测试：Django 风格 test id 必须走 Django runner；Django 日志解析；pytest 解析；无输出判定评分失败。

## 验收

- `node --test tests/runner/*.test.mjs` 与 `npm test` 通过，PR CI 通过。
- 新增回归用例覆盖：Django test_patch → `model_forms.tests`；Django 命令包含 `runtests.py` 且不包含期望测试名；正确/错误/空输出分别得到 resolved、unresolved、scoring_failed。
- 部署后按 issue #445 的验收口径重跑 Django 用例，正确补丁 `resolved=true`、错误补丁 `unresolved`，P2P 不再整体 0 通过；本次 PR 只影响后续评测。
