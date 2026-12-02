// Issue #478 regression smoke: resuming a launch that failed with
// image_not_ready must return to the waiting-images state, not the progress
// state without a launch id.
//
// Usage (manual; the web app must be running and the template must exist):
//   ISSUE478_TEMPLATE_ID=<template id> \
//   ISSUE478_EMAIL=<admin email> ISSUE478_PASSWORD=<password> \
//   NODE_PATH=<playwright node_modules> node plans/issue-478-resume-race-smoke.mjs
//
// The script mocks the stored launch and readiness responses, so it does not
// need the image-prep worker. It asserts the waiting title/card is rendered.

const { chromium } = require("playwright");

const BASE_URL = process.env.ISSUE478_BASE_URL ?? "http://localhost:5173";
const TEMPLATE_ID = process.env.ISSUE478_TEMPLATE_ID;
const EMAIL = process.env.ISSUE478_EMAIL;
const PASSWORD = process.env.ISSUE478_PASSWORD;
if (!TEMPLATE_ID || !EMAIL || !PASSWORD) {
  console.error("ISSUE478_TEMPLATE_ID, ISSUE478_EMAIL and ISSUE478_PASSWORD are required");
  process.exit(2);
}

const readiness = {
  ready: false,
  total: 10,
  ready_count: 6,
  preparing_count: 4,
  failed_count: 0,
  missing_count: 0,
  cleanup_failed_count: 0,
  truncated: false,
  checked_at: new Date().toISOString(),
  worker: {
    online: true,
    enabled: true,
    message: "镜像准备服务运行中（mock）",
    age_seconds: 1,
  },
  images: [
    { image: "swebench/astropy-13977:latest", status: "preparing", next_attempt_at: null },
    { image: "swebench/astropy-12907:latest", status: "ready", next_attempt_at: null },
  ],
};

const failedLaunch = {
  launch_id: "issue-478-resume-fake",
  template_id: TEMPLATE_ID,
  template_version: 1,
  name: null,
  created_by: "admin@demo.local",
  phase: "failed",
  status: "failed",
  terminal: true,
  created: true,
  elapsed_seconds: 2,
  progress_percent: 75,
  phases: [
    { key: "accepted", label: "启动请求已受理", status: "done" },
    { key: "resolving_assets", label: "解析 Agent 资产", status: "done" },
    { key: "checking_images", label: "校验镜像与环境", status: "done" },
    { key: "creating_run", label: "创建评测并派发", status: "failed" },
  ],
  error: {
    code: "image_not_ready",
    message: "运行时镜像尚未就绪，请等待准备完成或重试失败镜像",
    retryable: true,
    details: { phase: "creating_run", image_readiness: readiness },
  },
  run_id: null,
  status_url: null,
  result_url: null,
  progress_url: "/api/v1/eval-launches/issue-478-resume-fake",
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
  finished_at: new Date().toISOString(),
};

async function main() {
const browser = await chromium.launch({
  headless: true,
  executablePath:
    process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ||
    `${process.env.HOME}/Library/Caches/ms-playwright/chromium-1187/chrome-mac/Chromium.app/Contents/MacOS/Chromium`,
});
const context = await browser.newContext({
  viewport: { width: 1440, height: 1000 },
  locale: "zh-CN",
});
const page = await context.newPage();

await page.route("**/api/v1/eval-launches/issue-478-resume-fake", (route) =>
  route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(failedLaunch) }),
);
await page.route(`**/api/v1/eval-templates/${TEMPLATE_ID}/images/warmup`, (route) =>
  route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(readiness) }),
);
await page.route(`**/api/v1/eval-templates/${TEMPLATE_ID}/images`, (route) => {
  if (route.request().method() !== "GET") return route.continue();
  return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(readiness) });
});

await page.goto(`${BASE_URL}/login`, { waitUntil: "networkidle" });
await page.fill('input[type="email"], input[name="email"]', EMAIL);
await page.fill('input[type="password"], input[name="password"]', PASSWORD);
await page.click('button[type="submit"], button:has-text("登录")');
await page.waitForTimeout(1200);
await page.evaluate(([tid]) => {
  localStorage.setItem(
    `dsh.evalLaunch.${tid}`,
    JSON.stringify({ launchId: "issue-478-resume-fake", key: "resume-key" }),
  );
}, [TEMPLATE_ID]);
await page.goto(`${BASE_URL}/evals/templates`, { waitUntil: "networkidle" });
await page.waitForTimeout(700);
await page.getByRole("button", { name: "启动", exact: true }).first().click();
await page.waitForTimeout(1800);

const title = await page.locator(".ant-modal-title").innerText();
const body = await page.locator(".ant-modal-body").innerText();
const ok = title.includes("等待镜像准备") && body.includes("6/10 就绪") && !body.includes("正在启动评测");
console.log(JSON.stringify({ title, waitingCard: body.includes("6/10 就绪"), ok }));
await browser.close();
if (!ok) process.exit(1);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
