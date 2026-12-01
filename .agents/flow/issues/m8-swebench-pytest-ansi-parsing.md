# 修复 pytest ANSI 颜色码导致的 SWE-bench 报告解析误判

[English](m8-swebench-pytest-ansi-parsing.en.md) | 中文

```yaml flow
kind: issue
milestone: m8
priority: P2
status: in-progress
scope:
  - .agents/flow/issues/m8-swebench-pytest-ansi-parsing.*
  - .agents/flow/issues/m8-asset-install-retry-oss-cache.*
  - runner/adapters/datasets/swebench.mjs
  - tests/runner/**
  - tests/fixtures/runner/**
  - plans/**
adr: []
github:
  number: 455
  url: https://github.com/Shadow-Azure/ai-eval-platform/issues/455
```

## 背景

test 基线的 `astropy__astropy-14598` 被平台记为 `scoring_failed`（「测试命令未产生可解析的测试结果」），但同一段 shard 输出里明确有 `PASSED`、`FAILED` 与 `1 failed, 175 passed`。根因是 pytest 输出带 ANSI 颜色码，`parsePytestLog` / `parseDjangoLog` 在 `trim()` 后直接以 `^PASSED` 匹配，行首的 `\x1b[32m` 让正则失配；`parseReport` 随后把空状态集判成评分失败。

## 目标

- 解析前剥离 ANSI SGR 颜色码，pytest 与 Django 两个解析器共用同一处理。
- 测试命令显式关闭颜色（`NO_COLOR=1`、`PY_COLORS=0` 与 pytest `--color=no`），不再依赖解析器兜底。
- 用 `astropy-14598` 的真实 ANSI 输出补回归用例，断言状态非空、`resolved=false`、不抛 `scoring_failed`。

## 验收

- 带 ANSI 的 pytest 输出解析出 1 failed / 175 passed：F2P 计 failure、P2P 计 success、`resultStatus=unresolved`。
- Django 的 ANSI 输出同样可解析，既有 Django 与 pytest 解析用例不回归。
- `node --test tests/runner/*.test.mjs`、`npm test`、`npm run verify:flow`、`npm run lint:docs` 通过。
