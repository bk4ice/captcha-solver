// 内容脚本日志系统：环形缓冲 + 连续去重 + 跨 frame 导出。
// 解决"控制台无限滚动"：相同消息连发时静默计数，签名变化才打印。

interface LogEntry {
  ts: number;
  msg: string;
  count: number;
}

const MAX_ENTRIES = 200;
const buffer: LogEntry[] = [];
let lastMsg = "";
let lastCount = 0;

function fmt(args: unknown[]): string {
  return args
    .map((a) => {
      if (typeof a === "string") return a;
      if (a instanceof Error) return a.message;
      try {
        return JSON.stringify(a);
      } catch {
        return String(a);
      }
    })
    .join(" ");
}

// 本地 VLM 推理进度（offscreen 广播）——下载/加载/推理各阶段进诊断日志，
// 消除"点了没反应"的静默期。模块加载即注册，所有引入 logbuf 的 content 自动生效。
if (typeof chrome !== "undefined" && chrome.runtime?.onMessage) {
  chrome.runtime.onMessage.addListener((msg) => {
  });
}

// 日志级别门控：发布版默认 info——不污染用户页面的 console（页面开发者工具
// 里全是插件日志是明显的发布事故）。debug/verbose 才向 console 打印。
// 环形缓冲始终捕获（体积小），诊断导出不受级别影响。
let logLevel: "info" | "debug" | "verbose" = "info";
let settingsLoaded = false;

function ensureSettings(): void {
  if (settingsLoaded) return;
  settingsLoaded = true;
  // chrome.storage 在部分跨域 iframe 上下文不可用，loadSettings 内部有 SW 代理回退
  import("@shared/storage")
    .then(({ loadSettings }) => loadSettings())
    .then((s) => {
      logLevel = s.debug?.logLevel ?? "info";
    })
    .catch(() => {});
}

/**
 * 统一日志入口。tag 区分模块（core/rc/hc/click/slider）。
 * 与上一条完全相同时：console 不重复打印，仅计数（ popup 导出时显示 ×N）。
 */
export function blog(tag: string, ...args: unknown[]): void {
  ensureSettings();
  const msg = fmt(args);
  const line = `[cs:${tag}] ${msg}`;
  if (msg === lastMsg) {
    lastCount++;
    const cur = buffer[buffer.length - 1];
    if (cur) cur.count = lastCount + 1;
    return;
  }
  const verbose = logLevel !== "info";
  if (verbose) {
    if (lastCount > 0) {
      console.log(`${line}（上一条重复 ${lastCount + 1} 次已折叠）`);
    } else {
      console.log(line);
    }
  }
  lastMsg = msg;
  lastCount = 0;
  buffer.push({ ts: Date.now(), msg: `[${tag}] ${msg}`, count: 1 });
  if (buffer.length > MAX_ENTRIES) buffer.shift();
}

/** 导出环形缓冲：popup 收集用 */
export function exportLogs(): string[] {
  return buffer.map((e) => {
    const t = new Date(e.ts);
    const hh = String(t.getHours()).padStart(2, "0");
    const mm = String(t.getMinutes()).padStart(2, "0");
    const ss = String(t.getSeconds()).padStart(2, "0");
    const suffix = e.count > 1 ? ` ×${e.count}` : "";
    return `${hh}:${mm}:${ss} ${e.msg}${suffix}`;
  });
}
