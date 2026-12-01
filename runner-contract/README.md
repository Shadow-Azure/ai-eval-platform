# Runner 任务协议 v1

本目录定义 M2 的 Runner 派发、清单、心跳、上传、完成与失败契约。协议只传不透明 ID、清单地址与调度参数；用例内容、模型 Key 和云凭据不进入 GitHub payload。

## 版本

dispatch 的 `schema_version` 取 `"1.0"` 或 `"1.1"`：1.0 是带 `manifest_digest`/`expires_at` 的旧格式（最多 10 个顶层键）；1.1 只保留 8 个启动前必需字段，digest、过期时间与脚本包 pin 由服务端 manifest/`/scripts` 响应提供。新增字段先以可选字段进入 v1，破坏性变更发布 v2 并保留 v1 至少一个 milestone。Schema 文件在 `schemas/v1/`，平台 API、GitHub workflow 和本地 fixture 共用同一份。

## 一次分片执行

```text
平台 --repository_dispatch(eval-shard)--> GitHub workflow
workflow --校验 dispatch--> 拉取 manifest --校验 sha256--> 执行用例
        --心跳/上传清单--> 平台
        --完成/失败回调--> 平台（Idempotency-Key = event_id）
```

## 多文件轨迹清单

`upload-manifest` 的每个对象可携带 `logical_path`（兼容别名 `path`）、`artifact_kind`、`native_format`、`runtime_version` 与 `format_version`；旧对象仍只需 `artifact_kind/object_key/sha256/size/content_type`。完成回调的 `trace_manifest` 兼容旧单文件三字段，也接受 `{manifest_version, capture_status, incomplete_reasons, objects[]}` 多文件包：`capture_status=complete` 只在对象包含根会话文件时成立，只有 stdout/stderr 时 Runner 上报 `partial`，平台落 `incomplete`。两种 manifest 形状互斥：单文件三字段与 `objects[]` 不能同时出现。对象键始终由平台生成，重复 digest 只保留一个对象与首个逻辑路径，路径级别名留待后续导入按 digest 归并；逻辑路径不得是绝对路径、包含 `..` 或换行。

## 失败原因透传

完成回调（`completion`）与失败回调（`failure`）都可携带可选对象 `failure`：`code`（必填，如 `model_rate_limited`、`model_quota_exhausted`、`model_authentication_failed`、`agent_timeout`、`agent_crashed`、`asset_source_install_failed`）、`message`（上游原文、HTTP 状态与 request_id，≤1000 字符）、`phase`、`request_id`、`http_status`、`retryable`，以及安装重试窗口的 `attempts`（每项 `attempt/transient/code/summary`，最多 5 项；`code` 是真实 npm error code、HTTP 状态或 spawn 错误码，`summary` ≤220 字符且不得只剩 npm 日志路径）。字段整体可缺省，旧 Runner 与旧的评分报告仍然合法；平台解析时兼容只写 `error`/`message` 的旧评分条目。`model_rate_limited` 进入既有 attempt 重试预算，`model_quota_exhausted` 等永久失败不再重试；安装窗口内任一次 attempt 为瞬态时整体按瞬态代码进入平台重试预算，确定性 attempt 仍在 Runner 内快速失败。

## 安全边界

- dispatch 1.1 只含 `schema_version`、`eval_run_id`、`shard_id`、`attempt`、`dispatch_key`、`manifest_url`、`runs_on` 与 `job_timeout_minutes`；`manifest_digest`、`expires_at` 和脚本包 pin 由 manifest/`/scripts` 响应返回，1.0 旧载荷仍被接受。
- 平台签发绑定 `eval_run_id / shard_id / attempt / pool_id` 的短期 token；Runner 在执行前校验，不把长期模型 Key 或云 AK 写入任务包。
- 平台生成对象键；Runner 只上报 digest 与 size。平台收到完成回调后仍要校验对象存在。
- 回调按至少一次投递设计，以 `event_id` 和唯一约束幂等；重复 dispatch 由 `dispatch_key` 原子 claim 拦截。

## 参考实现

`runner/` 提供零依赖参考实现与本地验证：`runner/lib/contracts.mjs`（校验）、`runner/lib/auth.mjs`（短期 token）、`runner/lib/dispatch-guard.mjs`（重复派发）、`runner/lib/object-store.mjs`（本地对象存储替身）、`runner/scripts/synthetic-task.mjs`（确定性合成任务）、`runner/workflows/eval-shard.yml`（私有 Runner 仓 workflow 模板）。真实 OSS、OIDC 和平台 API 由 M2-04/M2-05 接入。
