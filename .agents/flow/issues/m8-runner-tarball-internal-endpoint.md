# Runner 安装包代理改走内网 OSS，消除 spot 每台的公网流出

[English](m8-runner-tarball-internal-endpoint.en.md) | 中文

```yaml flow
kind: issue
milestone: m8
priority: P2
status: in-progress
scope:
  - .agents/flow/issues/m8-runner-tarball-internal-endpoint.*
  - backend/app/api/runners.py
  - tests/backend/**
  - plans/2026-12-04-pr490-review.md
adr: []
github:
  number: 489
  url: https://github.com/Shadow-Azure/ai-eval-platform/issues/489
```

## 背景

12 月对象存储账单前 3 天约 ¥42；按约 201 GB 标准 LRS 用量，3 天存储费只有约 ¥2.4，差额约 ¥40 是公网流出。12 月创建的 367 台 spot 实例每台经 API 的 `/runner/v1/runner-tarball/<version>.tar.gz` 下载约 228 MB 的 actions-runner 包；367 × 228,071,396 B ≈ 83.7 GB，按 ¥0.50/GB ≈ ¥41.9，与账单吻合。API 主机与 bucket 同地域同 VPC，`runner_tarball()` 却用公网 endpoint 读取私有 OSS，于是每次代理下载都产生一次公网流出。`dataset-images` 的 presign 已经使用内网通道。

## 目标

- `runner_tarball()` 优先从内网 OSS endpoint 读取 runner 安装包；非阿里云部署保持现有 endpoint。
- 回归测试证明公共 endpoint 不可达时仍能经由内网 endpoint 完整流式下载。
- spot 实例继续从 API 的 VPC 回调地址下载，不直连 OSS 内网。

## 验收

- 配置内网 endpoint 后，`/runner/v1/runner-tarball/<version>.tar.gz` 走内网读取并返回完整包。
- 测试把公共 endpoint 指向不可达地址，确保实现没有回退公网。
- 后端测试与仓库门禁通过；部署后 runner 相关公网流出接近 0（运维核对账单）。
