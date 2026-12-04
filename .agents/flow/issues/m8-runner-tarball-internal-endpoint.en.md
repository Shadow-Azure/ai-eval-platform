# Serve the runner archive through the internal OSS endpoint to stop per-spot public egress

English | [中文](m8-runner-tarball-internal-endpoint.md)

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

## Background

The object-storage bill for the first three days of December was about ¥42; roughly 201 GB of standard LRS storage costs only about ¥2.4 for three days, so about ¥40 was public egress. Each of the 367 spot instances created in December downloaded a roughly 228 MB actions-runner archive through the API's `/runner/v1/runner-tarball/<version>.tar.gz`; 367 × 228,071,396 B ≈ 83.7 GB, at ¥0.50/GB ≈ ¥41.9, which matches the bill. The API host and the bucket are in the same region and VPC, yet `runner_tarball()` read the private OSS object through the public endpoint, so every proxied download produced one public egress. The `dataset-images` presign already uses the internal channel.

## Goals

- `runner_tarball()` prefers the internal OSS endpoint for the runner archive; non-Aliyun deployments keep their configured endpoint.
- A regression test proves a complete streaming download through the internal endpoint while the public endpoint is unreachable.
- Spot instances keep downloading from the API's VPC callback address and never connect to the OSS internal endpoint directly.

## Acceptance

- With an internal endpoint configured, `/runner/v1/runner-tarball/<version>.tar.gz` reads through the internal endpoint and returns the complete archive.
- The test points the public endpoint at an unreachable address, proving the implementation does not fall back to public egress.
- Backend tests and repository gates pass; after deployment, runner-related public egress is near zero (operator checks the bill).
