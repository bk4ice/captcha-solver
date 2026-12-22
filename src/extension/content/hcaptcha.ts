// hCaptcha 求解器。
// checkbox iframe: hcaptcha.com 的 checkbox 帧；挑战帧含 .task-image tile。
// tile 图托管在 imgs.hcaptcha.com（跨域），content 无法直接 canvas 读取，
// 统一走 SW fetch-image 转 dataURL 后合成（dataURL 不污染 canvas）。

import { buildGridPrompt, parseGridAnswer } from "@core/vision-providers";


import { blog } from "./logbuf";
const log = (...args: unknown[]) => blog("hc", ...args);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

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

async function fetchAsDataUrl(url: string): Promise<string> {
  return new Promise((resolve, reject) => {
    chrome.runtime.sendMessage({ type: "fetch-image", url }, (res) => {
      if (res?.ok && res.dataUrl) resolve(res.dataUrl);
      else reject(new Error(res?.error ?? "fetch-image failed"));
    });
  });
}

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

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("img load failed"));
    img.src = src;
  });
}

/** 合成 tile 网格为单图。tile 布局按 DOM 顺序 row-major */
async function composeGrid(tiles: Element[]): Promise<{ dataUrl: string; cols: number; rows: number } | null> {
  if (tiles.length === 0) return null;
  const cols = Math.round(Math.sqrt(tiles.length));
  const rows = Math.ceil(tiles.length / cols);
  // 同 recaptcha：250px/格、无分隔线、角标编号（grid-bench 实测最优）
  const cell = 250;
  const gap = 0;
  const canvas = document.createElement("canvas");
  canvas.width = cols * cell + (cols - 1) * gap;
  canvas.height = rows * cell + (rows - 1) * gap;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  await Promise.all(
    tiles.map(async (tile, idx) => {
      const inner = tile.querySelector("div") ?? tile;
      const bg = getComputedStyle(inner).backgroundImage;
      const m = bg.match(/url\(["']?([^"')]+)["']?\)/);
      if (!m) return;
      try {
        const dataUrl = await fetchAsDataUrl(m[1]);
        const img = await loadImage(dataUrl);
        const r = Math.floor(idx / cols);
        const c = idx % cols;
        ctx.drawImage(img, c * (cell + gap), r * (cell + gap), cell, cell);
      } catch {
        // 单 tile 失败跳过
      }
    }),
  );
  const labelSize = Math.round(cell * 0.16);
  ctx.font = `bold ${labelSize}px Arial`;
  for (let idx = 0; idx < rows * cols; idx++) {
    const r = Math.floor(idx / cols);
    const c = idx % cols;
    const x = c * (cell + gap) + 4;
    const y = r * (cell + gap) + 4;
    const txt = String(idx + 1);
    const w = ctx.measureText(txt).width;
    ctx.fillStyle = "rgba(255,255,255,0.65)";
    ctx.fillRect(x - 2, y - 2, w + 6, labelSize + 4);
    ctx.fillStyle = "#c00";
    ctx.fillText(txt, x, y + labelSize - 2);
  }
  return { dataUrl: canvas.toDataURL("image/jpeg", 0.95), cols, rows };
}

function extractPrompt(): string {
  const el = document.querySelector(".prompt-text") ?? document.querySelector("[class*='prompt']");
  return el?.textContent?.replace(/\s+/g, " ").trim() ?? "";
}

// ---------- 拖拽型挑战（"Drag the X onto the Y"） ----------
// canvas 渲染且图片跨域污染，唯一路线是 captureVisibleTab 截图。
// 坐标系设计：截图区域即本 frame 视口，MLLM 返回的百分比 × innerWidth/innerHeight
// 即得 frame 内 client 坐标，无需知道 iframe 在顶层的位置。

interface Point {
  x: number;
  y: number;
}

async function captureSelfViewport(): Promise<string> {
  const requestId = randomId();
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("capture-region timeout")), 15_000);
    chrome.runtime.sendMessage({ type: "capture-region", requestId }, (res) => {
      clearTimeout(timer);
      if (chrome.runtime.lastError) {
        reject(new Error(chrome.runtime.lastError.message));
        return;
      }
      if (res?.ok && res.dataUrl) resolve(res.dataUrl);
      else reject(new Error(res?.error ?? "capture-region failed"));
    });
  });
}

/** CDP 真实输入拖拽（合成事件被 isTrusted 拦截时的内核级路径） */
async function cdpDrag(from: Point, to: Point): Promise<boolean> {
  const requestId = randomId();
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(false), 20_000);
    chrome.runtime.sendMessage(
      { type: "cdp-drag", requestId, from, to },
      (res) => {
        clearTimeout(timer);
        if (chrome.runtime.lastError || !res?.ok) {
          log("cdp-drag failed:", chrome.runtime.lastError?.message ?? res?.error);
          resolve(false);
          return;
        }
        resolve(true);
      },
    );
  });
}

/** 解析拖拽答案：两对坐标（起点;终点），百分比 */
function parseDragAnswer(text: string): { from: Point; to: Point } | null {
  const nums = text.match(/\d+(?:\.\d+)?/g)?.map(Number) ?? [];
  if (nums.length < 4) return null;
  const clamp = (v: number) => Math.min(100, Math.max(0, v > 1 || v === 1 ? v : v * 100));
  return {
    from: { x: clamp(nums[0]), y: clamp(nums[1]) },
    to: { x: clamp(nums[2]), y: clamp(nums[3]) },
  };
}

function firePointer(target: Element | Document, type: string, x: number, y: number): void {
  const init: PointerEventInit = {
    bubbles: true,
    cancelable: true,
    clientX: x,
    clientY: y,
    button: type.includes("move") ? 0 : 0, // 拖拽中左键按下；up 时 button=0 表示释放的是左键
    buttons: type.includes("down") || type.includes("move") ? 1 : 0,
    pointerId: 1,
    pointerType: "mouse",
    isPrimary: true,
  };
  try {
    target.dispatchEvent(type.startsWith("pointer") ? new PointerEvent(type, init) : new MouseEvent(type, init));
  } catch {
    target.dispatchEvent(new MouseEvent(type.replace("pointer", "mouse"), init));
  }
}

/** 拟人拖拽：贝塞尔-ish 抖动轨迹，20+ 步 */
async function humanDrag(from: Point, to: Point): Promise<void> {
  const startEl = document.elementFromPoint(from.x, from.y) ?? document.body;
  log("drag start el:", startEl.tagName, (startEl as HTMLElement).className?.slice?.(0, 40));
  // 真实事件顺序：pointerover/enter → pointerdown → mousedown
  firePointer(startEl, "pointerover", from.x, from.y);
  firePointer(startEl, "pointerdown", from.x, from.y);
  firePointer(startEl, "mousedown", from.x, from.y);
  await sleep(80 + Math.random() * 60);

  const steps = 18 + Math.floor(Math.random() * 8);
  // 轻微弧线：中间加一个垂直偏移
  const arc = (Math.random() - 0.5) * 30;
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    // easeInOut 让起步和停稳更自然
    const ease = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
    const x = from.x + (to.x - from.x) * ease;
    const y = from.y + (to.y - from.y) * ease + Math.sin(t * Math.PI) * arc * 0.2;
    // 派发到拖拽起点元素（canvas 游戏的监听器多半挂在元素本身）；
    // bubbles 后 window/document 上的监听器也能收到
    firePointer(startEl, "pointermove", x, y);
    firePointer(startEl, "mousemove", x, y);
    await sleep(16 + Math.random() * 22);
  }
  await sleep(60 + Math.random() * 80);
  const endEl = document.elementFromPoint(to.x, to.y) ?? document.body;
  // up 阶段：元素一份 + startEl 兜底（canvas 游戏的 up 监听也常挂在起始元素）
  firePointer(endEl, "pointerup", to.x, to.y);
  firePointer(endEl, "mouseup", to.x, to.y);
  if (endEl !== startEl) {
    firePointer(startEl, "pointerup", to.x, to.y);
    firePointer(startEl, "mouseup", to.x, to.y);
  }
}

let dragSolving = false;

async function solveDragChallenge(): Promise<void> {
  if (dragSolving) return;
  if (!tryAcquire("drag")) return;
  dragSolving = true;
  try {
    // hCaptcha 拖拽型通常多轮（每轮一次拖拽后自动校验进下一轮）
    for (let round = 0; round < 5; round++) {
      if (!isDragChallenge()) {
        log("drag challenge gone, done");
        return;
      }
      const instruction = extractPrompt();
      log(`drag round ${round}, instruction:`, instruction.slice(0, 80));
      const shot = await captureSelfViewport();
    const prompt =
      `这是一张 hCaptcha 拖拽验证码的截图。页面的指令是："${instruction}"。` +
      `请严格按指令推理：先理解要拖哪一块、拖到哪里，再给出两个位置的坐标：` +
      `1) 需要拖拽的物体中心；2) 应该拖放到的目标位置中心。` +
      `坐标用图片宽高的百分比表示（0-100），格式为 x,y。` +
      `第一行是拖拽起点（物体），第二行是终点（目标），不要任何其他文字。` +
      `例如：\n23,45\n67,80`;
      const answer = await solveVisual(shot, prompt);
      log("drag answer:", answer);
      const coords = parseDragAnswer(answer);
      if (!coords) {
        log("无法解析拖拽坐标");
        return;
      }
      // 百分比 → frame 内 client 坐标
      const from = { x: (coords.from.x / 100) * window.innerWidth, y: (coords.from.y / 100) * window.innerHeight };
      const to = { x: (coords.to.x / 100) * window.innerWidth, y: (coords.to.y / 100) * window.innerHeight };
      log(`drag (${from.x.toFixed(0)},${from.y.toFixed(0)}) → (${to.x.toFixed(0)},${to.y.toFixed(0)})`);
      const ok = await cdpDrag(from, to);
      if (!ok) {
        log("cdp drag unavailable, fallback to synthetic events");
        await humanDrag(from, to);
      }
      // 拖拽后等校验，然后点"下一个"按钮推进到下一题
      await sleep(1800);
      if (!document.querySelector(".challenge-view, .challenge-container")) {
        log("challenge view gone, done");
        return;
      }
      const next = document.querySelector<HTMLElement>(".button-submit");
      if (next) {
        log("clicking next/submit");
        humanClick(next);
        await sleep(1500);
      } else {
        log("no next button, waiting");
        await sleep(1000);
      }
    }
    log("drag round cap reached");
  } catch (e) {
    log("drag error:", e instanceof Error ? e.message : e);
  } finally {
    dragSolving = false;
    release("drag");
  }
}

/** 在指定 client 坐标派发完整鼠标事件序列（点位挑战的点击位置本身是答案） */
function clickAt(x: number, y: number): void {
  const el = document.elementFromPoint(x, y);
  if (!el) return;
  const base = {
    bubbles: true,
    cancelable: true,
    view: window,
    clientX: x,
    clientY: y,
    button: 0,
  };
  for (const type of ["pointerdown", "mousedown", "pointerup", "mouseup", "click"]) {
    const ev =
      type.startsWith("pointer")
        ? new PointerEvent(type, { ...base, pointerType: "mouse", isPrimary: true })
        : new MouseEvent(type, base);
    el.dispatchEvent(ev);
  }
}

let pointSolving = false;

/** 解析多对坐标："42,63" 或 "42,63; 10,20" 或两行 */
function parsePointPairs(text: string): Point[] {
  const nums = text.match(/\d+(?:\.\d+)?/g)?.map(Number) ?? [];
  const clamp = (v: number) => Math.min(100, Math.max(0, v > 1 ? v : v * 100));
  const out: Point[] = [];
  const seen = new Set<string>();
  for (let i = 0; i + 1 < nums.length; i += 2) {
    // >100 的多半是模型吐了像素值（如 565），clamp 到边缘只会乱点——丢弃
    if (nums[i] > 100 || nums[i + 1] > 100) continue;
    const pt = { x: clamp(nums[i]), y: clamp(nums[i + 1]) };
    const key = `${Math.round(pt.x)},${Math.round(pt.y)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(pt);
  }
  return out;
}

/**
 * 点位型挑战（bounding/click-on-object）：无网格 tile，需在图片正确位置单击。
 * hCaptcha 该型常为多轮（点完一张出下一张），偶尔一图多点——循环到挑战消失或轮次上限。
 */
async function solvePointChallenge(): Promise<void> {
  if (pointSolving) return;
  if (!tryAcquire("point")) return;
  pointSolving = true;
  try {
    for (let round = 0; round < 6; round++) {
      if (!isPointChallenge()) {
        log("point challenge gone, done");
        return;
      }
      const instruction = extractPrompt();
      log(`point round ${round}, instruction:`, instruction.slice(0, 80));
      const shot = await captureSelfViewport();
      const prompt =
        `这是一张 hCaptcha 验证码的截图。页面的指令是："${instruction}"。` +
        `请严格按照指令，给出所有需要点击的位置。` +
        `坐标用图片宽高的百分比表示（0-100），格式为 x,y；多个位置用分号分隔。` +
        `只输出坐标，不要任何其他文字。例如：42,63 或 42,63;10,20`;
      const answer = await solveVisual(shot, prompt);
      log("point answer:", answer);
      const pairs = parsePointPairs(answer);
      if (pairs.length === 0) {
        log("无法解析点位坐标");
        return;
      }
      for (const pt of pairs.slice(0, 4)) {
        const x = (pt.x / 100) * window.innerWidth;
        const y = (pt.y / 100) * window.innerHeight;
        log(`click at (${x.toFixed(0)},${y.toFixed(0)})`);
        clickAt(x, y);
        await sleep(700 + Math.random() * 400);
      }
      // 等校验动画，然后点"下一个"按钮推进到下一题
      await sleep(1200);
      if (!document.querySelector(".challenge-view, .challenge-container")) {
        log("challenge view gone, done");
        return;
      }
      const next = document.querySelector<HTMLElement>(".button-submit");
      if (next) {
        log("clicking next/submit");
        humanClick(next);
        await sleep(1500); // 等下一张图加载
      } else {
        log("no next button, waiting");
        await sleep(1000);
      }
    }
    log("point round cap reached");
  } catch (e) {
    log("point error:", e instanceof Error ? `${e.message} | ${(e.stack ?? "").split("\n")[1]?.trim() ?? ""}` : e);
  } finally {
    pointSolving = false;
    release("point");
  }
}

/** 点位型：有挑战视图但无网格、非拖拽。hCaptcha 该型必有 .challenge-view 内的单张大图 */
function isPointChallenge(): boolean {
  if (document.querySelector(".task-image")) return false;
  if (isDragChallenge()) return false;
  if (!document.querySelector(".challenge-view, .challenge-container")) return false;
  return extractPrompt().length > 0;
}

/** 是否拖拽型挑战：无网格 tile + 提示词含 drag/move 语义 */
function isDragChallenge(): boolean {
  if (document.querySelector(".task-image")) return false;
  const text = extractPrompt().toLowerCase();
  // hCaptcha 按浏览器语言本地化指令，必须中英双语匹配
  return /drag|move|drop|拖|移动/.test(text);
}

/**
 * 单一所有者仲裁：hCaptcha 答错会轮换题型，多个 solver 会同时对同一挑战出手
 * （抢点"下一个"按钮、重复点击）。谁先看门归谁，退出循环即释放。
 */
type SolverKind = "grid" | "drag" | "point";
let owner: SolverKind | "" = "";
function tryAcquire(kind: SolverKind): boolean {
  if (owner === "") {
    owner = kind;
    return true;
  }
  return owner === kind;
}
function release(kind: SolverKind): void {
  if (owner === kind) owner = "";
}

let solving = false;

async function solveChallenge(): Promise<void> {
  if (solving) return;
  const tiles = [...document.querySelectorAll(".task-image")];
  if (tiles.length === 0) return;
  if (!tryAcquire("grid")) return;
  solving = true;
  try {
    for (let round = 0; round < 3; round++) {
      await sleep(500);
      const prompt2 = extractPrompt();
      const grid = await composeGrid([...document.querySelectorAll(".task-image")]);
      if (!grid) return;
      const total = grid.rows * grid.cols;
      log(`round ${round}: ${grid.rows}x${grid.cols}, prompt: ${prompt2.slice(0, 60)}`);
      const llmPrompt = await gridPromptFor(prompt2 || "the target object", grid.rows, grid.cols);
      const answer = await solveVisual(grid.dataUrl, llmPrompt);
      log("llm answer:", answer);
      const cells = parseGridAnswer(answer, total);
      const currentTiles = [...document.querySelectorAll(".task-image")];
      let clicked = 0;
      for (const cell of cells) {
        const tile = currentTiles[cell - 1];
        if (!tile) continue;
        humanClick(tile);
        clicked++;
        await sleep(150 + Math.random() * 200);
      }
      log("clicked:", clicked);
      await sleep(1000);
      // hCaptcha 部分挑战点完即验证，少数多轮（drag/refresh）
      const submit = document.querySelector<HTMLElement>(".button-submit");
      if (submit && (round >= 1 || cells.length === 0 || document.querySelectorAll(".task-image").length === currentTiles.length)) {
        humanClick(submit);
        return;
      }
    }
  } catch (e) {
    log("solve error:", e instanceof Error ? e.message : e);
  } finally {
    solving = false;
    release("grid");
  }
}

function watchCheckbox(): void {
  setTimeout(() => {
    const box = document.querySelector<HTMLElement>("#checkbox");
    if (box && box.getAttribute("aria-checked") !== "true") {
      log("clicking checkbox");
      humanClick(box);
    }
  }, 1200 + Math.random() * 800);
}

function watchChallenge(): void {
  let seen = false;
  let dragSeen = false;
let pointSeen = false;
  const observer = new MutationObserver(() => {
    const has = document.querySelector(".task-image") !== null;
    if (has && !seen) {
      seen = true;
      log("challenge appeared");
      void solveChallenge();
    } else if (!has) {
      seen = false;
    }
    const drag = isDragChallenge();
    if (drag && !dragSeen) {
      dragSeen = true;
      log("drag challenge appeared");
      // 等渲染稳定再截图
      setTimeout(() => void solveDragChallenge(), 800);
    } else if (!drag) {
      dragSeen = false;
    }
    const point = isPointChallenge();
    if (point && !pointSeen) {
      pointSeen = true;
      log("point challenge appeared");
      setTimeout(() => void solvePointChallenge(), 800);
    } else if (!point) {
      pointSeen = false;
    }
  });
  observer.observe(document.documentElement, { childList: true, subtree: true });
  if (document.querySelector(".task-image")) {
    seen = true;
    void solveChallenge();
  }
}

export function initHcaptchaSolver(): void {
  const href = location.href;
  if (!href.includes("hcaptcha.com") && !document.querySelector(".task-image") && !document.querySelector("#checkbox")) {
    return;
  }
  if (document.querySelector("#checkbox") || href.includes("checkbox")) {
    log("checkbox frame");
    watchCheckbox();
  } else {
    log("challenge frame");
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", watchChallenge);
    } else {
      watchChallenge();
    }
  }
}
