# [m8-499] VPC 回调绑定并入基础 compose 并可观测

[English](m8-vpc-callback-binding.en.md) | 中文

```yaml flow
kind: issue
milestone: m8
priority: P2
status: in-progress
scope:
  - .agents/flow/issues/m8-vpc-callback-binding.*
  - backend/**
  - tests/**
  - docs/**
  - deploy/**
  - web/**
  - .github/**
  - plans/**
adr: []
github:
  number: 499
  url: https://github.com/Shadow-Azure/ai-eval-platform/issues/499
```

## 背景

2026-12-07 生产 API 容器重建后只保留 `127.0.0.1:8000`，VPC 回调入口丢失；spot 实例 cloud-init 无法下载 runner 包，容量控制器每 20 分钟回收一批 `register_timeout` 实例，评测长期停在 `capacity_waiting`。原实现把 VPC 绑定放在可选的 `deploy/docker-compose.vpc.yml`，健康检查与 operations 只看回环，因此故障不会主动暴露。

## 目标

- 基础生产 compose 同时声明回环与 `API_BIND_ADDRESS`（VPC）两个端口；任何合法的单文件 compose 重建都不会生成只有回环的 API。
- 部署在就绪检查后验证 VPC 回调地址；operations 状态展示 `RUNNER_CALLBACK_BASE_URL` 可达性，回调不可达时整体降级。
- 容量扫描在排队且有扩容动作但没有在线 Runner 时探测回调；不可达时把池原因标为 `runner_callback_unreachable` 并写资源事件告警。
- api/worker 增加 `restart: unless-stopped`，避免进程崩溃变成长时间调度停摆。

## 方案

- `deploy/docker-compose.prod.yml` 的 api 同时发布 `127.0.0.1:8000` 与 `${API_BIND_ADDRESS:?...}:8000`；删除 `deploy/docker-compose.vpc.yml`；`deploy/common.sh` 只保留基础 compose 并拒绝空值/回环地址。
- `deploy/deploy.sh` 在 `wait_ready` 之后 `curl` VPC 地址的 `/readyz`，失败则走回滚。
- 新增 `backend/app/services/runner_callback.py` 探活 helper；`/api/v1/operations/status` 返回 `runner_callback` 服务与详情；容量控制器在扩容/超时路径调用同一 helper，并写 `resource.runner_callback.unreachable` 审计事件。
- `deploy-contract` 测试断言基础 compose 两个 host binding，并用测试 VPC IP 运行 `docker compose config` 校验。

## 验收

- `node --test tests/deploy/*.test.mjs` 通过；`docker compose config` 输出 `127.0.0.1` 与测试 VPC IP 两个 host binding。
- 后端 pytest 覆盖探活 helper、operations 降级与容量原因/事件。
- `npm run lint:docs` / `npm run verify:docs` 通过；PR 描述记录验证与限制。
