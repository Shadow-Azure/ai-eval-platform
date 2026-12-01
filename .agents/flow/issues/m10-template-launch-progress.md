# [m10] 模板启动异步化：202 快速受理、启动进度查询与步骤弹层

[English](m10-template-launch-progress.en.md) | 中文

```yaml flow
kind: issue
milestone: m10
priority: P0
status: in-progress
scope:
  - .agents/flow/issues/m10-template-launch-progress.md
  - .agents/flow/issues/m10-template-launch-progress.en.md
  - .agents/flow/issues/m10-template-launch-progress.i18n.yaml
  - prototype/**
  - backend/app/api/eval_templates.py
  - backend/app/services/eval_launches.py
  - backend/app/services/eval_templates.py
  - backend/app/services/preparations.py
  - backend/app/services/dataset_image_artifacts.py
  - backend/app/services/agent_assets.py
  - backend/app/services/service_tokens.py
  - backend/app/models/evaluation.py
  - backend/app/models/agent_asset.py
  - backend/app/models/__init__.py
  - backend/app/worker/main.py
  - backend/app/config.py
  - backend/migrations/**
  - tests/backend/**
  - web/src/api/evalTemplates.ts
  - web/src/components/TemplateLaunchModal.tsx
  - web/src/pages/EvalDetailPage.tsx
  - web/src/styles/templates.css
  - docs/design/eval-platform-architecture.md
  - docs/design/eval-platform-architecture.en.md
  - docs/design/eval-platform-architecture.i18n.yaml
  - scripts/doc-budgets.manifest.json
  - plans/**
adr: []
github:
  number: 467
  url: https://github.com/Shadow-Azure/ai-eval-platform/issues/467
```

## 背景

生产控制台对 OpenSpec 生成型模板一键启动时，`POST /api/v1/eval-templates/{id}/launch` 同步执行资产解析、镜像 readiness 与 run 创建，超过 `web/nginx.conf` 的 60 秒读超时后返回 504；后台仍继续执行并创建了 run，但前端只显示通用错误，无法判断启动是否受理、卡在哪一步、是否需要重试。issue #467 已确认方案并落地原型（`prototype/app.js`、`styles.css` 的启动进度状态机）。

## 目标

- 控制台启动改用 `Prefer: respond-async`：接口只做幂等键、权限、模板存在/启用与上报目标校验，创建 `eval_launch` 记录后立即返回 202，携带 `launch_id`、`phase` 与 `progress_url`。
- 新增 `GET /api/v1/eval-launches/{launch_id}` 进度读模型：`accepted → resolving_assets → checking_images → creating_run → done/failed`，返回阶段耗时、错误码与 `retryable`；`GET /api/v1/eval-launches?template_id=&active=true` 用于关闭弹层后恢复。
- 前端确认后立即进入步骤弹层，按原型展示四阶段、spinner、已用时间、进度条与“关闭窗口不中断”；504/断线按幂等键查询或重放，不重复创建评测；完成态提供“查看评测”，失败态展示阶段、错误码与重试。
- 复用既有 prepare/create 链路，不改变执行、调度、评分与轨迹语义；同一模板重复启动复用镜像 readiness 结果与 `(source, ref, commit)` 资产快照缓存，不再重复 HEAD 与重复 Git 扫描。

## 验收

- 控制台点击启动后 1 秒内出现进度弹层；启动请求快速返回 202，不再因网关 60 秒超时出现裸 504。
- 进度接口返回四个步骤的当前状态、耗时、错误码与 `retryable`；同一幂等键重放返回同一 launch，run 创建后返回同一 run。
- 关闭弹层后重新打开模板或评测详情可恢复同一启动的进度或终态；失败时可重试且不会留下半创建任务。
- 后端定向测试覆盖快速受理、进度推进、幂等重放、失败映射与重复启动去重；`npm test`、`npm run verify:flow`、`npm run verify:docs`、`web` 构建与 PR CI 通过。
- PR 描述包含修改前后截图/原型对比，证明实现 UI 与 `prototype` 一致。

## 非目标

- 不改变评测执行、调度、评分、runner 派发协议或容量/预算准入语义。
- 不新增评测执行状态；`eval_launch` 只记录启动阶段的进度。
- 不把机器触发的同步兼容路径移除；未携带 `Prefer: respond-async` 的调用方保持原契约。
