# [m8-22] Two-layer agent assets: template base + interface overlay validation, merge, and user-level override

English | [中文](m8-22-asset-layering.md)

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

## Background

The production self-evolution candidate launch treats `asset_override` as a whole-source replacement: the template source is ignored for that launch, and the baseline and candidate use different repository/commit histories. The runner also writes assets only into the project `.claude`, while Claude Code resolves skill and subagent scopes in opposite directions, so "template at user scope, interface at project scope" cannot express the intended override.

## Goals

- The template assets are always resolved as the base layer; `asset_override` becomes an overlay layer that only adds or overrides.
- Both layers are resolved and validated separately, then merged by the control plane into one effective asset set where the overlay wins.
- The runner materializes only the effective set under the user-level `CLAUDE_CONFIG_DIR` and removes the project `.claude`.
- The snapshot and status/results record the base/overlay source and commit plus per-asset provenance.

## Plan

- A skill is identified by directory name, a subagent by frontmatter `name`, and a command by runtime path; a same-identity overlay asset replaces the whole base asset, and a duplicate identity within one layer returns `asset_layer_merge_conflict`.
- The effective snapshot bundle is the only materialization input; the manifest gains `asset_layers` and per-asset `layer/source_id/repo_url/resolved_commit/digest`.
- The merged result is cached by the base/overlay snapshot identities, so a repeated launch with the same layers reuses one effective snapshot.
- The override `commit` remains the authoritative overlay identity; `repo_url`, `asset_paths`, and `asset_types` fall back to the template when absent.
- Snapshots without `asset_layers` remain base-only compatible; a source-mode baseline's generated directory also moves to the user-level config directory.

## Acceptance

- A template-only launch still materializes assets at user level and removes the project `.claude`.
- Template + interface overlay: a same-named skill/command/subagent is overridden by the overlay and everything else is inherited; the old skill directory leaves no residue, and subagents deduplicate by frontmatter `name`.
- A within-layer identity conflict returns the stable error code; cross-layer same-name is an expected override.
- The status/results `asset` carries base/overlay source and commit plus `layers`; a baseline is base-only.
- Regression tests cover cross-layer override, within-layer conflict, provenance, and merge caching.
