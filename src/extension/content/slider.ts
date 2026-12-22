// 滑块拼图 DOM 求解器。
// 通用启发式（非厂商定制）：容器内找背景大图 + 拼图小块 + 拖拽把手，
// 模板匹配定位缺口 → 按显示比例换算距离 → 人类化拖拽。
// 极验/云盾等行为验证有轨迹风控，isTrusted=false 事件不保证通过，尽力而为。

import { matchSliderGap } from "@core/slide-match";
import { humanDragTrajectory } from "@core/trajectory";
import { dispatchPointerDown, dispatchPointerUp, dispatchTrajectory, centerOf } from "@core/pointer";

import { blog } from "./logbuf";
const log = (...args: unknown[]) => blog("slider", ...args);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

interface SliderDom {
  container: Element;
  bgEl: Element;
  pieceEl: Element;
  handleEl: Element;
}

/** 启发式找滑块三要素 */
export function findSliderDom(root: Element): SliderDom | null {
  const container = root.closest("div") ?? root.parentElement ?? root;
  const scope = container.parentElement ?? container;

  // 把手：class/id 含 slide/drag/btn/handle 的小元素
  const handle = scope.querySelector<HTMLElement>(
    "[class*='slider-btn'],[class*='sliderBtn'],[class*='drag-handle'],[class*='handle'],[id*='slider-btn'],[class*='slide-btn'],[class*='slider-icon']",
  );

  // 图片候选：img 与 canvas
  const imgs = [...scope.querySelectorAll("img,canvas")].filter((el) => {
    const r = el.getBoundingClientRect();
    return r.width > 30 && r.height > 15;
  });
  if (imgs.length < 2 || !handle) return null;

  // 按面积排序：最大的是背景，较小且长宽比接近 1 的是拼图块
  const byArea = imgs
    .map((el) => ({ el, area: el.getBoundingClientRect().width * el.getBoundingClientRect().height }))
    .sort((a, b) => b.area - a.area);
  const bgEl = byArea[0].el;
  // piece：面积明显小于背景、通常正方形或接近正方形
  const pieceEl = byArea.slice(1).find((c) => {
    const r = c.el.getBoundingClientRect();
    const ratio = r.width / r.height;
    return c.area < byArea[0].area * 0.3 && ratio > 0.5 && ratio < 2;
  })?.el;
  if (!pieceEl) return null;

  return { container, bgEl, pieceEl, handleEl: handle };
}

/** 元素像素提取为 RGBA（natural 尺寸） */
async function extractPixels(el: Element): Promise<{ data: Uint8ClampedArray; width: number; height: number } | null> {
  try {
    if (el instanceof HTMLImageElement) {
      await el.decode().catch(() => {});
      const canvas = document.createElement("canvas");
      canvas.width = el.naturalWidth;
      canvas.height = el.naturalHeight;
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      if (!ctx || !canvas.width) return null;
      ctx.drawImage(el, 0, 0);
      const d = ctx.getImageData(0, 0, canvas.width, canvas.height);
      return { data: d.data, width: canvas.width, height: canvas.height };
    }
    if (el instanceof HTMLCanvasElement) {
      const ctx = el.getContext("2d", { willReadFrequently: true });
      if (!ctx) return null;
      const d = ctx.getImageData(0, 0, el.width, el.height);
      return { data: d.data, width: el.width, height: el.height };
    }
  } catch {
    // 跨域 taint，v1 放弃（可走 SW fetch 重画，按需后补）
  }
  return null;
}

export async function solveSlider(root: Element): Promise<string | null> {
  const dom = findSliderDom(root);
  if (!dom) return "滑块结构未识别";

  const [bg, piece] = await Promise.all([extractPixels(dom.bgEl), extractPixels(dom.pieceEl)]);
  if (!bg || !piece) return "图像提取失败（跨域）";

  const match = matchSliderGap(bg, piece);
  log("gap match:", match);
  if (match.score < 0.15) return `匹配置信度过低 (${match.score.toFixed(2)})`;

  // 显示尺寸 → natural 尺寸比例换算
  const bgRect = dom.bgEl.getBoundingClientRect();
  const scale = bgRect.width / bg.width;
  // piece 初始 x 偏移（相对背景左缘）
  const pieceRect = dom.pieceEl.getBoundingClientRect();
  const initialOffsetX = (pieceRect.left - bgRect.left) / scale;
  const distance = (match.x - initialOffsetX) * scale;
  if (Math.abs(distance) < 3) return null; // 已在位，无需拖动

  // 人类化拖拽
  const handleCenter = centerOf(dom.handleEl);
  const target = { x: handleCenter.x + distance, y: handleCenter.y };
  const trajectory = humanDragTrajectory(handleCenter, target, "normal");

  dispatchPointerDown(dom.handleEl, handleCenter.x, handleCenter.y);
  await sleep(100 + Math.random() * 150);
  // move 事件发到 document，多数滑块库在 document/window 上监听
  await dispatchTrajectory(dom.handleEl, trajectory);
  // 到位停顿，模拟人工确认
  await sleep(150 + Math.random() * 250);
  dispatchPointerUp(dom.handleEl, target.x, target.y);
  log(`dragged ${Math.round(distance)}px`);
  return null;
}
