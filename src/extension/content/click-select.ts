// 点选文字验证码求解器。
// 形态：一张图里散布若干字符/图标，提示"请按顺序点击 X、Y、Z"。
// 方案：整图 + 提示文字发给 MLLM，返回按顺序的归一化坐标，逐点拟人点击。
// 仅处理页面内 img/canvas 形态；极验等复杂 widget 不在 v1 范围。

import { blog } from "./logbuf";
const log = (...args: unknown[]) => blog("click", ...args);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function randomId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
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

/** 在元素附近找点选提示文字（"请依次点击…"） */
export function findClickInstruction(el: Element): string {
  // 常见结构：提示在验证码容器的兄弟/父级节点
  const container = el.closest("div,form,section") ?? el.parentElement;
  const candidates: string[] = [];
  const walk = (node: Element | null, depth: number) => {
    if (!node || depth > 3) return;
    const text = node.textContent?.replace(/\s+/g, " ").trim() ?? "";
    if (text && text.length < 120 && /[点选按]/.test(text) && /[击选顺序依次]/.test(text)) {
      candidates.push(text);
    }
    walk(node.parentElement ?? null, depth + 1);
  };
  walk(container, 0);
  // 也看自身 title/alt
  const own = (el.getAttribute("title") ?? "") + " " + (el.getAttribute("alt") ?? "");
  if (/[点选按]/.test(own)) candidates.unshift(own.trim());
  return candidates[0] ?? "";
}

/** 解析模型返回的坐标序列。接受 "x,y" 每行一个、逗号/分号分隔、百分比或小数 */
export function parsePointSequence(text: string): { x: number; y: number }[] {
  const pairs: { x: number; y: number }[] = [];
  const pairRegex = /(\d+(?:\.\d+)?)\s*[%]?\s*[,，]\s*(\d+(?:\.\d+)?)\s*[%]?/g;
  let m: RegExpExecArray | null;
  while ((m = pairRegex.exec(text)) !== null) {
    let x = parseFloat(m[1]);
    let y = parseFloat(m[2]);
    // 大于 1 视为百分比
    if (x > 1) x /= 100;
    if (y > 1) y /= 100;
    if (x >= 0 && x <= 1 && y >= 0 && y <= 1) pairs.push({ x, y });
  }
  return pairs;
}

function clickAt(el: Element, fx: number, fy: number): void {
  const rect = el.getBoundingClientRect();
  const x = rect.left + rect.width * fx;
  const y = rect.top + rect.height * fy;
  for (const type of ["pointerdown", "mousedown", "pointerup", "mouseup", "click"] as const) {
    el.dispatchEvent(
      new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0 }),
    );
  }
}

/** 求解点选验证码。dataUrl 为验证码整图，element 为点击目标元素 */
export async function solveClickSelect(element: Element, dataUrl: string): Promise<string | null> {
  const instruction = findClickInstruction(element);
  log("instruction:", instruction || "(none)");
  const prompt =
    `这是一张中文点选验证码图片，图中散布着若干个汉字或图标。` +
    (instruction ? `页面的提示文字是："${instruction}"。` : `提示文字通常是"请按顺序点击某几个字"。`) +
    `请找出需要点击的目标，按要求的点击顺序，给出每个目标在图片中的中心位置。` +
    `坐标用图片宽高的百分比表示（0-100），格式为 x,y，每行一个，不要任何其他文字。` +
    `例如：\n23,45\n67,12\n88,70`;
  const answer = await solveVisual(dataUrl, prompt);
  log("llm answer:", answer);
  const points = parsePointSequence(answer);
  if (points.length === 0) return "LLM 未返回有效坐标";
  for (const p of points) {
    clickAt(element, p.x, p.y);
    await sleep(300 + Math.random() * 300);
  }
  log(`clicked ${points.length} points`);
  return null;
}
