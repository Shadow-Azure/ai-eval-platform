import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Alert,
  AutoComplete,
  Button,
  Checkbox,
  Descriptions,
  Drawer,
  Dropdown,
  Form,
  Input,
  InputNumber,
  Modal,
  Radio,
  Select,
  Skeleton,
  Tag,
  Tooltip,
  message,
} from "antd";
import type { FormInstance, MenuProps } from "antd";
import {
  createModelConfig,
  fetchCredentials,
  fetchModelConfigs,
  revokeCredential,
  rotateCredential,
  testModelConfig,
  updateModelConfig,
  type CredentialSummary,
  type ModelConfig,
  type ModelConfigPatch,
} from "../api/models";
import { ApiError } from "../api/types";
import { useAuth } from "../app/auth";
import { EmptyState } from "../components/EmptyState";
import { Icon } from "../components/Icon";
import { PageHeading } from "../components/PageHeading";
import { QueryError } from "../components/QueryError";
import { formatMoney, formatUnitPrice } from "../utils/money";

const PROVIDER_OPTIONS = [
  { value: "openai", label: "OpenAI" },
  { value: "deepseek", label: "DeepSeek" },
  { value: "minimax", label: "MiniMax" },
  { value: "mimo", label: "小米 MiMo" },
  { value: "glm", label: "智谱 GLM" },
  { value: "kimi", label: "Kimi" },
];

const PROVIDER_LABELS: Record<string, string> = Object.fromEntries(
  PROVIDER_OPTIONS.map((item) => [item.value, item.label]),
);

const PROVIDER_INITIALS: Record<string, string> = {
  openai: "OA",
  deepseek: "DS",
  minimax: "MM",
  mimo: "MI",
  glm: "GL",
  kimi: "KM",
};

const API_STYLE_OPTIONS = [
  { value: "openai", label: "OpenAI 兼容（chat/completions）" },
  { value: "anthropic", label: "Anthropic 兼容（messages）" },
];

interface TestResult {
  ok: boolean;
  at: number;
  detail: string;
  code: string | null;
  fields: Record<string, string>;
}

interface ModelFormValues {
  provider: string;
  display_name: string;
  base_url: string;
  model_name: string;
  api_style: string;
  input_price?: number;
  output_price?: number;
  credential_mode?: "new" | "existing";
  credential_id?: string;
  secret?: string;
  output_token_accounting?: string;
  max_output_tokens?: number;
  max_thinking_tokens?: number;
  test_after_save?: boolean;
}

interface RotateFormValues {
  secret: string;
}

function providerLabel(provider: string): string {
  return PROVIDER_LABELS[provider] ?? provider;
}

function providerInitials(provider: string): string {
  return PROVIDER_INITIALS[provider] ?? provider.slice(0, 2).toUpperCase();
}

function providerClass(provider: string): string {
  return PROVIDER_INITIALS[provider] ? `provider-${provider}` : "provider-custom";
}

function apiStyleLabel(style: string): string {
  if (style === "openai") return "OpenAI";
  if (style === "anthropic") return "Anthropic";
  return style;
}

const BUDGET_FIELDS = [
  "output_token_accounting",
  "max_output_tokens",
  "max_thinking_tokens",
] as const;

const ACCOUNTING_OPTIONS = [
  { value: "provider_default", label: "跟随服务商默认（不改动）" },
  { value: "combined", label: "思维链计入输出上限（合并计数）" },
  { value: "separate", label: "思维链单独预算（分开计数）" },
];

const MIN_BUDGET_TOKENS = 1024;
const MAX_BUDGET_TOKENS = 262144;

const FIELD_LABELS: Record<string, string> = {
  base_url: "Base URL",
  secret: "API Key",
  model_name: "模型名",
  display_name: "显示名称",
  api_style: "API 协议",
  credential_id: "凭据",
  provider: "服务商",
  output_token_accounting: "输出上限口径",
  max_output_tokens: "最大输出 Token",
  max_thinking_tokens: "思考预算 Token",
  limits: "输出与思考预算",
};

function fieldLabel(field: string): string {
  return FIELD_LABELS[field] ?? field;
}

function errorMessage(error: unknown): string {
  return error instanceof Error && error.message
    ? error.message
    : "请求控制面时发生未知错误。";
}

function readPrice(pricing: Record<string, unknown>, key: string): number | undefined {
  const value = pricing[key];
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function readLimitInt(limits: Record<string, unknown>, key: string): number | undefined {
  const value = limits[key];
  return typeof value === "number" && Number.isInteger(value) ? value : undefined;
}

function readAccounting(limits: Record<string, unknown>): string {
  const value = limits.output_token_accounting;
  return typeof value === "string" && value ? value : "provider_default";
}

function accountingLabel(accounting: string): string {
  return (
    ACCOUNTING_OPTIONS.find((item) => item.value === accounting)?.label ??
    "跟随服务商默认（不改动）"
  );
}

function formatTokens(value: number): string {
  return value.toLocaleString("zh-CN");
}

function pricingText(pricing: Record<string, unknown>): string | null {
  const input = readPrice(pricing, "input_per_1m");
  const output = readPrice(pricing, "output_per_1m");
  if (input === undefined && output === undefined) return null;
  const parts: string[] = [];
  if (input !== undefined) parts.push(`入 ${formatUnitPrice(input)}/M`);
  if (output !== undefined) parts.push(`出 ${formatUnitPrice(output)}/M`);
  return parts.join(" · ");
}

function formatDateTime(value: string | null): string {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : date.toLocaleString("zh-CN");
}

function formatRelative(value: string | null): string {
  if (!value) return "尚未使用";
  const time = new Date(value).getTime();
  if (Number.isNaN(time)) return "尚未使用";
  const diff = Date.now() - time;
  if (diff < 60_000) return "刚刚使用";
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)} 分钟前使用`;
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)} 小时前使用`;
  return `${Math.floor(diff / 86_400_000)} 天前使用`;
}

function credentialState(config: ModelConfig): "revoked" | "temporary" | "active" {
  if (config.credential?.revoked_at) return "revoked";
  if (config.is_temporary) return "temporary";
  return "active";
}

function stateTag(config: ModelConfig) {
  if (!config.credential) return <span className="tag tag-warning">缺少凭据</span>;
  const state = credentialState(config);
  if (state === "revoked") return <span className="tag tag-danger">已撤销</span>;
  if (state === "temporary") return <span className="tag tag-primary">临时配置</span>;
  return <span className="tag tag-success">正常</span>;
}

function applyServerError(
  error: unknown,
  form: FormInstance<ModelFormValues>,
  setError: (value: { message: string; code: string | null } | null) => void,
): void {
  if (error instanceof ApiError) {
    const entries = Object.entries(error.fields);
    if (entries.length) {
      form.setFields(
        entries.map(([name, text]) => ({
          name: name as keyof ModelFormValues,
          errors: [text],
        })),
      );
    }
    setError({ message: error.message, code: error.code });
    return;
  }
  setError({ message: errorMessage(error), code: null });
}

function ModelConfigDrawer({
  open,
  mode,
  config,
  credentials,
  onClose,
  onSaved,
}: {
  open: boolean;
  mode: "create" | "edit";
  config: ModelConfig | null;
  credentials: CredentialSummary[];
  onClose: () => void;
  onSaved: (saved: ModelConfig, testAfterSave: boolean) => Promise<void>;
}) {
  const [form] = Form.useForm<ModelFormValues>();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<{ message: string; code: string | null } | null>(null);
  const credentialMode = Form.useWatch("credential_mode", form) ?? "new";
  const accounting = Form.useWatch("output_token_accounting", form) ?? "provider_default";
  const maxOutput = Form.useWatch("max_output_tokens", form) ?? undefined;
  const maxThinking = Form.useWatch("max_thinking_tokens", form) ?? undefined;
  const replyAvailable =
    accounting === "combined" && maxOutput !== undefined && maxThinking !== undefined
      ? Math.max(0, maxOutput - maxThinking)
      : maxOutput;
  const budgetEnv = [
    maxOutput !== undefined ? `CLAUDE_CODE_MAX_OUTPUT_TOKENS=${maxOutput}` : null,
    maxThinking !== undefined ? `MAX_THINKING_TOKENS=${maxThinking}` : null,
  ].filter((item): item is string => item !== null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    form.resetFields();
    if (mode === "edit" && config) {
      form.setFieldsValue({
        provider: config.provider,
        display_name: config.display_name,
        base_url: config.base_url,
        model_name: config.model_name,
        api_style: config.api_style,
        input_price: readPrice(config.pricing, "input_per_1m"),
        output_price: readPrice(config.pricing, "output_per_1m"),
        credential_id: config.credential_id ?? undefined,
        output_token_accounting: readAccounting(config.limits),
        max_output_tokens: readLimitInt(config.limits, "max_output_tokens"),
        max_thinking_tokens: readLimitInt(config.limits, "max_thinking_tokens"),
        test_after_save: true,
      });
    } else {
      form.setFieldsValue({
        provider: "openai",
        api_style: "openai",
        credential_mode: "new",
        output_token_accounting: "provider_default",
        test_after_save: true,
      });
    }
  }, [config, form, mode, open]);

  function close(): void {
    form.resetFields();
    onClose();
  }

  async function submit(): Promise<void> {
    let values: ModelFormValues;
    try {
      values = await form.validateFields();
    } catch {
      return;
    }
    const output = values.max_output_tokens;
    const thinking = values.max_thinking_tokens;
    if (thinking !== undefined && output === undefined) {
      form.setFields([
        {
          name: "max_output_tokens",
          errors: ["设置思考预算时请同时填写最大输出 Token"],
        },
      ]);
      return;
    }
    if (
      values.output_token_accounting === "combined" &&
      output !== undefined &&
      thinking !== undefined &&
      output <= thinking
    ) {
      form.setFields([
        {
          name: "max_thinking_tokens",
          errors: ["合并计数时思考预算必须小于最大输出 Token"],
        },
      ]);
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const pricing: Record<string, number> = {};
      const limits: Record<string, unknown> =
        mode === "edit" && config ? { ...config.limits } : {};
      for (const key of BUDGET_FIELDS) delete limits[key];
      if (
        values.output_token_accounting &&
        values.output_token_accounting !== "provider_default"
      ) {
        limits.output_token_accounting = values.output_token_accounting;
      }
      if (typeof values.max_output_tokens === "number") {
        limits.max_output_tokens = values.max_output_tokens;
      }
      if (typeof values.max_thinking_tokens === "number") {
        limits.max_thinking_tokens = values.max_thinking_tokens;
      }
      if (typeof values.input_price === "number") {
        pricing.input_per_1m = values.input_price;
      }
      if (typeof values.output_price === "number") {
        pricing.output_per_1m = values.output_price;
      }
      let saved: ModelConfig;
      if (mode === "create") {
        const base = {
          provider: values.provider.trim(),
          display_name: values.display_name.trim(),
          base_url: values.base_url.trim(),
          model_name: values.model_name.trim(),
          api_style: values.api_style,
          pricing,
          ...(Object.keys(limits).length ? { limits } : {}),
        };
        saved =
          values.credential_mode === "existing"
            ? await createModelConfig({ ...base, credential_id: values.credential_id })
            : await createModelConfig({ ...base, secret: values.secret });
      } else {
        if (!config) return;
        const patch: ModelConfigPatch = {
          provider: values.provider.trim(),
          display_name: values.display_name.trim(),
          base_url: values.base_url.trim(),
          model_name: values.model_name.trim(),
          api_style: values.api_style,
          pricing,
          limits,
        };
        if (values.credential_id && values.credential_id !== config.credential_id) {
          patch.credential_id = values.credential_id;
        }
        saved = await updateModelConfig(config.id, patch);
      }
      form.resetFields();
      await onSaved(saved, values.test_after_save !== false);
    } catch (caught) {
      applyServerError(caught, form, setError);
    } finally {
      setSaving(false);
    }
  }

  const credentialOptions = credentials.map((item) => ({
    value: item.id,
    disabled: Boolean(item.revoked_at) && item.id !== config?.credential_id,
    label: `${providerLabel(item.provider)} · ${item.secret_mask}${
      item.revoked_at ? " · 已撤销" : ""
    }`,
  }));

  return (
    <Drawer
      title={mode === "create" ? "添加模型凭据" : "编辑模型配置"}
      width={540}
      open={open}
      onClose={close}
      maskClosable={!saving}
      footer={
        <div className="drawer-footer">
          <Button onClick={close} disabled={saving}>
            取消
          </Button>
          <Button type="primary" loading={saving} onClick={() => void submit()}>
            {mode === "create" ? "验证并保存" : "保存配置"}
          </Button>
        </div>
      }
    >
      {error ? (
        <Alert
          type="error"
          showIcon
          message={error.message}
          description={error.code ? <span className="mono">{error.code}</span> : null}
          style={{ marginBottom: 16 }}
        />
      ) : null}
      <Form form={form} layout="vertical">
        <Form.Item
          name="provider"
          label="服务商"
          rules={[{ required: true, message: "请选择或输入服务商" }]}
        >
          <AutoComplete
            options={PROVIDER_OPTIONS}
            placeholder="deepseek / openai / minimax"
            filterOption={(input, option) =>
              String(option?.label ?? "").toLowerCase().includes(input.toLowerCase()) ||
              String(option?.value ?? "").toLowerCase().includes(input.toLowerCase())
            }
          >
            <Input />
          </AutoComplete>
        </Form.Item>
        <Form.Item
          name="display_name"
          label="显示名称"
          rules={[{ required: true, message: "请输入显示名称" }]}
        >
          <Input placeholder="DeepSeek Production" maxLength={200} />
        </Form.Item>
        <Form.Item
          name="base_url"
          label="Base URL"
          rules={[
            { required: true, message: "请输入 Base URL" },
            { pattern: /^https?:\/\//, message: "必须以 http:// 或 https:// 开头" },
          ]}
          extra="平台会按所选协议向该地址发送一条最小模型请求做连通性测试。"
        >
          <Input className="mono" placeholder="https://api.deepseek.com/v1" maxLength={500} />
        </Form.Item>
        <Form.Item
          name="model_name"
          label="模型名"
          rules={[{ required: true, message: "请输入模型名" }]}
        >
          <Input placeholder="deepseek-chat" maxLength={200} />
        </Form.Item>
        <Form.Item
          name="api_style"
          label="API 协议"
          rules={[{ required: true, message: "请选择 API 协议" }]}
        >
          <Select options={API_STYLE_OPTIONS} />
        </Form.Item>
        <div className="field-row">
          <Form.Item name="input_price" label="输入价格（CNY / 1M tokens）">
            <InputNumber min={0} step={0.1} style={{ width: "100%" }} placeholder="0" />
          </Form.Item>
          <Form.Item name="output_price" label="输出价格（CNY / 1M tokens）">
            <InputNumber min={0} step={0.1} style={{ width: "100%" }} placeholder="0" />
          </Form.Item>
        </div>
        {mode === "create" ? (
          <>
            <Form.Item name="credential_mode" label="API Key 来源">
              <Radio.Group>
                <Radio.Button value="new">本次新建凭据</Radio.Button>
                <Radio.Button value="existing">使用已有凭据</Radio.Button>
              </Radio.Group>
            </Form.Item>
            {credentialMode === "existing" ? (
              <Form.Item
                name="credential_id"
                label="已有凭据"
                rules={[{ required: true, message: "请选择已有凭据" }]}
                extra="仅可选择未撤销的模型凭据。"
              >
                <Select
                  options={credentialOptions.filter((item) => !item.disabled)}
                  placeholder="选择凭据"
                />
              </Form.Item>
            ) : (
              <Form.Item
                name="secret"
                label="API Key"
                rules={[{ required: true, message: "请输入 API Key" }]}
                extra="只写不读：不会进入 URL、本地存储或查询缓存。"
              >
                <Input.Password
                  className="mono"
                  autoComplete="new-password"
                  placeholder="sk-…"
                  maxLength={4096}
                />
              </Form.Item>
            )}
          </>
        ) : (
          <Form.Item
            name="credential_id"
            label="绑定凭据"
            extra="默认保持当前凭据；选择其他凭据会改变后续评测使用的 Key。"
          >
            <Select allowClear options={credentialOptions} placeholder="保持当前凭据" />
          </Form.Item>
        )}
        {mode === "edit" && config?.credential?.revoked_at ? (
          <Alert
            type="warning"
            showIcon
            message="当前凭据已撤销"
            description="先在列表中执行「替换 Key」恢复凭据，或在此改绑其他凭据。"
            style={{ marginBottom: 16 }}
          />
        ) : null}
        <div
          style={{
            marginTop: 18,
            paddingTop: 14,
            borderTop: "1px solid var(--line)",
          }}
        >
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "flex-start",
              gap: 12,
            }}
          >
            <div>
              <strong>输出与思考预算</strong>
              <div className="small muted">
                可选。不同服务商对 max_tokens 的口径不同；留空沿用运行时默认。
              </div>
            </div>
            <Tag>高级</Tag>
          </div>
          <Form.Item
            name="output_token_accounting"
            label="输出上限口径"
            style={{ marginTop: 12, marginBottom: 4 }}
          >
            <Select options={ACCOUNTING_OPTIONS} />
          </Form.Item>
          <div className="small muted" style={{ marginBottom: 10 }}>
            qwen3.8-flash 等合并计数模型：max_tokens 同时限制回复与思维链；分开计数模型把思考预算单独处理，具体以服务商为准。
          </div>
          {accounting === "combined" &&
          maxOutput !== undefined &&
          maxThinking === undefined ? (
            <div className="small" style={{ color: "var(--warning)", marginBottom: 10 }}>
              未填写思考预算时，Claude Code 会把思考预算设为最大输出 - 1，可能只剩 1 token 给回复；建议显式填写。
            </div>
          ) : null}
          <div className="field-row">
            <Form.Item
              name="max_output_tokens"
              label="最大输出 Token"
              extra="写入 CLAUDE_CODE_MAX_OUTPUT_TOKENS"
            >
              <InputNumber
                min={MIN_BUDGET_TOKENS}
                max={MAX_BUDGET_TOKENS}
                step={1024}
                style={{ width: "100%" }}
                placeholder="运行时默认"
              />
            </Form.Item>
            <Form.Item
              name="max_thinking_tokens"
              label="思考预算 Token"
              extra="写入 MAX_THINKING_TOKENS"
            >
              <InputNumber
                min={MIN_BUDGET_TOKENS}
                max={MAX_BUDGET_TOKENS}
                step={1024}
                style={{ width: "100%" }}
                placeholder="运行时默认"
              />
            </Form.Item>
          </div>
          <div
            className="review-box"
            style={{ background: "var(--canvas)", borderRadius: 8, padding: 12 }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", gap: 12 }}>
              <span className="small muted">预算口径</span>
              <span className="tag tag-primary">{accountingLabel(accounting)}</span>
            </div>
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                gap: 12,
                marginTop: 7,
              }}
            >
              <span className="small muted">预计回复可用</span>
              <strong>
                {replyAvailable !== undefined
                  ? `${formatTokens(replyAvailable)} token`
                  : "运行时默认"}
              </strong>
            </div>
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                gap: 12,
                marginTop: 7,
              }}
            >
              <span className="small muted">写入 Runner</span>
              <span
                className="mono small"
                style={{ textAlign: "right", whiteSpace: "pre-line" }}
              >
                {budgetEnv.length ? budgetEnv.join("\n") : "不写入环境变量"}
              </span>
            </div>
          </div>
          <div className="banner" style={{ marginTop: 12 }}>
            <Icon name="shield" size={16} />
            <div>已启动的评测使用启动时冻结的配置；修改只影响之后发起的评测。</div>
          </div>
        </div>
        <Form.Item name="test_after_save" valuePropName="checked">
          <Checkbox>保存后测试连通性</Checkbox>
        </Form.Item>
        <div className="banner" style={{ marginTop: 4 }}>
          <Icon name="lock" size={16} />
          <div>
            <strong>凭据边界</strong> · Key 加密存储，页面与 API 只回显掩码；评测由平台换发短期凭据，Runner
            不保存长期 Key。
          </div>
        </div>
      </Form>
    </Drawer>
  );
}

export function ModelsPage() {
  const { session } = useAuth();
  const isAdmin = session?.role === "admin";
  const queryClient = useQueryClient();
  const configsQuery = useQuery({
    queryKey: ["model-configs"],
    queryFn: ({ signal }) => fetchModelConfigs(signal),
  });
  const credentialsQuery = useQuery({
    queryKey: ["model-credentials", "model"],
    queryFn: ({ signal }) => fetchCredentials(signal),
    enabled: isAdmin,
  });

  const [search, setSearch] = useState("");
  const [drawer, setDrawer] = useState<{ mode: "create" | "edit"; config: ModelConfig | null } | null>(
    null,
  );
  const [detailId, setDetailId] = useState<string | null>(null);
  const [rotateId, setRotateId] = useState<string | null>(null);
  const [revokeId, setRevokeId] = useState<string | null>(null);
  const [testResults, setTestResults] = useState<Record<string, TestResult>>({});
  const [diagnostic, setDiagnostic] = useState<{ config: ModelConfig; result: TestResult } | null>(
    null,
  );
  const [testingId, setTestingId] = useState<string | null>(null);
  const [testingAll, setTestingAll] = useState(false);
  const [rotating, setRotating] = useState(false);
  const [revoking, setRevoking] = useState(false);
  const [rotateError, setRotateError] = useState<{ message: string; code: string | null } | null>(
    null,
  );
  const [rotateForm] = Form.useForm<RotateFormValues>();

  const configs = useMemo(
    () => (configsQuery.data ?? []).filter((item) => !item.is_temporary),
    [configsQuery.data],
  );
  const credentials = credentialsQuery.data ?? [];
  const available = configs.filter(
    (item) => item.credential && !item.credential.revoked_at,
  ).length;
  const filtered = useMemo(() => {
    const needle = search.trim().toLowerCase();
    if (!needle) return configs;
    return configs.filter((item) =>
      `${item.display_name} ${providerLabel(item.provider)} ${item.provider} ${item.model_name}`
        .toLowerCase()
        .includes(needle),
    );
  }, [configs, search]);

  const detailConfig = configs.find((item) => item.id === detailId) ?? null;
  const rotateConfig = configs.find((item) => item.id === rotateId) ?? null;
  const revokeConfig = configs.find((item) => item.id === revokeId) ?? null;

  async function refresh(): Promise<void> {
    await queryClient.invalidateQueries({ queryKey: ["model-configs"] });
    await queryClient.invalidateQueries({ queryKey: ["model-credentials", "model"] });
  }

  async function performTest(config: ModelConfig): Promise<TestResult> {
    let result: TestResult;
    try {
      const response = await testModelConfig(config.id);
      result = {
        ok: true,
        at: Date.now(),
        detail: response.model_count !== null ? `${response.model_count} 个模型可用` : "端点可达",
        code: null,
        fields: {},
      };
    } catch (caught) {
      result = {
        ok: false,
        at: Date.now(),
        detail: errorMessage(caught),
        code: caught instanceof ApiError ? caught.code : null,
        fields: caught instanceof ApiError ? caught.fields : {},
      };
    }
    setTestResults((previous) => ({ ...previous, [config.id]: result }));
    return result;
  }

  async function testOne(config: ModelConfig): Promise<void> {
    setTestingId(config.id);
    try {
      const result = await performTest(config);
      if (result.ok) {
        message.success(`「${config.display_name}」连通性验证通过`);
      } else {
        setDiagnostic({ config, result });
        message.error(`「${config.display_name}」连通性验证失败，请检查端点或 Key`);
      }
    } finally {
      setTestingId(null);
    }
  }

  async function testAll(): Promise<void> {
    const targets = configs.filter((item) => item.credential && !item.credential.revoked_at);
    if (!targets.length) {
      message.info("没有可验证的模型配置");
      return;
    }
    setTestingAll(true);
    let passed = 0;
    try {
      for (const config of targets) {
        const result = await performTest(config);
        if (result.ok) passed += 1;
      }
    } finally {
      setTestingAll(false);
    }
    const failed = targets.length - passed;
    if (failed) {
      message.warning(`${passed} 个通过，${failed} 个失败`);
    } else {
      message.success(`${passed} 个模型端点全部验证通过`);
    }
  }

  async function handleSaved(saved: ModelConfig, testAfterSave: boolean): Promise<void> {
    const wasCreate = drawer?.mode === "create";
    setDrawer(null);
    await refresh();
    message.success(wasCreate ? "模型配置已创建" : "模型配置已更新");
    if (!testAfterSave) return;
    const result = await performTest(saved);
    if (result.ok) {
      message.success(`「${saved.display_name}」连通性验证通过`);
    } else {
      setDiagnostic({ config: saved, result });
      message.warning(`「${saved.display_name}」已保存，但连通性测试失败，请检查端点或 Key`);
    }
  }

  async function rotateSecret(): Promise<void> {
    if (!rotateConfig?.credential) return;
    let values: RotateFormValues;
    try {
      values = await rotateForm.validateFields();
    } catch {
      return;
    }
    setRotating(true);
    setRotateError(null);
    try {
      await rotateCredential(rotateConfig.credential.id, values.secret);
      rotateForm.resetFields();
      setRotateId(null);
      await refresh();
      message.success("Key 已轮换，旧 Key 立即失效");
      const result = await performTest(rotateConfig);
      if (result.ok) message.success("新 Key 连通性验证通过");
      else {
        setDiagnostic({ config: rotateConfig, result });
        message.warning("新 Key 已保存，但连通性测试失败，请检查端点");
      }
    } catch (caught) {
      if (caught instanceof ApiError) {
        const entries = Object.entries(caught.fields);
        if (entries.length) {
          rotateForm.setFields(
            entries.map(([name, text]) => ({
              name: name as keyof RotateFormValues,
              errors: [text],
            })),
          );
        }
        setRotateError({ message: caught.message, code: caught.code });
      } else {
        setRotateError({ message: errorMessage(caught), code: null });
      }
    } finally {
      setRotating(false);
    }
  }

  async function revoke(): Promise<void> {
    if (!revokeConfig?.credential) return;
    setRevoking(true);
    try {
      await revokeCredential(revokeConfig.credential.id);
      setRevokeId(null);
      await refresh();
      message.success("凭据已撤销，后续预检将阻塞该模型配置");
    } catch (caught) {
      message.error(errorMessage(caught));
    } finally {
      setRevoking(false);
    }
  }

  function menuFor(config: ModelConfig): MenuProps {
    const items: MenuProps["items"] = [{ key: "detail", label: "查看详情" }];
    if (isAdmin) {
      items.push(
        { key: "edit", label: "编辑配置" },
        { key: "test", label: "测试连通性" },
        { type: "divider" },
        {
          key: "revoke",
          label: "撤销凭据",
          danger: true,
          disabled: !config.credential || Boolean(config.credential.revoked_at),
        },
      );
    }
    return {
      items,
      onClick: ({ key }) => {
        if (key === "detail") setDetailId(config.id);
        else if (key === "edit") setDrawer({ mode: "edit", config });
        else if (key === "test") void testOne(config);
        else if (key === "revoke") {
          setRevokeId(config.id);
        }
      },
    };
  }

  function footerStatus(config: ModelConfig) {
    const result = testResults[config.id];
    if (result) {
      return (
        <Tooltip title={`${result.detail}${result.code ? ` · ${result.code}` : ""}`}>
          <span className="status-inline">
            <span className={`status-dot ${result.ok ? "is-ok" : "is-failed"}`} />
            <span className="small muted">{result.ok ? "刚刚验证通过" : "验证失败"}</span>
          </span>
        </Tooltip>
      );
    }
    if (!config.credential) {
      return (
        <>
          <span className="status-dot is-failed" />
          <span className="small muted">未绑定凭据</span>
        </>
      );
    }
    if (config.credential.revoked_at) {
      return (
        <>
          <span className="status-dot is-failed" />
          <span className="small muted">凭据已撤销</span>
        </>
      );
    }
    return (
      <>
        <span className="status-dot is-ok" />
        <span className="small muted">{formatRelative(config.last_used_at)}</span>
      </>
    );
  }

  return (
    <section className="page">
      <PageHeading
        eyebrow="Configuration · Model credentials"
        title="模型凭据"
        description="统一管理服务商端点、模型配置与加密凭据；Key 只写不读，页面仅显示掩码。"
        actions={
          isAdmin ? (
            <Button
              type="primary"
              icon={<Icon name="plus" size={14} />}
              onClick={() => setDrawer({ mode: "create", config: null })}
            >
              添加模型凭据
            </Button>
          ) : (
            <span className="tag tag-neutral">
              <Icon name="lock" size={11} /> 只读
            </span>
          )
        }
      />

      <div className="banner models-banner">
        <Icon name="lock" size={16} />
        <div>
          <strong>凭据边界</strong> · Runner 不保存长期 API Key。平台只在派发时解密并换发短期凭据，结束后失效。
          {!isAdmin ? " 只读角色可以查看配置与掩码，但不能新增、替换、撤销凭据或执行连通性测试。" : null}
        </div>
      </div>

      <section className="card">
        <div className="card-header models-toolbar">
          <Input
            className="models-search"
            allowClear
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="搜索服务商或模型"
            prefix={<Icon name="search" size={14} />}
            aria-label="搜索服务商或模型"
          />
          <div className="card-actions">
            {configs.length ? (
              <span className={`tag ${available === configs.length ? "tag-success" : "tag-warning"}`}>
                {available} / {configs.length} 可用
              </span>
            ) : null}
            {isAdmin && configs.length ? (
              <Button
                size="small"
                icon={<Icon name="refresh" size={13} />}
                loading={testingAll}
                onClick={() => void testAll()}
              >
                全部验证
              </Button>
            ) : null}
          </div>
        </div>
        <div className="card-body">
          {configsQuery.isError ? (
            <QueryError
              error={configsQuery.error}
              onRetry={() => void configsQuery.refetch()}
              isRetrying={configsQuery.isFetching}
              title="无法加载模型凭据"
              endpoint="GET /api/v1/model-configs"
            />
          ) : configsQuery.isLoading ? (
            <div className="credential-grid" aria-busy="true">
              {[0, 1, 2].map((item) => (
                <div className="card credential-card" key={item}>
                  <Skeleton active paragraph={{ rows: 3 }} />
                </div>
              ))}
            </div>
          ) : !configs.length ? (
            <EmptyState
              icon="key"
              title="还没有模型配置"
              description="添加服务商端点与加密凭据后，发起评测即可直接选择，不再依赖 seed 或手工接口。"
              action={
                isAdmin ? (
                  <Button
                    type="primary"
                    onClick={() => setDrawer({ mode: "create", config: null })}
                  >
                    添加模型凭据
                  </Button>
                ) : undefined
              }
            />
          ) : !filtered.length ? (
            <EmptyState
              icon="search"
              title="没有匹配的凭据"
              description="换一个服务商名称或模型名试试。"
              action={<Button onClick={() => setSearch("")}>清除搜索</Button>}
            />
          ) : (
            <div className="credential-grid">
              {filtered.map((config) => {
                const price = pricingText(config.pricing);
                return (
                  <article className="card credential-card" key={config.id}>
                    <div className="row-between">
                      <div className="credential-identity">
                        <div className={`provider-logo ${providerClass(config.provider)}`}>
                          {providerInitials(config.provider)}
                        </div>
                        <div>
                          <div className="credential-name">{config.display_name}</div>
                          <div className="small muted truncate">{config.model_name}</div>
                        </div>
                      </div>
                      {stateTag(config)}
                    </div>
                    <div className="credential-meta">
                      <span className="tag tag-neutral">{providerLabel(config.provider)}</span>
                      <span className="tag tag-primary">{apiStyleLabel(config.api_style)}</span>
                      {price ? <span className="tag tag-neutral">{price}</span> : null}
                    </div>
                    <div className="credential-endpoint">
                      <div className="small muted">API 端点</div>
                      <div className="mono small truncate" title={config.base_url}>
                        {config.base_url}
                      </div>
                    </div>
                    <div className={`masked-key${config.credential?.revoked_at ? " is-revoked" : ""}`}>
                      {config.credential?.secret_mask ?? "未绑定凭据"}
                    </div>
                    <div className="credential-footer">
                      {footerStatus(config)}
                      {testingId === config.id ? (
                        <span className="small muted">验证中…</span>
                      ) : null}
                      <div className="credential-actions">
                        {isAdmin ? (
                          <Button
                            type="link"
                            size="small"
                            disabled={!config.credential}
                            onClick={() => setRotateId(config.id)}
                          >
                            替换 Key
                          </Button>
                        ) : null}
                        <Dropdown menu={menuFor(config)} trigger={["click"]}>
                          <Button
                            type="text"
                            size="small"
                            aria-label={`更多操作：${config.display_name}`}
                            icon={<Icon name="more" size={14} />}
                          />
                        </Dropdown>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      </section>

      <ModelConfigDrawer
        open={drawer !== null}
        mode={drawer?.mode ?? "create"}
        config={drawer?.config ?? null}
        credentials={credentials}
        onClose={() => setDrawer(null)}
        onSaved={handleSaved}
      />

      <Drawer
        title={detailConfig?.display_name ?? "模型配置详情"}
        width={520}
        open={detailConfig !== null}
        onClose={() => setDetailId(null)}
        extra={detailConfig ? stateTag(detailConfig) : null}
      >
        {detailConfig ? (
          <Descriptions column={1} size="small" bordered>
            <Descriptions.Item label="服务商">
              {providerLabel(detailConfig.provider)}
            </Descriptions.Item>
            <Descriptions.Item label="模型名">{detailConfig.model_name}</Descriptions.Item>
            <Descriptions.Item label="API 协议">{apiStyleLabel(detailConfig.api_style)}</Descriptions.Item>
            <Descriptions.Item label="端点">
              <span className="mono">{detailConfig.base_url}</span>
            </Descriptions.Item>
            <Descriptions.Item label="凭据">
              <span className="mono">
                {detailConfig.credential?.secret_mask ?? "未绑定凭据"}
              </span>
            </Descriptions.Item>
            <Descriptions.Item label="凭据状态">
              {!detailConfig.credential ? (
                <Tag>未绑定</Tag>
              ) : detailConfig.credential.revoked_at ? (
                <Tag color="red">已撤销</Tag>
              ) : (
                <Tag color="green">可用</Tag>
              )}
            </Descriptions.Item>
            <Descriptions.Item label="价格">
              {pricingText(detailConfig.pricing) ?? "未配置"}
            </Descriptions.Item>
            <Descriptions.Item label="最近轮换">
              {formatDateTime(detailConfig.credential?.last_rotated_at ?? null)}
            </Descriptions.Item>
            <Descriptions.Item label="最近使用">
              {formatDateTime(detailConfig.last_used_at)}
            </Descriptions.Item>
            <Descriptions.Item label="累计请求">
              {detailConfig.usage.requests}
            </Descriptions.Item>
            <Descriptions.Item label="累计 Token">
              {detailConfig.usage.total_tokens}
            </Descriptions.Item>
            <Descriptions.Item label="累计成本">
              <span className="mono">{formatMoney(detailConfig.usage.cost_cny)}</span>
            </Descriptions.Item>
            <Descriptions.Item label="限制">
              <span className="mono small">
                {Object.keys(detailConfig.limits).length
                  ? JSON.stringify(detailConfig.limits)
                  : "未配置"}
              </span>
            </Descriptions.Item>
            <Descriptions.Item label="创建时间">
              {formatDateTime(detailConfig.created_at)}
            </Descriptions.Item>
          </Descriptions>
        ) : null}
      </Drawer>

      <Modal
        title={rotateConfig ? `替换「${rotateConfig.display_name}」的 API Key` : "替换 API Key"}
        open={rotateConfig !== null}
        okText="验证并替换"
        cancelText="取消"
        confirmLoading={rotating}
        onOk={() => void rotateSecret()}
        onCancel={() => {
          if (rotating) return;
          rotateForm.resetFields();
          setRotateError(null);
          setRotateId(null);
        }}
        afterClose={() => {
          rotateForm.resetFields();
          setRotateError(null);
        }}
      >
        <p className="small">
          当前掩码 <span className="mono">{rotateConfig?.credential?.secret_mask ?? "—"}</span>
          。旧 Key 会在新 Key 验证后失效；正在运行的评测使用短期凭据，不受影响。
        </p>
        {rotateError ? (
          <Alert
            type="error"
            showIcon
            message={rotateError.message}
            description={rotateError.code ? <span className="mono">{rotateError.code}</span> : null}
            style={{ marginBottom: 12 }}
          />
        ) : null}
        <Form form={rotateForm} layout="vertical" onFinish={() => void rotateSecret()}>
          <Form.Item
            name="secret"
            label="新 API Key"
            rules={[{ required: true, message: "请输入新的 API Key" }]}
          >
            <Input.Password
              className="mono"
              autoComplete="new-password"
              placeholder="sk-…"
              maxLength={4096}
            />
          </Form.Item>
        </Form>
      </Modal>

      <Modal
        title={revokeConfig ? `撤销「${revokeConfig.display_name}」的凭据？` : "撤销凭据"}
        open={revokeConfig !== null}
        okText="确认撤销"
        okButtonProps={{ danger: true }}
        cancelText="取消"
        confirmLoading={revoking}
        onOk={() => void revoke()}
        onCancel={() => {
          if (!revoking) setRevokeId(null);
        }}
      >
        <Alert
          type="warning"
          showIcon
          message="撤销后不能再用此凭据发起评测"
          description="历史评测仍保留模型名与用量快照；正在运行的任务使用短期凭据，不受影响。撤销后可在列表中替换 Key 恢复。"
        />
        <p className="small muted" style={{ marginTop: 12 }}>
          当前掩码 <span className="mono">{revokeConfig?.credential?.secret_mask ?? "—"}</span>
        </p>
      </Modal>

      <Modal
        title={
          diagnostic
            ? `连通性测试失败 · ${diagnostic.config.display_name}`
            : "连通性测试失败"
        }
        open={diagnostic !== null}
        onCancel={() => setDiagnostic(null)}
        footer={<Button onClick={() => setDiagnostic(null)}>关闭</Button>}
        width={560}
      >
        {diagnostic ? (
          <>
            <Alert
              type="error"
              showIcon
              message={diagnostic.result.detail}
              description={
                diagnostic.result.code ? (
                  <span className="mono">{diagnostic.result.code}</span>
                ) : null
              }
            />
            {Object.keys(diagnostic.result.fields).length ? (
              <div className="diagnostic-fields">
                {Object.entries(diagnostic.result.fields).map(([field, text]) => (
                  <div className="diagnostic-field" key={field}>
                    <span className="diagnostic-field-label">{fieldLabel(field)}</span>
                    <span>{text}</span>
                  </div>
                ))}
              </div>
            ) : null}
            <p className="small muted" style={{ marginTop: 12 }}>
              检查 Base URL 是否可访问、API Key 是否有效，以及该模型名是否对当前 Key 开放；
              修改后可在卡片菜单中选择「测试连通性」重新验证。
            </p>
          </>
        ) : null}
      </Modal>
    </section>
  );
}
