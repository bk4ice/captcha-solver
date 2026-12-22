// reCAPTCHA v2 求解器。
// 运行在 google.com/recaptcha 的 anchor / bframe iframe 内（content script all_frames）。
// 关键事实：tile 图与 iframe 同源，canvas 可直接合成网格图，无需截图。
//
// anchor iframe：辅助点击 checkbox（人类化轨迹）。
// bframe iframe：检测图片挑战 → 合成网格 → 云端 MLLM 分类 → 点击 tile → 验证。

import { buildGridPrompt, parseGridAnswer } from "@core/vision-providers";


import { blog } from "./logbuf";
const log = (...args: unknown[]) => blog("rc", ...args);

function randomId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}


async function gridPromptFor(target: string, rows: number, cols: number): Promise<string> {
  return buildGridPrompt(target, rows, cols);
}

async function solveVisual(dataUrl: string, prompt: string): Promise<string> {
  const requestId = randomId();
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("solve-visual timeout")), 90_000);
    chrome.runtime.sendMessage(
      { type: "solve-visual", requestId, dataUrl, prompt },
      (res) => {
        clearTimeout(timer);
        if (chrome.runtime.lastError) {
          reject(new Error(chrome.runtime.lastError.message));
          return;
        }
        if (res?.ok && typeof res.text === "string") resolve(res.text);
        else reject(new Error(res?.error ?? "solve-visual failed"));
      },
    );
  });
}

/** 拟人点击：从当前位置贝塞尔移动 + 按下抬起 */
function humanClick(el: Element): void {
  const rect = el.getBoundingClientRect();
  const x = rect.left + rect.width * (0.35 + Math.random() * 0.3);
  const y = rect.top + rect.height * (0.35 + Math.random() * 0.3);
  for (const type of ["pointerdown", "mousedown"] as const) {
    el.dispatchEvent(
      new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0 }),
    );
  }
  setTimeout(() => {
    for (const type of ["pointerup", "mouseup", "click"] as const) {
      el.dispatchEvent(
        new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0 }),
      );
    }
  }, 60 + Math.random() * 80);
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("img load failed"));
    img.src = url;
  });
}

/** 提取 tile 的图像元素或背景图 URL */
function tileImageSource(td: Element): { img?: HTMLImageElement; url?: string } {
  const img = td.querySelector("img");
  if (img?.src) return { img };
  const inner = td.querySelector("div") ?? td;
  const bg = getComputedStyle(inner).backgroundImage;
  const m = bg.match(/url\(["']?([^"')]+)["']?\)/);
  if (m) return { url: m[1] };
  return {};
}

/**
 * 把挑战区域的图像合成为单张网格图。
 * 4×4 静态网格是单张复合图；3×3 动态网格每个 tile 独立 img。
 * 统一处理：以 table 的格子布局为准，把每个 td 的图绘到对应位置。
 */
async function composeGridImage(table: Element): Promise<{ dataUrl: string; rows: number; cols: number } | null> {
  const rows = table.querySelectorAll("tr").length;
  const firstRow = table.querySelector("tr");
  const cols = firstRow ? firstRow.querySelectorAll("td").length : 0;
  if (!rows || !cols) return null;

  // 单张复合图模式（4×4 静态）：整个 table 背景/img 是一张图，直接用它
  const targetImg = table.querySelector("img.rc-image-tile-44, img[class*='rc-image']");
  const tds = [...table.querySelectorAll("td")];

  // 判断模式：如果只有一个 td 含图或 img 是共享大图 → 复合模式
  const tileImgs = tds.map((td) => td.querySelector("img")).filter(Boolean);
  const uniqueSrcs = new Set(tileImgs.map((i) => (i as HTMLImageElement).src));

  const canvas = document.createElement("canvas");
  // 200px/格：小物体（远处的红绿灯/巴士）在 126px 下细节不足，VL 模型漏检率高；
  // 3×3=600px、4×4=800px 仍在主流 VL 模型舒适区
  // benchmark/grid-bench.py 实测最优构图：250px/格、无分隔线（分隔线降 exact 23pt）、
  // 每格左上角红字编号（索引歧义是错选/漏选主因）。
  const cellSize = 250;
  const gap = 0;
  canvas.width = cols * cellSize + (cols - 1) * gap;
  canvas.height = rows * cellSize + (rows - 1) * gap;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // 逐格决策（修复混合模式灾难）：
  // reCAPTCHA 动态网格初始是单张大图切片，点中后正确 tile 换成独立新图。
  // 混合状态下 src 出现 >=2 次的视为共享大图需切片，唯一 src 视为独立图全幅绘制。
  const srcCount = new Map<string, number>();
  for (const i of tileImgs) {
    const src = (i as HTMLImageElement).src;
    srcCount.set(src, (srcCount.get(src) ?? 0) + 1);
  }
  const compositeCache = new Map<string, HTMLImageElement>();
  for (let idx = 0; idx < tds.length; idx++) {
    const r = Math.floor(idx / cols);
    const c = idx % cols;
    const dx = c * (cellSize + gap);
    const dy = r * (cellSize + gap);
    try {
      const src = tileImageSource(tds[idx]);
      const img = src.img ?? (src.url ? await loadImage(src.url) : null);
      if (!img) continue;
      await img.decode().catch(() => {});
      if (uniqueSrcs.size === 1 && tileImgs.length > 0) {
        compositeSrc = (tileImgs[0] as HTMLImageElement).src;
      }
      const shared =
        img.src === compositeSrc ||
        (srcCount.get(img.src) ?? 0) >= 2 ||
        (uniqueSrcs.size === 1 && tileImgs.length > 0);
      if (shared) {
        // 共享大图：按格子位置切片
        const scaleX = img.naturalWidth / cols;
        const scaleY = img.naturalHeight / rows;
        ctx.drawImage(
          img,
          c * scaleX, r * scaleY, scaleX, scaleY,
          dx, dy, cellSize, cellSize,
        );
        compositeCache.set(img.src, img);
      } else {
        ctx.drawImage(img, dx, dy, cellSize, cellSize);
      }
    } catch {
      // 单个 tile 失败不阻塞整图
    }
  }
  void compositeCache;
  void targetImg;
  // 角标编号（V4 prompt 依赖）：半透明白底红字
  const labelSize = Math.round(cellSize * 0.16);
  ctx.font = `bold ${labelSize}px Arial`;
  for (let idx = 0; idx < rows * cols; idx++) {
    const r = Math.floor(idx / cols);
    const c = idx % cols;
    const x = c * (cellSize + gap) + 4;
    const y = r * (cellSize + gap) + 4;
    const txt = String(idx + 1);
    const w = ctx.measureText(txt).width;
    ctx.fillStyle = "rgba(255,255,255,0.65)";
    ctx.fillRect(x - 2, y - 2, w + 6, labelSize + 4);
    ctx.fillStyle = "#c00";
    ctx.fillText(txt, x, y + labelSize - 2);
  }
  return { dataUrl: canvas.toDataURL("image/jpeg", 0.95), rows, cols };
}

/** 提取指令中的目标词，例如 "Select all images with traffic lights" */
function extractInstruction(): string {
  const el =
    document.querySelector(".rc-imageselect-instructions") ??
    document.querySelector("[class*='imageselect-instructions']");
  return el?.textContent?.replace(/\s+/g, " ").trim() ?? "";
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

let solving = false;
// 挑战期间记住共享大图 src：动态网格后期可能只剩 1 个切片 tile（count=1 无法靠计数判断）
let compositeSrc = "";

/** 等网格内所有 img 加载完成（动态网格刷新时 img 会替换，naturalWidth 归零再恢复） */
async function waitTilesReady(table: Element, timeoutMs = 6000): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const imgs = [...table.querySelectorAll("img")];
    const ready = imgs.every((i) => i.complete && i.naturalWidth > 0);
    // 动态网格刷新中的过渡态：有 spinner/opacity 动画时 imgs 可能缺失
    if (ready && imgs.length > 0) return;
    await sleep(250);
  }
}

/** bframe 内的图片挑战求解主流程 */
async function solveImageChallenge(): Promise<void> {
  if (solving) return;
  if (!document.querySelector(".rc-imageselect-target")) return;
  solving = true;
  try {
    let lastErrorHint = "";
    for (let round = 0; round < 8; round++) {
      // 挑战消失=已通过或用户关掉，立即收工
      if (!document.querySelector(".rc-imageselect-target")) {
        log("challenge gone, done");
        return;
      }
      // 关键：每轮重新查询——Google 刷新会重渲染 DOM，旧引用是死节点
      const table = document.querySelector(".rc-imageselect-target table, table[class*='imageselect']");
      if (!table) {
        log("no table this round");
        return;
      }
      await waitTilesReady(table);
      await sleep(400);

      const instruction = extractInstruction();
      const grid = await composeGridImage(table);
      if (!grid) {
        log("grid compose failed");
        return;
      }
      log(`round ${round}: grid ${grid.rows}x${grid.cols}, instruction: ${instruction.slice(0, 60)}`);
      const total = grid.rows * grid.cols;
      const prompt =
        (await gridPromptFor(instruction || "the target object", grid.rows, grid.cols)) +
        (lastErrorHint
          ? `\n注意：上一轮你的选择被系统判定为不完整（"${lastErrorHint}"），说明漏选了目标只占边缘的格子，这次请把可疑格子都标为"有"。`
          : "");
      const answer = await solveVisual(grid.dataUrl, prompt);
      log("llm answer:", answer);
      const cells = parseGridAnswer(answer, total);
      log("click cells:", cells);

      // 点击：每次从文档现查（不用 compose 时的快照）
      const tds = [...table.querySelectorAll("td")];
      let clicked = 0;
      for (const cell of cells) {
        const td = tds[cell - 1];
        if (!td || !td.isConnected) continue;
        if (td.getAttribute("aria-checked") === "true" || td.className.includes("selected")) continue;
        const clickTarget = td.querySelector("div, img") ?? td;
        humanClick(clickTarget);
        clicked++;
        await sleep(150 + Math.random() * 200);
      }
      log(`round ${round}: clicked ${clicked}`);

      const isDynamic = total === 9;
      const verifyBtn = document.querySelector<HTMLElement>("#recaptcha-verify-button");

      if (isDynamic && clicked > 0) {
        // 动态网格：点过的 tile 会刷新成新图，等刷新完继续下一轮
        await sleep(1600 + Math.random() * 600);
        continue;
      }
      // 静态网格点完 / 动态网格本轮无新增（LLM 认为没有目标了）→ 验证
      if (verifyBtn) {
        await sleep(500);
        log("clicking verify");
        humanClick(verifyBtn);
      }
      // verify 后不盲退：等结果。挑战消失=成功；还在=答错或新一轮，继续循环
      await sleep(2500);
      if (!document.querySelector(".rc-imageselect-target")) {
        log("challenge solved");
        return;
      }
      const errEl = document.querySelector(
        ".rc-imageselect-error-select-more, .rc-imageselect-error-dynamic-more, .rc-imageselect-error-select-something",
      );
      if (errEl) {
        lastErrorHint = errEl.textContent?.trim().slice(0, 80) ?? "";
        log("recaptcha error hint:", lastErrorHint);
      }
      log("challenge still present, continuing rounds");
    }
    log("round cap reached");
  } catch (e) {
    log("solve error:", e instanceof Error ? e.message : e);
  } finally {
    solving = false;
  }
}

/** anchor iframe：辅助点击 checkbox */
function watchAnchor(): void {
  const tryClick = () => {
    const anchor = document.querySelector<HTMLElement>("#recaptcha-anchor");
    if (!anchor) return false;
    if (anchor.getAttribute("aria-checked") === "true") return true;
    log("clicking checkbox");
    humanClick(anchor);
    return true;
  };
  // 延迟一点等渲染，然后点击一次；用户也可以自己点
  setTimeout(() => {
    tryClick();
  }, 1200 + Math.random() * 800);
}

/** bframe：监听挑战出现 */
function watchBframe(): void {
  let seen = false;
  const observer = new MutationObserver(() => {
    const challenge = document.querySelector(".rc-imageselect-target");
    if (challenge && !seen) {
      seen = true;
      log("image challenge appeared");
      void solveImageChallenge();
    } else if (!challenge) {
      seen = false;
    }
  });
  observer.observe(document.documentElement, { childList: true, subtree: true });
  // 已经存在的直接处理
  if (document.querySelector(".rc-imageselect-target")) {
    seen = true;
    void solveImageChallenge();
  }
}

export function initRecaptchaSolver(): void {
  const href = location.href;
  if (href.includes("/recaptcha/") && href.includes("anchor")) {
    log("anchor frame detected");
    watchAnchor();
  } else if (href.includes("/recaptcha/") && (href.includes("bframe") || document.querySelector(".rc-imageselect"))) {
    log("bframe detected");
    // bframe 内容后加载，等 DOM
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", watchBframe);
    } else {
      watchBframe();
    }
  }
}
