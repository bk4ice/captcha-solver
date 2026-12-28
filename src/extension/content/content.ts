// Content script 入口：检测 → 推理 → 填写 链路。
// all_frames: true，每个 frame 独立运行。

import {
  classifyType,
  findAssociatedInput,
  scanDocument,
} from "@core/captcha-detector";
import { extractDataUrl, TaintedCanvasError } from "@core/image-extractor";
import { fillInput } from "@core/auto-fill";
import { initRecaptchaSolver } from "./recaptcha";
import { initHcaptchaSolver } from "./hcaptcha";
import { solveClickSelect } from "./click-select";
import { solveSlider } from "./slider";
import { solveMath } from "@core/calculator";
import { setSolveState, setSolveUiEnabled, setSolveUiLang } from "./solve-ui";
import { DEFAULT_SETTINGS } from "@core/config";
import { loadSettings, onSettingsChanged } from "@shared/storage";
import type {
  DetectedCaptcha,
  RuntimeMessage,
  Settings,
  SolveOcrResponse,
  SolveVisualResponse,
} from "@core/types";

let settings: Settings = { ...DEFAULT_SETTINGS };
let observer: MutationObserver | null = null;
let timer: number | null = null;
let scanning = false;
let lastDetected: DetectedCaptcha[] = [];
let lastResult: string | undefined;
let lastScanSig = ""; 
// 每个验证码元素的求解尝试次数，避免每轮 scan 重复识别/覆盖用户已改的输入。
// key 为元素，src 变化（用户点击刷新验证码）时重置
const solveAttempts = new WeakMap<Element, { src: string; count: number }>();
const MAX_SOLVE_ATTEMPTS = 3;

// ---------- 视觉复核：VLM 确认候选确为验证码 ----------
// 两段式检测的第二段：本地启发式海选（零成本），VLM 复核裁小图（付费但量少）。
// 结论按 element+src 缓存——验证码刷新换图才重新问，避免每轮 scan 重复调付费 API。
// 服务未配置/调用失败时 visionVerifyDead 置位，整个页面生命周期回退原行为（fail-open）。

const VERIFY_PROMPT =
  "Look at this image. Is it a CAPTCHA challenge — an image a website shows to verify the visitor is human, " +
  "typically containing distorted characters, digits, an arithmetic expression, or a small puzzle? " +
  "Answer with exactly one word: YES or NO.";

const verifyCache = new WeakMap<Element, { src: string; ok: boolean }>();
let visionVerifyDead = false;

async function verifyWithVision(cap: DetectedCaptcha): Promise<boolean> {
  if (!settings.visionVerify || visionVerifyDead) return true;
  const src = cap.image instanceof HTMLImageElement ? cap.image.src : "canvas";
  const hit = verifyCache.get(cap.element);
  if (hit && hit.src === src) return hit.ok;
  const dataUrl = await toDataUrl(cap).catch(() => null);
  if (!dataUrl) return true; // 图取不出就不拦，交给求解流程自己报错
  const res = (await chrome.runtime.sendMessage({
    type: "solve-visual",
    requestId: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`,
    dataUrl,
    prompt: VERIFY_PROMPT,
  } satisfies RuntimeMessage)) as SolveVisualResponse | undefined;
  if (!res?.ok || !res.text) {
    visionVerifyDead = true;
    log("vision verify unavailable:", res?.error);
    return true;
  }
  const ok = /^\s*yes\b/i.test(res.text);
  verifyCache.set(cap.element, { src, ok });
  if (!ok) log("vision verify rejected candidate");
  return ok;
}

import { blog, exportLogs } from "./logbuf";
const log = (...args: unknown[]) => blog("core", ...args);

async function refreshSettings() {
  settings = await loadSettings();
  setSolveUiLang(settings.lang);
  setSolveUiEnabled(settings.showSolveIndicator);
  restart();
  initIframeSolvers();
}

function restart() {
  stop();
  if (settings.autoDetect) start();
}

function start() {
  if (observer || timer !== null) return;
  observer = new MutationObserver(() => {
    void scan();
  });
  observer.observe(document.documentElement, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: ["src", "class", "id"],
  });
  timer = window.setInterval(() => void scan(), settings.scanIntervalMs);
  void scan();
}

function stop() {
  observer?.disconnect();
  observer = null;
  if (timer !== null) {
    clearInterval(timer);
    timer = null;
  }
}

async function scan() {
  if (scanning) return;
  scanning = true;
  try {
    if (settings.siteBlacklist.includes(location.hostname)) return;
    // 站点规则：disabled 跳过整个站点
    const hostRule = settings.siteRules?.[location.hostname];
    if (hostRule?.mode === "disabled") return;
    const detected = scanDocument(document, {
      keywords: settings.keywords,
      minSize: settings.minSize,
      maxSize: settings.maxSize,
    });
    // 站点规则：自定义选择器补充检测
    if (hostRule?.imageSelector) {
      const img = document.querySelector(hostRule.imageSelector);
      if (img instanceof HTMLImageElement && !detected.some((d) => d.element === img)) {
        const input = hostRule.inputSelector
          ? document.querySelector<HTMLInputElement>(hostRule.inputSelector)
          : null;
        detected.push({ type: "text", element: img, image: img, input: input ?? undefined });
      }
    }
    lastDetected = detected;
    // 只在检测签名变化时打印——扫描每 2s 一轮，内容不变就静默
    const sig = detected.map((d) => `${d.type}#${d.element.id || d.element.tagName}`).join(",");
    if (sig !== lastScanSig) {
      lastScanSig = sig;
      if (detected.length > 0) {
        log("scan:", detected.map((d) => `${d.type}(${d.element.tagName.toLowerCase()}${d.element.id ? "#" + d.element.id : ""})`).join(", "));
      } else {
        log("scan: 无验证码");
      }
    }
    if (hostRule?.mode === "manual") return;
    // MTCaptcha iframe 内：img 无关键词特征，直接把小尺寸 img 当文字验证码
    if (detected.length === 0 && location.href.includes("mtcaptcha")) {
      const img = [...document.querySelectorAll("img")].find((i) => {
        const r = i.getBoundingClientRect();
        return r.width >= 100 && r.width <= 400 && r.height >= 30 && r.height <= 150;
      });
      if (img instanceof HTMLImageElement) {
        const input = document.querySelector<HTMLInputElement>("input[type='text'],input:not([type])");
        detected.push({ type: "text", element: img, image: img, input: input ?? undefined });
        log("mtcaptcha iframe fallback detection");
      }
    }
    const typeEnabled = (t: string): boolean => {
      const ct = settings.captchaTypes;
      if (t === "text" || t === "math") return ct.textOcr;
      if (t === "slider") return ct.slider;
      if (t === "click-select") return ct.clickSelect;
      if (t === "recaptcha") return ct.recaptcha;
      if (t === "hcaptcha") return ct.hcaptcha;
      return true;
    };
    for (const cap of detected) {
      if (!typeEnabled(cap.type)) continue;
      if (cap.type === "text" || cap.type === "math") {
        const src = cap.image instanceof HTMLImageElement ? cap.image.src : "";
        const rec = solveAttempts.get(cap.element);
        if (rec && rec.src !== src) solveAttempts.delete(cap.element);
        const cur = solveAttempts.get(cap.element);
        if (cur && cur.count >= MAX_SOLVE_ATTEMPTS) continue;
        const attempt = (cur?.count ?? 0) + 1;
        solveAttempts.set(cap.element, { src, count: attempt });
        if (!(await verifyWithVision(cap))) {
          // 复核否决：次数打满封死，防止每轮 scan 重复调 VLM；src 变化自动解锁
          solveAttempts.set(cap.element, { src, count: MAX_SOLVE_ATTEMPTS });
          continue;
        }
        setSolveState(cap.element, "solving");
        const err = await solveTextCaptcha(cap);
        // 成功后标记为已达上限，不再重复填写；失败留余量重试
        if (!err) {
          solveAttempts.set(cap.element, { src, count: MAX_SOLVE_ATTEMPTS });
          setSolveState(cap.element, "success");
        } else if (attempt >= MAX_SOLVE_ATTEMPTS) {
          // 中途失败不报——重试马上接续，UI 保持扫描态避免闪烁；
          // 只有次数耗尽才定格失败
          setSolveState(cap.element, "failure");
        }
      } else if (cap.type === "slider") {
        const cur = solveAttempts.get(cap.element);
        if (cur && cur.count >= 2) continue; // 滑块失败重试更保守
        const attempt = (cur?.count ?? 0) + 1;
        solveAttempts.set(cap.element, { src: "slider", count: attempt });
        setSolveState(cap.element, "solving");
        const err = await solveSlider(cap.element);
        if (err) {
          log("slider:", err);
          if (attempt >= 2) setSolveState(cap.element, "failure");
        } else {
          setSolveState(cap.element, "success");
        }
      } else if (cap.type === "click-select") {
        const src = cap.image instanceof HTMLImageElement ? cap.image.src : "canvas";
        const cur = solveAttempts.get(cap.element);
        if (cur && cur.src === src && cur.count >= MAX_SOLVE_ATTEMPTS) continue;
        const attempt = (cur?.count ?? 0) + 1;
        solveAttempts.set(cap.element, { src, count: attempt });
        if (!(await verifyWithVision(cap))) {
          solveAttempts.set(cap.element, { src, count: MAX_SOLVE_ATTEMPTS });
          continue;
        }
        setSolveState(cap.element, "solving");
        const err = await solveClickSelectCaptcha(cap);
        if (!err) {
          solveAttempts.set(cap.element, { src, count: MAX_SOLVE_ATTEMPTS });
          setSolveState(cap.element, "success");
        } else if (attempt >= MAX_SOLVE_ATTEMPTS) {
          setSolveState(cap.element, "failure");
        }
      } else {
        // iframe 型（recaptcha/hcaptcha）由各自求解器独立处理，此处不落日志
      }
    }
  } catch (e) {
    log("scan error", e);
  } finally {
    scanning = false;
  }
}

/** 图片 → dataURL；跨域 taint 时走 background fetch */
async function toDataUrl(cap: DetectedCaptcha): Promise<string | null> {
  if (!cap.image) return null;
  try {
    return extractDataUrl(cap.image);
  } catch (e) {
    if (e instanceof TaintedCanvasError && cap.image instanceof HTMLImageElement) {
      const src = cap.image.src;
      if (src && !src.startsWith("data:")) {
        const res = await chrome.runtime.sendMessage({
          type: "fetch-image",
          url: src,
        } satisfies RuntimeMessage);
        if (res?.ok && res.dataUrl) return res.dataUrl;
      }
    }
    throw e;
  }
}

async function solveClickSelectCaptcha(cap: DetectedCaptcha): Promise<string | null> {
  if (!settings.autoFill) return "autoFill disabled";
  try {
    const dataUrl = await toDataUrl(cap);
    if (!dataUrl) return "image extract failed";
    return await solveClickSelect(cap.element, dataUrl);
  } catch (e) {
    log("click-select error", e);
    return e instanceof Error ? e.message : String(e);
  }
}

async function solveTextCaptcha(cap: DetectedCaptcha): Promise<string | null> {
  if (!settings.autoFill) return "autoFill disabled";
  const dataUrl = await toDataUrl(cap);
  if (!dataUrl) return "image extract failed";

  const res = (await chrome.runtime.sendMessage({
    type: "solve-ocr",
    // crypto.randomUUID 仅在安全上下文可用，http:// 站点上不存在
    requestId: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`,
    dataUrl,
  } satisfies RuntimeMessage)) as SolveOcrResponse | undefined;
  if (!res || !res.ok || !res.text) {
    log("ocr failed", res?.error);
    return res?.error ?? "ocr failed";
  }

  // 数学验证码：OCR 出算式则计算
  let answer = res.text;
  if (settings.math.autoCalculate) {
    const mathAnswer = solveMath(res.text);
    if (mathAnswer !== null) answer = mathAnswer;
  }

  const input = cap.input ?? findAssociatedInput(cap.element, settings.keywords);
  if (!input) {
    log("no input found for", cap.element);
    return "no input found";
  }
  await fillInput(input, answer, {
    mode: settings.fillMode,
    intervalMs: settings.typewriterIntervalMs,
    preserveFocus: settings.preserveFocus,
  });
  log("filled", answer, `(${res.elapsedMs}ms)`);
  lastResult = answer;
  return null;
}

// ---------- 与 popup 通信 ----------

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg?.type === "get-logs") {
    sendResponse({ type: "logs", logs: exportLogs(), url: location.href });
    return;
  }
  if (msg?.type === "get-state") {
    sendResponse({
      type: "content-state",
      host: location.hostname,
      captchaCount: lastDetected.length,
      lastResult,
    });
  }
  if (msg?.type === "manual-solve") {
    void (async () => {
      const caps = lastDetected.filter(
        (c) => c.type === "text" || c.type === "math",
      );
      if (caps.length === 0) {
        const kinds = lastDetected.map((c) => c.type).join(",") || "none";
        sendResponse({ ok: false, error: `无可识别类型 (检出: ${kinds})` });
        return;
      }
      solveAttempts.delete(caps[0].element);
      solveTextCaptcha(caps[0])
        .then((err) => {
          sendResponse(err ? { ok: false, error: err } : { ok: true, text: lastResult });
        })
        .catch((e) => {
          sendResponse({ ok: false, error: e instanceof Error ? e.message : String(e) });
        });
    })();
    return true; // async
  }
  if (msg?.type === "settings-updated") {
    void refreshSettings();
  }
  if (msg?.type === "get-iframe-rect") {
    // 只有顶层 frame 能测量 iframe 位置；iframe 内收到直接忽略
    if (window !== window.top) return;
    const req = msg as { frameUrl?: string; requestId?: string };
    const iframes = [...document.querySelectorAll("iframe")];
    // src 精确匹配优先，退化为前缀（挑战帧常带变化 query）
    const hit =
      iframes.find((f) => f.src === req.frameUrl) ??
      iframes.find((f) => req.frameUrl && f.src && f.src.split("#")[0] === req.frameUrl.split("#")[0]) ??
      iframes.find((f) => {
        try {
          return req.frameUrl && new URL(f.src).origin === new URL(req.frameUrl).origin;
        } catch {
          return false;
        }
      });
    if (!hit) {
      sendResponse({ type: "iframe-rect", requestId: req.requestId, found: false });
      return;
    }
    const r = hit.getBoundingClientRect();
    sendResponse({
      type: "iframe-rect",
      requestId: req.requestId,
      found: true,
      rect: { x: r.left, y: r.top, w: r.width, h: r.height },
      dpr: window.devicePixelRatio || 1,
    });
  }
});

void refreshSettings();

// 设置热更新：语言/开关改动即时生效，无需刷新页面
chrome.storage.onChanged.addListener(
  onSettingsChanged((next) => {
    settings = next;
    setSolveUiLang(next.lang);
    setSolveUiEnabled(next.showSolveIndicator);
    restart();
  }),
);

// reCAPTCHA iframe 求解独立于页面扫描（自己的 frame 上下文）
// iframe 型求解器按类型开关初始化（observer 一旦注册无法干净摘除，禁用后刷新页面生效）
let rcInited = false;
let hcInited = false;
function initIframeSolvers(): void {
  if (settings.captchaTypes.recaptcha && !rcInited) {
    rcInited = true;
    initRecaptchaSolver();
  }
  if (settings.captchaTypes.hcaptcha && !hcInited) {
    hcInited = true;
    initHcaptchaSolver();
  }
}
// 不在此处同步调用：settings 尚未加载，须等 refreshSettings 完成后按开关初始化

// crxjs content script loader 会调用 onExecute（存在时）
export function onExecute(_perf?: { injectTime: number; loadTime: number }): void {
  // 注入完成，无需额外处理
}
