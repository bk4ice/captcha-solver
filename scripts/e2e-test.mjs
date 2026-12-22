// 完整 e2e：Chrome 加载扩展 → 打开 fixture 站 → 灌 OPFS 模型 → 等自动识别 → 断言填写。
// 前置: node scripts/fixture-server.mjs 已在 8931 端口运行
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const truth = readFileSync(resolve("test/fixtures/fixture-truth.txt"), "utf8").trim();
const profile = mkdtempSync(join(tmpdir(), "cdp-ext-"));
const chrome = spawn(
  "E:/dev_test/agent-runs/chrome-test/chrome-win64/chrome.exe",
  [
    "--headless=new",
    `--user-data-dir=${profile}`,
    `--load-extension=${resolve("dist")}`,
    "--disable-features=DisableLoadExtensionCommandLineSwitch",
    "--no-first-run",
    "--no-sandbox",
    "--remote-debugging-port=9337",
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
    const r = await this.send("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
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

try {
  let targets;
  for (let i = 0; i < 30; i++) {
    try {
      targets = await getTargets(9337);
      if (targets.some((t) => t.type === "page")) break;
    } catch {}
    await sleep(500);
  }
  const page = await attach(targets.find((t) => t.type === "page"));

  console.log("=== 1. 打开扩展设置页灌 OPFS ===");
  const extId = await page.eval(
    `(async () => {
      // 通过 chrome.management 不行（页面无权限），改从 CDP 拿
      return null;
    })()`,
  );
  // 从 SW target 拿扩展 id
  let extId2 = null;
  for (let i = 0; i < 20; i++) {
    const ts = await getTargets(9337);
    const sw = ts.find((t) => t.type === "service_worker" && t.url.includes("service-worker-loader"));
    if (sw) {
      extId2 = sw.url.split("/")[2];
      break;
    }
    await sleep(500);
  }
  if (!extId2) throw new Error("service worker not found (extension failed to load)");
  console.log("extension id:", extId2);

  // 新开 tab 到扩展 offscreen.html? 不——直接用扩展页面执行 OPFS 写入：
  // 用 chrome.tabs.create 打开 options 页会干扰；直接在 SW 里没法用 OPFS。
  // 方案：CDP 创建 target 指向扩展的 offscreen.html（它本来就会被 SW 创建），
  // 先手动打开一个扩展页面执行灌入脚本。
  const { targetId: hubTargetId } = await page.send("Target.createTarget", {
    url: `chrome-extension://${extId2}/src/extension/popup/popup.html`,
  });
  let hub = null;
  for (let i = 0; i < 40; i++) {
    const ts = await getTargets(9337);
    hub = ts.find((t) => t.url.includes("popup.html") && t.type === "page");
    if (hub && hub.webSocketDebuggerUrl) break;
    await sleep(500);
  }
  if (!hub?.webSocketDebuggerUrl) throw new Error("options page target not found");
  const hubCdp = await attach(hub);

  console.log("=== 2. 写入 OPFS 模型 ===");
  await hubCdp.eval(`(async () => {
    const root = await navigator.storage.getDirectory();
    const models = await root.getDirectoryHandle("models", { create: true });
    const dir = await models.getDirectoryHandle("ddddocr-common", { create: true });
    for (const [name, url] of [
      ["common.onnx", "http://127.0.0.1:8931/model/common.onnx"],
      ["charsets.json", "http://127.0.0.1:8931/model/charsets.json"],
    ]) {
      const res = await fetch(url);
      if (!res.ok) throw new Error("fetch failed " + name);
      const fh = await dir.getFileHandle(name, { create: true });
      const w = await fh.createWritable();
      await res.body.pipeTo(w);
    }
    const f = await (await dir.getFileHandle("common.onnx")).getFile();
    return "written " + f.size;
  })()`);
  console.log("OPFS model written");

  console.log("=== 3. 打开 fixture 登录页 ===");
  const { targetId: loginTargetId } = await page.send("Target.createTarget", {
    url: "http://127.0.0.1:8931/cas/login",
  });
  await sleep(12000); // 等自动检测+识别+填写

  const ts3 = await getTargets(9337);
  const login = ts3.find((t) => t.url.includes("8931") && t.type === "page");
  const loginCdp = await attach(login);

  const state = await loginCdp.eval(
    `JSON.stringify({
      captchaVal: document.querySelector('#captcha')?.value ?? null,
      imgSrcPrefix: (document.querySelector('#captchaImg')?.src ?? '').slice(0, 30),
    })`,
  );
  console.log("=== page state ===");
  console.log(state);

  console.log("=== content script logs ===");
  for (const l of loginCdp.logs()) console.log(l);

  // SW 日志
  const ts4 = await getTargets(9337);
  const sw = ts4.find((t) => t.type === "service_worker" && t.url.includes("service-worker-loader"));
  if (sw) {
    const swCdp = await attach(sw);
    await sleep(500);
    console.log("=== service worker logs ===");
    for (const l of swCdp.logs()) console.log(l);
  }

  // offscreen 日志
  const off = ts4.find((t) => t.url.includes("offscreen"));
  if (off) {
    const offCdp = await attach(off);
    await sleep(500);
    console.log("=== offscreen logs ===");
    for (const l of offCdp.logs()) console.log(l);
  } else {
    console.log("=== offscreen target not found ===");
  }

  const val = JSON.parse(state).captchaVal;
  console.log(`\n=== RESULT: filled="${val}" truth="${truth}" ${val === truth ? "✅ PASS" : val ? "⚠️ filled but mismatch" : "❌ not filled"} ===`);
} catch (e) {
  console.error("E2E ERROR:", e.message);
} finally {
  chrome.kill();
  await sleep(500);
  rmSync(profile, { recursive: true, force: true });
}
process.exit(0);
