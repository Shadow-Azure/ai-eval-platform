# 模板一键启动在镜像未就绪时直接失败：启动弹层复用向导预检并等待就绪

[English](m8-template-launch-image-wait.en.md) | 中文

```yaml flow
kind: issue
milestone: m8
priority: P1
status: ready
scope:
  - .agents/flow/issues/m8-template-launch-image-wait.*
  - backend/app/api/eval_templates.py
  - backend/app/services/dataset_image_artifacts.py
  - backend/app/services/eval_templates.py
  - backend/app/services/preparations.py
  - tests/backend/test_eval_templates.py
  - tests/backend/test_dataset_image_artifacts.py
  - tests/backend/test_template_image_readiness.py
  - web/src/api/evalTemplates.ts
  - web/src/api/evaluations.ts
  - web/src/components/TemplateLaunchModal.tsx
  - web/src/components/RuntimeImagePrepCard.tsx
  - web/src/components/TemplateBits.tsx
  - web/src/styles/templates.css
  - web/screenshots/**
  - docs/design/eval-platform-architecture.md
  - docs/design/eval-platform-architecture.en.md
  - docs/design/eval-platform-architecture.i18n.yaml
  - scripts/doc-budgets.manifest.json
  - plans/**
adr: []
github:
  number: 478
  url: https://github.com/Shadow-Azure/ai-eval-platform/issues/478
```

## 背景

生产模板 `c0b70982-c276-4bdd-aecc-e8faeda9c09a`（SWE-bench train mini · qwen3.8-flash）首次启动两次返回 `image_not_ready`：10 个用例镜像中 6 个已就绪，4 个新增 astropy 用例镜像仍在准备；image-prep worker 约 13 分钟后才补齐。模板一键启动的 `checking_images` 只做一次 readiness 校验，未就绪立即终态失败；向导（手动建评测）会展示镜像准备卡片并在未就绪时禁用启动，但模板启动弹层没有复用这套预检，只校验 execution/scoring digest。结果首次启动必失败，操作者只能等待后手动重试，与“点击启动后等待镜像准备好再继续”的预期不符。

## 目标

- 模板启动弹层复用向导的镜像就绪预检：展示 X/Y 就绪、准备中/失败/缺失与整体/逐镜像状态。
- 未就绪时自动入队准备并轮询；全部就绪后自动继续创建评测，不需要手动重试。
- 准备出现终态失败时展示逐镜像错误与重试/重新检查动作，不创建评测。
- 保持后台启动/同步启动契约不变：不在启动 job 内长时间等待，不改变机器调用方的 `image_not_ready` 语义。
- 关闭弹层停止自动继续，但服务端镜像准备继续；重新打开时展示最新状态。

## 验收

- 打开未预热模板的启动弹层，能看到 6/10 就绪和 4 个准备中的逐镜像状态；确认启动后进入等待态而不是先创建失败的 launch。
- 准备完成到 10/10 后自动创建评测并进入现有启动进度；不需要再次点击。
- 准备失败/worker 离线时弹层展示具体原因和可执行动作，不创建评测。
- 关闭弹层后镜像准备继续；重新打开显示最新 readiness，不自动重复创建评测。
- 后端新增的模板 readiness/warmup 接口有鉴权、租户、选中用例与 worker 状态测试；`npm test`、`npm run verify:flow`、`npm run lint:docs`、`npm run verify:docs`、`web` 构建通过。
- PR 描述附同一模板、同一视口的 before/after 截图，证明弹层等待/自动继续与草案一致。
