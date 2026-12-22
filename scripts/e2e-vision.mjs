// 视觉链路 e2e：mock vision 服务端点 + 点选 fixture 页。
// 验证 content 检测 → 图像提取 → SW 转发 → OpenAI 兼容协议请求构造
// → 坐标解析 → 拟人点击 的完整链路（除真实 LLM 外全部为真）。
// 前置: node scripts/fixture-server.mjs 已在 8931 端口运行
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const profile = mkdtempSync(join(tmpdir(), "cdp-vis-"));
const chrome = spawn(
  "E:/dev_test/agent-runs/chrome-test/chrome-win64/chrome.exe",
  [
    "--headless=new",
    `--user-data-dir=${profile}`,
    `--load-extension=${resolve("dist")}`,
    "--disable-features=DisableLoadExtensionCommandLineSwitch",
    "--no-first-run",
    "--no-sandbox",
    "--remote-debugging-port=9338",
    "about:blank",
  ],
  { stdio: "ignore" },
);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

class Cdp {
  constructor(ws) {
    this.ws = ws;
    this.id = 0;
    this.pending = new Map();
    this.events = [];
    ws.addEventListener("message", (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve: res, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        msg.error ? reject(new Error(JSON.stringify(msg.error))) : res(msg.result);
      } else if (msg.method) {
        this.events.push(msg);
      }
    });
  }
  send(method, params = {}) {
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  async eval(expr) {
    const r = await this.send("Runtime.evaluate", {
      expression: expr,
      returnByValue: true,
      awaitPromise: true,
    });
    if (r.exceptionDetails)
      throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    return r.result.value;
  }
  logs() {
    return this.events
      .filter((m) => /consoleAPICalled|exceptionThrown/.test(m.method))
      .map((m) => {
        if (m.method === "Runtime.consoleAPICalled") {
          return `[${m.params.type}] ${m.params.args.map((a) => a.value ?? a.description ?? "").join(" ")}`;
        }
        return `[exception] ${m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text}`;
      });
  }
}

async function attach(target) {
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((r, j) => {
    ws.onopen = r;
    ws.onerror = j;
  });
  const cdp = new Cdp(ws);
  await cdp.send("Runtime.enable");
  await cdp.send("Page.enable").catch(() => {});
  return cdp;
}

async function getTargets(port) {
  const res = await fetch(`http://127.0.0.1:${port}/json/list`);
  return res.json();
}

function fail(msg, logs) {
  console.error("FAIL:", msg);
  if (logs?.length) console.error("--- page logs ---\n" + logs.slice(-30).join("\n"));
  chrome.kill();
  try { rmSync(profile, { recursive: true, force: true }); } catch { /* chrome 退出慢，临时目录残留无妨 */ }
  process.exit(1);
}

try {
  let targets;
  for (let i = 0; i < 30; i++) {
    try {
      targets = await getTargets(9338);
      if (targets.some((t) => t.type === "page")) break;
    } catch {}
    await sleep(500);
  }
  const page = await attach(targets.find((t) => t.type === "page"));

  // 等 SW 出现拿扩展 id
  let extId = null;
  for (let i = 0; i < 20; i++) {
    const ts = await getTargets(9338);
    const sw = ts.find((t) => t.type === "service_worker" && t.url.includes("service-worker"));
    if (sw) {
      extId = sw.url.split("/")[2];
      break;
    }
    await sleep(500);
  }
  if (!extId) throw new Error("service worker not found");
  console.log("extension id:", extId);

  console.log("=== 1. 写入 mock vision 服务配置 ===");
  const { targetId } = await page.send("Target.createTarget", {
    url: `chrome-extension://${extId}/src/extension/popup/popup.html`,
  });
  await sleep(1500);
  const ts2 = await getTargets(9338);
  const ext = ts2.find((t) => t.url.includes("popup.html") && t.type === "page");
  const extCdp = await attach(ext);
  const visionBaseUrl = process.env.VISION_BASE_URL ?? "http://127.0.0.1:8931/mock-vision/v1";
  const visionKey = process.env.VISION_KEY ?? "";
  const visionModel = process.env.VISION_MODEL ?? "mock-vl-1";
  await extCdp.eval(`(async () => {
    const svc = {
      id: "mock-svc",
      name: "mock",
      protocol: "openai-compat",
      baseUrl: ${JSON.stringify(visionBaseUrl)},
      apiKeys: ${JSON.stringify(visionKey)},
      model: ${JSON.stringify(visionModel)},
      modelListUrl: "",
      timeout: 10,
      retry: 0,
      temperature: 0,
      maxTokens: 512,
      fetchLimit: 2,
      fetchInterval: 0,
      customHeader: "",
      customBody: "",
      enabled: true,
    };
    await chrome.storage.local.set({
      captcha_solver_settings_v1: {
        version: 4,
        autoDetect: true,
        autoFill: true,
        visionServices: [svc],
        activeVisionServiceId: "mock-svc",
      },
    });
    return "ok";
  })()`);
  console.log("settings written, vision endpoint:", visionBaseUrl);

  console.log("=== 2. 打开点选 fixture 页 ===");
  await page.send("Target.createTarget", {
    url: "http://127.0.0.1:8931/click-select",
  });
  // 立刻 attach 捕获全部 console，再等自动扫描+求解
  let fx = null;
  for (let i = 0; i < 20; i++) {
    const ts3 = await getTargets(9338);
    const fixture = ts3.find((t) => t.url.includes("click-select") && t.type === "page");
    if (fixture?.webSocketDebuggerUrl) {
      fx = await attach(fixture);
      break;
    }
    await sleep(300);
  }
  if (!fx) throw new Error("fixture page target not found");
  await sleep(15000);

  const clicks = await fx.eval("window.__clicks ?? []");
  console.log("clicks:", JSON.stringify(clicks));

  // 期望顺序：乙(150,100) → 丁(90,110) → 甲(45,40)，容差 20px
  const expected = [
    { x: 150, y: 100 },
    { x: 90, y: 110 },
    { x: 45, y: 40 },
  ];
  if (!Array.isArray(clicks) || clicks.length < 3) {
    fail(`expected >=3 clicks, got ${clicks?.length ?? 0}`, fx.logs());
  }
  let pass = true;
  for (let i = 0; i < 3; i++) {
    const dx = Math.abs(clicks[i].x - expected[i].x);
    const dy = Math.abs(clicks[i].y - expected[i].y);
    if (dx > 20 || dy > 20) {
      console.error(`click ${i}: got (${clicks[i].x},${clicks[i].y}), want (${expected[i].x},${expected[i].y})`);
      pass = false;
    }
  }
  if (!pass) fail("click coordinates mismatch", fx.logs());

  console.log("PASS: 点选视觉链路 3/3 坐标正确，顺序正确");
  chrome.kill();
  try { rmSync(profile, { recursive: true, force: true }); } catch { /* chrome 退出慢，临时目录残留无妨 */ }
  process.exit(0);
} catch (e) {
  console.error("ERROR:", e.message);
  chrome.kill();
  try { rmSync(profile, { recursive: true, force: true }); } catch { /* chrome 退出慢，临时目录残留无妨 */ }
  process.exit(1);
}
