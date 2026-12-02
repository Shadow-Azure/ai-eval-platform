# Issue #478 模板启动弹层等待镜像就绪 · 实施计划

**Goal:** 按 issue #478 的 B 方案，让模板一键启动在镜像未就绪时不再直接报 `image_not_ready`，而是在启动弹层复用向导的镜像预检：显示 X/Y 就绪、自动预热并轮询，全部就绪后自动继续创建评测；关闭弹层停止自动继续但服务端准备继续。

**Architecture:** 仍复用现有 `build_preparation → consume_preparation` 后台启动链路，不改变启动/同步契约；在控制台弹层新增一个预检层。后端只新增模板级只读 readiness、warmup、retry 三个接口，复用 `resolve_case_keys`、`resolve_preparation_images`、`readiness`、`retry_images`；前端在 `TemplateLaunchModal` 增加 `waiting_images` 状态，复用 `RuntimeImagePrepCard` 的展示和动作。

**Tech Stack:** FastAPI/SQLAlchemy/Pytest；React/TypeScript/Vite/Ant Design；Playwright 截图；GitHub Actions。

**Spec:** issue #478；`docs/design/eval-platform-architecture.md` §5.14；`prototype/app.js` 的 `IMAGE_PREP_IMAGES`/`imagePrep` 与 `RuntimeImagePrepCard` 对应样式。

## Global Constraints

- 不改变 `POST /api/v1/eval-templates/{id}/launch` 的同步/异步契约；不在后台 launch job 内 sleep 等待镜像。
- 不改 image-prep worker、镜像源、OSS、并发、预热队列实现。
- 后端新接口必须鉴权：GET 需会话；warmup/retry 需 admin；全部按租户隔离，不创建 preparation/run。
- 前端复用 `prototype`/现有 `RuntimeImagePrepCard` 的视觉与文案，不新造镜像状态组件；弹层宽度 680，移动/窄屏不溢出。
- 文档改中文 base 后同步最小修补英文侧并 `npm run record:i18n -- docs/design/eval-platform-architecture.md`，再跑 `lint:docs`/`verify:docs`。
- 提交/PR 标题引用 `(#478)`；PR 描述含 before/after 截图与验证。
- 不引入新依赖；不修改无关文件。

## Task 1: 后端模板级镜像 readiness/warmup/retry

**Files:**
- Modify: `backend/app/services/dataset_image_artifacts.py`
- Modify: `backend/app/services/eval_templates.py`
- Modify: `backend/app/api/eval_templates.py`
- Test: `tests/backend/test_eval_templates.py`

**Interfaces:**
- `dataset_image_artifacts.retry_images(session, refs: list[str], settings=None, images=None) -> dict`：抽出 `retry_preparation_images` 的重置逻辑，重置 failed/missing 行为 preparing、attempts=0、error=None、next_attempt_at=now、claimed_at/lease_owner=None，返回 `readiness(..., recheck=False, enqueue=False)`。
- `eval_templates.template_image_refs(session, template, settings=None) -> list[str]`：读取模板 `dataset_version_id`，校验租户；用 `preparations.resolve_case_keys` 解析模板 `case_selection_json`；用 `dataset_image_artifacts.resolve_preparation_images` 返回镜像；错误映射为 `TemplateInvalid`（字段 `dataset_version_id`/`case_selection`）。
- `eval_templates.template_image_readiness(session, template, settings=None, *, recheck=False, enqueue=False) -> dict`：调用 `readiness`。
- API：
  - `GET /api/v1/eval-templates/{template_id}/images?recheck=false`（`require_session`）→ readiness。
  - `POST /api/v1/eval-templates/{template_id}/images/warmup`（`require_admin`）→ `readiness(recheck=True, enqueue=True)`，commit。
  - `POST /api/v1/eval-templates/{template_id}/images/retry`（`require_admin`，body `{images?: string[]}`）→ `retry_images`，commit。

**Tests:**
- GET 返回模板选中用例的镜像数量/状态；不创建 `EvalPreparation`/`EvalRun`。
- 模板 `case_selection={"mode":"count","count":1}` 只返回 1 个镜像。
- 未登录 401；viewer warmup/retry 403；admin warmup 把 missing 行变 preparing（worker 心跳在线），不创建 preparation/run。
- retry 把 failed 行重置为 preparing/attempts=0。
- 未知模板 404；数据集版本缺失 422。

## Task 2: 前端 readiness 类型与 API 客户端

**Files:**
- Modify: `web/src/api/evaluations.ts`
- Modify: `web/src/api/evalTemplates.ts`

**Interfaces:**
- `ImageReadiness` 增加 `worker?: {online: boolean; enabled: boolean; message: string; age_seconds?: number}`、`processing_count?/queued_count?/enqueued_count?`；`parseImageReadiness` 解析 `worker`/计数。
- `fetchTemplateImageReadiness(templateId, {recheck?, signal?}) -> Promise<ImageReadiness>`
- `warmupTemplateImages(templateId) -> Promise<ImageReadiness>`
- `retryTemplateImages(templateId, images?) -> Promise<ImageReadiness>`
- 复用 `parseImageReadiness`，无法解析时抛 `ApiError("invalid_response")`。

## Task 3: 模板启动弹层 waiting_images 状态

**Files:**
- Modify: `web/src/components/TemplateLaunchModal.tsx`
- Modify: `web/src/components/RuntimeImagePrepCard.tsx`（只在需要时加 props/文案）
- Modify: `web/src/styles/templates.css`（只在需要时补样式）

**Behavior:**
- `LaunchMode` 增加 `"waiting_images"`。
- 打开/模板变化：GET readiness；confirm 步展示整体 X/Y 摘要（未就绪时 warning banner），不阻塞确认。
- 确认启动：若 readiness 已 ready → 现有 `beginLaunch`；否则设置新 idempotency key，进入 `waiting_images`，POST warmup 一次，显示 `RuntimeImagePrepCard`，每 3s GET 轮询。
- 轮询停止条件：ready、worker offline、failed_count>0 且不可自动重试（`shouldPollImageReadiness` 为 false）。ready 时自动 `beginLaunch`（只触发一次）。
- 卡片动作：继续准备→warmup；重试失败→retry；重新检查→GET `recheck=true`。
- 关闭 waiting 弹层：停止轮询，重置回 confirm，不创建 launch；服务端准备继续；重新打开重新拉 readiness。
- `applyProgress` 若 launch 进度失败为 `image_not_ready`：用 `error.details.image_readiness` 回到 waiting_images（最多 2 次防循环），准备完成后再用新 key 启动；其他失败保持现有 failed。
- 失败/离线：展示逐镜像 error 和卡片动作，不创建评测。
- 视觉：沿用 `RuntimeImagePrepCard`/`banner`/`Descriptions`，不新造样式；弹层标题 waiting 时“等待镜像准备”。

## Task 4: 文档

**Files:**
- Modify: `docs/design/eval-platform-architecture.md`、`.en.md`、`.i18n.yaml`
- Modify: `scripts/doc-budgets.manifest.json`（如超预算）

§5.14 增加/修订：控制台模板一键启动在确认后先展示模板选中用例的镜像 readiness；未就绪时自动预热并轮询，就绪后自动继续；等待发生在弹层而非后台 launch job；关闭弹层停止自动继续但准备继续；后台 `image_not_ready` 语义不变。中英结构镜像，围栏/表格/列表数量一致；重录 i18n。

## Task 5: 验证、截图、PR、CI、检视、冒烟

- `pytest tests/backend -q`（或定向 + 全量）、`npm test`、`npm run verify:flow`、`npm run lint:docs`、`npm run verify:docs`、`web npm run build`。
- 本地起 API + SQLite + Vite，Playwright 截图：before（当前 confirm/失败态）与 after（waiting 6/10、ready 后自动继续），同模板同视口同主题；截图放 `plans/` 或 gist，不提交私有数据。
- 开 PR（标题含 `(#478)`），等 CI；失败修复重跑。
- 调 `pr-review` skill 生成 `plans/2026-12-02-pr<N>-review.md`；评估意见，必要时 `pr-review-fix`。
- 调 `computer-use-smoke-reporting` 做集成测试；发现问题先写检视意见/复现测试，再 `pr-review-fix`，循环到无问题。
- 最终 PR 描述：改了什么、验证证据、before/after、限制；开头自动代理声明，结尾 ZTGolem 声明。

## Acceptance Checklist

- [ ] 未预热模板 confirm 显示 X/Y；确认后进入 waiting_images，不先创建失败 launch。
- [ ] warmup 入队并轮询；10/10 后自动创建评测并进入现有进度，无需二次点击。
- [ ] 准备失败/worker 离线显示具体原因和动作，不创建评测。
- [ ] 关闭 waiting 不自动启动；重开显示最新 readiness，不重复创建。
- [ ] launch 竞态 `image_not_ready` 回到 waiting 并最终自动继续（限次）。
- [ ] 后端接口鉴权/租户/选中用例/无 preparation/run 副作用测试通过。
- [ ] 全量后端、`npm test`、`verify:flow`、`lint:docs`、`verify:docs`、web build 绿。
- [ ] PR before/after 截图与验证记录齐全。
