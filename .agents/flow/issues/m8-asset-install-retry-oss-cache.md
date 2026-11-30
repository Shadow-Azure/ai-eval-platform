# [m8] 资产安装有界重试与运行时 CLI 制品 OSS 缓存

[English](m8-asset-install-retry-oss-cache.en.md) | 中文

```yaml flow
kind: issue
milestone: m8
priority: P2
status: in-progress
scope:
  - .agents/flow/issues/m8-asset-install-retry-oss-cache.*
  - .agents/flow/issues/m8-swebench-django-test-selection.*
  - .github/workflows/deploy.yml
  - deploy/**
  - backend/app/config.py
  - backend/app/services/agent_assets.py
  - backend/app/services/asset_artifacts.py
  - backend/app/services/lifecycle.py
  - backend/app/services/self_evolution.py
  - runner/**
  - web/src/utils/failure.ts
  - tests/runner/**
  - tests/backend/**
  - tests/deploy/**
  - scripts/cache-runtime-artifacts.py
  - scripts/doc-budgets.manifest.json
  - docs/**
  - plans/**
adr: []
github:
  number: 446
  url: https://github.com/Shadow-Azure/ai-eval-platform/issues/446
```

## 背景

2026-11-29 的三次 val mini 评测中，12 个用例在资产安装阶段失败：CLI 安装命令从 GitHub release 下载 `codespec-1.3.1.tgz` 时返回 503、连接空闲超时或中断，唯一一次 resolved 的用例也因安装失败消失。Runner 对安装只有一次 600 秒尝试，失败直接按永久错误结算，失败 stderr 只保留最后一次。

## 目标

- install 命令在 Runner 内做有界重试：3 次尝试、5s/15s 退避、每次 180 秒上限，只重试 503、连接中断、空闲超时、DNS 与 docker 客户端超时，404/401/403/ENOSPC 立即失败。
- 每次尝试注入 npm 快速失败参数；超时后先清理容器内残留的 npm/curl 进程再重试，并累积每次尝试的 stderr。
- 平台把 `RUNTIME_ARTIFACTS` 声明的 CLI 制品按 sha256 缓存为私有 OSS 不可变对象，安装任务下发内网 presigned URL 与外网回退；Runner 校验 sha256 后只读挂载为 `$ASSET_ARTIFACT_DIR`。
- 瞬态安装失败使用 `asset_source_install_transient` / `asset_runtime_setup_transient` 并进入可重试分类；制品不可用使用 `asset_artifact_unavailable`。

## 验收

- Runner 单元测试覆盖瞬态恢复、重试耗尽、确定性快速失败、超时清理与制品挂载；后端测试覆盖制品清单校验、缓存命中/未命中、digest 不匹配与任务 payload 预签名。
- `npm test`、`node --test tests/runner/*.test.mjs`、pytest 与部署契约测试通过，PR CI 全绿。
- 部署后按 issue #446 的口径重跑失败用例：安装不再访问 GitHub release，瞬态故障在 3 次内恢复；本次只影响后续评测。
