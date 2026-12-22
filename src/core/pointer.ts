// 合成指针事件分发。注意：isTrusted=false，行为指纹类验证码不保证通过。

import type { Point } from "./trajectory";

function eventInit(x: number, y: number): PointerEventInit {
  return {
    clientX: x,
    clientY: y,
    bubbles: true,
    cancelable: true,
    pointerType: "mouse",
    isPrimary: true,
  };
}

export function dispatchPointerMove(target: Element, p: Point) {
  const init = eventInit(p.x, p.y);
  target.dispatchEvent(new PointerEvent("pointermove", init));
  target.dispatchEvent(new MouseEvent("mousemove", init));
}

export function dispatchPointerDown(target: Element, x: number, y: number) {
  const init = { ...eventInit(x, y), button: 0, buttons: 1 };
  target.dispatchEvent(new PointerEvent("pointerdown", init));
  target.dispatchEvent(new MouseEvent("mousedown", init));
}

export function dispatchPointerUp(target: Element, x: number, y: number) {
  const init = { ...eventInit(x, y), button: 0, buttons: 0 };
  target.dispatchEvent(new PointerEvent("pointerup", init));
  target.dispatchEvent(new MouseEvent("mouseup", init));
  target.dispatchEvent(new MouseEvent("click", init));
}

/** 按轨迹逐点分发 move，用 t 控制节奏 */
export async function dispatchTrajectory(
  target: Element,
  points: Point[],
): Promise<void> {
  let lastT = 0;
  for (const p of points) {
    const wait = p.t - lastT;
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    dispatchPointerMove(target, p);
    lastT = p.t;
  }
}

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

/** 完整的人类化点击：移动 → 短暂停顿 → down → 停顿 → up/click */
export async function humanClick(
  target: Element,
  center: { x: number; y: number },
  trajectory: Point[],
): Promise<void> {
  await dispatchTrajectory(target, trajectory);
  await sleep(80 + Math.random() * 150);
  dispatchPointerDown(target, center.x, center.y);
  await sleep(60 + Math.random() * 100);
  dispatchPointerUp(target, center.x, center.y);
}

export function centerOf(el: Element): { x: number; y: number } {
  const r = el.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
}
