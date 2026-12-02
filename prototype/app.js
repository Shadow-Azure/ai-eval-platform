const icons = {
  overview:
    '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
  play: '<path d="m9 7 8 5-8 5V7Z"/><circle cx="12" cy="12" r="9"/>',
  database:
    '<ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v6c0 1.7 3.6 3 8 3s8-1.3 8-3V5"/><path d="M4 11v6c0 1.7 3.6 3 8 3s8-1.3 8-3v-6"/>',
  key: '<circle cx="8" cy="15" r="4"/><path d="m11 12 8-8M15 8l2 2M17 6l2 2"/>',
  server:
    '<rect x="3" y="4" width="18" height="6" rx="2"/><rect x="3" y="14" width="18" height="6" rx="2"/><path d="M7 7h.01M7 17h.01M11 7h6M11 17h6"/>',
  pipeline:
    '<circle cx="6" cy="6" r="2.5"/><circle cx="18" cy="6" r="2.5"/><circle cx="12" cy="18" r="2.5"/><path d="M8.5 6h7M7.5 8l3.2 7.6M16.5 8l-3.2 7.6"/>',
  git: '<circle cx="6" cy="5" r="2"/><circle cx="18" cy="7" r="2"/><circle cx="12" cy="19" r="2"/><path d="M8 5h3a3 3 0 0 1 3 3v0M6 7v5c0 3.3 2.7 6 6 6h0M16 9v2c0 3.3-2.7 6-6 6"/>',
  bell: '<path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4"/>',
  help: '<circle cx="12" cy="12" r="9"/><path d="M9.6 9a2.5 2.5 0 1 1 4.1 1.9c-1 .8-1.7 1.3-1.7 2.6M12 17.5h.01"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  arrowRight: '<path d="M5 12h14M14 7l5 5-5 5"/>',
  arrowLeft: '<path d="M19 12H5M10 7l-5 5 5 5"/>',
  refresh: '<path d="M20 6v5h-5M4 18v-5h5"/><path d="M6.1 9A7 7 0 0 1 18.7 7M17.9 15A7 7 0 0 1 5.3 17"/>',
  download: '<path d="M12 3v12M7 10l5 5 5-5M5 21h14"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  alert: '<path d="M10.3 4.1 2.6 18a2 2 0 0 0 1.7 3h15.4a2 2 0 0 0 1.7-3L13.7 4.1a2 2 0 0 0-3.4 0Z"/><path d="M12 9v5M12 17.5h.01"/>',
  x: '<path d="m6 6 12 12M18 6 6 18"/>',
  shield:
    '<path d="M12 3 20 6v5c0 5-3.4 8.5-8 10-4.6-1.5-8-5-8-10V6l8-3Z"/><path d="m9 12 2 2 4-5"/>',
  cpu:
    '<rect x="6" y="6" width="12" height="12" rx="2"/><rect x="9" y="9" width="6" height="6" rx="1"/><path d="M9 2v4M15 2v4M9 18v4M15 18v4M2 9h4M2 15h4M18 9h4M18 15h4"/>',
  users:
    '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8"/>',
  boxes:
    '<path d="m12 2 8 4.5-8 4.5-8-4.5L12 2Z"/><path d="m4 11 8 4.5 8-4.5M4 15.5l8 4.5 8-4.5M12 11v9"/>',
  file:
    '<path d="M5 3h9l5 5v13H5V3Z"/><path d="M14 3v6h5M8 13h8M8 17h6"/>',
  terminal: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="m7 9 3 3-3 3M13 15h4"/>',
  link: '<path d="M10 13a5 5 0 0 0 7.5.5l2-2a5 5 0 0 0-7-7l-1.2 1.2"/><path d="M14 11a5 5 0 0 0-7.5-.5l-2 2a5 5 0 0 0 7 7l1.2-1.2"/>',
  logout: '<path d="M10 17l5-5-5-5M15 12H3M14 4h5a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-5"/>',
  sparkles:
    '<path d="m12 3 1.2 3.8L17 8l-3.8 1.2L12 13l-1.2-3.8L7 8l3.8-1.2L12 3ZM5 14l.8 2.2L8 17l-2.2.8L5 20l-.8-2.2L2 17l2.2-.8L5 14ZM19 13l.7 2.3L22 16l-2.3.7L19 19l-.7-2.3L16 16l2.3-.7L19 13Z"/>',
  filter: '<path d="M4 5h16M7 12h10M10 19h4"/>',
  more: '<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>',
  chevronDown: '<path d="m7 9 5 5 5-5"/>',
  chevronsLeft: '<path d="m11 17-5-5 5-5M18 17l-5-5 5-5"/>',
  chevronsRight: '<path d="m13 17 5-5-5-5M6 17l5-5-5-5"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3"/>',
  cloud:
    '<path d="M17.5 19H6a4 4 0 0 1-.5-8A6.5 6.5 0 0 1 18 9.5a4.8 4.8 0 0 1-.5 9.5Z"/>',
  eye: '<path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6-10-6-10-6Z"/><circle cx="12" cy="12" r="3"/>',
  list: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
  lock: '<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3M12 14v3"/>',
  trash: '<path d="M4 7h16M9 7V4h6v3M7 7l1 14h8l1-14M10 11v6M14 11v6"/>',
};

function icon(name, size = 16, className = "") {
  const paths = icons[name] || icons.file;
  return `<svg class="icon ${className}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
}

const mock = {
  evalRuns: [
    {
      id: "eval-001",
      name: "Codex × DeepSeek · SWE-bench Verified",
      templateId: "tpl-001",
      dataset: "SWE-bench Verified",
      datasetVersion: "v2026.10",
      agent: "Codex CLI",
      agentVersion: "0.114.0",
      model: "deepseek-v4.1-flash",
      provider: "DeepSeek",
      pool: "Linux Spot Pool",
      status: "running",
      progress: 46,
      submitted: 500,
      completed: 231,
      resolved: 94,
      runningCases: 9,
      failed: 7,
      queued: 260,
      started: "今天 14:18",
      duration: "1 小时 26 分",
      cost: "¥73.42",
    },
    {
      id: "eval-002",
      name: "Claude Code × GLM · SWE-bench Lite",
      templateId: "tpl-002",
      dataset: "SWE-bench Lite",
      datasetVersion: "v2026.09",
      agent: "Claude Code",
      agentVersion: "2.1.4",
      model: "glm-5",
      provider: "智谱 GLM",
      pool: "Mac mini · M4",
      status: "completed",
      progress: 100,
      submitted: 300,
      completed: 300,
      resolved: 116,
      runningCases: 0,
      failed: 4,
      queued: 0,
      started: "昨天 20:04",
      duration: "3 小时 12 分",
      cost: "¥58.17",
    },
    {
      id: "eval-003",
      name: "OpenCode × Kimi · SWE-bench Verified",
      templateId: "tpl-003",
      dataset: "SWE-bench Verified",
      datasetVersion: "v2026.10",
      agent: "OpenCode",
      agentVersion: "1.8.2",
      model: "kimi-k2.5",
      provider: "Kimi",
      pool: "Linux Spot Pool",
      status: "partial",
      progress: 100,
      submitted: 500,
      completed: 500,
      resolved: 151,
      runningCases: 0,
      failed: 13,
      queued: 0,
      started: "11 月 6 日 09:31",
      duration: "2 小时 47 分",
      cost: "¥91.20",
    },
    {
      id: "eval-010",
      name: "m9 生产 hy4-flash × 固定环境 × OpenSpec-cn · SWE-bench 120min",
      templateId: null,
      dataset: "SWE-bench Verified",
      datasetVersion: "v2026.11-m825-prod",
      agent: "Claude Code",
      agentVersion: "2.1.4",
      model: "hy4-flash",
      provider: "Anthropic",
      pool: "Linux Spot Pool",
      status: "completed",
      progress: 100,
      submitted: 500,
      completed: 500,
      resolved: 250,
      runningCases: 0,
      failed: 0,
      queued: 0,
      started: "11 月 22 日 17:33",
      duration: "1 小时 37 分",
      cost: "¥73.00",
    },
  ],
  evalTemplates: [
    {
      id: "tpl-001",
      name: "日常回归 · Codex × DeepSeek",
      description: "工作日下午的固定回归组合，覆盖 Verified 全量并保留最近一次对比。",
      enabled: true,
      dataset: "SWE-bench Verified",
      datasetVersion: "v2026.10",
      datasetCount: 500,
      agent: "Codex CLI",
      agentVersion: "0.114.0",
      runtimeKey: "codex",
      assetSource: "superpowers",
      assetSourceName: "Superpowers",
      assetRef: "main",
      assetCommit: "a8e7c31",
      assetCount: 3,
      assetMeta: "main · 3 项 · 提交 a8e7c31",
      model: "deepseek-v4.1-flash",
      provider: "DeepSeek",
      credential: "DeepSeek · sk-ds-••••8c21",
      pool: "Linux Spot Pool",
      poolMeta: "6 在线 / 8 上限",
      caseSelection: "全部 500 个用例",
      concurrency: 8,
      timeout: "单用例 30 分钟",
      retries: "关闭 · 每用例 1 次 attempt",
      maxTurns: "默认 200 轮",
      agentTimeout: "30 分钟",
      promptSuffix: "非交互评测，请自主决策后继续。",
      selfEvolution: {
        enabled: true,
        baseUrl: "https://harness-evolution.example.com",
        workspaceId: "ws-eval-prod",
        tokenConfigured: true,
      },
      updated: "今天 09:12",
      createdBy: "张宁",
      launches: 12,
      lastRun: { id: "eval-001", status: "running", at: "今天 14:18", progress: 46 },
      recentRuns: [
        { id: "eval-001", status: "running", progress: 46, result: "94 / 231 已解决", at: "今天 14:18", duration: "1h 26m" },
        { id: "eval-004", status: "completed", progress: 100, result: "206 / 500 · 41.2%", at: "昨天 14:02", duration: "2h 51m" },
        { id: "eval-006", status: "partial", progress: 100, result: "188 / 500 · 37.6%", at: "11 月 20 日 14:05", duration: "3h 04m" },
      ],
    },
    {
      id: "tpl-002",
      name: "发版验收 · Claude Code × GLM",
      description: "面向发版的小规模验收集，使用团队混合资产源与 Mac mini 执行机。",
      enabled: true,
      dataset: "SWE-bench Lite",
      datasetVersion: "v2026.09",
      datasetCount: 300,
      agent: "Claude Code",
      agentVersion: "2.1.4",
      runtimeKey: "claude",
      assetSource: "team-assets",
      assetSourceName: "Platform Team Assets",
      assetRef: "release/2026.11",
      assetCommit: "91b2ac0",
      assetCount: 4,
      assetMeta: "release/2026.11 · 4 项 · 提交 91b2ac0",
      model: "glm-5",
      provider: "智谱 GLM",
      credential: "GLM · sk-gl-••••c731",
      pool: "Mac mini · M4",
      poolMeta: "4 在线 / 4 上限",
      caseSelection: "全部 300 个用例",
      concurrency: 4,
      timeout: "单用例 30 分钟",
      retries: "开启 · 最多 1 次",
      maxTurns: "默认 200 轮",
      agentTimeout: "30 分钟",
      promptSuffix: "",
      updated: "昨天 18:40",
      createdBy: "张宁",
      launches: 6,
      lastRun: { id: "eval-002", status: "completed", at: "昨天 20:04", progress: 100 },
      recentRuns: [
        { id: "eval-002", status: "completed", progress: 100, result: "116 / 300 · 38.7%", at: "昨天 20:04", duration: "3h 12m" },
        { id: "eval-007", status: "completed", progress: 100, result: "109 / 300 · 36.3%", at: "11 月 18 日 20:11", duration: "3h 01m" },
      ],
    },
    {
      id: "tpl-003",
      name: "夜间探索 · OpenCode × Kimi",
      description: "夜间低峰运行的探索性组合，使用 Runtime 内置能力，不绑定 Agent 资产。",
      enabled: true,
      dataset: "SWE-bench Verified",
      datasetVersion: "v2026.10",
      datasetCount: 500,
      agent: "OpenCode",
      agentVersion: "1.8.2",
      runtimeKey: "opencode",
      assetSource: null,
      assetSourceName: "Runtime 内置能力",
      assetRef: "—",
      assetCommit: null,
      assetCount: 0,
      assetMeta: "未选择资产源",
      model: "kimi-k2.5",
      provider: "Kimi",
      credential: "Kimi · sk-km-••••7f02",
      pool: "Linux Spot Pool",
      poolMeta: "6 在线 / 8 上限",
      caseSelection: "全部 500 个用例",
      concurrency: 6,
      timeout: "单用例 30 分钟",
      retries: "关闭 · 每用例 1 次 attempt",
      maxTurns: "默认 200 轮",
      agentTimeout: "30 分钟",
      promptSuffix: "",
      updated: "11 月 19 日 22:05",
      createdBy: "张宁",
      launches: 4,
      lastRun: { id: "eval-003", status: "partial", at: "11 月 6 日 09:31", progress: 100 },
      recentRuns: [
        { id: "eval-003", status: "partial", progress: 100, result: "151 / 500 · 30.2%", at: "11 月 6 日 09:31", duration: "2h 47m" },
      ],
    },
    {
      id: "tpl-004",
      name: "生产验收 · 6×SWE-bench",
      description: "生产切片固化了数据集版本 v2026.11-m825-prod；该版本未登记镜像 digest，平台默认也未配置，启动会被镜像预检阻断。",
      enabled: true,
      dataset: "SWE-bench Verified",
      datasetVersion: "v2026.11-m825-prod",
      datasetCount: 6,
      agent: "Claude Code",
      agentVersion: "2.1.4",
      runtimeKey: "claude",
      assetSource: "openspec",
      assetSourceName: "OpenSpec-cn",
      assetRef: "main",
      assetCommit: "f3c19ab",
      assetCount: 3,
      assetMeta: "main · 3 项 · 提交 f3c19ab",
      model: "deepseek-v4.1-flash",
      provider: "DeepSeek",
      credential: "DeepSeek · sk-ds-••••8c21",
      pool: "Linux Spot Pool",
      poolMeta: "6 在线 / 8 上限",
      caseSelection: "全部 6 个用例",
      concurrency: 6,
      timeout: "单用例 30 分钟",
      retries: "关闭 · 每用例 1 次 attempt",
      maxTurns: "默认 200 轮",
      agentTimeout: "30 分钟",
      promptSuffix: "",
      imageDigests: {
        executionDigest: null,
        scoringDigest: null,
        digestSource: "数据集版本未登记，平台默认也未配置",
      },
      updated: "今天 12:46",
      createdBy: "张宁",
      launches: 0,
      lastRun: { id: null, status: "draft", at: "尚未启动", progress: 0 },
      recentRuns: [],
    },
    {
      id: "tpl-005",
      name: "SWE-bench val mini · deepseek-flash × 竞争态 × OpenSpec 并发5",
      description: "生产 val mini 回归组合：10 个用例、OpenSpec 生成型资产、竞争态 spot 池，并发 5。",
      enabled: true,
      dataset: "SWE-bench val mini",
      datasetVersion: "v2026.11-val-mini",
      datasetCount: 10,
      agent: "Claude Code",
      agentVersion: "2.1.4",
      runtimeKey: "claude",
      assetSource: "openspec",
      assetSourceName: "OpenSpec-cn",
      assetRef: "main",
      assetCommit: "a7ec2006",
      assetCount: 12,
      assetMeta: "main · 12 项 · 提交 a7ec2006",
      model: "deepseek-flash",
      provider: "DeepSeek",
      credential: "DeepSeek · sk-ds-••••8c21",
      pool: "Linux Spot Pool",
      poolMeta: "6 在线 / 8 上限",
      caseSelection: "全部 10 个用例",
      concurrency: 5,
      timeout: "单用例 30 分钟",
      retries: "关闭 · 每用例 1 次 attempt",
      maxTurns: "默认 200 轮",
      agentTimeout: "30 分钟",
      promptSuffix: "",
      updated: "今天 13:46",
      createdBy: "张宁",
      launches: 0,
      lastRun: { id: null, status: "draft", at: "尚未启动", progress: 0 },
      recentRuns: [],
    },
  ],
  datasets: [
    {
      id: "swebench-verified",
      name: "SWE-bench Verified",
      monogram: "SW",
      category: "软件工程",
      description: "经人工确认的 GitHub Issue 修复任务，适合作为发版验收集。",
      version: "v2026.10",
      count: 500,
      metric: "解决率",
      adapter: "SWE-bench Adapter",
      format: "GitHub Issue · Docker",
      status: "ready",
      updated: "2 天前",
      theme: "blue",
    },
    {
      id: "swebench-lite",
      name: "SWE-bench Lite",
      monogram: "SL",
      category: "软件工程",
      description: "轻量软件工程回归集，适合日常迭代与快速质量对比。",
      version: "v2026.09",
      count: 300,
      metric: "解决率",
      adapter: "SWE-bench Adapter",
      format: "GitHub Issue · Docker",
      status: "ready",
      updated: "10 天前",
      theme: "indigo",
    },
    {
      id: "swebench-multilingual",
      name: "SWE-bench Multilingual",
      monogram: "SM",
      category: "软件工程",
      description: "跨 Python、Java、Go 等语言的仓库修复任务。",
      version: "待导入",
      count: 300,
      metric: "解决率",
      adapter: "SWE-bench Adapter",
      format: "多语言仓库 · Docker",
      status: "draft",
      updated: "适配器已兼容",
      theme: "cyan",
    },
    {
      id: "terminal-bench",
      name: "Terminal-Bench 2.0",
      monogram: "TB",
      category: "终端与工具",
      description: "在隔离终端中完成系统管理、构建和调试任务。",
      version: "—",
      count: 89,
      metric: "任务完成率",
      adapter: "Terminal Adapter",
      format: "Terminal · Container",
      status: "planned",
      updated: "适配器规划中",
      theme: "green",
    },
    {
      id: "gaia",
      name: "GAIA",
      monogram: "GA",
      category: "通用助理",
      description: "需要检索、推理和多步骤工具使用的通用 Agent 基准。",
      version: "—",
      count: 466,
      metric: "准确率",
      adapter: "GAIA Adapter",
      format: "问答 · Tool Use",
      status: "planned",
      updated: "适配器规划中",
      theme: "violet",
    },
    {
      id: "osworld",
      name: "OSWorld",
      monogram: "OS",
      category: "Web 与桌面",
      description: "在真实桌面应用中完成跨应用操作与文件任务。",
      version: "—",
      count: 369,
      metric: "成功率",
      adapter: "Desktop Adapter",
      format: "Desktop · VM",
      status: "planned",
      updated: "适配器规划中",
      theme: "orange",
    },
    {
      id: "webarena",
      name: "WebArena",
      monogram: "WA",
      category: "Web 与桌面",
      description: "在仿真网站中执行购物、论坛、代码托管等复杂任务。",
      version: "—",
      count: 812,
      metric: "成功率",
      adapter: "Web Adapter",
      format: "Browser · Web",
      status: "planned",
      updated: "适配器规划中",
      theme: "blue",
    },
    {
      id: "browsecomp",
      name: "BrowseComp",
      monogram: "BC",
      category: "通用助理",
      description: "面向深度浏览与信息交叉验证的长链路研究任务。",
      version: "—",
      count: 1266,
      metric: "准确率",
      adapter: "Research Adapter",
      format: "Browser · Search",
      status: "planned",
      updated: "适配器规划中",
      theme: "indigo",
    },
    {
      id: "tau-bench",
      name: "τ-bench",
      monogram: "τB",
      category: "终端与工具",
      description: "工具调用与领域规则约束下的多轮任务完成能力。",
      version: "—",
      count: 500,
      metric: "任务成功率",
      adapter: "Tool Adapter",
      format: "Tool Use · Rules",
      status: "planned",
      updated: "适配器规划中",
      theme: "green",
    },
    {
      id: "bfcl",
      name: "Berkeley Function Calling",
      monogram: "BF",
      category: "终端与工具",
      description: "覆盖多语言、多轮和并行调用的函数调用准确率基准。",
      version: "—",
      count: 4000,
      metric: "调用准确率",
      adapter: "Function Adapter",
      format: "JSON Schema · Tool Use",
      status: "planned",
      updated: "适配器规划中",
      theme: "orange",
    },
    {
      id: "agentbench",
      name: "AgentBench",
      monogram: "AB",
      category: "通用助理",
      description: "跨操作系统、数据库、知识图谱与网页环境的综合评测。",
      version: "—",
      count: 1091,
      metric: "加权得分",
      adapter: "Multi-env Adapter",
      format: "Multi-environment",
      status: "planned",
      updated: "适配器规划中",
      theme: "violet",
    },
    {
      id: "mmmu-agent",
      name: "MMMU-Agent",
      monogram: "MA",
      category: "多模态",
      description: "结合图表、文档截图和视觉信息的 Agent 推理任务。",
      version: "—",
      count: 900,
      metric: "任务准确率",
      adapter: "Multimodal Adapter",
      format: "Image · Document",
      status: "planned",
      updated: "适配器规划中",
      theme: "cyan",
    },
  ],
  assetSources: [
    {
      id: "superpowers",
      name: "Superpowers",
      repoUrl: "https://github.com/obra/superpowers",
      defaultRef: "main",
      scanPath: "skills",
      selection: "directory",
      status: "ready",
      commit: "a8e7c31",
      adapter: "Agent Skills + Plugin manifest",
      description: "完整开发工作流技能集，包含计划、TDD、调试与代码检视。",
      assets: [
        { id: "using-superpowers", type: "skill", name: "using-superpowers", path: "skills/using-superpowers", selected: true },
        { id: "brainstorming", type: "skill", name: "brainstorming", path: "skills/brainstorming", selected: true },
        { id: "writing-plans", type: "skill", name: "writing-plans", path: "skills/writing-plans", selected: false },
        { id: "test-driven-development", type: "skill", name: "test-driven-development", path: "skills/test-driven-development", selected: true },
        { id: "systematic-debugging", type: "skill", name: "systematic-debugging", path: "skills/systematic-debugging", selected: false },
        { id: "requesting-code-review", type: "skill", name: "requesting-code-review", path: "skills/requesting-code-review", selected: false },
        { id: "diagnosing-superpowers", type: "skill", name: "diagnosing-superpowers", path: "skills/diagnosing-superpowers", selected: false },
        { id: "dispatching-parallel-agents", type: "skill", name: "dispatching-parallel-agents", path: "skills/dispatching-parallel-agents", selected: false },
        { id: "executing-plans", type: "skill", name: "executing-plans", path: "skills/executing-plans", selected: false },
        { id: "finishing-a-development-branch", type: "skill", name: "finishing-a-development-branch", path: "skills/finishing-a-development-branch", selected: false },
        { id: "receiving-code-review", type: "skill", name: "receiving-code-review", path: "skills/receiving-code-review", selected: false },
        { id: "subagent-driven-development", type: "skill", name: "subagent-driven-development", path: "skills/subagent-driven-development", selected: false },
        { id: "using-git-worktrees", type: "skill", name: "using-git-worktrees", path: "skills/using-git-worktrees", selected: false },
        { id: "verification-before-completion", type: "skill", name: "verification-before-completion", path: "skills/verification-before-completion", selected: false },
      ],
      counts: { skill: 14, command: 0, subagent: 0 },
      note: "部分启动行为由插件 bootstrap 提供；单 Skill 导入不等同于完整插件。",
    },
    {
      id: "openspec",
      name: "OpenSpec",
      repoUrl: "https://github.com/Fission-AI/OpenSpec",
      defaultRef: "main",
      scanPath: "skills",
      selection: "directory",
      status: "requires_setup",
      commit: "f74d9a2",
      adapter: "Agent Skills + runtime command generation",
      description: "规格驱动开发工作流；Skill 依赖 openspec CLI，命令由目标工具 adapter 生成。",
      assets: [
        { id: "openspec-explore", type: "skill", name: "openspec-explore", path: "skills/openspec-explore", selected: true },
        { id: "openspec-propose", type: "skill", name: "openspec-propose", path: "skills/openspec-propose", selected: true },
        { id: "openspec-apply-change", type: "skill", name: "openspec-apply-change", path: "skills/openspec-apply-change", selected: true },
        { id: "openspec-verify-change", type: "skill", name: "openspec-verify-change", path: "skills/openspec-verify-change", selected: false },
        { id: "openspec-archive-change", type: "skill", name: "openspec-archive-change", path: "skills/openspec-archive-change", selected: false },
        { id: "openspec-bulk-archive-change", type: "skill", name: "openspec-bulk-archive-change", path: "skills/openspec-bulk-archive-change", selected: false },
        { id: "openspec-continue-change", type: "skill", name: "openspec-continue-change", path: "skills/openspec-continue-change", selected: false },
        { id: "openspec-ff-change", type: "skill", name: "openspec-ff-change", path: "skills/openspec-ff-change", selected: false },
        { id: "openspec-new-change", type: "skill", name: "openspec-new-change", path: "skills/openspec-new-change", selected: false },
        { id: "openspec-onboard", type: "skill", name: "openspec-onboard", path: "skills/openspec-onboard", selected: false },
        { id: "openspec-sync-specs", type: "skill", name: "openspec-sync-specs", path: "skills/openspec-sync-specs", selected: false },
        { id: "openspec-update-change", type: "skill", name: "openspec-update-change", path: "skills/openspec-update-change", selected: false },
        { id: "opsx-propose", type: "command", name: "opsx/propose", path: "generated:commands/opsx/propose.md", selected: false },
        { id: "opsx-apply", type: "command", name: "opsx/apply", path: "generated:commands/opsx/apply.md", selected: false },
        { id: "opsx-explore", type: "command", name: "opsx/explore", path: "generated:commands/opsx/explore.md", selected: false },
        { id: "opsx-update", type: "command", name: "opsx/update", path: "generated:commands/opsx/update.md", selected: false },
        { id: "opsx-sync", type: "command", name: "opsx/sync", path: "generated:commands/opsx/sync.md", selected: false },
        { id: "opsx-archive", type: "command", name: "opsx/archive", path: "generated:commands/opsx/archive.md", selected: false },
      ],
      counts: { skill: 12, command: 6, subagent: 0 },
      note: "Command 属于生成资产；启动前需要受控执行 openspec init/update，并提供 openspec CLI。",
      runtime: {
        installCommand: "npm install -g @fission-ai/openspec",
        initCommand: "openspec init",
        status: "untested",
        durationSeconds: null,
        generatedCommands: 6,
      },
    },
    {
      id: "codespec",
      name: "CodeSpec CLI",
      repoUrl: "https://github.com/chenmr0/OpenSpec-cn",
      defaultRef: "main-copy-ar",
      scanPath: ".",
      selection: "directory",
      status: "requires_setup",
      commit: "31cda2f",
      adapter: "CLI-generated Agent Skills + /opsx commands",
      description: "CodeSpec/OpenSpec 的 CLI 源码；仓库本身没有 Skill/Command，运行时由 codespec init 生成。",
      cliSource: true,
      assets: [
        { id: "codespec-subagent-driven-development", type: "skill", name: "codespec-subagent-driven-development", path: "generated:.claude/skills/codespec-subagent-driven-development", selected: true },
        { id: "codespec-test-driven-development", type: "skill", name: "codespec-test-driven-development", path: "generated:.claude/skills/codespec-test-driven-development", selected: true },
        { id: "codespec-verification-before-completion", type: "skill", name: "codespec-verification-before-completion", path: "generated:.claude/skills/codespec-verification-before-completion", selected: true },
        { id: "main-agent-development", type: "skill", name: "main-agent-development", path: "generated:.claude/skills/main-agent-development", selected: true },
        { id: "writing-plans-main", type: "skill", name: "writing-plans-main", path: "generated:.claude/skills/writing-plans-main", selected: true },
        { id: "writing-plans-subagent", type: "skill", name: "writing-plans-subagent", path: "generated:.claude/skills/writing-plans-subagent", selected: true },
        { id: "opsx-design", type: "command", name: "opsx/design", path: "generated:.claude/commands/opsx/design.md", selected: true },
        { id: "opsx-propose", type: "command", name: "opsx/propose", path: "generated:.claude/commands/opsx/propose.md", selected: true },
        { id: "opsx-apply", type: "command", name: "opsx/apply", path: "generated:.claude/commands/opsx/apply.md", selected: true },
        { id: "opsx-archive", type: "command", name: "opsx/archive", path: "generated:.claude/commands/opsx/archive.md", selected: true },
        { id: "agent-code-generator", type: "subagent", name: "code-generator", path: "generated:.claude/agents/code-generator.md", selected: true },
        { id: "agent-spec-reviewer", type: "subagent", name: "spec-reviewer", path: "generated:.claude/agents/spec-reviewer.md", selected: true },
        { id: "agent-code-quality-reviewer", type: "subagent", name: "code-quality-reviewer", path: "generated:.claude/agents/code-quality-reviewer.md", selected: true },
        { id: "agent-change-verifier", type: "subagent", name: "change-verifier", path: "generated:.claude/agents/change-verifier.md", selected: true },
        { id: "agent-concept-clarify", type: "subagent", name: "concept-clarify", path: "generated:.claude/agents/concept-clarify.md", selected: true },
      ],
      counts: { skill: 6, command: 4, subagent: 5 },
      note: "静态扫描 0 资产；codespec init（core）生成 4 Command + 6 Skill + 5 Agent（外部 Skill 含 codespec-* 前缀），需要 codespec CLI。",
      runtime: {
        installCommand: "npm ci && npm run build && npm install -g .",
        initCommand: "\"$HOME/node_modules/.bin/codespec\" init --tools claude --profile core",
        status: "untested",
        durationSeconds: null,
        generatedCommands: 4,
        generatedSkills: 6,
        generatedAgents: 5,
      },
    },
    {
      id: "team-assets",
      name: "Platform Team Assets",
      repoUrl: "https://github.com/acme/agent-assets",
      defaultRef: "release/2026.11",
      scanPath: ".claude",
      selection: "directory",
      status: "ready",
      commit: "91b2ac0",
      adapter: "Claude Code assets + adapter mirror",
      description: "团队混合资产示例：同时包含 Skill、Command 与 Subagent。",
      assets: [
        { id: "code-review", type: "skill", name: "code-review", path: ".claude/skills/code-review", selected: true },
        { id: "release-checklist", type: "skill", name: "release-checklist", path: ".claude/skills/release-checklist", selected: false },
        { id: "api-contract-review", type: "skill", name: "api-contract-review", path: ".claude/skills/api-contract-review", selected: false },
        { id: "ship-check", type: "command", name: "/ship-check", path: ".claude/commands/ship-check.md", selected: true },
        { id: "review-pr", type: "command", name: "/review-pr", path: ".claude/commands/review-pr.md", selected: false },
        { id: "check-api", type: "command", name: "/check-api", path: ".claude/commands/check-api.md", selected: false },
        { id: "sync-docs", type: "command", name: "/sync-docs", path: ".claude/commands/sync-docs.md", selected: false },
        { id: "test-runner", type: "subagent", name: "test-runner", path: ".claude/agents/test-runner.md", selected: true },
        { id: "security-reviewer", type: "subagent", name: "security-reviewer", path: ".claude/agents/security-reviewer.md", selected: false },
      ],
      counts: { skill: 3, command: 4, subagent: 2 },
      note: "Command 和 Subagent 通过所选 Runtime adapter 映射，不保证跨 Agent 格式一致。",
    },
  ],
  cases: [
    {
      id: "django__django-11019",
      session: "9f2c1a7e-3b84-4c11-9d0e-5a6b7c8d9e01",
      repo: "django/django",
      difficulty: "medium",
      status: "resolved",
      score: "1.0",
      duration: "8m 42s",
      tokens: "418.6k",
      trace: "main",
    },
    {
      id: "sympy__sympy-20590",
      session: "4d8e2b61-7a09-4f3c-b2d1-8e6f0a9c3b52",
      repo: "sympy/sympy",
      difficulty: "easy",
      status: "resolved",
      score: "1.0",
      duration: "5m 17s",
      tokens: "281.1k",
      trace: "main",
    },
    {
      id: "matplotlib__matplotlib-22871",
      session: "c1a7e93d-2f58-4b6a-9e01-7d4c8b2a5f13",
      repo: "matplotlib/matplotlib",
      difficulty: "hard",
      status: "failed",
      score: "0.0",
      duration: "15m 09s",
      tokens: "824.7k",
      trace: "subagent",
    },
    {
      id: "astropy__astropy-12907",
      session: "8a41c6d2-5e93-4b07-9c1f-2d6e8a0b4c35",
      repo: "astropy/astropy",
      difficulty: "medium",
      status: "running",
      score: "—",
      duration: "6m 28s",
      tokens: "203.4k",
      trace: "main",
    },
    {
      id: "scikit-learn__scikit-learn-25638",
      session: "5e3b8c14-6d2a-4f09-b7e3-1a9c6d4f8b20",
      repo: "scikit-learn/scikit-learn",
      difficulty: "medium",
      status: "queued",
      score: "—",
      duration: "—",
      tokens: "—",
      trace: "main",
    },
    {
      id: "pytest-dev__pytest-11143",
      session: "6b2d9f41-0c87-4e5a-b3d9-7f1c8e2a6d04",
      repo: "pytest-dev/pytest",
      difficulty: "hard",
      status: "timeout",
      score: "0.0",
      duration: "30m 00s",
      tokens: "691.2k",
      trace: "main",
    },
  ],
};

function buildTemplateCatalog() {
  const seedCostEstimates = ["¥126–158", "¥48–62", "¥180–220"];
  const seeds = mock.evalTemplates.map((template, index) => ({
    ...template,
    costEstimate: seedCostEstimates[index] ?? null,
    recentRuns: (template.recentRuns || []).map((run) => ({ ...run })),
  }));
  const names = [
    "GLM 对比 · Lite",
    "夜间全量 · Verified",
    "Mac 冒烟 · Lite",
    "pi 探索 · Verified",
    "团队资产回归 · Lite",
    "Codex 全量 · Verified",
    "Claude 发版 · Verified",
    "OpenCode 对比 · Lite",
    "Kimi 夜间 · Verified",
    "DeepSeek 冒烟 · Lite",
    "GLM 发版 · Verified",
    "团队资产 · Verified",
    "Mac 全量 · Verified",
    "Codex Lite 回归",
    "Claude 夜间 · Lite",
    "OpenCode 发版 · Verified",
    "Kimi 冒烟 · Lite",
    "pi 发版 · Verified",
    "GLM 夜间 · Lite",
    "团队资产夜间 · Verified",
  ];
  const datasets = [
    { dataset: "SWE-bench Verified", version: "v2026.10", count: 500 },
    { dataset: "SWE-bench Lite", version: "v2026.09", count: 300 },
  ];
  const agents = [
    { agent: "Codex CLI", version: "0.114.0", key: "codex" },
    { agent: "Claude Code", version: "2.1.4", key: "claude" },
    { agent: "OpenCode", version: "1.8.2", key: "opencode" },
    { agent: "pi", version: "0.62.1", key: "pi" },
  ];
  const models = [
    { provider: "DeepSeek", model: "deepseek-v4.1-flash", credential: "DeepSeek · sk-ds-••••8c21" },
    { provider: "智谱 GLM", model: "glm-5", credential: "GLM · sk-gl-••••c731" },
    { provider: "Kimi", model: "kimi-k2.5", credential: "Kimi · sk-km-••••7f02" },
    { provider: "MiniMax", model: "MiniMax-M2.1", credential: "MiniMax · sk-mm-••••4a90" },
  ];
  const pools = [
    { pool: "Linux Spot Pool", meta: "6 在线 / 8 上限", concurrency: 8 },
    { pool: "Mac mini · M4", meta: "4 在线 / 4 上限", concurrency: 4 },
  ];
  const assets = [
    { source: "superpowers", name: "Superpowers", ref: "main", commit: "a8e7c31", count: 3, meta: "main · 3 项 · 提交 a8e7c31" },
    { source: "team-assets", name: "Platform Team Assets", ref: "release/2026.11", commit: "91b2ac0", count: 4, meta: "release/2026.11 · 4 项 · 提交 91b2ac0" },
    { source: null, name: "Runtime 内置能力", ref: "—", commit: null, count: 0, meta: "未选择资产源" },
  ];
  const variants = names.map((name, index) => {
    const dataset = datasets[index % datasets.length];
    const agent = agents[index % agents.length];
    const model = models[index % models.length];
    const pool = pools[index % pools.length];
    const source = assets[index % assets.length];
    const status = index % 5 === 0 ? "running" : index % 4 === 0 ? "partial" : "completed";
    const day = 22 - (index % 12);
    const clock = `${String(8 + (index % 10)).padStart(2, "0")}:${String((index * 7) % 60).padStart(2, "0")}`;
    return {
      id: `tpl-${String(index + 4).padStart(3, "0")}`,
      name,
      description: `固定 ${dataset.dataset} 与 ${agent.agent}，用于${index % 2 ? "日常回归" : "发版验收"}的复用组合。`,
      enabled: index % 7 !== 6,
      dataset: dataset.dataset,
      datasetVersion: dataset.version,
      datasetCount: dataset.count,
      agent: agent.agent,
      agentVersion: agent.version,
      runtimeKey: agent.key,
      assetSource: source.source,
      assetSourceName: source.name,
      assetRef: source.ref,
      assetCommit: source.commit,
      assetCount: source.count,
      assetMeta: source.meta,
      model: model.model,
      provider: model.provider,
      credential: model.credential,
      pool: pool.pool,
      poolMeta: pool.meta,
      caseSelection: `全部 ${dataset.count} 个用例`,
      concurrency: pool.concurrency,
      timeout: "单用例 30 分钟",
      retries: index % 3 === 0 ? "开启 · 最多 1 次" : "关闭 · 每用例 1 次 attempt",
      maxTurns: "默认 200 轮",
      agentTimeout: "30 分钟",
      promptSuffix: "",
      updated: `11 月 ${day} 日 ${clock}`,
      createdBy: index % 5 === 0 ? "李雷" : "张宁",
      launches: Math.max(1, 18 - index),
      costEstimate:
        index % 6 === 0 ? null : dataset.count === 500 ? "¥126–158" : "¥76–95",
      lastRun: {
        id: `eval-${100 + index}`,
        status,
        at: `11 月 ${day} 日 ${String(9 + (index % 8)).padStart(2, "0")}:12`,
        progress: status === "running" ? 42 : 100,
      },
      recentRuns: [
        {
          id: `eval-${100 + index}`,
          status,
          progress: status === "running" ? 42 : 100,
          result: status === "running" ? "94 / 231 已解决" : `${120 + index} / ${dataset.count} · ${(30 + (index % 12)).toFixed(1)}%`,
          at: `11 月 ${day} 日`,
          duration: "2h 30m",
        },
      ],
    };
  });
  return [...seeds, ...variants];
}

function sidebarPreference() {
  const requested = new URLSearchParams(location.search).get("sidebar");
  if (requested === "collapsed") return true;
  if (requested === "expanded") return false;
  try {
    return localStorage.getItem("ep.sidebar.collapsed") === "1";
  } catch {
    return false;
  }
}

const DEFAULT_IMAGE_SOURCES = [
  { id: "docker-hub", name: "Docker Hub", registry: "registry-1.docker.io", prefix: "", enabled: true, builtin: true },
  { id: "1panel", name: "1Panel 镜像加速", registry: "docker.1panel.live", prefix: "", enabled: true, builtin: true },
  { id: "daocloud", name: "DaoCloud", registry: "docker.m.daocloud.io", prefix: "", enabled: false, builtin: false },
  { id: "ghcr", name: "GHCR", registry: "ghcr.io", prefix: "acme", enabled: false, builtin: false },
];

// 原型示例：本次评测涉及的 6 个 SWE-bench 用例镜像。真实实现会按选中
// 用例解析并去重镜像，逐个检查 OSS tar 是否存在，再决定是否入队补齐。
const IMAGE_PREP_IMAGES = [
  {
    key: "astropy__astropy-12907",
    image: "swebench/sweb.eval.x86_64.astropy_1776_astropy-12907:latest",
    status: "ready",
    size: "1.12 GB",
    digest: "4f9c…a12e",
    source: "Docker Hub",
    cleanup: "已清理",
  },
  {
    key: "astropy__astropy-13033",
    image: "swebench/sweb.eval.x86_64.astropy_1776_astropy-13033:latest",
    status: "ready",
    size: "1.08 GB",
    digest: "8a21…c904",
    source: "1Panel 镜像加速",
    cleanup: "已清理",
  },
  {
    key: "astropy__astropy-13236",
    image: "swebench/sweb.eval.x86_64.astropy_1776_astropy-13236:latest",
    status: "ready",
    size: "1.15 GB",
    digest: "b7d0…3e18",
    source: "Docker Hub",
    cleanup: "已清理",
  },
  {
    key: "astropy__astropy-13398",
    image: "swebench/sweb.eval.x86_64.astropy_1776_astropy-13398:latest",
    status: "preparing",
    size: "—",
    digest: "1c6e…9f42",
    source: "1Panel 镜像加速 · 拉取中",
    cleanup: "上传后清理",
  },
  {
    key: "astropy__astropy-13453",
    image: "swebench/sweb.eval.x86_64.astropy_1776_astropy-13453:latest",
    status: "preparing",
    size: "—",
    digest: "d92a…7b05",
    source: "Docker Hub · 拉取中",
    cleanup: "上传后清理",
  },
  {
    key: "astropy__astropy-13579",
    image: "swebench/sweb.eval.x86_64.astropy_1776_astropy-13579:latest",
    status: "failed",
    size: "—",
    digest: "e3b8…5c71",
    source: "4 个公开源均超时",
    cleanup: "已清理（等待重试）",
    error: "Docker Hub / 1Panel / DaoCloud / GHCR 均超时；未写入 OSS。",
  },
];

function imagePrepSeed() {
  return {
    images: IMAGE_PREP_IMAGES.map((image) => ({ ...image })),
    timer: null,
    checkedAt: "14:28",
  };
}

const ui = {
  sidebarCollapsed: sidebarPreference(),
  modelFilter: "",
  datasetSearch: "",
  datasetCategory: "all",
  datasetStatus: "all",
  datasetPage: 1,
  datasetPageSize: 6,
  resourceTab: "pools",
  poolConnection: "",
  poolSupplyMode: "",
  assetWizard: {
    repoUrl: "https://github.com/obra/superpowers",
    defaultRef: "main",
    scanPath: "skills",
    selectionMode: "directory",
    typeFilter: "all",
    scanned: false,
    scanning: false,
    assets: [],
    selectedPaths: [],
    showManual: false,
    scanToken: 0,
    page: 1,
    pageSize: 5,
    runtimeEnabled: false,
    installCommand: "npm install -g @fission-ai/openspec",
    initCommand: "openspec init",
    loadTesting: false,
    loadTestPassed: false,
    loadTestResult: null,
    scannedSource: null,
    staticEmpty: false,
  },
  datasetLoading: false,
  importStep: 1,
  datasetAgentTimeout: "30",
  importImageCheck: "failed",
  imageSources: DEFAULT_IMAGE_SOURCES.map((source) => ({ ...source })),
  imageSourcesDirty: false,
  importProgress: 0,
  importTimer: null,
  newEvalStep: 1,
  templates: buildTemplateCatalog(),
  newEval: {
    dataset: "verified",
    agent: "codex",
    assetSource: "superpowers",
    assetRef: "main",
    assetVerifiedRef: "main",
    assetCommit: "a8e7c31",
    selectedAssets: ["using-superpowers", "brainstorming", "test-driven-development"],
    assetPage: 1,
    assetPageSize: 8,
    assetTypeFilter: "all",
    credentialMode: "existing",
    credential: "deepseek",
    temporaryProvider: "MiniMax",
    temporaryModel: "MiniMax-M2.1",
    pool: "linux",
    promptSuffix: "",
    maxTurns: "",
    agentTimeout: "30",
    saveAsTemplate: false,
    templateName: "日常回归 · Verified",
    templateDescription: "固定数据集、Agent 资产、模型与资源池，供后续一键启动。",
    templateSaveAttempted: false,
    attemptRetry: { enabled: false, count: 1 },
    selfEvolution: { enabled: false, baseUrl: "", workspaceId: "", token: "" },
  },
  imagePrep: imagePrepSeed(),
  traceSpan: "span-root",
  traceFilter: "all",
  caseFilter: "all",
  caseSearch: "",
  casePage: 1,
  casePageSize: 20,
  templateSearch: "",
  templateStatus: "all",
  templatePage: 1,
  templatePageSize: 10,
  templateHistory: { templateId: null, status: "all", page: 1, pageSize: 10 },
  showLoginError: false,
};



const navItems = [
  { section: "工作台", items: [{ id: "overview", label: "总览", icon: "overview", path: "/overview" }] },
  {
    section: "评测",
    items: [
      { id: "evals", label: "评测任务", icon: "play", path: "/evals", badge: "3" },
      { id: "eval-templates", label: "评测模板", icon: "list", path: "/evals/templates" },
      { id: "datasets", label: "数据集", icon: "database", path: "/datasets" },
    ],
  },
  {
    section: "配置",
    items: [
      { id: "assets", label: "Agent 资产", icon: "boxes", path: "/assets" },
      { id: "models", label: "模型凭据", icon: "key", path: "/models" },
      { id: "resources", label: "资源池", icon: "server", path: "/resources" },
    ],
  },
  {
    section: "系统",
    items: [
      { id: "dataset-images", label: "数据集镜像源", icon: "server", path: "/settings/dataset-images" },
      { id: "deployment", label: "交付流水线", icon: "pipeline", path: "/deployment" },
    ],
  },
];

function currentRoute() {
  const raw = location.hash.replace(/^#/, "") || "/login";
  const [path, query = ""] = raw.split("?");
  return {
    path,
    parts: path.split("/").filter(Boolean),
    query: new URLSearchParams(query),
    raw,
  };
}

function go(path) {
  closeOverlay();
  const next = `#${path}`;
  if (location.hash === next) {
    render();
  } else {
    location.hash = path;
  }
}

function esc(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function statusTag(status, label) {
  const labels = {
    running: "运行中",
    completed: "已完成",
    partial: "部分成功",
    resolved: "已解决",
    unresolved: "未解决",
    failed: "失败",
    queued: "排队中",
    cancelled: "已取消",
    timeout: "超时",
    active: "可用",
    healthy: "健康",
    warning: "需关注",
    restricted: "无权限",
  };
  const classes = {
    running: "tag-primary",
    completed: "tag-success",
    partial: "tag-warning",
    resolved: "tag-success",
    unresolved: "tag-warning",
    failed: "tag-danger",
    queued: "tag-neutral",
    cancelled: "tag-neutral",
    timeout: "tag-danger",
    active: "tag-success",
    healthy: "tag-success",
    warning: "tag-warning",
    restricted: "tag-neutral",
  };
  const dot = ["running", "resolved", "completed", "healthy", "active"].includes(status);
  return `<span class="tag ${classes[status] || "tag-neutral"}">${dot ? '<span class="status-dot pulse"></span>' : ""}${label || labels[status] || status}</span>`;
}

function runStatusSummary(run) {
  const unresolved = Math.max(0, run.completed - run.resolved - run.failed);
  const running = Math.max(0, run.runningCases);
  const queued = Math.max(0, run.submitted - run.completed - running);
  return {
    resolved: run.resolved,
    unresolved,
    failed: run.failed,
    running,
    queued,
    completed: run.completed,
    submitted: run.submitted,
    accounted: run.resolved + unresolved + run.failed + running + queued,
    progress: run.submitted ? Math.round((run.completed / run.submitted) * 100) : 0,
    stageRate: run.completed ? (run.resolved / run.completed) * 100 : 0,
    overallRate: run.submitted ? (run.resolved / run.submitted) * 100 : 0,
  };
}

function statusProgressBar(summary, className = "status-progress") {
  const total = summary.submitted || 1;
  const segments = [
    ["resolved", "已解决", summary.resolved],
    ["unresolved", "未解决", summary.unresolved],
    ["running", "运行中", summary.running],
    ["failed", "失败 / 超时", summary.failed],
    ["queued", "排队", summary.queued],
  ];
  return `
    <div class="${className}" role="img" aria-label="${segments.map(([, label, count]) => `${label} ${count}`).join("，")}">
      ${segments
        .filter(([, , count]) => count > 0)
        .map(([key, label, count]) => `<span class="${key}" style="width:${(count / total) * 100}%" title="${label} ${count} · ${((count / total) * 100).toFixed(1)}%"></span>`)
        .join("")}
    </div>
  `;
}

function evalCasesForRun(run) {
  const repositories = [
    "django/django",
    "sympy/sympy",
    "matplotlib/matplotlib",
    "astropy/astropy",
    "scikit-learn/scikit-learn",
    "pytest-dev/pytest",
    "pydata/xarray",
    "sphinx-doc/sphinx",
  ];
  const summary = runStatusSummary(run);
  const statusPool = [
    ...Array.from({ length: summary.resolved }, () => "resolved"),
    ...Array.from({ length: summary.unresolved }, () => "unresolved"),
    ...Array.from({ length: Math.min(2, summary.failed) }, () => "timeout"),
    ...Array.from({ length: Math.max(0, summary.failed - 2) }, () => "failed"),
    ...Array.from({ length: summary.running }, () => "running"),
    ...Array.from({ length: summary.queued }, () => "queued"),
  ];
  while (statusPool.length < run.submitted) statusPool.push("queued");
  const seedCases = mock.cases;
  return Array.from({ length: run.submitted }, (_, index) => {
    const repo = repositories[index % repositories.length];
    const seed = seedCases[index % seedCases.length];
    const project = repo.split("/")[1].replaceAll("-", "_");
    const status = statusPool[(index * 37) % statusPool.length];
    const finished = !["running", "queued"].includes(status);
    return {
      id: index < seedCases.length ? seed.id : `${project}__${project}-${10240 + index}`,
      session:
        status === "queued"
          ? null
          : index < seedCases.length
            ? seed.session
            : mockSessionId(index),
      repo: index < seedCases.length ? seed.repo : repo,
      difficulty: seed.difficulty,
      status,
      score: status === "resolved" ? "1.0" : finished ? "0.0" : "—",
      duration: finished ? `${4 + (index % 24)}m ${String((index * 13) % 60).padStart(2, "0")}s` : status === "running" ? "6m 28s" : "—",
      tokens: finished || status === "running" ? `${180 + ((index * 29) % 760)}.${index % 10}k` : "—",
    };
  });
}

function parseTokenLabel(label) {
  if (typeof label !== "string") return 0;
  const match = /^([\d.]+)k$/i.exec(label.trim());
  return match ? Math.round(Number.parseFloat(match[1]) * 1000) : 0;
}

function formatTokenAmount(value) {
  if (!Number.isFinite(value) || value <= 0) return "—";
  if (value >= 100000000) return `${Number((value / 100000000).toFixed(2))} 亿`;
  if (value >= 10000) return `${Number((value / 10000).toFixed(1))} 万`;
  return value.toLocaleString("zh-CN");
}

function tokenSummaryForRun(run) {
  const cases = evalCasesForRun(run);
  const measured = cases.filter((item) => parseTokenLabel(item.tokens) > 0);
  const total = measured.reduce((sum, item) => sum + parseTokenLabel(item.tokens), 0);
  const input = Math.round(total * 0.88);
  const output = total - input;
  const average = measured.length ? Math.round(total / measured.length) : 0;
  const costMatch = /([\d.]+)/.exec(String(run.cost || ""));
  const costTotal = costMatch ? Number.parseFloat(costMatch[1]) : 0;
  const averageCost = measured.length ? costTotal / measured.length : 0;
  return {
    total,
    input,
    output,
    average,
    coverage: `${measured.length} / ${cases.length}`,
    cost: run.cost || "—",
    averageCost: averageCost > 0 ? `¥${averageCost.toFixed(2)}` : "—",
  };
}

const DATASET_TOKEN_STATS = {
  "swebench-verified": { runs: 45, caseRuns: 270, total: 128574000, perCase: 476200, cost: "¥980.00" },
  "swebench-lite": { runs: 30, caseRuns: 180, total: 61200000, perCase: 340000, cost: "¥486.00" },
};

function datasetTokenStats(id) {
  const stats = DATASET_TOKEN_STATS[id];
  if (!stats) return null;
  const costValue = Number(stats.cost.replace(/[^\d.]/g, ""));
  return {
    ...stats,
    perRun: Math.round(stats.total / stats.runs),
    averageCost: `¥${(costValue / stats.caseRuns).toFixed(2)}`,
  };
}

const DATASET_CASE_TOKEN_SAMPLES = [418600, 281100, 824700, 203400, 691200, 352800];

function datasetCaseToken(index) {
  return formatTokenAmount(DATASET_CASE_TOKEN_SAMPLES[index % DATASET_CASE_TOKEN_SAMPLES.length]);
}

function mockSessionId(index) {
  const hex = (value, width = 8) =>
    (value >>> 0)
      .toString(16)
      .padStart(width, "0")
      .slice(-width);
  return `${hex(0x8a41c6d2 + index * 2654435761)}-${hex(0x4b8d + index, 4)}-4f0a-9e21-${hex(0x5a6b7c8d + index * 97, 12)}`;
}

function shortSessionId(value) {
  return value.length <= 16 ? value : `${value.slice(0, 8)}…${value.slice(-4)}`;
}

function paginationWindow(current, total) {
  const selected = new Set([1, total, current - 1, current, current + 1]);
  const pages = [...selected].filter((page) => page >= 1 && page <= total).sort((a, b) => a - b);
  const items = [];
  pages.forEach((page, index) => {
    if (index > 0 && page - pages[index - 1] > 1) items.push(null);
    items.push(page);
  });
  return items;
}

function assetSourceById(id) {
  return mock.assetSources.find((source) => source.id === id) || mock.assetSources[0];
}

function assetTypeLabel(type) {
  return { skill: "Skill", command: "Command", subagent: "Subagent" }[type] || type;
}

function assetTypeTone(type) {
  return { skill: "tag-primary", command: "tag-violet", subagent: "tag-success" }[type] || "tag-neutral";
}

function evalTemplateById(id) {
  return ui.templates.find((template) => template.id === id) || ui.templates[0];
}

// 模板保存与启动共用同一套镜像 digest 解析：本次覆盖 → 数据集版本 → 平台默认。
// 原型把数据集版本的登记状态直接放进数据，保证“保存时校验”和“启动 blocker”
// 在演示里看到的是同一份依赖，而不是两套文案。
const DATASET_VERSIONS = {
  verified: {
    value: "verified",
    dataset: "SWE-bench Verified",
    version: "v2026.10",
    count: 500,
    executionDigest: "sha256:e082963099ed7d5a5f75a0be46e338be36faae33b2cba5289a9ddbd505997f1f",
    scoringDigest: "sha256:e082963099ed7d5a5f75a0be46e338be36faae33b2cba5289a9ddbd505997f1f",
    digestSource: "数据集版本已登记",
  },
  lite: {
    value: "lite",
    dataset: "SWE-bench Lite",
    version: "v2026.09",
    count: 300,
    executionDigest: "sha256:7b31c2a8d64e0f9a1c5d2e7b4a8f6c3d9e1b0a2c4d6f8e0a1b3c5d7e9f0a2b3c",
    scoringDigest: "sha256:7b31c2a8d64e0f9a1c5d2e7b4a8f6c3d9e1b0a2c4d6f8e0a1b3c5d7e9f0a2b3c",
    digestSource: "数据集版本已登记",
  },
  prod: {
    value: "prod",
    dataset: "SWE-bench Verified",
    version: "v2026.11-m825-prod",
    count: 6,
    executionDigest: null,
    scoringDigest: null,
    digestSource: "数据集版本未登记，平台默认也未配置",
  },
};

function datasetVersionInfo(value) {
  return DATASET_VERSIONS[value] || DATASET_VERSIONS.verified;
}

function imageDigestBlockers(images, version) {
  const blockers = [];
  if (!images.executionDigest) {
    blockers.push({
      code: "execution_image_missing",
      title: "执行镜像 digest 缺失",
      field: "execution.execution_image_digest",
      detail: `数据集版本 ${version} 未登记执行镜像 digest，平台默认也未配置。`,
      fix: `在数据集版本 ${version} 补录执行镜像 digest，或让管理员配置平台默认执行镜像。`,
    });
  }
  if (!images.scoringDigest) {
    blockers.push({
      code: "scoring_image_missing",
      title: "评分镜像 digest 缺失",
      field: "execution.scoring_image_digest",
      detail: `数据集版本 ${version} 未登记评分镜像 digest，平台默认也未配置。`,
      fix: `在数据集版本 ${version} 补录评分镜像 digest，或让管理员配置平台默认评分镜像。`,
    });
  }
  return blockers;
}

function templateImageDigests(template) {
  if (template.imageDigests) return template.imageDigests;
  return {
    executionDigest: "sha256:e082963099ed7d5a5f75a0be46e338be36faae33b2cba5289a9ddbd505997f1f",
    scoringDigest: "sha256:e082963099ed7d5a5f75a0be46e338be36faae33b2cba5289a9ddbd505997f1f",
    digestSource: "数据集版本已登记",
  };
}

function templateDigestBlockers(template) {
  return imageDigestBlockers(templateImageDigests(template), template.datasetVersion);
}

function templateDependencyTag(template) {
  if (!templateDigestBlockers(template).length) return "";
  return '<span class="tag tag-danger" title="镜像 digest 缺失，启动会被阻断">镜像待补</span>';
}

function newEvalImageInfo() {
  return datasetVersionInfo(ui.newEval.dataset);
}

function newEvalDigestBlockers() {
  const info = newEvalImageInfo();
  return imageDigestBlockers(info, info.version);
}

function templateStatusTag(template) {
  if (!template.enabled) return '<span class="tag tag-neutral">已停用</span>';
  return '<span class="tag tag-success"><span class="status-dot pulse"></span>启用</span>';
}

// 停用模板不能启动，操作区保留启用与删除；启用模板仍是一键启动。
function templateActionButtons(template) {
  if (!template.enabled) {
    return `<button class="btn btn-sm" data-action="template-enable" data-template="${template.id}">启用</button><button class="btn btn-sm btn-danger" data-action="template-delete" data-template="${template.id}">删除</button>`;
  }
  return `<button class="btn btn-primary btn-sm" data-action="template-launch" data-template="${template.id}">${icon("play", 13)} 启动</button>`;
}

function templateLastRunTag(lastRun) {
  if (!lastRun || lastRun.status === "draft") return '<span class="tag tag-neutral">尚未启动</span>';
  return statusTag(lastRun.status);
}

function templateSelfEvolution(template) {
  const config = template && template.selfEvolution ? template.selfEvolution : {};
  return {
    enabled: config.enabled === true,
    baseUrl: typeof config.baseUrl === "string" ? config.baseUrl : "",
    workspaceId: typeof config.workspaceId === "string" ? config.workspaceId : "",
    tokenConfigured: config.tokenConfigured === true,
  };
}

function templateSelfEvolutionSummary(template) {
  const config = templateSelfEvolution(template);
  if (!config.enabled) return "未启用";
  const host = config.baseUrl.replace(/^https?:\/\//, "").replace(/\/+$/, "");
  return `已启用 · ${host || "未填地址"} · 工作区 ${config.workspaceId || "未填"}`;
}

function templateSelfEvolutionTag(template) {
  if (!templateSelfEvolution(template).enabled) return "";
  return '<span class="tag tag-violet" style="margin-left:6px" title="自进化上报已启用">上报</span>';
}

const TEMPLATE_HISTORY_STATUSES = ["running", "completed", "partial", "failed", "cancelled"];
const TEMPLATE_HISTORY_PATTERN = ["completed", "completed", "partial", "completed", "failed", "completed", "partial", "cancelled", "completed", "completed"];

function templateHistoryStatusLabel(status) {
  return { running: "运行中", completed: "已完成", partial: "部分成功", failed: "失败", cancelled: "已取消" }[status] || status;
}

function templateHistoryResolved(value) {
  const match = /(\d+)\s*\/\s*\d+/.exec(String(value || ""));
  return match ? Number(match[1]) : 0;
}

function templateHistoryDate(index) {
  const date = new Date("2026-11-23T14:18:00+08:00");
  date.setDate(date.getDate() - (index + 1) * 2);
  date.setHours(9 + (index % 8), (index * 13) % 60, 0, 0);
  return `${date.getMonth() + 1} 月 ${date.getDate()} 日 ${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
}

// 模板详情只内嵌最近 5 条；完整历史按启动次数确定性生成，供浮窗分页、状态
// 筛选和详情跳转使用，避免手工维护几十条重复数据。
function templateHistoryRuns(template) {
  const total = Math.max(0, Number(template.launches) || 0);
  if (!total) return [];
  const templateNumber = Number(String(template.id).replace(/\D/g, "")) || 0;
  const seeded = (template.recentRuns || []).slice(0, total).map((run, index) => ({
    ...run,
    templateVersion: Math.max(1, 3 - Math.floor(index / 4)),
    resolved: templateHistoryResolved(run.result),
    progress: Number(run.progress) || (run.status === "running" ? 46 : 100),
  }));
  const runs = [...seeded];
  for (let index = seeded.length; index < total; index += 1) {
    const status = TEMPLATE_HISTORY_PATTERN[index % TEMPLATE_HISTORY_PATTERN.length];
    const rate = [38.4, 41.2, 36.8, 39.6, 34.2, 40.4][(index + templateNumber) % 6];
    const progress = status === "running" ? 46 : status === "cancelled" ? 8 : 100;
    const completed = Math.round((template.datasetCount * progress) / 100);
    const resolved = status === "cancelled" ? 0 : Math.round((template.datasetCount * rate) / 100);
    runs.push({
      id: `eval-${1000 + templateNumber * 100 + index}`,
      status,
      progress,
      resolved,
      result:
        status === "running"
          ? `${resolved} / ${completed} 已解决`
          : status === "cancelled"
            ? `已取消 · ${completed} / ${template.datasetCount} 已执行`
            : `${resolved} / ${template.datasetCount} · ${rate.toFixed(1)}%`,
      at: templateHistoryDate(index),
      duration:
        status === "running"
          ? "1h 26m"
          : status === "cancelled"
            ? "0h 42m"
            : ["2h 51m", "3h 04m", "2h 37m", "3h 22m", "1h 58m"][(index + templateNumber) % 5],
      templateVersion: Math.max(1, 3 - Math.floor(index / 4)),
    });
  }
  return runs;
}

function templateHistoryRun(template, record) {
  const submitted = template.datasetCount;
  const progress = Number(record.progress) || (record.status === "running" ? 46 : 100);
  const completed = Math.round((submitted * progress) / 100);
  const resolved = record.resolved ?? templateHistoryResolved(record.result);
  const failed = record.status === "failed" ? 7 : record.status === "partial" ? 5 : record.status === "running" ? 2 : 0;
  const runningCases = record.status === "running" ? 9 : 0;
  return {
    id: record.id,
    name: `${template.name} · ${record.at}`,
    templateId: template.id,
    dataset: template.dataset,
    datasetVersion: template.datasetVersion,
    agent: template.agent,
    agentVersion: template.agentVersion,
    model: template.model,
    provider: template.provider,
    pool: template.pool,
    status: record.status,
    progress,
    submitted,
    completed,
    resolved,
    runningCases,
    failed,
    queued: Math.max(0, submitted - completed - runningCases),
    started: record.at,
    duration: record.duration,
    cost: `¥${(submitted * 0.146).toFixed(2)}`,
  };
}

function templateHistoryRunById(runId) {
  for (const template of ui.templates) {
    const record = templateHistoryRuns(template).find((item) => item.id === runId);
    if (record) return templateHistoryRun(template, record);
  }
  return null;
}

function templateHistoryStatusOptions(records) {
  const counts = records.reduce((accumulator, record) => {
    accumulator[record.status] = (accumulator[record.status] || 0) + 1;
    return accumulator;
  }, {});
  return TEMPLATE_HISTORY_STATUSES.map((status) => ({
    status,
    count: counts[status] || 0,
    label: templateHistoryStatusLabel(status),
  }));
}

function openTemplateHistory(templateId) {
  const template = evalTemplateById(templateId);
  const state = ui.templateHistory;
  state.templateId = template.id;
  const all = templateHistoryRuns(template);
  const filtered = state.status === "all" ? all : all.filter((record) => record.status === state.status);
  const pageCount = Math.max(1, Math.ceil(filtered.length / state.pageSize));
  state.page = Math.min(Math.max(1, state.page || 1), pageCount);
  const start = (state.page - 1) * state.pageSize;
  const rows = filtered.slice(start, start + state.pageSize);
  const options = templateHistoryStatusOptions(all);
  const pageItems = paginationWindow(state.page, pageCount);
  const hasFilter = state.status !== "all";
  modal({
    title: `启动历史 · ${esc(template.name)}`,
    subtitle: `${esc(template.dataset)} ${esc(template.datasetVersion)} · ${esc(template.agent)} · ${esc(template.model)} · 共 ${template.launches} 次启动`,
    wide: true,
    className: "template-history-modal",
    body: `
      <div class="template-history-summary">
        <div class="template-history-summary-main">
          <span class="template-history-kicker">固定组合</span>
          <strong>${esc(template.dataset)} ${esc(template.datasetVersion)} · ${esc(template.agent)} · ${esc(template.model)}</strong>
          <span class="small muted">${esc(template.pool)} · ${esc(template.caseSelection)} · 每次启动创建独立评测</span>
        </div>
        <div class="template-history-summary-side">
          ${templateStatusTag(template)}
          <span class="small muted">最近一次 ${esc(template.lastRun && template.lastRun.at ? template.lastRun.at : "尚未启动")}</span>
        </div>
      </div>
      <div class="template-history-panel">
        <div class="template-history-toolbar">
          <select class="select" id="template-history-status" style="width:160px" aria-label="按状态筛选启动历史">
            <option value="all" ${state.status === "all" ? "selected" : ""}>全部状态 (${all.length})</option>
            ${options.map((option) => `<option value="${option.status}" ${state.status === option.status ? "selected" : ""}>${option.label} (${option.count})</option>`).join("")}
          </select>
          <span class="small muted">匹配 ${filtered.length} 条 · 服务端分页</span>
          <label class="small muted template-history-page-size">每页
            <select class="select table-page-size" id="template-history-page-size">
              ${[10, 20, 50].map((size) => `<option value="${size}" ${state.pageSize === size ? "selected" : ""}>${size}</option>`).join("")}
            </select>
          </label>
          ${hasFilter ? `<button class="btn btn-sm" data-action="template-history-filter-reset">清除筛选</button>` : ""}
        </div>
        ${
          rows.length
            ? `<div class="table-wrap"><table class="template-history-table">
                <thead><tr><th>运行</th><th>状态</th><th>结果</th><th>启动时间</th><th>耗时</th><th></th></tr></thead>
                <tbody>${rows
                  .map(
                    (record) => `
                      <tr class="clickable" data-route="/evals/${record.id}?fromTemplate=${template.id}">
                        <td><div class="template-history-run"><span class="table-primary mono">${record.id}</span><span class="tag tag-neutral" title="模板版本">v${record.templateVersion}</span></div></td>
                        <td>${statusTag(record.status)}</td>
                        <td><strong>${esc(record.result)}</strong></td>
                        <td>${esc(record.at)}</td>
                        <td>${esc(record.duration)}</td>
                        <td><button class="btn btn-sm" data-route="/evals/${record.id}?fromTemplate=${template.id}">查看 ${icon("arrowRight", 12)}</button></td>
                      </tr>
                    `,
                  )
                  .join("")}</tbody>
              </table></div>`
            : `<div class="table-empty template-history-empty">
                <div class="empty-mark">${icon("clock", 20)}</div>
                <strong>${hasFilter ? "没有符合状态的启动记录" : "还没有启动记录"}</strong>
                <div class="small muted">${hasFilter ? "清除状态筛选查看全部历史。" : "从该模板一键启动后，运行会在这里按时间倒序出现。"}</div>
                ${hasFilter ? `<button class="btn btn-sm" style="margin-top:12px" data-action="template-history-filter-reset">清除筛选</button>` : ""}
              </div>`
        }
        <div class="table-pagination template-history-pagination">
          <div class="row small muted">
            <span>显示 ${filtered.length ? start + 1 : 0}–${Math.min(start + state.pageSize, filtered.length)} / ${filtered.length}</span>
            <span>·</span><span>共 ${pageCount} 页</span>
          </div>
          <div class="pagination-buttons">
            <button class="page-button" data-action="template-history-page" data-page="${state.page - 1}" ${state.page === 1 ? "disabled" : ""}>${icon("arrowLeft", 12)}</button>
            ${pageItems.map((page) => page === null ? '<span class="pagination-ellipsis">…</span>' : `<button class="page-button ${state.page === page ? "active" : ""}" data-action="template-history-page" data-page="${page}">${page}</button>`).join("")}
            <button class="page-button" data-action="template-history-page" data-page="${state.page + 1}" ${state.page === pageCount ? "disabled" : ""}>${icon("arrowRight", 12)}</button>
          </div>
        </div>
      </div>
      <div class="template-history-api small muted">
        <span class="mono">GET /api/v1/evaluations?template_id=${template.id}&amp;status=&amp;limit=&amp;offset=</span>
        <span>按启动时间倒序；点击任意一行进入评测详情</span>
      </div>
    `,
    footer: `<button class="btn" data-action="close-modal">关闭</button>`,
  });
}

function createTemplateFromWizard() {
  const datasetInfo = newEvalImageInfo();
  const dataset = datasetInfo.dataset;
  const datasetVersion = datasetInfo.version;
  const datasetCount = datasetInfo.count;
  const agent = { codex: "Codex CLI", claude: "Claude Code", opencode: "OpenCode", pi: "pi" }[ui.newEval.agent];
  const agentVersion = { codex: "0.114.0", claude: "2.1.4", opencode: "1.8.2", pi: "0.62.1" }[ui.newEval.agent];
  const source = assetSourceById(ui.newEval.assetSource);
  const model =
    ui.newEval.credential === "deepseek"
      ? { provider: "DeepSeek", model: "deepseek-v4.1-flash", credential: "DeepSeek · sk-ds-••••8c21" }
      : { provider: "智谱 GLM", model: "glm-5", credential: "GLM · sk-gl-••••c731" };
  const isMac = ui.newEval.pool === "mac";
  const reporting = ui.newEval.selfEvolution;
  const template = {
    id: `tpl-${String(ui.templates.length + 1).padStart(3, "0")}`,
    name: ui.newEval.templateName.trim() || `新建模板 · ${dataset}`,
    description: ui.newEval.templateDescription.trim() || "由发起评测向导保存的固定组合。",
    enabled: true,
    dataset,
    datasetVersion,
    datasetCount,
    imageDigests: {
      executionDigest: datasetInfo.executionDigest,
      scoringDigest: datasetInfo.scoringDigest,
      digestSource: datasetInfo.digestSource,
    },
    agent,
    agentVersion,
    runtimeKey: ui.newEval.agent,
    assetSource: source.id,
    assetSourceName: source.name,
    assetRef: ui.newEval.assetRef,
    assetCommit: ui.newEval.assetCommit,
    assetCount: ui.newEval.selectedAssets.length,
    assetMeta: `${ui.newEval.assetRef} · ${ui.newEval.selectedAssets.length} 项 · 提交 ${ui.newEval.assetCommit}`,
    model: model.model,
    provider: model.provider,
    credential: model.credential,
    pool: isMac ? "Mac mini · M4" : "Linux Spot Pool",
    poolMeta: isMac ? "4 在线 / 4 上限" : "6 在线 / 8 上限",
    caseSelection: `全部 ${datasetCount} 个用例`,
    concurrency: isMac ? 4 : 8,
    timeout: `单用例 ${ui.newEval.agentTimeout || ui.datasetAgentTimeout} 分钟`,
    retries: attemptRetryState().enabled ? `开启 · 最多 ${attemptRetryState().count} 次` : "关闭 · 每用例 1 次 attempt",
    maxTurns: ui.newEval.maxTurns ? `${ui.newEval.maxTurns} 轮` : "默认 200 轮",
    agentTimeout: `${ui.newEval.agentTimeout || ui.datasetAgentTimeout} 分钟`,
    promptSuffix: ui.newEval.promptSuffix,
    selfEvolution: {
      enabled: reporting.enabled === true,
      baseUrl: reporting.enabled ? reporting.baseUrl.trim() : "",
      workspaceId: reporting.enabled ? reporting.workspaceId.trim() : "",
      tokenConfigured: reporting.enabled ? Boolean(reporting.token.trim()) : false,
    },
    updated: "刚刚",
    createdBy: "张宁",
    launches: 0,
    lastRun: { id: null, status: "draft", at: "尚未启动", progress: 0 },
    recentRuns: [],
  };
  ui.templates.unshift(template);
  ui.newEval.templateName = template.name;
  ui.newEval.templateDescription = template.description;
  return template;
}

function quickTemplateRow(template) {
  const last = template.lastRun;
  const actionButtons = templateActionButtons(template);
  return `
    <div class="quick-template-row">
      <div class="quick-template-glyph">${icon("boxes", 16)}</div>
      <div class="quick-template-main">
        <button class="template-name" data-action="template-detail" data-template="${template.id}">${esc(template.name)}</button>
        <div class="quick-template-combo">${esc(template.dataset)} · ${esc(template.agent)} · ${esc(template.provider)} ${esc(template.model)} · ${esc(template.pool)}</div>
      </div>
      <div class="quick-template-last">${templateLastRunTag(last)}<span>${esc(last.at)}</span></div>
      <div class="quick-template-actions">
        <button class="btn btn-sm" data-action="template-detail" data-template="${template.id}">详情</button>
        ${actionButtons}
      </div>
    </div>
  `;
}

function templateListRow(template) {
  const last = template.lastRun;
  const actionButtons = templateActionButtons(template);
  return `
    <tr>
      <td>
        <button class="template-name" data-action="template-detail" data-template="${template.id}">${esc(template.name)}</button>
        <div class="table-secondary template-list-desc">${esc(template.description)}</div>
      </td>
      <td>
        <div class="template-combo-line"><strong>${esc(template.dataset)}</strong><span>${esc(template.datasetVersion)} · ${template.datasetCount} 用例</span></div>
        <div class="template-combo-line"><span>${esc(template.agent)} · ${esc(template.provider)} ${esc(template.model)}</span></div>
        <div class="template-combo-line"><span>${esc(template.pool)} · ${esc(template.assetSourceName)}</span></div>
      </td>
      <td>${templateStatusTag(template)}${templateSelfEvolutionTag(template)}${templateDependencyTag(template)}</td>
      <td>${templateLastRunTag(last)}<div class="table-secondary">${esc(last.at)}</div></td>
      <td>${template.launches} 次</td>
      <td>
        <div>${template.costEstimate ? esc(template.costEstimate) : "—"}</div>
        <div class="table-secondary">${template.costEstimate ? "启动时重新计算" : "未填写定价"}</div>
      </td>
      <td class="small muted">${esc(template.updated)}</td>
      <td>
        <div class="row template-list-actions">
          <button class="btn btn-sm" data-action="template-detail" data-template="${template.id}">详情</button>
          <button class="btn btn-sm" data-action="template-api" data-template="${template.id}">接口</button>
          <button class="btn btn-sm" data-action="template-history" data-template="${template.id}">历史</button>
          ${actionButtons}
        </div>
      </td>
    </tr>
  `;
}


function imageBlockerItems(blockers) {
  return `<div class="image-blocker-list">${blockers
    .map(
      (blocker) => `
        <article class="image-blocker">
          <div class="image-blocker-head">
            <span class="tag tag-danger">${esc(blocker.title)}</span>
            <code>${esc(blocker.code)}</code>
            <span class="small muted">字段 ${esc(blocker.field)}</span>
          </div>
          <p>${esc(blocker.detail)}</p>
          <p class="image-blocker-fix"><strong>修复建议：</strong>${esc(blocker.fix)}</p>
        </article>`,
    )
    .join("")}</div>`;
}

function templateFixedRows(template) {
  const reporting = templateSelfEvolution(template);
  const images = templateImageDigests(template);
  const blockers = templateDigestBlockers(template);
  return `
    <div class="template-fixed-row"><span>数据集</span><strong>${esc(template.dataset)}</strong><small>${esc(template.datasetVersion)} · ${template.datasetCount} 用例</small></div>
    <div class="template-fixed-row"><span>Agent 资产</span><strong>${esc(template.agent)} ${esc(template.agentVersion)}</strong><small>${esc(template.assetSourceName)} · ${esc(template.assetMeta)}</small></div>
    <div class="template-fixed-row"><span>模型</span><strong>${esc(template.provider)} · ${esc(template.model)}</strong><small>${esc(template.credential)} · 启动时换发短期凭据</small></div>
    <div class="template-fixed-row"><span>资源池</span><strong>${esc(template.pool)}</strong><small>${esc(template.poolMeta)} · 最大并发 ${template.concurrency}</small></div>
    <div class="template-fixed-row"><span>镜像依赖</span><strong class="${blockers.length ? "text-danger" : ""}">${blockers.length ? `${blockers.length} 项 digest 缺失` : "执行 / 评分镜像已就绪"}</strong><small>${esc(images.digestSource)}${blockers.length ? " · 启动会被阻断" : ""}</small></div>
    <div class="template-fixed-row"><span>自进化上报</span><strong>${esc(templateSelfEvolutionSummary(template))}</strong><small>${reporting.enabled ? "终态上报未通过用例 · 令牌加密保存，不回显" : "未启用：评测行为与现状一致"}</small></div>
  `;
}

function templateApiBody(template) {
  return `
    <div class="api-summary">
      <div><span>Base URL</span><code>https://eval.acme.internal</code></div>
      <div><span>模板 ID</span><code>${template.id}</code></div>
      <div><span>鉴权</span><span>控制台会话 Cookie 或服务令牌 Bearer（hev_…）；启动需管理员权限或 eval:launch 令牌</span></div>
    </div>
    <div class="api-list">
      <div class="api-item">
        <div class="api-item-head"><span class="api-method get">GET</span><code>/api/v1/eval-templates?q=&amp;status=&amp;limit=&amp;offset=</code></div>
        <p>控制台管理列表：按名称、数据集、Agent、模型搜索，按启用状态筛选，服务端分页返回 total；不属于三个执行接口。</p>
        <pre class="api-code">GET /api/v1/eval-templates?q=&amp;status=&amp;limit=20&amp;offset=0
{"status":"ok","items":[{"id":"${template.id}","name":"${esc(template.name)}","enabled":true,"version":3,"launch_count":18,"preflight":{"status":"ready"}}],"total":3,"limit":20,"offset":0}</pre>
      </div>
      <div class="api-item">
        <div class="api-item-head"><span class="api-method post">POST</span><code>/api/v1/eval-templates/${template.id}/launch</code></div>
        <p>按模板触发一次评测，返回 run_id 与状态/结果地址；幂等键重放返回同一 run。控制台一键启动不携带覆盖；机器触发（持 <code>eval:launch</code> 的服务令牌）可在 body 传可选 <code>asset_override</code>（repo_url、ref、commit、asset_paths、asset_types，缺省继承模板）与 <code>lineage</code>，把评测钉在指定候选 commit 上，202 回显 <code>asset.resolved_commit</code> 供比对。</p>
        <pre class="api-code">curl -sS -X POST "https://eval.acme.internal/api/v1/eval-templates/${template.id}/launch" \\
  -H 'Content-Type: application/json' \\
  -b 'ep_session=&lt;session&gt;' \\
  -d '{"idempotency_key":"nightly-20261122"}'</pre>
        <pre class="api-code">curl -sS -X POST "https://eval.acme.internal/api/v1/eval-templates/${template.id}/launch" \\
  -H 'Content-Type: application/json' \\
  -H 'Authorization: Bearer hev_&lt;service-token&gt;' \\
  -d '{"idempotency_key":"evo-round-12","asset_override":{"repo_url":"https://github.com/acme/agent-assets","ref":"candidate","commit":"a82a590ade533b9ce8cc46f9be250e1a726da2d3","asset_paths":["skills/reviewer"]},"lineage":{"evolutionRunId":"evo-12","evolutionRoundId":"round-3","roundSeq":3,"parentCommit":"bff0c1e29a44e0a1c3d5e6f708192a3b4c5d6e7f"}}'</pre>
        <pre class="api-code">HTTP/1.1 202 Accepted
{"run_id":"eval-007","template_id":"${template.id}","status":"queued","status_url":"/api/v1/eval-runs/eval-007/status","result_url":"/api/v1/eval-runs/eval-007/results","created":true,"asset":{"repo_url":"https://github.com/acme/agent-assets","requested_ref":"candidate","requested_commit":"a82a590ade533b9ce8cc46f9be250e1a726da2d3","resolved_commit":"a82a590ade533b9ce8cc46f9be250e1a726da2d3","asset_snapshot_id":"snap-042","bundle_digest":"sha256:5d87e384133a42874f3b09458c3efef6c1b05bc46036364cbd7a05b2cae59920"}}</pre>
      </div>
      <div class="api-item">
        <div class="api-item-head"><span class="api-method get">GET</span><code>/api/v1/eval-runs/{run_id}/status</code></div>
        <p>轮询执行状态、进度与是否终态；terminal=true 后停止轮询，再读取结果。控制台会话或持 eval:read 的服务令牌均可读取；冻结过资产快照的 run 回显 asset（resolved_commit、asset_snapshot_id、requested_ref）。</p>
        <pre class="api-code">GET /api/v1/eval-runs/eval-004/status
{"status":"running","terminal":false,"progress":{"finished":231,"total":500},"asset":{"resolved_commit":"a82a590ade533b9ce8cc46f9be250e1a726da2d3","asset_snapshot_id":"snap-042","requested_ref":"candidate"}}</pre>
      </div>
      <div class="api-item">
        <div class="api-item-head"><span class="api-method get">GET</span><code>/api/v1/eval-runs/{run_id}/results</code></div>
        <p>读取指标快照；运行中 is_final=false，终态后返回完整指标与 token 摘要。鉴权同 status；launch 提供 lineage 时原样回显。</p>
        <pre class="api-code">GET /api/v1/eval-runs/eval-004/results
{"status":"completed","is_final":true,"items":[{"metric_key":"resolve_rate","value":0.412}],"asset":{"resolved_commit":"a82a590ade533b9ce8cc46f9be250e1a726da2d3","asset_snapshot_id":"snap-042","requested_ref":"candidate"},"lineage":{"evolutionRunId":"evo-12","evolutionRoundId":"round-3","roundSeq":3}}</pre>
      </div>
      <div class="api-item">
        <div class="api-item-head"><span class="api-method post">POST</span><code>/api/v1/service-tokens</code></div>
        <p>机器身份（仅管理员会话）：创建/列表/撤销服务令牌，scope 取 <code>eval:launch</code> / <code>eval:read</code>，可配模板白名单与并发/预算上限；明文仅在创建响应返回一次，库内只存哈希，机器启动的 <code>created_by</code> 落 <code>svc:&lt;name&gt;</code>。无凭据 401、scope 或白名单不足 403、达到上限 429 service_token_limit_exceeded；撤销用 <code>DELETE /api/v1/service-tokens/{token_id}</code>。</p>
        <pre class="api-code">curl -sS -X POST "https://eval.acme.internal/api/v1/service-tokens" \\
  -H 'Content-Type: application/json' \\
  -b 'ep_session=&lt;session&gt;' \\
  -d '{"name":"harness-evolution","scopes":["eval:launch","eval:read"],"template_allowlist":["${template.id}"],"max_concurrent_runs":2}'
{"status":"ok","service_token":{"id":"tok-01","name":"harness-evolution","scopes":["eval:launch","eval:read"],"template_allowlist":["${template.id}"],"active":true},"token":"hev_x8…（仅此一次返回，撤销后名称不复用）"}</pre>
      </div>
    </div>
    <div class="banner">${icon("share", 15)}<div><strong>自进化上报随模板保存。</strong> 创建/更新模板时传 <code>self_evolution</code>（<code>base_url</code>、<code>workspace_id</code>、<code>token</code>）；令牌加密存储、任何响应不回显。一键启动沿用模板配置，不在启动请求里覆盖；机器触发的 <code>asset_override</code> 只注入资产来源，不改上报开关，模板启用上报时随响应 <code>warnings</code> 提示一次。</div></div>
    <div class="banner">${icon("shield", 15)}<div><strong>模板只固化选择，不固化执行结果。</strong> 每次启动都会重新解析资产 Ref 并冻结新的快照；模板后续编辑不会改变已启动的评测。</div></div>
  `;
}

function openTemplateApi(templateId) {
  const template = evalTemplateById(templateId);
  modal({
    title: "模板接口",
    subtitle: `${template.name} · 列表查询与触发、状态、结果三个执行接口`,
    wide: true,
    body: templateApiBody(template),
    footer: `<button class="btn" data-action="close-modal">关闭</button><button class="btn btn-primary" data-action="template-launch" data-template="${template.id}">${icon("play", 13)} 一键启动</button>`,
  });
}

function openTemplateLaunch(templateId, { failed = false } = {}) {
  const template = evalTemplateById(templateId);
  const blockers = templateDigestBlockers(template);
  if (failed && blockers.length) {
    modal({
      title: "启动被阻断",
      subtitle: "启动前一致性检查未通过；没有创建评测",
      wide: true,
      className: "template-launch-blocked-modal",
      body: `
        <div class="launch-blocked-head">
          <div class="danger-illustration">${icon("alert", 20)}</div>
          <div>
            <h3>发现 ${blockers.length} 个阻断项</h3>
            <p class="small muted">镜像 digest 按「本次覆盖 → 数据集版本 → 平台默认」解析，三处都为空，启动无法继续。</p>
          </div>
        </div>
        ${imageBlockerItems(blockers)}
        <div class="banner warning" style="margin-top:14px">${icon("shield", 15)}<div><strong>本次没有创建评测，也没有占用资源。</strong> 资产加载、容量与模型凭据仍会在下次启动时重新检查。</div></div>
      `,
      footer: `<button class="btn" data-action="close-modal">关闭</button><button class="btn" data-action="template-launch" data-template="${template.id}">返回确认</button>`,
    });
    return;
  }
  modal({
    title: `从「${template.name}」启动？`,
    subtitle: "配置已固化，启动时不再询问；只确认本次费用与容量",
    body: `
      <div class="template-fixed-list">${templateFixedRows(template)}</div>
      <div class="review-box" style="margin-top:14px">
        <div class="summary-item"><span class="summary-label">用例范围</span><span class="summary-value">${esc(template.caseSelection)}</span></div>
        <div class="summary-item"><span class="summary-label">最大并发</span><span class="summary-value">${template.concurrency} Runner</span></div>
        <div class="summary-item"><span class="summary-label">超时与重试</span><span class="summary-value">${esc(template.timeout)} · ${esc(template.retries)}</span></div>
        <div class="summary-item"><span class="summary-label">预计费用</span><span class="summary-value">${template.datasetCount <= 10 ? "¥6–9" : "¥126–158"}</span></div>
      </div>
      ${
        blockers.length
          ? `<div class="banner danger" style="margin-top:14px">${icon("alert", 15)}<div><strong>启动前预检发现 ${blockers.length} 个镜像阻断项。</strong> 点击确认启动后会给出具体原因与修复建议；本次不会创建评测。</div></div>`
          : `<div class="banner warning" style="margin-top:14px">${icon("alert", 15)}<div><strong>这会占用 ${esc(template.pool)} 并产生模型费用。</strong> 启动后平台会重新解析资产 Ref、检查镜像与环境，再创建评测记录。</div></div>`
      }
    `,
    footer: `<button class="btn" data-action="close-modal">取消</button><button class="btn btn-primary" data-action="confirm-template-launch" data-template="${template.id}">${icon("play", 13)} 确认启动</button>`,
  });
}

// 启动不再是“一次请求等到全部完成”：先返回 202，再在弹层里展示资产解析、
// 镜像校验和评测创建的当前阶段。原型用本地计时模拟后台进度；生产实现见
// issue 的“最终解决方案”，由前端轮询启动状态接口驱动同一套步骤。
let templateLaunchProgress = null;
let templateLaunchTimer = null;

function templateLaunchSteps(state) {
  return [
    {
      title: "启动请求已受理",
      detail: "服务端已创建启动任务并返回 202，不再占用浏览器连接",
    },
    {
      title: "解析 Agent 资产",
      detail: `解析 ${state.assetSourceName} · ${state.assetRef}，冻结 Agent 资产快照`,
    },
    {
      title: "校验镜像与环境",
      detail: `检查 ${state.imageCount} 个 SWE-bench 镜像、资源池容量与模型凭据`,
    },
    {
      title: "创建评测并派发",
      detail: `写入 eval_run 并派发到 ${state.pool}`,
    },
  ];
}

function templateLaunchProgressBody() {
  const state = templateLaunchProgress;
  if (!state) return "";
  const done = state.status === "done";
  const elapsed = Math.max(0, Math.floor((Date.now() - state.startedAt) / 1000));
  const percent = done
    ? 100
    : Math.min(96, Math.round(((state.step + 0.5) / state.steps.length) * 100));
  const steps = state.steps
    .map((step, index) => {
      const stepState = done || index < state.step ? "done" : index === state.step ? "running" : "pending";
      return `
        <li class="launch-step ${stepState}">
          <span class="launch-step-marker">${
            stepState === "done"
              ? icon("check", 12)
              : stepState === "running"
                ? '<span class="spinner"></span>'
                : `<span class="launch-step-index">${index + 1}</span>`
          }</span>
          <span class="launch-step-copy">
            <strong>${step.title}</strong>
            <span>${step.detail}</span>
          </span>
          <span class="launch-step-state">${stepState === "done" ? "已完成" : stepState === "running" ? "进行中" : "等待中"}</span>
        </li>
      `;
    })
    .join("");
  return `
    <div class="launch-progress">
      <div class="launch-progress-hero">
        <div class="launch-progress-orb ${done ? "done" : ""}">${done ? icon("check", 20) : '<span class="spinner spinner-lg"></span>'}</div>
        <div class="launch-progress-copy">
          <h3>${done ? "评测已创建" : "正在启动评测"}</h3>
          <p>${done ? `已派发到 ${esc(state.pool)}，用例 ${state.imageCount} 个；可以关闭窗口或直接查看评测。` : `从「${esc(state.templateName)}」启动 · 已用 ${elapsed} 秒`}</p>
        </div>
        <span class="tag ${done ? "tag-success" : "tag-primary"}">${done ? "已完成" : "后台执行"}</span>
      </div>
      <div class="progress launch-progress-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${percent}">
        <span style="width:${percent}%"></span>
      </div>
      <ol class="launch-steps">${steps}</ol>
      <div class="banner ${done ? "success" : ""}" style="margin-top:14px">
        ${icon(done ? "check" : "clock", 15)}
        <div>${
          done
            ? "<strong>评测已创建。</strong> 资产快照与镜像检查结果已冻结；后续执行进度在评测详情查看。"
            : "<strong>启动在后台继续执行，关闭此窗口不会中断。</strong> 资产解析和镜像校验可能持续数十秒；完成后会出现在评测列表，不再以 504 结束。"
        }</div>
      </div>
    </div>
  `;
}

function templateLaunchProgressActions() {
  const done = templateLaunchProgress?.status === "done";
  return `
    <button class="btn" data-action="${done ? "close-modal" : "close-launch-progress"}">${done ? "关闭" : "关闭窗口"}</button>
    <button class="btn btn-primary" data-action="template-launch-view" ${done ? "" : "disabled"}>${icon("arrowRight", 13)} 查看评测</button>
  `;
}

function refreshTemplateLaunchProgress() {
  const content = document.querySelector("#launch-progress-content");
  if (content) content.innerHTML = templateLaunchProgressBody();
  const footer = document.querySelector(".template-launch-progress-modal .modal-footer");
  if (footer) footer.innerHTML = templateLaunchProgressActions();
  const subtitle = document.querySelector(".template-launch-progress-modal .modal-subtitle");
  if (subtitle && templateLaunchProgress) {
    subtitle.textContent =
      templateLaunchProgress.status === "done"
        ? `已完成 · ${templateLaunchProgress.imageCount} 个用例`
        : `从「${templateLaunchProgress.templateName}」`;
  }
}

function startTemplateLaunch(templateId) {
  const template = evalTemplateById(templateId);
  templateLaunchProgress = {
    templateId: template.id,
    templateName: template.name,
    assetSourceName: template.assetSourceName || "Agent 资产",
    assetRef: template.assetRef || "—",
    imageCount: template.datasetCount || 0,
    pool: template.pool,
    steps: templateLaunchSteps({
      assetSourceName: template.assetSourceName || "Agent 资产",
      assetRef: template.assetRef || "—",
      imageCount: template.datasetCount || 0,
      pool: template.pool,
    }),
    step: 0,
    status: "running",
    startedAt: Date.now(),
  };
  if (templateLaunchTimer) clearInterval(templateLaunchTimer);
  modal({
    title: "启动评测",
    subtitle: `从「${template.name}」`,
    wide: true,
    className: "template-launch-progress-modal",
    animate: false,
    body: `<div id="launch-progress-content">${templateLaunchProgressBody()}</div>`,
    footer: templateLaunchProgressActions(),
  });
  templateLaunchTimer = setInterval(() => {
    const state = templateLaunchProgress;
    if (!state || state.status !== "running") {
      if (templateLaunchTimer) clearInterval(templateLaunchTimer);
      templateLaunchTimer = null;
      return;
    }
    const elapsed = (Date.now() - state.startedAt) / 1000;
    // 原型节奏：4s 进入资产解析，8s 进入镜像校验，13s 创建评测，17s 完成。
    const nextStep = elapsed >= 13 ? 3 : elapsed >= 8 ? 2 : elapsed >= 4 ? 1 : 0;
    if (nextStep !== state.step) state.step = nextStep;
    if (elapsed >= 17) {
      state.status = "done";
      state.step = state.steps.length;
      if (templateLaunchTimer) clearInterval(templateLaunchTimer);
      templateLaunchTimer = null;
    }
    refreshTemplateLaunchProgress();
  }, 500);
}

function openCreatedLaunchRun() {
  const state = templateLaunchProgress;
  if (!state) return;
  const template = evalTemplateById(state.templateId);
  const runId = "eval-011";
  if (!mock.evalRuns.some((run) => run.id === runId)) {
    mock.evalRuns.unshift({
      id: runId,
      name: template.name,
      templateId: template.id,
      dataset: template.dataset,
      datasetVersion: template.datasetVersion,
      agent: template.agent,
      agentVersion: template.agentVersion,
      model: template.model,
      provider: template.provider,
      pool: template.pool,
      status: "queued",
      progress: 0,
      submitted: template.datasetCount,
      completed: 0,
      resolved: 0,
      runningCases: 0,
      failed: 0,
      queued: template.datasetCount,
      started: "刚刚",
      duration: "—",
      cost: "¥0.00",
    });
  }
  templateLaunchProgress = null;
  go(`/evals/${runId}?fromTemplate=${template.id}`);
}

function openTemplateDelete(templateId) {
  const template = ui.templates.find((item) => item.id === templateId);
  if (!template) return;
  if (template.enabled) {
    toast("启用中的模板不能删除，请先停用", true);
    return;
  }
  modal({
    title: `删除模板「${esc(template.name)}」？`,
    subtitle: "删除后不可恢复，模板不会再出现在列表与快速启动中",
    body: `
      <div class="danger-illustration">${icon("alert", 20)}</div>
      <p class="small">该模板已停用，删除不会影响已启动的评测记录与轨迹；之后也不能再用它一键启动。</p>
      <div class="review-box" style="margin-top:14px">
        <div class="summary-item"><span class="summary-label">固定组合</span><span class="summary-value">${esc(template.dataset)} ${esc(template.datasetVersion)} · ${esc(template.agent)} · ${esc(template.model)}</span></div>
        <div class="summary-item"><span class="summary-label">累计启动</span><span class="summary-value">${template.launches} 次 · 历史评测保留</span></div>
      </div>
    `,
    footer: `<button class="btn" data-action="close-modal">取消</button><button class="btn btn-danger-solid" data-action="confirm-template-delete" data-template="${template.id}">确认删除</button>`,
  });
}


function navActive(path) {
  if (path.startsWith("/evals/templates")) return "eval-templates";
  const first = path.split("/")[1];
  return first || "overview";
}

function breadcrumbFor(path) {
  if (path === "/evals/templates") return ["评测", "评测模板"];
  if (path.startsWith("/evals/templates/")) return ["评测", "评测模板", "模板详情"];
  if (path === "/evals/new") return ["评测", currentRoute().query.get("mode") === "template" ? "新建模板" : "发起评测"];
  if (path.startsWith("/evals/")) return ["评测", "评测详情"];
  if (path === "/evals") return ["评测", "评测任务"];
  if (path === "/datasets/import") return ["数据集", "导入数据集"];
  if (path.startsWith("/datasets/")) return ["数据集", "数据集详情"];
  if (path === "/datasets") return ["评测", "数据集"];
  if (path.startsWith("/assets")) return ["配置", "Agent 资产"];
  if (path === "/models") return ["配置", "模型凭据"];
  if (path === "/resources") return ["配置", "资源池"];
  if (path.startsWith("/trace/")) return ["评测任务", "评测详情", "会话轨迹"];
  if (path === "/settings/dataset-images") return ["系统", "数据集镜像源"];
  if (path === "/deployment") return ["系统", "交付流水线"];
  return ["工作台", "总览"];
}

function topbar(path) {
  const crumbs = breadcrumbFor(path);
  return `
    <header class="topbar">
      <div class="breadcrumbs">
        <span>${crumbs[0]}</span>
        <span>/</span>
        <strong>${crumbs[crumbs.length - 1]}</strong>
      </div>
      <div class="topbar-spacer"></div>
      <div class="env-chip"><span class="env-dot"></span>SSE 已连接</div>
      <button class="icon-button" data-action="open-notifications" aria-label="通知">
        ${icon("bell", 16)}
        <span class="notification-dot"></span>
      </button>
      <button class="icon-button" data-action="help" aria-label="帮助">${icon("help", 16)}</button>
      <button class="user-button" data-action="user-menu">
        <span class="avatar">ZN</span>
        <span class="user-copy">
          <span class="user-name">张宁</span>
          <span class="user-role">平台管理员</span>
        </span>
        ${icon("chevronDown", 13)}
      </button>
    </header>
  `;
}

function sidebar(path) {
  const active = navActive(path);
  const collapsed = ui.sidebarCollapsed;
  const toggleLabel = collapsed ? "展开导航" : "收起导航";
  return `
    <aside class="sidebar" id="app-sidebar" aria-label="主导航">
      <div class="brand">
        <div class="brand-mark">EP</div>
        <div class="brand-copy">
          <div class="brand-name">Eval Platform</div>
          <div class="brand-caption">Agent Evaluation</div>
        </div>
      </div>
      ${navItems
        .map(
          (group) => `
            <nav class="nav-group" aria-label="${group.section}">
              <div class="nav-label">${group.section}</div>
              ${group.items
                .map(
                  (item) => `
                    <button class="nav-item ${item.id === active ? "active" : ""}" data-route="${item.path}"${collapsed ? ` aria-label="${item.label}" title="${item.label}"` : ""}>
                      ${icon(item.icon, 17)}
                      <span>${item.label}</span>
                      ${item.badge ? `<span class="nav-badge">${item.badge}</span>` : ""}
                    </button>
                  `,
                )
                .join("")}
            </nav>
          `,
        )
        .join("")}
      <div class="sidebar-footer">
        <button class="sidebar-toggle" data-action="toggle-sidebar" aria-controls="app-sidebar" aria-expanded="${!collapsed}" aria-label="${toggleLabel}" title="${toggleLabel}">
          ${icon(collapsed ? "chevronsRight" : "chevronsLeft", 15)}
          <span>${toggleLabel}</span>
        </button>
        <div class="tenant-chip" title="Acme Labs · 默认组织 · 单租户">
          <div class="tenant-avatar">AC</div>
          <div class="tenant-copy truncate">
            <div class="tenant-name">Acme Labs</div>
            <div class="tenant-meta">默认组织 · 单租户</div>
          </div>
          ${icon("chevronDown", 13)}
        </div>
      </div>
    </aside>
  `;
}

function shell(content, path) {
  return `
    <div class="app-shell ${ui.sidebarCollapsed ? "sidebar-collapsed" : ""}">
      ${sidebar(path)}
      <main class="main-shell">
        ${topbar(path)}
        ${content}
      </main>
      <button class="review-fab" data-action="state-lab">${icon("sparkles", 14)} 原型评审</button>
    </div>
  `;
}

function pageHeading({ eyebrow, title, description, actions = "" }) {
  return `
    <div class="page-heading">
      <div class="page-title-wrap">
        ${eyebrow ? `<div class="eyebrow">${eyebrow}</div>` : ""}
        <h1 class="page-title">${title}</h1>
        <p class="page-description">${description}</p>
      </div>
      ${actions ? `<div class="page-actions">${actions}</div>` : ""}
    </div>
  `;
}

function loginPage() {
  return `
    <main class="login-shell">
      <section class="login-visual">
        <div class="login-brand">
          <div class="brand-mark">EP</div>
          <span>Eval Platform</span>
        </div>
        <div class="login-message">
          <div class="login-kicker">Evaluation infrastructure for coding agents</div>
          <h1>把 Agent 能力，<br />变成可解释的工程指标。</h1>
          <p>统一管理数据集、模型与执行资源，在真实代码库中运行可复现的 Agent 评测，并从每一次会话轨迹定位结果背后的原因。</p>
          <div class="login-flow">
            <span>评测集</span>${icon("arrowRight", 12)}
            <span>Agent × 资产 × Model</span>${icon("arrowRight", 12)}
            <span>资源池</span>${icon("arrowRight", 12)}
            <span>结果与轨迹</span>
          </div>
        </div>
        <div class="login-footnote">M1-02 · Interactive UI prototype · 2026.11</div>
      </section>
      <section class="login-panel">
        <form class="login-form" id="login-form">
          <div class="eyebrow">Welcome back</div>
          <h2>登录评测平台</h2>
          <p>使用组织账号访问工作区。</p>
          ${ui.showLoginError ? `<div class="login-error banner danger">${icon("alert", 15)}<span>账号或密码不正确，请检查后重试。</span></div>` : ""}
          <div class="field">
            <label for="login-email" class="required">账号</label>
            <input class="input" id="login-email" name="email" type="email" value="admin@acme.local" autocomplete="username" />
          </div>
          <div class="field">
            <label for="login-password" class="required">密码</label>
            <input class="input" id="login-password" name="password" type="password" value="eval-demo" autocomplete="current-password" />
            <span class="hint">演示原型：保留默认值直接登录，或清空密码查看错误态。</span>
          </div>
          <div class="row-between small">
            <label class="row muted"><input type="checkbox" checked /> 保持登录</label>
            <button type="button" class="link-button" data-action="forgot-password">忘记密码</button>
          </div>
          <button class="btn btn-primary btn-lg" type="submit">进入工作台 ${icon("arrowRight", 15)}</button>
          <div class="demo-account">
            <strong>原型账号</strong><br />
            admin@acme.local · eval-demo<br />
            <span class="muted">密码仅做空值校验，不会发送到网络。</span>
          </div>
        </form>
      </section>
    </main>
  `;
}

function metricCard(label, value, meta, iconName, tone = "") {
  return `
    <div class="card metric-card">
      <div class="metric-label">${label}</div>
      <div class="metric-value">${value}</div>
      <div class="metric-meta">${meta}</div>
      <div class="metric-icon ${tone}">${icon(iconName, 16)}</div>
    </div>
  `;
}

function overviewPage() {
  const run = mock.evalRuns[0];
  return shell(
    `<div class="page">
      ${pageHeading({
        eyebrow: "Workspace overview",
        title: "早上好，张宁",
        description: "实时掌握评测容量、任务进展与值得关注的质量变化。",
        actions: `<button class="btn" data-route="/datasets/import">${icon("database", 14)} 导入数据集</button><button class="btn btn-primary" data-route="/evals/new">${icon("plus", 14)} 发起评测</button>`,
      })}
      <div class="grid grid-4">
        ${metricCard("运行中评测", "3", '<span class="trend-up">12 个用例</span><span>正在执行</span>', "play")}
        ${metricCard("在线 Runner", "10 / 12", "<span>2 台正在扩容</span>", "server", "success")}
        ${metricCard("本月解决率", "38.7%", '<span class="trend-up">↑ 2.4%</span><span>对比上个版本</span>', "sparkles", "violet")}
        ${metricCard("今日评测成本", "¥126.58", "<span>模型 ¥98.21 · 算力 ¥28.37</span>", "cpu", "warning")}
      </div>
      <div class="grid dashboard-grid section-gap">
        <section class="card">
          <div class="card-header">
            <div>
              <h2 class="card-title">进行中的评测</h2>
              <p class="card-subtitle">状态来自 Runner 心跳与 SSE 实时推送</p>
            </div>
            <div class="card-actions"><button class="btn btn-ghost btn-sm" data-route="/evals">全部任务 ${icon("arrowRight", 13)}</button></div>
          </div>
          <div class="card-body">
            <div class="row-between">
              <div class="row">
                <div class="metric-icon" style="position:static">${icon("play", 16)}</div>
                <div>
                  <div class="row"><strong>${run.name}</strong> ${statusTag("running")}</div>
                  <div class="small muted" style="margin-top:3px">${run.agent} · ${run.model} · ${run.pool}</div>
                </div>
              </div>
              <span class="live-indicator"><span class="status-dot pulse"></span>3 秒前同步</span>
            </div>
            <div class="progress-number"><strong>${run.progress}%</strong><span>${run.completed} / ${run.submitted} 个用例</span></div>
            <div class="progress"><span style="width:${run.progress}%"></span></div>
            <div class="grid grid-4" style="margin-top:18px;gap:10px">
              <div><div class="metric-label">已解决</div><div class="dataset-meta-value">${run.resolved}</div></div>
              <div><div class="metric-label">运行中</div><div class="dataset-meta-value">${run.runningCases}</div></div>
              <div><div class="metric-label">失败</div><div class="dataset-meta-value">${run.failed}</div></div>
              <div><div class="metric-label">预计剩余</div><div class="dataset-meta-value">42 分钟</div></div>
            </div>
            <div class="row" style="margin-top:18px">
              <button class="btn btn-primary btn-sm" data-route="/evals/eval-001">查看实时进展 ${icon("arrowRight", 13)}</button>
              <button class="btn btn-sm" data-route="/evals/eval-001?tab=results">查看部分结果</button>
            </div>
          </div>
        </section>
        <section class="card">
          <div class="card-header">
            <div>
              <h2 class="card-title">系统健康</h2>
              <p class="card-subtitle">平台与执行通道</p>
            </div>
            <span class="tag tag-success">运行正常</span>
          </div>
          <div class="card-body stack">
            <div class="row-between"><span class="row">${icon("cloud", 15)} API 服务</span><span class="tag tag-success">健康</span></div>
            <div class="row-between"><span class="row">${icon("server", 15)} 执行通道</span><span class="tag tag-warning">2 个排队</span></div>
            <div class="row-between"><span class="row">${icon("database", 15)} RDS PostgreSQL</span><span class="tag tag-success">健康</span></div>
            <div class="row-between"><span class="row">${icon("pipeline", 15)} 最近部署</span><span class="small muted">12 分钟前</span></div>
            <button class="btn btn-sm" style="width:100%;margin-top:3px" data-route="/deployment">查看交付流水线</button>
          </div>
        </section>
      </div>
      <section class="card section-gap">
        <div class="card-header">
          <div>
            <h2 class="card-title">近期评测</h2>
            <p class="card-subtitle">结果指标由数据集版本定义，不在界面侧写死</p>
          </div>
          <div class="card-actions"><span class="tag tag-neutral">本月 18 次评测</span></div>
        </div>
        ${evalTable(mock.evalRuns)}
      </section>
    </div>`,
    "/overview",
  );
}

function evalSourceTemplate(run) {
  if (!run || !run.templateId) return null;
  return ui.templates.find((template) => template.id === run.templateId) || null;
}

function evalTemplateOriginLine(run) {
  const template = evalSourceTemplate(run);
  if (!template) return "";
  return `<div class="eval-origin">
      <span class="eval-origin-badge">${icon("boxes", 10)} 来自模板</span>
      <button class="eval-origin-link" data-route="/evals/templates/${template.id}" title="查看模板：${esc(template.name)}">${esc(template.name)}</button>
    </div>`;
}

function evalTable(runs) {
  return `
    <div class="table-wrap">
      <table>
        <thead><tr><th>评测任务</th><th>Agent / 模型</th><th>数据集</th><th>状态</th><th>进展</th><th>核心指标</th><th>开始时间</th><th></th></tr></thead>
        <tbody>
          ${runs
            .map(
              (run) => `
                <tr class="clickable" data-route="/evals/${run.id}">
                  <td><div class="table-primary">${run.name}</div><div class="table-secondary">${run.id} · ${run.pool}</div>${evalTemplateOriginLine(run)}</td>
                  <td><div>${run.agent}</div><div class="table-secondary">${run.model}</div></td>
                  <td><div>${run.dataset}</div><div class="table-secondary">${run.datasetVersion}</div></td>
                  <td>${statusTag(run.status)}</td>
                  <td><div class="row" style="gap:8px"><div class="progress" style="width:92px"><span style="width:${run.progress}%"></span></div><span>${run.progress}%</span></div></td>
                  <td><strong>${run.status === "running" ? ((run.resolved / run.completed) * 100).toFixed(1) : ((run.resolved / run.completed) * 100).toFixed(1)}%</strong><div class="table-secondary">解决率</div></td>
                  <td><div>${run.started}</div><div class="table-secondary">${run.duration}</div></td>
                  <td>${icon("arrowRight", 14)}</td>
                </tr>
              `,
            )
            .join("")}
        </tbody>
      </table>
    </div>
  `;
}

function datasetStatusTag(status) {
  if (status === "ready") return '<span class="tag tag-success"><span class="status-dot"></span>可评测</span>';
  if (status === "draft") return '<span class="tag tag-warning">待导入</span>';
  return '<span class="tag tag-neutral">适配器预留</span>';
}

function datasetsPage() {
  const categories = ["all", "软件工程", "终端与工具", "Web 与桌面", "通用助理", "多模态"];
  const filtered = mock.datasets.filter((dataset) => {
    const matchesSearch = `${dataset.name} ${dataset.adapter} ${dataset.category}`
      .toLowerCase()
      .includes(ui.datasetSearch.toLowerCase());
    const matchesCategory = ui.datasetCategory === "all" || dataset.category === ui.datasetCategory;
    const matchesStatus = ui.datasetStatus === "all" || dataset.status === ui.datasetStatus;
    return matchesSearch && matchesCategory && matchesStatus;
  });
  const pageCount = Math.max(1, Math.ceil(filtered.length / ui.datasetPageSize));
  ui.datasetPage = Math.min(ui.datasetPage, pageCount);
  const pageStart = (ui.datasetPage - 1) * ui.datasetPageSize;
  const visible = filtered.slice(pageStart, pageStart + ui.datasetPageSize);
  const readyCount = mock.datasets.filter((dataset) => dataset.status === "ready").length;
  const totalCases = mock.datasets.reduce((sum, dataset) => sum + dataset.count, 0);
  const paginationPages = Array.from({ length: pageCount }, (_, index) => index + 1);
  return shell(
    `<div class="page">
      ${pageHeading({
        eyebrow: "Dataset catalog",
        title: "数据集",
        description: "以统一卡片浏览不同任务族、适配器和指标定义；SWE-bench 只是当前首个已接入的数据集类型。",
        actions: `<button class="btn" data-action="dataset-adapter-guide">${icon("boxes", 14)} 适配器规范</button><button class="btn btn-primary" data-route="/datasets/import">${icon("plus", 14)} 导入数据集</button>`,
      })}
      <div class="banner" style="margin-bottom:16px">${icon("sparkles", 16)}<div><strong>插件化数据集目录</strong> · 每张卡片由数据集类型注册表生成，版本、用例数量、核心指标与环境形态均可随适配器变化。</div></div>
      <div class="grid grid-4">
        ${metricCard("目录类型", String(mock.datasets.length), "<span>5 类任务族 · 10 个适配器位</span>", "boxes")}
        ${metricCard("已接入版本", String(readyCount), "<span>已完成字段与任务包校验</span>", "check", "success")}
        ${metricCard("目录用例总量", totalCases.toLocaleString("zh-CN"), "<span>含预留适配器估算</span>", "database", "violet")}
        ${metricCard("待接入类型", String(mock.datasets.filter((dataset) => dataset.status !== "ready").length), "<span>1 待导入 · 9 规划中</span>", "pipeline", "warning")}
      </div>
      <section class="card section-gap dataset-catalog">
        <div class="dataset-catalog-head">
          <div>
            <h2 class="card-title">数据集目录</h2>
            <p class="card-subtitle">可按任务族、接入状态或关键字筛选；每页固定展示独立卡片</p>
          </div>
          <div class="row">
            <span class="tag tag-primary">${filtered.length} 个结果</span>
            <span class="tag tag-neutral">每页 ${ui.datasetPageSize} 个</span>
          </div>
        </div>
        <div class="dataset-filter-row">
          <div class="input-with-icon"><span>${icon("search", 14)}</span><input class="input" id="dataset-search" value="${esc(ui.datasetSearch)}" placeholder="搜索数据集、适配器或任务类型" /></div>
          <div class="dataset-category-tabs">
            ${categories
              .map((category) => {
                const label = category === "all" ? "全部" : category;
                const count = category === "all" ? mock.datasets.length : mock.datasets.filter((dataset) => dataset.category === category).length;
                return `<button class="segment ${ui.datasetCategory === category ? "active" : ""}" data-action="dataset-category" data-value="${category}">${label} <span class="segment-count">${count}</span></button>`;
              })
              .join("")}
          </div>
          <select class="select dataset-status-select" id="dataset-status-filter" aria-label="接入状态">
            <option value="all" ${ui.datasetStatus === "all" ? "selected" : ""}>全部状态</option>
            <option value="ready" ${ui.datasetStatus === "ready" ? "selected" : ""}>可评测</option>
            <option value="draft" ${ui.datasetStatus === "draft" ? "selected" : ""}>待导入</option>
            <option value="planned" ${ui.datasetStatus === "planned" ? "selected" : ""}>适配器预留</option>
          </select>
        </div>
        ${
          visible.length
            ? `<div class="dataset-card-grid">
                ${visible
                  .map(
                    (dataset) => `
                      <article class="card dataset-card dataset-card-generic">
                        <div class="dataset-head">
                          <div class="dataset-logo dataset-theme-${dataset.theme}">${dataset.monogram}</div>
                          <div class="dataset-card-title">
                            <div class="dataset-name">${dataset.name}</div>
                            <div class="small muted">${dataset.adapter}</div>
                          </div>
                          <span style="margin-left:auto">${datasetStatusTag(dataset.status)}</span>
                        </div>
                        <p class="dataset-description">${dataset.description}</p>
                        <div class="dataset-tags">
                          <span class="tag tag-primary">${dataset.category}</span>
                          <span class="tag tag-neutral">${dataset.format}</span>
                        </div>
                        <div class="dataset-meta-row">
                          <div class="dataset-meta-item"><div class="dataset-meta-label">当前版本</div><div class="dataset-meta-value">${dataset.version}</div></div>
                          <div class="dataset-meta-item"><div class="dataset-meta-label">用例数</div><div class="dataset-meta-value">${dataset.count.toLocaleString("zh-CN")}</div></div>
                          <div class="dataset-meta-item"><div class="dataset-meta-label">核心指标</div><div class="dataset-meta-value">${dataset.metric}</div></div>
                        </div>
                        ${datasetTokenStats(dataset.id) ? `<div class="dataset-token-row"><span>累计 Token</span><strong>${formatTokenAmount(datasetTokenStats(dataset.id).total)}</strong><span class="muted">均 ${formatTokenAmount(datasetTokenStats(dataset.id).perRun)} / 次评测</span></div>` : ""}
                        <div class="dataset-footer">
                          <span class="small muted">${dataset.updated}</span>
                          ${
                            dataset.status === "ready"
                              ? `<button class="btn btn-sm" data-route="/datasets/${dataset.id}">查看详情 ${icon("arrowRight", 13)}</button>`
                              : dataset.status === "draft"
                                ? `<button class="btn btn-sm" data-action="resume-dataset" data-name="${dataset.name}">继续导入 ${icon("arrowRight", 13)}</button>`
                                : `<button class="btn btn-ghost btn-sm" data-action="dataset-planned" data-name="${dataset.name}" data-adapter="${dataset.adapter}">查看适配计划 ${icon("arrowRight", 13)}</button>`
                          }
                        </div>
                      </article>
                    `,
                  )
                  .join("")}
              </div>`
            : `<div class="table-empty"><div class="empty-mark">${icon("search", 20)}</div><strong>没有匹配的数据集</strong><div class="small muted" style="margin-top:5px">调整任务族、接入状态或搜索关键字。</div><button class="btn btn-sm" style="margin-top:12px" data-action="clear-dataset-filter">清除筛选</button></div>`
        }
        <div class="dataset-pagination">
          <div class="row small muted">
            <span>显示 ${filtered.length ? pageStart + 1 : 0}–${Math.min(pageStart + ui.datasetPageSize, filtered.length)} / ${filtered.length}</span>
            <span>·</span>
            <label class="row" style="gap:6px">每页
              <select class="select dataset-page-size" id="dataset-page-size">
                ${[6, 9, 12].map((size) => `<option value="${size}" ${ui.datasetPageSize === size ? "selected" : ""}>${size}</option>`).join("")}
              </select>
            </label>
          </div>
          <div class="pagination-buttons">
            <button class="page-button" data-action="dataset-page" data-page="${ui.datasetPage - 1}" ${ui.datasetPage === 1 ? "disabled" : ""} aria-label="上一页">${icon("arrowLeft", 13)}</button>
            ${paginationPages.map((page) => `<button class="page-button ${ui.datasetPage === page ? "active" : ""}" data-action="dataset-page" data-page="${page}">${page}</button>`).join("")}
            <button class="page-button" data-action="dataset-page" data-page="${ui.datasetPage + 1}" ${ui.datasetPage === pageCount ? "disabled" : ""} aria-label="下一页">${icon("arrowRight", 13)}</button>
          </div>
        </div>
      </section>
      <div class="grid grid-2 section-gap">
        <section class="card">
          <div class="card-header"><div><h2 class="card-title">通用指标模型</h2><p class="card-subtitle">结果页读取当前版本注册的指标定义</p></div><span class="tag tag-violet">插件注册</span></div>
          <div class="card-body stack">
            <div class="row-between"><div><strong>主指标</strong><div class="small muted">解决率、准确率、任务成功率或加权得分</div></div><span class="tag tag-primary">动态渲染</span></div>
            <div class="row-between"><div><strong>质量分布</strong><div class="small muted">难度、任务族、环境或失败类型</div></div><span class="tag tag-primary">数据集定义</span></div>
            <div class="row-between"><div><strong>成本与效率</strong><div class="small muted">Token、时长、模型费和算力费</div></div><span class="tag tag-primary">通用指标</span></div>
          </div>
        </section>
        <section class="card">
          <div class="card-header"><div><h2 class="card-title">最近导入</h2><p class="card-subtitle">不绑定具体数据集类型</p></div></div>
          <div class="card-body stack">
            <div class="row-between"><div class="row"><div class="metric-icon success" style="position:static;width:28px;height:28px">${icon("check", 14)}</div><div><strong>SWE-bench Verified · v2026.10</strong><div class="small muted">500 个用例 · 0 个校验失败 · 2 天前</div></div></div><span class="tag tag-success">完成</span></div>
            <div class="row-between"><div class="row"><div class="metric-icon warning" style="position:static;width:28px;height:28px">${icon("alert", 14)}</div><div><strong>SWE-bench Lite · v2026.09</strong><div class="small muted">300 个用例 · 3 个警告 · 10 天前</div></div></div><span class="tag tag-warning">含警告</span></div>
          </div>
        </section>
      </div>
    </div>`,
    "/datasets",
  );
}

function datasetDetailPage(id) {
  const isLite = id === "swebench-lite";
  const tokenStats = datasetTokenStats(id);
  const count = isLite ? 300 : 500;
  const version = isLite ? "v2026.09" : "v2026.10";
  const skeleton = ui.datasetLoading
    ? `<div class="stack">
        ${[72, 88, 64, 91, 76, 58].map((width) => `<div class="row"><div class="skeleton" style="height:13px;width:${width}%"></div><div class="skeleton" style="width:80px;height:13px"></div></div>`).join("")}
      </div>`
    : `<div class="table-wrap"><table>
        <thead><tr><th>实例 ID</th><th>仓库</th><th>难度</th><th>基准提交</th><th>应通过测试</th><th>平均 Token</th><th></th></tr></thead>
        <tbody>
          ${mock.cases.slice(0, isLite ? 4 : 6).map((item, index) => `<tr class="clickable" data-action="case-preview" data-case="${item.id}"><td><div class="table-primary mono">${item.id}</div></td><td>${item.repo}</td><td><span class="tag tag-neutral">${item.difficulty}</span></td><td class="mono small">3f2c9a1</td><td>${Math.floor(12 + item.id.length)} 项</td><td class="mono small">${datasetCaseToken(index)}</td><td>${icon("arrowRight", 14)}</td></tr>`).join("")}
        </tbody>
      </table></div>`;
  return shell(
    `<div class="page">
      <div class="row small muted" style="margin-bottom:14px"><button class="btn btn-ghost btn-sm" data-route="/datasets">${icon("arrowLeft", 13)} 返回数据集</button></div>
      ${pageHeading({
        eyebrow: "Dataset version",
        title: isLite ? "SWE-bench Lite" : "SWE-bench Verified",
        description: "版本内容不可变；用例、环境定义、判分命令与指标映射在导入时一并固化。",
        actions: `<button class="btn" data-action="refresh-dataset">${icon("refresh", 14)} 刷新</button><button class="btn btn-primary" data-route="/evals/new">${icon("play", 14)} 用此数据集发起评测</button>`,
      })}
      <div class="grid grid-4">
        ${metricCard("版本", version, "<span>发布于 2 天前</span>", "pipeline")}
        ${metricCard("用例数量", String(count), "<span>已通过 schema 校验</span>", "database", "success")}
        ${metricCard("预期指标", "解决率", "<span>resolved / submitted</span>", "sparkles", "violet")}
        ${metricCard("适配器版本", "swebench 1.4.0", "<span>Harbor 五文件任务包</span>", "terminal", "warning")}
      </div>
      ${tokenStats ? `<div class="grid grid-4 section-gap">
        ${metricCard("累计 Token", formatTokenAmount(tokenStats.total), `<span>${tokenStats.runs} 次评测 · ${tokenStats.caseRuns} 个用例执行</span>`, "cpu", "violet")}
        ${metricCard("平均 / 用例", formatTokenAmount(tokenStats.perCase), "<span>输入 418k · 输出 58k</span>", "sparkles")}
        ${metricCard("平均 / 评测", formatTokenAmount(tokenStats.perRun), "<span>按每次 6 个用例估算</span>", "pipeline", "success")}
        ${metricCard("累计成本", tokenStats.cost, `<span>平均 ${tokenStats.averageCost} / 用例</span>`, "database", "warning")}
      </div>
      <div class="token-metric-note">统计口径：input_tokens + output_tokens；cache token 单独统计；成本单位以 trace cost-state 为准。</div>` : ""}
      <div class="grid dashboard-grid section-gap">
        <section class="card">
          <div class="card-header">
            <div><h2 class="card-title">用例预览</h2><p class="card-subtitle">点击用例查看题面、环境与判分脚本</p></div>
            <div class="card-actions"><span class="tag tag-neutral">${count} 个用例</span></div>
          </div>
          <div class="filter-bar">
            <div class="input-with-icon"><span>${icon("search", 14)}</span><input class="input search-input" placeholder="搜索实例 ID 或仓库" /></div>
            <button class="btn btn-sm">${icon("filter", 13)} 筛选</button>
            <span class="small muted" style="margin-left:auto">${ui.datasetLoading ? "正在加载最新版本…" : "显示 1–6 / " + count}</span>
          </div>
          ${skeleton}
        </section>
        <aside class="stack">
          <section class="card">
            <div class="card-header"><div><h2 class="card-title">版本元数据</h2><p class="card-subtitle">用于复现的三元组</p></div></div>
            <div class="card-body summary-list">
              <div class="summary-item"><span class="summary-label">数据源</span><span class="summary-value mono">princeton-nlp/SWE-bench_Verified</span></div>
              <div class="summary-item"><span class="summary-label">提交号</span><span class="summary-value mono">3f2c9a1</span></div>
              <div class="summary-item"><span class="summary-label">任务格式</span><span class="summary-value">Harbor task pack</span></div>
              <div class="summary-item"><span class="summary-label">评分镜像</span><span class="summary-value mono">swebench/eval:2.1</span></div>
              <div class="summary-item"><span class="summary-label">对象存储</span><span class="summary-value">oss://eval-datasets/…</span></div>
            </div>
          </section>
          <section class="card">
            <div class="card-header"><div><h2 class="card-title">校验结果</h2></div><span class="tag tag-success">通过</span></div>
            <div class="card-body">
              <div class="banner success">${icon("shield", 15)}<div>标准字段完整，环境定义与评分脚本可解析。未发现阻塞用例。</div></div>
              <div class="row-between small" style="margin-top:14px"><span class="muted">字段完整率</span><strong>100%</strong></div>
              <div class="progress success" style="margin-top:7px"><span style="width:100%"></span></div>
            </div>
          </section>
        </aside>
      </div>
    </div>`,
    "/datasets",
  );
}

function datasetImageSourcesPage() {
  const sources = ui.imageSources;
  const enabledCount = sources.filter((source) => source.enabled).length;
  const overrideCount = sources.filter((source) => !source.builtin).length;
  const rows = sources.map((source, index) => `
    <div class="image-source-row ${source.enabled ? "" : "is-disabled"}">
      <div class="image-source-order">${index + 1}</div>
      <div class="image-source-main">
        <div class="row-between">
          <div>
            <strong>${source.name}</strong>
            <div class="mono small muted">${source.registry}${source.prefix ? `/${source.prefix}` : ""}</div>
          </div>
          <div class="row" style="gap:6px">
            ${source.builtin ? '<span class="tag tag-primary">部署默认</span>' : '<span class="tag">覆盖项</span>'}
            <span class="tag ${source.enabled ? "tag-success" : "tag-warning"}">${source.enabled ? "已启用" : "已停用"}</span>
          </div>
        </div>
        <div class="row-between" style="margin-top:8px">
          <div class="small muted">探测顺序 ${index + 1} · ${source.enabled ? "参与镜像检查" : "本次跳过"}</div>
          <div class="row" style="gap:6px">
            <button class="btn btn-sm" data-action="image-source-move" data-index="${index}" data-direction="up" ${index === 0 ? "disabled" : ""}>↑</button>
            <button class="btn btn-sm" data-action="image-source-move" data-index="${index}" data-direction="down" ${index === sources.length - 1 ? "disabled" : ""}>↓</button>
            <button class="btn btn-sm" data-action="image-source-toggle" data-index="${index}">${source.enabled ? "停用" : "启用"}</button>
            <button class="btn btn-sm" data-action="image-source-remove" data-index="${index}" ${source.builtin ? "disabled title=\"部署默认源请在 GitHub Secrets 修改\"" : ""}>删除</button>
          </div>
        </div>
      </div>
    </div>
  `).join("");
  return shell(`
    <section class="page">
      ${pageHeading({
        eyebrow: "Settings · Dataset runtime",
        title: "数据集镜像源",
        description: "按顺序探测公开 registry；这里的覆盖会持久化到平台，下一次导入校验立即生效。",
        actions: `<button class="btn" data-action="image-source-reset">恢复部署默认</button><button class="btn btn-primary" data-action="image-source-save">保存配置</button>`,
      })}
      <div class="banner">${icon("shield", 15)}<div><strong>默认源来自 GitHub Secrets</strong><br />部署 workflow 把默认顺序写入后端 <span class="inline-code">DATASET_IMAGE_REGISTRIES</span>；这里只保存当前环境的覆盖，不需要手工改部署机 .env。</div></div>
      <div class="grid grid-3" style="margin-top:16px">
        <div class="review-box"><div class="metric-label">当前源</div><div class="metric-value" style="font-size:22px">${sources.length}</div><div class="small muted">按从上到下顺序探测</div></div>
        <div class="review-box"><div class="metric-label">已启用</div><div class="metric-value" style="font-size:22px;color:var(--success)">${enabledCount}</div><div class="small muted">停用项不参与导入检查</div></div>
        <div class="review-box"><div class="metric-label">覆盖项</div><div class="metric-value" style="font-size:22px;color:var(--warning)">${overrideCount}</div><div class="small muted">部署默认之外的源</div></div>
      </div>
      <div class="card" style="margin-top:16px">
        <div class="card-header">
          <div>
            <h2 class="card-title">镜像源顺序</h2>
            <div class="small muted">全部不可用会阻断数据集版本；公开源只读，不支持私有 registry 认证。</div>
          </div>
          <button class="btn btn-sm" data-action="image-source-add">${icon("plus", 13)} 添加镜像源</button>
        </div>
        <div class="stack">${rows}</div>
      </div>
      <div class="grid" style="margin-top:16px">
        <div class="card">
          <div class="card-header"><div><h2 class="card-title">生效规则</h2></div><span class="tag tag-primary">下一次校验生效</span></div>
          <div class="stack small">
            <div class="row-between"><span>1</span><span class="muted">按顺序请求 /v2/&lt;repo&gt;/manifests/&lt;tag&gt;</span></div>
            <div class="row-between"><span>2</span><span class="muted">命中即通过；404/401/超时继续下一个</span></div>
            <div class="row-between"><span>3</span><span class="muted">全部不可用 → 导入阻断</span></div>
          </div>
        </div>
        <div class="card">
          <div class="card-header"><div><h2 class="card-title">部署默认</h2></div><span class="tag">GitHub Secrets</span></div>
          <div class="stack small muted">
            <div>默认源由 <span class="inline-code">DATASET_IMAGE_REGISTRIES</span> 注入；恢复默认只清除本页覆盖，不修改部署环境。</div>
            <div>部署后新增/调整默认源需要更新 Secret 并重新部署，不在前端硬编码。</div>
          </div>
        </div>
      </div>
    </section>
  `, "/settings/dataset-images");
}

function importPage() {
  const step = ui.importStep;
  const sidebarSteps = [
    ["选择类型", "适配器与数据源"],
    ["校验数据", "字段、环境与指标"],
    ["生成版本", "任务包与入库"],
  ];
  let content = "";
  if (step === 1) {
    content = `
      <div class="eyebrow">Step 1 · Source</div>
      <h2 style="font-size:19px;margin-bottom:6px">选择评测集类型与数据来源</h2>
      <p class="small muted" style="margin-bottom:20px">平台会用对应适配器解析字段并生成统一任务包；类型列表由注册表提供。</p>
      <div class="field" style="margin-bottom:16px">
        <label class="required">评测集类型</label>
        <select class="select"><option>SWE-bench Adapter · v1.4.0</option><option disabled>Terminal-Bench（尚未注册）</option><option disabled>GAIA（尚未注册）</option></select>
      </div>
      <div class="upload-zone" style="margin-bottom:16px">
        <div>
          <div class="upload-icon">${icon("database", 19)}</div>
          <div><strong>选择一份 SWE-bench 数据文件</strong></div>
          <div class="small muted" style="margin:5px 0 10px">支持 JSON / JSONL，单文件不超过 1 GB</div>
          <button class="btn btn-sm" data-action="simulate-upload">${icon("file", 13)} 模拟选择文件</button>
          <div id="upload-name" class="small" style="margin-top:9px;color:var(--success)">swebench_verified_202610.jsonl · 82.4 MB</div>
        </div>
      </div>
      <div class="field-row">
        <div class="field"><label class="required">版本标签</label><input class="input" value="v2026.11" /></div>
        <div class="field"><label class="required">数据提交号 / Tag</label><input class="input mono" value="3f2c9a1" /></div>
      </div>
    `;
  } else if (step === 2) {
    const imagePassed = ui.importImageCheck === "passed";
    const imageRows = imagePassed
      ? [
          { key: "astropy__astropy-12907", image: "swebench/sweb.eval.x86_64.astropy_1776_astropy-12907:latest", source: "Docker Hub", status: "可用" },
          { key: "django__django-11019", image: "swebench/sweb.eval.x86_64.django_1776_django-11019:latest", source: "Docker Hub", status: "可用" },
        ]
      : [
          { key: "astropy__astropy-12907", image: "swebench/sweb.eval.x86_64.astropy_1776_astropy-12907:latest", source: "4 个源均未命中", status: "未找到" },
          { key: "django__django-11019", image: "swebench/sweb.eval.x86_64.django_1776_django-11019:latest", source: "4 个源均未命中", status: "未找到" },
        ];
    content = `
      <div class="eyebrow">Step 2 · Validate</div>
      <h2 style="font-size:19px;margin-bottom:6px">字段校验与环境检查</h2>
      <p class="small muted" style="margin-bottom:20px">校验在后台完成。警告不会阻塞导入，错误会阻止生成版本。</p>
      <div class="grid grid-3" style="margin-bottom:18px">
        <div class="review-box"><div class="metric-label">识别用例</div><div class="metric-value" style="font-size:22px">500</div></div>
        <div class="review-box"><div class="metric-label">字段错误</div><div class="metric-value" style="font-size:22px;color:var(--success)">0</div></div>
        <div class="review-box"><div class="metric-label">警告</div><div class="metric-value" style="font-size:22px;color:var(--warning)">2</div></div>
      </div>
      <div class="banner success">${icon("check", 15)}<div><strong>标准字段完整</strong><br />实例 ID、仓库、base_commit、problem_statement、test_patch 均可解析。</div></div>
      <div class="banner warning" style="margin-top:10px">${icon("alert", 15)}<div><strong>2 个非阻塞警告</strong><br />两条题的参考补丁为空；用例会保留，但不会参与参考解自检。</div></div>
      <div class="review-box" style="margin-top:16px">
        <div class="row-between"><div><strong>环境与评分任务包</strong><div class="small muted">environment/Dockerfile · tests/test.sh · task.toml</div></div><span class="tag ${imagePassed ? "tag-success" : "tag-warning"}">${imagePassed ? "可生成" : "待镜像检查"}</span></div>
        <div class="row-between" style="margin-top:13px"><div><strong>指标映射</strong><div class="small muted">swebench.resolved / swebench.submitted</div></div><span class="tag tag-primary">解决率</span></div>
      </div>
      <div class="review-box" style="margin-top:16px">
        <div class="row-between">
          <div><strong>执行默认值</strong><div class="small muted">随数据集版本固化；发起评测时可覆盖</div></div>
          <span class="tag tag-neutral">启动时可改</span>
        </div>
        <div class="field" style="margin-top:12px;max-width:360px">
          <label>Agent 超时（默认）</label>
          <input class="input" id="dataset-agent-timeout" type="number" min="1" max="1440" step="1" value="${esc(ui.datasetAgentTimeout)}" placeholder="默认 30 分钟" />
          <span class="hint">默认 30 分钟；范围 1–1440 分钟。保存到数据集版本，发起评测时按本次任务调整。</span>
        </div>
      </div>
      <div class="review-box image-check-box" style="margin-top:16px">
        <div class="row-between">
          <div>
            <strong>运行时镜像检查</strong>
            <div class="small muted">每个用例按 instance/架构解析镜像，再按已配置公开源顺序探测；全部不可用则阻止生成版本。</div>
          </div>
          <span class="tag ${imagePassed ? "tag-success" : "tag-danger"}">${imagePassed ? "通过" : "未找到"}</span>
        </div>
        <div class="image-check-sources">
          <span class="image-check-source"><b>1</b> Docker Hub ${imagePassed ? '<span class="tag tag-success">200</span>' : '<span class="tag tag-danger">404</span>'}</span>
          <span class="image-check-source"><b>2</b> DaoCloud ${imagePassed ? '<span class="tag tag-neutral">跳过</span>' : '<span class="tag tag-danger">404</span>'}</span>
          <span class="image-check-source"><b>3</b> 阿里云加速 ${imagePassed ? '<span class="tag tag-neutral">跳过</span>' : '<span class="tag tag-warning">超时</span>'}</span>
          <span class="image-check-source"><b>4</b> GHCR ${imagePassed ? '<span class="tag tag-neutral">跳过</span>' : '<span class="tag tag-danger">404</span>'}</span>
        </div>
        <div class="table-wrap image-check-table">
          <table>
            <thead><tr><th>用例</th><th>解析出的镜像</th><th>命中源</th><th>结果</th></tr></thead>
            <tbody>
              ${imageRows.map((row) => `
                <tr>
                  <td class="mono">${row.key}</td>
                  <td class="mono">${row.image}</td>
                  <td>${row.source}</td>
                  <td><span class="tag ${imagePassed ? "tag-success" : "tag-danger"}">${row.status}</span></td>
                </tr>
              `).join("")}
            </tbody>
          </table>
        </div>
        <div class="row-between small muted" style="margin-top:8px">
          <span>${imagePassed ? "500 / 500 个用例镜像可用" : "2 / 500 个用例镜像未找到"}</span>
          <span>${imagePassed ? "首个命中：Docker Hub（按配置顺序）" : "已按配置顺序尝试 4 个公开源"}</span>
        </div>
        <div class="banner ${imagePassed ? "success" : "danger"}" style="margin-top:12px">
          ${icon(imagePassed ? "check" : "alert", 15)}
          <div>${imagePassed
            ? "所有用例镜像在已配置公开源中可用，可以生成版本。"
            : "<strong>生成版本已阻断。</strong> 有 2 个用例镜像未在已配置公开源中找到。请先让管理员补充/同步镜像源，或重新检测；不会写入半成品版本。"}</div>
        </div>
        <div class="image-check-actions">
          <button class="btn btn-sm" data-action="image-check-recheck">${icon("refresh", 13)} 重新检测</button>
          <button class="btn btn-sm" data-action="image-check-toggle">${imagePassed ? "模拟镜像缺失" : "模拟镜像可用"}</button>
          <button class="btn btn-ghost btn-sm" data-route="/settings/dataset-images">${icon("shield", 13)} 管理镜像源</button>
        </div>
      </div>
    `;
  } else {
    const done = ui.importProgress >= 100;
    content = `
      <div class="eyebrow">Step 3 · Materialize</div>
      <h2 style="font-size:19px;margin-bottom:6px">${done ? "数据集版本已就绪" : "正在生成任务包并写入用例"}</h2>
      <p class="small muted" style="margin-bottom:24px">${done ? "版本内容不可变，可以立即用于发起评测。" : "可以离开此页面，导入会在后台继续。"}</p>
      ${
        done
          ? `<div class="empty-mark" style="width:58px;height:58px;border-radius:18px">${icon("check", 26)}</div>
             <div style="text-align:center"><h3 style="margin-bottom:4px">SWE-bench Verified v2026.11</h3><p class="small muted">500 个用例 · 2 个警告 · 已归档至 OSS</p></div>
             <div class="review-box" style="margin-top:22px">
               <div class="summary-item"><span class="summary-label">任务包</span><span class="summary-value">500 × Harbor task pack</span></div>
               <div class="summary-item"><span class="summary-label">来源指纹</span><span class="summary-value mono">sha256:1f8c…71b2</span></div>
               <div class="summary-item"><span class="summary-label">指标</span><span class="summary-value">解决率</span></div>
             </div>`
          : `<div class="progress" style="height:10px"><span style="width:${ui.importProgress}%"></span></div>
             <div class="row-between small" style="margin-top:9px"><span class="muted">${ui.importProgress < 30 ? "解析标准字段" : ui.importProgress < 66 ? "生成任务包" : "批量写入用例"}</span><strong>${ui.importProgress}%</strong></div>
             <div class="stack" style="margin-top:24px">
               <div class="row-between"><span class="row">${icon("check", 15)} 字段校验</span><span class="tag tag-success">完成</span></div>
               <div class="row-between"><span class="row">${ui.importProgress >= 30 ? icon("check", 15) : icon("clock", 15)} Harbor 任务包</span>${ui.importProgress >= 30 ? '<span class="tag tag-success">完成</span>' : '<span class="tag tag-primary">进行中</span>'}</div>
               <div class="row-between"><span class="row">${ui.importProgress >= 66 ? icon("refresh", 15) : icon("clock", 15)} 用例入库</span>${ui.importProgress >= 100 ? '<span class="tag tag-success">完成</span>' : ui.importProgress >= 66 ? '<span class="tag tag-primary">进行中</span>' : '<span class="tag tag-neutral">等待</span>'}</div>
             </div>`
      }
    `;
  }
  return shell(
    `<div class="page">
      ${pageHeading({
        eyebrow: "Dataset import",
        title: "导入数据集",
        description: "配置只在本次导入使用；生成的版本可以被所有评测任务引用。",
        actions: `<button class="btn" data-route="/datasets">取消</button>`,
      })}
      <section class="card import-layout">
        <aside class="import-side">
          <div class="nav-label" style="padding-left:0">导入流程</div>
          ${sidebarSteps
            .map(
              ([title, meta], index) => `
                <div class="import-step ${step === index + 1 ? "active" : step > index + 1 ? "done" : ""}">
                  <div class="import-step-index">${step > index + 1 ? "✓" : index + 1}</div>
                  <div><div class="import-step-title">${title}</div><div class="import-step-meta">${meta}</div></div>
                </div>
              `,
            )
            .join("")}
          <div class="banner" style="margin-top:14px">${icon("shield", 15)}<div class="small">导入由数据集适配器在隔离 worker 中执行，不接触执行机凭据。</div></div>
        </aside>
        <div class="import-main">
          ${content}
          <div class="wizard-footer">
            <button class="btn" ${step === 1 ? 'data-route="/datasets"' : 'data-action="import-prev"'}">${step === 1 ? "取消" : icon("arrowLeft", 13) + " 上一步"}</button>
            ${
              step === 1
                ? `<button class="btn btn-primary" data-action="import-next">校验数据 ${icon("arrowRight", 13)}</button>`
                : step === 2
                  ? `<button class="btn btn-primary" data-action="import-start" ${ui.importImageCheck === "failed" ? "disabled title=\"请先让所有用例镜像在至少一个公开源可用\"" : ""}>${ui.importImageCheck === "failed" ? "镜像不可用，无法生成" : `生成版本 ${icon("arrowRight", 13)}`}</button>`
                  : ui.importProgress >= 100
                    ? `<button class="btn btn-primary" data-action="import-finish">查看数据集 ${icon("arrowRight", 13)}</button>`
                    : `<button class="btn" disabled>导入进行中</button>`
            }
          </div>
        </div>
      </section>
    </div>`,
    "/datasets",
  );
}

function assetSourcesPage() {
  const totals = mock.assetSources.reduce(
    (sum, source) => ({
      skill: sum.skill + source.counts.skill,
      command: sum.command + source.counts.command,
      subagent: sum.subagent + source.counts.subagent,
    }),
    { skill: 0, command: 0, subagent: 0 },
  );
  return shell(
    `<div class="page">
      ${pageHeading({
        eyebrow: "Agent asset sources",
        title: "Agent 资产",
        description: "将 Git 仓库中的 Skill、Command 与 Subagent 作为可复用资产源。评测启动时可覆盖默认分支，最终固定在解析后的 commit。",
        actions: `<button class="btn" data-action="asset-parser-guide">${icon("help", 14)} 发现规则</button><button class="btn btn-primary" data-action="open-asset-source">${icon("plus", 14)} 添加 Git 资产源</button>`,
      })}
      <div class="banner" style="margin-bottom:16px">${icon("git", 16)}<div><strong>Git 是唯一来源，快照才是执行输入。</strong> 平台只读取仓库树并生成不可变资产包；Runner 不需要获得 GitHub 凭据，也不会在执行时重新拉取分支。</div></div>
      <div class="grid grid-4">
        ${metricCard("Git 资产源", String(mock.assetSources.length), "<span>默认分支可在启动时覆盖</span>", "git")}
        ${metricCard("Skill", String(totals.skill), "<span>目录中包含 SKILL.md</span>", "sparkles", "success")}
        ${metricCard("Command", String(totals.command), "<span>由 Runtime adapter 识别</span>", "terminal", "violet")}
        ${metricCard("Subagent", String(totals.subagent), "<span>运行时特定格式</span>", "users", "warning")}
      </div>
      <div class="asset-source-grid section-gap">
        ${mock.assetSources
          .map(
            (source) => `
              <article class="card asset-source-card">
                <div class="asset-source-head">
                  <div class="asset-source-icon">${icon("git", 19)}</div>
                  <div class="truncate">
                    <div class="asset-source-name">${source.name}</div>
                    <div class="small muted mono truncate">${source.repoUrl.replace("https://github.com/", "")}</div>
                  </div>
                  ${source.status === "ready" ? statusTag("active", "可用") : '<span class="tag tag-warning">需运行时准备</span>'}
                </div>
                <p class="dataset-description">${source.description}</p>
                <div class="asset-source-meta">
                  <div><span>默认分支</span><strong class="mono">${source.defaultRef}</strong></div>
                  <div><span>扫描路径</span><strong class="mono">${source.scanPath}</strong></div>
                  <div><span>选择范围</span><strong>${source.selection === "directory" ? "目录下全部" : "指定资产"}</strong></div>
                </div>
                <div class="row" style="flex-wrap:wrap;margin-top:12px">
                  <span class="tag tag-primary">Skill ${source.counts.skill}</span>
                  <span class="tag tag-violet">Command ${source.counts.command}</span>
                  <span class="tag tag-success">Subagent ${source.counts.subagent}</span>
                </div>
                ${source.runtime ? `
                  <div class="asset-runtime">
                    <div class="row" style="justify-content:space-between;gap:8px;margin-bottom:6px">
                      <strong class="small">运行时前置</strong>
                      ${source.runtime.status === "passed" ? '<span class="tag tag-success">加载测试通过</span>' : source.runtime.status === "testing" ? '<span class="tag tag-warning">测试中…</span>' : '<span class="tag tag-warning">未测试</span>'}
                    </div>
                    <div class="mono small muted">${esc(source.runtime.installCommand)}</div>
                    <div class="mono small muted">${esc(source.runtime.initCommand)}</div>
                    ${source.runtime.status === "passed" ? `<div class="small muted" style="margin-top:4px">已生成 ${source.runtime.generatedSkills ? `${source.runtime.generatedSkills} 个 Skill / ` : ""}${source.runtime.generatedCommands} 个 Command${source.runtime.generatedAgents ? ` / ${source.runtime.generatedAgents} 个 Agent` : ""} · ${source.runtime.durationSeconds}s；结果随快照冻结</div>` : ""}
                  </div>` : ""}
                <div class="asset-source-note">${source.note}</div>
                <div class="dataset-footer">
                  <span class="small muted mono">@${source.commit}</span>
                  <button class="btn btn-ghost btn-sm" data-action="scan-asset-source" data-source="${source.id}">${icon("refresh", 13)} 扫描</button>
                  ${source.runtime ? `<button class="btn btn-ghost btn-sm" data-action="run-load-test" data-source="${source.id}" ${source.runtime.status === "testing" ? "disabled" : ""}>${icon("terminal", 13)} ${source.runtime.status === "passed" ? "重新测试" : "加载测试"}</button>` : ""}
                  <button class="btn btn-sm" data-action="asset-source-detail" data-source="${source.id}">查看资产 ${icon("arrowRight", 13)}</button>
                </div>
              </article>
            `,
          )
          .join("")}
        <button class="card asset-source-card asset-source-add" data-action="open-asset-source">
          <div class="empty-mark">${icon("plus", 20)}</div>
          <div class="asset-source-name">添加 Git 资产源</div>
          <div class="small muted">填写仓库、默认分支和扫描路径，再选择全部或单个资产。</div>
        </button>
      </div>
      <section class="card section-gap">
        <div class="card-header"><div><h2 class="card-title">资产发现规则</h2><p class="card-subtitle">通用格式优先，Runtime 扩展显式声明</p></div><span class="tag tag-primary">Adapter 驱动</span></div>
        <div class="asset-rule-grid">
          <div><span class="asset-rule-icon">${icon("sparkles", 16)}</span><div><strong>Skill</strong><p>递归发现包含 <span class="inline-code">SKILL.md</span> 的目录，解析名称、描述、依赖和安全扫描结果。</p></div></div>
          <div><span class="asset-rule-icon">${icon("terminal", 16)}</span><div><strong>Command</strong><p>由 Claude Code、Codex、OpenCode、pi 的 adapter 识别；无法统一识别的格式要求用户明确配置。</p></div></div>
          <div><span class="asset-rule-icon">${icon("users", 16)}</span><div><strong>Subagent</strong><p>读取 Runtime 原生 Agent 定义，并在注入前检查模型、工具权限和名称冲突。</p></div></div>
        </div>
      </section>
    </div>`,
    "/assets",
  );
}

function modelsPage() {
  const credentials = [
    ["DeepSeek", "deepseek", "DeepSeek", "deepseek-v4.1-flash", "https://api.deepseek.com/v1", "sk-ds-••••••••••••8c21", "8 分钟前验证"],
    ["MiniMax", "minimax", "MiniMax", "MiniMax-M2.1", "https://api.minimax.chat/v1", "sk-mm-••••••••••••42ff", "昨天验证"],
    ["小米 MiMo", "mimo", "Xiaomi", "MiMo-V2-Flash", "https://api.xiaomimimo.com/v1", "sk-mi-••••••••••••0a19", "3 天前验证"],
    ["智谱 GLM", "glm", "GLM", "glm-5", "https://open.bigmodel.cn/api/paas/v4", "sk-gl-••••••••••••c731", "6 天前验证"],
    ["Kimi", "kimi", "Kimi", "kimi-k2.5", "https://api.moonshot.cn/v1", "sk-km-••••••••••••ee02", "刚刚验证"],
  ];
  const filtered = credentials.filter((item) =>
    `${item[0]} ${item[2]} ${item[3]}`.toLowerCase().includes(ui.modelFilter.toLowerCase()),
  );
  return shell(
    `<div class="page">
      ${pageHeading({
        eyebrow: "Model credentials",
        title: "模型凭据",
        description: "统一以 OpenAI 兼容协议管理服务商端点。Key 加密存储，只回显掩码；派发任务时换发短期凭据。",
        actions: `<button class="btn btn-primary" data-action="open-credential">${icon("plus", 14)} 添加模型凭据</button>`,
      })}
      <div class="banner" style="margin-bottom:16px">${icon("lock", 16)}<div><strong>凭据边界</strong> · Runner 不保存长期 API Key。真实实现中，平台只在派发时解密并换发短期凭据，结束后失效。</div></div>
      <section class="card">
        <div class="card-header">
          <div class="input-with-icon"><span>${icon("search", 14)}</span><input class="input search-input" id="model-search" value="${esc(ui.modelFilter)}" placeholder="搜索服务商或模型" /></div>
          <div class="card-actions"><span class="tag tag-success">5 / 5 可用</span><button class="btn btn-sm" data-action="test-all-credentials">${icon("refresh", 13)} 全部验证</button></div>
        </div>
        <div class="card-body">
          ${
            filtered.length
              ? `<div class="credential-grid">
                  ${filtered
                    .map(
                      ([name, cls, provider, model, endpoint, key, checked]) => `
                        <article class="card credential-card">
                          <div class="row-between">
                            <div class="row">
                              <div class="provider-logo ${cls}">${provider.slice(0, 2).toUpperCase()}</div>
                              <div><div style="font-weight:700">${name}</div><div class="small muted">${model}</div></div>
                            </div>
                            ${statusTag("active", "正常")}
                          </div>
                          <div class="small muted">API 端点</div>
                          <div class="mono small truncate" style="margin-top:3px">${endpoint}</div>
                          <div class="masked-key">${key}</div>
                          <div class="credential-footer"><span class="status-dot" style="color:var(--success)"></span>${checked}<span style="margin-left:auto"></span>
                            <button class="btn btn-ghost btn-sm" data-action="replace-credential" data-name="${name}">替换 Key</button>
                            <button class="btn btn-ghost btn-sm" data-action="delete-credential" data-name="${name}">${icon("more", 14)}</button>
                          </div>
                        </article>
                      `,
                    )
                    .join("")}
                </div>`
              : `<div class="table-empty"><div class="empty-mark">${icon("search", 20)}</div><strong>没有匹配的凭据</strong><div class="small muted" style="margin-top:5px">换一个服务商名称或模型名试试。</div><button class="btn btn-sm" style="margin-top:12px" data-action="clear-model-filter">清除搜索</button></div>`
          }
        </div>
      </section>
    </div>`,
    "/models",
  );
}

function resourcesPage() {
  const pools = ui.resourceTab === "pools";
  return shell(
    `<div class="page">
      ${pageHeading({
        eyebrow: "Execution capacity",
        title: "资源池",
        description: "复用 GitHub Actions 自托管 Runner。一个 Runner 同时执行一个 job，平台并发度等于在线 Runner 数。",
        actions: `<button class="btn" data-action="open-connection">${icon("link", 14)} 新建资源连接</button><button class="btn btn-primary" data-action="open-pool">${icon("plus", 14)} ${pools ? "新建资源池" : "登记资源连接"}</button>`,
      })}
      <div class="grid grid-4">
        ${metricCard("在线 Runner", "10 / 12", "<span>2 台正在扩容</span>", "server", "success")}
        ${metricCard("最大并发", "12", "<span>Mac 4 · Linux 8</span>", "cpu")}
        ${metricCard("当前利用率", "83%", "<span>10 个 job 执行中</span>", "play", "violet")}
        ${metricCard("今日资源成本", "¥28.37", "<span>竞价实例 ¥22.10</span>", "cloud", "warning")}
      </div>
      <section class="card section-gap">
        <div class="card-header">
          <div class="tabs" style="border:0">
            <button class="tab ${pools ? "active" : ""}" data-action="resource-tab" data-tab="pools">资源池</button>
            <button class="tab ${!pools ? "active" : ""}" data-action="resource-tab" data-tab="connections">资源连接</button>
          </div>
          <div class="card-actions">
            <span class="live-indicator"><span class="status-dot pulse"></span>Runner 心跳正常</span>
            <button class="btn btn-sm" data-action="refresh-runners">${icon("refresh", 13)} 刷新</button>
          </div>
        </div>
        <div class="card-body">
          ${
            pools
              ? `<div class="grid grid-2">
                  <article class="card pool-card">
                    <div class="pool-head">
                      <div class="pool-icon">${icon("terminal", 18)}</div>
                      <div><div class="pool-name">Mac mini · M4</div><div class="small muted">GitHub Private Runner · 自有机器注册 · macOS</div></div>
                      <span class="tag tag-success" style="margin-left:auto">就绪</span>
                    </div>
                    <div class="row-between small"><span class="muted">运行容量</span><strong>4 / 4 Runner</strong></div>
                    <div class="runner-dots">${Array.from({ length: 4 }, (_, i) => `<span class="runner-dot ${i < 3 ? "busy" : ""}" title="runner-${i + 1}"></span>`).join("")}</div>
                    <div class="capacity-grid">
                      <div><div class="capacity-value">4</div><div class="capacity-label">并发上限</div></div>
                      <div><div class="capacity-value">3</div><div class="capacity-label">执行中</div></div>
                      <div><div class="capacity-value">1</div><div class="capacity-label">排队</div></div>
                    </div>
                    <div class="row-between"><div class="row"><span class="tag tag-primary">self-hosted</span><span class="tag tag-neutral">macos</span><span class="tag tag-neutral">eval</span></div><button class="btn btn-sm" data-action="pool-detail" data-pool="mac">详情</button></div>
                  </article>
                  <article class="card pool-card">
                    <div class="pool-head">
                      <div class="pool-icon spot">${icon("cloud", 18)}</div>
                      <div><div class="pool-name">Linux Spot Pool</div><div class="small muted">Aliyun ECS Production · 竞价实例 ECS · cn-hangzhou</div></div>
                      <span class="tag tag-primary" style="margin-left:auto">自动扩容</span>
                    </div>
                    <div class="row-between small"><span class="muted">运行容量</span><strong>6 / 8 Runner</strong></div>
                    <div class="runner-dots">${Array.from({ length: 8 }, (_, i) => `<span class="runner-dot ${i < 5 ? "busy" : i < 6 ? "" : "provision"}" title="runner-${i + 1}"></span>`).join("")}</div>
                    <div class="capacity-grid">
                      <div><div class="capacity-value">8</div><div class="capacity-label">池上限</div></div>
                      <div><div class="capacity-value">6</div><div class="capacity-label">在线</div></div>
                      <div><div class="capacity-value">2</div><div class="capacity-label">扩容中</div></div>
                    </div>
                    <div class="row-between"><div class="row"><span class="tag tag-primary">self-hosted</span><span class="tag tag-neutral">linux</span><span class="tag tag-neutral">eval</span></div><button class="btn btn-sm" data-action="pool-detail" data-pool="linux">详情</button></div>
                  </article>
                  <article class="card pool-card" style="border-style:dashed;background:#fbfcfe;display:grid;place-items:center;min-height:260px">
                    <div style="text-align:center"><div class="empty-mark">${icon("plus", 20)}</div><strong>接入新的执行资源</strong><div class="small muted" style="margin:5px 0 13px">自有机器、ECS、竞价实例或自管 Runner 组</div><button class="btn btn-primary btn-sm" data-action="open-pool">新建资源池</button></div>
                  </article>
                </div>
                <div class="banner warning" style="margin-top:16px">${icon("alert", 16)}<div><strong>并发边界</strong> · 单个 Runner 同一时刻只接收一个 job。Mac mini 当前最多贡献 4 路并发；需要更高并发时增加 Linux Runner，或在超过 50–100 并发时切换到平台自有队列后端。</div></div>`
              : `<div class="grid grid-2">
                  <article class="card credential-card">
                    <div class="row-between"><div class="row"><div class="pool-icon">${icon("pipeline", 17)}</div><div><strong>GitHub Private Runner</strong><div class="small muted">github.com / Shadow-Azure</div></div></div><span class="tag tag-success">已连接</span></div>
                    <div class="summary-list" style="margin-top:15px">
                      <div class="summary-item"><span class="summary-label">作用域</span><span class="summary-value">私有仓库 Runner</span></div>
                      <div class="summary-item"><span class="summary-label">可用供给</span><span class="summary-value">自有机器 · Runner 组</span></div>
                      <div class="summary-item"><span class="summary-label">接入凭证</span><span class="summary-value mono">ghs_••••••••••4d82</span></div>
                      <div class="summary-item"><span class="summary-label">最近验证</span><span class="summary-value">2 分钟前</span></div>
                    </div>
                    <button class="btn btn-sm" style="margin-top:12px" data-action="replace-connection">轮换连接</button>
                  </article>
                  <article class="card credential-card" style="background:#fbfcfe">
                    <div class="row-between"><div class="row"><div class="pool-icon spot">${icon("cloud", 17)}</div><div><strong>Aliyun ECS · Production</strong><div class="small muted">cn-hangzhou / 竞价实例权限</div></div></div><span class="tag tag-neutral">${icon("lock", 11)} 无权限</span></div>
                    <div class="row" style="margin-top:13px"><span class="tag tag-primary">包年包月 ECS</span><span class="tag tag-primary">按量 ECS</span><span class="tag tag-primary">竞价 ECS</span></div>
                    <div class="banner warning" style="margin-top:15px">${icon("shield", 15)}<div>你的角色可以引用此连接创建资源池，但不能查看或替换云账号密钥。</div></div>
                    <button class="btn btn-sm" style="margin-top:12px" data-action="request-access">申请管理员权限</button>
                  </article>
                </div>`
          }
        </div>
      </section>
    </div>`,
    "/resources",
  );
}

function evalsPage() {
  return shell(
    `<div class="page">
      ${pageHeading({
        eyebrow: "Evaluation runs",
        title: "评测任务",
        description: "把数据集版本、Agent 运行时与资产、模型凭据与资源池固化为模板，一键创建可复现的评测。",
        actions: `<button class="btn" data-route="/evals/new">${icon("play", 14)} 发起评测</button><button class="btn btn-primary" data-action="new-template">${icon("boxes", 14)} 新建模板</button>`,
      })}
      <div class="grid grid-4">
        ${metricCard("全部任务", "18", "<span>本月创建</span>", "play")}
        ${metricCard("运行中", "3", "<span>12 个用例正在执行</span>", "cpu", "success")}
        ${metricCard("平均解决率", "38.7%", '<span class="trend-up">↑ 2.4%</span><span>较上月</span>', "sparkles", "violet")}
        ${metricCard("平均耗时", "2h 47m", "<span>Verified · 500 用例</span>", "clock", "warning")}
      </div>
      <section class="card quick-template-section section-gap">
        <div class="card-header">
          <div>
            <h2 class="card-title">快速启动</h2>
            <p class="card-subtitle">只展示最近使用的 3 个模板；模板数量增长后，完整列表支持搜索、筛选与分页。</p>
          </div>
          <div class="card-actions">
            <span class="small muted">共 ${ui.templates.length} 个模板</span>
            <button class="btn btn-sm" data-route="/evals/templates">全部模板 ${icon("arrowRight", 12)}</button>
          </div>
        </div>
        <div class="quick-template-list">${ui.templates.slice(0, 3).map(quickTemplateRow).join("")}</div>
      </section>
      <section class="card section-gap">
        <div class="filter-bar">
          <div class="input-with-icon"><span>${icon("search", 14)}</span><input class="input" style="width:270px" placeholder="搜索评测名称、Agent 或模型" /></div>
          <button class="btn btn-sm">状态：全部 ${icon("chevronDown", 12)}</button>
          <button class="btn btn-sm">数据集：全部 ${icon("chevronDown", 12)}</button>
          <span class="small muted" style="margin-left:auto">18 个任务 · 自动刷新</span>
        </div>
        ${evalTable(mock.evalRuns)}
      </section>
    </div>`,
    "/evals",
  );
}

function attemptRetryState() {
  const config = ui.newEval.attemptRetry;
  const maxAttempts = config.enabled ? config.count + 1 : 1;
  return {
    enabled: config.enabled,
    count: config.count,
    maxAttempts,
    short: config.enabled ? `开启 · 最多 ${config.count} 次` : "关闭 · 每用例 1 次 attempt",
    review: config.enabled
      ? `开启 · 最多 ${config.count} 次（每用例最多 ${maxAttempts} 次 attempt）`
      : "关闭 · 每用例 1 次 attempt",
  };
}

function evalSummaryAside(templateMode = false) {
  const datasetInfo = newEvalImageInfo();
  const dataset = datasetInfo.dataset;
  const digestBlockers = newEvalDigestBlockers();
  const agent = { codex: "Codex CLI", claude: "Claude Code", opencode: "OpenCode", pi: "pi" }[ui.newEval.agent];
  const credential =
    ui.newEval.credentialMode === "existing"
      ? ui.newEval.credential === "deepseek"
        ? "DeepSeek · deepseek-v4.1-flash"
        : "GLM · glm-5"
      : `${ui.newEval.temporaryProvider} · ${ui.newEval.temporaryModel}`;
  const pool = ui.newEval.pool === "linux" ? "Linux Spot Pool" : "Mac mini · M4";
  const source = assetSourceById(ui.newEval.assetSource);
  return `
    <aside class="card wizard-aside">
      <div class="card-header"><div><h2 class="card-title">${templateMode ? "模板摘要" : "评测摘要"}</h2><p class="card-subtitle">${templateMode ? "保存后可在模板列表一键启动" : "提交后仍可取消排队任务"}</p></div>${icon("shield", 15, "muted")}</div>
      <div class="card-body summary-list">
        ${templateMode ? `<div class="summary-item"><span class="summary-label">模板名称</span><span class="summary-value">${esc(ui.newEval.templateName || "未命名模板")}</span></div>` : ""}
        <div class="summary-item"><span class="summary-label">数据集</span><span class="summary-value">${dataset}<br /><span class="muted">${esc(datasetInfo.version)} · ${datasetInfo.count} 用例</span></span></div>
        <div class="summary-item"><span class="summary-label">镜像依赖</span><span class="summary-value ${digestBlockers.length ? "text-danger" : ""}">${digestBlockers.length ? `${digestBlockers.length} 项 digest 缺失` : "执行 / 评分镜像已就绪"}<br /><span class="muted">${esc(datasetInfo.digestSource)}</span></span></div>
        <div class="summary-item"><span class="summary-label">Agent</span><span class="summary-value">${agent}<br /><span class="muted">最新稳定版</span></span></div>
        <div class="summary-item"><span class="summary-label">Agent 资产</span><span class="summary-value">${source.name}<br /><span class="muted mono" id="summary-asset-ref">${ui.newEval.assetRef} · ${ui.newEval.selectedAssets.length} 项</span></span></div>
        <div class="summary-item"><span class="summary-label">模型</span><span class="summary-value">${credential}</span></div>
        <div class="summary-item"><span class="summary-label">资源池</span><span class="summary-value">${pool}</span></div>
        <div class="summary-item"><span class="summary-label">附加指令</span><span class="summary-value">${ui.newEval.promptSuffix ? `已配置 · ${ui.newEval.promptSuffix.length} 字符` : "未设置"}</span></div>
        <div class="summary-item"><span class="summary-label">最大轮次</span><span class="summary-value">${ui.newEval.maxTurns ? `${esc(ui.newEval.maxTurns)} 轮` : "默认 200 轮"}</span></div>
        <div class="summary-item"><span class="summary-label">Agent 超时</span><span class="summary-value">${ui.newEval.agentTimeout ? `${esc(ui.newEval.agentTimeout)} 分钟` : `数据集默认 ${esc(ui.datasetAgentTimeout)} 分钟`}</span></div>
        <div class="summary-item"><span class="summary-label">失败重试</span><span class="summary-value">${attemptRetryState().short}</span></div>
        <div class="summary-item"><span class="summary-label">自进化上报</span><span class="summary-value">${selfEvolutionSummary()}</span></div>
      </div>
      <div style="padding:0 19px 19px">
        <div class="review-box">
          <div class="row-between"><span class="small muted">预计模型费</span><strong>${datasetInfo.count <= 10 ? "¥6–9" : "¥126–158"}</strong></div>
          <div class="row-between" style="margin-top:7px"><span class="small muted">预计峰值并发</span><strong>8 Runner</strong></div>
          <div class="row-between" style="margin-top:7px"><span class="small muted">预计总耗时</span><strong>${datasetInfo.count <= 10 ? "3m" : "2h 30m"}</strong></div>
        </div>
      </div>
    </aside>
  `;
}

function selfEvolutionSummary() {
  const config = ui.newEval.selfEvolution;
  if (!config.enabled) return "未启用";
  const host = config.baseUrl ? config.baseUrl.replace(/^https?:\/\//, "").replace(/\/$/, "") : "未填地址";
  return `已启用<br /><span class="muted">${esc(host)} · 工作区 ${esc(config.workspaceId || "未填")}</span>`;
}

function imagePrepShortKey(key) {
  return String(key || "").split("__").pop();
}

function imagePrepSummary() {
  const images = ui.imagePrep.images;
  const ready = images.filter((image) => image.status === "ready").length;
  const preparing = images.filter((image) => image.status === "preparing").length;
  const failed = images.filter((image) => image.status === "failed").length;
  return {
    images,
    ready,
    preparing,
    failed,
    total: images.length,
    allReady: ready === images.length,
  };
}

function imagePrepStatusTag(status) {
  if (status === "ready") return '<span class="tag tag-success">已就绪</span>';
  if (status === "preparing") return '<span class="tag tag-primary"><span class="status-dot pulse"></span>准备中</span>';
  return '<span class="tag tag-danger">失败</span>';
}

function evalImagePrepCard() {
  const summary = imagePrepSummary();
  const percent = Math.round((summary.ready / summary.total) * 100);
  const failedKeys = summary.images
    .filter((image) => image.status === "failed")
    .map((image) => imagePrepShortKey(image.key))
    .join("、");
  const cleanupSummary = summary.allReady
    ? "后台本地：0 个镜像 / 0 个临时 tar（上传后已清理）"
    : summary.preparing
      ? `后台本地：${summary.preparing} 个镜像处理中（上传后自动清理）`
      : "后台本地：0 个镜像 / 0 个临时 tar（失败后已清理）";
  const tone = summary.allReady ? "success" : summary.failed ? "danger" : "warning";
  return `
    <div class="review-box image-prep-box" style="margin-top:16px">
      <div class="row-between">
        <div>
          <div class="row" style="gap:8px;flex-wrap:wrap">
            <strong>运行时镜像准备</strong>
            <span class="tag ${summary.allReady ? "tag-success" : summary.failed ? "tag-danger" : "tag-warning"}">${summary.ready}/${summary.total} 就绪</span>
            ${summary.failed ? `<span class="tag tag-danger">${summary.failed} 失败</span>` : ""}
          </div>
          <div class="small muted" style="margin-top:5px">开评前自动检查用例镜像的 OSS tar；缺失时由后台部署服务补齐，全部就绪后才允许启动。</div>
        </div>
        <button class="btn btn-sm" data-action="image-prep-detail">查看准备详情</button>
      </div>
      <div class="progress ${summary.allReady ? "success" : summary.failed ? "warning" : ""}" style="margin-top:14px"><span style="width:${percent}%"></span></div>
      <div class="image-prep-stats">
        <span><span class="status-dot" style="color:var(--success)"></span>就绪 ${summary.ready}</span>
        <span><span class="status-dot" style="color:var(--primary)"></span>准备中 ${summary.preparing}</span>
        <span><span class="status-dot" style="color:var(--danger)"></span>失败 ${summary.failed}</span>
        <span class="muted">${cleanupSummary}</span>
      </div>
      <div class="image-prep-chips">
        ${summary.images
          .map(
            (image) => `<span class="image-prep-chip ${image.status}" title="${esc(image.image)}"><span class="status-dot"></span><span class="mono">${esc(imagePrepShortKey(image.key))}</span></span>`,
          )
          .join("")}
      </div>
      <div class="banner ${tone}" style="margin-top:12px">
        ${icon(summary.allReady ? "check" : "alert", 15)}
        <div>${summary.allReady
          ? `<strong>${summary.total}/${summary.total} 个镜像 tar 已就绪。</strong> Runner 会优先从内网 OSS 拉取；每个镜像上传并 HEAD 校验通过后，后台部署服务已删除本地镜像与临时 tar。`
          : `<strong>${summary.ready}/${summary.total} 就绪，启动已暂停。</strong> 后台部署服务按公开源顺序执行 pull → save → upload → HEAD；每完成一个镜像就删除本地镜像与临时 tar，避免占满部署机磁盘。${summary.failed ? ` ${summary.failed} 个镜像失败：${failedKeys}。` : ""}`}</div>
      </div>
      <div class="image-prep-actions">
        ${!summary.allReady ? `<button class="btn btn-sm btn-primary" data-action="image-prep-retry">${icon("refresh", 13)} ${summary.failed ? "重试失败镜像" : "继续准备"}</button>` : ""}
        <button class="btn btn-sm" data-action="image-prep-recheck">${icon("search", 13)} 重新检查</button>
        <span class="small muted" style="margin-left:auto">镜像串行准备 · 上传后自动清理</span>
      </div>
    </div>
  `;
}

function openImagePrepDetail() {
  const summary = imagePrepSummary();
  drawer({
    title: "运行时镜像准备",
    subtitle: `${summary.ready}/${summary.total} 就绪 · 由后台部署服务串行处理`,
    body: `
      <div class="banner ${summary.allReady ? "success" : summary.failed ? "warning" : ""}">
        ${icon(summary.allReady ? "check" : "alert", 15)}
        <div>${summary.allReady
          ? "全部镜像 tar 已写入 OSS；每个镜像上传并通过 HEAD 校验后，本地镜像与临时 tar 已删除。"
          : `还有 ${summary.total - summary.ready} 个镜像未就绪。准备任务在上传完成后会立即清理本地镜像与临时 tar；失败重试前也会先清理。`}</div>
      </div>
      <div class="image-prep-detail-list">
        ${summary.images
          .map(
            (image) => `
              <div class="image-prep-detail-row">
                <div class="row-between"><span class="mono small">${esc(image.key)}</span>${imagePrepStatusTag(image.status)}</div>
                <div class="mono small muted image-prep-detail-image">${esc(image.image)}</div>
                <div class="image-prep-detail-meta">
                  <span>OSS tar <b>${image.status === "failed" ? "未写入" : `dataset-images/${esc(image.digest)}.tar.gz`}</b></span>
                  <span>大小 <b>${esc(image.size)}</b></span>
                  <span>来源 <b>${esc(image.source)}</b></span>
                </div>
                <div class="row-between small" style="margin-top:8px"><span class="muted">后台本地清理</span><span class="tag ${image.cleanup === "已清理" ? "tag-success" : image.cleanup.startsWith("已清理") ? "tag-neutral" : "tag-warning"}">${esc(image.cleanup)}</span></div>
                ${image.error ? `<div class="small image-prep-error">${esc(image.error)}</div>` : ""}
              </div>`,
          )
          .join("")}
      </div>
      <div class="review-box" style="margin-top:14px">
        <strong>清理策略</strong>
        <div class="small muted" style="margin-top:6px;line-height:1.7">每个镜像完成上传并通过 HEAD 校验后，后台立即删除本地 docker 镜像与临时 tar；失败或重试前也先清理。准备任务串行执行，部署机同时只保留一个正在处理的镜像，启动时还会扫描并清理上次遗留的镜像与临时文件。</div>
      </div>
      <div class="small muted" style="margin-top:12px">最近检查：${esc(ui.imagePrep.checkedAt)} · 全部通过后才允许启动评测。</div>
    `,
    footer: `${summary.failed ? `<button class="btn btn-primary" data-action="image-prep-retry">${icon("refresh", 13)} 重试失败镜像</button>` : ""}<button class="btn" data-action="close-modal">关闭</button>`,
  });
}

function startImagePrep() {
  const state = ui.imagePrep;
  const failed = state.images.filter((image) => image.status === "failed");
  const preparing = state.images.filter((image) => image.status === "preparing");
  if (!failed.length && !preparing.length) {
    toast("没有待处理的镜像");
    return;
  }
  for (const image of failed) {
    image.status = "preparing";
    image.source = "重试中";
    image.cleanup = "上传后清理";
    image.error = "";
  }
  const now = new Date();
  state.checkedAt = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
  render({ preserveScroll: true });
  if (state.timer) clearInterval(state.timer);
  state.timer = setInterval(() => {
    const next = state.images.find((image) => image.status === "preparing");
    if (!next) {
      clearInterval(state.timer);
      state.timer = null;
      return;
    }
    next.status = "ready";
    next.size = "1.10 GB";
    next.source = next.source.includes("重试") ? "Docker Hub" : next.source.replace(" · 拉取中", "");
    next.cleanup = "已清理";
    if (!state.images.some((image) => image.status !== "ready")) {
      clearInterval(state.timer);
      state.timer = null;
      toast("镜像已全部就绪：Runner 将优先使用 OSS tar");
    }
    render({ preserveScroll: true });
  }, 900);
}

function resetImagePrep() {
  if (ui.imagePrep.timer) clearInterval(ui.imagePrep.timer);
  Object.assign(ui.imagePrep, imagePrepSeed());
  render({ preserveScroll: true });
  toast("已重新检查 6 个用例镜像的 OSS tar");
}

function newEvalPage() {
  const step = ui.newEvalStep;
  const templateMode = currentRoute().query.get("mode") === "template";
  const saveAsTemplate = templateMode || ui.newEval.saveAsTemplate;
  let content = "";
  if (step === 1) {
    content = `
      <div class="eyebrow">Step 1 · Dataset</div>
      <h2 style="font-size:19px;margin-bottom:6px">选择数据集版本</h2>
      <p class="small muted" style="margin-bottom:18px">版本固定用例、环境、评分命令与指标口径，确保结果可复现。</p>
      <div class="choice-grid dataset-choice-grid">
        <button class="choice-card ${ui.newEval.dataset === "verified" ? "selected" : ""}" data-action="select-dataset" data-value="verified">
          <div class="choice-icon">${icon("database", 16)}</div>
          <div class="choice-title">SWE-bench Verified</div>
          <div class="choice-meta">500 个用例 · v2026.10 · 解决率</div>
          <div class="row" style="margin-top:12px"><span class="tag tag-success">推荐</span><span class="tag tag-neutral">~3h</span></div>
        </button>
        <button class="choice-card ${ui.newEval.dataset === "lite" ? "selected" : ""}" data-action="select-dataset" data-value="lite">
          <div class="choice-icon">${icon("database", 16)}</div>
          <div class="choice-title">SWE-bench Lite</div>
          <div class="choice-meta">300 个用例 · v2026.09 · 解决率</div>
          <div class="row" style="margin-top:12px"><span class="tag tag-primary">日常回归</span><span class="tag tag-neutral">~1h 50m</span></div>
        </button>
        <button class="choice-card ${ui.newEval.dataset === "prod" ? "selected" : ""}" data-action="select-dataset" data-value="prod">
          <div class="choice-icon">${icon("database", 16)}</div>
          <div class="choice-title">SWE-bench Verified · 生产切片</div>
          <div class="choice-meta">6 个用例 · v2026.11-m825-prod · 解决率</div>
          <div class="row" style="margin-top:12px"><span class="tag tag-warning">镜像 digest 待补</span><span class="tag tag-neutral">生产</span></div>
        </button>
      </div>
      <div class="field-row" style="margin-top:18px">
        <div class="field"><label>用例范围</label><select class="select"><option>全部 ${newEvalImageInfo().count} 个用例</option><option>随机抽取 100 个用例</option><option>按难度筛选</option></select></div>
        <div class="field"><label>重复次数</label><select class="select"><option>1 次</option><option>3 次（稳定性分析）</option></select></div>
      </div>
      <div class="banner" style="margin-top:16px">${icon("file", 15)}<div><strong>结果将包含</strong> · 解决率、Token / 用例、成本 / 用例、难度分布与逐用例评分明细。</div></div>
    `;
  } else if (step === 2) {
    const agents = [
      ["codex", "Codex CLI", "0.114.0 · JSONL + SQLite", "terminal"],
      ["claude", "Claude Code", "2.1.4 · stream-json", "sparkles"],
      ["opencode", "OpenCode", "1.8.2 · SQLite", "boxes"],
      ["pi", "pi", "0.62.1 · tree JSONL", "cpu"],
    ];
    const source = assetSourceById(ui.newEval.assetSource);
    const refVerified = ui.newEval.assetRef === ui.newEval.assetVerifiedRef;
    const filteredAssets = source.assets.filter(
      (asset) => ui.newEval.assetTypeFilter === "all" || asset.type === ui.newEval.assetTypeFilter,
    );
    const assetPageCount = Math.max(1, Math.ceil(filteredAssets.length / ui.newEval.assetPageSize));
    ui.newEval.assetPage = Math.min(Math.max(1, ui.newEval.assetPage), assetPageCount);
    const assetPageStart = (ui.newEval.assetPage - 1) * ui.newEval.assetPageSize;
    const visibleAssets = filteredAssets.slice(assetPageStart, assetPageStart + ui.newEval.assetPageSize);
    const assetPageItems = paginationWindow(ui.newEval.assetPage, assetPageCount);
    const selectedInSource = source.assets.filter((asset) => ui.newEval.selectedAssets.includes(asset.id)).length;
    const assetTypes = [
      ["all", "全部", source.assets.length],
      ["skill", "Skill", source.counts.skill],
      ["command", "Command", source.counts.command],
      ["subagent", "Subagent", source.counts.subagent],
    ];
    content = `
      <div class="eyebrow">Step 2 · Runtime</div>
      <h2 style="font-size:19px;margin-bottom:6px">选择 Agent 与资产源</h2>
      <p class="small muted" style="margin-bottom:18px">从 Git 仓库加载 Skill、Command 与 Subagent。启动时可以使用配置的默认分支，也可以改为其他分支、tag 或 commit。</p>
      <div class="choice-grid">
        ${agents
          .map(
            ([value, title, meta, ic]) => `
              <button class="choice-card ${ui.newEval.agent === value ? "selected" : ""}" data-action="select-agent" data-value="${value}">
                <div class="choice-icon">${icon(ic, 16)}</div>
                <div class="choice-title">${title}</div>
                <div class="choice-meta">${meta}</div>
                <div class="row" style="margin-top:11px">${value === "codex" ? '<span class="tag tag-primary">Recommended</span>' : ""}<span class="tag tag-neutral">会话适配器已就绪</span></div>
              </button>
            `,
          )
          .join("")}
      </div>
      <div class="card-header" style="padding:18px 0 10px;border:0"><div><h3 class="card-title">Git 资产源</h3><p class="card-subtitle">仓库、默认分支与扫描路径来自资产源配置</p></div><button class="btn btn-ghost btn-sm" data-route="/assets">管理资产源 ${icon("arrowRight", 12)}</button></div>
      <div class="asset-runtime-panel">
        <div class="field">
          <label class="required">资产源</label>
          <select class="select" id="asset-source-select">
            ${mock.assetSources.map((item) => `<option value="${item.id}" ${item.id === source.id ? "selected" : ""}>${item.name} · ${item.repoUrl.replace("https://github.com/", "")}</option>`).join("")}
          </select>
        </div>
        <div class="asset-runtime-meta">
          <span class="tag tag-neutral mono">${source.repoUrl.replace("https://github.com/", "")}</span>
          <span class="tag tag-neutral">路径 ${source.scanPath}</span>
          <span class="tag tag-primary">${source.counts.skill} Skill</span>
          <span class="tag tag-violet">${source.counts.command} Command</span>
          <span class="tag tag-success">${source.counts.subagent} Subagent</span>
        </div>
        <div class="field-row asset-ref-row">
          <div class="field">
            <label class="required">Agent 版本（分支 / Tag / Commit）</label>
            <input class="input mono" id="asset-ref-input" value="${esc(ui.newEval.assetRef)}" placeholder="分支、tag 或 commit" />
            <span class="hint">默认分支为 ${source.defaultRef}；评测会按该版本 checkout 源码并重新构建/init 资产。</span>
          </div>
          <div class="field">
            <label>将使用的 commit</label>
            <div class="asset-commit-box">
              <span class="mono" id="asset-commit-label">${refVerified ? `@${ui.newEval.assetCommit}` : "尚未解析当前版本"}</span>
              <button class="btn btn-sm" data-action="scan-assets">${icon("refresh", 13)} 读取资产</button>
            </div>
          </div>
        </div>
        <div id="asset-ref-status" class="banner ${refVerified ? "success" : "warning"}">${icon(refVerified ? "check" : "alert", 15)}<div>${refVerified ? `将按 <span class="mono">${ui.newEval.assetRef}</span> checkout 源码并重新构建资产；启动时固定到 commit <span class="mono">${ui.newEval.assetCommit}</span>。` : "<strong>版本已修改但尚未解析。</strong> 继续前需要解析该版本；缺失或冲突会阻止评测启动。"}</div></div>
      </div>
      <div class="card-header" style="padding:18px 0 9px;border:0"><div><h3 class="card-title">选择资产</h3><p class="card-subtitle">已选择 ${selectedInSource} / ${source.assets.length} 项 · 全选覆盖当前筛选的所有页</p></div><button class="btn btn-ghost btn-sm" data-action="asset-source-detail" data-source="${source.id}">查看资产详情</button></div>
      <div class="asset-select-panel">
        <div class="asset-select-toolbar">
          <div class="segmented">
            ${assetTypes.map(([value, label, count]) => `<button class="segment ${ui.newEval.assetTypeFilter === value ? "active" : ""}" data-action="asset-type-filter" data-value="${value}">${label} <span class="segment-count">${count}</span></button>`).join("")}
          </div>
          <div class="row" style="margin-left:auto">
            <button class="btn btn-sm" data-action="select-all-assets">${icon("check", 13)} 全选${ui.newEval.assetTypeFilter === "all" ? "全部" : "当前类型"}</button>
            <button class="btn btn-sm" data-action="clear-all-assets" ${selectedInSource ? "" : "disabled"}>全部取消</button>
          </div>
        </div>
        ${
          visibleAssets.length
            ? `<div class="table-wrap"><table class="asset-selection-table">
                <thead><tr><th>选择</th><th>类型</th><th>资产</th><th>路径</th><th>来源</th></tr></thead>
                <tbody>
                  ${visibleAssets
                    .map(
                      (asset) => `
                        <tr class="clickable ${ui.newEval.selectedAssets.includes(asset.id) ? "selected-row" : ""}" data-action="toggle-asset" data-asset="${asset.id}">
                          <td><span class="file-check ${ui.newEval.selectedAssets.includes(asset.id) ? "selected" : ""}">${ui.newEval.selectedAssets.includes(asset.id) ? "✓" : ""}</span></td>
                          <td><span class="tag ${assetTypeTone(asset.type)}">${assetTypeLabel(asset.type)}</span></td>
                          <td><div class="table-primary">${asset.name}</div></td>
                          <td class="mono small muted">${asset.path}</td>
                          <td>${asset.path.startsWith("generated:") ? '<span class="tag tag-warning">生成</span>' : '<span class="tag tag-neutral">源文件</span>'}</td>
                        </tr>
                      `,
                    )
                    .join("")}
                </tbody>
              </table></div>`
            : `<div class="table-empty">当前类型下没有资产</div>`
        }
        <div class="table-pagination asset-selection-pagination">
          <div class="row small muted">
            <span>显示 ${filteredAssets.length ? assetPageStart + 1 : 0}–${Math.min(assetPageStart + ui.newEval.assetPageSize, filteredAssets.length)} / ${filteredAssets.length}</span>
            <span>·</span><span>共 ${assetPageCount} 页</span>
            <label class="row" style="gap:6px">每页
              <select class="select table-page-size" id="asset-page-size">
                ${[8, 16, 32].map((size) => `<option value="${size}" ${ui.newEval.assetPageSize === size ? "selected" : ""}>${size}</option>`).join("")}
              </select>
            </label>
          </div>
          <div class="pagination-buttons">
            <button class="page-button" data-action="asset-page" data-page="${ui.newEval.assetPage - 1}" ${ui.newEval.assetPage === 1 ? "disabled" : ""}>${icon("arrowLeft", 12)}</button>
            ${assetPageItems.map((page) => page === null ? '<span class="pagination-ellipsis">…</span>' : `<button class="page-button ${ui.newEval.assetPage === page ? "active" : ""}" data-action="asset-page" data-page="${page}">${page}</button>`).join("")}
            <button class="page-button" data-action="asset-page" data-page="${ui.newEval.assetPage + 1}" ${ui.newEval.assetPage === assetPageCount ? "disabled" : ""}>${icon("arrowRight", 12)}</button>
          </div>
        </div>
      </div>
      ${source.id === "superpowers" ? `<div class="banner warning" style="margin-top:15px">${icon("alert", 15)}<div><strong>完整插件行为与纯 Skill 导入不同。</strong> Superpowers 的部分启动行为由插件 bootstrap 提供，评测快照会记录本次选择的是文件集还是插件包。</div></div>` : ""}
      ${source.id === "openspec" ? `<div class="banner warning" style="margin-top:15px">${icon("terminal", 15)}<div><strong>OpenSpec Skill 依赖运行时准备。</strong> 执行前需要提供 openspec CLI 和项目初始化；部分 Command 是生成资产。</div></div>` : ""}
    `;
  } else if (step === 3) {
    content = `
      <div class="eyebrow">Step 3 · Model & capacity</div>
      <h2 style="font-size:19px;margin-bottom:6px">选择模型凭据与资源池</h2>
      <p class="small muted" style="margin-bottom:18px">可引用已保存凭据，或为本次评测临时填写；临时凭据只绑定本次任务。</p>
      <div class="radio-list">
        <button class="radio-row ${ui.newEval.credentialMode === "existing" ? "selected" : ""}" data-action="credential-mode" data-value="existing" style="width:100%;text-align:left">
          <span class="radio ${ui.newEval.credentialMode === "existing" ? "selected" : ""}"></span>
          <span style="flex:1"><strong>使用已保存凭据</strong><span class="small muted" style="display:block">密钥已加密，Runner 只接收短期凭据</span></span>
          <span class="tag tag-success">推荐</span>
        </button>
        ${ui.newEval.credentialMode === "existing" ? `<div style="padding:0 0 2px 27px"><select class="select" id="credential-select"><option value="deepseek" ${ui.newEval.credential === "deepseek" ? "selected" : ""}>DeepSeek · deepseek-v4.1-flash · sk-ds-••••8c21</option><option value="glm" ${ui.newEval.credential === "glm" ? "selected" : ""}>GLM · glm-5 · sk-gl-••••c731</option></select></div>` : ""}
        <button class="radio-row ${ui.newEval.credentialMode === "temporary" ? "selected" : ""}" data-action="credential-mode" data-value="temporary" style="width:100%;text-align:left">
          <span class="radio ${ui.newEval.credentialMode === "temporary" ? "selected" : ""}"></span>
          <span style="flex:1"><strong>本次临时填写</strong><span class="small muted" style="display:block">只在本次评测中有效，不进入凭据列表</span></span>
          <span class="tag tag-warning">一次性</span>
        </button>
      </div>
      ${
        ui.newEval.credentialMode === "temporary"
          ? `<div class="field-row" style="margin-top:14px"><div class="field"><label>服务商</label><select class="select" id="temp-provider"><option>MiniMax</option><option>DeepSeek</option><option>Xiaomi MiMo</option><option>GLM</option><option>Kimi</option></select></div><div class="field"><label>模型名</label><input class="input" id="temp-model" value="${esc(ui.newEval.temporaryModel)}" /></div></div><div class="field" style="margin-top:12px"><label class="required">API Key</label><input class="input mono" type="password" placeholder="sk-..." /><span class="hint">保存后不可再次查看；任务结束自动失效。</span></div>`
          : ""
      }
      <div class="card-header" style="padding:20px 0 10px;border:0"><div><h3 class="card-title">执行资源</h3><p class="card-subtitle">按标签路由到匹配 Runner</p></div></div>
      <div class="radio-list">
        <button class="radio-row ${ui.newEval.pool === "linux" ? "selected" : ""}" data-action="select-pool" data-value="linux" style="width:100%;text-align:left">
          <span class="radio ${ui.newEval.pool === "linux" ? "selected" : ""}"></span><span style="flex:1"><strong>Linux Spot Pool</strong><span class="small muted" style="display:block">6 在线 / 8 上限 · Docker 沙箱</span></span><span class="tag tag-primary">6 路可用</span>
        </button>
        <button class="radio-row ${ui.newEval.pool === "mac" ? "selected" : ""}" data-action="select-pool" data-value="mac" style="width:100%;text-align:left">
          <span class="radio ${ui.newEval.pool === "mac" ? "selected" : ""}"></span><span style="flex:1"><strong>Mac mini · M4</strong><span class="small muted" style="display:block">4 在线 / 4 上限 · tart 虚机</span></span><span class="tag tag-warning">1 个排队</span>
        </button>
      </div>
      <div class="banner" style="margin-top:15px">${icon("cpu", 15)}<div>按当前空闲容量估算，500 个用例约需 2 小时 30 分。队列等待时间不计入任务超时。</div></div>
      <div class="card-header" style="padding:20px 0 10px;border:0"><div><h3 class="card-title">附加指令（可选）</h3><p class="card-subtitle">追加到每个用例的题面之后，启动时冻结进评测快照</p></div><span class="tag tag-neutral">可选</span></div>
      <div class="field">
        <textarea class="textarea mono" id="prompt-suffix" rows="4" placeholder="例如：这是非交互评测。请使用 superpowers 技能完成任务；不要向用户提问，自主决策并继续。">${esc(ui.newEval.promptSuffix)}</textarea>
        <span class="hint">原样追加到数据集的 problem_statement 之后；上限 4000 字符。评测配置与轨迹会保留该文本。</span>
      </div>
      <div class="banner" style="margin-top:2px">${icon("sparkles", 15)}<div><strong>示例</strong> · “非交互评测，请勿向用户提问；按需使用 superpowers 技能（using-superpowers、test-driven-development 等）完成任务。”</div></div>
      <div class="card-header" style="padding:20px 0 10px;border:0"><div><h3 class="card-title">最大轮次（可选）</h3><p class="card-subtitle">限制 Agent 的模型响应轮次；留空按默认值执行</p></div><span class="tag tag-neutral">可选</span></div>
      <div class="field">
        <input class="input" id="max-turns" type="number" min="1" max="1000" step="1" value="${esc(ui.newEval.maxTurns)}" placeholder="默认 200" />
        <span class="hint">留空默认 200 轮；一轮 = 一次模型响应（可能包含多个工具调用），不是一次工具调用。范围 1–1000。</span>
      </div>
      <div class="card-header" style="padding:20px 0 10px;border:0"><div><h3 class="card-title">Agent 超时（可选）</h3><p class="card-subtitle">单用例 Agent 的 wall-clock 上限；默认来自数据集，可在启动时修改</p></div><span class="tag tag-neutral">可选</span></div>
      <div class="field">
        <input class="input" id="agent-timeout" type="number" min="1" max="1440" step="1" value="${esc(ui.newEval.agentTimeout)}" placeholder="默认来自数据集" />
        <span class="hint">默认来自数据集配置（示例 30 分钟）；本次可覆盖。超时会终止该用例的 Agent，并标记失败。</span>
      </div>
      <div class="card-header" style="padding:20px 0 10px;border:0"><div><h3 class="card-title">失败 attempt 重试</h3><p class="card-subtitle">控制失败或超时用例是否自动创建新的 attempt</p></div><span class="tag ${attemptRetryState().enabled ? "tag-primary" : "tag-neutral"}">${attemptRetryState().enabled ? "已开启" : "默认关闭"}</span></div>
      <div class="switch-row">
        <div><strong>允许失败 attempt 重试</strong><div class="small muted">关闭时每个用例只运行 1 次 attempt；失败或超时直接计入结果。</div></div>
        <button class="switch ${attemptRetryState().enabled ? "on" : ""}" data-action="toggle-attempt-retry" aria-label="切换失败 attempt 重试"></button>
      </div>
      ${
        attemptRetryState().enabled
          ? `
        <div class="field" style="margin-top:12px;max-width:420px">
          <label>最多重试次数</label>
          <select class="select" id="retry-count">
            ${[1, 2, 3, 4].map((value) => `<option value="${value}" ${attemptRetryState().count === value ? "selected" : ""}>重试 ${value} 次（每用例最多 ${value + 1} 次 attempt）</option>`).join("")}
          </select>
          <span class="hint">总 attempt 数 = 1 + 重试次数；自动重试与详情页人工重试共用该预算，旧 attempt 轨迹保留。</span>
        </div>
      `
          : `<div class="banner" style="margin-top:12px">${icon("shield", 15)}<div><strong>重试已关闭（默认）。</strong> 每个用例只产生 1 次 attempt；失败或超时后不自动重试，详情页也没有剩余 attempt 预算可手动重试。</div></div>`
      }
      <div class="card-header" style="padding:20px 0 10px;border:0"><div><h3 class="card-title">自进化上报（可选）</h3><p class="card-subtitle">评测结束后，把未通过的 SWE-bench 用例作为 bad case 上报到 harness-evolution 工作区</p></div><span class="tag tag-neutral">可选</span></div>
      <div class="switch-row">
        <div><strong>启用自进化上报</strong><div class="small muted">运行终态后按最终执行结果上报，失败自动重试，不影响评测主流程</div></div>
        <button class="switch ${ui.newEval.selfEvolution.enabled ? "on" : ""}" data-action="toggle-self-evolution" aria-label="切换自进化上报"></button>
      </div>
      ${
        ui.newEval.selfEvolution.enabled
          ? `
        <div class="field-row" style="margin-top:12px">
          <div class="field">
            <label class="required">自进化平台地址</label>
            <input class="input mono" id="self-evolution-base-url" value="${esc(ui.newEval.selfEvolution.baseUrl)}" placeholder="https://harness-evolution.example.com" />
          </div>
          <div class="field">
            <label class="required">工作区 ID</label>
            <input class="input mono" id="self-evolution-workspace" value="${esc(ui.newEval.selfEvolution.workspaceId)}" placeholder="ws-xxxxxxxx" />
          </div>
        </div>
        <div class="field" style="margin-top:12px">
          <label class="required">上报令牌</label>
          <input class="input mono" type="password" id="self-evolution-token" value="${esc(ui.newEval.selfEvolution.token)}" placeholder="whk_..." />
          <span class="hint">来自自进化平台工作区的上报凭据；加密保存，提交后不再回显。</span>
        </div>
        <div class="banner" style="margin-top:12px">${icon("share", 15)}<div><strong>上报内容</strong> · 未通过用例（unresolved / 执行失败）逐条上报，含 instance_id、失败测试与错误摘要；每条附带带签名的 session 轨迹包下载链接，供自进化平台回链归因。</div></div>
      `
          : `<div class="banner" style="margin-top:12px">${icon("shield", 15)}<div>未启用：bad case 不上报，评测行为与现状一致。</div></div>`
      }
    `;
  } else {
    const selectedAssetSource = assetSourceById(ui.newEval.assetSource);
    const datasetInfo = newEvalImageInfo();
    const saveTemplateBlockers = newEvalDigestBlockers();
    const saveTemplateBlocked = saveAsTemplate && saveTemplateBlockers.length > 0;
    const saveAttempted = ui.newEval.templateSaveAttempted === true;
    content = `
      <div class="eyebrow">Step 4 · Review</div>
      <h2 style="font-size:19px;margin-bottom:6px">${templateMode ? "核对并保存模板" : "确认并启动评测"}</h2>
      <p class="small muted" style="margin-bottom:18px">${templateMode ? "保存后不会立即启动；模板会出现在评测模板列表；最近使用的 3 个还会出现在评测任务页的快速启动区。" : "启动后平台会创建评测记录并拆分为多个 GitHub Actions 分片。"}</p>
      <div class="save-template-card ${saveAsTemplate ? "is-on" : ""}">
        <div class="switch-row">
          <div>
            <strong>保存为评测模板</strong>
            <div class="small muted">把本次数据集、Agent 资产、模型、资源池、执行策略与自进化上报固化，之后只需确认费用即可启动。</div>
          </div>
          <button class="switch ${saveAsTemplate ? "on" : ""}" data-action="toggle-save-template" aria-label="切换保存为评测模板" aria-pressed="${saveAsTemplate}" ${templateMode ? "disabled" : ""}></button>
        </div>
        ${
          saveAsTemplate
            ? `
          <div class="field-row" style="margin-top:12px">
            <div class="field"><label class="required">模板名称</label><input class="input" id="template-name" value="${esc(ui.newEval.templateName)}" placeholder="例如：日常回归 · Verified" /></div>
            <div class="field"><label>模板说明</label><input class="input" id="template-description" value="${esc(ui.newEval.templateDescription)}" placeholder="说明使用场景与适用批次" /></div>
          </div>
          ${
            saveTemplateBlocked
              ? `
            <div class="image-dependency ${saveAttempted ? "is-error" : "is-warning"}">
              <div class="image-dependency-head">
                <div>
                  <strong>${saveAttempted ? "保存被拒绝：镜像 digest 校验未通过" : "保存前校验：镜像 digest 缺失"}</strong>
                  <div class="small muted">模板保存与启动共用「本次覆盖 → 数据集版本 → 平台默认」的解析规则；三处都为空时保存会被拒绝，避免留下必然无法启动的模板。</div>
                </div>
                <span class="tag tag-danger">${saveTemplateBlockers.length} 项阻断</span>
              </div>
              ${imageBlockerItems(saveTemplateBlockers)}
              <div class="image-dependency-foot">${saveAttempted ? "本次没有写入模板。补齐 digest 后可以重新保存；已填写的模板配置不会丢失。" : "补齐 digest 后再保存；本次填写的模板配置不会丢失。"}</div>
            </div>
          `
              : `
            <div class="image-dependency is-ok">
              <div class="image-dependency-head">
                <div>
                  <strong>镜像 digest 已就绪</strong>
                  <div class="small muted">${esc(datasetInfo.digestSource)}；保存后启动时仍会重新解析资产 Ref 并检查运行状态。</div>
                </div>
                <span class="tag tag-success">可保存</span>
              </div>
            </div>
          `
          }
        `
            : `<div class="small muted" style="margin-top:8px">不保存模板时，本次选择只对这一次评测生效。</div>`
        }
      </div>
      <div class="review-box" style="margin-top:14px">
        ${templateMode ? "" : `<div class="summary-item"><span class="summary-label">评测名称</span><span class="summary-value"><input class="input" style="max-width:290px" value="Codex × DeepSeek · Verified 回归" /></span></div>`}
        <div class="summary-item"><span class="summary-label">数据集</span><span class="summary-value">${esc(datasetInfo.dataset)} · ${esc(datasetInfo.version)}<span class="muted"> · ${datasetInfo.count} 用例</span></span></div>
        <div class="summary-item"><span class="summary-label">执行组合</span><span class="summary-value">Codex CLI × ${selectedAssetSource.name} × DeepSeek</span></div>
        <div class="summary-item"><span class="summary-label">Agent 资产</span><span class="summary-value">${ui.newEval.selectedAssets.length} 项 · ${selectedAssetSource.scanPath}</span></div>
        <div class="summary-item"><span class="summary-label">Agent 版本</span><span class="summary-value mono">${ui.newEval.assetRef} @ ${ui.newEval.assetCommit}</span></div>
        <div class="summary-item"><span class="summary-label">资源池</span><span class="summary-value">Linux Spot Pool</span></div>
        <div class="summary-item"><span class="summary-label">超时策略</span><span class="summary-value">单用例 30 分钟</span></div>
        <div class="summary-item"><span class="summary-label">失败重试</span><span class="summary-value">${attemptRetryState().review}</span></div>
        <div class="summary-item"><span class="summary-label">附加指令</span><span class="summary-value" style="white-space:pre-wrap">${ui.newEval.promptSuffix ? esc(ui.newEval.promptSuffix) : "未设置"}</span></div>
        <div class="summary-item"><span class="summary-label">最大轮次</span><span class="summary-value">${ui.newEval.maxTurns ? `${esc(ui.newEval.maxTurns)} 轮` : "默认 200 轮"}</span></div>
        <div class="summary-item"><span class="summary-label">Agent 超时</span><span class="summary-value">${ui.newEval.agentTimeout ? `${esc(ui.newEval.agentTimeout)} 分钟` : `数据集默认 ${esc(ui.datasetAgentTimeout)} 分钟`}</span></div>
        <div class="summary-item"><span class="summary-label">自进化上报</span><span class="summary-value">${selfEvolutionSummary()}</span></div>
      </div>
      ${
        templateMode
          ? `<div class="banner" style="margin-top:15px">${icon("shield", 15)}<div><strong>保存模板不占用资源池，也不产生模型费用。</strong> 保存时先校验确定性的镜像 digest；资产、容量与凭据仍在启动时实时检查，检查失败会阻止启动并保留模板。</div></div>`
          : `${evalImagePrepCard()}
      <div class="banner warning" style="margin-top:15px">${icon("alert", 15)}<div><strong>这会占用资源池并产生模型费用。</strong> 预计 ¥126–158，实际费用以 token 与机时为准。启动后仍可取消排队和执行中的用例。</div></div>
      <div class="field" style="margin-top:16px"><label>通知</label><select class="select"><option>完成后站内通知</option><option>完成后站内通知 + Webhook</option><option>不通知</option></select></div>`
      }
    `;
  }
  const imagePrep = imagePrepSummary();
  return shell(
    `<div class="page">
      ${pageHeading({
        eyebrow: templateMode ? "New template" : "New evaluation",
        title: templateMode ? "新建评测模板" : "发起评测",
        description: templateMode
          ? "固化数据集、Agent 资产、模型、资源池、执行策略与自进化上报；保存后可在模板列表一键启动。"
          : "组合数据集、Agent 运行时、Git 资产源、模型与资源池，创建可复现的评测任务。",
        actions: `<button class="btn" data-route="/evals">取消</button>`,
      })}
      ${templateMode ? `<div class="banner template-mode-banner" style="margin-bottom:16px">${icon("boxes", 15)}<div><strong>模板模式：只保存配置，不创建评测。</strong> 保存后固定组合出现在模板列表；每次启动都会重新解析资产 Ref 并冻结新的快照。</div></div>` : ""}
      <div class="step-bar">
        ${[
          ["选择数据集", "数据集版本"],
          ["Agent / 资产", "运行时与 Git 源"],
          ["模型 / 资源", "凭据与容量"],
          [templateMode ? "保存模板" : "确认启动", templateMode ? "固定配置" : "费用与策略"],
        ]
          .map(
            ([title, meta], index) => `
              <div class="step ${step === index + 1 ? "active" : step > index + 1 ? "done" : ""}">
                <div class="step-index">${step > index + 1 ? "✓" : index + 1}</div>
                <div><div>${title}</div><div class="small muted">${meta}</div></div>
              </div>
            `,
          )
          .join("")}
      </div>
      <div class="wizard-layout">
        <section class="card wizard-main">
          <div class="card-body">
            ${content}
            <div class="wizard-footer">
              <button class="btn" ${step === 1 ? 'data-route="/evals"' : 'data-action="eval-prev"'}">${step === 1 ? "取消" : icon("arrowLeft", 13) + " 上一步"}</button>
              ${
                step < 4
                  ? `<button class="btn btn-primary" data-action="eval-next">下一步 ${icon("arrowRight", 13)}</button>`
                  : templateMode
                    ? `<button class="btn btn-primary btn-lg" data-action="save-template">${icon("boxes", 14)} 保存模板</button>`
                    : `<div class="row" style="gap:8px">${saveAsTemplate ? `<button class="btn" data-action="save-template">仅保存模板</button>` : ""}${
                        imagePrep.allReady
                          ? `<button class="btn btn-primary btn-lg" data-action="start-eval">${icon("play", 14)} ${saveAsTemplate ? "启动并保存模板" : "启动评测"}</button>`
                          : `<button class="btn btn-primary btn-lg" disabled title="等待 ${imagePrep.total - imagePrep.ready} 个镜像准备完成">${icon("clock", 14)} 等待镜像就绪 (${imagePrep.ready}/${imagePrep.total})</button>`
                      }</div>`
              }
            </div>
          </div>
        </section>
        ${evalSummaryAside(templateMode)}
      </div>
    </div>`,
    "/evals",
  );
}

function evalKeyCases(run) {
  const cases = evalCasesForRun(run);
  const active = cases.filter((item) => item.status === "running").slice(0, 4);
  const failed = cases.filter((item) => ["failed", "timeout"].includes(item.status)).slice(0, 2);
  const keyCases = [...active, ...failed];
  return `
    <section class="card">
      <div class="card-header">
        <div><h2 class="card-title">关键用例</h2><p class="card-subtitle">仅显示正在执行与最近失败，完整 ${run.submitted} 个用例在独立页签分页查看</p></div>
        <div class="card-actions"><button class="btn btn-sm" data-route="/evals/${run.id}?tab=cases">查看全部 ${icon("arrowRight", 13)}</button></div>
      </div>
      <div class="table-wrap"><table class="case-table">
        <thead><tr><th>实例 ID</th><th>状态</th><th>耗时</th><th></th></tr></thead>
        <tbody>
          ${keyCases
            .map(
              (item) => `
                <tr class="clickable" data-route="/trace/${run.id}/${item.id}">
                  <td><div class="table-primary mono">${item.id}</div><div class="table-secondary">${item.repo}</div></td>
                  <td>${statusTag(item.status)}</td>
                  <td>${item.duration}</td>
                  <td>${icon("arrowRight", 14)}</td>
                </tr>
              `,
            )
            .join("")}
        </tbody>
      </table></div>
      <div class="key-case-footer">
        <span><span class="status-dot pulse" style="color:var(--primary)"></span> ${run.runningCases} 个执行中</span>
        <span><span class="status-dot" style="color:var(--danger)"></span> ${run.failed} 个失败 / 超时</span>
        <span class="muted">只展示关键样本，不参与分页</span>
      </div>
    </section>
  `;
}

function evalCaseTable(run) {
  const allCases = evalCasesForRun(run);
  const tokenSummary = tokenSummaryForRun(run);
  const statusLabels = {
    all: "全部",
    resolved: "已解决",
    unresolved: "未解决",
    running: "运行中",
    failed: "失败",
    queued: "排队",
  };
  const matchesStatus = (item) =>
    ui.caseFilter === "all" ||
    (ui.caseFilter === "failed"
      ? ["failed", "timeout"].includes(item.status)
      : item.status === ui.caseFilter);
  const filtered = allCases.filter(
    (item) =>
      matchesStatus(item) &&
      `${item.id} ${item.repo}`.toLowerCase().includes(ui.caseSearch.toLowerCase()),
  );
  const pageCount = Math.max(1, Math.ceil(filtered.length / ui.casePageSize));
  ui.casePage = Math.min(Math.max(1, ui.casePage), pageCount);
  const pageStart = (ui.casePage - 1) * ui.casePageSize;
  const rows = filtered.slice(pageStart, pageStart + ui.casePageSize);
  const countFor = (status) =>
    status === "all"
      ? allCases.length
      : status === "failed"
        ? allCases.filter((item) => ["failed", "timeout"].includes(item.status)).length
        : allCases.filter((item) => item.status === status).length;
  const pageItems = paginationWindow(ui.casePage, pageCount);
  return `
    <section class="card">
      <div class="card-header">
        <div><h2 class="card-title">用例明细</h2><p class="card-subtitle">共 ${allCases.length} 个用例 · 点击任意行进入主 / 子 Agent 会话轨迹</p></div>
        <div class="card-actions">${run.status === "running" ? '<span class="tag tag-success"><span class="status-dot pulse"></span>SSE 实时更新</span>' : '<span class="tag tag-success">最终结果快照</span>'}<button class="btn btn-sm" data-action="export-cases">${icon("download", 13)} 导出 CSV</button></div>
      </div>
      <div class="token-summary-bar">
        <div class="token-summary-primary">
          <div class="token-summary-eyebrow">用例集 TOKEN 总消耗</div>
          <div class="token-summary-total">${formatTokenAmount(tokenSummary.total)}</div>
          <div class="token-summary-split">输入 ${formatTokenAmount(tokenSummary.input)} · 输出 ${formatTokenAmount(tokenSummary.output)}</div>
        </div>
        <div class="token-summary-stat"><span>平均 / 用例</span><strong>${formatTokenAmount(tokenSummary.average)}</strong><small>覆盖 ${tokenSummary.coverage} 个用例</small></div>
        <div class="token-summary-stat"><span>累计成本</span><strong>${tokenSummary.cost}</strong><small>模型 + 算力</small></div>
        <div class="token-summary-stat"><span>平均成本 / 用例</span><strong>${tokenSummary.averageCost}</strong><small>按有用例数据的用例</small></div>
      </div>
      <div class="filter-bar">
        <div class="segmented">
          ${Object.entries(statusLabels)
            .map(([value, label]) => `<button class="segment ${ui.caseFilter === value ? "active" : ""}" data-action="case-filter" data-value="${value}">${label} <span class="segment-count">${countFor(value)}</span></button>`)
            .join("")}
        </div>
        <div class="input-with-icon" style="margin-left:auto"><span>${icon("search", 14)}</span><input class="input" id="case-search" value="${esc(ui.caseSearch)}" style="width:230px" placeholder="搜索实例 ID 或仓库" /></div>
      </div>
      ${rows.length ? `<div class="table-wrap"><table class="case-table">
        <thead><tr><th>实例 ID</th><th>主 Agent session id</th><th>仓库</th><th>难度</th><th>状态</th><th>评分</th><th>耗时</th><th>Token</th><th>轨迹</th></tr></thead>
        <tbody>${rows.map((item) => `<tr class="clickable" data-route="/trace/${run.id}/${item.id}">
          <td><div class="table-primary mono">${item.id}</div><div class="table-secondary">attempt 1</div></td>
          <td>${item.session ? `<span class="session-cell"><span class="mono table-session" title="${esc(item.session)}">${shortSessionId(item.session)}</span><button type="button" class="icon-button session-copy-button" data-copy-session="${esc(item.session)}" title="复制完整 session id" aria-label="复制完整 session id">${icon("copy", 12)}</button></span>` : `<span class="muted">—</span>`}</td>
          <td>${item.repo}</td><td><span class="tag tag-neutral">${item.difficulty}</span></td><td>${statusTag(item.status)}</td>
          <td><strong>${item.score}</strong></td><td>${item.duration}</td><td>${item.tokens}</td>
          <td><span class="row" style="color:var(--primary)">${icon("list", 13)} 查看 ${icon("arrowRight", 12)}</span></td>
        </tr>`).join("")}</tbody>
      </table></div>` : `<div class="table-empty"><div class="empty-mark">${icon("filter", 20)}</div><strong>当前筛选下没有用例</strong><div class="small muted">调整状态或搜索条件后再试。</div></div>`}
      <div class="table-pagination">
        <div class="row small muted">
          <span>显示 ${filtered.length ? pageStart + 1 : 0}–${Math.min(pageStart + ui.casePageSize, filtered.length)} / ${filtered.length}</span>
          <span>·</span>
          <span>共 ${pageCount} 页</span>
          <label class="row" style="gap:6px">每页
            <select class="select table-page-size" id="case-page-size">
              ${[20, 50, 100].map((size) => `<option value="${size}" ${ui.casePageSize === size ? "selected" : ""}>${size}</option>`).join("")}
            </select>
          </label>
        </div>
        <div class="pagination-buttons">
          <button class="page-button" data-action="case-page" data-page="${ui.casePage - 1}" ${ui.casePage === 1 ? "disabled" : ""} aria-label="上一页">${icon("arrowLeft", 13)}</button>
          ${pageItems.map((page) => page === null ? '<span class="pagination-ellipsis">…</span>' : `<button class="page-button ${ui.casePage === page ? "active" : ""}" data-action="case-page" data-page="${page}">${page}</button>`).join("")}
          <button class="page-button" data-action="case-page" data-page="${ui.casePage + 1}" ${ui.casePage === pageCount ? "disabled" : ""} aria-label="下一页">${icon("arrowRight", 13)}</button>
        </div>
      </div>
    </section>
  `;
}

function evalOverview(run) {
  const summary = runStatusSummary(run);
  const isRunning = run.status === "running";
  const completionLabel = isRunning ? "预计 42 分钟后完成" : "结果已固化";
  return `
    <div class="grid grid-4">
      ${metricCard("已完成用例", `${summary.completed} / ${summary.submitted}`, `<span>${isRunning ? "实时心跳更新" : "全部状态已结算"}</span>`, "check", "success")}
      ${metricCard("已解决", String(summary.resolved), `<span>完成用例中的解决率 ${summary.stageRate.toFixed(1)}%</span>`, "sparkles", "violet")}
      ${metricCard("执行中", String(summary.running), `<span>${summary.running} 个 Runner 占用</span>`, "cpu")}
      ${metricCard("失败 / 超时", String(summary.failed), `<span>${isRunning ? "按策略自动重试" : "结果已归类"}</span>`, "alert", "warning")}
    </div>
    <section class="card section-gap">
      <div class="eval-hero">
        <div>
          <div class="row-between"><div><div class="eyebrow">${isRunning ? "Live progress" : "Final progress"}</div><h2 class="card-title">${summary.completed} / ${summary.submitted} 个用例已结束</h2></div>${isRunning ? '<span class="live-indicator"><span class="status-dot pulse"></span>实时连接 · 3 秒前同步</span>' : '<span class="tag tag-success">最终结果快照</span>'}</div>
          <div class="progress-number"><strong>${summary.progress}%</strong><span>${completionLabel}</span></div>
          ${statusProgressBar(summary)}
          <div class="progress-legend">
            <span class="legend-item"><span class="legend-swatch success"></span>已解决 ${summary.resolved}</span>
            <span class="legend-item"><span class="legend-swatch neutral"></span>未解决 ${summary.unresolved}</span>
            <span class="legend-item"><span class="legend-swatch running"></span>运行中 ${summary.running}</span>
            <span class="legend-item"><span class="legend-swatch danger"></span>失败 / 超时 ${summary.failed}</span>
            <span class="legend-item"><span class="legend-swatch queued"></span>排队 ${summary.queued}</span>
          </div>
          ${summary.failed ? `<div class="banner warning" style="margin-top:18px">${icon("alert", 15)}<div><strong>${summary.failed} 个用例失败 / 超时。</strong> 调度器已按失败类型执行重试与归类，可在“用例明细”中筛选失败用例查看详情。</div></div>` : `<div class="banner success" style="margin-top:18px">${icon("check", 15)}<div><strong>全部用例执行完成。</strong> 没有失败或超时用例。</div></div>`}
        </div>
        <div class="run-context">
          <div class="context-item"><div class="context-label">Agent</div><div class="context-value">${run.agent} ${run.agentVersion}</div></div>
          <div class="context-item"><div class="context-label">模型</div><div class="context-value">${run.model}</div></div>
          <div class="context-item"><div class="context-label">资源池</div><div class="context-value">${run.pool}</div></div>
          <div class="context-item"><div class="context-label">并发</div><div class="context-value">${summary.running} / 12 Runner</div></div>
          <div class="context-item"><div class="context-label">已用成本</div><div class="context-value">${run.cost}</div></div>
          <div class="context-item"><div class="context-label">启动时间</div><div class="context-value">${run.started}</div></div>
        </div>
      </div>
    </section>
    <div class="grid dashboard-grid section-gap">
      ${evalKeyCases(run)}
      <section class="card">
        <div class="card-header"><div><h2 class="card-title">实时事件</h2><p class="card-subtitle">来自 Runner 回调与调度器</p></div><span class="live-indicator"><span class="status-dot pulse"></span>Live</span></div>
        <div class="card-body timeline">
          <div class="timeline-item"><span class="timeline-dot"></span><div><div class="timeline-copy"><strong>astropy__astropy-12907</strong> 开始执行</div><div class="small muted">Linux runner-07 · 6 秒前</div></div><span class="timeline-time">14:48</span></div>
          <div class="timeline-item"><span class="timeline-dot success"></span><div><div class="timeline-copy"><strong>django__django-11019</strong> 评分完成，已解决</div><div class="small muted">score=1.0 · 8m 42s</div></div><span class="timeline-time">14:47</span></div>
          <div class="timeline-item"><span class="timeline-dot danger"></span><div><div class="timeline-copy"><strong>matplotlib__matplotlib-22871</strong> 判定失败</div><div class="small muted">2 个应通过测试未通过</div></div><span class="timeline-time">14:45</span></div>
          <div class="timeline-item"><span class="timeline-dot"></span><div><div class="timeline-copy">分片 <span class="inline-code">shard-03</span> 派发成功</div><div class="small muted">GitHub Actions · 128 个用例</div></div><span class="timeline-time">14:43</span></div>
          <div class="timeline-item"><span class="timeline-dot success"></span><div><div class="timeline-copy">调度器完成容量分配</div><div class="small muted">9 个 Runner · 并发组已锁定</div></div><span class="timeline-time">14:18</span></div>
        </div>
      </section>
    </div>
  `;
}

function evalResults(run) {
  const summary = runStatusSummary(run);
  const rate = (run.status === "running" ? summary.stageRate : summary.overallRate).toFixed(1);
  const trendWeights = [18, 24, 27, 30, 31, 33, 34, 34];
  const allocate = (total, weights = trendWeights) => {
    if (!total) return weights.map(() => 0);
    const weightTotal = weights.reduce((sum, value) => sum + value, 0);
    const raw = weights.map((weight) => (total * weight) / weightTotal);
    const values = raw.map(Math.floor);
    let remainder = total - values.reduce((sum, value) => sum + value, 0);
    raw
      .map((value, index) => ({ index, fraction: value - Math.floor(value) }))
      .sort((a, b) => b.fraction - a.fraction)
      .slice(0, remainder)
      .forEach(({ index }) => values[index]++);
    return values;
  };
  const difficultyNames = ["Easy", "Medium", "Hard"];
  const difficultyWeights = {
    resolved: [0.49, 0.4, 0.11],
    unresolved: [0.154, 0.4, 0.446],
    failed: [0.14, 0.43, 0.43],
    running: [0.11, 0.33, 0.56],
    queued: [0.015, 0.208, 0.777],
  };
  const difficultyAllocation = Object.fromEntries(
    Object.entries(difficultyWeights).map(([status, weights]) => [
      status,
      allocate(summary[status], weights),
    ]),
  );
  const difficultyStats = difficultyNames.map((name, index) => {
    const stats = {
      resolved: difficultyAllocation.resolved[index],
      unresolved: difficultyAllocation.unresolved[index],
      failed: difficultyAllocation.failed[index],
      running: difficultyAllocation.running[index],
      queued: difficultyAllocation.queued[index],
    };
    stats.submitted = Object.values(stats).reduce((sum, value) => sum + value, 0);
    const completed = stats.resolved + stats.unresolved + stats.failed;
    stats.rate = completed ? (stats.resolved / completed) * 100 : 0;
    return { name, ...stats, completed };
  });
  const completedTrend = allocate(summary.completed);
  const resolvedTrend = allocate(summary.resolved);
  const failedTrend = allocate(summary.failed);
  const trend = trendWeights.map((_, index) => {
    const startMinutes = 14 * 60 + 30 + index * 15;
    const endMinutes = startMinutes + 15;
    const formatTime = (minutes) => `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
    return {
      start: formatTime(startMinutes),
      end: formatTime(endMinutes),
      completed: completedTrend[index],
      resolved: resolvedTrend[index],
      failed: failedTrend[index],
      duration: `${9 + index}m ${String((index * 17) % 60).padStart(2, "0")}s`,
    };
  });
  const maxTrendCompleted = Math.max(...trend.map((point) => point.completed), 1);
  return `
    ${run.status === "running" ? `<div class="banner warning" style="margin-bottom:16px">${icon("alert", 16)}<div><strong>结果尚在聚合中。</strong> 当前展示已完成 ${run.completed} 个用例的快照；最终指标将在全部用例结束后固化。</div></div>` : ""}
    <div class="grid grid-4">
      ${metricCard(run.status === "running" ? "阶段解决率" : "解决率", `${rate}%`, `<span>${summary.resolved} / ${run.status === "running" ? summary.completed : summary.submitted}</span><span>${run.status === "running" ? "已完成用例" : "全部用例"}</span>`, "sparkles", "violet")}
      ${metricCard("已解决", String(summary.resolved), `<span>共 ${summary.completed} 个已完成</span>`, "check", "success")}
      ${metricCard("平均 Token", "476.2k", "<span>输入 418k · 输出 58k</span>", "cpu")}
      ${metricCard("平均成本", "¥0.32", "<span>模型 ¥0.27 · 算力 ¥0.05</span>", "database", "warning")}
    </div>
    <div class="result-layout section-gap">
      <section class="card chart-card">
        <div class="row-between"><div><h2 class="card-title">用例结果分布</h2><p class="card-subtitle">按数据集注册的评分口径统计</p></div><span class="tag tag-primary">指标快照 v1</span></div>
        ${statusProgressBar(summary, "distribution")}
        <div class="progress-legend"><span class="legend-item"><span class="legend-swatch success"></span>已解决 ${summary.resolved}</span><span class="legend-item"><span class="legend-swatch neutral"></span>未解决 ${summary.unresolved}</span><span class="legend-item"><span class="legend-swatch running"></span>运行中 ${summary.running}</span><span class="legend-item"><span class="legend-swatch danger"></span>失败 / 超时 ${summary.failed}</span><span class="legend-item"><span class="legend-swatch queued"></span>排队 ${summary.queued}</span></div>
        <div class="row-between section-gap"><div><h3 class="card-title">按难度</h3><p class="card-subtitle">分段颜色与上方用例结果分布一致</p></div><span class="small muted">已完成用例</span></div>
        <div class="stack" style="margin-top:15px">
          ${difficultyStats
            .map(
              (item) => `<div class="difficulty-row">
                <div class="row-between small"><strong>${item.name}</strong><span>${item.rate.toFixed(1)}% 解决率 · ${item.completed}/${item.submitted} 已完成</span></div>
                ${statusProgressBar(item, "status-progress difficulty-stack")}
              </div>`,
            )
            .join("")}
        </div>
        <div class="section-gap">
          <div class="row-between"><div><h3 class="card-title">完成趋势</h3><p class="card-subtitle">柱高表示该时间区间内完成的用例数</p></div><span class="tag tag-success">稳定</span></div>
          <div class="trend-meta"><span>日期 2026-11-08</span><span>启动 ${run.started}</span><span>区间 ${trend[0].start}–${trend[trend.length - 1].end}</span></div>
          <div class="trend-bars">
            ${trend
              .map(
                (point) => `
                  <div class="trend-bar-wrap" tabindex="0" aria-label="${point.start} 至 ${point.end}，完成 ${point.completed}，解决 ${point.resolved}，失败 ${point.failed}">
                    <div class="trend-tooltip">
                      <strong>2026-11-08 ${point.start}–${point.end}</strong>
                      <span>完成用例 <b>${point.completed}</b></span>
                      <span>已解决 <b>${point.resolved}</b></span>
                      <span>失败 / 超时 <b>${point.failed}</b></span>
                      <span>平均耗时 <b>${point.duration}</b></span>
                    </div>
                    <span class="mini-bar" style="height:${Math.max(12, (point.completed / maxTrendCompleted) * 100)}%"></span>
                    <span class="trend-tick">${point.start}</span>
                  </div>
                `,
              )
              .join("")}
          </div>
        </div>
      </section>
      <aside class="stack">
        <section class="card chart-card">
          <div class="row-between"><div><h3 class="card-title">质量摘要</h3><p class="card-subtitle">相对同配置基线</p></div></div>
          <div class="score-ring" style="--score:${rate}%"><div class="score-ring-content"><div class="score-ring-value">${rate}%</div><div class="score-ring-label">解决率</div></div></div>
          <div class="summary-list" style="margin-top:13px">
            <div class="summary-item"><span class="summary-label">同配置基线</span><span class="summary-value">36.6%</span></div>
            <div class="summary-item"><span class="summary-label">提升</span><span class="summary-value" style="color:var(--success)">+2.1 pp</span></div>
            <div class="summary-item"><span class="summary-label">失败 / 超时用例</span><span class="summary-value">${summary.failed}</span></div>
          </div>
        </section>
        <section class="card">
          <div class="card-header"><div><h2 class="card-title">需要关注</h2><p class="card-subtitle">按影响排序</p></div></div>
          <div class="card-body stack">
            <div class="row-between"><span class="small">依赖安装超时</span><span class="tag tag-danger">2 用例</span></div>
            <div class="row-between"><span class="small">测试未通过</span><span class="tag tag-warning">5 用例</span></div>
            <div class="row-between"><span class="small">轨迹解析异常</span><span class="tag tag-warning">1 用例</span></div>
            <button class="btn btn-sm" data-action="case-filter-failed">查看失败用例</button>
          </div>
        </section>
      </aside>
    </div>
    <section class="card section-gap case-summary-card">
      <div>
        <div class="eyebrow">Case-level analysis</div>
        <h2 class="card-title">逐用例明细已移至独立页签</h2>
        <p class="card-subtitle" style="margin-top:5px">共 ${run.submitted} 个用例，按状态筛选并使用服务端分页，避免结果页被数百行表格拉长。</p>
      </div>
      <div class="row">
        <span class="tag tag-success">已解决 ${run.resolved}</span>
        <span class="tag tag-warning">未解决 ${Math.max(0, run.completed - run.resolved - run.failed)}</span>
        <span class="tag tag-danger">失败 / 超时 ${run.failed}</span>
        <button class="btn btn-primary btn-sm" data-route="/evals/${run.id}?tab=cases">打开用例明细 ${icon("arrowRight", 13)}</button>
      </div>
    </section>
  `;
}

function evalConfig(run) {
  const sourceTemplate = evalSourceTemplate(run);
  return `
    <div class="grid grid-2">
      <section class="card">
        <div class="card-header"><div><h2 class="card-title">执行组合</h2><p class="card-subtitle">创建后固化为评测快照</p></div></div>
        <div class="card-body summary-list">
          ${sourceTemplate ? `<div class="summary-item"><span class="summary-label">来源模板</span><span class="summary-value"><button class="link-button" data-action="template-detail" data-template="${sourceTemplate.id}">${esc(sourceTemplate.name)}</button><br /><span class="muted">一键启动 · 固定配置未覆盖</span></span></div>` : ""}
          <div class="summary-item"><span class="summary-label">数据集</span><span class="summary-value">${run.dataset} · ${run.datasetVersion}</span></div>
          <div class="summary-item"><span class="summary-label">Agent 运行时</span><span class="summary-value">${run.agent} ${run.agentVersion}</span></div>
          <div class="summary-item"><span class="summary-label">Agent 资产</span><span class="summary-value">Superpowers @ main · 3 项</span></div>
          <div class="summary-item"><span class="summary-label">模型</span><span class="summary-value">${run.model}</span></div>
          <div class="summary-item"><span class="summary-label">模型凭据</span><span class="summary-value">短期凭据 · 已过期销毁</span></div>
          <div class="summary-item"><span class="summary-label">资源池</span><span class="summary-value">${run.pool}</span></div>
        </div>
      </section>
      <section class="card">
        <div class="card-header"><div><h2 class="card-title">执行策略</h2><p class="card-subtitle">超时、重试与容量</p></div></div>
        <div class="card-body summary-list">
          <div class="summary-item"><span class="summary-label">单用例超时</span><span class="summary-value">30 分钟</span></div>
          <div class="summary-item"><span class="summary-label">失败重试</span><span class="summary-value">1 次</span></div>
          <div class="summary-item"><span class="summary-label">分片大小</span><span class="summary-value">128 用例 / 次 dispatch</span></div>
          <div class="summary-item"><span class="summary-label">最大并发</span><span class="summary-value">12 Runner</span></div>
          <div class="summary-item"><span class="summary-label">沙箱</span><span class="summary-value">Docker · 只读根文件系统</span></div>
          <div class="summary-item"><span class="summary-label">网络</span><span class="summary-value">模型端点白名单</span></div>
        </div>
      </section>
    </div>
  `;
}

function evalEvents(run) {
  return `
    <section class="card">
      <div class="card-header"><div><h2 class="card-title">评测事件日志</h2><p class="card-subtitle">用于排查调度、超时和轨迹导入问题</p></div><button class="btn btn-sm">${icon("download", 13)} 导出日志</button></div>
      <div class="table-wrap"><table>
        <thead><tr><th>时间</th><th>类型</th><th>事件</th><th>关联对象</th><th>耗时</th></tr></thead>
        <tbody>
          <tr><td>14:48:22</td><td><span class="tag tag-primary">progress</span></td><td>Runner 心跳 · shard-03 完成 8 个用例</td><td class="mono">astropy__astropy-12907</td><td>184ms</td></tr>
          <tr><td>14:47:51</td><td><span class="tag tag-success">score</span></td><td>解析评分报告并写入指标快照</td><td class="mono">django__django-11019</td><td>92ms</td></tr>
          <tr><td>14:47:03</td><td><span class="tag tag-warning">trace</span></td><td>轨迹字段降级解析 · 使用原始消息</td><td class="mono">matplotlib__matplotlib-22871</td><td>1.2s</td></tr>
          <tr><td>14:43:10</td><td><span class="tag tag-primary">dispatch</span></td><td>repository_dispatch 完成 · 128 个用例</td><td class="mono">shard-03</td><td>486ms</td></tr>
          <tr><td>14:18:02</td><td><span class="tag tag-success">run</span></td><td>评测启动 · 创建 ${run.submitted} 个用例记录</td><td class="mono">${run.id}</td><td>2.4s</td></tr>
        </tbody>
      </table></div>
    </section>
  `;
}

function filteredTemplates() {
  const query = ui.templateSearch.trim().toLowerCase();
  return ui.templates.filter((template) => {
    if (ui.templateStatus === "enabled" && !template.enabled) return false;
    if (ui.templateStatus === "disabled" && template.enabled) return false;
    if (!query) return true;
    return [
      template.name,
      template.description,
      template.dataset,
      template.datasetVersion,
      template.agent,
      template.model,
      template.provider,
      template.pool,
      template.assetSourceName,
      template.createdBy,
    ]
      .join(" ")
      .toLowerCase()
      .includes(query);
  });
}

function evalTemplatesPage() {
  const filtered = filteredTemplates();
  const total = filtered.length;
  const pageCount = Math.max(1, Math.ceil(total / ui.templatePageSize));
  ui.templatePage = Math.min(Math.max(1, ui.templatePage), pageCount);
  const start = (ui.templatePage - 1) * ui.templatePageSize;
  const rows = filtered.slice(start, start + ui.templatePageSize);
  const pageItems = paginationWindow(ui.templatePage, pageCount);
  const hasFilters = Boolean(ui.templateSearch.trim()) || ui.templateStatus !== "all";
  return shell(
    `<div class="page">
      ${pageHeading({
        eyebrow: "Evaluation templates",
        title: "评测模板",
        description: "按名称、数据集、Agent 或模型搜索固定组合；列表分页读取，任意模板都可一键启动。",
        actions: `<button class="btn btn-primary" data-action="new-template">${icon("plus", 14)} 新建模板</button>`,
      })}
      <section class="card template-list-card">
        <div class="template-toolbar">
          <div class="input-with-icon"><span>${icon("search", 14)}</span><input class="input" id="template-search" style="width:340px" value="${esc(ui.templateSearch)}" placeholder="搜索模板、数据集、Agent 或模型" /></div>
          <select class="select" id="template-status-filter" style="width:150px">
            <option value="all" ${ui.templateStatus === "all" ? "selected" : ""}>状态：全部</option>
            <option value="enabled" ${ui.templateStatus === "enabled" ? "selected" : ""}>状态：启用</option>
            <option value="disabled" ${ui.templateStatus === "disabled" ? "selected" : ""}>状态：停用</option>
          </select>
          ${hasFilters ? `<button class="btn btn-sm" data-action="template-clear-filters">清除筛选</button>` : ""}
          <span class="small muted" style="margin-left:auto">共 ${ui.templates.length} 个模板 · 匹配 ${total} 个</span>
        </div>
        ${
          rows.length
            ? `<div class="table-wrap"><table class="template-list-table">
                <thead><tr><th>模板</th><th>固定组合</th><th>状态</th><th>最近启动</th><th>累计启动</th><th>费用估算</th><th>更新</th><th>操作</th></tr></thead>
                <tbody>${rows.map(templateListRow).join("")}</tbody>
              </table></div>`
            : `<div class="table-empty"><div class="empty-mark">${icon("search", 20)}</div><strong>没有匹配的评测模板</strong><div class="small muted">调整搜索词或状态筛选，或清空条件查看全部模板。</div><button class="btn btn-primary btn-sm" style="margin-top:14px" data-action="template-clear-filters">清除筛选</button></div>`
        }
        <div class="table-pagination template-list-pagination">
          <div class="row small muted">
            <span>显示 ${total ? start + 1 : 0}–${Math.min(start + ui.templatePageSize, total)} / ${total}</span>
            <span>·</span><span>共 ${pageCount} 页</span>
            <label class="row" style="gap:6px">每页
              <select class="select table-page-size" id="template-page-size">
                ${[10, 20, 50].map((size) => `<option value="${size}" ${ui.templatePageSize === size ? "selected" : ""}>${size}</option>`).join("")}
              </select>
            </label>
          </div>
          <div class="pagination-buttons">
            <button class="page-button" data-action="template-page" data-page="${ui.templatePage - 1}" ${ui.templatePage === 1 ? "disabled" : ""}>${icon("arrowLeft", 12)}</button>
            ${pageItems.map((page) => page === null ? '<span class="pagination-ellipsis">…</span>' : `<button class="page-button ${ui.templatePage === page ? "active" : ""}" data-action="template-page" data-page="${page}">${page}</button>`).join("")}
            <button class="page-button" data-action="template-page" data-page="${ui.templatePage + 1}" ${ui.templatePage === pageCount ? "disabled" : ""}>${icon("arrowRight", 12)}</button>
          </div>
        </div>
      </section>
    </div>`,
    "/evals/templates",
  );
}


function evalTemplateDetailPage(id) {
  const template = evalTemplateById(id);
  const recentRuns = template.recentRuns || [];
  const digestBlockers = templateDigestBlockers(template);
  const images = templateImageDigests(template);
  return shell(
    `<div class="page">
      <div class="row small muted" style="margin-bottom:14px"><button class="btn btn-ghost btn-sm" data-route="/evals/templates">${icon("arrowLeft", 13)} 返回模板列表</button></div>
      ${pageHeading({
        eyebrow: `Template · ${template.id}`,
        title: `<span class="eval-title-row">${esc(template.name)} ${templateStatusTag(template)}${templateDependencyTag(template)}</span>`,
        description: `${esc(template.dataset)} ${esc(template.datasetVersion)} · ${esc(template.agent)} · ${esc(template.model)} · ${esc(template.pool)}`,
        actions: `<button class="btn" data-action="template-history" data-template="${template.id}">${icon("clock", 14)} 启动历史</button><button class="btn" data-action="template-api" data-template="${template.id}">${icon("link", 14)} 接口</button><button class="btn btn-primary" data-action="template-launch" data-template="${template.id}">${icon("play", 14)} 一键启动</button>`,
      })}
      ${
        digestBlockers.length
          ? `<div class="banner danger detail-dependency-banner">${icon("alert", 15)}<div><strong>该模板当前无法启动：${digestBlockers.map((blocker) => esc(blocker.title)).join("、")}。</strong><ul class="detail-blocker-list">${digestBlockers.map((blocker) => `<li><strong>${esc(blocker.title)}</strong>：${esc(blocker.fix)}</li>`).join("")}</ul></div></div>`
          : ""
      }
      <div class="template-detail-layout">
        <div class="stack">
          <section class="card">
            <div class="card-header"><div><h2 class="card-title">固定配置</h2><p class="card-subtitle">启动时不再询问；引用失效会阻止启动</p></div><span class="tag tag-primary">已固化</span></div>
            <div class="card-body summary-list">
              <div class="summary-item"><span class="summary-label">数据集</span><span class="summary-value">${esc(template.dataset)} · ${esc(template.datasetVersion)}<br /><span class="muted">${template.datasetCount} 个用例 · 解决率</span></span></div>
              <div class="summary-item"><span class="summary-label">镜像依赖</span><span class="summary-value ${digestBlockers.length ? "text-danger" : ""}">${digestBlockers.length ? `${digestBlockers.length} 项 digest 缺失` : "执行 / 评分镜像已就绪"}<br /><span class="muted">${esc(images.digestSource)}</span></span></div>
              <div class="summary-item"><span class="summary-label">Agent 运行时</span><span class="summary-value">${esc(template.agent)} ${esc(template.agentVersion)}</span></div>
              <div class="summary-item"><span class="summary-label">Agent 资产</span><span class="summary-value">${esc(template.assetSourceName)}<br /><span class="muted mono">${esc(template.assetMeta)}</span></span></div>
              <div class="summary-item"><span class="summary-label">模型</span><span class="summary-value">${esc(template.provider)} · ${esc(template.model)}<br /><span class="muted">${esc(template.credential)}</span></span></div>
              <div class="summary-item"><span class="summary-label">资源池</span><span class="summary-value">${esc(template.pool)}<br /><span class="muted">${esc(template.poolMeta)}</span></span></div>
              <div class="summary-item"><span class="summary-label">自进化上报</span><span class="summary-value">${esc(templateSelfEvolutionSummary(template))}<br /><span class="muted">${templateSelfEvolution(template).enabled ? "未通过用例在终态上报；令牌加密保存，不回显" : "未启用：评测行为与现状一致"}</span></span></div>
            </div>
          </section>
          <section class="card">
            <div class="card-header"><div><h2 class="card-title">执行策略</h2><p class="card-subtitle">与固定配置一起冻结到每次启动的快照</p></div></div>
            <div class="card-body summary-list">
              <div class="summary-item"><span class="summary-label">用例范围</span><span class="summary-value">${esc(template.caseSelection)}</span></div>
              <div class="summary-item"><span class="summary-label">最大并发</span><span class="summary-value">${template.concurrency} Runner</span></div>
              <div class="summary-item"><span class="summary-label">单用例超时</span><span class="summary-value">${esc(template.timeout)}</span></div>
              <div class="summary-item"><span class="summary-label">失败重试</span><span class="summary-value">${esc(template.retries)}</span></div>
              <div class="summary-item"><span class="summary-label">最大轮次</span><span class="summary-value">${esc(template.maxTurns)}</span></div>
              <div class="summary-item"><span class="summary-label">Agent 超时</span><span class="summary-value">${esc(template.agentTimeout)}</span></div>
              <div class="summary-item"><span class="summary-label">附加指令</span><span class="summary-value" style="white-space:pre-wrap">${template.promptSuffix ? esc(template.promptSuffix) : "未设置"}</span></div>
            </div>
          </section>
          <section class="card">
            <div class="card-header"><div><h2 class="card-title">最近运行</h2><p class="card-subtitle">每次启动创建独立评测，模板编辑不回溯修改</p></div><div class="row" style="gap:6px"><button class="btn btn-sm" data-action="template-history" data-template="${template.id}">${icon("clock", 13)} 全部历史</button><button class="btn btn-sm" data-action="template-launch" data-template="${template.id}">${icon("play", 13)} 再启动一次</button></div></div>
            ${
              recentRuns.length
                ? `<div class="table-wrap"><table>
              <thead><tr><th>运行</th><th>状态</th><th>结果</th><th>启动</th><th>耗时</th><th></th></tr></thead>
              <tbody>
                ${recentRuns
                  .map(
                    (run) => `
                      <tr class="clickable" data-route="/evals/${run.id}">
                        <td><div class="table-primary mono">${run.id}</div><div class="table-secondary">${esc(template.name)}</div></td>
                        <td>${statusTag(run.status)}</td>
                        <td>${esc(run.result)}</td>
                        <td>${esc(run.at)}</td>
                        <td>${esc(run.duration)}</td>
                        <td><button class="btn btn-sm" data-route="/evals/${run.id}">打开 ${icon("arrowRight", 12)}</button></td>
                      </tr>
                    `,
                  )
                  .join("")}
              </tbody>
            </table></div>`
                : `<div class="table-empty"><div class="empty-mark">${icon("play", 20)}</div><strong>还没有启动记录</strong><div class="small muted">修正上面的依赖后从该模板启动，运行会按时间倒序出现在这里。</div></div>`
            }
          </section>
        </div>
        <aside class="stack">
          <section class="card">
            <div class="card-header"><div><h2 class="card-title">启动概览</h2><p class="card-subtitle">模板复用与最近状态</p></div></div>
            <div class="card-body summary-list">
              <div class="summary-item"><span class="summary-label">累计启动</span><span class="summary-value">${template.launches} 次</span></div>
              <div class="summary-item"><span class="summary-label">最近一次</span><span class="summary-value">${esc(template.lastRun.at)}<br /><span class="muted">${templateLastRunTag(template.lastRun)}</span></span></div>
              <div class="summary-item"><span class="summary-label">创建人</span><span class="summary-value">${esc(template.createdBy)}</span></div>
              <div class="summary-item"><span class="summary-label">最近更新</span><span class="summary-value">${esc(template.updated)}</span></div>
            </div>
          </section>
          <section class="card">
            <div class="card-header"><div><h2 class="card-title">接口</h2><p class="card-subtitle">列表查询与三个执行接口</p></div><span class="tag tag-neutral">3 + 列表</span></div>
            <div class="card-body api-mini-list">
              <div class="api-mini"><span class="api-method get">GET</span><code>/eval-templates?q=&amp;status=&amp;limit=&amp;offset=</code></div>
              <div class="api-mini"><span class="api-method post">POST</span><code>/eval-templates/${template.id}/launch</code></div>
              <div class="api-mini"><span class="api-method get">GET</span><code>/eval-runs/{run_id}/status</code></div>
              <div class="api-mini"><span class="api-method get">GET</span><code>/eval-runs/{run_id}/results</code></div>
              <button class="btn btn-sm" style="margin-top:10px" data-action="template-api" data-template="${template.id}">查看 curl 示例 ${icon("arrowRight", 12)}</button>
            </div>
          </section>
          <section class="card">
            <div class="card-header"><div><h2 class="card-title">边界</h2><p class="card-subtitle">一键启动不改变执行链路</p></div></div>
            <div class="card-body small muted">
              控制台一键启动不能覆盖固定字段；机器触发（服务令牌，eval:launch）可携带 asset_override 把评测钉在指定候选 commit。模板停用或引用被删除时返回明确错误；每次启动都重新解析资产 Ref 并冻结新的不可变快照，已启动的评测不受后续编辑影响。
            </div>
          </section>
        </aside>
      </div>
    </div>`,
    "/evals",
  );
}


function evalDetailPage(id) {
  const run = mock.evalRuns.find((item) => item.id === id) || templateHistoryRunById(id) || mock.evalRuns[0];
  const route = currentRoute();
  const tab = route.query.get("tab") || "overview";
  const fromTemplate = route.query.get("fromTemplate");
  const sourceTemplate = evalSourceTemplate(run) || (fromTemplate ? evalTemplateById(fromTemplate) : null);
  let content = evalOverview(run);
  if (tab === "cases") content = evalCaseTable(run);
  if (tab === "results") content = evalResults(run);
  if (tab === "config") content = evalConfig(run);
  if (tab === "events") content = evalEvents(run);
  return shell(
    `<div class="page">
      <div class="row small muted" style="margin-bottom:14px"><button class="btn btn-ghost btn-sm" data-route="/evals">${icon("arrowLeft", 13)} 返回评测任务</button></div>
      ${pageHeading({
        eyebrow: `${run.id} · ${run.datasetVersion}`,
        title: `<span class="eval-title-row">${run.name} ${statusTag(run.status)}</span>`,
        description: `${run.agent} ${run.agentVersion} · ${run.model} · ${run.pool}`,
        actions:
          run.status === "running"
            ? `<button class="btn" data-action="retry-failed">${icon("refresh", 14)} 重试失败用例</button><button class="btn btn-danger" data-action="cancel-eval">${icon("x", 14)} 取消评测</button>`
            : `<button class="btn" data-action="compare-run">${icon("sparkles", 14)} 对比基线</button><button class="btn btn-primary" data-action="rerun-eval">${icon("refresh", 14)} 重新评测</button>`,
      })}
      ${sourceTemplate ? `<div class="banner success template-source-banner">${icon("boxes", 15)}<div><strong>由评测模板「${esc(sourceTemplate.name)}」启动。</strong> 固定配置与资产快照在启动时冻结；需要调整请先编辑模板或发起自定义评测。</div><button class="btn btn-sm" data-action="template-detail" data-template="${sourceTemplate.id}">查看模板</button></div>` : ""}
      <section class="card" style="margin-bottom:16px">
        <div class="tabs" style="padding:0 12px">
          <button class="tab ${tab === "overview" ? "active" : ""}" data-route="/evals/${run.id}">实时进展</button>
          <button class="tab ${tab === "cases" ? "active" : ""}" data-route="/evals/${run.id}?tab=cases">用例明细 <span class="tab-count">${run.submitted}</span></button>
          <button class="tab ${tab === "results" ? "active" : ""}" data-route="/evals/${run.id}?tab=results">结果分析</button>
          <button class="tab ${tab === "config" ? "active" : ""}" data-route="/evals/${run.id}?tab=config">评测配置</button>
          <button class="tab ${tab === "events" ? "active" : ""}" data-route="/evals/${run.id}?tab=events">事件日志</button>
        </div>
      </section>
      ${content}
    </div>`,
    "/evals",
  );
}

function tracePage(runId, caseId) {
  const caseInfo = mock.cases.find((item) => item.id === caseId) || {
    id: caseId,
    repo: caseId.split("__")[0] || "repository",
    difficulty: "medium",
    score: "0.0",
    duration: "8m 42s",
  };
  const spans = [
    { id: "span-root", name: "invoke_agent codex", kind: "AGENT", type: "agent", left: 0, width: 100, duration: "8m 42s" },
    { id: "span-plan", name: "chat deepseek-v4.1-flash · planning", kind: "LLM", type: "llm", left: 2, width: 21, duration: "1m 14s" },
    { id: "span-read", name: "execute_tool read_file", kind: "TOOL", type: "tool", left: 25, width: 4, duration: "0.8s" },
    { id: "span-search", name: "execute_tool ripgrep", kind: "TOOL", type: "tool", left: 30, width: 6, duration: "2.1s" },
    { id: "span-sub", name: "invoke_agent test_runner", kind: "AGENT", type: "agent", left: 37, width: 28, duration: "2m 36s" },
    { id: "span-call", name: "chat deepseek-v4.1-flash · edit", kind: "LLM", type: "llm", left: 67, width: 22, duration: "1m 58s" },
    { id: "span-test", name: "execute_tool bash · pytest", kind: "TOOL", type: "tool", left: 90, width: 8, duration: "42.3s" },
  ];
  const visible = ui.traceFilter === "all" ? spans : spans.filter((item) => item.type === ui.traceFilter);
  const selected = spans.find((item) => item.id === ui.traceSpan) || spans[0];
  const attrBySpan = {
    "span-root": [
      ["gen_ai.operation.name", "invoke_agent"],
      ["gen_ai.agent.name", "codex"],
      ["gen_ai.provider.name", "openai"],
      ["gen_ai.request.model", "deepseek-v4.1-flash"],
      ["gen_ai.conversation.id", "sess_01J9K4F8Q6"],
      ["eval.run.id", runId],
      ["eval.case.id", caseId],
      ["openinference.span.kind", "AGENT"],
    ],
    "span-plan": [
      ["gen_ai.operation.name", "chat"],
      ["gen_ai.request.model", "deepseek-v4.1-flash"],
      ["gen_ai.usage.input_tokens", "146820"],
      ["gen_ai.usage.output_tokens", "8421"],
      ["gen_ai.usage.cache_read_tokens", "128400"],
      ["gen_ai.response.finish_reasons", "[stop]"],
    ],
    "span-sub": [
      ["gen_ai.operation.name", "invoke_agent"],
      ["gen_ai.agent.name", "test_runner"],
      ["gen_ai.agent.id", "agent_47c9"],
      ["gen_ai.conversation.id", "sess_01J9K4F8Q6"],
      ["session.parent_id", "sess_01J9K4F8Q6"],
      ["openinference.span.kind", "AGENT"],
    ],
  };
  const attrs = attrBySpan[selected.id] || [
    ["gen_ai.operation.name", selected.kind === "TOOL" ? "execute_tool" : "chat"],
    ["gen_ai.tool.name", selected.name.includes("read_file") ? "read_file" : selected.name.includes("ripgrep") ? "ripgrep" : "bash"],
    ["gen_ai.tool.call.id", "call_01J9K5MD"],
    ["openinference.span.kind", selected.kind],
    ["eval.case.id", caseId],
  ];
  return shell(
    `<div class="page" style="max-width:none;padding-top:18px">
      <div class="row small muted" style="margin-bottom:14px"><button class="btn btn-ghost btn-sm" data-route="/evals/${runId}">${icon("arrowLeft", 13)} 返回评测详情</button></div>
      ${pageHeading({
        eyebrow: "Session trace",
        title: caseInfo.id,
        description: `${caseInfo.repo} · ${caseInfo.difficulty} · 结果 ${caseInfo.score} · 主 Agent 与子 Agent 已归一化为统一 span 树`,
        actions: `<button class="btn btn-primary" data-action="open-trace-export">${icon("download", 14)} 下载轨迹包</button><button class="btn" data-action="open-raw-trace">${icon("file", 14)} 查看原始格式</button>`,
      })}
      <section class="card trace-shell">
        <div class="trace-top">
          <span class="tag tag-violet">Codex CLI</span><span class="tag tag-primary">deepseek-v4.1-flash</span><span class="tag tag-success">已解决</span>
          <span class="small muted mono">sess_01J9K4F8Q6</span>
          <div class="trace-summary"><span><strong>${caseInfo.duration}</strong> 总耗时</span><span><strong>418.6k</strong> tokens</span><span><strong>¥0.27</strong> 模型成本</span><span><strong>17</strong> spans</span></div>
        </div>
        <div class="trace-layout">
          <aside class="trace-tree">
            <div class="pane-title">Session tree</div>
            <button class="tree-item active"><span class="tree-type agent">A</span><span class="truncate">Main agent</span><span class="tree-count">12</span></button>
            <button class="tree-item depth-1"><span class="tree-type llm">L</span><span class="truncate">Planning</span><span class="tree-count">1</span></button>
            <button class="tree-item depth-1"><span class="tree-type tool">T</span><span class="truncate">read_file</span><span class="tree-count">2</span></button>
            <button class="tree-item depth-1 active" data-action="select-tree-span" data-span="span-sub"><span class="tree-type agent">A</span><span class="truncate">test_runner</span><span class="tree-count">4</span></button>
            <button class="tree-item depth-2"><span class="tree-type llm">L</span><span class="truncate">Inspect failing test</span><span class="tree-count">1</span></button>
            <button class="tree-item depth-2"><span class="tree-type tool">T</span><span class="truncate">bash · pytest</span><span class="tree-count">2</span></button>
            <button class="tree-item depth-2"><span class="tree-type llm">L</span><span class="truncate">Patch suggestion</span><span class="tree-count">1</span></button>
            <button class="tree-item depth-1" data-action="select-tree-span" data-span="span-call"><span class="tree-type llm">L</span><span class="truncate">Edit implementation</span><span class="tree-count">1</span></button>
            <button class="tree-item depth-1" data-action="select-tree-span" data-span="span-test"><span class="tree-type tool">T</span><span class="truncate">bash · pytest</span><span class="tree-count">1</span></button>
            <div class="pane-title" style="margin-top:16px">Raw source</div>
            <div class="review-box small" style="margin:0 7px">
              <div class="row">${icon("file", 14)}<span class="mono">rollout-…-01J9K4.jsonl</span></div>
              <div class="muted" style="margin-top:4px">Codex JSONL + SQLite · OSS 已归档</div>
              <div class="muted" style="margin-top:4px">主 Agent + 1 个子 Agent · 3 个原始文件</div>
              <button class="btn btn-sm" style="margin-top:8px" data-action="open-trace-export">${icon("download", 12)} 打包下载</button>
            </div>
          </aside>
          <section class="trace-timeline">
            <div class="trace-toolbar">
              <button class="btn btn-sm">${icon("filter", 12)} 0 个异常</button>
              <div class="segmented">
                ${[
                  ["all", "全部"],
                  ["agent", "Agent"],
                  ["llm", "LLM"],
                  ["tool", "Tool"],
                ]
                  .map(([value, label]) => `<button class="segment ${ui.traceFilter === value ? "active" : ""}" data-action="trace-filter" data-value="${value}">${label}</button>`)
                  .join("")}
              </div>
            </div>
            <div class="waterfall-head"><span>Span</span><span>Timeline</span><span>Duration</span></div>
            ${visible
              .map(
                (span) => `
                  <div class="waterfall-row ${ui.traceSpan === span.id ? "selected" : ""}" data-action="select-span" data-span="${span.id}">
                    <div class="span-name"><span class="tree-type ${span.type}">${span.kind[0]}</span><div class="truncate"><div class="span-label">${span.name}</div><div class="span-kind">${span.kind}</div></div></div>
                    <div class="waterfall-track"><span class="waterfall-bar ${span.type}" style="left:${span.left}%;width:${span.width}%"></span></div>
                    <span class="span-duration">${span.duration}</span>
                  </div>
                `,
              )
              .join("")}
          </section>
          <aside class="span-detail">
            <div class="span-detail-head">
              <div class="row-between"><span class="tag tag-primary">${selected.kind}</span><button class="btn btn-ghost btn-sm">${icon("copy", 13)}</button></div>
              <div class="span-detail-title" style="margin-top:9px">${selected.name}</div>
              <div class="small muted mono">${selected.id.replace("span-", "span_01J9K5").toUpperCase()}</div>
            </div>
            <div class="detail-scroll">
              <div class="tabs"><button class="tab active">Attributes</button><button class="tab">Input</button><button class="tab">Output</button></div>
              <div class="detail-section-title">Semantic attributes</div>
              <div class="attr-list">${attrs.map(([key, value]) => `<div class="attr-row"><span class="attr-key">${key}</span><span class="attr-value">${value}</span></div>`).join("")}</div>
              <div class="detail-section-title">Timing</div>
              <div class="attr-list">
                <div class="attr-row"><span class="attr-key">started_at</span><span class="attr-value">2026-11-08T14:26:41.082Z</span></div>
                <div class="attr-row"><span class="attr-key">ended_at</span><span class="attr-value">2026-11-08T14:35:23.914Z</span></div>
                <div class="attr-row"><span class="attr-key">status</span><span class="attr-value">OK</span></div>
              </div>
              <div class="detail-section-title">Input preview</div>
              <pre class="code-block">{
  "role": "user",
  "content": "Fix the regression in QuerySet…"
}</pre>
              <div class="banner" style="margin-top:14px">${icon("shield", 15)}<div>消息内容按策略脱敏。完整原始数据可从 OSS 获取。</div></div>
            </div>
          </aside>
        </div>
      </section>
    </div>`,
    "/evals",
  );
}

function deploymentPage() {
  return shell(
    `<div class="page">
      ${pageHeading({
        eyebrow: "Delivery pipeline",
        title: "交付流水线",
        description: "main 合入后自动完成测试、镜像构建、数据库迁移、ECS 滚动更新与健康检查。",
        actions: `<button class="btn" data-action="view-workflow">${icon("link", 14)} 查看 GitHub Actions</button><button class="btn btn-primary" data-action="manual-deploy">${icon("play", 14)} 手动部署</button>`,
      })}
      <div class="grid grid-4">
        ${metricCard("生产版本", "v0.8.4", "<span>部署于 12 分钟前</span>", "pipeline", "success")}
        ${metricCard("数据库版本", "2026_11_08_02", "<span>Alembic head 一致</span>", "database")}
        ${metricCard("健康检查", "3 / 3", "<span>Web · API · Dispatcher</span>", "shield", "violet")}
        ${metricCard("最近构建", "4m 32s", "<span>main@32b9119</span>", "clock", "warning")}
      </div>
      <div class="grid dashboard-grid section-gap">
        <section class="card">
          <div class="card-header"><div><h2 class="card-title">当前部署 · v0.8.4</h2><p class="card-subtitle">main@32b9119 · 由 GitHub Actions 触发</p></div><span class="tag tag-success">部署成功</span></div>
          <div class="card-body">
            ${[
              ["success", "测试与文档门禁", "npm test · verify:docs", "1m 18s"],
              ["success", "构建镜像并推送 ACR", "web / api / dispatcher · 3 个镜像", "2m 04s"],
              ["success", "执行 PostgreSQL 迁移", "Alembic upgrade head", "18s"],
              ["success", "ECS Compose 滚动更新", "2 个容器实例替换完成", "42s"],
              ["success", "健康检查", "/healthz · /readyz · 调度心跳", "10s"],
            ]
              .map(
                ([status, title, meta, duration]) => `
                  <div class="deploy-step">
                    <div class="deploy-icon ${status}">${icon("check", 13)}</div>
                    <div><div class="deploy-title">${title}</div><div class="deploy-meta">${meta}</div></div>
                    <span class="small muted mono">${duration}</span>
                  </div>
                `,
              )
              .join("")}
          </div>
        </section>
        <aside class="stack">
          <section class="card">
            <div class="card-header"><div><h2 class="card-title">环境</h2><p class="card-subtitle">阿里云 · cn-hangzhou</p></div></div>
            <div class="card-body stack">
              <div class="row-between"><span class="row">${icon("server", 15)} ECS 平台机</span><span class="tag tag-success">健康</span></div>
              <div class="row-between"><span class="row">${icon("database", 15)} RDS PostgreSQL</span><span class="tag tag-success">健康</span></div>
              <div class="row-between"><span class="row">${icon("cloud", 15)} OSS</span><span class="tag tag-success">健康</span></div>
              <div class="row-between"><span class="row">${icon("cpu", 15)} Redis</span><span class="tag tag-success">健康</span></div>
            </div>
          </section>
          <section class="card">
            <div class="card-header"><div><h2 class="card-title">回滚策略</h2></div><span class="tag tag-primary">自动</span></div>
            <div class="card-body small muted">
              迁移成功而健康检查失败时，Compose 自动恢复上一版镜像；数据库迁移只执行向前兼容脚本，破坏性变更拆分为两个版本。
              <button class="btn btn-danger btn-sm" style="width:100%;margin-top:14px" data-action="rollback-deploy">回滚到 v0.8.3</button>
            </div>
          </section>
        </aside>
      </div>
      <section class="card section-gap">
        <div class="card-header"><div><h2 class="card-title">部署历史</h2><p class="card-subtitle">仅平台管理员可执行回滚</p></div></div>
        <div class="table-wrap"><table>
          <thead><tr><th>版本</th><th>提交</th><th>触发者</th><th>数据库版本</th><th>耗时</th><th>状态</th><th></th></tr></thead>
          <tbody>
            <tr><td class="table-primary">v0.8.4</td><td class="mono">32b9119</td><td>合并 PR #6</td><td class="mono">2026_11_08_02</td><td>4m 32s</td><td>${statusTag("completed", "成功")}</td><td>${icon("arrowRight", 14)}</td></tr>
            <tr><td class="table-primary">v0.8.3</td><td class="mono">a9e10ff</td><td>合并 PR #5</td><td class="mono">2026_11_08_01</td><td>5m 08s</td><td>${statusTag("completed", "成功")}</td><td>${icon("arrowRight", 14)}</td></tr>
            <tr><td class="table-primary">v0.8.2</td><td class="mono">7fc0d12</td><td>手动部署</td><td class="mono">2026_11_07_03</td><td>3m 44s</td><td>${statusTag("failed", "迁移失败")}</td><td>${icon("arrowRight", 14)}</td></tr>
          </tbody>
        </table></div>
      </section>
    </div>`,
    "/deployment",
  );
}

function render(options = {}) {
  const previousScrollY = window.scrollY;
  const route = currentRoute();
  const { path, parts } = route;
  let html = "";
  if (path === "/login") {
    html = loginPage();
  } else if (path === "/overview") {
    html = overviewPage();
  } else if (path === "/datasets") {
    html = datasetsPage();
  } else if (path === "/datasets/import") {
    html = importPage();
  } else if (path.startsWith("/datasets/")) {
    html = datasetDetailPage(parts[1]);
  } else if (path === "/assets") {
    html = assetSourcesPage();
  } else if (path === "/models") {
    html = modelsPage();
  } else if (path === "/resources") {
    html = resourcesPage();
  } else if (path === "/evals") {
    html = evalsPage();
  } else if (path === "/evals/new") {
    html = newEvalPage();
  } else if (path === "/evals/templates") {
    html = evalTemplatesPage();
  } else if (path.startsWith("/evals/templates/")) {
    html = evalTemplateDetailPage(parts[2]);
  } else if (path.startsWith("/evals/")) {
    html = evalDetailPage(parts[1]);
  } else if (path.startsWith("/trace/")) {
    html = tracePage(parts[1], decodeURIComponent(parts.slice(2).join("/")));
  } else if (path === "/settings/dataset-images") {
    html = datasetImageSourcesPage();
  } else if (path === "/deployment") {
    html = deploymentPage();
  } else {
    html = shell(
      `<div class="page"><div class="table-empty"><div class="empty-mark">${icon("alert", 20)}</div><strong>页面不存在</strong><div class="small muted">返回总览继续浏览原型。</div><button class="btn btn-primary btn-sm" style="margin-top:14px" data-route="/overview">回到总览</button></div></div>`,
      "/overview",
    );
  }
  document.querySelector("#app").innerHTML = html;
  if (options.preserveScroll) {
    requestAnimationFrame(() => window.scrollTo(0, previousScrollY));
  } else {
    window.scrollTo({ top: 0, behavior: "instant" });
  }
}

function openOverlay(html) {
  document.querySelector("#portal-root").innerHTML = html;
}

function closeOverlay() {
  if (templateLaunchTimer) {
    clearInterval(templateLaunchTimer);
    templateLaunchTimer = null;
  }
  document.querySelector("#portal-root").innerHTML = "";
}

function modal({ title, subtitle = "", body, footer, wide = false, className = "", animate = true }) {
  openOverlay(`
    <div class="modal-backdrop" data-overlay-close>
      <section class="modal ${wide ? "wide" : ""} ${className} ${animate ? "" : "no-animation"}" role="dialog" aria-modal="true">
        <div class="modal-head">
          <div><h2 class="modal-title">${title}</h2>${subtitle ? `<div class="modal-subtitle">${subtitle}</div>` : ""}</div>
          <button class="icon-button modal-close" data-action="close-modal" aria-label="关闭">${icon("x", 15)}</button>
        </div>
        <div class="modal-body">${body}</div>
        <div class="modal-footer">${footer}</div>
      </section>
    </div>
  `);
}

function drawer({ title, subtitle = "", body, footer }) {
  openOverlay(`
    <div style="position:fixed;inset:0;z-index:99;background:rgba(15,23,42,.35)" data-overlay-close></div>
    <section class="drawer" role="dialog" aria-modal="true">
      <div class="modal-head">
        <div><h2 class="modal-title">${title}</h2><div class="modal-subtitle">${subtitle}</div></div>
        <button class="icon-button modal-close" data-action="close-modal">${icon("x", 15)}</button>
      </div>
      <div class="drawer-body">${body}</div>
      <div class="drawer-footer">${footer}</div>
    </section>
  `);
}

async function copySession(value) {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(value);
    } else {
      const textarea = document.createElement("textarea");
      textarea.value = value;
      textarea.style.position = "fixed";
      textarea.style.opacity = "0";
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand("copy");
      textarea.remove();
    }
    toast("已复制 session id");
  } catch {
    toast("复制失败，请手动选择", true);
  }
}

function toast(message, error = false) {
  const root = document.querySelector("#toast-root");
  root.innerHTML = `<div class="toast ${error ? "error" : ""}">${icon(error ? "alert" : "check", 15)}<span>${message}</span></div>`;
  window.setTimeout(() => {
    if (root.firstChild) root.innerHTML = "";
  }, 2800);
}

function openStateLab() {
  modal({
    title: "原型状态实验室",
    subtitle: "直接跳转到验收要求覆盖的边界状态",
    wide: true,
    body: `
      <div class="state-grid">
        <button class="state-card" data-action="state-example" data-value="empty"><strong>空态</strong><span>模型凭据搜索无结果</span></button>
        <button class="state-card" data-action="state-example" data-value="loading"><strong>加载态</strong><span>数据集用例骨架屏</span></button>
        <button class="state-card" data-action="state-example" data-value="failure"><strong>失败态</strong><span>评测失败用例与错误信息</span></button>
        <button class="state-card" data-action="state-example" data-value="permission"><strong>无权限</strong><span>可引用资源连接，但不可查看密钥</span></button>
        <button class="state-card" data-action="state-example" data-value="partial"><strong>部分成功</strong><span>完成 487/500，13 个失败</span></button>
        <button class="state-card" data-action="state-example" data-value="danger"><strong>危险操作确认</strong><span>取消正在运行的评测</span></button>
      </div>
      <div class="banner" style="margin-top:14px">${icon("help", 15)}<div>这些状态分布在实际页面中，评审按钮只负责快速定位，不代表独立的产品页面。</div></div>
    `,
    footer: `<button class="btn" data-action="close-modal">关闭</button>`,
  });
}

function openAssetSourceModal(animate = true) {
  const wizard = ui.assetWizard;
  const visibleAssets = wizard.assets.filter((asset) => wizard.typeFilter === "all" || asset.type === wizard.typeFilter);
  const pageCount = Math.max(1, Math.ceil(visibleAssets.length / wizard.pageSize));
  wizard.page = Math.min(Math.max(1, wizard.page), pageCount);
  const pageStart = (wizard.page - 1) * wizard.pageSize;
  const pageAssets = visibleAssets.slice(pageStart, pageStart + wizard.pageSize);
  const grouped = Object.entries(
    pageAssets.reduce((groups, asset) => {
      const directory = asset.source === "manual" ? "手动添加" : asset.path.split("/").slice(0, -1).join("/") || ".";
      groups[directory] ||= [];
      groups[directory].push(asset);
      return groups;
    }, {}),
  );
  const selectedCounts = ["skill", "command", "subagent"].reduce((counts, type) => {
    counts[type] = wizard.assets.filter((asset) => asset.type === type && wizard.selectedPaths.includes(asset.path)).length;
    return counts;
  }, {});
  modal({
    title: "添加 Git 资产源",
    subtitle: "扫描仓库中的 Skill、Command 与 Subagent",
    wide: true,
    className: "asset-wizard-modal",
    animate,
    body: `
      <div class="asset-wizard-layout">
        <section class="asset-wizard-config">
          <div class="asset-wizard-section-title"><span>01</span>仓库配置</div>
          <div class="field">
            <label class="required">GitHub 仓库</label>
            <input class="input mono" id="wizard-repo-url" value="${esc(wizard.repoUrl)}" placeholder="https://github.com/owner/repo" />
            <span class="hint">私有仓库通过租户级 GitHub 连接读取。</span>
          </div>
          <div class="field">
            <label class="required">默认分支</label>
            <input class="input mono" id="wizard-default-ref" value="${esc(wizard.defaultRef)}" />
          </div>
          <div class="field">
            <label class="required">扫描路径</label>
            <input class="input mono" id="wizard-scan-path" value="${esc(wizard.scanPath)}" />
          </div>
          <div class="field">
            <label>选择范围</label>
            <select class="select" id="wizard-selection-mode">
              <option value="directory" ${wizard.selectionMode === "directory" ? "selected" : ""}>目录下全部资产</option>
              <option value="explicit" ${wizard.selectionMode === "explicit" ? "selected" : ""}>仅指定资产</option>
            </select>
          </div>
          <div class="field">
            <label>发现类型</label>
            <select class="select" id="wizard-type-filter">
              <option value="all" ${wizard.typeFilter === "all" ? "selected" : ""}>全部类型</option>
              <option value="skill" ${wizard.typeFilter === "skill" ? "selected" : ""}>仅 Skill</option>
              <option value="command" ${wizard.typeFilter === "command" ? "selected" : ""}>仅 Command</option>
              <option value="subagent" ${wizard.typeFilter === "subagent" ? "selected" : ""}>仅 Subagent</option>
            </select>
          </div>
          <div class="field" style="border-top:1px solid var(--line);padding-top:12px">
            <label class="row" style="gap:8px;align-items:center;font-weight:600">
              <input type="checkbox" id="wizard-runtime-enabled" ${wizard.runtimeEnabled ? "checked" : ""} />
              <span>运行时前置（可选）：需要 CLI 生成命令</span>
            </label>
            <span class="hint">适用于 OpenSpec/CodeSpec 等由 CLI 生成 Command 的仓库。</span>
          </div>
          ${wizard.runtimeEnabled ? `
            <div class="field">
              <label class="required">CLI 安装命令</label>
              <input class="input mono" id="wizard-install-command" value="${esc(wizard.installCommand)}" placeholder="npm install -g @fission-ai/openspec" />
            </div>
            <div class="field">
              <label class="required">初始化 / 生成命令</label>
              <input class="input mono" id="wizard-init-command" value="${esc(wizard.initCommand)}" placeholder="openspec init" />
            </div>
            <div class="field">
              <button class="btn btn-sm" data-action="wizard-load-test" ${wizard.loadTesting ? "disabled" : ""}>${icon("terminal", 13)} ${wizard.loadTesting ? "测试中…" : wizard.loadTestPassed ? "重新测试" : "加载测试"}</button>
              ${wizard.loadTesting ? '<div class="asset-scan-hint" style="margin-top:8px">在隔离环境安装 CLI 并执行 init，再扫描生成资产…</div>' : wizard.loadTestPassed ? `<div class="banner success" style="margin-top:8px">${icon("check", 14)}<div><strong>加载测试通过</strong> · 生成 ${wizard.loadTestResult.generatedSkills ?? 0} 个 Skill / ${wizard.loadTestResult.generatedCommands} 个 Command / ${wizard.loadTestResult.generatedAgents ?? 0} 个 Agent · ${wizard.loadTestResult.durationSeconds}s；结果会冻结进资产快照。</div></div>` : '<div class="asset-scan-hint" style="margin-top:8px">在隔离环境执行上面两条命令并扫描生成结果，不写入仓库。</div>'}
            </div>
          ` : ""}
          <div class="asset-scan-hint">${icon("shield", 14)}<span>${wizard.runtimeEnabled ? "加载测试会在隔离环境执行安装/初始化命令并扫描生成结果；扫描只读取仓库内容。" : "扫描只读取仓库内容，不执行 Skill 脚本；保存后固定解析 commit。"}</span></div>
        </section>
        <section class="asset-wizard-browser">
          <div class="asset-wizard-section-title"><span>02</span>扫描结果 <em>${wizard.scanned ? `${wizard.selectedPaths.length} / ${wizard.assets.length} 已选择` : "等待扫描"}</em></div>
          ${
            wizard.scanning
              ? `<div class="asset-scan-loading"><div class="skeleton" style="width:38%;height:14px"></div><div class="skeleton" style="width:100%;height:34px"></div><div class="skeleton" style="width:88%;height:34px"></div><div class="skeleton" style="width:94%;height:34px"></div><span>正在读取 Git tree、识别资产并校验路径…</span></div>`
              : wizard.scanned
                ? wizard.assets.length === 0
                  ? `<div class="asset-scan-result"><div class="banner warning">${icon("alert", 15)}<div><strong>未发现可识别的 Skill、Command 或 Subagent</strong><p>该仓库是 CLI 生成型资产源：填写左侧运行时前置并完成「加载测试」后，生成的 Skill 与 Command 会出现在这里。</p></div></div></div>`
                  : `<div class="asset-scan-result">
                    <div class="row" style="gap:5px;margin-bottom:9px"><span class="tag tag-primary">Skill ${selectedCounts.skill}</span><span class="tag tag-violet">Command ${selectedCounts.command}</span><span class="tag tag-success">Subagent ${selectedCounts.subagent}</span></div>
                    <div class="file-tree">
                      ${grouped
                        .map(
                          ([directory, assets]) => `
                            <details class="file-tree-folder" open>
                              <summary><span class="folder-chevron">›</span><span class="file-folder-icon">${icon("boxes", 14)}</span><strong>${directory}/</strong><span class="tree-count">${assets.length}</span></summary>
                              <div class="file-tree-children">
                                ${assets
                                  .map(
                                    (asset) => `
                                      <div class="file-tree-item ${wizard.selectedPaths.includes(asset.path) ? "selected" : ""}">
                                        <button class="file-check ${wizard.selectedPaths.includes(asset.path) ? "selected" : ""}" data-action="toggle-wizard-asset" data-path="${esc(asset.path)}" aria-label="切换 ${esc(asset.name)}">${wizard.selectedPaths.includes(asset.path) ? "✓" : ""}</button>
                                        <span class="tag ${assetTypeTone(asset.type)}">${assetTypeLabel(asset.type)}</span>
                                        <button class="file-name" data-action="toggle-wizard-asset" data-path="${esc(asset.path)}"><strong>${asset.name}</strong><span class="mono">${asset.path}</span></button>
                                        ${asset.source === "manual" ? '<span class="tag tag-neutral">手动</span>' : asset.path.startsWith("generated:") ? '<span class="tag tag-warning">生成</span>' : ""}
                                        <button class="icon-button file-remove" data-action="remove-wizard-asset" data-path="${esc(asset.path)}" aria-label="移除 ${esc(asset.name)}">${icon("trash", 13)}</button>
                                      </div>
                                    `,
                                  )
                                  .join("")}
                              </div>
                            </details>
                          `,
                        )
                        .join("")}
                    </div>
                    <div class="file-tree-pagination">
                      <span>${visibleAssets.length ? pageStart + 1 : 0}–${Math.min(pageStart + wizard.pageSize, visibleAssets.length)} / ${visibleAssets.length}</span>
                      <div class="pagination-buttons">
                        <button class="page-button" data-action="wizard-page" data-page="${wizard.page - 1}" ${wizard.page === 1 ? "disabled" : ""}>${icon("arrowLeft", 12)}</button>
                        ${Array.from({ length: pageCount }, (_, index) => index + 1).map((page) => `<button class="page-button ${wizard.page === page ? "active" : ""}" data-action="wizard-page" data-page="${page}">${page}</button>`).join("")}
                        <button class="page-button" data-action="wizard-page" data-page="${wizard.page + 1}" ${wizard.page === pageCount ? "disabled" : ""}>${icon("arrowRight", 12)}</button>
                      </div>
                    </div>
                    <div class="manual-asset-bar">
                      ${
                        wizard.showManual
                          ? `<div class="manual-asset-form">
                              <input class="input mono" id="manual-asset-path" placeholder="例如 skills/custom-review 或 .claude/commands/check.md" />
                              <select class="select" id="manual-asset-type"><option value="skill">Skill</option><option value="command">Command</option><option value="subagent">Subagent</option></select>
                              <button class="btn btn-primary btn-sm" data-action="add-manual-asset">添加</button>
                              <button class="btn btn-ghost btn-sm" data-action="close-manual-asset">取消</button>
                            </div>`
                          : `<button class="btn btn-sm" data-action="show-manual-asset">${icon("plus", 13)} 手动添加资产</button><span class="small muted">手动条目也会进入最终文件树。</span>`
                      }
                    </div>
                  </div>`
                : `<div class="asset-scan-empty">
                    ${icon("search", 24)}
                    <strong>尚未扫描仓库</strong>
                    <span>填写仓库、默认分支和扫描路径后点击“自动扫描”。</span>
                    <button class="btn btn-primary btn-sm" data-action="scan-git-assets" style="margin-top:8px">${icon("search", 13)} 自动扫描</button>
                  </div>`
          }
        </section>
      </div>
    `,
    footer: `<button class="btn" data-action="close-modal">取消</button><button class="btn" data-action="scan-git-assets">${icon("search", 13)} ${wizard.scanned ? "重新扫描" : "自动扫描"}</button><button class="btn btn-primary" data-action="save-asset-source" ${wizard.scanned && wizard.selectedPaths.length && (!wizard.runtimeEnabled || wizard.loadTestPassed) ? "" : "disabled"}>保存资产源</button>`,
  });
}

function openAssetSourceDetail(sourceId) {
  const source = assetSourceById(sourceId);
  modal({
    title: source.name,
    subtitle: `${source.repoUrl} · ${source.scanPath}`,
    wide: true,
    body: `
      <div class="grid grid-4">
        ${metricCard("Agent 版本", `<span style="font-size:16px;word-break:break-all">${source.defaultRef}</span>`, `<span class="mono">已解析 @${source.commit}</span>`, "git")}
        ${metricCard("Skill", String(source.counts.skill), "<span>SKILL.md 目录</span>", "sparkles", "success")}
        ${metricCard("Command", String(source.counts.command), "<span>Runtime 命令资产</span>", "terminal", "violet")}
        ${metricCard("Subagent", String(source.counts.subagent), "<span>Runtime 子 Agent</span>", "users", "warning")}
      </div>
      <div class="banner ${source.status === "ready" ? "" : "warning"}" style="margin-top:15px">${icon(source.status === "ready" ? "shield" : "alert", 15)}<div>${source.note}</div></div>
      <div class="asset-modal-section">
        <div class="row-between"><strong>已发现资产</strong><span class="small muted">${source.assets.length} 个预览项 · ${source.adapter}</span></div>
        <div class="asset-detail-list">
          ${source.assets
            .map(
              (asset) => `
                <div class="asset-detail-row">
                  <span class="tag ${assetTypeTone(asset.type)}">${assetTypeLabel(asset.type)}</span>
                  <span class="asset-detail-name">${asset.name}</span>
                  <span class="mono truncate">${asset.path}</span>
                  ${asset.path.startsWith("generated:") ? '<span class="tag tag-warning">生成</span>' : '<span class="tag tag-neutral">源文件</span>'}
                </div>
              `,
            )
            .join("")}
        </div>
      </div>
      <div class="summary-list" style="margin-top:14px">
        <div class="summary-item"><span class="summary-label">选择方式</span><span class="summary-value">${source.selection === "directory" ? "扫描路径下全部资产" : "指定资产"}</span></div>
        <div class="summary-item"><span class="summary-label">Runtime 映射</span><span class="summary-value">${ui.newEval.agent === "claude" ? ".claude/skills · .claude/commands · .claude/agents" : ".agents/skills · 由 adapter 生成其余面"}</span></div>
      </div>
    `,
    footer: `<button class="btn" data-action="close-modal">关闭</button><button class="btn" data-action="scan-asset-source" data-source="${source.id}">${icon("refresh", 13)} 重新扫描</button><button class="btn btn-primary" data-action="use-asset-source" data-source="${source.id}">用于发起评测 ${icon("arrowRight", 13)}</button>`,
  });
}

function openAssetParserGuide() {
  modal({
    title: "资产发现与解析规则",
    subtitle: "Git 源只负责定位内容，Runtime adapter 负责识别与注入",
    wide: true,
    body: `
      <div class="asset-rule-grid">
        <div><span class="asset-rule-icon">${icon("sparkles", 16)}</span><div><strong>Skill</strong><p>目录必须包含 <span class="inline-code">SKILL.md</span>；校验名称、描述、兼容性、路径和文件预算。</p></div></div>
        <div><span class="asset-rule-icon">${icon("terminal", 16)}</span><div><strong>Command</strong><p>按所选 Runtime adapter 识别 Markdown、TOML 等命令文件；生成资产需声明其生成器。</p></div></div>
        <div><span class="asset-rule-icon">${icon("users", 16)}</span><div><strong>Subagent</strong><p>读取 Runtime 原生定义，校验名称冲突、模型和工具权限，再映射到沙箱目录。</p></div></div>
      </div>
      <div class="banner warning" style="margin-top:16px">${icon("alert", 15)}<div>Command 和 Subagent 没有跨 Agent 的统一格式。平台不会仅凭文件扩展名猜测类型；无法识别时必须明确类型或拒绝导入。</div></div>
    `,
    footer: `<button class="btn btn-primary" data-action="close-modal">关闭</button>`,
  });
}

function openCredentialDrawer() {
  drawer({
    title: "添加模型凭据",
    subtitle: "支持任意 OpenAI 兼容端点",
    body: `
      <div class="field" style="margin-bottom:14px"><label class="required">服务商</label><select class="select"><option>MiniMax</option><option>DeepSeek</option><option>Xiaomi MiMo</option><option>GLM</option><option>Kimi</option><option>自定义 OpenAI 兼容端点</option></select></div>
      <div class="field" style="margin-bottom:14px"><label class="required">显示名称</label><input class="input" value="MiniMax Production" /></div>
      <div class="field" style="margin-bottom:14px"><label class="required">Base URL</label><input class="input mono" value="https://api.minimax.chat/v1" /></div>
      <div class="field" style="margin-bottom:14px"><label class="required">模型名</label><input class="input" value="MiniMax-M2.1" /></div>
      <div class="field" style="margin-bottom:14px"><label class="required">API Key</label><input class="input mono" type="password" placeholder="sk-..." /><span class="hint">保存后只显示掩码。是否有效会在提交时验证。</span></div>
      <div style="margin-top:18px;padding-top:14px;border-top:1px solid var(--line)">
        <div class="row-between">
          <div><strong>输出与思考预算</strong><div class="small muted">可选。不同服务商对 max_tokens 的口径不同；留空沿用运行时默认。</div></div>
          <span class="tag tag-neutral">高级</span>
        </div>
        <div class="field" style="margin-top:12px">
          <label>输出上限口径</label>
          <select class="select">
            <option>跟随服务商默认（不改动）</option>
            <option selected>思维链计入输出上限（合并计数）</option>
            <option>思维链单独预算（分开计数）</option>
          </select>
          <span class="hint">qwen3.8-flash 等合并计数模型：max_tokens 同时限制回复与思维链；分开计数模型把思考预算单独处理，具体以服务商为准。</span>
        </div>
        <div class="field-row" style="margin-top:12px">
          <div class="field"><label>最大输出 Token</label><input class="input mono" value="131072" /><span class="hint">写入 CLAUDE_CODE_MAX_OUTPUT_TOKENS</span></div>
          <div class="field"><label>思考预算 Token</label><input class="input mono" value="32768" /><span class="hint">写入 MAX_THINKING_TOKENS</span></div>
        </div>
        <div class="review-box" style="margin-top:12px">
          <div class="row-between"><span class="small muted">预算口径</span><span class="tag tag-primary">思考 + 回复共用 131,072</span></div>
          <div class="row-between" style="margin-top:7px"><span class="small muted">预计回复可用</span><strong>98,304 token</strong></div>
          <div class="row-between" style="margin-top:7px"><span class="small muted">写入 Runner</span><span class="mono small" style="text-align:right">CLAUDE_CODE_MAX_OUTPUT_TOKENS=131072<br />MAX_THINKING_TOKENS=32768</span></div>
        </div>
        <div class="banner" style="margin-top:12px">${icon("alert", 15)}<div>已启动的评测使用启动时冻结的配置；修改只影响之后发起的评测。</div></div>
      </div>
      <div class="switch-row" style="margin-top:14px"><div><strong>设为默认模型</strong><div class="small muted">发起评测时优先选中</div></div><button class="switch" data-action="toggle-switch"></button></div>
      <div class="banner" style="margin-top:16px">${icon("shield", 15)}<div>Key 在数据库中加密存储；平台不会把长期 Key 写入 Runner 机器。</div></div>
    `,
    footer: `<button class="btn" data-action="close-modal">取消</button><button class="btn btn-primary" data-action="save-credential">验证并保存</button>`,
  });
}

function openPoolDrawer() {
  const connections = {
    github: {
      name: "GitHub Private Runner",
      provider: "GitHub Actions",
      capabilities: ["runner:register", "runner:group"],
      allowedModes: ["self-hosted", "runner-group"],
      note: "此连接只提供 GitHub Runner 注册与分组权限，不包含阿里云等云厂商 API 权限。",
    },
    aliyun: {
      name: "Aliyun ECS · Production",
      provider: "Aliyun ECS",
      capabilities: ["ecs:create", "ecs:release", "ecs:query", "spot:use"],
      allowedModes: ["spot", "on-demand", "subscription"],
      note: "此连接可创建阿里云 ECS，但不会获得 GitHub Runner 注册能力；执行机注册由供给器编排。",
    },
  };
  const modes = [
    {
      id: "self-hosted",
      name: "自有机器注册",
      meta: "在 Mac mini 或办公室机器运行临时 Runner 注册脚本",
      allowedFor: ["github"],
    },
    {
      id: "runner-group",
      name: "固定 Runner 组",
      meta: "引用已有 GitHub 自托管 Runner 组，不由平台创建主机",
      allowedFor: ["github"],
    },
    {
      id: "spot",
      name: "竞价实例 ECS",
      meta: "按负载创建可被回收的临时执行机，需要阿里云 ECS API 权限",
      allowedFor: ["aliyun"],
    },
    {
      id: "on-demand",
      name: "按量付费 ECS",
      meta: "按秒计费、可随时释放，需要阿里云 ECS API 权限",
      allowedFor: ["aliyun"],
    },
    {
      id: "subscription",
      name: "包年包月 ECS",
      meta: "稳定常驻的兜底容量，连接负责查询与注册执行机",
      allowedFor: ["aliyun"],
    },
  ];
  const selectedConnection = connections[ui.poolConnection] || null;
  const selectedMode = modes.find((mode) => mode.id === ui.poolSupplyMode);
  const canSave = Boolean(selectedConnection && selectedMode?.allowedFor.includes(ui.poolConnection));
  drawer({
    title: "新建资源池",
    subtitle: "先选择资源连接，再选择该连接能力支持的供给模式",
    body: `
      <div class="field" style="margin-bottom:14px">
        <label class="required">资源连接</label>
        <select class="select" id="pool-connection-select">
          <option value="">请选择资源连接</option>
          ${Object.entries(connections).map(([value, connection]) => `<option value="${value}" ${ui.poolConnection === value ? "selected" : ""}>${connection.name} · ${connection.provider}</option>`).join("")}
        </select>
        <span class="hint">资源连接决定可用权限范围，不能与任意供给模式自由组合。</span>
      </div>
      ${
        selectedConnection
          ? `<div class="connection-capability-panel">
              <div class="row-between"><strong>${selectedConnection.name}</strong><span class="tag tag-success">能力已声明</span></div>
              <div class="row" style="flex-wrap:wrap;margin-top:8px">${selectedConnection.capabilities.map((capability) => `<span class="tag tag-neutral mono">${capability}</span>`).join("")}</div>
              <div class="small muted" style="margin-top:8px">${selectedConnection.note}</div>
            </div>`
          : `<div class="banner warning" style="margin-bottom:14px">${icon("lock", 15)}<div><strong>供给模式尚未解锁。</strong> 先选择资源连接，平台才能根据其 provider 与 capability 计算兼容模式。</div></div>`
      }
      <div class="field" style="margin-bottom:14px">
        <label class="required">供给模式</label>
        <select class="select" id="pool-supply-mode-select" ${selectedConnection ? "" : "disabled"}>
          <option value="">${selectedConnection ? "请选择供给模式" : "请先选择资源连接"}</option>
          ${modes
            .map((mode) => {
              const compatible = Boolean(selectedConnection && mode.allowedFor.includes(ui.poolConnection));
              const reason = !selectedConnection
                ? "请先选择资源连接"
                : mode.allowedFor.includes("aliyun") && ui.poolConnection === "github"
                  ? "需阿里云 ECS 连接"
                  : mode.allowedFor.includes("github") && ui.poolConnection === "aliyun"
                    ? "需 GitHub Runner 连接"
                    : "";
              return `<option value="${mode.id}" data-meta="${esc(mode.meta)}" ${ui.poolSupplyMode === mode.id ? "selected" : ""} ${compatible ? "" : "disabled"}>${mode.name}${reason ? ` — ${reason}` : ""}</option>`;
            })
            .join("")}
        </select>
        ${selectedMode ? `<div class="supply-mode-hint" id="supply-mode-hint">${icon("cpu", 13)}<span id="supply-mode-description">${selectedMode.meta}</span><span class="tag tag-success">兼容</span></div>` : ""}
      </div>
      <div class="field-row">
        <div class="field"><label class="required">池名称</label><input class="input" value="Linux Burst Pool" /></div>
        <div class="field"><label class="required">容量上限</label><input class="input" type="number" value="8" /></div>
      </div>
      <div class="field" style="margin-top:14px"><label class="required">Runner 标签</label><input class="input mono" value="self-hosted, linux, eval, burst" /></div>
      <div class="field" style="margin-top:14px"><label>单实例并发</label><input class="input" type="number" value="1" /><span class="hint">GitHub Actions Runner 默认一个 Runner 同时只执行一个 job。</span></div>
      <div class="banner ${canSave ? "" : "warning"}" style="margin-top:16px">${icon(canSave ? "shield" : "alert", 15)}<div>${canSave ? `当前组合为 ${selectedConnection.provider} · ${selectedMode.name}。提交时 API 仍会再次校验连接能力，不匹配会在创建实例前返回 connection_provider_mismatch。` : "连接与供给模式都有效后才能保存资源池；不兼容组合不会进入供给器。"}</div></div>
    `,
    footer: `<button class="btn" data-action="close-modal">取消</button><button class="btn btn-primary" data-action="save-pool" ${canSave ? "" : "disabled"}>保存资源池</button>`,
  });
}

function openCancelEval() {
  modal({
    title: "取消正在运行的评测？",
    subtitle: "此操作会终止所有排队与执行中的用例",
    body: `
      <div class="danger-illustration">${icon("alert", 20)}</div>
      <p style="font-weight:650;margin-bottom:8px">已完成的结果会保留，但这不是最终结果。</p>
      <p class="small muted">当前已完成 231 个用例，9 个正在执行。取消后调度器不会再派发剩余 260 个用例，已产生的模型费用无法退回。</p>
      <div class="review-box" style="margin-top:15px">
        <div class="summary-item"><span class="summary-label">将终止</span><span class="summary-value">269 个用例</span></div>
        <div class="summary-item"><span class="summary-label">已产生成本</span><span class="summary-value">¥73.42</span></div>
      </div>
    `,
    footer: `<button class="btn" data-action="close-modal">保持运行</button><button class="btn btn-danger-solid" data-action="confirm-cancel-eval">确认取消评测</button>`,
  });
}

function openNotifications() {
  modal({
    title: "通知",
    subtitle: "2 条未读",
    body: `
      <div class="stack">
        <div class="row" style="align-items:flex-start"><div class="metric-icon warning" style="position:static;width:30px;height:30px;flex:0 0 auto">${icon("alert", 14)}</div><div><strong>7 个用例执行失败</strong><div class="small muted">Codex × DeepSeek · SWE-bench Verified</div><div class="small" style="margin-top:4px">2 分钟前</div></div></div>
        <div class="row" style="align-items:flex-start"><div class="metric-icon success" style="position:static;width:30px;height:30px;flex:0 0 auto">${icon("check", 14)}</div><div><strong>新版本已部署到生产环境</strong><div class="small muted">v0.8.4 · 健康检查通过</div><div class="small" style="margin-top:4px">12 分钟前</div></div></div>
      </div>
    `,
    footer: `<button class="btn" data-action="close-modal">关闭</button><button class="btn btn-primary" data-action="mark-read">全部标为已读</button>`,
  });
}

function openUserMenu() {
  modal({
    title: "张宁",
    subtitle: "admin@acme.local · 平台管理员",
    body: `
      <div class="summary-list">
        <div class="summary-item"><span class="summary-label">默认组织</span><span class="summary-value">Acme Labs</span></div>
        <div class="summary-item"><span class="summary-label">角色</span><span class="summary-value">Owner · 可管理资源与部署</span></div>
        <div class="summary-item"><span class="summary-label">登录方式</span><span class="summary-value">账号密码</span></div>
      </div>
    `,
    footer: `<button class="btn" data-action="close-modal">关闭</button><button class="btn btn-danger" data-action="logout">${icon("logout", 13)} 退出登录</button>`,
  });
}

function handleAction(action, target) {
  const value = target.dataset.value;
  if (action === "state-lab") return openStateLab();
  if (action === "close-modal") return closeOverlay();
  if (action === "open-notifications") return openNotifications();
  if (action === "user-menu") return openUserMenu();
  if (action === "logout") {
    closeOverlay();
    ui.showLoginError = false;
    go("/login");
    return;
  }
  if (action === "help") {
    modal({
      title: "原型操作提示",
      subtitle: "无需后端，所有数据均为本地模拟",
      body: `<div class="stack"><div class="row-between"><span>发起完整评测主路径</span><span class="inline-code">评测 → 发起评测</span></div><div class="row-between"><span>查看主 / 子 Agent 轨迹</span><span class="inline-code">任意用例行</span></div><div class="row-between"><span>打开状态实验室</span><span class="inline-code">右下角“原型评审”</span></div></div>`,
      footer: `<button class="btn btn-primary" data-action="close-modal">知道了</button>`,
    });
    return;
  }
  if (action === "forgot-password") {
    modal({ title: "重置密码", subtitle: "发送重置链接", body: `<div class="field"><label>组织账号</label><input class="input" placeholder="name@company.com" /></div>`, footer: `<button class="btn" data-action="close-modal">取消</button><button class="btn btn-primary" data-action="send-reset">发送链接</button>` });
    return;
  }
  if (action === "state-example") {
    closeOverlay();
    if (value === "empty") {
      ui.modelFilter = "not-found-provider";
      go("/models");
    } else if (value === "loading") {
      ui.datasetLoading = true;
      go("/datasets/swebench-verified");
      window.setTimeout(() => {
        ui.datasetLoading = false;
        if (currentRoute().path === "/datasets/swebench-verified") render();
      }, 1800);
    } else if (value === "failure") {
      ui.caseFilter = "failed";
      ui.casePage = 1;
      go("/evals/eval-003?tab=cases");
    } else if (value === "permission") {
      ui.resourceTab = "connections";
      go("/resources");
    } else if (value === "partial") {
      ui.caseFilter = "all";
      go("/evals/eval-003");
    } else if (value === "danger") {
      go("/evals/eval-001");
      window.setTimeout(openCancelEval, 40);
    }
    return;
  }
  if (action === "dataset-category") {
    ui.datasetCategory = value;
    ui.datasetPage = 1;
    render();
    return;
  }
  if (action === "dataset-page") {
    ui.datasetPage = Number(target.dataset.page);
    render();
    return;
  }
  if (action === "clear-dataset-filter") {
    ui.datasetSearch = "";
    ui.datasetCategory = "all";
    ui.datasetStatus = "all";
    ui.datasetPage = 1;
    render();
    return;
  }
  if (action === "resume-dataset") {
    go("/datasets/import");
    toast(`${target.dataset.name} 已带入导入配置`);
    return;
  }
  if (action === "dataset-planned") {
    modal({
      title: `${target.dataset.name} · 适配计划`,
      subtitle: `${target.dataset.adapter} · 当前为预留类型`,
      body: `
        <div class="banner">${icon("sparkles", 15)}<div>卡片结构已从适配器元数据生成。该数据集接入时只需实现解析、字段校验、任务视图和指标注册，不需要改动数据集目录布局。</div></div>
        <div class="summary-list" style="margin-top:15px">
          <div class="summary-item"><span class="summary-label">适配器</span><span class="summary-value">${target.dataset.adapter}</span></div>
          <div class="summary-item"><span class="summary-label">任务环境</span><span class="summary-value">由适配器声明</span></div>
          <div class="summary-item"><span class="summary-label">核心指标</span><span class="summary-value">由指标注册表提供</span></div>
          <div class="summary-item"><span class="summary-label">版本标识</span><span class="summary-value">来源 + 提交号 + 适配器版本</span></div>
        </div>
      `,
      footer: `<button class="btn" data-action="close-modal">关闭</button><button class="btn btn-primary" data-action="dataset-adapter-guide">查看适配器规范</button>`,
    });
    return;
  }
  if (action === "dataset-adapter-guide") {
    modal({
      title: "数据集适配器契约",
      subtitle: "目录卡片与结果指标都由同一份注册信息驱动",
      wide: true,
      body: `
        <div class="grid grid-3">
          ${metricCard("解析来源", "parse()", "<span>文件、仓库或远端 API</span>", "database")}
          ${metricCard("校验字段", "validate()", "<span>标准字段 + 扩展 JSONB</span>", "shield", "success")}
          ${metricCard("注册指标", "metrics[]", "<span>指标口径与展示形态</span>", "sparkles", "violet")}
        </div>
        <div class="banner" style="margin-top:16px">${icon("boxes", 15)}<div>目录不依赖 SWE-bench 字段：卡片读取名称、任务族、环境形态、版本、用例数、核心指标和接入状态，新增数据集类型只注册元数据。</div></div>
        <pre class="code-block" style="margin-top:14px">{
  "type": "terminal-bench",
  "category": "终端与工具",
  "environment": "container",
  "primary_metric": "task_completion_rate",
  "adapter_version": "1.0.0"
}</pre>
      `,
      footer: `<button class="btn btn-primary" data-action="close-modal">关闭</button>`,
    });
    return;
  }
  if (action === "refresh-dataset") {
    ui.datasetLoading = true;
    render();
    window.setTimeout(() => {
      ui.datasetLoading = false;
      if (currentRoute().path.startsWith("/datasets/")) render();
      toast("数据集版本已同步");
    }, 900);
    return;
  }
  if (action === "case-preview") {
    modal({
      title: target.dataset.case,
      subtitle: "用例预览 · SWE-bench Verified",
      wide: true,
      body: `
        <div class="grid grid-2">
          <div><div class="detail-section-title">题面</div><p class="small">修复 QuerySet 在特定过滤链路下产生的回归，并确保既有的数据库行为与异常语义不发生改变。</p><div class="detail-section-title">环境</div><div class="row"><span class="tag tag-neutral">python 3.11</span><span class="tag tag-neutral">ubuntu 22.04</span><span class="tag tag-neutral">docker</span></div></div>
          <div><div class="detail-section-title">判分命令</div><pre class="code-block">/opt/swebench/run_eval.sh --instance ${esc(target.dataset.case)}</pre><div class="detail-section-title">指标映射</div><div class="summary-item"><span class="summary-label">resolved</span><span class="summary-value">1 / 0</span></div></div>
        </div>
      `,
      footer: `<button class="btn" data-action="close-modal">关闭</button>`,
    });
    return;
  }
  if (action === "open-asset-source") return openAssetSourceModal();
  if (action === "asset-parser-guide") return openAssetParserGuide();
  if (action === "scan-git-assets") {
    const modalRoot = document.querySelector(".modal");
    ui.assetWizard.repoUrl = modalRoot?.querySelector("#wizard-repo-url")?.value.trim() || ui.assetWizard.repoUrl;
    ui.assetWizard.defaultRef = modalRoot?.querySelector("#wizard-default-ref")?.value.trim() || ui.assetWizard.defaultRef;
    ui.assetWizard.scanPath = modalRoot?.querySelector("#wizard-scan-path")?.value.trim() || ui.assetWizard.scanPath;
    if (!ui.assetWizard.repoUrl || !ui.assetWizard.defaultRef || !ui.assetWizard.scanPath) {
      toast("仓库、默认分支和扫描路径不能为空", true);
      return;
    }
    const normalizedRepo = ui.assetWizard.repoUrl.toLowerCase();
    const source = normalizedRepo.includes("chenmr0") || normalizedRepo.includes("codespec-cli")
      ? assetSourceById("codespec")
      : normalizedRepo.includes("openspec")
        ? assetSourceById("openspec")
        : normalizedRepo.includes("acme/agent-assets")
          ? assetSourceById("team-assets")
          : assetSourceById("superpowers");
    if (source.runtime) {
      ui.assetWizard.runtimeEnabled = true;
      ui.assetWizard.installCommand = source.runtime.installCommand;
      ui.assetWizard.initCommand = source.runtime.initCommand;
      ui.assetWizard.loadTestPassed = false;
      ui.assetWizard.loadTestResult = null;
    }
    const token = ++ui.assetWizard.scanToken;
    ui.assetWizard.scanning = true;
    ui.assetWizard.scanned = false;
    ui.assetWizard.assets = [];
    openAssetSourceModal(false);
    window.setTimeout(() => {
      if (token !== ui.assetWizard.scanToken) return;
      const assets = source.cliSource ? [] : source.assets.map((asset) => ({ ...asset, source: "git" }));
      ui.assetWizard.scannedSource = source.id;
      ui.assetWizard.staticEmpty = Boolean(source.cliSource);
      ui.assetWizard.assets = assets;
      ui.assetWizard.selectedPaths =
        ui.assetWizard.selectionMode === "directory"
          ? assets.map((asset) => asset.path)
          : assets.filter((asset) => asset.selected).map((asset) => asset.path);
      ui.assetWizard.scanning = false;
      ui.assetWizard.scanned = true;
      openAssetSourceModal(false);
      toast(`扫描完成：发现 ${assets.length} 个资产`);
    }, 650);
    return;
  }
  if (action === "toggle-wizard-asset") {
    const path = target.dataset.path;
    ui.assetWizard.selectionMode = "explicit";
    ui.assetWizard.selectedPaths = ui.assetWizard.selectedPaths.includes(path)
      ? ui.assetWizard.selectedPaths.filter((item) => item !== path)
      : [...ui.assetWizard.selectedPaths, path];
    openAssetSourceModal(false);
    return;
  }
  if (action === "remove-wizard-asset") {
    const path = target.dataset.path;
    ui.assetWizard.selectionMode = "explicit";
    ui.assetWizard.assets = ui.assetWizard.assets.filter((asset) => asset.path !== path);
    ui.assetWizard.selectedPaths = ui.assetWizard.selectedPaths.filter((item) => item !== path);
    openAssetSourceModal(false);
    toast("已从本次导入中移除");
    return;
  }
  if (action === "show-manual-asset") {
    ui.assetWizard.showManual = true;
    openAssetSourceModal(false);
    window.setTimeout(() => document.querySelector("#manual-asset-path")?.focus(), 0);
    return;
  }
  if (action === "close-manual-asset") {
    ui.assetWizard.showManual = false;
    openAssetSourceModal(false);
    return;
  }
  if (action === "wizard-page") {
    ui.assetWizard.page = Number(target.dataset.page);
    openAssetSourceModal(false);
    return;
  }
  if (action === "add-manual-asset") {
    const modalRoot = document.querySelector(".modal");
    const path = modalRoot?.querySelector("#manual-asset-path")?.value.trim();
    const type = modalRoot?.querySelector("#manual-asset-type")?.value || "skill";
    if (!path) {
      toast("请输入资产路径", true);
      return;
    }
    if (ui.assetWizard.assets.some((asset) => asset.path === path)) {
      toast("该路径已在扫描结果中", true);
      return;
    }
    const name = path.split("/").filter(Boolean).at(-1).replace(/\.md$/, "");
    ui.assetWizard.assets.unshift({ id: `manual-${Date.now()}`, type, name, path, source: "manual" });
    ui.assetWizard.selectedPaths.push(path);
    ui.assetWizard.selectionMode = "explicit";
    ui.assetWizard.showManual = false;
    ui.assetWizard.page = 1;
    openAssetSourceModal(false);
    toast("已手动添加资产");
    return;
  }
  if (action === "wizard-load-test") {
    const modalRoot = document.querySelector(".modal");
    ui.assetWizard.installCommand = modalRoot?.querySelector("#wizard-install-command")?.value.trim() || ui.assetWizard.installCommand;
    ui.assetWizard.initCommand = modalRoot?.querySelector("#wizard-init-command")?.value.trim() || ui.assetWizard.initCommand;
    if (!ui.assetWizard.runtimeEnabled) {
      toast("请先启用运行时前置", true);
      return;
    }
    if (!ui.assetWizard.installCommand || !ui.assetWizard.initCommand) {
      toast("请填写安装与初始化命令", true);
      return;
    }
    ui.assetWizard.loadTesting = true;
    ui.assetWizard.loadTestPassed = false;
    openAssetSourceModal(false);
    window.setTimeout(() => {
      const source = assetSourceById(ui.assetWizard.scannedSource);
      const generatedCommands = source?.runtime?.generatedCommands ?? 6;
      const generatedSkills = source?.runtime?.generatedSkills ?? 0;
      const generatedAgents = source?.runtime?.generatedAgents ?? 0;
      ui.assetWizard.loadTesting = false;
      ui.assetWizard.loadTestPassed = true;
      ui.assetWizard.loadTestResult = { generatedCommands, generatedSkills, generatedAgents, durationSeconds: 42 };
      if (source?.cliSource) {
        const assets = source.assets.map((asset) => ({ ...asset, source: "generated" }));
        ui.assetWizard.assets = assets;
        ui.assetWizard.selectedPaths = assets.map((asset) => asset.path);
        ui.assetWizard.selectionMode = "directory";
        ui.assetWizard.staticEmpty = false;
      }
      openAssetSourceModal(false);
      toast(`加载测试通过：生成 ${generatedSkills} 个 Skill / ${generatedCommands} 个 Command / ${generatedAgents} 个 Agent`);
    }, 1500);
    return;
  }
  if (action === "run-load-test") {
    const source = assetSourceById(target.dataset.source);
    if (!source || !source.runtime) return;
    source.runtime.status = "testing";
    render();
    window.setTimeout(() => {
      source.runtime.status = "passed";
      source.runtime.durationSeconds = 42;
      source.status = "ready";
      render();
      toast(`${source.name}：加载测试通过，生成 ${source.runtime.generatedCommands} 个 Command`);
    }, 1500);
    return;
  }
  if (action === "save-asset-source") {
    if (!ui.assetWizard.scanned || !ui.assetWizard.selectedPaths.length) {
      toast("请先扫描并至少选择一个资产", true);
      return;
    }
    if (ui.assetWizard.runtimeEnabled && !ui.assetWizard.loadTestPassed) {
      toast("请先通过加载测试", true);
      return;
    }
    const runtime = ui.assetWizard.runtimeEnabled
      ? {
          installCommand: ui.assetWizard.installCommand,
          initCommand: ui.assetWizard.initCommand,
          status: "passed",
          durationSeconds: ui.assetWizard.loadTestResult?.durationSeconds ?? 42,
          generatedCommands: ui.assetWizard.loadTestResult?.generatedCommands ?? 6,
          generatedSkills: ui.assetWizard.loadTestResult?.generatedSkills ?? 0,
          generatedAgents: ui.assetWizard.loadTestResult?.generatedAgents ?? 0,
        }
      : undefined;
    const selected = ui.assetWizard.assets.filter((asset) => ui.assetWizard.selectedPaths.includes(asset.path));
    const repoPath = ui.assetWizard.repoUrl.replace(/\.git$/, "").replace(/\/$/, "").split("/");
    const repoName = repoPath.at(-1) || "Custom Assets";
    const name = mock.assetSources.some((source) => source.name === repoName) ? `${repoName} · Custom` : repoName;
    const counts = {
      skill: selected.filter((asset) => asset.type === "skill").length,
      command: selected.filter((asset) => asset.type === "command").length,
      subagent: selected.filter((asset) => asset.type === "subagent").length,
    };
    mock.assetSources.push({
      id: `custom-${Date.now()}`,
      name,
      repoUrl: ui.assetWizard.repoUrl,
      defaultRef: ui.assetWizard.defaultRef,
      scanPath: ui.assetWizard.scanPath,
      selection: ui.assetWizard.selectionMode,
      status: "ready",
      commit: "b7d19c4",
      adapter: "Auto-discovered Agent Assets",
      description: "通过自动扫描与手动调整生成的 Git 资产源。",
      assets: selected,
      counts,
      ...(runtime ? { runtime } : {}),
      note: runtime ? "运行时前置已通过加载测试；结果随快照冻结。" : "保存时按当前 Ref 固定资产快照。",
    });
    ui.assetWizard.scanned = false;
    ui.assetWizard.assets = [];
    ui.assetWizard.selectedPaths = [];
    ui.assetWizard.runtimeEnabled = false;
    ui.assetWizard.loadTestPassed = false;
    ui.assetWizard.loadTestResult = null;
    closeOverlay();
    if (currentRoute().path === "/assets") render();
    toast(`已保存 ${selected.length} 个 Agent 资产`);
    return;
  }
  if (action === "asset-source-detail") {
    return openAssetSourceDetail(target.dataset.source);
  }
  if (action === "scan-asset-source") {
    const source = assetSourceById(target.dataset.source);
    if (ui.newEval.assetSource === source.id) {
      ui.newEval.assetVerifiedRef = ui.newEval.assetRef;
      ui.newEval.assetCommit = source.commit;
    }
    closeOverlay();
    toast(`${source.name} 已扫描到 @${source.commit}`);
    if (currentRoute().path === "/evals/new") render();
    return;
  }
  if (action === "use-asset-source") {
    const source = assetSourceById(target.dataset.source);
    ui.newEval.assetSource = source.id;
    ui.newEval.assetRef = source.defaultRef;
    ui.newEval.assetVerifiedRef = source.defaultRef;
    ui.newEval.assetCommit = source.commit;
    ui.newEval.selectedAssets = source.assets.filter((asset) => asset.selected).map((asset) => asset.id);
    ui.newEval.assetPage = 1;
    ui.newEval.assetTypeFilter = "all";
    ui.newEvalStep = 2;
    closeOverlay();
    go("/evals/new");
    return;
  }
  if (action === "select-asset-source") {
    const source = assetSourceById(value);
    ui.newEval.assetSource = source.id;
    ui.newEval.assetRef = source.defaultRef;
    ui.newEval.assetVerifiedRef = source.defaultRef;
    ui.newEval.assetCommit = source.commit;
    ui.newEval.selectedAssets = source.assets.filter((asset) => asset.selected).map((asset) => asset.id);
    ui.newEval.assetPage = 1;
    ui.newEval.assetTypeFilter = "all";
    render({ preserveScroll: true });
    return;
  }
  if (action === "toggle-asset") {
    const assetId = target.dataset.asset;
    ui.newEval.selectedAssets = ui.newEval.selectedAssets.includes(assetId)
      ? ui.newEval.selectedAssets.filter((id) => id !== assetId)
      : [...ui.newEval.selectedAssets, assetId];
    render({ preserveScroll: true });
    return;
  }
  if (action === "asset-type-filter") {
    ui.newEval.assetTypeFilter = value;
    ui.newEval.assetPage = 1;
    render({ preserveScroll: true });
    return;
  }
  if (action === "select-all-assets") {
    const source = assetSourceById(ui.newEval.assetSource);
    const filtered = source.assets.filter((asset) => ui.newEval.assetTypeFilter === "all" || asset.type === ui.newEval.assetTypeFilter);
    ui.newEval.selectedAssets = [...new Set([...ui.newEval.selectedAssets, ...filtered.map((asset) => asset.id)])];
    render({ preserveScroll: true });
    toast(`已选择 ${filtered.length} 个资产`);
    return;
  }
  if (action === "clear-all-assets") {
    ui.newEval.selectedAssets = [];
    render({ preserveScroll: true });
    return;
  }
  if (action === "asset-page") {
    ui.newEval.assetPage = Number(target.dataset.page);
    render({ preserveScroll: true });
    return;
  }
  if (action === "scan-assets") {
    if (!ui.newEval.assetRef.trim()) {
      toast("Agent 版本不能为空", true);
      return;
    }
    const source = assetSourceById(ui.newEval.assetSource);
    ui.newEval.assetVerifiedRef = ui.newEval.assetRef.trim();
    ui.newEval.assetCommit = ui.newEval.assetVerifiedRef === source.defaultRef ? source.commit : "c41e8a2";
    render({ preserveScroll: true });
    toast(`已按 ${ui.newEval.assetVerifiedRef} 解析资产并生成快照`);
    return;
  }

  if (action === "image-check-toggle") {
    ui.importImageCheck = ui.importImageCheck === "failed" ? "passed" : "failed";
    render({ preserveScroll: true });
    toast(ui.importImageCheck === "passed" ? "已模拟：所有用例镜像可用" : "已模拟：镜像缺失，生成版本被阻断");
    return;
  }
  if (action === "image-check-recheck") {
    toast("正在按配置顺序重新探测公开镜像源…");
    setTimeout(() => {
      if (currentRoute().path !== "/datasets/import" || ui.importStep !== 2) return;
      render({ preserveScroll: true });
      toast(ui.importImageCheck === "passed" ? "镜像检查通过" : "仍未找到部分镜像，请补充镜像源");
    }, 700);
    return;
  }
  if (action === "image-source-move") {
    const index = Number.parseInt(target.dataset.index || "-1", 10);
    const direction = target.dataset.direction;
    const next = direction === "up" ? index - 1 : index + 1;
    if (index >= 0 && next >= 0 && next < ui.imageSources.length) {
      [ui.imageSources[index], ui.imageSources[next]] = [ui.imageSources[next], ui.imageSources[index]];
      ui.imageSourcesDirty = true;
      render();
    }
    return;
  }
  if (action === "image-source-toggle") {
    const index = Number.parseInt(target.dataset.index || "-1", 10);
    if (ui.imageSources[index]) {
      ui.imageSources[index].enabled = !ui.imageSources[index].enabled;
      ui.imageSourcesDirty = true;
      render();
    }
    return;
  }
  if (action === "image-source-remove") {
    const index = Number.parseInt(target.dataset.index || "-1", 10);
    if (ui.imageSources.length <= 1) {
      toast("至少保留一个镜像源", true);
      return;
    }
    if (ui.imageSources[index]) {
      ui.imageSources.splice(index, 1);
      ui.imageSourcesDirty = true;
      render();
    }
    return;
  }
  if (action === "image-source-add") {
    if (ui.imageSources.some((source) => source.id === "acr-public")) {
      toast("示例源已存在");
      return;
    }
    ui.imageSources.push({ id: "acr-public", name: "ACR 公开仓库", registry: "crpi-asv0cbh8pj2ubw6j-vpc.cn-hangzhou.personal.cr.aliyuncs.com", prefix: "shadow_azure", enabled: true, builtin: false });
    ui.imageSourcesDirty = true;
    render();
    toast("已添加示例镜像源，保存后生效");
    return;
  }
  if (action === "image-source-save") {
    ui.imageSourcesDirty = false;
    toast("镜像源配置已保存；下一次导入校验使用新顺序");
    return;
  }
  if (action === "image-source-reset") {
    ui.imageSources = DEFAULT_IMAGE_SOURCES.map((source) => ({ ...source }));
    ui.imageSourcesDirty = false;
    render();
    toast("已恢复部署默认源");
    return;
  }
  if (action === "image-source-config") {
    modal({
      title: "公开镜像源配置",
      subtitle: "按顺序探测；全部不可用时阻止生成数据集版本",
      body: `
        <div class="stack">
          <div class="review-box">
            <div class="row-between"><div><strong>1 · Docker Hub</strong><div class="small muted mono">registry-1.docker.io</div></div><span class="tag tag-success">已启用</span></div>
            <div class="row-between" style="margin-top:10px"><div><strong>2 · DaoCloud</strong><div class="small muted mono">docker.m.daocloud.io</div></div><span class="tag tag-success">已启用</span></div>
            <div class="row-between" style="margin-top:10px"><div><strong>3 · 阿里云加速</strong><div class="small muted mono">&lt;id&gt;.mirror.aliyuncs.com</div></div><span class="tag tag-success">已启用</span></div>
            <div class="row-between" style="margin-top:10px"><div><strong>4 · GHCR</strong><div class="small muted mono">ghcr.io</div></div><span class="tag tag-success">已启用</span></div>
          </div>
          <div class="banner warning">${icon("alert", 15)}<div>按顺序探测；某个源 404/超时会继续下一个。全部不可用时，数据集导入会被阻断。公开源只读，不支持在这里匿名访问私有镜像。</div></div>
          <div class="banner">${icon("help", 15)}<div>添加自定义源、认证信息和限速策略由管理员配置；原型暂不展开。</div></div>
        </div>
      `,
      footer: `<button class="btn" data-action="close-modal">关闭</button><button class="btn btn-primary" data-action="close-modal">保存配置</button>`,
    });
    return;
  }
  if (action === "import-next") {
    ui.importStep = 2;
    render();
    return;
  }
  if (action === "import-prev") {
    ui.importStep = Math.max(1, ui.importStep - 1);
    render();
    return;
  }
  if (action === "import-start") {
    ui.importStep = 3;
    ui.importProgress = 8;
    render();
    clearInterval(ui.importTimer);
    ui.importTimer = setInterval(() => {
      ui.importProgress = Math.min(100, ui.importProgress + 11);
      if (currentRoute().path === "/datasets/import" && ui.importStep === 3) render();
      if (ui.importProgress >= 100) {
        clearInterval(ui.importTimer);
        toast("数据集版本已生成");
      }
    }, 260);
    return;
  }
  if (action === "import-finish") {
    clearInterval(ui.importTimer);
    ui.importStep = 1;
    ui.importProgress = 0;
    go("/datasets/swebench-verified");
    return;
  }
  if (action === "simulate-upload") {
    toast("已载入 swebench_verified_202610.jsonl");
    return;
  }

  if (action === "clear-model-filter") {
    ui.modelFilter = "";
    render();
    return;
  }
  if (action === "open-credential") return openCredentialDrawer();
  if (action === "save-credential") {
    closeOverlay();
    toast("凭据验证通过并已加密保存");
    return;
  }
  if (action === "replace-credential") {
    modal({
      title: `替换 ${target.dataset.name} API Key`,
      subtitle: "旧 Key 会在验证新 Key 后失效",
      body: `<div class="field"><label class="required">新 API Key</label><input class="input mono" type="password" placeholder="sk-..." /><span class="hint">保存后不会再次显示完整值。</span></div><div class="banner warning" style="margin-top:14px">${icon("alert", 15)}<div>正在运行的评测使用短期凭据，不会受到影响。</div></div>`,
      footer: `<button class="btn" data-action="close-modal">取消</button><button class="btn btn-primary" data-action="save-credential">验证并替换</button>`,
    });
    return;
  }
  if (action === "delete-credential") {
    modal({
      title: `删除 ${target.dataset.name} 凭据？`,
      subtitle: "历史评测仍会保留模型名与用量快照",
      body: `<div class="danger-illustration">${icon("alert", 20)}</div><p class="small">删除后无法再发起使用此凭据的评测。已在运行的任务不受影响。</p>`,
      footer: `<button class="btn" data-action="close-modal">取消</button><button class="btn btn-danger-solid" data-action="confirm-delete-credential">确认删除</button>`,
    });
    return;
  }
  if (action === "confirm-delete-credential") {
    closeOverlay();
    toast("凭据已删除");
    return;
  }
  if (action === "test-all-credentials") {
    toast("5 个模型凭据均验证通过");
    return;
  }
  if (action === "toggle-switch") {
    target.classList.toggle("on");
    return;
  }
  if (action === "resource-tab") {
    ui.resourceTab = target.dataset.tab;
    render();
    return;
  }
  if (action === "open-pool") return openPoolDrawer();
  if (action === "open-connection") {
    drawer({
      title: "新建资源连接",
      subtitle: "租户级凭证，可被多个资源池复用",
      body: `<div class="field" style="margin-bottom:14px"><label class="required">供应商</label><select class="select"><option>阿里云 ECS</option><option>GitHub Actions</option><option>自定义 Runner 组</option></select></div><div class="field" style="margin-bottom:14px"><label class="required">连接名称</label><input class="input" value="Aliyun ECS · Staging" /></div><div class="field-row"><div class="field"><label>区域</label><input class="input" value="cn-hangzhou" /></div><div class="field"><label>权限范围</label><input class="input" value="ECS Spot only" /></div></div><div class="field" style="margin-top:14px"><label class="required">Access Key ID</label><input class="input mono" placeholder="LTAI..." /></div><div class="field" style="margin-top:14px"><label class="required">Access Key Secret</label><input class="input mono" type="password" placeholder="••••••••" /></div><div class="banner" style="margin-top:16px">${icon("shield", 15)}<div>建议创建只允许竞价实例创建、释放和查询的 RAM 子账号。</div></div>`,
      footer: `<button class="btn" data-action="close-modal">取消</button><button class="btn btn-primary" data-action="save-connection">只读验证并保存</button>`,
    });
    return;
  }
  if (action === "save-connection") {
    closeOverlay();
    toast("资源连接验证通过");
    return;
  }
  if (action === "save-pool") {
    const allowedModes = {
      github: ["self-hosted", "runner-group"],
      aliyun: ["spot", "on-demand", "subscription"],
    };
    if (!ui.poolConnection || !allowedModes[ui.poolConnection]?.includes(ui.poolSupplyMode)) {
      toast("资源连接与供给模式不兼容，请重新选择", true);
      return;
    }
    closeOverlay();
    toast("资源池已保存，连接能力校验通过");
    return;
  }
  if (action === "pool-detail") {
    const isMac = target.dataset.pool === "mac";
    modal({
      title: isMac ? "Mac mini · M4" : "Linux Spot Pool",
      subtitle: isMac ? "自有机器注册 · tart 虚机隔离" : "阿里云竞价实例 · 自动扩容",
      wide: true,
      body: `<div class="grid grid-4">${metricCard("在线 Runner", isMac ? "4 / 4" : "6 / 8", "<span>临时注册</span>", "server", "success")}${metricCard("执行中", isMac ? "3" : "5", "<span>单 Runner 单 job</span>", "cpu")}${metricCard("今日成本", isMac ? "¥0" : "¥22.10", "<span>按机时计费</span>", "cloud", "warning")}${metricCard("最近心跳", "4s", "<span>全部正常</span>", "shield", "violet")}</div><div class="banner" style="margin-top:16px">${icon("shield", 15)}<div>${isMac ? "Runner 使用 ephemeral 模式，任务结束自动注销；用例运行在独立 tart 虚机中。" : "竞价实例被回收时，调度器会自动重试中断用例，避免重复结果。"}</div></div>`,
      footer: `<button class="btn" data-action="close-modal">关闭</button><button class="btn btn-primary" data-action="test-pool">测试供给</button>`,
    });
    return;
  }
  if (action === "test-pool") {
    closeOverlay();
    toast("测试实例已创建、注册并正常释放");
    return;
  }
  if (action === "refresh-runners") {
    toast("Runner 心跳已刷新");
    return;
  }
  if (action === "request-access") {
    modal({
      title: "申请资源连接权限",
      subtitle: "当前角色：平台管理员（不含云账号密钥权限）",
      body: `<div class="field"><label>申请范围</label><select class="select"><option>查看并轮换 Aliyun ECS · Production</option><option>仅查看连接状态</option></select></div><div class="field" style="margin-top:14px"><label>申请理由</label><textarea class="textarea" rows="4" placeholder="说明需要访问云账号凭据的原因"></textarea></div>`,
      footer: `<button class="btn" data-action="close-modal">取消</button><button class="btn btn-primary" data-action="send-access-request">提交申请</button>`,
    });
    return;
  }
  if (action === "send-access-request") {
    closeOverlay();
    toast("权限申请已提交给组织 Owner");
    return;
  }

  if (action === "template-detail") {
    go(`/evals/templates/${target.dataset.template}`);
    return;
  }
  if (action === "template-api") {
    openTemplateApi(target.dataset.template);
    return;
  }
  if (action === "template-history") {
    ui.templateHistory.status = "all";
    ui.templateHistory.page = 1;
    openTemplateHistory(target.dataset.template);
    return;
  }
  if (action === "template-history-page") {
    ui.templateHistory.page = Number(target.dataset.page) || 1;
    openTemplateHistory(ui.templateHistory.templateId);
    return;
  }
  if (action === "template-history-filter-reset") {
    ui.templateHistory.status = "all";
    ui.templateHistory.page = 1;
    openTemplateHistory(ui.templateHistory.templateId);
    return;
  }
  if (action === "template-launch") {
    openTemplateLaunch(target.dataset.template);
    return;
  }
  if (action === "template-enable") {
    const template = ui.templates.find((item) => item.id === target.dataset.template);
    if (!template || template.enabled) return;
    template.enabled = true;
    template.updated = "刚刚";
    toast(`模板「${template.name}」已启用`);
    render({ preserveScroll: true });
    return;
  }
  if (action === "template-delete") {
    openTemplateDelete(target.dataset.template);
    return;
  }
  if (action === "confirm-template-delete") {
    const template = ui.templates.find((item) => item.id === target.dataset.template);
    if (!template) {
      closeOverlay();
      return;
    }
    ui.templates = ui.templates.filter((item) => item.id !== template.id);
    ui.templateHistory.templateId = null;
    closeOverlay();
    toast(`模板「${template.name}」已删除`);
    render({ preserveScroll: true });
    return;
  }
  if (action === "template-page") {
    ui.templatePage = Number(target.dataset.page) || 1;
    render({ preserveScroll: true });
    return;
  }
  if (action === "template-clear-filters") {
    ui.templateSearch = "";
    ui.templateStatus = "all";
    ui.templatePage = 1;
    render();
    return;
  }
  if (action === "confirm-template-launch") {
    const template = evalTemplateById(target.dataset.template);
    if (templateDigestBlockers(template).length) {
      openTemplateLaunch(template.id, { failed: true });
      return;
    }
    startTemplateLaunch(template.id);
    return;
  }
  if (action === "close-launch-progress") {
    const running = templateLaunchProgress?.status === "running";
    closeOverlay();
    if (running) toast("启动已转入后台，完成后会出现在评测列表");
    return;
  }
  if (action === "template-launch-view") {
    if (!templateLaunchProgress || templateLaunchProgress.status !== "done") return;
    openCreatedLaunchRun();
    return;
  }
  if (action === "new-template") {
    ui.newEvalStep = 1;
    ui.newEval.saveAsTemplate = true;
    ui.newEval.templateName = "日常回归 · Verified";
    ui.newEval.templateSaveAttempted = false;
    go("/evals/new?mode=template");
    return;
  }
  if (action === "toggle-save-template") {
    ui.newEval.saveAsTemplate = !ui.newEval.saveAsTemplate;
    ui.newEval.templateSaveAttempted = false;
    render({ preserveScroll: true });
    return;
  }
  if (action === "save-template") {
    if (ui.newEval.credentialMode !== "existing") {
      toast("模板必须引用已保存的模型凭据，临时凭据不能复用", true);
      return;
    }
    if (!ui.newEval.templateName.trim()) {
      toast("请填写模板名称", true);
      return;
    }
    if (ui.newEval.assetRef !== ui.newEval.assetVerifiedRef) {
      toast("请先读取并确认当前 Agent 版本下的资产", true);
      return;
    }
    if (newEvalDigestBlockers().length) {
      ui.newEval.templateSaveAttempted = true;
      render({ preserveScroll: true });
      return;
    }
    const template = createTemplateFromWizard();
    ui.newEval.saveAsTemplate = false;
    ui.newEval.templateSaveAttempted = false;
    ui.newEvalStep = 1;
    ui.templateSearch = "";
    ui.templateStatus = "all";
    ui.templatePage = 1;
    toast(`模板「${template.name}」已保存，可在模板列表一键启动`);
    go("/evals/templates");
    return;
  }

  if (action === "select-dataset") {
    ui.newEval.dataset = value;
    ui.newEval.templateSaveAttempted = false;
    render();
    return;
  }
  if (action === "select-agent") {
    ui.newEval.agent = value;
    render();
    return;
  }
  if (action === "credential-mode") {
    ui.newEval.credentialMode = value;
    render();
    return;
  }
  if (action === "select-pool") {
    ui.newEval.pool = value;
    render();
    return;
  }
  if (action === "toggle-self-evolution") {
    ui.newEval.selfEvolution.enabled = !ui.newEval.selfEvolution.enabled;
    render();
    return;
  }
  if (action === "toggle-attempt-retry") {
    ui.newEval.attemptRetry.enabled = !ui.newEval.attemptRetry.enabled;
    render({ preserveScroll: true });
    return;
  }
  if (action === "eval-next") {
    if (ui.newEvalStep === 2 && ui.newEval.assetRef !== ui.newEval.assetVerifiedRef) {
      toast("请先读取并确认当前 Agent 版本下的资产", true);
      return;
    }
    if (ui.newEvalStep === 3 && ui.newEval.selfEvolution.enabled) {
      const config = ui.newEval.selfEvolution;
      if (!config.baseUrl.trim() || !config.workspaceId.trim() || !config.token.trim()) {
        toast("启用自进化上报后，平台地址、工作区 ID 与上报令牌均为必填", true);
        return;
      }
    }
    ui.newEvalStep = Math.min(4, ui.newEvalStep + 1);
    render();
    return;
  }
  if (action === "eval-prev") {
    ui.newEvalStep = Math.max(1, ui.newEvalStep - 1);
    render();
    return;
  }
  if (action === "image-prep-retry") {
    closeOverlay();
    startImagePrep();
    return;
  }
  if (action === "image-prep-recheck") {
    resetImagePrep();
    return;
  }
  if (action === "image-prep-detail") {
    openImagePrepDetail();
    return;
  }
  if (action === "start-eval") {
    if (ui.newEval.credentialMode !== "existing" && ui.newEval.saveAsTemplate) {
      toast("模板必须引用已保存的模型凭据；请改用已保存凭据或取消保存模板", true);
      return;
    }
    if (ui.newEval.saveAsTemplate && !ui.newEval.templateName.trim()) {
      toast("请填写模板名称", true);
      return;
    }
    if (!imagePrepSummary().allReady) {
      toast("镜像尚未就绪，启动已暂停；请等待后台准备完成或重试失败镜像", true);
      return;
    }
    modal({
      title: "启动这次评测？",
      subtitle: "将占用 Linux Spot Pool 并产生模型费用",
      body: `<div class="review-box"><div class="summary-item"><span class="summary-label">用例数量</span><span class="summary-value">500</span></div><div class="summary-item"><span class="summary-label">预计费用</span><span class="summary-value">¥126–158</span></div><div class="summary-item"><span class="summary-label">预计耗时</span><span class="summary-value">2h 30m</span></div><div class="summary-item"><span class="summary-label">失败重试</span><span class="summary-value">${attemptRetryState().short}</span></div>${ui.newEval.saveAsTemplate ? `<div class="summary-item"><span class="summary-label">同时保存模板</span><span class="summary-value">${esc(ui.newEval.templateName)}</span></div>` : ""}</div><div class="banner warning" style="margin-top:14px">${icon("alert", 15)}<div>如果没有空闲 Runner，任务会先在 GitHub Actions 侧排队，最长等待 24 小时。${attemptRetryState().enabled ? "" : " 重试已关闭，失败或超时的用例不会自动重试。"}</div></div>`,
      footer: `<button class="btn" data-action="close-modal">再检查一下</button><button class="btn btn-primary" data-action="confirm-start-eval">${icon("play", 13)} 确认启动</button>`,
    });
    return;
  }
  if (action === "confirm-start-eval") {
    let launchedTemplate = null;
    if (ui.newEval.saveAsTemplate) {
      if (ui.newEval.credentialMode !== "existing") {
        toast("模板必须引用已保存的模型凭据，临时凭据不能复用", true);
        return;
      }
      launchedTemplate = createTemplateFromWizard();
      ui.newEval.saveAsTemplate = false;
    }
    closeOverlay();
    ui.newEvalStep = 1;
    toast(launchedTemplate ? `评测已创建，模板「${launchedTemplate.name}」已保存` : "评测已创建，正在派发第一批用例");
    go(launchedTemplate ? `/evals/eval-001?fromTemplate=${launchedTemplate.id}` : "/evals/eval-001");
    return;
  }
  if (action === "cancel-eval") return openCancelEval();
  if (action === "confirm-cancel-eval") {
    closeOverlay();
    toast("评测取消请求已发送给调度器");
    return;
  }
  if (action === "retry-failed") {
    toast("已重试 7 个失败用例");
    return;
  }
  if (action === "rerun-eval") {
    ui.newEvalStep = 4;
    go("/evals/new");
    return;
  }
  if (action === "compare-run") {
    modal({
      title: "与基线对比",
      subtitle: "同数据集、同 Agent 组合的上一次评测",
      body: `<div class="grid grid-3">${metricCard("解决率", "+2.1pp", "<span>38.7% vs 36.6%</span>", "sparkles", "violet")}${metricCard("平均 Token", "-11.4%", "<span>更少上下文消耗</span>", "cpu", "success")}${metricCard("平均成本", "-8.7%", "<span>¥0.32 vs ¥0.35</span>", "database", "warning")}</div><div class="banner" style="margin-top:16px">${icon("sparkles", 15)}<div>提升主要来自 Codex 规划阶段更少的无效工具调用；中高难度用例的提升幅度更明显。</div></div>`,
      footer: `<button class="btn" data-action="close-modal">关闭</button>`,
    });
    return;
  }
  if (action === "case-filter") {
    ui.caseFilter = value;
    ui.casePage = 1;
    render();
    return;
  }
  if (action === "case-filter-failed") {
    ui.caseFilter = "failed";
    ui.casePage = 1;
    const evalId = currentRoute().parts[1] || "eval-001";
    go(`/evals/${evalId}?tab=cases`);
    return;
  }
  if (action === "case-page") {
    ui.casePage = Number(target.dataset.page);
    render();
    return;
  }
  if (action === "export-cases") {
    toast("已按当前筛选条件生成 CSV 导出任务");
    return;
  }
  if (action === "select-span" || action === "select-tree-span") {
    ui.traceSpan = target.dataset.span;
    render();
    return;
  }
  if (action === "trace-filter") {
    ui.traceFilter = value;
    render();
    return;
  }
  if (action === "download-trace") {
    toast("已生成原始会话文件的限时下载地址");
    return;
  }
  if (action === "open-trace-export") {
    const caseId = decodeURIComponent(currentRoute().parts.slice(2).join("/")) || "django__django-11019";
    modal({
      title: "下载轨迹包",
      subtitle: `当前会话组 · sess_01J9K4F8Q6 · ${caseId}`,
      wide: true,
      className: "trace-export-modal",
      body: `
        <div class="banner">${icon("shield", 15)}<div><strong>主 Agent 与全部子 Agent 打包下载。</strong> 原始会话文件会打进同一个 ZIP，不重新序列化，保留原生 JSONL；未关联会话会在清单中标记。</div></div>
        <div class="export-stats">
          <div class="export-stat"><strong>1</strong><span>主 Agent</span></div>
          <div class="export-stat"><strong>1</strong><span>子 Agent</span></div>
          <div class="export-stat"><strong>3</strong><span>原始文件</span></div>
          <div class="export-stat"><strong>1.8 MB</strong><span>ZIP 预估</span></div>
        </div>
        <div class="export-section">
          <div class="export-section-head">包含的会话<span class="muted">2</span></div>
          <div class="export-session-list">
            <div class="export-session">
              <span class="tree-type agent">A</span>
              <div class="export-session-main"><div class="export-session-name">Main agent</div><div class="export-session-meta">主 Agent · sess_01J9K4F8Q6 · 17 spans</div></div>
              <span class="tag tag-violet">主 Agent</span>
              <span class="export-session-size">2 个文件 · 1.2 MB</span>
            </div>
            <div class="export-session">
              <span class="tree-type agent">A</span>
              <div class="export-session-main"><div class="export-session-name">test_runner</div><div class="export-session-meta">子 Agent · parent sess_01J9K4F8Q6 · 4 spans</div></div>
              <span class="tag tag-primary">子 Agent</span>
              <span class="export-session-size">1 个文件 · 612 KB</span>
            </div>
          </div>
          <div class="small muted" style="margin-top:7px">从子 Agent 会话发起下载时，仍会导出它所属的完整会话组，避免只拿到半条轨迹。</div>
        </div>
        <div class="export-section">
          <div class="export-section-head">ZIP 目录<span class="muted">原始 JSONL + 清单</span></div>
          <pre class="code-block export-tree">trace-${caseId}-attempt-1/
├── manifest.json
├── main/
│   ├── rollout-2026-11-08T14-26-41-01J9K4.jsonl
│   └── session-01J9K4.sqlite
└── subagents/
    └── test_runner/
        └── agent-47c9.jsonl</pre>
          <div class="small muted" style="margin-top:7px">manifest.json 记录 case、attempt、parser 版本、session / span 数量与每个文件的 sha256；文件缺失或会话未关联时会在清单中标注，不生成坏包。</div>
        </div>
      `,
      footer: `<button class="btn" data-action="close-modal">取消</button><button class="btn btn-primary" data-action="confirm-download-trace">${icon("download", 13)} 下载 ZIP · 1.8 MB</button>`,
    });
    return;
  }
  if (action === "confirm-download-trace") {
    closeOverlay();
    toast("轨迹包生成中，完成后自动下载（2 个会话 / 3 个文件）");
    return;
  }
  if (action === "open-raw-trace") {
    modal({
      title: "原始会话文件",
      subtitle: "归一化入库为主，原始文件归档为辅",
      wide: true,
      body: `<div class="banner">${icon("file", 15)}<div><strong>Codex JSONL + SQLite</strong> · 原始格式保留，可用于回放、审计和重新归一化。</div></div><pre class="code-block" style="margin-top:14px">{\n  "timestamp": "2026-11-08T14:26:41.082Z",\n  "type": "response_item",\n  "payload": {\n    "type": "function_call",\n    "name": "read_file",\n    "arguments": "{\\"path\\":\\"django/db/models/query.py\\"}"\n  }\n}</pre><div class="summary-item" style="margin-top:12px"><span class="summary-label">OSS URI</span><span class="summary-value mono">oss://eval-raw/…/rollout.jsonl</span></div><div class="summary-item"><span class="summary-label">归一化状态</span><span class="summary-value">成功 · 17 spans</span></div>`,
      footer: `<button class="btn" data-action="close-modal">关闭</button><button class="btn btn-primary" data-action="download-trace">${icon("download", 13)} 获取下载地址</button>`,
    });
    return;
  }
  if (action === "mark-read") {
    closeOverlay();
    toast("通知已全部标为已读");
    return;
  }
  if (action === "send-reset") {
    closeOverlay();
    toast("如果账号存在，重置链接已发送");
    return;
  }
  if (action === "manual-deploy") {
    modal({
      title: "手动部署生产环境？",
      subtitle: "仅平台管理员可执行",
      body: `<div class="banner warning">${icon("alert", 15)}<div>将基于当前 main 构建镜像并在生产 ECS 滚动更新。数据库迁移失败会自动中止。</div></div><div class="field" style="margin-top:14px"><label>确认文本</label><input class="input" placeholder="输入 DEPLOY 继续" /></div>`,
      footer: `<button class="btn" data-action="close-modal">取消</button><button class="btn btn-primary" data-action="confirm-deploy">开始部署</button>`,
    });
    return;
  }
  if (action === "toggle-sidebar") {
    ui.sidebarCollapsed = !ui.sidebarCollapsed;
    try {
      localStorage.setItem("ep.sidebar.collapsed", ui.sidebarCollapsed ? "1" : "0");
    } catch {
      // Local storage can be unavailable in private or sandboxed contexts.
    }
    render({ preserveScroll: true });
    document.querySelector('[data-action="toggle-sidebar"]')?.focus({ preventScroll: true });
    return;
  }
  if (action === "confirm-deploy") {
    closeOverlay();
    toast("部署流水线已手动触发");
    return;
  }
  if (action === "view-workflow") {
    toast("原型中未连接 GitHub；正式实现跳转到 workflow run");
    return;
  }
  if (action === "rollback-deploy") {
    modal({
      title: "回滚到 v0.8.3？",
      subtitle: "应用镜像回滚，数据库保持向前兼容",
      body: `<div class="danger-illustration">${icon("alert", 20)}</div><p class="small">回滚会替换当前 3 个平台容器，通常需要 40–60 秒。已开始的评测会短暂暂停进入队列，不会丢失。</p>`,
      footer: `<button class="btn" data-action="close-modal">取消</button><button class="btn btn-danger-solid" data-action="confirm-rollback">确认回滚</button>`,
    });
    return;
  }
  if (action === "confirm-rollback") {
    closeOverlay();
    toast("回滚流水线已启动");
    return;
  }
}

document.addEventListener("click", (event) => {
  if (event.target.matches("[data-overlay-close]")) {
    closeOverlay();
    return;
  }
  const copyTarget = event.target.closest("[data-copy-session]");
  if (copyTarget) {
    event.preventDefault();
    event.stopPropagation();
    copySession(copyTarget.dataset.copySession);
    return;
  }
  const routeTarget = event.target.closest("[data-route]");
  if (routeTarget) {
    event.preventDefault();
    go(routeTarget.dataset.route);
    return;
  }
  const actionTarget = event.target.closest("[data-action]");
  if (!actionTarget) return;
  handleAction(actionTarget.dataset.action, actionTarget);
});

document.addEventListener("submit", (event) => {
  if (event.target.id !== "login-form") return;
  event.preventDefault();
  const password = event.target.querySelector("#login-password").value.trim();
  if (!password) {
    ui.showLoginError = true;
    render();
    return;
  }
  ui.showLoginError = false;
  toast("登录成功，欢迎回来");
  go("/overview");
});

document.addEventListener("input", (event) => {
  if (event.target.id === "model-search") {
    ui.modelFilter = event.target.value;
    const selection = event.target.selectionStart;
    render();
    const nextInput = document.querySelector("#model-search");
    if (nextInput) {
      nextInput.focus();
      nextInput.setSelectionRange(selection, selection);
    }
  }
  if (event.target.id === "dataset-search") {
    ui.datasetSearch = event.target.value;
    ui.datasetPage = 1;
    const selection = event.target.selectionStart;
    render();
    const nextInput = document.querySelector("#dataset-search");
    if (nextInput) {
      nextInput.focus();
      nextInput.setSelectionRange(selection, selection);
    }
  }
  if (event.target.id === "case-search") {
    ui.caseSearch = event.target.value;
    ui.casePage = 1;
    const selection = event.target.selectionStart;
    render();
    const nextInput = document.querySelector("#case-search");
    if (nextInput) {
      nextInput.focus();
      nextInput.setSelectionRange(selection, selection);
    }
  }
  if (event.target.id === "template-search") {
    ui.templateSearch = event.target.value;
    ui.templatePage = 1;
    const selection = event.target.selectionStart;
    render({ preserveScroll: true });
    const nextInput = document.querySelector("#template-search");
    if (nextInput) {
      nextInput.focus();
      nextInput.setSelectionRange(selection, selection);
    }
  }
  if (event.target.id === "max-turns") {
    ui.newEval.maxTurns = event.target.value.replace(/[^0-9]/g, "").slice(0, 4);
    return;
  }
  if (event.target.id === "agent-timeout") {
    ui.newEval.agentTimeout = event.target.value.replace(/[^0-9]/g, "").slice(0, 4);
    return;
  }
  if (event.target.id === "dataset-agent-timeout") {
    ui.datasetAgentTimeout = event.target.value.replace(/[^0-9]/g, "").slice(0, 4);
    return;
  }
  if (event.target.id === "prompt-suffix") {
    ui.newEval.promptSuffix = event.target.value;
    return;
  }
  if (event.target.id === "template-name") {
    ui.newEval.templateName = event.target.value;
    return;
  }
  if (event.target.id === "template-description") {
    ui.newEval.templateDescription = event.target.value;
    return;
  }
  if (event.target.id === "self-evolution-base-url") {
    ui.newEval.selfEvolution.baseUrl = event.target.value;
    return;
  }
  if (event.target.id === "self-evolution-workspace") {
    ui.newEval.selfEvolution.workspaceId = event.target.value;
    return;
  }
  if (event.target.id === "self-evolution-token") {
    ui.newEval.selfEvolution.token = event.target.value;
    return;
  }
  if (event.target.id === "asset-ref-input") {
    ui.newEval.assetRef = event.target.value;
    const verified = ui.newEval.assetRef.trim() === ui.newEval.assetVerifiedRef;
    const status = document.querySelector("#asset-ref-status");
    const commit = document.querySelector("#asset-commit-label");
    const summaryRef = document.querySelector("#summary-asset-ref");
    if (status) {
      status.className = `banner ${verified ? "success" : "warning"}`;
      status.innerHTML = `${icon(verified ? "check" : "alert", 15)}<div>${verified ? `将按 <span class="mono">${esc(ui.newEval.assetRef)}</span> checkout 源码并重新构建资产；启动时固定到 commit <span class="mono">${ui.newEval.assetCommit}</span>。` : "<strong>版本已修改但尚未解析。</strong> 继续前需要解析该版本；缺失或冲突会阻止评测启动。"}</div>`;
    }
    if (commit) commit.textContent = verified ? `@${ui.newEval.assetCommit}` : "尚未解析当前版本";
    if (summaryRef) summaryRef.textContent = `${ui.newEval.assetRef} · ${ui.newEval.selectedAssets.length} 项`;
  }
  if (event.target.id === "wizard-repo-url") ui.assetWizard.repoUrl = event.target.value;
  if (event.target.id === "wizard-default-ref") ui.assetWizard.defaultRef = event.target.value;
  if (event.target.id === "wizard-scan-path") ui.assetWizard.scanPath = event.target.value;
  if (event.target.id === "wizard-install-command") ui.assetWizard.installCommand = event.target.value;
  if (event.target.id === "wizard-init-command") ui.assetWizard.initCommand = event.target.value;
});

document.addEventListener("change", (event) => {
  if (event.target.id === "wizard-runtime-enabled") {
    ui.assetWizard.runtimeEnabled = event.target.checked;
    openAssetSourceModal(false);
    return;
  }
  if (event.target.id === "asset-ref-input") {
    ui.newEval.assetRef = event.target.value.trim();
    render();
  }
  if (event.target.id === "credential-select") ui.newEval.credential = event.target.value;
  if (event.target.id === "temp-provider") ui.newEval.temporaryProvider = event.target.value;
  if (event.target.id === "temp-model") ui.newEval.temporaryModel = event.target.value;
  if (event.target.id === "dataset-status-filter") {
    ui.datasetStatus = event.target.value;
    ui.datasetPage = 1;
    render();
  }
  if (event.target.id === "dataset-page-size") {
    ui.datasetPageSize = Number(event.target.value);
    ui.datasetPage = 1;
    render();
  }
  if (event.target.id === "asset-source-select") {
    const source = assetSourceById(event.target.value);
    ui.newEval.assetSource = source.id;
    ui.newEval.assetRef = source.defaultRef;
    ui.newEval.assetVerifiedRef = source.defaultRef;
    ui.newEval.assetCommit = source.commit;
    ui.newEval.selectedAssets = source.assets.filter((asset) => asset.selected).map((asset) => asset.id);
    ui.newEval.assetPage = 1;
    ui.newEval.assetTypeFilter = "all";
    render({ preserveScroll: true });
  }
  if (event.target.id === "wizard-selection-mode") {
    ui.assetWizard.selectionMode = event.target.value;
    if (ui.assetWizard.scanned && ui.assetWizard.selectionMode === "directory") {
      ui.assetWizard.selectedPaths = ui.assetWizard.assets.map((asset) => asset.path);
    }
    openAssetSourceModal(false);
  }
  if (event.target.id === "wizard-type-filter") {
    ui.assetWizard.typeFilter = event.target.value;
    ui.assetWizard.page = 1;
    openAssetSourceModal(false);
  }
  if (event.target.id === "case-page-size") {
    ui.casePageSize = Number(event.target.value);
    ui.casePage = 1;
    render();
  }
  if (event.target.id === "template-status-filter") {
    ui.templateStatus = event.target.value;
    ui.templatePage = 1;
    render({ preserveScroll: true });
  }
  if (event.target.id === "template-page-size") {
    ui.templatePageSize = Number(event.target.value);
    ui.templatePage = 1;
    render({ preserveScroll: true });
  }
  if (event.target.id === "template-history-status") {
    ui.templateHistory.status = event.target.value;
    ui.templateHistory.page = 1;
    openTemplateHistory(ui.templateHistory.templateId);
    return;
  }
  if (event.target.id === "template-history-page-size") {
    ui.templateHistory.pageSize = Number(event.target.value);
    ui.templateHistory.page = 1;
    openTemplateHistory(ui.templateHistory.templateId);
    return;
  }
  if (event.target.id === "asset-page-size") {
    ui.newEval.assetPageSize = Number(event.target.value);
    ui.newEval.assetPage = 1;
    render({ preserveScroll: true });
  }
  if (event.target.id === "retry-count") {
    ui.newEval.attemptRetry.count = Number(event.target.value);
    render({ preserveScroll: true });
  }
  if (event.target.id === "pool-connection-select") {
    ui.poolConnection = event.target.value;
    ui.poolSupplyMode =
      ui.poolConnection === "github" ? "self-hosted" : ui.poolConnection === "aliyun" ? "spot" : "";
    openPoolDrawer();
  }
  if (event.target.id === "pool-supply-mode-select") {
    ui.poolSupplyMode = event.target.value;
    const description = document.querySelector("#supply-mode-description");
    if (description) description.textContent = event.target.selectedOptions[0]?.dataset.meta || "";
  }
});

window.addEventListener("hashchange", render);
window.addEventListener("load", render);
