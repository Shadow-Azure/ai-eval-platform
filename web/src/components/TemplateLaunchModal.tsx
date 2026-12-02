import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { Alert, Button, Descriptions, Modal, message } from "antd";
import { useNavigate } from "react-router-dom";
import type {
  EvalLaunchProgress,
  EvalTemplate,
  LaunchPhaseView,
  LaunchTemplateResponse,
} from "../api/evalTemplates";
import {
  fetchActiveEvalLaunches,
  fetchEvalLaunch,
  launchEvalTemplate,
} from "../api/evalTemplates";
import type { PreflightIssue } from "../api/evaluations";
import { ApiError } from "../api/types";
import { useAuth } from "../app/auth";
import { Icon } from "./Icon";
import {
  TemplateBlockerList,
  caseSelectionLabel,
  costEstimateLabel,
  executionSummary,
  imageDependencyDetail,
  imageDependencyLabel,
  retryLabel,
  selfEvolutionLabel,
  selfEvolutionTokenLabel,
  templatePreflightBlockers,
} from "./TemplateBits";

interface TemplateLaunchModalProps {
  template: EvalTemplate | null;
  open: boolean;
  onClose: () => void;
}

type LaunchMode = "confirm" | "progress" | "done" | "failed";

interface LaunchErrorInfo {
  code: string;
  message: string;
  retryable: boolean;
  requestId?: string | null;
  details?: Record<string, unknown> | null;
  blockers?: PreflightIssue[];
}

interface StoredLaunch {
  launchId: string;
  key: string;
}

const STORAGE_PREFIX = "dsh.evalLaunch.";
const FALLBACK_STEPS: LaunchPhaseView[] = [
  {
    key: "accepted",
    label: "启动请求已受理",
    status: "pending",
    started_at: null,
    finished_at: null,
    duration_seconds: null,
  },
  {
    key: "resolving_assets",
    label: "解析 Agent 资产",
    status: "pending",
    started_at: null,
    finished_at: null,
    duration_seconds: null,
  },
  {
    key: "checking_images",
    label: "校验镜像与环境",
    status: "pending",
    started_at: null,
    finished_at: null,
    duration_seconds: null,
  },
  {
    key: "creating_run",
    label: "创建评测并派发",
    status: "pending",
    started_at: null,
    finished_at: null,
    duration_seconds: null,
  },
];

function issuesFromDetails(
  details: Record<string, unknown> | null | undefined,
  key: "blockers" | "warnings",
): PreflightIssue[] {
  const raw = details && Array.isArray(details[key]) ? details[key] : [];
  return raw.map((entry) => {
    const item = (entry ?? {}) as Record<string, unknown>;
    return {
      code: typeof item.code === "string" ? item.code : "",
      message: typeof item.message === "string" ? item.message : "",
      field: typeof item.field === "string" ? item.field : undefined,
      details:
        typeof item.details === "object" && item.details !== null
          ? (item.details as Record<string, unknown>)
          : undefined,
    };
  });
}

function newIdempotencyKey(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `launch-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function storedLaunchKey(templateId: string): string {
  return `${STORAGE_PREFIX}${templateId}`;
}

function readStoredLaunch(templateId: string): StoredLaunch | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(storedLaunchKey(templateId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredLaunch>;
    if (typeof parsed.launchId !== "string" || typeof parsed.key !== "string") {
      window.localStorage.removeItem(storedLaunchKey(templateId));
      return null;
    }
    return { launchId: parsed.launchId, key: parsed.key };
  } catch {
    return null;
  }
}

function writeStoredLaunch(templateId: string, launch: StoredLaunch): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(storedLaunchKey(templateId), JSON.stringify(launch));
  } catch {
    // Storage can be unavailable (private mode); the in-memory state still works.
  }
}

function clearStoredLaunch(templateId: string): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(storedLaunchKey(templateId));
  } catch {
    // ignore
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

function isAbortError(error: unknown): boolean {
  return error instanceof DOMException && error.name === "AbortError";
}

function isTransient(error: unknown): boolean {
  if (!(error instanceof ApiError)) return false;
  if (error.code === "network_error") return true;
  if (error.status == null) return true;
  return error.status === 504 || error.status === 502 || error.status === 503;
}

function errorFromProgress(progress: EvalLaunchProgress): LaunchErrorInfo {
  const failure = progress.error;
  return {
    code: failure?.code ?? "launch_failed",
    message: failure?.message ?? "启动失败",
    retryable: failure?.retryable ?? false,
    details: failure?.details ?? null,
    blockers: issuesFromDetails(failure?.details, "blockers"),
  };
}

function statusLabel(status: LaunchPhaseView["status"]): string {
  if (status === "done") return "已完成";
  if (status === "running") return "进行中";
  if (status === "failed") return "失败";
  return "等待中";
}

function stepDetail(key: LaunchPhaseView["key"], template: EvalTemplate): string {
  switch (key) {
    case "accepted":
      return "服务端已创建启动任务并返回 202，不再占用浏览器连接";
    case "resolving_assets":
      return `解析 ${template.asset_source_name ?? "Agent 资产"} · ${template.asset_ref ?? "默认 Ref"}，冻结 Agent 资产快照`;
    case "checking_images":
      return `检查 ${template.dataset_case_count || template.case_count} 个镜像、资源池容量与模型凭据`;
    case "creating_run":
      return `写入 eval_run 并派发到 ${template.resource_pool_name ?? "资源池"}`;
    default:
      return "";
  }
}

function optimisticSteps(activeKey: LaunchPhaseView["key"]): LaunchPhaseView[] {
  const order = FALLBACK_STEPS.map((step) => step.key);
  const activeIndex = Math.max(0, order.indexOf(activeKey));
  return FALLBACK_STEPS.map((step, index) => ({
    ...step,
    status:
      index < activeIndex ? "done" : index === activeIndex ? "running" : "pending",
  }));
}

function syncProgress(response: LaunchTemplateResponse): EvalLaunchProgress {
  const now = new Date().toISOString();
  return {
    launch_id: response.launch_id ?? response.run_id ?? "",
    template_id: response.template_id,
    template_version: 0,
    name: null,
    created_by: "",
    phase: "done",
    status: "done",
    terminal: true,
    created: response.created,
    elapsed_seconds: 0,
    progress_percent: 100,
    phases: FALLBACK_STEPS.map((step) => ({ ...step, status: "done" })),
    error: null,
    run_id: response.run_id ?? null,
    status_url: response.status_url ?? null,
    result_url: response.result_url ?? null,
    progress_url: response.progress_url ?? "",
    created_at: now,
    updated_at: now,
    finished_at: now,
  };
}

export function TemplateLaunchModal({
  template,
  open,
  onClose,
}: TemplateLaunchModalProps) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { session } = useAuth();
  const canLaunch = session?.role === "admin";
  // One key per template intent: a retried request reuses it, so a lost
  // response returns the original launch/run instead of creating a second one.
  const launchKeyRef = useRef<{ templateId: string; key: string } | null>(null);
  const [blockers, setBlockers] = useState<PreflightIssue[]>([]);
  const [warnings, setWarnings] = useState<PreflightIssue[]>([]);
  const [launchFailed, setLaunchFailed] = useState(false);
  const [mode, setMode] = useState<LaunchMode>("confirm");
  const [progress, setProgress] = useState<EvalLaunchProgress | null>(null);
  const [launchId, setLaunchId] = useState<string | null>(null);
  const [error, setError] = useState<LaunchErrorInfo | null>(null);
  const [pending, setPending] = useState(false);
  const [recovering, setRecovering] = useState(false);
  const [startedAt, setStartedAt] = useState<number>(Date.now());
  const [clock, setClock] = useState<number>(Date.now());
  const pollErrorsRef = useRef(0);

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ["eval-templates"] });
    void queryClient.invalidateQueries({ queryKey: ["evaluations"] });
  };

  const clearIntent = (templateId: string | null | undefined) => {
    if (templateId) clearStoredLaunch(templateId);
    launchKeyRef.current = null;
  };

  const applyProgress = (next: EvalLaunchProgress) => {
    setProgress(next);
    if (next.phase === "done") {
      setMode("done");
      setError(null);
      setRecovering(false);
      clearIntent(next.template_id);
      invalidate();
      return true;
    }
    if (next.phase === "failed") {
      setMode("failed");
      setError(errorFromProgress(next));
      setRecovering(false);
      clearIntent(next.template_id);
      return true;
    }
    setMode("progress");
    return false;
  };

  // Different templates share this mounted component; reset the state machine
  // when the target changes so one template's progress never leaks into another.
  const activeTemplateIdRef = useRef<string | null>(null);
  useEffect(() => {
    if (!template) return;
    if (activeTemplateIdRef.current && activeTemplateIdRef.current !== template.id) {
      setMode("confirm");
      setProgress(null);
      setLaunchId(null);
      setError(null);
      setBlockers([]);
      setWarnings([]);
      setLaunchFailed(false);
      launchKeyRef.current = null;
    }
    activeTemplateIdRef.current = template.id;
  }, [template?.id]);

  // Reset the confirmation state when the modal opens for a template, and
  // resume a launch whose modal was closed while it ran in the background.
  useEffect(() => {
    if (!open) return;
    setBlockers(template ? templatePreflightBlockers(template) : []);
    setWarnings([]);
    setLaunchFailed(false);
    if (!template || mode !== "confirm") return;
    const stored = readStoredLaunch(template.id);
    let cancelled = false;
    const controller = new AbortController();
    const resume = async () => {
      let next: EvalLaunchProgress | null = null;
      if (stored) {
        try {
          next = await fetchEvalLaunch(stored.launchId, controller.signal);
        } catch (resumeError) {
          if (isAbortError(resumeError)) return;
          // The stored launch is gone/expired; fall back to the server's
          // active list, which also covers a different browser/session.
          clearStoredLaunch(template.id);
        }
      }
      if (!next) {
        const active = await fetchActiveEvalLaunches(
          template.id,
          controller.signal,
        );
        next = active[0] ?? null;
      }
      if (cancelled || !next) return;
      launchKeyRef.current = { templateId: template.id, key: stored?.key ?? "" };
      setLaunchId(next.launch_id);
      setStartedAt(Date.now() - Math.round(next.elapsed_seconds * 1000));
      writeStoredLaunch(template.id, {
        launchId: next.launch_id,
        key: stored?.key ?? "",
      });
      const terminal = applyProgress(next);
      if (!terminal) setMode("progress");
    };
    void resume().catch((resumeError) => {
      if (!cancelled && !isAbortError(resumeError)) {
        // No resumable launch is the normal confirmation path.
      }
    });
    return () => {
      cancelled = true;
      controller.abort();
    };
    // ``mode`` is intentionally excluded: the resume must run only for a fresh
    // confirmation, not every time the progress state advances.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, template?.id, template?.version, template?.preflight?.status]);

  // Local elapsed clock; the progress payload refreshes the authoritative
  // elapsed time, but the seconds counter should move between polls.
  useEffect(() => {
    if (mode !== "progress" || !open) return;
    setClock(Date.now());
    const timer = window.setInterval(() => setClock(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [mode, open]);

  // Poll the launch progress until a terminal phase. A poll error never turns
  // into a launch failure: the server-side job may still be running.
  useEffect(() => {
    if (!open || mode !== "progress" || !launchId) return;
    let cancelled = false;
    let timer: number | undefined;
    const controller = new AbortController();
    const poll = async () => {
      try {
        const next = await fetchEvalLaunch(launchId, controller.signal);
        if (cancelled) return;
        pollErrorsRef.current = 0;
        const terminal = applyProgress(next);
        if (terminal) return;
      } catch (pollError) {
        if (cancelled || isAbortError(pollError)) return;
        pollErrorsRef.current += 1;
      }
      if (!cancelled) {
        const delay = pollErrorsRef.current > 8 ? 3000 : 1200;
        timer = window.setTimeout(poll, delay);
      }
    };
    timer = window.setTimeout(poll, 600);
    return () => {
      cancelled = true;
      controller.abort();
      if (timer) window.clearTimeout(timer);
    };
    // ``applyProgress`` is stable enough for this effect; it only uses setters
    // and the query client.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, mode, launchId]);

  const handleLaunchError = (launchError: unknown, target: EvalTemplate) => {
    const api = launchError instanceof ApiError ? launchError : null;
    const nextBlockers = api ? issuesFromDetails(api.details, "blockers") : [];
    if (nextBlockers.length) {
      setBlockers(nextBlockers);
      setWarnings(api ? issuesFromDetails(api.details, "warnings") : []);
      setLaunchFailed(true);
      setMode("confirm");
      return;
    }
    setMode("failed");
    setRecovering(false);
    setError({
      code:
        api?.code ??
        (api?.status ? `http_${api.status}` : "launch_failed"),
      message:
        launchError instanceof Error ? launchError.message : "启动失败",
      retryable: api
        ? api.status == null || api.status >= 500 || api.code === "network_error"
        : true,
      requestId: api?.requestId,
      details: api?.details ?? null,
      blockers: [],
    });
    clearIntent(target.id);
  };

  const beginLaunch = async (
    target: EvalTemplate,
    key: string,
    allowRecovery: boolean,
  ): Promise<void> => {
    setPending(true);
    setRecovering(false);
    setError(null);
    try {
      const response = await launchEvalTemplate(target.id, {}, key, { async: true });
      if (response.launch_id) {
        setLaunchId(response.launch_id);
        writeStoredLaunch(target.id, { launchId: response.launch_id, key });
        if (response.terminal) {
          const next = await fetchEvalLaunch(response.launch_id);
          applyProgress(next);
        } else {
          setMode("progress");
        }
        return;
      }
      if (response.run_id) {
        // Synchronous fallback (backend without the async contract, or a
        // completed replay): the run already exists.
        setProgress(syncProgress(response));
        setMode("done");
        clearIntent(target.id);
        invalidate();
        return;
      }
    } catch (launchError) {
      if (allowRecovery && isTransient(launchError)) {
        // A gateway 504 does not mean the launch failed. Before replaying the
        // idempotent POST, look for an accepted launch of this template; the
        // key replay below returns the same launch even if the response was
        // lost, so neither path creates a second run.
        setRecovering(true);
        await sleep(1200);
        try {
          const active = await fetchActiveEvalLaunches(target.id);
          if (active.length > 0) {
            const next = active[0];
            setLaunchId(next.launch_id);
            writeStoredLaunch(target.id, { launchId: next.launch_id, key });
            applyProgress(next);
            return;
          }
        } catch {
          // Fall through to the same-key replay.
        }
        await beginLaunch(target, key, false);
        return;
      }
      handleLaunchError(launchError, target);
    } finally {
      setPending(false);
    }
  };

  const startLaunch = (target: EvalTemplate) => {
    if (pending || mode !== "confirm") return;
    if (
      !launchKeyRef.current ||
      launchKeyRef.current.templateId !== target.id ||
      !launchKeyRef.current.key
    ) {
      launchKeyRef.current = { templateId: target.id, key: newIdempotencyKey() };
    }
    const key = launchKeyRef.current.key;
    setMode("progress");
    setProgress(null);
    setLaunchId(null);
    setError(null);
    setStartedAt(Date.now());
    setClock(Date.now());
    pollErrorsRef.current = 0;
    void beginLaunch(target, key, true);
  };

  const retryLaunch = () => {
    if (!template) return;
    clearIntent(template.id);
    setBlockers([]);
    setWarnings([]);
    setLaunchFailed(false);
    setProgress(null);
    setLaunchId(null);
    setError(null);
    const key = newIdempotencyKey();
    launchKeyRef.current = { templateId: template.id, key };
    setMode("progress");
    setStartedAt(Date.now());
    setClock(Date.now());
    pollErrorsRef.current = 0;
    void beginLaunch(template, key, true);
  };

  const closeModal = () => {
    if (mode === "progress") {
      message.info("启动已转入后台，完成后会出现在评测列表");
    } else if (mode === "done" || mode === "failed") {
      clearIntent(template?.id);
      // A terminal state belongs to one intent; reopening should offer a fresh
      // confirmation instead of replaying the finished launch.
      setMode("confirm");
      setProgress(null);
      setLaunchId(null);
      setError(null);
    }
    onClose();
  };

  const viewRun = () => {
    const runId = progress?.run_id;
    if (!runId) return;
    clearIntent(template?.id);
    onClose();
    navigate(`/evals/${runId}`);
  };

  if (!template) return null;

  const blocked = blockers.length > 0;
  const activeKey = progress?.phase ?? "accepted";
  const steps = progress?.phases?.length
    ? progress.phases
    : optimisticSteps(activeKey);
  const elapsed = Math.max(
    progress?.elapsed_seconds ?? 0,
    Math.max(0, Math.floor((clock - startedAt) / 1000)),
  );
  const percent =
    mode === "done" ? 100 : progress?.progress_percent ?? (pending ? 8 : 12);
  const phaseLabel =
    steps.find((step) => step.status === "failed")?.label ??
    steps.find((step) => step.status === "running")?.label ??
    "启动请求已受理";

  const title =
    mode === "confirm"
      ? blocked
        ? "启动被阻断"
        : `从「${template.name}」启动？`
      : mode === "done"
        ? "评测已创建"
        : mode === "failed"
          ? "启动失败"
          : "启动评测";

  const footer =
    mode === "confirm"
      ? blocked
        ? [
            <Button key="close" onClick={closeModal}>
              关闭
            </Button>,
          ]
        : [
            <Button key="cancel" onClick={closeModal}>
              取消
            </Button>,
            <Button
              key="launch"
              type="primary"
              icon={<Icon name="play" size={13} />}
              loading={pending}
              disabled={!template.enabled || !canLaunch}
              onClick={() => startLaunch(template)}
            >
              确认启动
            </Button>,
          ]
      : mode === "progress"
        ? [
            <Button key="close" onClick={closeModal}>
              关闭窗口
            </Button>,
            <Button key="view" type="primary" disabled>
              查看评测
            </Button>,
          ]
        : mode === "done"
          ? [
              <Button key="close" onClick={closeModal}>
                关闭
              </Button>,
              <Button key="view" type="primary" onClick={viewRun}>
                查看评测
              </Button>,
            ]
          : [
              <Button key="close" onClick={closeModal}>
                关闭
              </Button>,
              error?.retryable ? (
                <Button
                  key="retry"
                  type="primary"
                  icon={<Icon name="refresh" size={13} />}
                  onClick={retryLaunch}
                >
                  重试
                </Button>
              ) : null,
            ];

  return (
    <Modal
      open={open}
      title={title}
      width={680}
      onCancel={closeModal}
      maskClosable={mode === "confirm" || mode === "done" || mode === "failed"}
      footer={footer}
      rootClassName="template-launch-progress-modal"
    >
      {mode === "confirm" ? (
        blocked ? (
          <>
            <TemplateBlockerList
              blockers={blockers}
              title={`发现 ${blockers.length} 个阻断项`}
              description={
                launchFailed
                  ? "启动接口返回了以下阻断项；本次没有创建评测，也没有占用资源。"
                  : "这些依赖在保存时已能判定缺失，确认启动已禁用；修正后才能启动。"
              }
            />
            <Alert
              type="warning"
              showIcon
              style={{ marginTop: 14 }}
              message="本次没有创建评测，也没有占用资源。"
              description="资产加载、容量与模型凭据仍会在下次启动时重新检查；补齐上面的依赖后重试即可。"
            />
            {warnings.length ? (
              <Alert
                type="info"
                showIcon
                style={{ marginTop: 14 }}
                message="其他提示"
                description={
                  <ul style={{ margin: 0, paddingLeft: 18 }}>
                    {warnings.map((warning, index) => (
                      <li key={`${warning.code}-${index}`}>{warning.message}</li>
                    ))}
                  </ul>
                }
              />
            ) : null}
          </>
        ) : (
          <>
            <p className="small muted" style={{ marginTop: 0 }}>
              配置已固化，启动时不再询问；只确认本次费用与容量。
            </p>
            <Descriptions size="small" column={1} bordered labelStyle={{ width: 120 }}>
              <Descriptions.Item label="数据集">
                {template.dataset_name ?? "—"}
                <span className="small muted">
                  {" "}
                  · {template.dataset_version ?? "—"} · {template.case_count} 用例
                </span>
              </Descriptions.Item>
              <Descriptions.Item label="镜像依赖">
                {imageDependencyLabel(template)}
                <div className="small muted">{imageDependencyDetail(template)}</div>
              </Descriptions.Item>
              <Descriptions.Item label="Agent 资产">
                {template.runtime_key} {template.runtime_version ?? ""}
                <div className="small muted">
                  {template.asset_source_name ?? "仅使用 Runtime 内置能力"}
                  {template.asset_source_name
                    ? ` · ${template.asset_ref ?? "默认 Ref"} · ${template.asset_path_count} 项`
                    : ""}
                </div>
              </Descriptions.Item>
              <Descriptions.Item label="模型">
                {template.model_display_name ?? "—"}
                <div className="small muted">
                  {template.model_provider ?? "—"} · {template.model_name ?? "—"} · 启动时换发短期凭据
                </div>
              </Descriptions.Item>
              <Descriptions.Item label="资源池">
                {template.resource_pool_name ?? "—"}
                <div className="small muted">
                  {template.resource_pool_max_capacity != null
                    ? `最大容量 ${template.resource_pool_max_capacity}`
                    : "容量以当前在线 Runner 为准"}
                </div>
              </Descriptions.Item>
              <Descriptions.Item label="自进化上报">
                {selfEvolutionLabel(template)}
                <div className="small muted">
                  {selfEvolutionTokenLabel(template)} ·{" "}
                  {template.self_evolution.enabled
                    ? "启动沿用模板保存的上报目标，不在启动请求里覆盖"
                    : "未启用：本次启动不上报 bad case"}
                </div>
              </Descriptions.Item>
              <Descriptions.Item label="用例与策略">
                {caseSelectionLabel(template)} · {executionSummary(template)}
                <div className="small muted">
                  失败重试：{retryLabel(template)} · 最大轮次 {template.max_turns ?? "默认"} · Agent 超时{" "}
                  {template.agent_timeout_seconds
                    ? `${Math.round(template.agent_timeout_seconds / 60)} 分钟`
                    : "数据集默认"}
                </div>
              </Descriptions.Item>
              <Descriptions.Item label="预计费用">
                {costEstimateLabel(template.estimated_cost)}
                <div className="small muted">
                  {template.estimated_cost?.basis ?? "未填写定价时费用以模型网关实际记账为准"}
                </div>
              </Descriptions.Item>
            </Descriptions>
            {!template.enabled ? (
              <Alert
                type="error"
                showIcon
                style={{ marginTop: 14 }}
                message="模板已停用"
                description="停用的模板不能启动。先启用模板，或编辑后再启动。"
              />
            ) : !canLaunch ? (
              <Alert
                type="warning"
                showIcon
                style={{ marginTop: 14 }}
                message="当前账号没有启动权限"
                description="启动评测需要管理员权限；可以查看模板详情与运行结果。"
              />
            ) : (
              <Alert
                type="warning"
                showIcon
                style={{ marginTop: 14 }}
                message={`这会占用资源池并产生模型费用。${template.prompt_suffix ? "固定附加指令也会随本次启动生效。" : ""}`}
                description="启动时平台会重新解析资产 Ref、检查镜像与容量，再按既有 prepare/create 流程创建评测；失败不会留下半创建的任务。"
              />
            )}
          </>
        )
      ) : (
        <div className="launch-progress" aria-live="polite">
          <div className="launch-progress-hero">
            <div className={`launch-progress-orb ${mode === "done" ? "done" : mode === "failed" ? "failed" : ""}`}>
              {mode === "done" ? (
                <Icon name="check" size={20} />
              ) : mode === "failed" ? (
                <Icon name="alert" size={20} />
              ) : (
                <span className="spinner spinner-lg" aria-hidden="true" />
              )}
            </div>
            <div className="launch-progress-copy">
              <h3>
                {mode === "done"
                  ? "评测已创建"
                  : mode === "failed"
                    ? "启动失败"
                    : "正在启动评测"}
              </h3>
              <p>
                {mode === "done"
                  ? "已派发到执行队列；可以关闭窗口或直接查看评测。"
                  : mode === "failed"
                    ? `在「${phaseLabel}」阶段失败 · ${error?.message ?? "启动失败"}`
                    : `从「${template.name}」启动 · 已用 ${elapsed} 秒`}
              </p>
            </div>
            <span className={`tag ${mode === "done" ? "tag-success" : mode === "failed" ? "tag-danger" : "tag-primary"}`}>
              {mode === "done" ? "已完成" : mode === "failed" ? "失败" : "后台执行"}
            </span>
          </div>
          <div
            className="progress launch-progress-bar"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={percent}
          >
            <span style={{ width: `${percent}%` }} />
          </div>
          <ol className="launch-steps">
            {steps.map((step, index) => (
              <li className={`launch-step ${step.status}`} key={step.key}>
                <span className="launch-step-marker">
                  {step.status === "done" ? (
                    <Icon name="check" size={12} />
                  ) : step.status === "running" ? (
                    <span className="spinner" aria-hidden="true" />
                  ) : (
                    <span className="launch-step-index">{index + 1}</span>
                  )}
                </span>
                <span className="launch-step-copy">
                  <strong>{step.label}</strong>
                  <span>{stepDetail(step.key, template)}</span>
                </span>
                <span className="launch-step-state">{statusLabel(step.status)}</span>
              </li>
            ))}
          </ol>
          {mode === "failed" && error?.blockers?.length ? (
            <div style={{ marginTop: 14 }}>
              <TemplateBlockerList
                blockers={error.blockers}
                title={`发现 ${error.blockers.length} 个阻断项`}
                description="本次没有创建评测；修正后可以重新启动。"
              />
            </div>
          ) : null}
          {mode === "done" ? (
            <div className="banner success" style={{ marginTop: 14 }}>
              <Icon name="check" size={15} />
              <div>
                <strong>评测已创建。</strong> 资产快照与镜像检查结果已冻结；后续执行进度在评测详情查看。
              </div>
            </div>
          ) : mode === "failed" ? (
            <div className="banner danger" style={{ marginTop: 14 }}>
              <Icon name="alert" size={15} />
              <div>
                <strong>
                  错误码：<code>{error?.code ?? "launch_failed"}</code>
                </strong>{" "}
                {error?.message ?? "启动失败"}
                {error?.requestId ? ` · request_id ${error.requestId}` : ""}
                {error?.retryable === false
                  ? "。该问题需要先修正配置，再重新启动。"
                  : "。可以点击「重试」重新发起。"}
              </div>
            </div>
          ) : recovering ? (
            <div className="banner warning" style={{ marginTop: 14 }}>
              <Icon name="clock" size={15} />
              <div>
                <strong>连接中断，正在确认这次启动是否已受理。</strong>{" "}
                平台会用同一幂等键查询或重放，不会重复创建评测。
              </div>
            </div>
          ) : (
            <div className="banner" style={{ marginTop: 14 }}>
              <Icon name="clock" size={15} />
              <div>
                <strong>启动在后台继续执行，关闭此窗口不会中断。</strong>{" "}
                资产解析和镜像校验可能持续数十秒；完成后会出现在评测列表，不再以 504 结束。
              </div>
            </div>
          )}
          {progress?.warnings?.length ? (
            <Alert
              type="info"
              showIcon
              style={{ marginTop: 14 }}
              message="其他提示"
              description={
                <ul style={{ margin: 0, paddingLeft: 18 }}>
                  {progress.warnings.map((warning, index) => (
                    <li key={index}>{warning}</li>
                  ))}
                </ul>
              }
            />
          ) : null}
        </div>
      )}
    </Modal>
  );
}
