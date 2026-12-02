# [m8] npm CDN 出口与模板制品透传

[English](m8-npm-cdn-egress-runtime-artifacts.en.md) | 中文

```yaml flow
kind: issue
milestone: m8
priority: P2
status: in-progress
scope:
  - .agents/flow/issues/m8-npm-cdn-egress-runtime-artifacts.*
  - runner/scripts/real-task.mjs
  - tests/runner/**
  - backend/app/services/agent_assets.py
  - backend/app/services/preflight.py
  - backend/app/services/preparations.py
  - tests/backend/**
  - docs/**
  - plans/**
adr: []
github:
  number: 472
  url: https://github.com/Shadow-Azure/ai-eval-platform/issues/472
```

## 背景

评测 `8008c162` 的 10/10 用例在 Agent 启动前的资产 install 阶段失败，失败码为 `asset_source_install_failed`，错误为 `npm error 403 Forbidden - GET https://cdn.npmmirror.com/...`。npm 从 `registry.npmmirror.com` 取包元数据后，tarball 请求被 302 到 `cdn.npmmirror.com`；Runner 的 `NO_PROXY` 只包含 registry 主机，tarball 的新连接进入 GitHub-only Squid 后被拒绝。

同一轮 shard 日志还显示 `asset_artifacts_unconfigured`：模板 `prepare` 路径手工构造 `asset_snapshot`，`_snapshot_asset()` 再做一次白名单复制，两处都漏掉 `runtime_artifacts` / `runtime_artifacts_error`，所以 `codespec` 只能回源 GitHub release。

## 目标

- 配置出口代理时，`NO_PROXY` 同时包含 npm registry 主机与其 tarball CDN 主机；registry 可由 `REAL_TASK_ASSET_NPM_REGISTRY` 覆盖，派生逻辑不能只依赖静态默认值。
- 保持 Squid 的 GitHub-only 白名单不变，CDN 通过 `NO_PROXY` 直连。
- 模板 `prepare` 路径冻结的 `asset_snapshot_json` 含 `runtime_artifacts` / `runtime_artifacts_error`，与直接 create 路径使用同一份描述符。
- `task_asset_payload()` 能按冻结的不可变 key 签出 presigned URL，`asset_artifacts_ready(cache=oss)` 成为正常路径。
- 中英文档同步说明 npm 元数据与 tarball 是两个主机，并重录 i18n。

## 验收

- Runner 单测断言配置代理时 `NO_PROXY` 同时含 `registry.npmmirror.com` 与 `cdn.npmmirror.com`，自定义 registry 主机也会被派生。
- 后端端到端测试覆盖 prepare → consume → `run.asset_snapshot_json` 保留两个制品字段，并验证 task payload 能签出 URL；`runtime_artifacts_error` 不被吞成 `null`。
- 后端 pytest、Runner 单测、`npm test`、流程与文档门禁通过。
- 部署后重跑同配置评测，install 失败为 0 且 shard 日志出现 `asset_artifacts_ready(cache=oss)`；该步骤需要部署环境，由运维在合并后执行。
