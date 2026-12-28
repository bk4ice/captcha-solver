// 求解状态 UI：在别人页面上 overlay，客人心态——轻、克制、自清理。
// 视觉规范见 content.css；这里只负责生命周期与定位。
//
// 状态机：solving（扫描中）→ success（✓ 定格后 2.4s 淡出）/ failure（× 4s 淡出）
// 中断语义：新状态直接复用现有元素，class 切换由 CSS transition 平滑 retarget，
// 不用 keyframes 做入场——重试连发时不会闪断重播。

type SolveState = "solving" | "success" | "failure";

interface OverlayEntry {
  overlay: HTMLDivElement;
  chip: HTMLDivElement;
  state: SolveState;
  dismissTimer: number | null;
}

const entries = new WeakMap<Element, OverlayEntry>();
const tracked = new Set<Element>();

const STATE_TEXTS: Record<"zh" | "en", Record<SolveState, string>> = {
  zh: { solving: "识别中", success: "✓ 已识别", failure: "× 识别失败" },
  en: { solving: "Solving", success: "✓ Solved", failure: "× Failed" },
};
let lang: "zh" | "en" = "zh";

/** 由 content.ts 在设置加载/变更时同步 */
export function setSolveUiLang(l: "zh" | "en"): void {
  lang = l;
}

let uiEnabled = true;

/** 页面提示总开关。关闭时新状态静默，已显示的提示全部清除 */
export function setSolveUiEnabled(v: boolean): void {
  uiEnabled = v;
  if (!v) {
    // entries 是 WeakMap 不可迭代，遍历 tracked 元素集合清理
    for (const el of tracked) {
      const entry = entries.get(el);
      if (entry) removeEntry(el, entry);
    }
  }
}

const DISMISS_MS: Record<SolveState, number | null> = {
  solving: null, // 求解中不自动消失，由下一个状态接替
  success: 2400,
  failure: 4000,
};

function reposition(el: Element, entry: OverlayEntry): void {
  if (!el.isConnected) {
    removeEntry(el, entry);
    return;
  }
  const r = el.getBoundingClientRect();
  // 元素滚出视口就隐藏，滚回来再显示——不浪费合成器资源
  const visible = r.bottom > 0 && r.top < window.innerHeight && r.right > 0 && r.left < window.innerWidth;
  entry.overlay.style.display = visible ? "" : "none";
  entry.chip.style.display = visible ? "" : "none";
  if (!visible) return;
  entry.overlay.style.left = `${r.left - 3}px`;
  entry.overlay.style.top = `${r.top - 3}px`;
  entry.overlay.style.width = `${r.width + 6}px`;
  entry.overlay.style.height = `${r.height + 6}px`;
  entry.overlay.style.setProperty("--cs-scan-distance", `${r.height + 4}px`);
  // chip 贴元素左上角上方；上方没空间就放进元素内侧
  const chipH = 22;
  const chipTop = r.top - chipH - 6 >= 0 ? r.top - chipH - 6 : r.top + 4;
  entry.chip.style.left = `${Math.max(4, r.left)}px`;
  entry.chip.style.top = `${chipTop}px`;
}

function repositionAll(): void {
  for (const el of tracked) {
    const entry = entries.get(el);
    if (entry) reposition(el, entry);
  }
}

// 全局滚动/缩放跟随：rAF 节流，页面滚动时 overlay 不拖影
let rafPending = false;
function scheduleReposition(): void {
  if (rafPending) return;
  rafPending = true;
  requestAnimationFrame(() => {
    rafPending = false;
    repositionAll();
  });
}
window.addEventListener("scroll", scheduleReposition, { passive: true, capture: true });
window.addEventListener("resize", scheduleReposition, { passive: true });

function removeEntry(el: Element, entry: OverlayEntry): void {
  if (entry.dismissTimer !== null) window.clearTimeout(entry.dismissTimer);
  entry.overlay.remove();
  entry.chip.remove();
  entries.delete(el);
  tracked.delete(el);
}

function dismiss(el: Element, entry: OverlayEntry): void {
  entry.overlay.classList.remove("cs-visible");
  entry.chip.classList.remove("cs-visible");
  // 等淡出 transition 结束再移除 DOM（160ms + 余量）
  window.setTimeout(() => removeEntry(el, entry), 260);
}

/**
 * 设置验证码元素的求解状态。同一元素重复调用复用元素、平滑过渡。
 * success/failure 会自动淡出清理；solving 持续到下一个状态接替。
 */
export function setSolveState(el: Element, state: SolveState): void {
  if (!uiEnabled) return;
  let entry = entries.get(el);
  if (!entry) {
    const overlay = document.createElement("div");
    overlay.className = "cs-solve-overlay";
    const scanline = document.createElement("div");
    scanline.className = "cs-solve-scanline";
    overlay.appendChild(scanline);
    const chip = document.createElement("div");
    chip.className = "cs-solve-chip";
    document.documentElement.appendChild(overlay);
    document.documentElement.appendChild(chip);
    entry = { overlay, chip, state, dismissTimer: null };
    entries.set(el, entry);
    tracked.add(el);
    reposition(el, entry);
    // 下一帧再亮：让 opacity 从 0 起步走 transition，而不是生硬闪现
    requestAnimationFrame(() => {
      overlay.classList.add("cs-visible");
      chip.classList.add("cs-visible");
    });
  }
  if (entry.dismissTimer !== null) {
    window.clearTimeout(entry.dismissTimer);
    entry.dismissTimer = null;
  }
  entry.state = state;
  entry.chip.dataset.state = state;
  entry.chip.textContent = STATE_TEXTS[lang][state];
  // 扫描线只在 solving 存在——成功/失败后机器停转，人也安静下来
  const scanline = entry.overlay.querySelector<HTMLDivElement>(".cs-solve-scanline");
  if (scanline) scanline.style.display = state === "solving" ? "" : "none";
  entry.overlay.style.borderColor =
    state === "failure" ? "rgba(248, 113, 113, 0.85)" : "rgba(8, 145, 178, 0.85)";
  reposition(el, entry);
  const ms = DISMISS_MS[state];
  if (ms !== null) {
    entry.dismissTimer = window.setTimeout(() => dismiss(el, entry!), ms);
  }
}

/** 立即清除（元素消失/验证码刷新时调用） */
export function clearSolveState(el: Element): void {
  const entry = entries.get(el);
  if (entry) removeEntry(el, entry);
}
