import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Alert,
  App as AntApp,
  Button,
  Card,
  Drawer,
  InputNumber,
  Modal,
  Segmented,
  Select,
  Skeleton,
  Space,
  Table,
  Tabs,
  Tag,
  Timeline,
  Tooltip,
  Typography,
} from "antd";
import type { TableColumnsType } from "antd";
import {
  useNavigate,
  useParams,
  useSearchParams,
  type NavigateFunction,
} from "react-router-dom";
import {
  TERMINAL_EVAL_STATUSES,
  cancelEvaluation,
  fetchCaseTests,
  fetchEvaluationComparison,
  fetchEvaluationDetail,
  fetchEvaluationEvents,
  fetchEvaluationResults,
  resumeEvaluationBudget,
  type BaselineComparison,
  type CaseTestResult,
  type ConfigurationDifference,
  type EvaluationDetail,
  type EvaluationEvent,
  type EvaluationShard,
  type EvalTokenSummary,
  type MetricDelta,
  type MetricResult,
} from "../api/evaluations";
import { fetchEvalTemplate, type EvalTemplate } from "../api/evalTemplates";
import {
  EMPTY_CASE_COUNTS,
  fetchEvaluationCase,
  fetchEvaluationCases,
  fetchEvaluationConfig,
  retryEvaluationCase,
  retryFailedEvaluationCases,
  type CaseTestSummary,
  type EvalCaseCounts,
  type EvalCaseDetail,
  type EvalCaseRow,
  type EvalConfigSnapshot,
} from "../api/evalWorkbench";
import { useEvalEvents, mergeEvents, type EvalEventsState } from "../api/useEvalEvents";
import { CaseBrowser } from "../components/CaseBrowser";
import { EmptyState } from "../components/EmptyState";
import { Icon } from "../components/Icon";
import { PageHeading } from "../components/PageHeading";
import { QueryError } from "../components/QueryError";
import { StatusCard } from "../components/StatusCard";
import { TemplateLaunchModal } from "../components/TemplateLaunchModal";
import { TokenComposition } from "../components/TokenComposition";
import {
  EVENT_TYPE_LABELS,
  eventSummary,
  recentTimeline,
} from "../features/evaluations/eventTimeline";
import { copyText } from "../utils/clipboard";
import { EVAL_STATUS_META } from "../utils/evalStatus";
import { rateLabel } from "../utils/evaluationDisplay";
import { FAILURE_LABELS, failureLabel, failureView } from "../utils/failure";
import { formatMoney, formatUsd } from "../utils/money";
import { formatTokenAmount, formatTokenOrZero, readTokenNumber } from "../utils/tokens";

const TAB_KEYS = ["overview", "cases", "results", "config", "events"] as const;
type TabKey = (typeof TAB_KEYS)[number];

const CASE_STATUS_OPTIONS = [
  { value: "all", label: "全部" },
  { value: "resolved", label: "已解决" },
  { value: "unresolved", label: "未解决" },
  { value: "running", label: "运行中" },
  { value: "failed", label: "失败" },
  { value: "queued", label: "排队" },
] as const;

const EXECUTION_OPTIONS = [
  { value: "queued", label: "排队" },
  { value: "running", label: "运行中" },
  { value: "succeeded", label: "成功" },
  { value: "failed", label: "失败" },
  { value: "timeout", label: "超时" },
  { value: "cancelled", label: "已取消" },
];

const RESULT_OPTIONS = [
  { value: "resolved", label: "已解决" },
  { value: "unresolved", label: "未解决" },
  { value: "not_scored", label: "未评分" },
];

const TRACE_OPTIONS = [
  { value: "pending", label: "待处理" },
  { value: "ready", label: "可用" },
  { value: "incomplete", label: "采集不完整" },
  { value: "degraded", label: "已降级" },
  { value: "failed", label: "失败" },
  { value: "unlinked", label: "未关联" },
];

const runStatusMeta = EVAL_STATUS_META;

const executionStatusMeta: Record<string, { label: string; color: string }> = {
  queued: { label: "排队", color: "default" },
  running: { label: "运行中", color: "processing" },
  succeeded: { label: "成功", color: "success" },
  failed: { label: "失败", color: "error" },
  timeout: { label: "超时", color: "warning" },
  cancelled: { label: "已取消", color: "default" },
};

const resultStatusMeta: Record<string, { label: string; color: string }> = {
  resolved: { label: "已解决", color: "success" },
  unresolved: { label: "未解决", color: "warning" },
  not_scored: { label: "未评分", color: "default" },
};

const traceStatusMeta: Record<string, { label: string; color: string }> = {
  pending: { label: "待处理", color: "default" },
  ready: { label: "可用", color: "success" },
  incomplete: { label: "采集不完整", color: "warning" },
  degraded: { label: "已降级", color: "warning" },
  failed: { label: "解析失败", color: "error" },
  unlinked: { label: "未关联", color: "warning" },
};

const attemptStatusMeta: Record<string, { label: string; color: string }> = {
  pending: { label: "排队", color: "default" },
  dispatching: { label: "派发中", color: "processing" },
  queued: { label: "已排队", color: "default" },
  leased: { label: "已租用", color: "processing" },
  running: { label: "运行中", color: "processing" },
  scoring: { label: "评分中", color: "processing" },
  uploading: { label: "上传中", color: "processing" },
  succeeded: { label: "成功", color: "success" },
  failed: { label: "失败", color: "error" },
  timeout: { label: "超时", color: "warning" },
  cancelled: { label: "已取消", color: "default" },
  artifact_missing: { label: "产物缺失", color: "error" },
  dispatch_failed: { label: "派发失败", color: "error" },
};

const retryBlockedLabels: Record<string, string> = {
  run_not_running: "评测不在运行中，不能重试用例",
  case_not_failed: "只有失败或超时的用例可以重试",
  attempts_exhausted: "已达到 attempt 上限，没有剩余预算可手动重试；如需继续请重新发起评测",
  attempt_missing: "该用例没有可追溯的 attempt",
  attempt_active: "该用例仍有进行中的 attempt",
};

function statusTag(
  status: string,
  meta: Record<string, { label: string; color: string }>,
) {
  const entry = meta[status] ?? { label: status, color: "default" };
  return <Tag color={entry.color}>{entry.label}</Tag>;
}

function formatDuration(ms: number | null | undefined): string {
  if (ms === null || ms === undefined) return "—";
  if (ms < 1000) return `${ms} ms`;
  const seconds = ms / 1000;
  if (seconds < 60) return `${seconds.toFixed(1)} s`;
  return `${Math.floor(seconds / 60)}m ${Math.round(seconds % 60)}s`;
}

function formatTime(value: string | null | undefined): string {
  if (!value) return "—";
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return value;
  return parsed.toLocaleString("zh-CN", { hour12: false });
}

function shortDigest(value: string | null | undefined): string {
  if (!value) return "—";
  return value.replace(/^sha256:/, "").slice(0, 12);
}

function formatSeconds(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined) return "—";
  if (seconds < 60) return `${seconds} 秒`;
  return `${Math.round(seconds / 60)} 分钟`;
}

function formatMetricDisplay(
  kind: string,
  value: unknown,
  unit: string | null | undefined,
): string {
  if (value === null || value === undefined) return "N/A";
  const unitKey = (unit ?? "").trim().toLowerCase();
  const isTokenMetric = kind === "tokens" || (kind === "number" && unitKey === "tokens");
  const isUsdMetric = kind === "usd" || (kind === "number" && unitKey === "usd");
  if (isTokenMetric) {
    const tokens = readTokenNumber(value);
    if (tokens !== null) return formatTokenAmount(tokens);
  }
  if (isUsdMetric) {
    const amount = readTokenNumber(value);
    if (amount !== null) return formatUsd(amount);
  }
  if (kind === "percentage" && typeof value === "number") {
    return `${(value * 100).toFixed(1)}%`;
  }
  if (kind === "number" && typeof value === "number") {
    return value.toFixed(2).replace(/\.00$/, "");
  }
  if (kind === "ms" && typeof value === "number") {
    return formatDuration(value);
  }
  if (kind === "cny" && typeof value === "number") {
    return formatMoney(value);
  }
  if (kind === "histogram" && typeof value === "object" && !Array.isArray(value)) {
    const entries = Object.entries(value as Record<string, unknown>);
    if (!entries.length) return "—";
    return entries
      .map(([key, item]) => {
        if (typeof item !== "number") return `${key} ${String(item)}`;
        const isDuration = unit === "ms" || (unit == null && (key === "p50" || key === "p95"));
        return `${key} ${isDuration ? formatDuration(item) : `${item}${unit ? ` ${unit}` : ""}`}`;
      })
      .join(" · ");
  }
  if (typeof value === "object") return JSON.stringify(value);
  return unit ? `${String(value)} ${unit}` : String(value);
}

function formatMetricValue(metric: MetricResult): string {
  return formatMetricDisplay(metric.display_kind, metric.value, metric.unit);
}

/** Numerator/denominator line keeps token and USD counters in the same unit. */
function formatMetricCounter(metric: MetricResult, value: string | null): string {
  if (value === null || value === "") return "—";
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return value;
  const unitKey = (metric.unit ?? "").trim().toLowerCase();
  if (metric.display_kind === "tokens" || (metric.display_kind === "number" && unitKey === "tokens")) {
    return formatTokenAmount(numeric);
  }
  if (metric.display_kind === "usd" || (metric.display_kind === "number" && unitKey === "usd")) {
    return formatUsd(numeric);
  }
  return formatDecimal(value);
}

function formatDecimal(value: string | number | null | undefined): string {
  if (value === null || value === undefined || value === "") return "—";
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return String(value);
  return Number.isInteger(parsed) ? String(parsed) : parsed.toFixed(2).replace(/0+$/, "").replace(/\.$/, "");
}

const denominatorPolicyLabels: Record<string, string> = {
  completed_cases: "已完成用例",
  all_cases: "全部用例",
  scored_cases: "已评分用例",
  terminal_cases: "终态用例",
  executed: "已执行用例",
  cases_with_tokens: "有轨迹的用例",
  selected_total: "全部选中用例",
  graded: "已评分用例",
  execution_succeeded: "执行成功用例",
};

// #456: dataset versions imported before the metric-config change have a
// null denominator_policy on their frozen MetricDefinition. Keep the card
// label honest without a data migration.
const denominatorPolicyFallbacks: Record<string, string> = {
  resolved_rate: "selected_total",
  resolved_rate_valid: "execution_succeeded",
  resolved_rate_scored: "graded",
  execution_failure_rate: "selected_total",
};

const directionLabels: Record<string, string> = {
  higher_is_better: "越高越好",
  lower_is_better: "越低越好",
};

const displayKindLabels: Record<string, string> = {
  number: "数值",
  percentage: "百分比",
  ms: "耗时",
  cny: "人民币",
  usd: "美元",
  tokens: "Token",
  histogram: "直方图",
};

function denominatorPolicyLabel(
  value: string | null | undefined,
  metricKey?: string,
): string {
  const resolved = value ?? (metricKey ? denominatorPolicyFallbacks[metricKey] : undefined);
  if (!resolved) return "未声明";
  return denominatorPolicyLabels[resolved] ?? resolved;
}

function directionLabel(value: string): string {
  return directionLabels[value] ?? value;
}

const METRIC_CARD_PRIORITY: Record<string, number> = {
  resolved_rate: 0,
  resolved_rate_valid: 1,
  resolved_rate_scored: 2,
  resolved_count: 3,
  execution_failure_rate: 4,
  total_tokens_with_cache: 5,
  tokens_with_cache_per_case: 6,
  total_tokens: 5,
  tokens_per_case: 6,
  total_cost_usd: 7,
  cost_per_case_usd: 8,
  cost_per_case: 8,
  duration_percentiles: 9,
};

function metricCardPriority(key: string): number {
  return METRIC_CARD_PRIORITY[key] ?? 99;
}

function isKnownMetricKind(kind: string): boolean {
  return ["number", "percentage", "ms", "cny", "usd", "tokens", "histogram"].includes(
    kind,
  );
}

function SummaryList({ items }: { items: Array<[string, React.ReactNode]> }) {
  return (
    <div className="summary-list eval-summary-list">
      {items.map(([label, value]) => (
        <div className="summary-row" key={label}>
          <span className="summary-label">{label}</span>
          <span className="summary-value">{value === null || value === undefined || value === "" ? "—" : value}</span>
        </div>
      ))}
    </div>
  );
}

function StackedProgress({ counts, total }: { counts: EvalCaseCounts; total: number }) {
  const segments = [
    { key: "resolved", label: "已解决", tone: "success", value: counts.resolved },
    { key: "unresolved", label: "未解决", tone: "neutral", value: counts.unresolved },
    { key: "running", label: "运行中", tone: "running", value: counts.running },
    { key: "failed", label: "失败 / 超时", tone: "danger", value: counts.failed },
    { key: "queued", label: "排队", tone: "queued", value: counts.queued },
  ];
  const safeTotal = Math.max(1, total);
  return (
    <div className="stacked-progress">
      <div
        className="stacked-bar"
        role="img"
        aria-label={segments.map((segment) => `${segment.label} ${segment.value}`).join("，")}
      >
        {segments.map((segment) =>
          segment.value > 0 ? (
            <span
              key={segment.key}
              className={`stacked-segment ${segment.tone}`}
              style={{ width: `${(segment.value / safeTotal) * 100}%` }}
              title={`${segment.label} ${segment.value}`}
            />
          ) : null,
        )}
      </div>
      <div className="stacked-legend">
        {segments.map((segment) => (
          <span className="stacked-legend-item" key={segment.key}>
            <span className={`legend-swatch ${segment.tone}`} />
            {segment.label} <strong>{segment.value}</strong>
          </span>
        ))}
      </div>
    </div>
  );
}

function relativeSync(value: string | null): string {
  if (!value) return "";
  const parsed = new Date(value).getTime();
  if (Number.isNaN(parsed)) return "";
  const seconds = Math.max(0, Math.floor((Date.now() - parsed) / 1000));
  if (seconds < 60) return `${seconds} 秒前同步`;
  return `${Math.floor(seconds / 60)} 分钟前同步`;
}

function LiveBadge({
  state,
  terminal,
}: {
  state: EvalEventsState;
  terminal: boolean;
}) {
  const [, setTick] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => setTick((value) => value + 1), 5000);
    return () => clearInterval(timer);
  }, []);
  if (terminal) {
    return <span className="eval-live final"><Icon name="check" size={12} /> 事件流已结束</span>;
  }
  if (state.connected) {
    return (
      <span className="eval-live">
        <span className="status-dot pulse" /> 实时连接
        {state.lastSyncedAt ? ` · ${relativeSync(state.lastSyncedAt)}` : ""}
      </span>
    );
  }
  return <span className="eval-live idle">等待事件流连接…</span>;
}

function TestSummaryChips({ summary }: { summary: CaseTestSummary }) {
  const total = summary.passed + summary.failed + summary.skipped + summary.error;
  if (!total) return <span className="muted small">暂无测试打点</span>;
  return (
    <Space size={4} wrap>
      <Tag color="success">通过 {summary.passed}</Tag>
      {summary.failed ? <Tag color="error">失败 {summary.failed}</Tag> : null}
      {summary.skipped ? <Tag>跳过 {summary.skipped}</Tag> : null}
      {summary.error ? <Tag color="warning">错误 {summary.error}</Tag> : null}
      {summary.f2p_failed ? <Tag color="error">F2P 失败 {summary.f2p_failed}</Tag> : null}
      {summary.p2p_failed ? <Tag color="error">P2P 失败 {summary.p2p_failed}</Tag> : null}
    </Space>
  );
}

function attemptsSummary(attempts: EvalCaseDetail["attempts"], attemptNo: number | null) {
  return attempts.find((attempt) => attempt.attempt_no === attemptNo)?.test_summary ?? null;
}

/** Render one payload value without leaking `[object Object]` into the log. */
function payloadValue(value: unknown): string {
  if (value === null || value === undefined) return "—";
  if (typeof value === "object") {
    const record = value as Record<string, unknown>;
    if (typeof record.completed === "number" && typeof record.total === "number") {
      return `${record.completed}/${record.total}`;
    }
    return JSON.stringify(value);
  }
  return String(value);
}

export function EvalDetailPage() {
  const { message } = AntApp.useApp();
  const copySessionId = (value: string) => {
    void copyText(value)
      .then(() => message.success("已复制 session id"))
      .catch(() => message.error("复制失败，请手动选择"));
  };
  const { runId = "" } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const tabParam = searchParams.get("tab") ?? "overview";
  const tab: TabKey = (TAB_KEYS as readonly string[]).includes(tabParam)
    ? (tabParam as TabKey)
    : "overview";
  const status = searchParams.get("status") ?? "all";
  const q = searchParams.get("q") ?? "";
  const executionFilter = searchParams.get("execution_status") ?? "";
  const resultFilter = searchParams.get("result_status") ?? "";
  const traceFilter = searchParams.get("trace_status") ?? "";
  const sortParam = searchParams.get("sort") ?? "ordinal";
  const orderParam = searchParams.get("order") === "desc" ? "desc" : "asc";
  const page = Math.max(1, Number(searchParams.get("page") ?? "1") || 1);
  const pageSizeRaw = Number(searchParams.get("pageSize") ?? "20");
  const pageSize = [20, 50, 100].includes(pageSizeRaw) ? pageSizeRaw : 20;
  const selectedCaseId = searchParams.get("case");
  const attemptRaw = Number(searchParams.get("attempt") ?? "");
  const urlAttempt = Number.isFinite(attemptRaw) && attemptRaw > 0 ? attemptRaw : null;

  const [searchDraft, setSearchDraft] = useState(q);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [bulkRetryOpen, setBulkRetryOpen] = useState(false);
  const [resumeOpen, setResumeOpen] = useState(false);
  const [additionalBudget, setAdditionalBudget] = useState(10);
  const [compareOpen, setCompareOpen] = useState(false);
  const [baselineRunId, setBaselineRunId] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  // #467: reuse the template launch progress modal from the run detail's
  // "launched from template" banner.
  const [relaunchTemplate, setRelaunchTemplate] = useState<EvalTemplate | null>(
    null,
  );
  const [relaunchOpen, setRelaunchOpen] = useState(false);

  const updateParams = (patch: Record<string, string | null>) => {
    setSearchParams(
      (previous) => {
        const next = new URLSearchParams(previous);
        for (const [key, value] of Object.entries(patch)) {
          if (value === null || value === "") next.delete(key);
          else next.set(key, value);
        }
        return next;
      },
      { replace: true },
    );
  };

  const detail = useQuery({
    queryKey: ["evaluation", runId],
    queryFn: ({ signal }) => fetchEvaluationDetail(runId, signal),
    enabled: Boolean(runId),
    // The server-side progress snapshot (percent, resolve rate, ETA) and shard
    // reconciliation must stay fresh while the run is active.
    refetchInterval: (query) =>
      query.state.data && TERMINAL_EVAL_STATUSES.includes(query.state.data.status)
        ? false
        : 3000,
  });
  const results = useQuery({
    queryKey: ["evaluation", runId, "results"],
    queryFn: ({ signal }) => fetchEvaluationResults(runId, signal),
    enabled: Boolean(runId) && tab === "results",
  });
  const comparison = useQuery({
    queryKey: ["evaluation", runId, "comparison", baselineRunId],
    queryFn: ({ signal }) => fetchEvaluationComparison(runId, baselineRunId, signal),
    enabled: Boolean(runId) && (tab === "results" || compareOpen),
    retry: false,
  });
  const config = useQuery({
    queryKey: ["evaluation", runId, "config"],
    queryFn: ({ signal }) => fetchEvaluationConfig(runId, signal),
    enabled: Boolean(runId),
  });
  const cases = useQuery({
    queryKey: ["evaluation", runId, "cases", { status, q, executionFilter, resultFilter, traceFilter, sortParam, orderParam, page, pageSize }],
    queryFn: ({ signal }) =>
      fetchEvaluationCases(
        runId,
        {
          status,
          q,
          execution_status: executionFilter || undefined,
          result_status: resultFilter || undefined,
          trace_status: traceFilter || undefined,
          sort: sortParam,
          order: orderParam,
          limit: pageSize,
          offset: (page - 1) * pageSize,
        },
        signal,
      ),
    enabled: Boolean(runId) && tab === "cases",
  });
  const caseDetail = useQuery({
    queryKey: ["eval-case", selectedCaseId],
    queryFn: ({ signal }) => fetchEvaluationCase(selectedCaseId as string, signal),
    enabled: Boolean(selectedCaseId),
  });
  const selectedAttempt = urlAttempt ?? caseDetail.data?.tests_attempt ?? null;
  const tests = useQuery({
    queryKey: ["eval-case", selectedCaseId, "tests", selectedAttempt],
    queryFn: ({ signal }) =>
      fetchCaseTests(selectedCaseId as string, selectedAttempt, signal),
    enabled: Boolean(selectedCaseId) && selectedAttempt !== null,
  });

  const exportCasesCsv = async () => {
    if (!runId) return;
    setExporting(true);
    try {
      const all: EvalCaseRow[] = [];
      let offset = 0;
      let total = Number.POSITIVE_INFINITY;
      while (all.length < total) {
        const pageData = await fetchEvaluationCases(runId, {
          status,
          q,
          execution_status: executionFilter || undefined,
          result_status: resultFilter || undefined,
          trace_status: traceFilter || undefined,
          sort: sortParam,
          order: orderParam,
          limit: 200,
          offset,
        });
        all.push(...pageData.items);
        total = pageData.total;
        offset += pageData.items.length;
        if (pageData.items.length === 0) break;
      }
      const escapeCell = (value: unknown) =>
        `"${String(value ?? "").replaceAll('"', '""')}"`;
      const header = [
        "用例",
        "仓库",
        "执行",
        "结果",
        "轨迹",
        "耗时(ms)",
        "非缓存输入tokens",
        "输出tokens",
        "缓存读取tokens",
        "缓存创建tokens",
        "总tokens(不含缓存)",
        "总tokens(含缓存)",
        "成本USD",
        "错误码",
        "错误摘要",
        "失败类别",
        "上游原文",
        "request_id",
      ];
      const rows = all.map((row) => {
        const failure = failureView(row.failure, row.error_code, row.error_summary);
        const input = readTokenNumber(row.metrics.input_tokens);
        const output = readTokenNumber(row.metrics.output_tokens);
        const cacheRead = readTokenNumber(row.metrics.cache_read_tokens);
        const cacheCreation = readTokenNumber(row.metrics.cache_creation_tokens);
        const totalTokens = readTokenNumber(row.metrics.total_tokens);
        const totalWithCache = caseTotalTokens(row);
        return [
          row.case_key,
          row.repo,
          row.execution_status,
          row.result_status,
          row.trace_status,
          row.duration_ms,
          input,
          output,
          cacheRead,
          cacheCreation,
          totalTokens,
          totalWithCache,
          caseCostUsd(row),
          row.error_code,
          row.error_summary,
          failure?.label ?? "",
          failure?.message ?? "",
          failure?.requestId ?? "",
        ];
      });
      const csv =
        "\uFEFF" +
        [header, ...rows].map((row) => row.map(escapeCell).join(",")).join("\n");
      const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = `eval-${runId.slice(0, 8)}-cases.csv`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      message.success(`已导出 ${all.length} 个用例`);
    } catch (error) {
      message.error(error instanceof Error ? error.message : "导出失败");
    } finally {
      setExporting(false);
    }
  };

  const terminal = TERMINAL_EVAL_STATUSES.includes(detail.data?.status ?? "");
  const eventState = useEvalEvents(runId, terminal);

  useEffect(() => {
    setSearchDraft(q);
  }, [q]);

  useEffect(() => {
    const timer = setTimeout(() => {
      if (searchDraft.trim() !== q) {
        updateParams({ q: searchDraft.trim() || null, page: null, case: null, attempt: null });
      }
    }, 350);
    return () => clearTimeout(timer);
    // updateParams is stable-by-intent; including it would reset the timer on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchDraft, q]);

  useEffect(() => {
    if (!cases.data || cases.data.items.length > 0 || page <= 1) return;
    const total = cases.data.total;
    if (total > 0) {
      updateParams({ page: String(Math.max(1, Math.ceil(total / pageSize))) });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cases.data, page, pageSize]);

  const cancel = useMutation({
    mutationFn: () => cancelEvaluation(runId),
    onSuccess: () => {
      setCancelOpen(false);
      message.success("已请求取消，评测将在运行中的用例收口后进入已取消");
      queryClient.invalidateQueries({ queryKey: ["evaluation", runId] });
    },
    onError: (error) =>
      message.error(error instanceof Error ? error.message : "取消失败"),
  });
  const resumeBudget = useMutation({
    mutationFn: () =>
      resumeEvaluationBudget(runId, {
        additional_budget_cny: additionalBudget,
        budget_version: detail.data?.budget_version ?? 1,
      }),
    onSuccess: (result) => {
      setResumeOpen(false);
      message.success(`已增加预算，重新调度 ${result.attempts_created} 个未完成用例`);
      queryClient.invalidateQueries({ queryKey: ["evaluation", runId] });
      queryClient.invalidateQueries({ queryKey: ["eval-case"] });
    },
    onError: (error) => {
      message.error(error instanceof Error ? error.message : "恢复失败");
      queryClient.invalidateQueries({ queryKey: ["evaluation", runId] });
    },
  });
  const retryCase = useMutation({
    mutationFn: (caseRunId: string) => retryEvaluationCase(caseRunId),
    onSuccess: (result) => {
      message.success(`已创建 attempt ${result.attempt.attempt_no}，旧 attempt 保留可追溯`);
      queryClient.invalidateQueries({ queryKey: ["evaluation", runId] });
      queryClient.invalidateQueries({ queryKey: ["eval-case"] });
      updateParams({ attempt: String(result.attempt.attempt_no) });
    },
    onError: (error) =>
      message.error(error instanceof Error ? error.message : "重试失败"),
  });
  const retryFailed = useMutation({
    mutationFn: () => retryFailedEvaluationCases(runId),
    onSuccess: (result) => {
      setBulkRetryOpen(false);
      message.success(
        result.retried
          ? `已重试 ${result.retried} 个用例${result.skipped ? `，跳过 ${result.skipped} 个` : ""}`
          : "没有可重试的失败用例",
      );
      queryClient.invalidateQueries({ queryKey: ["evaluation", runId] });
      queryClient.invalidateQueries({ queryKey: ["eval-case"] });
    },
    onError: (error) =>
      message.error(error instanceof Error ? error.message : "批量重试失败"),
  });

  const caseCounts: EvalCaseCounts = detail.data?.case_counts
    ? { ...EMPTY_CASE_COUNTS, ...(detail.data.case_counts as Partial<EvalCaseCounts>) }
    : {
        all: detail.data?.total_cases ?? 0,
        resolved: 0,
        unresolved: 0,
        running: detail.data?.running_count ?? 0,
        failed: detail.data?.failed_count ?? 0,
        queued: detail.data?.queued_count ?? 0,
      };
  // M5-17: progress, resolve rate and ETA are one server snapshot; do not
  // recompute them from case rows or wall-clock time in the browser.
  const progress = detail.data?.progress;
  const totalCases = progress?.total ?? 0;
  const finishedCount = progress?.finished ?? 0;
  const progressPercent = progress?.percent ?? 0;
  const resolveRate = progress?.resolve_rate ?? 0;
  const estimatedRemainingSeconds = progress?.estimated_remaining_seconds ?? null;
  const estimatedFinishAt = progress?.estimated_finish_at ?? null;
  const retryableCount = detail.data?.retryable_count ?? 0;
  const traceCounts = detail.data?.trace_counts ?? {};
  const budgetCny = detail.data?.model_budget_cny;
  const pausedBudget = detail.data?.status === "paused_budget";
  const pausingBudget = detail.data?.status === "pausing_budget";
  const unfinishedCount =
    detail.data?.unfinished_count ??
    (detail.data?.queued_count ?? 0) + (detail.data?.running_count ?? 0);
  const nextBudgetCny =
    budgetCny !== null && budgetCny !== undefined
      ? (Number(budgetCny) + additionalBudget).toFixed(2)
      : "—";
  const caseKeyById = useMemo(
    () =>
      new Map<string, string>(
        (detail.data?.cases ?? []).map((item) => [item.id, item.case_key]),
      ),
    [detail.data],
  );
  const availableCounts = cases.data?.counts ?? caseCounts;

  const changeTab = (key: string) => {
    const next = (TAB_KEYS as readonly string[]).includes(key) ? key : "overview";
    updateParams({ tab: next, case: null, attempt: null });
  };
  const openCase = (caseRunId: string, attempt?: number | null) => {
    updateParams({
      tab: "cases",
      case: caseRunId,
      attempt: attempt ? String(attempt) : null,
    });
  };
  const closeCase = () => updateParams({ case: null, attempt: null });

  if (detail.error) {
    return (
      <section className="page">
        <QueryError error={detail.error} onRetry={() => detail.refetch()} />
      </section>
    );
  }
  if (detail.isLoading || !detail.data) {
    return (
      <section className="page eval-detail-page">
        <Skeleton active paragraph={{ rows: 2 }} />
        <div className="grid grid-4 section-gap">
          {[0, 1, 2, 3].map((key) => (
            <div className="card metric-card" key={key}>
              <Skeleton active title={false} paragraph={{ rows: 2 }} />
            </div>
          ))}
        </div>
        <div className="card section-gap">
          <Skeleton active paragraph={{ rows: 6 }} />
        </div>
      </section>
    );
  }

  const data = detail.data;
  const openRelaunch = async () => {
    const templateId = data?.template?.id;
    if (!templateId) return;
    try {
      const template = await fetchEvalTemplate(templateId);
      setRelaunchTemplate(template);
      setRelaunchOpen(true);
    } catch (error) {
      message.error(error instanceof Error ? error.message : "无法加载评测模板");
    }
  };
  const resultState =
    terminal
      ? caseCounts.resolved === totalCases && totalCases > 0
        ? { label: "全部解决", color: "success" }
        : caseCounts.resolved > 0
          ? { label: "部分解决", color: "warning" }
          : { label: "未解决", color: "error" }
      : { label: "结果聚合中", color: "processing" };
  const traceFailed = traceCounts.failed ?? 0;
  const traceReady = traceCounts.ready ?? 0;
  const tracePending = traceCounts.pending ?? 0;
  const traceIncomplete = traceCounts.incomplete ?? 0;
  const traceDegraded = traceCounts.degraded ?? 0;
  const traceUnlinked = traceCounts.unlinked ?? 0;
  const headerDatasetLabel = config.data?.dataset
    ? `${config.data.dataset.dataset_name ?? config.data.dataset.dataset_slug} · ${config.data.dataset.version}`
    : data.dataset_version_id
      ? `数据集版本 ${data.dataset_version_id}`
      : "合成评测";

  return (
    <section className="page eval-detail-page">
      <PageHeading
        eyebrow={`Evaluation · ${runId}`}
        title={
          <span className="eval-title-row">
            {data.name || "评测详情"}
            {statusTag(data.status, runStatusMeta)}
          </span>
        }
        description={`${headerDatasetLabel} · ${data.runtime_key ?? "synthetic"} · 创建人 ${data.created_by}`}
        actions={
          <Space wrap>
            {terminal ? (
              <Button icon={<Icon name="sparkles" size={14} />} onClick={() => setCompareOpen(true)}>
                对比基线
              </Button>
            ) : null}
            <Button icon={<Icon name="refresh" size={14} />} onClick={() => {
              void detail.refetch();
              queryClient.invalidateQueries({ queryKey: ["evaluation", runId] });
              queryClient.invalidateQueries({ queryKey: ["eval-case"] });
            }}>
              刷新
            </Button>
            <Button onClick={() => navigate("/evals")}>返回列表</Button>
            {pausedBudget ? (
              <Button type="primary" onClick={() => setResumeOpen(true)}>
                增加预算并恢复
              </Button>
            ) : null}
            {!terminal && data.status === "running" && retryableCount > 0 ? (
              <Button icon={<Icon name="refresh" size={14} />} onClick={() => setBulkRetryOpen(true)}>
                重试失败用例
              </Button>
            ) : null}
            {!terminal && data.status !== "cancelling" ? (
              <Button danger loading={cancel.isPending} onClick={() => setCancelOpen(true)}>
                取消评测
              </Button>
            ) : null}
            {data.status === "cancelling" ? <Tag color="warning">取消中</Tag> : null}
          </Space>
        }
      />

      {data.template ? (
        <div className="banner success template-source-banner">
          <Icon name="boxes" size={15} />
          <div>
            <strong>由评测模板「{data.template.name}」启动。</strong>{" "}
            固定配置与资产快照在启动时冻结（模板版本 v{data.template.version}）；需要调整请编辑模板或发起自定义评测。
          </div>
          <Button size="small" onClick={() => navigate(`/evals/templates/${data.template?.id}`)}>
            查看模板
          </Button>
          <Button
            size="small"
            icon={<Icon name="play" size={12} />}
            onClick={() => void openRelaunch()}
          >
            再次启动
          </Button>
        </div>
      ) : null}

      <div className="eval-status-strip">
        <span className="eval-status-item">
          <span className="eval-status-label">执行</span>
          {statusTag(data.status, runStatusMeta)}
        </span>
        <span className="eval-status-item">
          <span className="eval-status-label">结果</span>
          <Tag color={resultState.color}>{resultState.label}</Tag>
        </span>
        <span className="eval-status-item">
          <span className="eval-status-label">轨迹处理</span>
          <Tag
            color={
              traceFailed
                ? "error"
                : traceIncomplete || traceDegraded
                  ? "warning"
                  : tracePending
                    ? "processing"
                    : "success"
            }
          >
            可用 {traceReady} · 待处理 {tracePending}
            {traceIncomplete ? ` · 采集不完整 ${traceIncomplete}` : ""}
            {traceDegraded ? ` · 已降级 ${traceDegraded}` : ""}
            {traceFailed ? ` · 解析失败 ${traceFailed}` : ""}
            {traceUnlinked ? ` · 未关联 ${traceUnlinked}` : ""}
          </Tag>
        </span>
        <span className="eval-status-item">
          <span className="eval-status-label">已用成本（CNY）</span>
          <span className="mono">{formatMoney(data.budget_spent_cny)}</span>
        </span>
      </div>

      <Card className="eval-tabs-card">
        <Tabs
          activeKey={tab}
          onChange={changeTab}
          items={[
            { key: "overview", label: "实时进展" },
            {
              key: "cases",
              label: (
                <span>
                  用例明细 <span className="tab-count">{availableCounts.all}</span>
                </span>
              ),
            },
            { key: "results", label: "结果分析" },
            { key: "config", label: "评测配置" },
            { key: "events", label: "事件日志" },
          ]}
        />
      </Card>

      {tab === "overview" ? (
        <OverviewPanel
          detail={data}
          config={config.data}
          caseKeys={caseKeyById}
          counts={caseCounts}
          totalCases={totalCases}
          finishedCount={finishedCount}
          progressPercent={progressPercent}
          resolveRate={resolveRate}
          estimatedRemainingSeconds={estimatedRemainingSeconds}
          estimatedFinishAt={estimatedFinishAt}
          retryableCount={retryableCount}
          events={eventState.events}
          eventState={eventState}
          terminal={terminal}
          onResumeBudget={() => setResumeOpen(true)}
          onViewCases={(filter) =>
            updateParams({ tab: "cases", status: filter, case: null, attempt: null, page: null })
          }
          onOpenCase={openCase}
          onViewEvents={() => changeTab("events")}
        />
      ) : null}

      {tab === "cases" ? (
        <CaseBrowser<EvalCaseRow>
          className="eval-panel-card"
          tableClassName="eval-case-table"
          title="用例明细"
          subtitle={`共 ${availableCounts.all} 个用例 · 状态计数不受当前页影响 · 点击行查看 attempt 与测试打点`}
          actions={
            <Space wrap>
              <Button
                size="small"
                icon={<Icon name="file" size={14} />}
                loading={exporting}
                onClick={() => void exportCasesCsv()}
              >
                导出 CSV
              </Button>
              <LiveBadge state={eventState} terminal={terminal} />
            </Space>
          }
          searchValue={searchDraft}
          onSearchChange={setSearchDraft}
          searchPlaceholder="搜索实例 ID 或仓库"
          summary={
            data.token_summary ? <CaseTokenSummary summary={data.token_summary} /> : undefined
          }
          leading={
            <Segmented
              value={status}
              onChange={(value) =>
                updateParams({ status: String(value) === "all" ? null : String(value), page: null, case: null, attempt: null })
              }
              options={CASE_STATUS_OPTIONS.map((option) => ({
                value: option.value,
                label: (
                  <span>
                    {option.label}
                    <span className="segment-count">{availableCounts[option.value] ?? 0}</span>
                  </span>
                ),
              }))}
            />
          }
          filters={
            <>
              <Select
                allowClear
                value={executionFilter || undefined}
                placeholder="执行状态"
                options={EXECUTION_OPTIONS}
                onChange={(value) => updateParams({ execution_status: value ?? null, page: null })}
                style={{ width: 116 }}
              />
              <Select
                allowClear
                value={resultFilter || undefined}
                placeholder="结果状态"
                options={RESULT_OPTIONS}
                onChange={(value) => updateParams({ result_status: value ?? null, page: null })}
                style={{ width: 116 }}
              />
              <Select
                allowClear
                value={traceFilter || undefined}
                placeholder="轨迹状态"
                options={TRACE_OPTIONS}
                onChange={(value) => updateParams({ trace_status: value ?? null, page: null })}
                style={{ width: 116 }}
              />
              <Select
                value={`${sortParam}:${orderParam}`}
                options={[
                  { value: "ordinal:asc", label: "默认顺序" },
                  { value: "total_tokens_with_cache:desc", label: "Token（含缓存）高→低" },
                  { value: "cost_usd:desc", label: "成本 高→低" },
                ]}
                onChange={(value) => {
                  const [nextSort, nextOrder] = value.split(":");
                  updateParams({ sort: nextSort, order: nextOrder, page: null });
                }}
                style={{ width: 132 }}
                aria-label="用例排序"
              />
            </>
          }
          columns={caseColumns(runId, navigate, copySessionId)}
          rows={cases.data?.items ?? []}
          rowKey="id"
          total={cases.data?.total ?? 0}
          page={page}
          pageSize={pageSize}
          onPageChange={(nextPage, nextSize) =>
            updateParams({
              page: String(nextPage),
              pageSize: String(nextSize),
              case: null,
              attempt: null,
            })
          }
          loading={cases.isLoading || cases.isFetching}
          error={cases.error}
          errorTitle="无法加载评测用例"
          errorEndpoint="GET /api/v1/eval-runs/:id/cases"
          onRetry={() => cases.refetch()}
          onRow={(record) => ({
            onClick: () => openCase(record.id, record.latest_attempt_no),
            onKeyDown: (event) => {
              if ((event.target as HTMLElement).closest("button")) return;
              if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                openCase(record.id, record.latest_attempt_no);
              }
            },
            tabIndex: 0,
            role: "button",
            style: { cursor: "pointer" },
          })}
          empty={
            <EmptyState
              icon="search"
              title="当前筛选下没有用例"
              description="调整状态、执行/结果/轨迹筛选或搜索条件后再试。"
              compact
            />
          }
        />
      ) : null}

      {tab === "results" ? (
        <ResultsPanel
          results={results.data}
          loading={results.isLoading}
          error={results.error}
          onRetry={() => results.refetch()}
          counts={caseCounts}
          totalCases={totalCases}
          finishedCount={finishedCount}
          progressPercent={progressPercent}
          validRate={progress?.resolved_rate_valid ?? null}
          validResolved={progress?.valid_resolved_count ?? 0}
          validCount={progress?.valid_case_count ?? 0}
          onOpenCases={() => updateParams({ tab: "cases", status: null, page: null })}
          comparison={comparison.data}
          comparisonLoading={comparison.isLoading}
          comparisonError={comparison.error}
          onRetryComparison={() => comparison.refetch()}
          onOpenComparison={() => setCompareOpen(true)}
        />
      ) : null}

      {tab === "config" ? (
        <ConfigPanel
          config={config.data}
          loading={config.isLoading}
          error={config.error}
          onRetry={() => config.refetch()}
          promptSuffix={data.prompt_suffix}
          maxTurns={data.max_turns}
          agentTimeoutSeconds={data.agent_timeout_seconds}
        />
      ) : null}

      {tab === "events" ? (
        <EventsPanel
          runId={runId}
          state={eventState}
          caseKeys={caseKeyById}
          shards={data.shards}
          terminal={terminal}
          onOpenCase={openCase}
        />
      ) : null}

      <CaseDrawer
        open={Boolean(selectedCaseId)}
        caseId={selectedCaseId}
        caseQuery={caseDetail}
        testsQuery={tests}
        selectedAttempt={selectedAttempt}
        onAttemptChange={(attempt) => updateParams({ attempt: String(attempt) })}
        onClose={closeCase}
        onRetry={() => {
          if (selectedCaseId) retryCase.mutate(selectedCaseId);
        }}
        retrying={retryCase.isPending}
      />

      <Modal
        open={cancelOpen}
        title="取消评测"
        okText="确认取消评测"
        cancelText="保留评测"
        okButtonProps={{ danger: true }}
        confirmLoading={cancel.isPending}
        onOk={() => cancel.mutate()}
        onCancel={() => setCancelOpen(false)}
      >
        <Alert
          type="warning"
          showIcon
          style={{ marginBottom: 16 }}
          message="取消是异步操作，不会立即伪装成已取消"
          description={`将停止派发新分片，未开始的 attempt 立即取消；已运行的 ${caseCounts.running} 个用例会先上传已有产物再收口。已完成用例的结果与费用保留，未完成用例不会生成最终指标。`}
        />
        <SummaryList
          items={[
            ["评测用例", `${totalCases} 个`],
            ["已完成", `${finishedCount} 个`],
            ["运行中", `${caseCounts.running} 个`],
            ["排队", `${caseCounts.queued} 个`],
            [
              "已产生费用",
              `${formatMoney(data.budget_spent_cny)}（预算口径，结算以模型网关记录为准）`,
            ],
            ["不可逆范围", "取消后不会自动恢复；需要继续时必须重新发起评测"],
            ["数据保留", "轨迹、测试打点与旧 attempt 均保留"],
          ]}
        />
      </Modal>

      <Modal
        open={bulkRetryOpen}
        title="重试失败用例"
        okText={`重试 ${retryableCount} 个用例`}
        cancelText="取消"
        confirmLoading={retryFailed.isPending}
        okButtonProps={{ disabled: retryableCount === 0 }}
        onOk={() => retryFailed.mutate()}
        onCancel={() => setBulkRetryOpen(false)}
      >
        <Alert
          type="info"
          showIcon
          style={{ marginBottom: 16 }}
          message="只重试失败 / 超时且仍有 attempt 余额的用例"
          description={`将为 ${retryableCount} 个用例创建新 attempt 并重新派发；已完成用例不会重跑，旧 attempt 的轨迹与评分保持不变。`}
        />
        <SummaryList
          items={[
            ["可重试", `${retryableCount} 个`],
            ["失败 / 超时", `${caseCounts.failed} 个`],
            ["最大 attempts", `每个用例 ${data.max_attempts ?? 2} 次`],
          ]}
        />
      </Modal>

      <Modal
        open={resumeOpen}
        title="增加模型预算并恢复"
        okText="确认增加并恢复"
        cancelText="取消"
        confirmLoading={resumeBudget.isPending}
        okButtonProps={{ disabled: !(additionalBudget > 0) }}
        onOk={() => resumeBudget.mutate()}
        onCancel={() => setResumeOpen(false)}
      >
        <Alert
          type="info"
          showIcon
          style={{ marginTop: 8, marginBottom: 16 }}
          message="只重新调度未完成用例"
          description="已完成用例不会重跑，被预算打断的用例会创建新 attempt；恢复期间不会切换模型或资源池。"
        />
        <SummaryList
          items={[
            ["当前预算", formatMoney(budgetCny)],
            ["已花费", formatMoney(data.budget_spent_cny)],
            ["未完成用例", `${unfinishedCount} 个`],
            ["预算版本", `v${data.budget_version ?? 1}`],
            ["暂停原因", pausingBudget ? "预算用尽，正在收口运行中的用例" : pausedBudget ? "模型预算用尽" : "—"],
          ]}
        />
        <div style={{ marginTop: 16, marginBottom: 6 }}>新增预算（CNY）</div>
        <InputNumber
          min={0.01}
          step={1}
          precision={2}
          value={additionalBudget}
          onChange={(value) => setAdditionalBudget(typeof value === "number" ? value : 0)}
          style={{ width: "100%" }}
        />
        <div className="muted small" style={{ marginTop: 8 }}>
          恢复后总预算约 {nextBudgetCny} CNY；实际费用仍以模型网关记录为准。
        </div>
      </Modal>

      <BaselineCompareModal
        open={compareOpen}
        onClose={() => setCompareOpen(false)}
        comparison={comparison.data}
        loading={comparison.isLoading}
        error={comparison.error}
        onRetry={() => comparison.refetch()}
        baselineRunId={baselineRunId}
        onSelectBaseline={setBaselineRunId}
      />

      <TemplateLaunchModal
        template={relaunchTemplate}
        open={relaunchOpen}
        onClose={() => setRelaunchOpen(false)}
      />
    </section>
  );
}

function shortSessionId(value: string): string {
  return value.length <= 16 ? value : `${value.slice(0, 8)}…${value.slice(-4)}`;
}

/**
 * User-facing total (#339): non-cache input + cache input + output.
 *
 * The API may omit the whole block (queued/not-yet-ingested cases) or only
 * expose the older input/output split; never invent a zero for missing data.
 */
function caseTotalTokens(record: EvalCaseRow): number | null {
  const withCache = readTokenNumber(record.metrics.total_tokens_with_cache);
  if (withCache !== null) return withCache;
  const explicit = readTokenNumber(record.metrics.total_tokens);
  const cacheInput = readTokenNumber(record.metrics.cache_input_tokens) ?? 0;
  if (explicit !== null) return explicit + cacheInput;
  const input = readTokenNumber(record.metrics.input_tokens);
  const output = readTokenNumber(record.metrics.output_tokens);
  if (input === null && output === null) return null;
  return (input ?? 0) + (output ?? 0) + cacheInput;
}

function caseCostUsd(record: EvalCaseRow): number | null {
  return readTokenNumber(record.metrics.cost_usd);
}

function CaseTokenSummary({ summary }: { summary: EvalTokenSummary | null | undefined }) {
  if (!summary) return null;
  const total =
    summary.total_tokens_with_cache > 0
      ? summary.total_tokens_with_cache
      : summary.total_tokens > 0
        ? summary.total_tokens
        : null;
  return (
    <div className="token-summary-bar" aria-label="用例集 Token 汇总">
      <div className="token-summary-primary">
        <div className="token-summary-eyebrow">用例集 TOKEN 总消耗（含缓存）</div>
        <div className="token-summary-total">{formatTokenAmount(total)}</div>
        <div className="token-summary-split">
          <span>
            缓存输入 <strong>{formatTokenAmount(summary.cache_input_tokens)}</strong>
          </span>
          <span>
            非缓存输入 <strong>{formatTokenAmount(summary.input_tokens)}</strong>
          </span>
          <span>
            输出 <strong>{formatTokenAmount(summary.output_tokens)}</strong>
          </span>
        </div>
      </div>
      <div className="token-summary-stat">
        <span>平均 / 用例（含缓存）</span>
        <strong>{formatTokenAmount(summary.average_tokens_with_cache)}</strong>
        <small>
          覆盖 {summary.cases_with_tokens} / {summary.case_count} 个用例
        </small>
      </div>
      <div className="token-summary-stat">
        <span>累计成本（USD）</span>
        <strong>{formatUsd(summary.cost_usd)}</strong>
        <small>trace cost-state</small>
      </div>
      <div className="token-summary-stat">
        <span>平均成本 / 用例</span>
        <strong>{formatUsd(summary.average_cost_usd)}</strong>
        <small>按有用例数据的用例</small>
      </div>
    </div>
  );
}

function caseColumns(
  runId: string,
  navigate: NavigateFunction,
  onCopySession: (value: string) => void,
): TableColumnsType<EvalCaseRow> {
  return [
  {
    title: "用例",
    dataIndex: "case_key",
    key: "case_key",
    width: 200,
    render: (_value, record) => {
      const failure = failureView(record.failure, record.error_code, record.error_summary);
      return (
        <div>
          <div className="table-primary mono">{record.case_key}</div>
          <div className="table-secondary">
            #{record.ordinal}
            {record.repo ? ` · ${record.repo}` : ""} · attempt {record.latest_attempt_no}
          </div>
          {failure ? (
            <div className="eval-case-failure">
              <Tag color={failure.tone === "warning" ? "warning" : "error"}>
                {failure.label}
              </Tag>
              {failure.message ? (
                <span className="eval-case-failure-message" title={failure.message}>
                  {failure.message}
                </span>
              ) : null}
              {failure.requestId ? (
                <span className="eval-case-failure-request mono" title={failure.requestId}>
                  request_id {failure.requestId}
                </span>
              ) : null}
            </div>
          ) : null}
        </div>
      );
    },
  },
  {
    title: "主 Agent session id",
    dataIndex: "main_session_id",
    key: "main_session_id",
    width: 150,
    render: (value: string | null) =>
      value ? (
        <span className="eval-session-cell">
          <Tooltip title={value} trigger={["hover", "focus"]}>
            <span
              className="mono eval-session-id"
              tabIndex={0}
              aria-label={value}
            >
              {shortSessionId(value)}
            </span>
          </Tooltip>
          <Button
            type="text"
            size="small"
            className="eval-session-copy"
            aria-label="复制完整 session id"
            title="复制完整 session id"
            onClick={(event) => {
              event.stopPropagation();
              onCopySession(value);
            }}
            onKeyDown={(event) => event.stopPropagation()}
          >
            <Icon name="copy" size={12} />
          </Button>
        </span>
      ) : (
        <span className="muted small">—</span>
      ),
  },
  {
    title: "执行",
    dataIndex: "execution_status",
    key: "execution_status",
    width: 82,
    render: (value: string) => statusTag(value, executionStatusMeta),
  },
  {
    title: "结果",
    dataIndex: "result_status",
    key: "result_status",
    width: 82,
    render: (value: string) => statusTag(value, resultStatusMeta),
  },
  {
    title: "轨迹",
    dataIndex: "trace_status",
    key: "trace_status",
    width: 82,
    render: (value: string) => statusTag(value, traceStatusMeta),
  },
  {
    title: "测试打点",
    dataIndex: "test_summary",
    key: "test_summary",
    width: 124,
    render: (_value, record) => {
      const summary = record.test_summary;
      const total = summary.passed + summary.failed + summary.skipped + summary.error;
      if (!total) return <span className="muted small">—</span>;
      return (
        <span
          className="test-inline"
          title={`通过 ${summary.passed} · 失败 ${summary.failed} · F2P 失败 ${summary.f2p_failed}`}
        >
          <span className="test-pass">P{summary.passed}</span>
          {summary.failed ? <span className="test-fail">F{summary.failed}</span> : null}
          {summary.f2p_failed ? <span className="test-fail">F2P{summary.f2p_failed}</span> : null}
        </span>
      );
    },
  },
  {
    title: "耗时",
    dataIndex: "duration_ms",
    key: "duration_ms",
    width: 82,
    render: (value: number | null) => formatDuration(value),
  },
  {
    title: "Token（含缓存）",
    dataIndex: "metrics",
    key: "token_total",
    width: 132,
    render: (_value, record) => {
      const total = caseTotalTokens(record);
      if (total === null) return <span className="muted small">—</span>;
      const input = readTokenNumber(record.metrics.input_tokens);
      const output = readTokenNumber(record.metrics.output_tokens);
      const cacheInput = readTokenNumber(record.metrics.cache_input_tokens);
      return (
        <Tooltip
          title={
            input !== null || output !== null
              ? `缓存输入 ${formatTokenAmount(cacheInput)} · 非缓存输入 ${formatTokenAmount(input)} · 输出 ${formatTokenAmount(output)}（所有 attempt）`
              : "所有 attempt trace 聚合"
          }
        >
          <div className="mono small">{formatTokenAmount(total)}</div>
          <div className="token-breakdown">
            缓存 {formatTokenAmount(cacheInput)} · 非缓存{" "}
            {formatTokenAmount(input)}
          </div>
        </Tooltip>
      );
    },
  },
  {
    title: "成本（USD）",
    dataIndex: "metrics",
    key: "cost_usd",
    width: 90,
    render: (_value, record) => {
      const cost = caseCostUsd(record);
      return cost === null ? (
        <span className="muted small">—</span>
      ) : (
        <span className="mono small">{formatUsd(cost)}</span>
      );
    },
  },
  {
    title: "",
    key: "open",
    width: 100,
    render: (_value, record) => (
      <span className="eval-row-actions">
        <span className="eval-row-link">
          详情 <Icon name="arrowRight" size={12} />
        </span>
        <Button
          type="link"
          size="small"
          className="eval-trace-link"
          onClick={(event) => {
            event.stopPropagation();
            navigate(
              `/evals/${encodeURIComponent(runId)}/cases/${encodeURIComponent(record.id)}/trace?attempt=${record.latest_attempt_no}`,
            );
          }}
        >
          轨迹
        </Button>
      </span>
    ),
  },
  ];
}

interface OverviewPanelProps {
  detail: EvaluationDetail;
  config: EvalConfigSnapshot | undefined;
  caseKeys: Map<string, string>;
  counts: EvalCaseCounts;
  totalCases: number;
  finishedCount: number;
  progressPercent: number;
  resolveRate: number;
  estimatedRemainingSeconds: number | null;
  estimatedFinishAt: string | null;
  retryableCount: number;
  events: EvaluationEvent[];
  eventState: EvalEventsState;
  terminal: boolean;
  onResumeBudget: () => void;
  onViewCases: (filter: string) => void;
  onOpenCase: (caseRunId: string, attempt?: number | null) => void;
  onViewEvents: () => void;
}

function OverviewPanel(props: OverviewPanelProps) {
  const {
    detail,
    config,
    caseKeys,
    counts,
    totalCases,
    finishedCount,
    progressPercent,
    resolveRate,
    estimatedRemainingSeconds,
    estimatedFinishAt,
    retryableCount,
    events,
    eventState,
    terminal,
    onResumeBudget,
    onViewCases,
    onOpenCase,
    onViewEvents,
  } = props;
  const hasBudget = detail.model_budget_cny !== null && detail.model_budget_cny !== undefined;
  const pausedBudget = detail.status === "paused_budget";
  const pausingBudget = detail.status === "pausing_budget";
  const unfinishedCount =
    detail.unfinished_count ?? (detail.queued_count ?? 0) + (detail.running_count ?? 0);
  const failedCases = (detail.cases ?? []).filter((item) =>
    ["failed", "timeout"].includes(item.execution_status),
  );
  const runningCases = (detail.cases ?? []).filter(
    (item) => item.execution_status === "running",
  );
  const keyCases = [...runningCases, ...failedCases].slice(0, 6);
  const failureEntries = Object.entries(detail.failure_counts ?? {})
    .filter(([, count]) => count > 0)
    .sort((a, b) => b[1] - a[1]);
  const failureMax = failureEntries.reduce((max, [, count]) => Math.max(max, count), 1);
  const recentEvents = useMemo(() => recentTimeline(events, caseKeys), [events, caseKeys]);
  const datasetLabel = config?.dataset
    ? `${config.dataset.dataset_name ?? config.dataset.dataset_slug} · ${config.dataset.version}`
    : detail.dataset_version_id ?? "合成评测";
  // #456: the progress snapshot carries three explicit bases. Keep them next
  // to the progress legend so a run with infrastructure failures cannot be
  // read as "the resolve rate dropped" without seeing the denominators.
  const scoredCount =
    detail.progress.scored_case_count ?? counts.resolved + counts.unresolved;
  const officialRate = detail.progress.resolved_rate_official ?? null;
  const validRate = detail.progress.resolved_rate_valid ?? null;
  const validCount = detail.progress.valid_case_count ?? null;
  const validResolved = detail.progress.valid_resolved_count ?? null;
  const executionFailureRate = detail.progress.execution_failure_rate ?? null;
  const executionFailedCount = detail.progress.execution_failed_count ?? null;

  return (
    <>
      <div className="grid grid-4 section-gap">
        <StatusCard
          label="已完成用例"
          value={`${finishedCount} / ${totalCases}`}
          meta={terminal ? "全部状态已结算" : "实时心跳更新"}
          icon="check"
          tone="success"
        />
        <StatusCard
          label="已解决"
          value={String(counts.resolved)}
          meta={
            validRate === null
              ? `已评分口径 ${rateLabel(resolveRate)}`
              : `已评分口径 ${rateLabel(resolveRate)} · 有效执行 ${rateLabel(validRate)}`
          }
          icon="sparkles"
          tone="violet"
        />
        <StatusCard
          label="执行中"
          value={String(counts.running)}
          meta={`并发 ${counts.running} / ${detail.effective_concurrency ?? detail.requested_concurrency ?? 1}`}
          icon="cpu"
        />
        <StatusCard
          label="失败 / 超时"
          value={String(counts.failed)}
          meta={
            executionFailureRate === null
              ? detail.status === "running"
                ? `可重试 ${retryableCount} 个`
                : "结果已归类"
              : `执行失败率 ${rateLabel(executionFailureRate)}${detail.status === "running" ? ` · 可重试 ${retryableCount} 个` : ""}`
          }
          icon="alert"
          tone="warning"
        />
      </div>

      <Card className="section-gap eval-progress-card">
        <div className="eval-hero">
          <div>
            <div className="row-between">
              <div>
                <div className="eyebrow">{terminal ? "Final progress" : "Live progress"}</div>
                <h2 className="card-title">
                  {finishedCount} / {totalCases} 个用例已结束
                </h2>
              </div>
              <LiveBadge state={eventState} terminal={terminal} />
            </div>
            <div className="eval-progress-number">
              <strong>{progressPercent}%</strong>
              <span>
                {terminal
                  ? "结果已固化"
                  : estimatedRemainingSeconds === null
                    ? "等待服务端估算"
                    : estimatedRemainingSeconds <= 0
                      ? "预计即将完成"
                      : `预计剩余 ${Math.ceil(estimatedRemainingSeconds / 60)} 分钟`}
              </span>
            </div>
            <StackedProgress counts={counts} total={totalCases} />
            <div className="eval-metric-basis">
              <span>
                <b>已评分口径</b> {counts.resolved}/{scoredCount} = {rateLabel(resolveRate)}
              </span>
              {officialRate !== null ? (
                <span>
                  <b>官方主指标</b> {counts.resolved}/{totalCases} = {rateLabel(officialRate)}
                </span>
              ) : null}
              {validRate !== null ? (
                <span>
                  <b>有效执行口径</b> {validResolved ?? 0}/{validCount ?? 0} = {rateLabel(validRate)}
                </span>
              ) : null}
              {executionFailureRate !== null ? (
                <span>
                  <b>执行失败率</b> {executionFailedCount ?? 0}/{totalCases} ={" "}
                  {rateLabel(executionFailureRate)}
                </span>
              ) : null}
            </div>
            {counts.failed > 0 ? (
              <Alert
                className="eval-progress-banner"
                type="warning"
                showIcon
                message={`${counts.failed} 个用例失败 / 超时`}
                description="调度器已按失败类型归类；可在用例明细中筛选失败用例，查看 attempt、测试打点与失败日志。"
                action={
                  <Button size="small" onClick={() => onViewCases("failed")}>
                    查看失败用例
                  </Button>
                }
              />
            ) : terminal ? (
              <Alert
                className="eval-progress-banner"
                type="success"
                showIcon
                message="全部用例执行完成"
                description="没有失败或超时用例；结果与事件日志已固化。"
              />
            ) : null}
          </div>
          <div className="eval-context">
            <div className="eval-context-item">
              <div className="eval-context-label">数据集</div>
              <div className="eval-context-value">{datasetLabel}</div>
            </div>
            <div className="eval-context-item">
              <div className="eval-context-label">Runtime</div>
              <div className="eval-context-value">
                {detail.runtime_key ?? "synthetic"} {detail.runtime_version ?? ""}
              </div>
            </div>
            <div className="eval-context-item">
              <div className="eval-context-label">模型</div>
              <div className="eval-context-value">{detail.model_name ?? "未绑定模型"}</div>
            </div>
            <div className="eval-context-item">
              <div className="eval-context-label">资源池</div>
              <div className="eval-context-value">{config?.resource_pool?.name ?? detail.resource_pool_id ?? "—"}</div>
            </div>
            <div className="eval-context-item">
              <div className="eval-context-label">并发</div>
              <div className="eval-context-value">
                {counts.running} / {detail.effective_concurrency ?? detail.requested_concurrency ?? 1} Runner
              </div>
            </div>
            <div className="eval-context-item">
              <div className="eval-context-label">已用成本（CNY）</div>
              <div className="eval-context-value">{formatMoney(detail.budget_spent_cny)}</div>
            </div>
            <div className="eval-context-item">
              <div className="eval-context-label">启动时间</div>
              <div className="eval-context-value">{formatTime(detail.started_at)}</div>
            </div>
            <div className="eval-context-item">
              <div className="eval-context-label">预计完成</div>
              <div className="eval-context-value">
                {terminal ? "—" : formatTime(estimatedFinishAt)}
              </div>
            </div>
          </div>
        </div>
      </Card>

      {failureEntries.length ? (
        <Card
          title="失败原因分布"
          className="section-gap eval-panel-card eval-failure-distribution-card"
          extra={
            <Button size="small" type="link" onClick={() => onViewCases("failed")}>
              查看失败用例 <Icon name="arrowRight" size={12} />
            </Button>
          }
        >
          <div className="eval-failure-distribution">
            {failureEntries.map(([code, count]) => {
              const retryable = ["model_rate_limited", "model_overloaded", "callback_retryable"].includes(code);
              return (
                <div className="eval-failure-dist-row" key={code}>
                  <span className="eval-failure-dist-label">
                    <Tag color={retryable ? "warning" : "error"}>
                      {FAILURE_LABELS[code] ?? code}
                    </Tag>
                  </span>
                  <span className="eval-failure-dist-bar" aria-hidden="true">
                    <span
                      className={retryable ? "warning" : "danger"}
                      style={{ width: `${Math.max(6, (count / failureMax) * 100)}%` }}
                    />
                  </span>
                  <strong className="mono">{count}</strong>
                </div>
              );
            })}
          </div>
          <p className="muted small eval-failure-dist-foot">
            按用例最终结构化失败分类统计；旧运行没有该字段时不显示。
          </p>
        </Card>
      ) : null}

      {hasBudget ? (
        <Card title="模型预算" className="section-gap eval-panel-card">
          {pausingBudget ? (
            <Alert
              type="info"
              showIcon
              style={{ marginBottom: 16 }}
              message="预算暂停中"
              description={`调度器已停止派发新分片，正在等待运行中的 ${detail.running_count ?? 0} 个用例上传已有产物并安全退出；收口后即可增加预算恢复。`}
            />
          ) : null}
          {pausedBudget ? (
            <Alert
              type="warning"
              showIcon
              style={{ marginBottom: 16 }}
              message="预算已暂停，评测尚未结束"
              description={`已花费 ${formatMoney(detail.budget_spent_cny)} / 预算 ${formatMoney(detail.model_budget_cny)}，${unfinishedCount} 个用例未完成。增加预算后只会重新调度未完成用例；已完成用例的结果与成本保持不变。`}
              action={
                <Button type="primary" size="small" onClick={onResumeBudget}>
                  增加预算并恢复
                </Button>
              }
            />
          ) : null}
          <SummaryList
            items={[
              ["模型预算", formatMoney(detail.model_budget_cny)],
              ["已花费", formatMoney(detail.budget_spent_cny)],
              ["剩余", formatMoney(detail.budget_remaining_cny)],
              ["预算版本", `v${detail.budget_version ?? 1}`],
              ["已完成", `${finishedCount} 个`],
              ["未完成", `${unfinishedCount} 个`],
            ]}
          />
        </Card>
      ) : null}

      <div className="grid dashboard-grid section-gap">
        <Card className="eval-panel-card eval-panel-flush">
          <div className="card-header">
            <div>
              <h2 className="card-title">关键用例</h2>
              <p className="card-subtitle">
                仅显示正在执行与最近失败，完整用例在独立页签分页查看
              </p>
            </div>
            <div className="card-actions">
              <Button size="small" type="link" onClick={() => onViewCases("all")}>
                查看全部 <Icon name="arrowRight" size={12} />
              </Button>
            </div>
          </div>
          <div className="card-body">
            {keyCases.length ? (
              <div className="eval-key-case-list">
                {keyCases.map((item) => (
                  <button
                    type="button"
                    className="eval-key-case-row"
                    key={item.id}
                    onClick={() => onOpenCase(item.id, item.latest_attempt_no)}
                  >
                    <span className="eval-key-case-id">
                      <span className="mono">{item.case_key}</span>
                      <span className="muted small">
                        {item.repo ?? `用例 #${item.ordinal}`}
                        {failureLabel(item.failure?.code ?? item.error_code)
                          ? ` · ${failureLabel(item.failure?.code ?? item.error_code)}`
                          : ""}
                      </span>
                    </span>
                    {statusTag(item.execution_status, executionStatusMeta)}
                    <span className="mono small">{formatDuration(item.duration_ms)}</span>
                    <Icon name="arrowRight" size={12} />
                  </button>
                ))}
              </div>
            ) : (
              <EmptyState
                icon="check"
                title={terminal ? "没有执行中或失败用例" : "当前没有执行中或失败用例"}
                description="运行中的用例与最近失败会在这里抽样展示。"
                compact
              />
            )}
          </div>
        </Card>
        <Card className="eval-panel-card eval-panel-flush">
          <div className="card-header">
            <div>
              <h2 className="card-title">实时事件</h2>
              <p className="card-subtitle">来自 Runner 回调与调度器</p>
            </div>
            <div className="card-actions">
              <Button size="small" type="link" onClick={onViewEvents}>
                查看全部
              </Button>
            </div>
          </div>
          <div className="card-body">
            {recentEvents.length ? (
              <div className="eval-event-list">
                {recentEvents.map((event) => (
                  <div className="eval-event-row" key={event.id}>
                    <span className={`eval-event-dot ${event.tone === "default" ? "" : event.tone}`} />
                    <div className="eval-event-copy">
                      <div className="eval-event-action">
                        <strong>{event.subject}</strong> {event.action}
                      </div>
                      {event.context ? (
                        <div className="eval-event-context">{event.context}</div>
                      ) : null}
                    </div>
                    <time className="eval-event-time" dateTime={event.occurredAt ?? undefined} title={event.typeLabel}>
                      {event.clock}
                    </time>
                  </div>
                ))}
              </div>
            ) : (
              <EmptyState icon="pulse" title="尚未收到事件" description="评测开始后事件会实时出现在这里。" compact />
            )}
          </div>
        </Card>
      </div>
    </>
  );
}

interface ResultsPanelProps {
  results:
    | {
        is_final: boolean;
        items: MetricResult[];
        token_summary: EvalTokenSummary | null;
      }
    | undefined;
  loading: boolean;
  error: Error | null;
  onRetry: () => void;
  counts: EvalCaseCounts;
  totalCases: number;
  finishedCount: number;
  progressPercent: number;
  validRate: number | null;
  validResolved: number;
  validCount: number;
  onOpenCases: () => void;
  comparison: BaselineComparison | undefined;
  comparisonLoading: boolean;
  comparisonError: Error | null;
  onRetryComparison: () => void;
  onOpenComparison: () => void;
}

function ResultsPanel(props: ResultsPanelProps) {
  const {
    results,
    loading,
    error,
    onRetry,
    counts,
    totalCases,
    finishedCount,
    progressPercent,
    validRate,
    validResolved,
    validCount,
    onOpenCases,
    comparison,
    comparisonLoading,
    comparisonError,
    onRetryComparison,
    onOpenComparison,
  } = props;
  if (error) {
    return <Card><QueryError error={error} onRetry={onRetry} /></Card>;
  }
  if (loading && !results) {
    return <Card><Skeleton active paragraph={{ rows: 8 }} /></Card>;
  }
  const metrics = results?.items ?? [];
  const tokenSummary = results?.token_summary ?? null;
  const hasCacheMetrics = metrics.some(
    (metric) => metric.metric_key === "total_tokens_with_cache",
  );
  const known = metrics
    .filter((metric) => isKnownMetricKind(metric.display_kind))
    // #339: the with-cache total/average replace the non-cache cards so the
    // page does not show two contradictory averages. Older control planes
    // that only return the non-cache keys keep their original cards.
    .filter(
      (metric) =>
        !(
          hasCacheMetrics &&
          (metric.metric_key === "total_tokens" ||
            metric.metric_key === "tokens_per_case")
        ),
    )
    .sort((a, b) => metricCardPriority(a.metric_key) - metricCardPriority(b.metric_key));
  const unknown = metrics.filter((metric) => !isKnownMetricKind(metric.display_kind));
  const deltaByKey = new Map((comparison?.metric_deltas ?? []).map((item) => [item.metric_key, item]));
  // #456: existing dataset versions registered their metrics before this
  // basis existed, so the frozen result rows cannot carry it. The live
  // progress snapshot still can, and the results page must not hide the only
  // read that excludes infrastructure failures for historical runs.
  const hasValidMetric = metrics.some((metric) => metric.metric_key === "resolved_rate_valid");
  const showLiveValid = validRate !== null && !hasValidMetric;
  return (
    <>
      {results && !results.is_final ? (
        <Alert
          className="section-gap"
          type="warning"
          showIcon
          message="结果尚在聚合中"
          description={`当前展示已完成 ${finishedCount} 个用例的快照；最终指标将在全部用例结束后固化，不把部分结果当作最终结论。`}
        />
      ) : null}
      <div className="grid grid-4 section-gap">
        {known.map((metric) => (
          <div className="card eval-metric-card" key={metric.metric_key}>
            <div className="eval-metric-head">
              <span className="eval-metric-name">{metric.display_name}</span>
              <Tag color={results?.is_final ? "success" : "processing"}>
                {results?.is_final ? "最终" : "快照"}
              </Tag>
            </div>
            <div className="eval-metric-value" title={formatMetricValue(metric)}>
              {formatMetricValue(metric)}
            </div>
            <MetricDeltaLine delta={deltaByKey.get(metric.metric_key)} />
            <div className="eval-metric-meta">
              {formatMetricCounter(metric, metric.numerator)} / {formatDecimal(metric.denominator)} · 分母：
              {denominatorPolicyLabel(metric.denominator_policy, metric.metric_key)}
            </div>
            {metric.formula_text ? (
              <Tooltip title={metric.formula_text}>
                <div className="eval-metric-formula">{metric.formula_text}</div>
              </Tooltip>
            ) : null}
            <div className="eval-metric-foot">
              口径 v{metric.metric_version} · {formatTime(metric.generated_at)}
            </div>
          </div>
        ))}
        {showLiveValid ? (
          <div className="card eval-metric-card">
            <div className="eval-metric-head">
              <span className="eval-metric-name">解决率（有效执行口径）</span>
              <Tag color="processing">辅助口径</Tag>
            </div>
            <div className="eval-metric-value">{rateLabel(validRate)}</div>
            <div className="eval-metric-meta">
              {validResolved} / {validCount} · 分母：execution_status=succeeded
            </div>
            <div className="eval-metric-formula">
              resolved_rate_valid = valid_resolved / execution_succeeded；剔除安装失败、超时、崩溃等基础设施失败
            </div>
            <div className="eval-metric-foot">官方 resolved_rate 不变，本卡仅作跨 run 比较的辅助口径</div>
          </div>
        ) : null}
        {known.length === 0 && !showLiveValid ? (
          <Card className="eval-metric-card">
            <EmptyState
              icon="sparkles"
              title="尚无结果快照"
              description="用例完成后会自动生成指标；最终指标只在全部用例结束后写入。"
              compact
            />
          </Card>
        ) : null}
      </div>
      {tokenSummary ? (
        <TokenComposition
          className="section-gap"
          subtitle="总 = cache 输入（read + creation）+ 非缓存输入 + 输出"
          badge={<Tag color="processing">cache 已计入</Tag>}
          items={[
            {
              label: "总 Token（含缓存）",
              value: formatTokenAmount(tokenSummary.total_tokens_with_cache),
              meta: `覆盖 ${tokenSummary.cases_with_tokens} / ${tokenSummary.case_count} 个用例`,
            },
            {
              label: "cache 输入",
              value: formatTokenOrZero(tokenSummary.cache_input_tokens),
              meta: `read ${formatTokenOrZero(tokenSummary.cache_read_tokens)} · creation ${formatTokenOrZero(tokenSummary.cache_creation_tokens)}`,
            },
            {
              label: "非缓存输入",
              value: formatTokenAmount(tokenSummary.input_tokens),
              meta: "prompt input（不含 cache）",
            },
            {
              label: "输出",
              value: formatTokenAmount(tokenSummary.output_tokens),
              meta: "completion output",
            },
          ]}
        />
      ) : null}
      <div className="eval-results-layout section-gap">
        <Card title="用例结果分布" className="eval-panel-card eval-panel-flush">
          <div className="card-body">
            <div className="row-between">
              <div>
                <h2 className="card-title">{counts.resolved} / {totalCases} 个用例已解决</h2>
                <p className="card-subtitle">按数据集注册的评分口径统计，分母与口径就近展示</p>
              </div>
              <Tag color={results?.is_final ? "success" : "processing"}>
                {progressPercent}% 已结束
              </Tag>
            </div>
            <div style={{ marginTop: 16 }}>
              <StackedProgress counts={counts} total={totalCases} />
            </div>
            <div className="eval-result-actions">
              <Button onClick={onOpenCases}>打开用例明细</Button>
            </div>
          </div>
        </Card>
        <BaselineQualityCard
          comparison={comparison}
          loading={comparisonLoading}
          error={comparisonError}
          onRetry={onRetryComparison}
          onOpen={onOpenComparison}
        />
      </div>
      {unknown.length ? (
        <Card title="未知指标类型（安全降级）" className="section-gap eval-panel-card">
          <p className="muted small">
            这些指标声明了前端未注册的 display_kind；页面只展示原始值，不执行动态组件代码，
            对比时也只展示基线原值，不计算差值。
          </p>
          <div className="eval-unknown-metrics">
            {unknown.map((metric) => {
              const delta = deltaByKey.get(metric.metric_key);
              return (
                <div className="eval-unknown-metric" key={metric.metric_key}>
                  <div className="eval-metric-head">
                    <span className="eval-metric-name">{metric.display_name}</span>
                    <Tag>{metric.display_kind}</Tag>
                  </div>
                  <pre className="eval-pre">{JSON.stringify(metric.value, null, 2)}</pre>
                  <div className="muted small">{metric.metric_key} · v{metric.metric_version}</div>
                  {delta ? (
                    <div className="muted small">
                      基线原值：{JSON.stringify(delta.baseline_value)} · 该类型暂不计算差值
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        </Card>
      ) : null}
      {unknown.length === 0 && metrics.length === 0 ? (
        <Card className="section-gap eval-panel-card">
          <EmptyState
            icon="list"
            title="还没有结果指标"
            description="等待用例完成并写入指标快照后再查看。"
          />
        </Card>
      ) : null}
    </>
  );
}

function deltaTone(improvement: MetricDelta["improvement"]): "up" | "down" | "flat" {
  if (improvement === true) return "up";
  if (improvement === false) return "down";
  if (improvement && typeof improvement === "object") {
    const values = Object.values(improvement).filter(
      (item): item is boolean => typeof item === "boolean",
    );
    if (values.length > 0 && values.every(Boolean)) return "up";
    if (values.length > 0 && values.every((item) => !item)) return "down";
  }
  return "flat";
}

function formatSignedNumber(value: number, digits: number): string {
  const sign = value > 0 ? "+" : value < 0 ? "−" : "";
  return `${sign}${Math.abs(value).toFixed(digits)}`;
}

function formatSignedMetric(kind: string, delta: number, unit: string | null): string {
  const sign = delta > 0 ? "+" : delta < 0 ? "−" : "";
  const unitKey = (unit ?? "").trim().toLowerCase();
  if (kind === "tokens" || (kind === "number" && unitKey === "tokens")) {
    return `${sign}${Math.abs(delta) === 0 ? "0" : formatTokenAmount(Math.abs(delta))}`;
  }
  if (kind === "usd" || (kind === "number" && unitKey === "usd")) {
    return `${sign}${formatUsd(Math.abs(delta))}`;
  }
  if (kind === "percentage") return `${formatSignedNumber(delta * 100, 1)} pp`;
  if (kind === "number") return formatSignedNumber(delta, 2).replace(/\.00$/, "");
  if (kind === "cny") {
    return `${delta > 0 ? "+" : delta < 0 ? "−" : ""}${formatMoney(Math.abs(delta))}`;
  }
  if (kind === "ms") {
    return `${delta > 0 ? "+" : delta < 0 ? "−" : ""}${formatDuration(Math.abs(delta))}`;
  }
  return unit ? `${formatSignedNumber(delta, 2)} ${unit}` : formatSignedNumber(delta, 2);
}

function formatDeltaText(delta: MetricDelta): string {
  const value = delta.delta;
  if (value === null || value === undefined) return "—";
  if (typeof value === "number") {
    return formatSignedMetric(delta.display_kind, value, delta.unit);
  }
  const isDuration = delta.unit === "ms" || delta.metric_key.includes("duration");
  return Object.entries(value)
    .map(([key, item]) => {
      if (isDuration) {
        const sign = item > 0 ? "+" : item < 0 ? "−" : "";
        return `${key} ${sign}${formatDuration(Math.abs(item))}`;
      }
      return `${key} ${formatSignedMetric(delta.display_kind, item, delta.unit)}`;
    })
    .join(" · ");
}

function MetricDeltaLine({ delta }: { delta: MetricDelta | undefined }) {
  if (!delta) return null;
  if (!delta.comparable) {
    return (
      <div className="eval-metric-delta flat">
        <Tooltip title={delta.incomparable_reason ?? "该指标不可直接比较"}>
          <Tag color="warning" style={{ marginInlineEnd: 0 }}>不可比</Tag>
        </Tooltip>
      </div>
    );
  }
  return (
    <div className={`eval-metric-delta ${deltaTone(delta.improvement)}`}>
      <span className="eval-metric-delta-value">{formatDeltaText(delta)}</span>
      <span className="eval-metric-delta-base">
        基线 {formatMetricDisplay(delta.display_kind, delta.baseline_value, delta.unit)}
      </span>
    </div>
  );
}

const qualityCardTitle = (
  <div>
    <div>质量摘要</div>
    <div className="muted" style={{ fontSize: 11, fontWeight: 400 }}>
      相对同配置基线
    </div>
  </div>
);

interface BaselineQualityCardProps {
  comparison: BaselineComparison | undefined;
  loading: boolean;
  error: Error | null;
  onRetry: () => void;
  onOpen: () => void;
}

function BaselineQualityCard(props: BaselineQualityCardProps) {
  const { comparison, loading, error, onRetry, onOpen } = props;
  if (error) {
    return (
      <Card title={qualityCardTitle} className="eval-quality-card">
        <QueryError error={error} onRetry={onRetry} />
      </Card>
    );
  }
  if (loading && !comparison) {
    return (
      <Card title={qualityCardTitle} className="eval-quality-card">
        <Skeleton active paragraph={{ rows: 5 }} />
      </Card>
    );
  }
  const baseline = comparison?.baseline ?? null;
  const deltas = comparison?.metric_deltas ?? [];
  const main =
    deltas.find((item) => item.metric_key === "resolved_rate") ??
    deltas.find((item) => item.display_kind === "percentage") ??
    deltas[0];
  if (!baseline || !main) {
    return (
      <Card title={qualityCardTitle} className="eval-quality-card">
        <EmptyState
          icon="sparkles"
          title="暂无可比基线"
          description={
            comparison?.empty_state?.message ??
            "还没有同配置的最终评测可作基线；不会自动选择不可比评测。"
          }
          compact
        />
        <div className="eval-quality-actions">
          <Button size="small" onClick={onOpen}>手动选择基线</Button>
        </div>
      </Card>
    );
  }
  const changedConfigs = (comparison?.configuration_differences ?? []).filter((row) => row.changed).length;
  return (
    <Card
      title={qualityCardTitle}
      className="eval-quality-card"
      extra={
        <Tag color={comparison?.is_final ? "success" : "processing"}>
          {comparison?.is_final ? "相对可比基线" : "快照对比"}
        </Tag>
      }
    >
      <div className="eval-quality-hero">
        <span className="eval-quality-value">
          {formatMetricDisplay(main.display_kind, main.current_value, main.unit)}
        </span>
        <span className={`eval-quality-delta ${main.comparable ? deltaTone(main.improvement) : "flat"}`}>
          {main.comparable ? formatDeltaText(main) : "不可比"}
        </span>
        <span className="muted small">
          {main.display_name} · 基线 {formatMetricDisplay(main.display_kind, main.baseline_value, main.unit)}
        </span>
      </div>
      <SummaryList
        items={[
          ["基线", baseline.name],
          ["基线完成", formatTime(baseline.finished_at)],
          [
            "用例集合",
            comparison?.case_set.comparable
              ? "一致"
              : `${comparison?.case_set.current_count} vs ${comparison?.case_set.baseline_count}`,
          ],
          ["配置差异", `${changedConfigs} 项`],
        ]}
      />
      <p className="eval-quality-reason">
        <Icon name="sparkles" size={13} />
        <span>{comparison?.recommendation?.reason ?? "手动选择的基线"}</span>
      </p>
      {comparison && !comparison.comparable ? (
        <Alert
          type="warning"
          showIcon
          message="指标不可直接比较"
          description={comparison.incomparable_reasons.join("；")}
        />
      ) : null}
      <div className="eval-quality-actions">
        <Button size="small" onClick={onOpen}>查看完整对比</Button>
      </div>
    </Card>
  );
}

interface BaselineCompareModalProps {
  open: boolean;
  onClose: () => void;
  comparison: BaselineComparison | undefined;
  loading: boolean;
  error: Error | null;
  onRetry: () => void;
  baselineRunId: string | null;
  onSelectBaseline: (runId: string | null) => void;
}

function BaselineCompareModal(props: BaselineCompareModalProps) {
  const { open, onClose, comparison, loading, error, onRetry, baselineRunId, onSelectBaseline } = props;
  const baseline = comparison?.baseline ?? null;
  const candidates = comparison?.candidates ?? [];
  const highlights = (comparison?.metric_deltas ?? []).slice(0, 3);
  const options = [
    { value: "auto", label: baseline ? `自动推荐（${baseline.name}）` : "自动推荐" },
    ...candidates.map((candidate) => ({
      value: candidate.id,
      label: `${candidate.name} · ${formatTime(candidate.finished_at)}${candidate.comparable ? "" : " · 用例集不同"}`,
    })),
  ];
  if (baseline && !options.some((option) => option.value === baseline.id)) {
    options.push({ value: baseline.id, label: baseline.name });
  }
  const metricColumns: TableColumnsType<MetricDelta> = [
    {
      title: "指标",
      dataIndex: "display_name",
      width: 230,
      render: (_value: unknown, item: MetricDelta) => (
        <div className="compare-metric-name">
          <strong>{item.display_name}</strong>
          <span className="muted small">
            {item.metric_key} · v{item.metric_version ?? "—"} ·{" "}
            {directionLabels[item.direction] ?? item.direction}
          </span>
        </div>
      ),
    },
    {
      title: "当前",
      width: 150,
      render: (_value: unknown, item: MetricDelta) => (
        <span className="mono">{formatMetricDisplay(item.display_kind, item.current_value, item.unit)}</span>
      ),
    },
    {
      title: "基线",
      width: 150,
      render: (_value: unknown, item: MetricDelta) => (
        <span className="mono">{formatMetricDisplay(item.display_kind, item.baseline_value, item.unit)}</span>
      ),
    },
    {
      title: "差值",
      width: 180,
      render: (_value: unknown, item: MetricDelta) =>
        item.comparable ? (
          <span className={`compare-delta ${deltaTone(item.improvement)}`}>{formatDeltaText(item)}</span>
        ) : (
          <Tag color="warning">不可比</Tag>
        ),
    },
    {
      title: "可比性",
      width: 230,
      render: (_value: unknown, item: MetricDelta) =>
        item.comparable ? (
          <Tag color="success">可比</Tag>
        ) : (
          <Tooltip title={item.incomparable_reason ?? "指标不可直接比较"}>
            <Tag color="warning">不可比</Tag>
          </Tooltip>
        ),
    },
  ];
  const configColumns: TableColumnsType<ConfigurationDifference> = [
    {
      title: "配置项",
      dataIndex: "label",
      width: 210,
      render: (_value: unknown, row: ConfigurationDifference) => (
        <div className="compare-metric-name">
          <strong>{row.label}</strong>
          <span className="muted small">{row.category}</span>
        </div>
      ),
    },
    {
      title: "当前评测",
      render: (_value: unknown, row: ConfigurationDifference) => (
        <span className="mono small">{row.current}</span>
      ),
    },
    {
      title: "基线",
      render: (_value: unknown, row: ConfigurationDifference) => (
        <span className="mono small">{row.baseline}</span>
      ),
    },
    {
      title: "状态",
      width: 170,
      render: (_value: unknown, row: ConfigurationDifference) => {
        if (row.incomparable) {
          return (
            <Tooltip title={row.note ?? "该字段不可比"}>
              <Tag color="warning">不可比</Tag>
            </Tooltip>
          );
        }
        if (row.changed) {
          return (
            <Tooltip title={row.note ?? "配置不同"}>
              <Tag color="processing">不同</Tag>
            </Tooltip>
          );
        }
        return <Tag>一致</Tag>;
      },
    },
  ];
  return (
    <Modal
      open={open}
      onCancel={onClose}
      width={1120}
      title={
        <div>
          <div>与基线对比</div>
          <div className="muted" style={{ fontSize: 11, fontWeight: 400 }}>
            同数据集、同 Agent 组合的上一次评测
          </div>
        </div>
      }
      footer={<Button onClick={onClose}>关闭</Button>}
      destroyOnHidden
    >
      <div className="compare-toolbar">
        <div className="compare-baseline-picker">
          <span className="muted small">基线</span>
          <Select
            value={baselineRunId ?? "auto"}
            onChange={(value) => onSelectBaseline(value === "auto" ? null : String(value))}
            options={options}
            style={{ minWidth: 380 }}
            placeholder="选择基线评测"
          />
        </div>
        {baseline ? (
          <Tag color={comparison?.manual ? "default" : "success"}>
            {comparison?.manual ? "手动基线" : "自动推荐"}
          </Tag>
        ) : null}
      </div>
      {loading ? (
        <Skeleton active paragraph={{ rows: 8 }} />
      ) : error ? (
        <QueryError error={error} onRetry={onRetry} />
      ) : !comparison ? null : (
        <>
          {comparison.recommendation ? (
            <Alert
              className="compare-banner"
              type="info"
              showIcon
              icon={<Icon name="sparkles" size={15} />}
              message={comparison.recommendation.reason}
              description={
                baseline ? `基线：${baseline.name} · ${formatTime(baseline.finished_at)}` : undefined
              }
            />
          ) : null}
          {!comparison.is_final ? (
            <Alert
              className="compare-banner"
              type="warning"
              showIcon
              message="当前结果尚未固化"
              description="当前展示的是快照指标；最终结果写入后差值可能变化。"
            />
          ) : null}
          {!comparison.comparable ? (
            <Alert
              className="compare-banner"
              type="warning"
              showIcon
              message="指标不可直接比较"
              description={comparison.incomparable_reasons.join("；")}
            />
          ) : null}
          {baseline ? (
            <>
              {highlights.length ? (
                <div className="compare-highlights">
                  {highlights.map((item, index) => (
                    <div className="compare-highlight" key={item.metric_key}>
                      <div className="compare-highlight-head">
                        <span>{item.display_name}</span>
                        <Icon name={index === 1 ? "check" : index === 2 ? "database" : "sparkles"} size={14} />
                      </div>
                      <div className={`compare-highlight-value ${item.comparable ? deltaTone(item.improvement) : "flat"}`}>
                        {item.comparable ? formatDeltaText(item) : "不可比"}
                      </div>
                      <div className="compare-highlight-meta">
                        {formatMetricDisplay(item.display_kind, item.current_value, item.unit)} vs{" "}
                        {formatMetricDisplay(item.display_kind, item.baseline_value, item.unit)}
                      </div>
                    </div>
                  ))}
                </div>
              ) : null}
              <section className="compare-section">
                <div className="compare-section-head">
                  <h3>指标差值</h3>
                  <span className="muted small">
                    当前 {comparison.case_set.current_count} 个用例 vs 基线{" "}
                    {comparison.case_set.baseline_count} 个用例
                  </span>
                </div>
                <Table<MetricDelta>
                  rowKey="metric_key"
                  size="small"
                  columns={metricColumns}
                  dataSource={comparison.metric_deltas}
                  pagination={false}
                  scroll={{ x: 940 }}
                />
              </section>
              <section className="compare-section">
                <div className="compare-section-head">
                  <h3>配置差异</h3>
                  <span className="muted small">
                    {comparison.configuration_differences.filter((row) => row.changed).length} 项不同
                  </span>
                </div>
                <Table<ConfigurationDifference>
                  rowKey="key"
                  size="small"
                  columns={configColumns}
                  dataSource={comparison.configuration_differences}
                  pagination={false}
                  rowClassName={(row) =>
                    row.incomparable ? "compare-row-incomparable" : row.changed ? "compare-row-changed" : ""
                  }
                />
              </section>
            </>
          ) : (
            <EmptyState
              icon="sparkles"
              title="暂无可比基线"
              description={comparison.empty_state?.message ?? "没有同配置的最终评测可作基线。"}
            />
          )}
        </>
      )}
    </Modal>
  );
}

interface ConfigPanelProps {
  config: EvalConfigSnapshot | undefined;
  loading: boolean;
  error: Error | null;
  onRetry: () => void;
  promptSuffix?: string | null;
  maxTurns?: number | null;
  agentTimeoutSeconds?: number | null;
}

const FALLBACK_REASON_LABELS: Record<string, string> = {
  provider_spot_reclaim: "连续 spot 回收",
  inventory_insufficient: "spot 库存不足",
  price_above_threshold: "spot 价格超阈值",
};

function fallbackReasonLabel(reason: string | null | undefined): string {
  return (reason && FALLBACK_REASON_LABELS[reason]) || reason || "spot 供给失败";
}

function FallbackSummary({
  fallback,
}: {
  fallback: EvalConfigSnapshot["spot_fallback"];
}) {
  if (!fallback) return <>未触发</>;
  if (fallback.active) {
    return (
      <Space size={6} wrap>
        <Tag color="warning">已回退</Tag>
        <span>
          {fallback.from_pool_name ?? "spot"} → {fallback.to_pool_name ?? "固定/按量"}
        </span>
        <span className="small muted">
          {fallbackReasonLabel(fallback.reason)} · 连续{" "}
          {fallback.failures || fallback.supply_blocks} 次
        </span>
      </Space>
    );
  }
  if (fallback.suppressed_reason) {
    return (
      <span className="small muted">
        回退未启用 · {fallback.suppressed_reason}
      </span>
    );
  }
  return <>未触发</>;
}

function ConfigPanel({
  config,
  loading,
  error,
  onRetry,
  promptSuffix,
  maxTurns,
  agentTimeoutSeconds,
}: ConfigPanelProps) {
  if (error) {
    return <Card className="section-gap"><QueryError error={error} onRetry={onRetry} /></Card>;
  }
  if (loading || !config) {
    return <Card className="section-gap"><Skeleton active paragraph={{ rows: 10 }} /></Card>;
  }
  const assetRows = config.assets.items.map((item, index) => ({
    key: `${String(item.asset_type ?? "asset")}-${String(item.path ?? index)}`,
    asset_type: String(item.asset_type ?? "asset"),
    name: String(item.name ?? ""),
    path: String(item.path ?? ""),
    content_digest: typeof item.content_digest === "string" ? item.content_digest : null,
  }));
  return (
    <>
      <div className="grid grid-2 section-gap">
        <Card title="执行组合" className="eval-panel-card">
          <p className="card-subtitle" style={{ padding: "0 0 12px" }}>
            创建评测时冻结的输入快照
          </p>
          <SummaryList
            items={[
              ["数据集", config.dataset ? `${config.dataset.dataset_name ?? config.dataset.dataset_slug} · ${config.dataset.version}` : "合成评测"],
              ["数据集来源", config.dataset ? `${config.dataset.source_uri || "—"} @ ${config.dataset.source_revision}` : "—"],
              ["适配器版本", config.dataset?.adapter_version ?? "—"],
              ["用例数", config.dataset ? `${config.dataset.case_count} 个` : "—"],
              ["Runtime", `${config.runtime.key ?? "—"} ${config.runtime.version ?? ""}`],
              ["模型", config.model ? `${config.model.model_name} · ${config.model.provider}` : config.model ? "—" : "未绑定模型"],
              ["模型凭据", config.model ? (config.model.is_temporary ? "临时模型，评测结束按策略销毁" : "平台模型网关托管") : "—"],
              ["资源池", config.resource_pool ? `${config.resource_pool.name} · ${config.resource_pool.provisioning_mode}` : "—"],
              ["资源回退", <FallbackSummary fallback={config.spot_fallback} />],
              ["Agent 资产", `${config.assets.asset_count ?? 0} 项 / ${config.assets.file_count ?? 0} 个文件`],
              ["资产 Ref", config.assets.requested_ref ?? "—"],
              ["解析 commit", config.assets.resolved_commit ?? "—"],
              [
                "附加指令",
                promptSuffix ? (
                  <span style={{ whiteSpace: "pre-wrap" }}>{promptSuffix}</span>
                ) : (
                  "未设置"
                ),
              ],
              ["最大轮次", `${maxTurns ?? 200} 轮`],
            ]}
          />
        </Card>
        <Card title="执行策略" className="eval-panel-card">
          <p className="card-subtitle" style={{ padding: "0 0 12px" }}>
            超时、重试、容量与镜像
          </p>
          <SummaryList
            items={[
              ["单用例超时", formatSeconds(config.execution.case_timeout_seconds)],
              [
                "Agent 超时",
                agentTimeoutSeconds != null
                  ? formatSeconds(agentTimeoutSeconds)
                  : `${formatSeconds(1800)}（默认）`,
              ],
              ["失败重试上限", `${config.execution.max_attempts} 次`],
              ["分片大小", `${config.execution.shard_size} 用例 / 次 dispatch`],
              ["请求并发", String(config.execution.requested_concurrency)],
              ["有效并发", config.execution.effective_concurrency !== null ? String(config.execution.effective_concurrency) : "—"],
              ["排队原因", config.execution.queue_reason ?? "—"],
              ["执行镜像", shortDigest(config.execution.execution_image_digest)],
              ["评分镜像", shortDigest(config.execution.scoring_image_digest)],
              ["任务清单", shortDigest(config.execution.task_manifest_digest)],
            ]}
          />
        </Card>
        <Card title="模型预算" className="eval-panel-card">
          <SummaryList
            items={[
              ["预算", formatMoney(config.budget.model_budget_cny)],
              ["已花费", formatMoney(config.budget.budget_spent_cny)],
              ["剩余", formatMoney(config.budget.budget_remaining_cny)],
              ["预算版本", `v${config.budget.budget_version}`],
              ["暂停原因", config.budget.pause_reason ?? "—"],
            ]}
          />
        </Card>
        <Card title="一致性预检" className="eval-panel-card">
          <SummaryList
            items={[
              ["有效并发", config.consistency.effective_concurrency !== null ? String(config.consistency.effective_concurrency) : "—"],
              ["阻塞项", String(config.consistency.blockers.length)],
              ["警告", String(config.consistency.warnings.length)],
            ]}
          />
          {config.consistency.warnings.length ? (
            <div className="eval-issue-list">
              {config.consistency.warnings.map((warning, index) => (
                <Alert
                  key={`${String(warning.code ?? index)}`}
                  type="warning"
                  showIcon
                  message={String(warning.message ?? warning.code ?? "警告")}
                  description={warning.details ? <pre className="eval-pre">{JSON.stringify(warning.details, null, 2)}</pre> : undefined}
                />
              ))}
            </div>
          ) : null}
          {config.consistency.blockers.length ? (
            <div className="eval-issue-list">
              {config.consistency.blockers.map((blocker, index) => (
                <Alert
                  key={`${String(blocker.code ?? index)}`}
                  type="error"
                  showIcon
                  message={String(blocker.message ?? blocker.code ?? "阻塞项")}
                />
              ))}
            </div>
          ) : null}
        </Card>
      </div>

      <Card title="Agent 资产快照" className="section-gap eval-panel-card">
        <p className="muted small">
          {config.assets.snapshot_id ?? "无资产快照"} · 树摘要 {shortDigest(config.assets.tree_digest)} · 包摘要{" "}
          {shortDigest(config.assets.bundle_digest)} · {config.assets.bundle_size ?? 0} B
        </p>
        <Table
          rowKey="key"
          size="small"
          dataSource={assetRows}
          pagination={false}
          columns={[
            { title: "类型", dataIndex: "asset_type", width: 100, render: (value: string) => <Tag>{value}</Tag> },
            { title: "资产", dataIndex: "name" },
            { title: "路径", dataIndex: "path", render: (value: string) => <span className="mono small">{value}</span> },
            {
              title: "摘要",
              dataIndex: "content_digest",
              width: 150,
              render: (value: string | null) => <span className="mono small">{shortDigest(value)}</span>,
            },
          ]}
          locale={{ emptyText: <EmptyState icon="boxes" title="本次评测没有冻结 Agent 资产" compact /> }}
        />
      </Card>

      <Card title="指标口径" className="section-gap eval-panel-card">
        <Table
          rowKey="id"
          size="small"
          dataSource={config.metrics}
          pagination={false}
          columns={[
            { title: "指标", dataIndex: "display_name" },
            { title: "Key", dataIndex: "metric_key", render: (value: string) => <span className="mono small">{value}</span> },
            {
              title: "展示",
              dataIndex: "display_kind",
              width: 100,
              render: (value: string) => (
                <Tooltip title={value}>
                  <Tag>{displayKindLabels[value] ?? value}</Tag>
                </Tooltip>
              ),
            },
            {
              title: "方向",
              dataIndex: "direction",
              width: 120,
              render: (value: string) => directionLabel(value),
            },
            {
              title: "分母口径",
              dataIndex: "denominator_policy",
              render: (value: string | null) => denominatorPolicyLabel(value),
            },
            { title: "公式", dataIndex: "formula_text", render: (value: string | null) => <span className="small muted">{value ?? "—"}</span> },
          ]}
          locale={{ emptyText: <EmptyState icon="sparkles" title="数据集没有注册指标定义" compact /> }}
        />
      </Card>
    </>
  );
}

interface EventsPanelProps {
  runId: string;
  state: EvalEventsState;
  caseKeys: Map<string, string>;
  shards: EvaluationShard[];
  terminal: boolean;
  onOpenCase: (caseRunId: string, attempt?: number | null) => void;
}

const shardStatusMeta: Record<string, { label: string; color: string }> = {
  pending: { label: "待派发", color: "default" },
  processing: { label: "派发中", color: "processing" },
  sent: { label: "已派发", color: "success" },
  failed: { label: "派发失败", color: "error" },
};

function EventsPanel({ runId, state, caseKeys, shards, terminal, onOpenCase }: EventsPanelProps) {
  const [older, setOlder] = useState<EvaluationEvent[]>([]);
  const [cursor, setCursor] = useState<number | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [olderError, setOlderError] = useState<Error | null>(null);

  useEffect(() => {
    setOlder([]);
    setCursor(null);
    setHasMore(false);
    setLoadingOlder(false);
    setOlderError(null);
  }, [runId]);

  useEffect(() => {
    if (older.length === 0 && cursor === null && state.olderCursor !== null) {
      setCursor(state.olderCursor);
      setHasMore(state.hasOlder);
    }
  }, [state.olderCursor, state.hasOlder, older.length, cursor]);

  const displayed = useMemo(
    () => mergeEvents(older, state.events).slice().reverse(),
    [older, state.events],
  );
  const heartbeats = useMemo(
    () => displayed.filter((event) => event.event_type === "case.heartbeat").slice(0, 8),
    [displayed],
  );

  const shardColumns: TableColumnsType<EvaluationShard> = [
    {
      title: "分片",
      dataIndex: "shard_id",
      render: (value: string | null) => <span className="mono small">{value ?? "—"}</span>,
    },
    { title: "Attempt", dataIndex: "attempt", width: 76 },
    {
      title: "Outbox",
      dataIndex: "status",
      width: 96,
      render: (value: string) => {
        const meta = shardStatusMeta[value] ?? { label: value, color: "default" };
        return <Tag color={meta.color}>{meta.label}</Tag>;
      },
    },
    {
      title: "GitHub",
      dataIndex: "github_status",
      width: 84,
      render: (value: number | null) => (value ? `HTTP ${value}` : "—"),
    },
    {
      title: "派发时间",
      dataIndex: "dispatched_at",
      width: 160,
      render: (value: string | null) => <span className="small">{formatTime(value)}</span>,
    },
    {
      title: "最近错误",
      dataIndex: "last_error",
      ellipsis: true,
      render: (value: string | null) => <span className="small">{value ?? "—"}</span>,
    },
  ];

  const loadOlder = async () => {
    const before = cursor ?? state.olderCursor;
    if (!before) return;
    setLoadingOlder(true);
    setOlderError(null);
    try {
      const page = await fetchEvaluationEvents(runId, { beforeId: before, limit: 100 });
      setOlder((current) => mergeEvents(current, page.items));
      setCursor(page.has_more ? page.next_cursor : null);
      setHasMore(page.has_more);
    } catch (error) {
      setOlderError(error instanceof Error ? error : new Error("加载更早事件失败"));
    } finally {
      setLoadingOlder(false);
    }
  };

  const columns: TableColumnsType<EvaluationEvent> = [
    {
      title: "时间",
      dataIndex: "occurred_at",
      width: 180,
      render: (value: string | null) => <span className="small mono">{formatTime(value)}</span>,
    },
    {
      title: "类型",
      dataIndex: "event_type",
      width: 190,
      render: (value: string) => (
        <Space direction="vertical" size={0}>
          <Tag color={value.includes("failed") || value.includes("timeout") ? "error" : value.includes("completed") || value.includes("resumed") ? "success" : "processing"}>
            {value}
          </Tag>
          <span className="small muted">{EVENT_TYPE_LABELS[value] ?? ""}</span>
        </Space>
      ),
    },
    {
      title: "事件",
      key: "summary",
      render: (_value, record) => <span>{eventSummary(record, caseKeys)}</span>,
    },
    {
      title: "关联对象",
      key: "object",
      width: 220,
      render: (_value, record) => {
        const label = record.case_run_id ? caseKeys.get(record.case_run_id) ?? record.case_run_id : "评测";
        return (
          <span className="mono small">
            {label}
            {record.attempt_no ? ` · attempt ${record.attempt_no}` : ""}
          </span>
        );
      },
    },
    {
      title: "",
      key: "open",
      width: 90,
      render: (_value, record) =>
        record.case_run_id ? (
          <Button
            size="small"
            type="link"
            onClick={() => onOpenCase(record.case_run_id as string, record.attempt_no)}
          >
            查看用例
          </Button>
        ) : null,
    },
  ];

  return (
    <>
      <div className="eval-events-grid section-gap">
        <Card className="eval-panel-card eval-panel-flush">
          <div className="card-header">
            <div>
              <h2 className="card-title">分片派发对账</h2>
              <p className="card-subtitle">
                每个 dispatch_key 的 outbox 状态与 GitHub 响应；用于核对“用例已创建但未派发”。
              </p>
            </div>
          </div>
          <Table<EvaluationShard>
            rowKey="dispatch_key"
            size="small"
            dataSource={shards}
            columns={shardColumns}
            pagination={false}
            locale={{
              emptyText: (
                <EmptyState
                  icon="boxes"
                  title="没有分片派发记录"
                  description="评测创建后，分片 outbox 会出现在这里。"
                  compact
                />
              ),
            }}
          />
        </Card>
        <Card className="eval-panel-card eval-panel-flush">
          <div className="card-header">
            <div>
              <h2 className="card-title">Attempt 心跳时间线</h2>
              <p className="card-subtitle">运行中用例的最近心跳；完整历史在下方事件日志。</p>
            </div>
          </div>
          <div className="eval-heartbeat-timeline">
            {heartbeats.length ? (
              <Timeline
                items={heartbeats.map((event) => ({
                  key: event.id,
                  children: (
                    <div>
                      <div>
                        <span className="mono small">
                          {event.case_run_id
                            ? caseKeys.get(event.case_run_id) ?? event.case_run_id
                            : "评测"}
                        </span>
                        <span className="muted small"> · attempt {event.attempt_no ?? "?"}</span>
                      </div>
                      <div className="table-secondary small">
                        序号 {payloadValue(event.payload.sequence)} · 进度{" "}
                        {payloadValue(event.payload.progress)} · {formatTime(event.occurred_at)}
                      </div>
                    </div>
                  ),
                }))}
              />
            ) : (
              <EmptyState
                icon="pulse"
                title="暂无运行中心跳"
                description="用例进入执行后，Runner 心跳会出现在这里。"
                compact
              />
            )}
          </div>
        </Card>
      </div>
      <Card className="eval-panel-card eval-panel-flush">
        <div className="card-header">
          <div>
            <h2 className="card-title">评测事件日志</h2>
            <p className="card-subtitle">用于排查调度、预算、取消、重试与轨迹处理问题；事件来自数据库游标回放</p>
          </div>
          <div className="card-actions">
            <LiveBadge state={state} terminal={terminal} />
            <Button
              size="small"
              loading={loadingOlder}
              disabled={!hasMore && cursor === null}
              onClick={() => void loadOlder()}
            >
              加载更早事件
            </Button>
          </div>
        </div>
        {olderError ? <QueryError error={olderError} onRetry={() => void loadOlder()} /> : null}
        <Table<EvaluationEvent>
          rowKey="id"
          size="small"
          loading={state.loading}
          dataSource={displayed}
          columns={columns}
          pagination={false}
          expandable={{
            expandedRowRender: (record) => (
              <pre className="eval-pre">{JSON.stringify(record.payload, null, 2)}</pre>
            ),
            rowExpandable: (record) => Object.keys(record.payload).length > 0,
          }}
          locale={{
            emptyText: (
              <EmptyState
                icon="pulse"
                title="还没有事件"
                description="评测创建、派发、预算、取消与用例回调都会写入事件日志。"
                compact
              />
            ),
          }}
        />
        </Card>
    </>
  );
}

interface CaseDrawerProps {
  open: boolean;
  caseId: string | null;
  caseQuery: {
    data: EvalCaseDetail | undefined;
    isLoading: boolean;
    error: Error | null;
    refetch: () => void;
  };
  testsQuery: {
    data: { attempt: number | null; items: CaseTestResult[]; summary: Record<string, number> } | undefined;
    isLoading: boolean;
    error: Error | null;
    refetch: () => void;
  };
  selectedAttempt: number | null;
  onAttemptChange: (attempt: number) => void;
  onClose: () => void;
  onRetry: () => void;
  retrying: boolean;
}

const testColumns: TableColumnsType<CaseTestResult> = [
  {
    title: "组",
    dataIndex: "test_group",
    width: 78,
    render: (value: string) => (
      <Tag color={value === "F2P" ? "blue" : value === "P2P" ? "purple" : "default"}>{value}</Tag>
    ),
  },
  {
    title: "测试",
    dataIndex: "test_name",
    render: (_value, record) => (
      <div>
        <div className="mono small">{record.test_name}</div>
        <div className="muted small">
          {record.suite_name}
          {record.file_path ? ` · ${record.file_path}${record.line_no ? `:${record.line_no}` : ""}` : ""}
        </div>
      </div>
    ),
  },
  {
    title: "结果",
    dataIndex: "outcome",
    width: 90,
    render: (value: string) => (
      <Tag color={value === "passed" ? "success" : value === "failed" ? "error" : value === "error" ? "warning" : "default"}>
        {value}
      </Tag>
    ),
  },
  {
    title: "原生状态",
    dataIndex: "native_status",
    width: 110,
    render: (value: string) => <span className="small">{value || "—"}</span>,
  },
  {
    title: "耗时",
    dataIndex: "duration_ms",
    width: 90,
    render: (value: number | null) => formatDuration(value),
  },
  {
    title: "失败日志",
    key: "log",
    width: 110,
    render: (_value, record) =>
      record.failure_message || record.log_object_key ? <span className="small">展开查看</span> : <span className="muted small">—</span>,
  },
];

function CaseDrawer({
  open,
  caseId,
  caseQuery,
  testsQuery,
  selectedAttempt,
  onAttemptChange,
  onClose,
  onRetry,
  retrying,
}: CaseDrawerProps) {
  const navigate = useNavigate();
  const [retryConfirmOpen, setRetryConfirmOpen] = useState(false);
  const [logRecord, setLogRecord] = useState<CaseTestResult | null>(null);
  const detail = caseQuery.data;
  const selectedSummary =
    detail && selectedAttempt !== null ? attemptsSummary(detail.attempts, selectedAttempt) : null;
  const retryBlocked = detail?.retry.reason
    ? retryBlockedLabels[detail.retry.reason] ?? detail.retry.reason
    : null;

  useEffect(() => {
    if (!open) {
      setRetryConfirmOpen(false);
      setLogRecord(null);
    }
  }, [open]);

  return (
    <>
      <Drawer
        open={open}
        onClose={onClose}
        width={960}
        title={
          caseId && detail
            ? `${detail.case.case_key} · attempt ${selectedAttempt ?? detail.case.latest_attempt_no}`
            : "用例详情"
        }
      >
        {caseQuery.error ? (
          <QueryError error={caseQuery.error} onRetry={caseQuery.refetch} />
        ) : caseQuery.isLoading || !detail ? (
          <Skeleton active paragraph={{ rows: 8 }} />
        ) : (
          <div className="case-drawer">
            <div className="case-drawer-head">
              <Space wrap>
                {statusTag(detail.case.execution_status, executionStatusMeta)}
                {statusTag(detail.case.result_status, resultStatusMeta)}
                {statusTag(detail.case.trace_status, traceStatusMeta)}
                <span className="muted small">
                  最新 attempt {detail.case.latest_attempt_no} / 上限 {detail.run.max_attempts}
                </span>
                <span className="muted small">单用例超时 {formatSeconds(detail.run.case_timeout_seconds)}</span>
                {detail.run.agent_timeout_seconds != null ? (
                  <span className="muted small">
                    Agent 超时 {formatSeconds(detail.run.agent_timeout_seconds)}
                  </span>
                ) : null}
              </Space>
              {detail.retry.retryable ? (
                <Button type="primary" loading={retrying} onClick={() => setRetryConfirmOpen(true)}>
                  重试该用例
                </Button>
              ) : (
                <span className="muted small">{retryBlocked ?? "当前状态不可重试"}</span>
              )}
            </div>

            {(() => {
              const failure = failureView(
                detail.case.failure,
                detail.case.error_code,
                detail.case.error_summary,
              );
              if (!failure) return null;
              return (
                <Alert
                  type={failure.tone}
                  showIcon
                  message={
                    <Space wrap size={[8, 4]}>
                      <span>{failure.label}</span>
                      {failure.httpStatus ? <Tag>HTTP {failure.httpStatus}</Tag> : null}
                      {failure.retryable === true ? (
                        <Tag color="warning">可重试</Tag>
                      ) : failure.retryable === false ? (
                        <Tag>永久失败</Tag>
                      ) : null}
                    </Space>
                  }
                  description={
                    <div className="case-failure-detail">
                      {failure.message ? (
                        <div className="case-failure-message" title={failure.message}>
                          {failure.attempts.length > 0 && failure.message.includes("：")
                            ? failure.message.slice(0, failure.message.indexOf("："))
                            : failure.message}
                        </div>
                      ) : (
                        <div className="muted small">
                          {failure.attempts.length > 0
                            ? "平台未收到汇总原文；逐次尝试如下。"
                            : "平台未收到上游原文；请打开轨迹查看详情。"}
                        </div>
                      )}
                      {failure.attempts.length > 0 ? (
                        <div className="case-failure-attempts">
                          <div className="case-failure-attempts-title">
                            安装尝试（{failure.attempts.length}）
                          </div>
                          {failure.attempts.map((attempt) => (
                            <div className="case-failure-attempt" key={attempt.attempt}>
                              <span className="case-failure-attempt-no">第 {attempt.attempt} 次</span>
                              <Tag color={attempt.transient ? "warning" : "error"}>
                                {attempt.transient ? "瞬态" : "确定性"}
                              </Tag>
                              <span className="case-failure-attempt-code mono">
                                {attempt.code === "unknown" ? "未识别错误码" : attempt.code}
                              </span>
                              <span
                                className="case-failure-attempt-summary"
                                title={attempt.summary}
                              >
                                {attempt.summary.replace(/^\[[^\]]+\]\s*/, "")}
                              </span>
                            </div>
                          ))}
                        </div>
                      ) : null}
                      <Space wrap size="middle">
                        {failure.requestId ? (
                          <Typography.Text className="mono small" copyable>
                            request_id {failure.requestId}
                          </Typography.Text>
                        ) : null}
                        <Button
                          size="small"
                          type="link"
                          onClick={() =>
                            navigate(
                              `/evals/${encodeURIComponent(detail.run.id)}/cases/${encodeURIComponent(
                                detail.case.id,
                              )}/trace?attempt=${
                                selectedAttempt ?? detail.case.latest_attempt_no
                              }`,
                            )
                          }
                        >
                          查看轨迹
                        </Button>
                      </Space>
                    </div>
                  }
                />
              );
            })()}

            <div className="case-drawer-section">
              <div className="case-drawer-title">Attempt 历史</div>
              <div className="attempt-list">
                {detail.attempts.map((attempt) => (
                  <button
                    type="button"
                    key={attempt.id}
                    className={`attempt-chip ${attempt.attempt_no === selectedAttempt ? "active" : ""}`}
                    onClick={() => onAttemptChange(attempt.attempt_no)}
                  >
                    <span>attempt {attempt.attempt_no}</span>
                    {statusTag(attempt.status, attemptStatusMeta)}
                    <span className="muted small">{formatDuration(attempt.duration_ms)}</span>
                  </button>
                ))}
                {detail.attempts.length === 0 ? <span className="muted small">没有 attempt 记录</span> : null}
              </div>
              {selectedSummary ? <TestSummaryChips summary={selectedSummary} /> : null}
            </div>

            {testsQuery.error ? (
              <QueryError error={testsQuery.error} onRetry={testsQuery.refetch} />
            ) : (
              <Table<CaseTestResult>
                rowKey="id"
                size="small"
                loading={testsQuery.isLoading}
                dataSource={testsQuery.data?.items ?? []}
                columns={testColumns}
                pagination={{ pageSize: 20, hideOnSinglePage: true }}
                expandable={{
                  rowExpandable: (record) => Boolean(record.failure_message || record.log_object_key),
                  expandedRowRender: (record) => (
                    <div className="case-log-panel">
                      {record.failure_message ? (
                        <pre className="eval-pre">{record.failure_message}</pre>
                      ) : (
                        <div className="muted small">该测试没有失败信息，仅保留对象引用。</div>
                      )}
                      {record.log_object_key ? (
                        <div className="case-log-object">
                          <span className="muted small">日志对象</span>
                          <Typography.Text className="mono small" copyable>
                            {record.log_object_key}
                          </Typography.Text>
                          <Button size="small" onClick={() => setLogRecord(record)}>
                            查看日志引用
                          </Button>
                        </div>
                      ) : null}
                    </div>
                  ),
                }}
                locale={{
                  emptyText: (
                    <EmptyState
                      icon="terminal"
                      title={selectedAttempt ? "该 attempt 没有测试打点" : "没有可展示的 attempt"}
                      description="测试级打点在 Runner 上传评分报告后写入；未知类型会安全降级展示。"
                      compact
                    />
                  ),
                }}
              />
            )}

            <div className="case-drawer-section">
              <div className="case-drawer-title">轨迹与对象</div>
              <SummaryList
                items={[
                  ["轨迹状态", statusTag(detail.case.trace_status, traceStatusMeta)],
                  ["会话轨迹", detail.case.trace_status === "ready" ? "轨迹已就绪，可进入会话查看" : "轨迹尚未就绪或已降级，仍可查看降级原因"],
                  ["测试日志", testsQuery.data?.items.find((item) => item.log_object_key)?.log_object_key ?? "—"],
                  ["最近更新", formatTime(detail.case.updated_at)],
                ]}
              />
              <Button
                type="primary"
                icon={<Icon name="list" size={14} />}
                onClick={() =>
                  navigate(
                    `/evals/${encodeURIComponent(detail.run.id)}/cases/${encodeURIComponent(detail.case.id)}/trace?attempt=${
                      selectedAttempt ?? detail.case.latest_attempt_no
                    }`,
                  )
                }
              >
                打开会话轨迹
              </Button>
            </div>
          </div>
        )}
      </Drawer>

      <Modal
        open={retryConfirmOpen}
        title="重试该用例"
        okText="创建新 attempt"
        cancelText="取消"
        confirmLoading={retrying}
        onOk={() => {
          setRetryConfirmOpen(false);
          onRetry();
        }}
        onCancel={() => setRetryConfirmOpen(false)}
      >
        <Alert
          type="info"
          showIcon
          style={{ marginBottom: 16 }}
          message="重试只创建新 attempt，不删除旧证据"
          description="旧 attempt 的轨迹、测试打点与失败日志保留；新 attempt 会重新派发到资源池执行。"
        />
        <SummaryList
          items={[
            ["用例", detail?.case.case_key ?? "—"],
            ["当前 attempt", detail ? `${detail.case.latest_attempt_no}` : "—"],
            ["新 attempt", detail ? `${detail.case.latest_attempt_no + 1}` : "—"],
            ["attempt 上限", detail ? `${detail.run.max_attempts}` : "—"],
          ]}
        />
      </Modal>

      <Modal
        open={Boolean(logRecord)}
        title="失败日志引用"
        footer={<Button onClick={() => setLogRecord(null)}>关闭</Button>}
        onCancel={() => setLogRecord(null)}
      >
        {logRecord ? (
          <div className="case-log-modal">
            <div className="muted small">失败信息</div>
            <pre className="eval-pre">{logRecord.failure_message ?? "（没有内联失败信息）"}</pre>
            <div className="muted small">对象键</div>
            <Typography.Text className="mono small" copyable>
              {logRecord.log_object_key ?? "—"}
            </Typography.Text>
            <div className="muted small" style={{ marginTop: 12 }}>
              浏览器不允许直接读取对象存储；该引用用于在受权限控制的运维入口定位完整日志。
            </div>
          </div>
        ) : null}
      </Modal>
    </>
  );
}