// Service Worker：消息路由 + offscreen 生命周期 + 跨域图片 fetch + 统计。

import { loadSettings, onSettingsChanged } from "@shared/storage";
import { callVisionService, fetchModelList } from "@core/vision-providers";
import type {
  ContentStateResponse,
  FetchImageRequest,
  FetchImageResponse,
  ModelCheckRequest,
  ModelStateChanged,
  RuntimeMessage,
  SiteStat,
  SolveOcrRequest,
  SolveOcrResponse,
  SolveVisualRequest,
  SolveVisualResponse,
  VisionServiceProbeRequest,
  VisionServiceProbeResponse,
  CaptureRegionRequest,
  CaptureRegionResponse,
  FrameRectResponse,
  CdpDragRequest,
  CdpDragResponse,
} from "@core/types";

// ---------- offscreen 生命周期 ----------

const OFFSCREEN_URL = "src/extension/offscreen/offscreen.html";
let offscreenReady: Promise<void> | null = null;


function hasOffscreenDocument(): Promise<boolean> {
  // chrome.offscreen.hasDocument() 是官方 API；getDocumentUrl 不存在
  const offscreen = chrome.offscreen as unknown as {
    hasDocument?: () => Promise<boolean>;
  };
  if (typeof offscreen.hasDocument !== "function") return Promise.resolve(false);
  return offscreen.hasDocument().catch(() => false);
}

async function ensureOffscreen(): Promise<void> {
  if (offscreenReady) return offscreenReady;
  offscreenReady = (async () => {
    if (await hasOffscreenDocument()) return;
    await chrome.offscreen.createDocument({
      url: OFFSCREEN_URL,
      reasons: [chrome.offscreen.Reason.WORKERS, chrome.offscreen.Reason.BLOBS],
      justification: "本地 ONNX 推理：验证码图片解码与 OCR 识别",
    });
  })();
  try {
    await offscreenReady;
  } catch (e) {
    offscreenReady = null;
    throw e;
  }
}
async function sendToOffscreenOnce<TRes>(msg: RuntimeMessage): Promise<TRes> {
  return new Promise((resolve, reject) => {
    // 打 target 标记，避免 content/popup 的原始消息被 offscreen 重复处理
    chrome.runtime.sendMessage({ ...msg, target: "offscreen" }, (res) => {
      if (chrome.runtime.lastError) {
        reject(new Error(chrome.runtime.lastError.message));
      } else {
        resolve(res as TRes);
      }
    });
  });
}

async function sendToOffscreen<TRes>(msg: RuntimeMessage): Promise<TRes> {
  // createDocument resolve 时 offscreen 的 JS 尚未执行完，监听器未注册。
  // 连接失败时重试，最长等 ~2s
  let lastErr: Error | null = null;
  for (let i = 0; i < 20; i++) {
    try {
      return await sendToOffscreenOnce<TRes>(msg);
    } catch (e) {
      lastErr = e instanceof Error ? e : new Error(String(e));
      if (!/receiving end|does not exist/i.test(lastErr.message)) throw lastErr;
      await new Promise((r) => setTimeout(r, 100));
    }
  }
  throw lastErr ?? new Error("offscreen unreachable");
}

// ---------- 统计 ----------

const STATS_KEY = "captcha_solver_stats_v1";

async function loadStats(): Promise<Record<string, SiteStat>> {
  const obj = await chrome.storage.local.get(STATS_KEY);
  return (obj[STATS_KEY] as Record<string, SiteStat>) ?? {};
}

async function recordStat(
  host: string,
  captchaType: string,
  success: boolean,
  elapsedMs: number,
) {
  const stats = await loadStats();
  const key = `${host}|${captchaType}`;
  const stat =
    stats[key] ?? { host, captchaType: captchaType as SiteStat["captchaType"], success: 0, failure: 0, totalElapsedMs: 0 };
  if (success) stat.success++;
  else stat.failure++;
  stat.totalElapsedMs += elapsedMs;
  stats[key] = stat;
  await chrome.storage.local.set({ [STATS_KEY]: stats });
}

// ---------- 消息路由 ----------

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  (async () => {
    switch (msg?.type) {
      case "solve-ocr": {
        await ensureOffscreen();
        const req = msg as SolveOcrRequest;
        const res = await sendToOffscreen<SolveOcrResponse>(req);
        if (sender.tab?.url) {
          const host = new URL(sender.tab.url).host;
          await recordStat(host, "text", res.ok, res.elapsedMs ?? 0);
        }
        sendResponse(res);
        break;
      }
      case "test-ocr": {
        await ensureOffscreen();
        const res = await sendToOffscreen<SolveOcrResponse>(msg);
        sendResponse(res);
        break;
      }
      case "model-download": {
        await ensureOffscreen();
        await sendToOffscreen<{ ok: boolean }>(msg);
        sendResponse({ ok: true });
        break;
      }
      case "model-check": {
        // OPFS 只在 offscreen 可读；转发查询
        await ensureOffscreen();
        const m = msg as ModelCheckRequest;
        const res = await sendToOffscreen<{ installed: boolean }>(m);
        sendResponse(res);
        break;
      }
      case "model-state-changed": {
        // offscreen 广播下载进度，转发给 options/popup
        const sc = msg as ModelStateChanged;
        for (const tab of await chrome.tabs.query({})) {
          if (tab.id !== undefined) {
            chrome.tabs.sendMessage(tab.id, sc).catch(() => {});
          }
        }
        sendResponse({ ok: true });
        break;
      }
      case "ocr-warmup": {
        await ensureOffscreen();
        const res = await sendToOffscreen<{ ok: boolean; error?: string }>(msg);
        sendResponse(res);
        break;
      }
      case "fetch-image": {
        const req = msg as FetchImageRequest;
        const res = await fetchImage(req.url);
        sendResponse(res);
        break;
      }
      case "get-settings-proxy": {
        // content script 在 chrome.storage 不可用的上下文（部分跨域 iframe）的代理读取
        const settings = await loadSettings();
        sendResponse({ settings });
        break;
      }
      case "solve-visual": {
        // 视觉求解：remote=云端 OpenAI 兼容（SW 直连）；local=本地 VLM（offscreen transformers.js）
        const req = msg as SolveVisualRequest;
        try {
          const settings = await loadSettings();
          const svc = settings.visionServices.find(
            (s) => s.id === settings.activeVisionServiceId && s.enabled,
          ) ?? settings.visionServices.find((s) => s.enabled);
          if (!svc) {
            throw new Error("未配置云端视觉服务，请在设置页 → 引擎中心添加并激活");
          }
          const text = await callVisionService(svc, req.dataUrl, req.prompt);
          sendResponse({
            type: "solve-visual-result",
            requestId: req.requestId,
            ok: true,
            text,
          } satisfies SolveVisualResponse);
        } catch (e) {
          sendResponse({
            type: "solve-visual-result",
            requestId: req.requestId,
            ok: false,
            error: e instanceof Error ? e.message : String(e),
          } satisfies SolveVisualResponse);
        }
        break;
      }
      case "cdp-drag": {
        // 合成事件被 isTrusted 拦截后的真实输入路径：chrome.debugger CDP
        // Input.dispatchMouseEvent 产生内核级可信事件。坐标转换复用 iframe-rect 基建。
        const req = msg as CdpDragRequest;
        const tabId = sender.tab?.id;
        const frameUrl = sender.url ?? sender.origin ?? "";
        const respond = (r: Omit<CdpDragResponse, "requestId">) =>
          sendResponse({ ...r, type: "cdp-drag-result", requestId: req.requestId });
        await (async () => {
          let attached = false;
          try {
            if (tabId === undefined) throw new Error("no tab");
            const rectRes = (await chrome.tabs.sendMessage(tabId, {
              type: "get-iframe-rect",
              requestId: req.requestId,
              frameUrl,
            })) as FrameRectResponse | undefined;
            if (!rectRes?.found || !rectRes.rect) {
              throw new Error("top frame 未找到对应 iframe");
            }
            const ax = (v: number) => rectRes.rect!.x + v;
            const ay = (v: number) => rectRes.rect!.y + v;

            await chrome.debugger.attach({ tabId }, "1.3");
            attached = true;
            const cmd = (method: string, params: Record<string, unknown>) =>
              chrome.debugger.sendCommand({ tabId }, method, params);
            const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

            const fx = ax(req.from.x);
            const fy = ay(req.from.y);
            const tx = ax(req.to.x);
            const ty = ay(req.to.y);
            await cmd("Input.dispatchMouseEvent", { type: "mouseMoved", x: fx, y: fy });
            await sleep(60);
            await cmd("Input.dispatchMouseEvent", {
              type: "mousePressed", x: fx, y: fy,
              button: "left", buttons: 1, clickCount: 1,
            });
            await sleep(120);
            const steps = 18;
            for (let i = 1; i <= steps; i++) {
              const t = i / steps;
              const ease = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
              await cmd("Input.dispatchMouseEvent", {
                type: "mouseMoved",
                x: fx + (tx - fx) * ease,
                y: fy + (ty - fy) * ease + Math.sin(t * Math.PI) * 6,
                button: "left", buttons: 1,
              });
              await sleep(18 + Math.random() * 20);
            }
            await sleep(80);
            await cmd("Input.dispatchMouseEvent", {
              type: "mouseReleased", x: tx, y: ty,
              button: "left", buttons: 1, clickCount: 1,
            });
            respond({ type: "cdp-drag-result", ok: true });
          } catch (e) {
            respond({
              type: "cdp-drag-result",
              ok: false,
              error: e instanceof Error ? e.message : String(e),
            });
          } finally {
            if (attached && tabId !== undefined) {
              await chrome.debugger.detach({ tabId }).catch(() => {});
            }
          }
        })();
        break;
      }
      case "capture-region": {
        // iframe 内 content 请求截取自己视口：跨域 canvas 污染的绕过方案。
        // 流程：顶层 frame 量出 iframe 元素位置 → captureVisibleTab → 按 dpr 裁剪。
        const req = msg as CaptureRegionRequest;
        const tabId = sender.tab?.id;
        const frameUrl = sender.url ?? sender.origin ?? "";
        try {
          if (tabId === undefined) throw new Error("no tab");
          const rectRes = (await chrome.tabs.sendMessage(tabId, {
            type: "get-iframe-rect",
            requestId: req.requestId,
            frameUrl,
          })) as FrameRectResponse | undefined;
          if (!rectRes?.found || !rectRes.rect) {
            throw new Error("top frame 未找到对应 iframe（跨域嵌套过深或 src 不匹配）");
          }
          const tab = await chrome.tabs.get(tabId);
          const shot = await chrome.tabs.captureVisibleTab(tab.windowId, { format: "png" });
          // dataURL → bitmap → 裁剪（SW 内用 OffscreenCanvas）
          const blob = await (await fetch(shot)).blob();
          const bitmap = await createImageBitmap(blob);
          const dpr = rectRes.dpr ?? 1;
          const sx = Math.max(0, Math.round(rectRes.rect.x * dpr));
          const sy = Math.max(0, Math.round(rectRes.rect.y * dpr));
          const sw = Math.min(bitmap.width - sx, Math.round(rectRes.rect.w * dpr));
          const sh = Math.min(bitmap.height - sy, Math.round(rectRes.rect.h * dpr));
          if (sw <= 0 || sh <= 0) throw new Error("裁剪区域为空");
          const canvas = new OffscreenCanvas(sw, sh);
          const ctx = canvas.getContext("2d", { willReadFrequently: true });
          if (!ctx) throw new Error("no 2d ctx");
          ctx.drawImage(bitmap, sx, sy, sw, sh, 0, 0, sw, sh);
          bitmap.close();
          const outBlob = await canvas.convertToBlob({ type: "image/png" });
          const buf = await outBlob.arrayBuffer();
          // base64 编码（SW 无 FileReader）
          let bin = "";
          const bytes = new Uint8Array(buf);
          for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
          sendResponse({
            type: "capture-region-result",
            requestId: req.requestId,
            ok: true,
            dataUrl: `data:image/png;base64,${btoa(bin)}`,
          } satisfies CaptureRegionResponse);
        } catch (e) {
          sendResponse({
            type: "capture-region-result",
            requestId: req.requestId,
            ok: false,
            error: e instanceof Error ? e.message : String(e),
          } satisfies CaptureRegionResponse);
        }
        break;
      }
      case "vision-service-probe": {
        const req = msg as VisionServiceProbeRequest;
        const startedAt = Date.now();
        try {
          if (req.action === "models") {
            const models = await fetchModelList(req.service);
            sendResponse({
              type: "vision-service-probe-result",
              requestId: req.requestId,
              ok: true,
              models,
              elapsedMs: Date.now() - startedAt,
            } satisfies VisionServiceProbeResponse);
          } else {
            // 用 1×1 像素图+简短发问做连通性测试，省 token
            const pixel =
              "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
            const text = await callVisionService(req.service, pixel, "回答数字1");
            sendResponse({
              type: "vision-service-probe-result",
              requestId: req.requestId,
              ok: true,
              text: text.slice(0, 100),
              elapsedMs: Date.now() - startedAt,
            } satisfies VisionServiceProbeResponse);
          }
        } catch (e) {
          sendResponse({
            type: "vision-service-probe-result",
            requestId: req.requestId,
            ok: false,
            error: e instanceof Error ? e.message : String(e),
            elapsedMs: Date.now() - startedAt,
          } satisfies VisionServiceProbeResponse);
        }
        break;
      }
      case "content-get-state": {
        // 转发给对应 tab 的 content script
        const tabId = sender.tab?.id;
        if (tabId === undefined) {
          sendResponse({ ok: false });
          break;
        }
        chrome.tabs.sendMessage(tabId, { type: "get-state" }, (res) => {
          sendResponse((res ?? { ok: false }) as ContentStateResponse);
        });
        break;
      }
      default:
        sendResponse({ ok: false, error: `unknown: ${msg?.type}` });
    }
  })().catch((e) => {
    // 不让异常吞掉响应，否则调用方只能看到 port closed
    sendResponse({ ok: false, error: e instanceof Error ? e.message : String(e) });
  });
  return true; // async
});

/** 扩展 origin 免 CORS，跨域图片 → dataURL */
async function fetchImage(url: string): Promise<FetchImageResponse> {
  try {
    const res = await fetch(url, { credentials: "include" });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const blob = await res.blob();
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as string);
      reader.onerror = () => reject(new Error("read failed"));
      reader.readAsDataURL(blob);
    });
    return { type: "fetch-image-result", ok: true, dataUrl };
  } catch (e) {
    return { type: "fetch-image-result", ok: false, error: String(e) };
  }
}

// ---------- 右键菜单 ----------

chrome.runtime.onInstalled.addListener(async () => {
  chrome.contextMenus.create({
    id: "solve-image-captcha",
    title: "识别此验证码",
    contexts: ["image"],
  });
  // 安装后预热 OCR 模型（若已下载）
  chrome.alarms.create("warmup", { when: Date.now() + 2000 });
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === "warmup") {
    ensureOffscreen()
      .then(() => sendToOffscreen<{ ok: boolean }>({ type: "ocr-warmup" }))
      .catch(() => {});
  }
});

chrome.contextMenus.onClicked.addListener(async (info) => {
  if (info.menuItemId !== "solve-image-captcha" || !info.srcUrl) return;
  const tabId = (info as chrome.contextMenus.OnClickData & { tabId?: number }).tabId;
  if (tabId === undefined || tabId < 0) return;
  try {
    const imgRes = await fetchImage(info.srcUrl);
    if (!imgRes.ok || !imgRes.dataUrl) return;
    await ensureOffscreen();
    const res = await sendToOffscreen<SolveOcrResponse>({
      type: "solve-ocr",
      requestId: "context-menu",
      dataUrl: imgRes.dataUrl,
    });
    if (res.ok && res.text) {
      await chrome.scripting.executeScript({
        target: { tabId },
        func: (text: string) => {
          navigator.clipboard.writeText(text);
        },
        args: [res.text],
      });
    }
  } catch {
    // 忽略
  }
});

// ---------- 设置热更新 ----------

chrome.storage.onChanged.addListener(
  onSettingsChanged((settings) => {
    // 设置变化时广播给所有 content script
    void (async () => {
      const tabs = await chrome.tabs.query({});
      for (const tab of tabs) {
        if (tab.id === undefined) continue;
        chrome.tabs.sendMessage(tab.id, { type: "settings-updated", settings }).catch(() => {});
      }
    })();
  }),
);
