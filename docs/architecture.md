# 架构地图

[English](architecture.en.md) | 中文

当前仓库进入 M6：执行底座与真实评测闭环已落地，产品工作流可用，正在补齐原生轨迹采集与诊断闭环。

## 组成

| 区域 | 职责 | 边界 |
|---|---|---|
| `docs/` | 当前事实、开发方法与双语契约 | 不存路线图与决策辩论 |
| `.agents/flow/` | roadmap、milestone、issue 状态机 | 只存流程状态 |
| `scripts/` | 文档与流程机械门禁 | 不承担产品运行时 |
| `.github/workflows/` | 文档、流程、测试与部署的 CI 裁决 | 不代替本地调试 |
| `backend/` | FastAPI 控制面、Worker、迁移与身份/数据集/评测服务 | 不执行 Agent，不保存明文密钥 |
| `web/` | React 控制台：登录、应用壳、模型凭据、评测与运营状态页 | 只经同源 `/api` 访问控制面 |
| `runner-contract/` | Runner 派发、清单、心跳与回传 Schema | 只定义契约 |
| `runner/` | 通用 workflow、合成任务与契约测试 | 不含数据集或 Agent 特例 |

## 文档流水线

```text
Markdown base + English pair + pairing record
                 |
                 v
index -> budgets -> wrap -> pairing -> terminology
                 |
                 v
             warnings on local
                 |
                 v
      links + self-tests in CI
```

中文文件是 `foo.md`，英文侧是 `foo.en.md`，记录是 `foo.i18n.yaml`。记录保存两侧确认时的 blob hash，任何一侧漂移都会让配对门禁失败。

## 身份与会话

账号密码登录；密码以 scrypt 加盐哈希保存，会话 Cookie 是 HttpOnly、SameSite=Lax 的 HMAC 签名令牌，库内只存令牌哈希与撤销状态。`/api/v1/auth/*` 管理会话，`/api/v1/*` 业务路由要求会话，Runner 平面仍用自身短期令牌。默认管理员由 `AUTH_BOOTSTRAP_ADMIN_*` 在 seed 时幂等创建，写操作仅管理员可执行。

## 运营状态

管理员可在 `/operations` 查看控制面 API、PostgreSQL、Redis、对象存储、Runner 平面、调度 Worker 与模型网关的探活结果，以及资源池、Runner、数据集、模型配置、调度队列与数据库状态，只读成员在导航中不可见；页面每 30 秒自动刷新。

## 模型与凭据

管理员在 `/models` 维护模型配置与加密凭据：列表展示服务商、端点、模型名、API 协议、价格、掩码与最近使用；新增和编辑可绑定已有凭据或写入新 Key；替换 Key、撤销凭据与连通性测试也在同一页完成。写操作仅管理员可执行，普通成员只读；配置变更立即反映到发起评测的模型选择，失效凭据在预检中形成阻塞项。

模型凭据可额外配置输出与思考预算：输出上限口径（`provider_default` / `combined` / `separate`）、最大输出 Token 与思考预算 Token，范围 1024–262144；合并计数要求思考预算小于最大输出。留空保持存量行为，`aliyun-bailian` 未填写时默认 131072 / 32768。评测准备把预算纳入一致性快照，创建运行时冻结到 `eval_run.model_limits_json`；任务接口在 `model` 中下发，Runner 写入 `CLAUDE_CODE_MAX_OUTPUT_TOKENS` / `MAX_THINKING_TOKENS`。输出上限错误由 Runner 归类为 `model_output_limit`，控制台不再显示为 Agent 崩溃。

## Runner 契约

M2 把执行与数据集、Agent 解耦：平台经 repository_dispatch 传 8 个必需字段（含 `runs_on` 与 `job_timeout_minutes`），Runner 启动后按 manifest 响应头校验摘要与过期时间，再以心跳、上传清单与完成/失败回调回传。`runner-contract/` 保存 Schema，`runner/` 保存 workflow、合成任务与契约测试。派发前平台本地校验 `client_payload` 最多 10 个顶层键、小于 60KB、`event_type` 不超过 100 字符；违反时终止分片，422 参数错误不重试，spam/429/5xx 仍重试。

平台为排队、执行、评分、上传与心跳维护五类超时；超时按 `dispatch TTL > job > case > agent` 分层：case 比 Agent 预算多 20 分钟评分/上传余量，execute job 比 case 多 10 分钟启动/回调余量，dispatch/manifest 再比 job 多 10 分钟；相等或更短的 case 自动抬高，无法留余量的 Agent 预算被拒绝。execute job 从 dispatch payload 的 `job_timeout_minutes` 读取动态超时；Runner 收到 SIGTERM 时停止 Agent、上传 partial trace 并发送终态 `runner_lost`/`execution_timeout`，平台不再误记为心跳超时或自动全量重试，取消宽限期 60 秒。取消停止新派发，Worker 对账补齐丢失完成。资源连接与竞价池按排队缺口扩缩容，价格超阈值只排队。

竞价池由供给器管理：Worker 解密租户资源连接中的阿里云 AccessKey，查询区域竞价价格与库存，按排队缺口创建 Spot ECS；实例以一次性 JIT 配置注册为 ephemeral Runner。资源事件记录价格、实例与回收状态；缩容先注销 Runner 再释放实例。池级 in-flight 预留避免跨评测超发，started 再按池上限硬闸。池的 `min_capacity` 是 Runner 数下限：大于 0 时无排队也补足 warm 容量，仍受 `max_capacity`、价格阈值与单批上限约束；默认 0 保持零常驻。回收 Runner 退出实例前延长 lost grace 并重读 Runner 行；缩容跳过刚注册 Runner；Worker 清理过期无引用的 offline Runner 行，容量统计排除历史行。execute job 在 started 前失败会回调 `runner_bootstrap_failed`；provider 确认停止走 spot 中断，runner 退出或心跳丢失记为 `runner_lost`。 连续 spot 失败达阈值后回退固定/按量池，并写入 run 快照和资源事件。

冷 spot 主机从预烘焙镜像启动：docker、Node、auditd 等依赖在构建期安装，cloud-init 在任何包操作前写入 APT Periodic 0、mask apt-daily/apt-daily-upgrade/unattended-upgrades/ua-timer 并让 needrestart 只列不重启；镜像内的实例跳过运行期 apt 与 Node 下载，stock 云镜像保留一次 `--no-upgrade` 兼容安装。实例启动时若存在 `/var/run/reboot-required` 则拒绝接单，job 生命周期内用 `systemd-inhibit --what=shutdown:sleep` 阻止关机/休眠。镜像按周从最新 Ubuntu 基础镜像重建，`infra/runner-image/build.sh` 写入 image_id 版本记录，池通过 `instance_config.image_id` 切换并可回滚；SIGTERM 诊断与 runner-smoke 直接输出自动更新单元、APT Periodic、needrestart 和镜像记录。

生产部署的基础 `deploy/docker-compose.prod.yml` 同时发布回环与 VPC 私网地址（`API_BIND_ADDRESS`，为空或回环时部署直接失败），安全组按 VPC 网段放行 8000（不新增公网入口），固定 Runner 保留回环路径；`RUNNER_CALLBACK_BASE_URL` 默认由 `API_BIND_ADDRESS` 推导并注入 api 与 worker（可显式覆盖），部署在就绪检查后验证该 VPC 地址，operations 状态与容量原因也会报告回调不可达；竞价实例据此取 manifest 并回传结果，并默认从固定端点 `/runner/v1/runner-tarball/<版本>.tar.gz` 下载 actions-runner 包：api 以 OSS 凭据流式读取并要求心跳 Token，地址不随预签名过期，OSS 保持私有；`RUNNER_SPOT_RUNNER_TARBALL_URL` 可显式覆盖为外部镜像。发布流水线把 `runner/` 与 `runner-contract/schemas/` 打成按 md5 命名的确定性脚本包并缓存到同一私有 OSS，由 `/runner/v1/scripts/<name>` 代理给 Runner；spot 实例可由镜像或 cloud-init 从私有 OSS 预签名 URL 预取并校验 sha256，dispatch outbox 行冻结包名与摘要，workflow 经分片 `/scripts` 元数据端点取回 pin，dispatch 保持 8 个顶层键；prepare/execute 使用元数据返回的私有 OSS 与平台代理，均不可用才回退 `actions/checkout`，总预算 60 秒，失败由 `runner_bootstrap_failed` 结算。每池须配置唯一 `labels_json.runs_on`，注册与 dispatch 共用；禁止回退默认三件套，缺失或重叠由校验与预检拒绝，迁移回填历史池。`/resources` 的供给测试是创建验证，实例在注册 Runner 前释放，完整链路由真实评测验证。

冷启动的竞价 Runner 没有本地镜像；除了在任务 payload 中按 `image_sources` 顺序回退公开源，平台还支持把数据集镜像的压缩 `docker save` tar 发布到私有 OSS。对象 key 由镜像引用确定性派生（默认 `dataset-images/<sha256>.tar.gz`），任务接口在 Runner 收到 `started` 2xx、拿到容量后按 case 签发短时 presign 的内网 GET URL（阿里云 OSS 从 `s3_endpoint` 自动派生 `-internal`，`S3_INTERNAL_ENDPOINT` 可覆盖；不把 OSS 凭据下发到实例）。URL 有效期只覆盖一次下载（默认 1200s，即 15 分钟下载预算加 5 分钟余量），不覆盖容量排队。Spot Runner 先下载、`docker load` 并校验镜像，再进入执行；首次下载返回 401/403 时刷新一次 `/tasks` 并重试一次，仍失败才回退 `image_sources`，404、超时、tar 损坏或 load 失败直接回退，诊断区分鉴权失败与对象缺失。发布在固定主机执行 `scripts/publish-dataset-image.sh`，与 `python -m app.manage dataset-image` 共用同一 key 派生和 presign 逻辑；OSS 保持私有。

评测预检记录每个用例镜像的 OSS tar 是否就绪；缺失的 tar 由 compose `image-prep` Worker 按 `DATASET_IMAGE_PREP_CONCURRENCY` 并发补齐，管理员也可用 `POST /api/v1/dataset-versions/{id}/images/warmup` 按版本预热。租约用 `FOR UPDATE SKIP LOCKED` 防重复拉取；sweep 只在无任务时运行。Worker 使用独立 Docker-in-Docker 且不挂宿主 socket；开启源探测时并行探测各源 manifest，跳过无镜像、要求认证或限流的源，再 `docker pull`；`docker save` 流式写临时 tar，经内网 OSS 上传。每次尝试记录 pull/save/upload 秒数、tar 大小与源到 Worker 日志；DinD `max-concurrent-downloads=8`。Worker 每 30 秒把心跳写入 `service_heartbeat`；`ensure` 仅在 worker 离线时回收从未领取的逾期行。未就绪的 create 返回 `409 image_not_ready`，worker 离线返回 `503 image_prep_unavailable`。

## GitHub 出口代理

评测容器以 `--network host` 运行，GitHub 出口即 runner 宿主出口；生产在平台 ECS 上以 `deploy/docker-compose.prod.yml` 的 `proxy` 服务运行固定版本 Squid（镜像在 `ubuntu/squid` 上补装 python3 供 auth helper 使用），同时监听两个端口：3128 是私网监听，不做认证，只接受 RFC1918 来源（`runner_network`，生产收敛到 runner 所在 VPC/子网 CIDR）；3129 是公网监听，要求 HTTP Basic 认证，凭据为平台签发的短期 egress token（放在用户名位，密码位用非空占位符；Squid 会直接拒绝空密码 Basic 凭据而不调用认证 helper），供外部 Mac mini 等非 VPC Runner 使用。两个监听共用同一份 GitHub 域名白名单；默认所有池统一走公网 3129：部署流水线从 `ECS_HOST`（公网地址）派生 `RUNNER_EGRESS_PROXY=http://<公网地址>:3129`，每次评测再附带短期 egress token；3128 作为 VPC 内可选直连，绑定 `RUNNER_EGRESS_PROXY_BIND_ADDRESS`（可设为 `API_BIND_ADDRESS`）。3129 默认绑定 0.0.0.0，可用 `RUNNER_EGRESS_PROXY_PUBLIC_BIND_ADDRESS` 收紧；安全组按端口分别限制来源。

API 的 `RUNNER_EGRESS_PROXY` 只接受不含凭据的 http(s) URL，配置后随分片任务 payload 下发，并在同一 payload 里附带 `egress_token`：scope=`egress`，绑定 eval_run/shard/attempt/pool，TTL 与 case token 相同（`max(300, case_timeout_seconds + 900)`），由 `issue_short_token` 用 `RUNNER_TASK_SECRET` 签发；未配置代理时两个字段都不下发，Runner 保持直连。代理侧 `deploy/proxy/egress_auth.py` 用同一个 `RUNNER_TASK_SECRET` 校验 v1 格式的签名、`exp` 与 scope（wire format 与 `backend/app/services/short_token.py` 保持一致），secret 为空时一律拒绝；因此 `RUNNER_TASK_SECRET` 必须同时注入 api 与 proxy 容器。

Runner 仅在 `egress_proxy` 非空时给资产 install 与 Agent 的 `docker exec` 注入 `HTTPS_PROXY`、`HTTP_PROXY` 与 `NO_PROXY`；有 token 时把地址组合成 `http://<token>:x@<proxy-host>:<port>`（token 只含 `[A-Za-z0-9._-]`，无需转义；密码位必须非空，Squid 对空密码直接返回 407，helper 忽略其值），无 token 时沿用不带凭据的地址（私网监听）。未配置时命令参数与直连行为不变。`NO_PROXY` 从 payload 派生平台回调/模型网关主机与 OSS 资产包主机，并固定包含 `localhost`、`127.0.0.1`、`::1`、npm 镜像 `registry.npmmirror.com` 与其 tarball CDN `cdn.npmmirror.com`、默认源 `registry.npmjs.org`；`REAL_TASK_ASSET_NPM_REGISTRY` 的 registry 主机及其已知 tarball CDN 主机也加入 `NO_PROXY`，302 后的下载保持直连。

代理只放行 GitHub：设置代理 env 后，非白名单外部请求会被 Squid 直接拒绝（`http_access deny all`），不会回退直连；因此只有确实需要 GitHub 的评测才应配置 `RUNNER_EGRESS_PROXY`，不需要时保持为空、完全不注入。白名单在 `deploy/proxy/squid.conf`：只允许 `.github.com` 与 `.githubusercontent.com` 两个通配（分别覆盖 github.com 及其子域、全部 GitHub 资产域名）的 443 端口，允许/拒绝都写入访问日志。改白名单或 CIDR 后重建 `proxy` 服务。该代理与 image-prep 同机同出口且不做缓存，Docker registry 的 CONNECT 会被拒绝；镜像拉取不走此代理，放开域名也不能增加拉取带宽。

验证命令（token 取一次真实 payload 的 `egress_token`，或按 v1 格式自签一个过期/错 scope 的 token）：

```sh
curl -x http://<token>:x@<proxy-host>:3129 https://api.github.com/rate_limit
curl -x http://<expired-token>:x@<proxy-host>:3129 https://api.github.com/rate_limit
curl -x http://<token>:x@<proxy-host>:3129 https://registry.npmmirror.com/
docker compose -f deploy/docker-compose.prod.yml logs --tail=100 proxy
```

第一条应返回 GitHub 响应，第二条（过期或伪造 token）应返回 407 认证失败，第三条（非白名单域名）应被拒绝，第四条显示允许/拒绝记录；私网路径把地址换成 `http://<proxy-host>:3128` 且不带 token。

## Agent 资产快照

`/assets` 管理 GitHub 资产源：解析 Ref、识别 Skill（`SKILL.md` 目录）、Command 与 Subagent，并把选中资产冻结为不可变 OSS 包，记录 commit、tree digest、文件摘要与清单。评测引用冻结快照，无资产源则用内置能力；Runner 在隔离 HOME 中映射到 `.claude/`，不重新拉取分支，也不加载仓库或宿主其他资产。Git 令牌加密保存，页面只显示掩码。

CLI 生成型资产源在快照里冻结 install/init 命令。冻结快照时，平台从 install 命令里的归档 URL 自动下载 CLI 制品、按 sha256 镜像到私有 OSS（`runtime-artifacts/<sha256>/<文件名>`），并把制品描述符一起冻结进快照；安装任务只下发该快照制品的内网 presigned URL 和外网回退，新增资产源不需要修改平台级清单或 GitHub Secret。Runner 对可能使用制品的 install 任务校验 sha256 并以只读卷挂载该目录：命令引用 `$ASSET_ARTIFACT_DIR` 时直接使用挂载，仍指向同名 tarball URL 的旧命令会被改写为先取挂载，缓存缺失或下载失败时回退原 URL。install 阶段注入 npm 镜像（默认 `https://registry.npmmirror.com`）与快速失败参数，在容器内做 3 次有界重试（5s/15s 退避、每次 180 秒上限，仅 503、连接中断、空闲超时、DNS 与 docker 客户端超时），超时先清理残留 npm/curl；每次尝试记录 `attempt/transient/code/summary`（npm error code、HTTP 状态或 spawn 错误码），耗尽后任一次瞬态即按瞬态归类为 `asset_source_install_transient` 或 `asset_runtime_setup_transient`，确定性仍立即失败；失败详情、控制台与 HE 上报读同一份 `failure` 记录。资产源页面展示自动缓存状态与命中说明，case trace 记录 `asset_artifacts_ready`、制品来源与命令改写结果。`RUNTIME_ARTIFACTS` 仅作为旧快照兜底或部署期可选预热，不再是新资产源的前置配置。

## 轨迹采集

Runner 归档会话、元数据与诊断，失败保留；清单记录路径、digest、size、版本与平台对象键。回调写 `trace_file(pending)`；Worker 以 owner 租约领取并校验原件，解析后写 `trace_session`/`trace_span`；`native_session_key` 区分共享 `sessionId`，元数据只留原件行。Claude Code 2.1.278 使用显式版本化 parser：主文件 Agent `tool_use.id`、`toolUseResult.agentId` 与子文件 `.meta.json` 的 `toolUseId` 必须一致才建立父子关系，`parentUuid` 只建 span 层级，同 `sessionId` 或时间相邻不建树；消息按 `message.id` 去重，最终用量取消息快照，成本取 `cost-state`，缺失子文件或元数据进入 degraded/unlinked，孤立 span 保留为 root fragment，大内容只存脱敏截断预览与对象引用。坏行降级，单文件失败隔离。幂等键 `(attempt, sha256, parser_version)`：重复不新增，升级单事务换树，失败保留旧树，单文件修复遇新版本也原子重放整 attempt；回收后旧 Worker 不能续租或完成。`trace_status` 按 failed > incomplete > degraded > ready 聚合，旧 attempt 不覆盖最新；发布时锁 case 行并重读 `trace_file`，inflight 不发布终态，由收尾 Worker 写去重 `trace.ingestion.updated`；Worker SQL 过滤后回填缺 `trace_file` 的 attempt。导入不改评分/终态。控制面按 attempt 提供会话树、span 游标分页、节点详情与大内容地址；tenant、project、case run、attempt 与 session/span 逐层校验，切换 attempt 不会复用旧标识。前端轨迹页把 run、case、attempt、session 与 span 保存到 URL，顶部两行显示 `attemptId:` 与主 Agent 根会话 `sessionId:`（空态 `—`、悬停说明、长值截断），按证据呈现 tree/waterfall/inspector，游标去重；时钟不可比回退 ordinal，unlinked、degraded、failed、root fragment 独立标示，大内容和 raw 仅在用户触发后签发地址。只读成员看不到完整 thinking 与敏感属性，原始文件和大内容地址仅管理员可签发并写审计。`eval-shard` 的手动 `trace-e2e` 模式在固定 Linux Runner 上使用真实 Claude Code 2.1.278、确定性 Anthropic-compatible 测试网关、隔离 PostgreSQL 和真实 OSS 对象，验证重试 attempt 隔离、重复回调、parser 重放、降级、raw 下载与审计；常规 PR CI 不执行该外部作业。

## 用例明细

评测详情「用例明细」按 latest attempt 返回主 Agent 原生 session id（根会话 `parent_session_id=null`，与失败上报同一取数规则：非 unlinked、ordinal 最小）；无轨迹或未解析时为空，前端显示 `—`。列表按页批量查询，筛选、分页与轨迹入口不变；上报侧受 HE `sessionId` 1..36 约束，超长回退 attempt id。

## 数据集导入

`/datasets/import` 用三步向导导入数据集：选择适配器并上传 JSON/JSONL 源文件（≤1 GB，拖放），版本标签与数据提交号随文件一起提交；控制面把文件暂存在临时目录，再由带超时与地址空间上限的隔离子进程流式解析、校验并写入持久化报告（识别用例数、字段完整率、逐项错误、重复 case_key）；用户确认后才以单事务生成不可变版本与用例，失败或取消不会留下半成品版本。暂存文件在版本生成、校验失败或取消后删除；进程中断的导入由 Worker 按心跳窗口标记失败，向导不会一直等待。

## 自进化上报

发起评测可配置上报目标（workspace URL、ID 与 `whk_` 令牌，Fernet 密文存储、不回显）。结果不可变后（`succeeded` 非 resolved，或 `failed`/`timeout` 重试耗尽）逐条冻结 outbox，run 终态批量兜底，按阶梯退避上报；凭据/预算/契约错误终态失败。claude-code 另附短时 HMAC 签名会话包：原生根 id 入口、平台会话 id 下钻、返回 NDJSON 轨迹，超限 413；无原生主会话时回退 attempt id 且不带 `sessionSource`，无轨迹则提前入队跳过，配置缺失只降级为无会话链接。契约细节见设计 04 §8。

## 扩展位置

- 产品运行时落地后在本页补组成、数据流与外部依赖。
- 开发任务通过 `.agents/flow/` 推进，流程状态与改动 scope 以该目录为准。
- 平台专属校验在 `scripts/` 增加叶子并由 `run-gates` 组合，同时在 CI 接线。
- 文档量增长先调整层级和预算，再考虑站点投影。
