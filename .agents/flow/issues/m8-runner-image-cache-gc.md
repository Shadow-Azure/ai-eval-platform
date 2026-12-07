# [m8-496] fixed-linux runner 数据集镜像有界缓存与清理

[English](m8-runner-image-cache-gc.en.md) | 中文

```yaml flow
kind: issue
milestone: m8
priority: P2
status: in-progress
scope:
  - .agents/flow/issues/m8-runner-image-cache-gc.*
  - runner/**
  - tests/**
  - .github/workflows/**
  - plans/**
adr: []
github:
  number: 496
  url: https://github.com/Shadow-Azure/ai-eval-platform/issues/496
```

## 背景

fixed-linux runner 为加速 fixed-pool 评测，把数据集镜像长期缓存在宿主 Docker；用例结束后没有删除。2026-12-05 的一次 100 用例 SWE-bench run 实际加载了 44 个镜像（单个 4–15G），累计约 70G，把 79G 的 `/data` 占满，scheduler worker 写心跳时报 `No space left on device`，剩余用例一直 queued。现有清理只覆盖 API/WEB/PROXY 平台镜像，不认识 `swebench/...`；OSS 镜像 tar 是唯一持久缓存，但没有任何宿主侧回收策略。

## 目标

- 为 fixed runner 的 dataset 镜像缓存增加有界清理：按仓库、年龄、数量和 `/data` 水位回收未被运行中容器使用、且超出保留窗口的镜像。
- 保留当前正在执行/即将执行的 fixed-pool 用例镜像；OSS tar 继续作为唯一持久缓存，删除宿主机镜像后 runner 仍可按 `image_tarball` 重新下载/load。
- 清理幂等、可观测（删除数、失败数、释放空间、`df -h /data`），失败不影响评测。
- 覆盖 `swebench/...` 等 dataset 仓库，而不是只看平台应用镜像。

## 方案

- 新增 `runner/lib/image-cache-gc.mjs`：纯保留决策 + Docker/df 编排。候选仅限仓库 glob 匹配的数据集镜像；任何容器（含 stopped/created）使用的镜像、创建时间不可读的镜像、以及正常水位下仍处于宽限期的镜像都不删除。
- 新增 `runner/scripts/image-cache-gc.mjs` CLI：输出删除/失败数量、估算释放字节和清理前后 `df` 水位，支持 `--dry-run` 与 `--record-path`；参数可用 `RUNNER_IMAGE_GC_*` 环境变量覆盖。
- 触发：`.github/workflows/eval-shard.yml` 在每个用例结束的 `always()` 步骤执行一次；新增 `.github/workflows/image-cache-gc.yml` 每 6 小时在 `pool-fixed-linux` 宿主兜底执行。两处都是 best effort，不改变用例结果。
- 默认保留：最多 12 个可删除的数据集镜像、7 天年龄上限、正常水位 1 小时宽限；`/data` 超过 80% 时宽限降到 2 分钟并向 65% 水位回收。平台应用镜像仍由 `deploy/common.sh` 的部署清理负责，互不越界。

## 验收

- 连续执行 fixed-pool 评测后，宿主机 dataset 镜像数量/占用有界，`/data` 保持在水位以上。
- 运行中容器正在使用的镜像不被删除；镜像 tar 不可用时不会误删当前镜像。
- 单测覆盖保留/删除边界、水位回收、dry-run、删除失败继续与 CLI 幂等；`node --test tests/runner/*.test.mjs` 通过。
- 每个用例结束和 6 小时定时任务都会记录删除数、释放空间与 `df -h /data`；生产验证记录清理日志与水位。
