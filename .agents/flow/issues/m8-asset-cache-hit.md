# [m8] 资产安装命中 OSS 制品缓存

[English](m8-asset-cache-hit.en.md) | 中文

```yaml flow
kind: issue
milestone: m8
priority: P2
status: in-progress
scope:
  - .agents/flow/issues/m8-asset-cache-hit.*
  - .agents/flow/issues/m8-asset-install-retry-oss-cache.*
  - backend/app/api/agent_assets.py
  - backend/app/services/agent_assets.py
  - backend/app/services/asset_artifacts.py
  - runner/**
  - web/src/**
  - tests/runner/**
  - tests/backend/**
  - scripts/doc-budgets.manifest.json
  - docs/**
  - plans/**
adr: []
github:
  number: 452
  url: https://github.com/Shadow-Azure/ai-eval-platform/issues/452
```

## 背景

第四轮自进化评测的验证集第 3/4 轮与测试集基线/终评中，25 个用例在资产安装阶段连续 3 次超时失败。排查确认 #449 的 OSS 制品缓存是显式 opt-in：只有 install 命令引用 `$ASSET_ARTIFACT_DIR` 时 Runner 才下载并挂载制品，而现有 CLI 资产源的命令仍直接下载 GitHub release tarball，随后还要从默认 npm registry 拉取依赖。

## 目标

- Runner 对可能使用制品的 install 任务下载并挂载 `RUNTIME_ARTIFACTS`，不再只依赖命令文本里的 `$ASSET_ARTIFACT_DIR`。
- 旧命令中的同名 tarball URL 自动改写为优先使用只读挂载，缓存缺失或下载失败时保留原 URL/默认 registry 兜底。
- install 阶段使用与 runtime adapter 相同的 npm 镜像（默认 `https://registry.npmmirror.com`），避免 tarball 命中后依赖仍回源公网。
- 资产源页面展示制品缓存状态；缓存未配置、命令未命中或命中时给出可操作的提示。
- case trace 记录 `asset_artifacts_ready`、制品来源与命令改写结果，便于判断是否真正命中 OSS。

## 验收

- Runner 测试覆盖：旧 GitHub URL 自动改写并挂载、缓存缺省时保留原 URL、缓存下载失败时保留原 URL、npm 镜像 env、trace 诊断。
- 后端测试覆盖制品缓存状态；web typecheck/build 通过；文档与流程门禁通过。
- 部署前确认 GitHub Secret `RUNTIME_ARTIFACTS` 含 `codespec-1.3.1.tgz` 的实测 sha256，并随部署预热 OSS。
- 部署后用同一批失败用例重跑，日志出现 `asset_artifacts_ready` 且安装不再访问 GitHub release；缓存缺失时仍能回退。
