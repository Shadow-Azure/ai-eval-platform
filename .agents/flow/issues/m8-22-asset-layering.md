# [m8-22] Agent 资产两层模型：模板 base 与接口 overlay 分层校验、合并与用户级覆盖

[English](m8-22-asset-layering.en.md) | 中文

```yaml flow
kind: issue
milestone: m8
priority: P2
status: in-progress
scope:
  - .agents/flow/issues/m8-22-asset-layering.*
  - backend/app/**
  - backend/migrations/versions/**
  - runner/**
  - tests/**
  - docs/**
  - plans/2026-12-05-pr494-review.md
adr: []
github:
  number: 493
  url: https://github.com/Shadow-Azure/ai-eval-platform/issues/493
```

## 背景

生产自进化候选评测把 `asset_override` 当作整源替换：模板源在这次 launch 中被忽略，baseline 与 candidate 使用不同仓库/commit 历史；同时 Runner 只把资产写进项目 `.claude`，Claude Code 的 Skill 与 Subagent 作用域优先级方向相反，无法表达“模板为用户级、接口为项目级”的覆盖假设。

## 目标

- 模板资产始终作为 base 层解析；`asset_override` 改为 overlay 层，只提供补充或覆盖。
- 两层分别解析与校验，控制面按稳定身份合并为一份 effective 资产集，overlay 胜出。
- Runner 只把 effective 集写入用户级 `CLAUDE_CONFIG_DIR`，并移除项目 `.claude`。
- 快照与 status/results 记录 base/overlay 的 source、commit 与逐资产来源。

## 方案

- Skill 以目录名、Subagent 以 frontmatter `name`、Command 以运行时路径作为跨层身份；同名时 overlay 整资产替换，层内同名冲突返回 `asset_layer_merge_conflict`。
- effective 快照的 bundle 是唯一物化输入；manifest 增加 `asset_layers` 与逐资产 `layer/source_id/repo_url/resolved_commit/digest`。
- 合并结果按 base/overlay 快照身份缓存；同一 base+overlay 的重复启动复用同一 effective 快照。
- `asset_override` 的 `commit` 仍是 overlay 权威身份；`repo_url`、`asset_paths`、`asset_types` 缺省时沿用模板。
- 旧快照没有 `asset_layers` 时按 base-only 回显；source-mode 基线的 Runner 生成目录也迁移到用户级配置目录。

## 验收

- 模板-only launch 的资产仍写入用户级目录，项目 `.claude` 被移除。
- 模板 + interface overlay：同名 Skill/Command/Subagent 由 overlay 覆盖，其余继承 base；Skill 旧目录无残留，Subagent 按 frontmatter `name` 去重。
- 层内身份冲突返回稳定错误码；跨层同名是预期覆盖。
- status/results 的 `asset` 含 base/overlay source、commit 与 `layers`；baseline 为 base-only。
- 回归测试覆盖跨层覆盖、层内冲突、provenance 与合并缓存。
