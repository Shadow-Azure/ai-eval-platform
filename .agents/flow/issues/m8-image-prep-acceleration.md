# 镜像预热卡在 10/100：worker 单并发补充、慢源超时与加速方案

[English](m8-image-prep-acceleration.en.md) | 中文

```yaml flow
kind: issue
milestone: m8
priority: P1
status: in-progress
scope:
  - .agents/flow/issues/m8-image-prep-acceleration.*
  - backend/app/config.py
  - backend/app/services/dataset_images.py
  - backend/app/services/dataset_image_prep.py
  - backend/app/services/dataset_image_artifacts.py
  - backend/app/services/image_prep_health.py
  - backend/app/models/dataset.py
  - backend/app/api/dataset_image_sources.py
  - backend/app/worker/image_prep.py
  - backend/migrations/versions/0039*
  - deploy/docker-compose.prod.yml
  - tests/backend/**
  - tests/deploy/**
  - web/src/api/evaluations.ts
  - web/src/api/datasetImageSources.ts
  - web/src/pages/DatasetImageSourcesPage.tsx
  - web/src/components/RuntimeImagePrepCard.tsx
  - web/src/components/TemplateLaunchModal.tsx
  - web/src/pages/DatasetsPage.tsx
  - web/src/styles/**
  - docs/**
  - scripts/doc-budgets.manifest.json
  - plans/**
adr: []
github:
  number: 481
  url: https://github.com/Shadow-Azure/ai-eval-platform/issues/481
```

## 背景

生产模板 `SWE-bench train · qwen3.8-flash × 竞争态 × OpenSpec 并发5`（100 用例、100 个 1:1 镜像）启动弹层长时间停在「镜像准备 10/100」。#440 已上线 4 路并发、源探测与版本预热，但被三个问题抵消：

1. **worker 单并发补充（head-of-line blocking）**：主循环的 `idle` 补充逻辑在一个长任务与若干空任务同批结束后停止补任务，4 路并发实际只有 1 路在跑，一个慢镜像（单源 pull 超时 1800s）阻塞整个 90 个镜像的队列。
2. **慢/坏源反复消耗 30 分钟**：源没有熔断，1Panel/VVVV/HubFast 每个都耗满超时；pull 超时后同一源不会被立即重试（DinD 已下载的完成层本可复用），而是切下一个源从头再来。
3. **缺少认证快源**：source 配置只有 name/registry/prefix/enabled，没有认证字段，1ms.run/ACR 等需要认证的源被探测判为 `auth_required` 后直接跳过；DinD 也没有配置宿主机已有的 registry mirror。
4. **可观测性不足**：UI 没有 per-image 阶段/字节进度与队列 ETA，文案仍写「串行准备」，与 4 路并发不符，放大「卡死」感。

详见 issue #481 的生产只读快照与定位过程。

## 目标

- worker 主循环重构为可注入 executor/时钟/停止条件的 `run_loop()` 并补单测；只要有空闲槽位就补任务，长任务不再阻塞队列。
- 源熔断：连续失败/超时达到阈值的源进入冷却窗口被跳过（全部冷却时保留配置顺序兜底）；复用已有滚动吞吐统计参与排序。
- pull 快速失败与续传：单源超时可配置；同一源对瞬时错误（超时/EOF/连接重置）先重试一次再切换，复用 DinD 已下载层。
- source 认证：`RegistrySource` 支持可选认证（用户名/密码），manifest 探测带 Basic 认证，pull 前用 `--password-stdin` 登录（按线程隔离 `DOCKER_CONFIG`）；API 与设置页支持配置、回显只给 `has_auth` 不回传密码。
- DinD 支持配置 registry mirror（部署可选项）。
- 进度/ETA：artifacts 表记录 per-image 阶段（pull/save/upload）与阶段时间、save 字节进度；readiness 响应携带阶段、字节进度、队列 ETA 与 worker 并发数。
- UI：启动弹层镜像准备卡片与详情抽屉展示阶段/字节进度与 ETA；「串行准备」等文案改为与实际并发一致；布局沿用 `prototype` 原型。

## 验收

- 单测覆盖：空队列不热轮询、长任务在飞时持续补满并发、sweep 排空后执行、冷却源被跳过且全冷却时兜底、同源重试、认证登录与线程隔离、进度心跳写入。
- `pytest`、`npm test`、`npm run lint:docs`、`npm run verify:docs`、`npm run verify:flow`、web 构建全部通过。
- readiness 响应包含 `phase`/`phase_updated_at`/`progress_bytes`/`eta_seconds`/worker 并发；启动弹层卡片与抽屉可见，文案与并发一致。
- 镜像源设置页可为单个源配置认证凭据，保存后 GET 只返回 `has_auth`，不回传密码。
- PR 描述附冒烟测试截图与 `prototype` 原型同视口对比。
