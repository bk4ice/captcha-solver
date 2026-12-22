// Offscreen document：推理引擎宿主。
// 持有 EnginePool + ModelDownloader，响应 background 转发的消息。

import * as ort from "onnxruntime-web";
import { EnginePool } from "@core/engine-pool";
import { DdddOcrEngine } from "@core/ocr-engine";
import { ModelDownloader } from "@core/model-downloader";
import { CATALOG, getModel } from "@core/model-catalog";
import { dataUrlToBlob } from "@core/image-processor";
import { isModelDownloaded } from "@core/model-downloader";
import { loadSettings } from "@shared/storage";
import type {
  DownloadModelRequest,
  ModelCheckRequest,
  ModelStateChanged,
  OcrResult,
  SolveOcrRequest,
  SolveOcrResponse,
  TestOcrRequest,
} from "@core/types";

const pool = new EnginePool();
const downloader = new ModelDownloader({
  onState: (state) => {
    // 发给 background，由它转发给 options 页面
    chrome.runtime
      .sendMessage({ type: "model-state-changed", state } satisfies ModelStateChanged)
      .catch(() => {});
  },
});

pool.register("ddddocr-common", () => {
  return new DdddOcrEngine({
    ort,
    wasmPaths: chrome.runtime.getURL("ort/"),
    numThreads: 2,
  });
});

// 首装自动下载：装完即用是扩展的基本契约——让用户手动进设置页点下载
// 是评测一星生产线。在途去重：并发求解共享同一次下载。
let ocrDownloadInflight: Promise<void> | null = null;

async function ensureOcrModel(): Promise<void> {
  const manifest = getModel("ddddocr-common");
  if (!manifest) throw new Error("model not in catalog");
  if (await isModelDownloaded(manifest)) return;
  if (!ocrDownloadInflight) {
    ocrDownloadInflight = (async () => {
      const settings = await loadSettings();
      await downloader.download(manifest, settings.sourceOrder);
    })().finally(() => {
      ocrDownloadInflight = null;
    });
  }
  await ocrDownloadInflight;
  // 下载流程结束的最终确认——失败时错误消息带上下文
  if (!(await isModelDownloaded(manifest))) {
    throw new Error("ocr model auto-download failed; check network or download source in settings");
  }
}


// ---------- 感知哈希缓存（Tier 0）----------
// 同一张验证码重复出现时直接回放上次的 OCR 结果，跳过推理。
// aHash 16x16 → 256bit，汉明距 <=8 视为同图。内存缓存，offscreen 存活期有效。

const HASH_BITS = 256;
const HASH_THRESHOLD = 8;
const CACHE_TTL_MS = 10 * 60 * 1000;
const CACHE_MAX = 200;
const hashCache = new Map<bigint, { text: string; at: number }>();

async function aHash(blob: Blob): Promise<bigint | null> {
  try {
    const bitmap = await createImageBitmap(blob);
    const size = 16;
    const canvas = new OffscreenCanvas(size, size);
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return null;
    ctx.drawImage(bitmap, 0, 0, size, size);
    bitmap.close();
    const d = ctx.getImageData(0, 0, size, size).data;
    const gray = new Array<number>(size * size);
    let sum = 0;
    for (let i = 0; i < gray.length; i++) {
      gray[i] = (d[i * 4] * 19595 + d[i * 4 + 1] * 38470 + d[i * 4 + 2] * 7471) >> 16;
      sum += gray[i];
    }
    const mean = sum / gray.length;
    let bits = 0n;
    for (let i = 0; i < gray.length; i++) {
      if (gray[i] >= mean) bits |= 1n << BigInt(i);
    }
    return bits;
  } catch {
    return null;
  }
}

function hamming(a: bigint, b: bigint): number {
  let x = a ^ b;
  let count = 0;
  while (x > 0n) {
    count += Number(x & 1n);
    x >>= 1n;
  }
  return count;
}

function cacheLookup(hash: bigint): string | null {
  const now = Date.now();
  for (const [h, entry] of hashCache) {
    if (now - entry.at > CACHE_TTL_MS) {
      hashCache.delete(h);
      continue;
    }
    if (hamming(h, hash) <= HASH_THRESHOLD) return entry.text;
  }
  return null;
}

function cacheStore(hash: bigint, text: string): void {
  if (hashCache.size >= CACHE_MAX) {
    // 简单淘汰最旧
    let oldest: bigint | null = null;
    let oldestAt = Infinity;
    for (const [h, e] of hashCache) {
      if (e.at < oldestAt) {
        oldestAt = e.at;
        oldest = h;
      }
    }
    if (oldest !== null) hashCache.delete(oldest);
  }
  hashCache.set(hash, { text, at: Date.now() });
}
void HASH_BITS;

async function handleSolveOcr(req: SolveOcrRequest): Promise<SolveOcrResponse> {
  try {
    await ensureOcrModel();
    const engine = await pool.get("ddddocr-common");
    const blob = dataUrlToBlob(req.dataUrl);
    // 感知哈希缓存：命中直接返回上次结果
    const hash = await aHash(blob);
    if (hash !== null) {
      const cached = cacheLookup(hash);
      if (cached !== null) {
        return {
          type: "solve-ocr-result",
          requestId: req.requestId,
          ok: true,
          text: cached,
          confidence: 1,
          elapsedMs: 0,
        };
      }
    }
    const res = (await engine.infer(blob)) as OcrResult;
    if (hash !== null && res.text) cacheStore(hash, res.text);
    return {
      type: "solve-ocr-result",
      requestId: req.requestId,
      ok: true,
      text: res.text,
      confidence: res.confidence,
      elapsedMs: res.elapsedMs,
    };
  } catch (e) {
    return {
      type: "solve-ocr-result",
      requestId: req.requestId,
      ok: false,
      error: e instanceof Error ? e.message : String(e),
    };
  }
}

async function handleTestOcr(req: TestOcrRequest): Promise<SolveOcrResponse> {
  return handleSolveOcr({
    type: "solve-ocr",
    requestId: "test",
    dataUrl: req.dataUrl,
  });
}

async function handleDownload(req: DownloadModelRequest): Promise<void> {
  const manifest = CATALOG.find((m) => m.id === req.modelId);
  if (!manifest) return;
  const settings = await loadSettings();
  switch (req.action) {
    case "start":
      await downloader.download(manifest, settings.sourceOrder);
      break;
    case "pause":
      downloader.pause(manifest.id);
      break;
    case "resume":
      await downloader.download(manifest, settings.sourceOrder);
      break;
    case "cancel":
      await downloader.cancel(manifest.id);
      break;
  }
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  // 只处理明确发给 offscreen 的消息；
  // content/popup/options 的原始消息由 service worker 转发时打上 target
  if (msg?.target !== "offscreen") return;
  (async () => {
    switch (msg?.type) {
      case "solve-ocr":
        sendResponse(await handleSolveOcr(msg));
        break;
      case "test-ocr":
        sendResponse(await handleTestOcr(msg));
        break;
      case "model-download":
        // 立即响应，下载在后台跑；进度与错误经由 model-state-changed 广播
        sendResponse({ ok: true });
        handleDownload(msg).catch(() => {});
        break;
      case "model-check": {
        const req = msg as ModelCheckRequest;
        const manifest = CATALOG.find((m) => m.id === req.modelId);
        sendResponse({
          installed: manifest ? await isModelDownloaded(manifest) : false,
        });
        break;
      }
      case "ocr-warmup":
        // 预热：模型已下载则提前创建 session，消除 WASM 冷启动
        try {
          await ensureOcrModel();
          await pool.get("ddddocr-common");
          sendResponse({ ok: true, warmed: true });
        } catch (e) {
          sendResponse({ ok: false, error: String(e) });
        }
        break;
      default:
        sendResponse({ ok: false, error: `unknown message: ${msg?.type}` });
    }
  })().catch((e) => {
    sendResponse({ ok: false, error: e instanceof Error ? e.message : String(e) });
  });
  return true; // async
});
