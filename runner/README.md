# Runner 参考实现（M2-03）

零依赖 Node.js 参考实现，用于验证 `runner-contract/` 的协议。`lib/adapters.mjs` 提供通用 registry：core 只调度 manifest/token/workspace/上传/回调，dataset adapter（`adapters/datasets/*`）负责环境镜像、test patch 与 report 解析，runtime adapter（`adapters/runtimes/*`）负责安装/启动 Agent；SWE-bench 与 Claude Code 是内置插件。`real-task.mjs` 在 dataset 任务上调用 Claude Code 与官方 F2P/P2P 评分；没有 repo 的合成任务仍走确定性 synthetic 分支。

## 测试

```sh
node --test tests/runner/*.test.mjs
```

## 本地执行

```sh
node runner/scripts/real-task.mjs \
  --dispatch /tmp/dispatch.json \
  --state-dir /tmp/eval-state \
  --object-store-root /tmp/eval-objects
```

`RUNNER_TASK_TOKEN` 与 `RUNNER_TASK_SECRET` 由 workflow / 平台注入；生产环境应替换为 OIDC 或短期 scoped token。

## 用例级执行（M4-01）

一次 `repository_dispatch` 仍只对应一个分片。workflow 先运行 `plan-cases.mjs` 把清单展开为用例级 matrix，再让每个执行 Job 只跑一个用例：

```sh
node runner/scripts/plan-cases.mjs \
  --dispatch /tmp/dispatch.json \
  --state-dir /tmp/eval-state

node runner/scripts/real-task.mjs \
  --dispatch /tmp/dispatch.json \
  --case <case_run_id> \
  --state-dir /tmp/eval-state \
  --object-store-root /tmp/eval-objects
```

- 本地 claim 以 `dispatch_key:case_run_id` 为键，同一用例的重放会在启动 Agent 前以 `duplicate_dispatch` 退出；跨机器去重仍由平台 `started`/`completed` 幂等兜底。
- `started` 返回 429（评测并发已达上限）时，Runner 用同一 `event_id` 退避重试，最长 `RUNNER_CAPACITY_WAIT_SECONDS`（默认 1800 秒）；超时后释放 claim 并以 `callback_retryable` 退出，attempt 保持 `queued`，不会误标失败。

## 长任务心跳（M4-02）

`real-task.mjs` 在 `spawnSync("docker", …)` 中执行 Agent 时会阻塞事件循环，单次 `started` 心跳不足以覆盖长用例。真实仓库路径会在 Agent 启动前拉起 `scripts/heartbeat-agent.mjs` 子进程，按 `RUNNER_HEARTBEAT_INTERVAL_MS`（默认 30s）持续发送心跳；用例结束或异常时先 SIGTERM、最多等 5s 再 SIGKILL。

- 心跳 payload 不含 `runner_id`（`heartbeat` 契约是 `additionalProperties: false`，Runner 绑定由 `started` 与 `X-Runner-Id` 证明）。
- 子进程只从环境读取短期 token，不进入 argv 或日志；`RUNNER_HEARTBEAT_DISABLE=1` 可关闭。
- 平台侧五类超时（排队、执行、评分、上传宽限、心跳）由对账 worker 收口；心跳只证明控制脚本存活，Agent stdout 静默不等于死亡。

## 模型输出预算（M8 #475）

任务 payload 的 `model.max_output_tokens` / `model.max_thinking_tokens` 来自模型凭据并在启动时冻结。`real-task.mjs` 把它们注入用例容器的 `CLAUDE_MAX_OUTPUT_TOKENS` / `CLAUDE_MAX_THINKING_TOKENS`，`claude-code-smoke.mjs` 再映射为 Claude Code 的 `CLAUDE_CODE_MAX_OUTPUT_TOKENS` / `MAX_THINKING_TOKENS`；未配置时不写这两个变量，`aliyun-bailian` 由平台按 131072 / 32768 默认。输出上限导致的退出由 `lib/failure-classify.mjs` 归类为 `model_output_limit`，不再落入 `agent_crashed`。

## 原生轨迹采集（M6-01）

`real-task.mjs` 在用例结束时从隔离 HOME 的 `.claude/projects/` 收集主/子 Agent 的会话 JSONL 与 `*.meta.json`，连同 `trace/claude-stream.jsonl`、`trace/claude-stderr.log` 和失败诊断一起按 attempt 上传。`lib/trace-capture.mjs` 负责安全逻辑路径、digest、采集完整性判定与重复摘要去重；宿主绝对路径不进入清单。失败执行同样保留已生成文件，只有 stdout 时标记 `partial`。

## 数据集镜像 tar（M8 #273）

冷启动 Runner 在公开镜像源之前先尝试任务下发的 OSS 镜像 tar（`image_tarball`）：`curl` 下载到临时文件、`docker load -i`、`docker image inspect` 校验，任何一步失败都回退 `image_sources`，并写 `trace/image-tarball.json`（只含 key/host，不含签名 URL）。`lib/image-tarball.mjs` 用 `lib/run-command.mjs` 异步执行这些命令，下载/加载期间不阻塞事件循环；`scripts/real-task.mjs` 在解析镜像时调用，并以同样方式异步执行 `git checkout`。发布在固定主机用 `scripts/publish-dataset-image.sh`，与后端 `python -m app.manage dataset-image` 共用确定性 key。平台在启动前自动补齐缺失的数据集镜像 tar（#290）；Runner 侧的 tar 优先/公开源回退契约不变。

## 数据集镜像缓存清理（M8 #496）

fixed runner 会把 `swebench/...` 数据集镜像长期留在宿主 Docker 以加速 fixed-pool 评测；100 用例的 run 曾累计 44 个镜像（约 70G）并占满 79G 的 `/data`。`scripts/image-cache-gc.mjs` 负责有界回收，OSS 镜像 tar 仍是唯一持久缓存，删除后 `image-tarball.mjs` 会按 `image_tarball` 重新下载/load。

- 清理集合：仓库 glob（默认 `swebench/*`）、未被任何容器（`docker ps -a`）使用、且超出宽限期的镜像。
- 水位：`/data` 使用率超过 `RUNNER_IMAGE_GC_HIGH_WATERMARK_PERCENT`（默认 80）时，把宽限期缩短到 `RUNNER_IMAGE_GC_PRESSURE_MIN_AGE_SECONDS`（默认 120）并优先删除最旧的未使用镜像，直到回落到 `RUNNER_IMAGE_GC_LOW_WATERMARK_PERCENT`（默认 65）；平时按 `RUNNER_IMAGE_GC_MAX_IMAGES`（默认 12）与 `RUNNER_IMAGE_GC_MAX_AGE_SECONDS`（默认 7 天）保留。
- 触发：`.github/workflows/eval-shard.yml` 在每个用例结束的 `always()` 步骤执行一次；`.github/workflows/image-cache-gc.yml` 每 6 小时在 `pool-fixed-linux` 标签的宿主上兜底执行一次。两者都是 best effort，清理失败不会改变用例结果。
- 日志：每次输出删除数、失败数、估算释放字节与 `df -h <路径>` 前后水位；`--record-path` 可落一份 JSON，`--dry-run` 只打印计划。

## 脚本包预置（M8-47）

spot 启动时 cloud-init 在 `/opt/eval/runner-scripts/eval-runner-scripts-<md5>.tar.gz` 预置与 OSS 同一份内容寻址脚本包。自定义镜像可用同一发布命令烘焙：

```sh
python scripts/cache-runner-scripts.py --out-dir /opt/eval/runner-scripts
```

目录里同时写 `manifest.json`（name/md5/sha256/size）。未烘焙时 cloud-init 用私有 OSS 的短时预签名 GET 预取并校验 sha256；预取失败不影响启动。

prepare/execute 的 `Fetch the scripts bundle` 按 dispatch payload 的 `scripts_bundle` 找镜像缓存，校验 sha256/md5 后解包；缓存缺失时调用平台 scripts 元数据，优先直连 `oss_url`，再走平台代理，最后才 `actions/checkout`。整段获取默认 60 秒预算，失败由 `runner_bootstrap_failed` 结算。

## 目录

- `lib/contracts.mjs`：加载 `runner-contract/schemas/v1` 并校验 payload。
- `lib/json-schema-subset.mjs`：仅覆盖本协议所用关键字的校验器。
- `lib/auth.mjs`：HMAC 短期 token（演示用，M2-04 替换）。
- `lib/dispatch-guard.mjs`：`dispatch_key` 原子 claim；平台数据库唯一约束是最终底线。
- `lib/manifest-source.mjs`：manifest 拉取与 digest 计算，供 `real-task` 与 `plan-cases` 共用。
- `lib/object-store.mjs`：content-addressed 本地对象存储；生产替换为 OSS。
- `lib/image-tarball.mjs`：冷启动 OSS 镜像 tar 的异步下载、load、校验与回退诊断。
- `lib/run-command.mjs`：异步 `spawn` 封装，保留超时、输出上限、取消与退出码语义。
- `lib/callback-client.mjs`：带 `Idempotency-Key` 的有界重试回调。
- `lib/mock-platform.mjs`：契约测试用的平台 stub。
- `scripts/plan-cases.mjs`：把分片清单展开为用例级 matrix 的 prepare 入口。
- `scripts/heartbeat-agent.mjs`：长任务心跳 sidecar。
- `workflows/eval-shard.yml`：私有 Runner 仓 workflow 模板；M2-05 激活，M4-01 起为 prepare + 每用例 matrix。
