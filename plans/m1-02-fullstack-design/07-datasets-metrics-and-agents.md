# 07 · 数据集、指标与 Agent 适配

## 1. 数据集适配器契约

建议接口：

```python
class DatasetAdapter(Protocol):
    key: str
    adapter_version: str

    def validate_source(self, source: SourceConfig) -> ValidationResult: ...
    def iter_cases(self, source: SourceConfig, options: ImportOptions) -> Iterator[NormalizedCase]: ...
    def build_task(self, case: NormalizedCase, version: DatasetVersion) -> TaskBundle: ...
    def metric_keys(self) -> list[str]: ...
    def score_parser(self) -> ScoreParser: ...
```

导入使用流式/批式写入，不把 500 个或更大数据集全部放内存。每个 case 先通过标准字段与适配器 schema 双重校验，再生成不可变任务包。导入 worker 可重入：同一来源/修订/适配器版本和配置 digest 重复执行时复用或安全重建未完成版本，不重复生成正式版本。

### 1.1 SWE-bench 标准映射

| 上游字段 | 平台字段/任务包 | 说明 |
|---|---|---|
| `instance_id` | `dataset_case.case_key` | 版本内唯一 |
| `repo`、`base_commit` | 标准字段 + `task.toml` | 固定代码基线 |
| `problem_statement` | `instruction.md` | Agent 可见题面 |
| `patch` | OSS reference patch | 仅参考/自检，Agent 不可见 |
| `test_patch` | OSS test patch / 评分准备 | Agent 执行阶段不可读 |
| `FAIL_TO_PASS`、`PASS_TO_PASS` | expected metrics + score config | 评分输入与结果解释 |
| 其他字段 | `extra_json` | 保留但不参与核心关联 |

任务包分“Agent 可见”和“评分专用”两类权限，不能因为同一 OSS manifest 就把参考答案和测试补丁暴露给 Agent。

## 1.1 运行时镜像解析（M8-25）

公开 SWE-bench 数据集不携带 `environment_image`；评测 harness 按 instance 与架构派生镜像名，例如
`swebench/sweb.eval.x86_64.astropy_1776_astropy-12907:latest`。平台在导入时为每个 case 解析并固化
`dataset_case.environment_image`，允许记录中的 `docker_image` / `image_name` 覆盖；`dataset_version.environment_image`
只作为单镜像数据集的兼容回退。导入校验按 `DATASET_IMAGE_REGISTRIES` 的顺序探测公开 registry；全部源
不可用（404/401/超时）时返回 `dataset_image_unavailable`，在写入任何版本前阻断。提交阶段再次拒绝
`image_check.status=blocked` 的导入，避免校验后源状态变化造成半可用版本。Runner 的 case task 接收
per-case 镜像，版本级镜像仅在 case 未携带镜像时回退。

## 1.2 公开镜像源的默认与覆盖（M8-26）

部署默认源由 GitHub Secrets 的 `DATASET_IMAGE_REGISTRIES` 提供，deploy workflow 经
`deploy/write-managed-env.sh` 写入后端 `.env`，compose 的 api/worker 注入同名变量。管理员可在
`/settings/dataset-images` 调整当前环境的覆盖；覆盖持久化到 `dataset_image_sources_setting.sources_json`
（有序、含 enabled），探测时优先使用覆盖，删除覆盖后回退部署默认。上传 worker 与 legacy 导入都读取
同一生效列表，保存后下一次校验生效，不需要重启。

## 1.3 发起评测的最大轮次（M8-31）

评测向导 Step 3 可选配置 `max_turns`；留空按 200，范围 1–1000。该值随评测快照冻结到
`eval_run.max_turns`，创建/准备 API 校验并透传，shard manifest 携带它，Runner 用它覆盖
`REAL_TASK_MAX_TURNS` 默认值。轮次语义是模型响应（assistant turn / API round-trip），一个 turn
可以包含多个工具调用；它不是工具调用次数，也不是用户消息数。旧评测行没有值时读取为 200。

## 1.4 Agent 超时：数据集默认 + 评测覆盖（M8-32）

数据集版本保存 `agent_timeout_seconds`（默认 1800s = 30 分钟，范围 60–86400s = 1–1440 分钟），
导入时固化。发起评测可传可选的 `agent_timeout_seconds` 覆盖；生效值 = 评测覆盖 > 数据集版本默认 >
平台兜底 1800s，并冻结到 `eval_run.agent_timeout_seconds`。shard manifest / task payload 携带该值，
Runner 用它设置 Agent wall-clock 超时；`REAL_TASK_TIMEOUT_MS` 仅保留为运维逃生阀。超时与
`max_turns` 是两个独立闸门：一个是墙钟时间，一个是模型响应轮次。

## 1.5 运行时镜像源解析与回退（M8-33）

导入校验使用的公开源（m8-25/26）在评测运行时也应生效：shard manifest/task payload 冻结当前生效的
`image_sources`（DB 覆盖 > `DATASET_IMAGE_REGISTRIES`，仅 enabled），Runner 对每个 case image 先检查本地缓存，
未命中则按源顺序构造 registry/prefix 镜像引用并 `docker pull`；镜像不存在、连接/首字节超时或下载超过单源预算时
继续下一个源，全部失败才以 `image_unavailable` 终止。最终使用的源和尝试链写入 trace/诊断，便于定位
“导入校验成功但运行时拉不到”的问题。公开源不涉及私有 registry 认证。

## 1.7 运行时镜像 tar 预检与自动补齐（#290）

准备阶段按 case `environment_image` → 版本级 `environment_image` → adapter 派生（SWE-bench instance 命名）解析本次用例的镜像并去重，冻结进快照 `image_refs`，逐个 HEAD 由镜像引用确定性派生的 OSS tar；响应返回逐镜像 `image_readiness`，缺失项由 prepare（以及确认页 ensure、create 复查）幂等入队，不阻塞快照创建。`image-prep` profile 内的 Worker 领取 `dataset_image_artifact` 租约后按生效公开源顺序 pull，成功后 tag 到规范引用，`docker save` 以 gzip 级别 1 流式写入临时 tar，presign PUT 上传并用 HEAD 校验大小，然后删除本地镜像与临时 tar 并写回 `local_cleanup`。准备使用独立 Docker-in-Docker（不挂宿主 socket，数据根与工作目录都在数据盘），进入前检查数据盘至少 8GB 可用，同一时刻只处理一个镜像；Runner 侧 tar 优先与公开源回退路径不变。

## 2. 五文件任务包与 OSS 布局

架构固定任务包为 `task.toml`、`instruction.md`、`environment/Dockerfile`、`tests/test.sh`、`solution/solve.sh`。建议 manifest 另存于版本级索引，记录每个文件 digest、评分镜像 digest、可见性和运行时约束。

```text
oss://eval-artifacts/
  datasets/{dataset_id}/{version_id}/
    source-manifest.json
    cases/{case_key}/
      task.toml
      instruction.md
      environment/Dockerfile
      tests/test.sh
      solution/solve.sh
      manifest.json
  evals/{eval_run_id}/
    assets/{snapshot_id}/bundle.tar.zst
    attempts/{attempt_id}/raw/...
    attempts/{attempt_id}/score/...
    attempts/{attempt_id}/artifacts/...
```

`solution/solve.sh` 只在任务包自检中使用；正式评测任务视图应生成不包含 solution 和评分私密文件的 Agent 包。Runner 的评分阶段再使用独立权限读取测试材料。

## 3. 指标与结果扩展

### 3.1 三层模型

```text
MetricDefinition（名称、版本、口径、展示、聚合器）
  → CaseMetricSnapshot（每 attempt 原始指标 + 解析器版本）
  → EvalMetricResult（选中用例集合上的聚合值、分母、是否最终）
```

新增数据集时注册一组指标；新增同族版本只关联既有定义。新增简单指标可组合 `ratio/sum/mean/percentile/histogram` 白名单，复杂评分逻辑新增聚合器实现并随平台版本发布，不能在 DB 中保存并执行任意 Python。

### 3.2 SWE-bench 官方口径与通用指标配置

SWE-bench 官方 `make_run_report` 输出 `total/submitted/completed/resolved/unresolved/error/empty_patch` 等集合和计数。官方文档明确：`resolved + unresolved` 是实际完成评分的数量；`error` 表示没有可用结果，常见原因包括补丁无法应用、容器未启动和超时；基础设施失败分类是附加信息，不从总数中扣除。榜单展示的是解决的任务实例百分比。

因此平台主指标固定为：

```text
% Resolved = resolved_instances / total_instances
```

其中 `total_instances` 是本次选中的全部数据集用例；错误、空补丁、未完成和未解决都不能从分母剔除。运行快照也使用同一分母，只标记 `is_final=false`，不在运行中偷偷换公式。另设 `resolved_rate_scored = resolved / (resolved + unresolved)` 作为辅助诊断指标，但不能取代榜单可比的主指标。

`resolved_rate_scored` 的语义必须写清楚：基础设施失败如果仍然产出了 `resolved=false` 的评分报告，会被解析成 `unresolved` 并进入它的分母，所以它不等于“剔除基础设施失败”的口径。为回答“只看真实执行的用例”，平台另设 `resolved_rate_valid = valid_resolved / execution_succeeded`，其中 `execution_succeeded` 是 `execution_status=succeeded` 的用例数，`valid_resolved` 是执行成功且结果为 resolved 的用例数。官方 `resolved_rate` 保持历史含义，valid 口径只作辅助比较；同时暴露 `execution_failure_rate` 供消费方先做有效性门禁。详情页 `progress.resolve_rate` 必须与列表/指标卡一致，使用 `resolved / (resolved + unresolved)`，不能再把已经计入 unresolved 的 failed 用例重复加入分母。

其他数据集通过 MetricDefinition 配置复用机制：

```json
{
  "metric_key": "resolved_rate",
  "aggregator_key": "ratio",
  "numerator": {"case_result": "resolved"},
  "denominator": {"case_set": "selected_total"},
  "display_kind": "percentage",
  "version": 1
}
```

分子和分母只能引用注册的用例结果集合，例如 `selected_total/submitted/graded/resolved/execution_failed/execution_succeeded`，不能填写任意 SQL。新数据集可选择 `selected_total`（全量）、`graded`（已评分）、`submitted`（已提交）或 `execution_succeeded`（执行成功）作为分母，并将选择与公式说明冻结到 eval_run。

| metric_key | 口径 | 展示 |
|---|---|---|
| `resolved_count` | 最终有效 attempt 中 resolved 的逻辑用例数 | 数值卡 |
| `resolved_rate` | resolved / selected_total，对齐 SWE-bench 主口径 | 主结果卡 |
| `resolved_rate_scored` | resolved / graded；基础设施失败若被记为 unresolved 仍进入分母，无已评分用例时为 N/A | 辅助诊断卡 |
| `resolved_rate_valid` | valid_resolved / execution_succeeded，剔除安装失败、超时、崩溃等基础设施失败 | 辅助比较卡 |
| `execution_failure_rate` | 最终执行失败/超时/取消数 / selected_total | 质量告警 |
| `total_tokens` | 所有 attempt 的 input+output 合计（排除 AGENT 汇总 span） | 总 Token 卡 |
| `tokens_per_case` | 所有 attempt token 总投入 / 有轨迹的用例数 | 平均 Token 卡 |
| `total_cost_usd` | 所有 attempt 的 trace 成本合计（USD） | 累计成本卡 |
| `cost_per_case` | 所有 attempt 成本 / 有轨迹的用例数（USD） | 平均成本卡 |
| `duration_percentiles` | 逻辑用例最新有效 attempt 的 p50/p95 | 分布图 |

主结果同时展示全量解决率与执行失败率。Token/成本明确区分“所有 attempt 总投入”和“最新有效 attempt 结果”，默认成本使用所有 attempt。

### 3.2.1 用例集与数据集级 Token 统计（M8-53）

- 数据源是归一化轨迹（`trace_span`），不是 runner 完成回调。Claude Code 的 `AGENT` 根 span 保存会话汇总，`LLM` span 保存逐条消息 usage；token 求和必须排除 `AGENT`，否则重复计数。成本只落在 `AGENT` span，按全部 span 求和。
- 用例行聚合该用例**所有 attempt**（重试也是真实消耗），run/dataset 汇总等于可见用例行之和；平均值按有已解析轨迹的用例数 `cases_with_tokens`。
- 成本来自 Claude Code `cost-state.totalCostUSD`，API 字段名 `cost_usd`，UI 标注 USD；不混入平台 CNY 预算。
- Cache 输入来自 `LLM` span 属性 `gen_ai.usage.cache_read_input_tokens` / `cache_creation_input_tokens`（`trace_span.attributes_json`），同样排除 `AGENT`。聚合查询用同一 SQLAlchemy JSON 取值表达式，SQLite 编译为 `json_extract`、PostgreSQL 编译为 `->>`，测试与生产共用一套代码。
- 口径拆分：`input_tokens` 保持 #332 的非缓存输入语义；新增 `cache_read_tokens`、`cache_creation_tokens`、`cache_input_tokens`、`total_tokens_with_cache`。用户可见总 Token = 非缓存输入 + cache 输入 + 输出，cache 不混入非缓存输入；`total_tokens` 仍是非缓存输入 + 输出，向后兼容。
- 用例 `/cases` 的 `metrics`、run/detail `/results` 与 `/evaluations/{id}` 的 `token_summary`、数据集 `token_stats`、轨迹 `stats`/每个 session 都返回上述字段；`/cases` 支持 `sort=total_tokens_with_cache`，`/dataset-versions/{id}/cases` 额外返回 `token_avg_with_cache`。
- 数据集级：`GET /datasets`、`GET /datasets/{id}` 返回 `token_stats`（累计 / 平均 / 评测数 / 有轨迹覆盖率），`GET /dataset-versions/{id}/cases` 返回 `token_avg`、`token_avg_with_cache` 与 `token_run_count`，跨该数据集全部版本与 run。累计卡片明确显示 `eval_count_with_tokens / eval_count`，缺失轨迹的评测不计入平均，也不冒充 0。
- 既有 run 的 `/results` 直接按 trace 计算 token 指标，不依赖新增 `MetricResult` 行；既有数据版本若要让“指标口径”列出新指标，需要重新导入或做一次管理员 backfill（本 issue 不做数据迁移）。

### 3.2.2 测试级完整打点

SWE-bench 官方 `get_eval_tests_report` 已能生成 F2P/P2P 的 success/failure 测试清单，`include_tests_status` 可把 `tests_status` 写入每实例报告；`test_output.txt` 保存完整测试输出。平台必须保留这些信息，而不是只存最终布尔值 resolved。

```text
eval_case_attempt
  ├─ test_case_result：suite/test_name/native_status/outcome/duration
  │                   group=F2P/P2P/...，expected，failure_message
  ├─ score_artifact：report.json、test_output.txt、run_instance.log
  └─ log_range：失败堆栈/标准输出在 OSS 原始日志中的字节或行范围
```

- F2P 全部通过且 P2P 未发生回归，才映射为 resolved；官方 PARTIAL/NO 也保留为原生状态。
- 未出现在解析状态表中的测试不能一律伪造为通过；沿用当前官方评分器语义时，记录 `inferred_by_scorer=true` 和评分器版本。
- 测试未运行、解析为空、测试命令退出非零、F2P skip、P2P skip 等按官方版本分别处理，不能仅根据日志中出现 PASSED 就判 resolved。
- 每个失败测试可打开失败摘要和完整日志；原始 patch、test patch、eval.sh 与测试输出按权限分级。
- 新数据集适配器复用同一 `test_case_result` 契约；没有测试概念的数据集可映射为检查项/评分项，但不得丢弃原生明细。
### 3.3 结果快照

运行中每次有效状态变更可节流重算，写 `is_final=false`；终态事务写 `is_final=true`。最终结果一旦生成不可随 dataset 当前指标配置变化。需要修正算法时创建新 metric version 并显式“重算”，保留原结果与重算审计。

## 4. Runtime 适配器

```python
class RuntimeAdapter(Protocol):
    runtime_key: str
    runtime_version: str
    adapter_version: str

    def validate_assets(self, assets: AssetSnapshot) -> list[Issue]: ...
    def materialize_assets(self, assets: AssetSnapshot, workspace: Path) -> None: ...
    def command(self, task: RuntimeTask) -> CommandSpec: ...
    def consume_stream(self, stream: ByteStream) -> Iterator[LiveEvent]: ...
    def discover_trace_files(self, runtime_home: Path) -> list[TraceFile]: ...
    def trace_parser(self) -> TraceParser: ...
```

适配器版本必须和 Runtime 版本一起冻结。启动命令模板是平台审核代码，不接受用户在 UI 注入任意 shell；模型名、路径等参数通过结构化变量绑定。

### 4.1 资产映射

| 资产 | Claude Code | Codex/OpenCode/pi | 约束 |
|---|---|---|---|
| Skill | `.claude/skills/` | 按各 Runtime 当前约定映射，架构目标为 `.agents/` | 以 SKILL.md 目录为单位，固定版本 fixture 验证 |
| Command | `.claude/commands/` 或原生插件机制 | 按 Runtime 原生格式生成/安装 | OpenSpec 生成型命令需声明前置 |
| Subagent | `.claude/agents/` | 按 Runtime 能力映射 | 不支持时必须提示能力降级，不静默忽略 |

Claude Code 官方 headless 文档指出 `--bare` 会跳过 Skills、Commands、Subagents 等自动发现。因此评测需要这些资产时不能简单加 `--bare`；应使用隔离的 Runtime HOME、明确的工作目录与允许清单来控制加载面，并用测试确认只加载快照资产。

## 5. 启动前一致性检查

```text
Dataset version ready
+ Runtime supports dataset environment
+ Asset snapshot resolved and compatible with Runtime
+ Runtime prerequisites declared and allowed
+ Model endpoint/credential usable and model name allowed
+ Resource pool connection/provider compatible
+ Runner labels match environment and sandbox
+ Scoring image digest available
+ Metric definitions registered
= preparation ready
```

容量不足只产生排队警告，不一定阻塞创建；凭据失效、Ref 未解析、资产不兼容、评分镜像缺失和连接能力不匹配必须阻塞。

## 6. 扩展测试包

每个新适配器至少提交：

- 最小合法来源、非法字段、部分失败和大批量 fixture；
- 一个任务包 golden manifest 与可见性测试；
- 一份评分报告正例/负例和指标 golden；
- Runtime 资产映射的临时目录快照测试；
- 一份主 Agent + 子 Agent 原生轨迹 fixture 和归一化 golden；
- 同输入重复导入、解析器重放和旧版本兼容测试。

## 1.6 retry 与首次 manifest 的一致性（M8-36）

首次、retry、resume 的 shard manifest 必须由同一字段集合构建，至少同时携带 `image_sources`、`max_turns`、
`agent_timeout_seconds`。retry 不得丢源，否则会静默回退 Docker Hub。镜像/容器失败时 Runner 必须先发
`/failed` 回调再退出，平台应立即标 failed，而不是等 heartbeat timeout。
