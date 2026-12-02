# [m8] 模型凭据输出与思考预算

[English](m8-model-output-budget.en.md) | 中文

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

## 背景

评测 b6c192fb 的 10 个用例全部以 `agent_crashed` 结束。根因是 qwen3.8-flash 的 `max_tokens` 同时限制回复与思维链，而 Runner 没有按模型凭据调整 Claude Code 的默认 32000 输出窗口；失败分类器又把 `output token maximum` 误判为永久 Agent 崩溃。

## 目标

- 模型凭据新增可选预算字段：输出上限口径、最大输出 Token、思考预算 Token；留空不改变存量模型。
- 启动准备与运行记录冻结生效预算；任务接口把预算下发给 Runner。
- Runner 将预算写入 `CLAUDE_CODE_MAX_OUTPUT_TOKENS` 与 `MAX_THINKING_TOKENS`；未配置时 aliyun-bailian 使用 131072 / 32768 默认值。
- 失败分类器识别输出上限错误为 `model_output_limit`，并保留模型名、上限与建议动作。

## 验收

- 模型配置 API 校验三个预算字段与合并计数的大小关系，前后端错误定位到具体表单字段。
- 模型凭据抽屉可按原型填写预算、查看摘要与预计回复余量；留空时请求不包含新字段。
- 新评测的运行记录与任务接口携带冻结预算，改动模型配置不影响已启动评测。
- Runner 单测断言任务预算到环境变量的透传与 aliyun-bailian 默认值；输出上限 trace fixture 归类为 `model_output_limit`。
- 后端、Runner、Web、流程与文档门禁通过。
