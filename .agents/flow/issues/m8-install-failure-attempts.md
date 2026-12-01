# [m8] 资产安装失败分类保留逐次尝试并展示真实错误

[English](m8-install-failure-attempts.en.md) | 中文

```yaml flow
kind: issue
milestone: m8
priority: P2
status: ready
scope:
  - .agents/flow/issues/m8-install-failure-attempts.*
  - backend/app/scoring/swebench.py
  - docs/**
  - plans/**
  - runner-contract/**
  - runner/**
  - tests/backend/**
  - tests/runner/**
  - tests/failure-view.test.mjs
  - web/**
adr: []
github:
  number: 453
  url: https://github.com/Shadow-Azure/ai-eval-platform/issues/453
```

## 背景

`asset_source_install_failed`（permanent）与 `asset_source_install_transient`（retryable）的归类只看最后一次尝试，最后一次的摘要又优先截到 npm 日志路径。生产用例里前两次明确 `docker spawnSync ETIMEDOUT`、第三次 npm 报错的窗口被归为 permanent，但控制台看不到第三次究竟是 404、503 还是其他确定性错误；另一个用例的可见摘要几乎相同却是 transient。归类不可审计，也可能误判。

## 目标

- 每次安装尝试保留 `attempt`、`transient`、真实 `code` 与 `summary`；`code` 取 npm error code、HTTP 状态或 spawn 错误码，摘要优先保留该行而不是尾部 npm 日志路径。
- 最终归类按整个尝试窗口判断：任一次尝试为瞬态即使用 `*_transient` 代码；确定性尝试仍在 Runner 内立即失败。
- 失败详情、控制台用例详情和 HE 上报读同一份结构化 `failure` 记录；控制台逐条展示 attempt 的瞬态标记、错误码与摘要。

## 验收

- `django-10999` / `django-11066` 一类的三次尝试能在用例详情看到各自的 `transient` 和真实 error code；最终代码与“任一次瞬态即瞬态”策略一致。
- 单次确定性失败（如 `E404`）保持 permanent，并在摘要与详情中展示 `E404`，不再只剩 npm 日志路径。
- 单次 `ETIMEDOUT` 为 transient；混合窗口逐次可见且整体为 transient。
- Runner、后端与前端契约测试覆盖结构化 attempts；PR CI 全绿。
