// 验证码检测：关键词扫描 + 尺寸门控 + 类型分类。
// 纯函数与 DOM 扫描分离，纯函数可单测。

import type { CaptchaType, DetectedCaptcha, Settings } from "./types";

/** 元素的身份文本：id/class/name/alt/placeholder/src 拼起来做关键词匹配 */
export function identityText(el: {
  id?: string;
  className?: string;
  getAttribute?: (n: string) => string | null;
}): string {
  const parts: string[] = [];
  if (el.id) parts.push(el.id);
  if (typeof el.className === "string") parts.push(el.className);
  if (el.getAttribute) {
    for (const attr of ["name", "alt", "placeholder", "src", "title"]) {
      const v = el.getAttribute(attr);
      if (v) parts.push(v.length > 200 ? v.slice(0, 200) : v);
    }
  }
  return parts.join(" ").toLowerCase();
}

export function matchKeyword(text: string, keywords: string[]): boolean {
  const lower = text.toLowerCase();
  return keywords.some((k) => k && lower.includes(k.toLowerCase()));
}

export function withinSize(
  width: number,
  height: number,
  min: { w: number; h: number },
  max: { w: number; h: number },
): boolean {
  return width >= min.w && height >= min.h && width <= max.w && height <= max.h;
}

/** 根据输入框/图片的身份文本判断验证码类型 */
export function classifyType(text: string, kw: Settings["keywords"]): CaptchaType {
  if (text.includes("recaptcha")) return "recaptcha";
  if (text.includes("hcaptcha")) return "hcaptcha";
  if (text.includes("mtcaptcha")) return "mtcaptcha";
  if (text.includes("turnstile")) return "turnstile";
  if (matchKeyword(text, kw.slider)) return "slider";
  if (matchKeyword(text, kw.clickSelect)) return "click-select";
  if (matchKeyword(text, kw.captcha)) return "text";
  return "unknown";
}

const IFRAME_TYPE_PATTERNS: [RegExp, CaptchaType][] = [
  [/recaptcha/u, "recaptcha"],
  [/hcaptcha/u, "hcaptcha"],
  [/mtcaptcha/u, "mtcaptcha"],
  [/challenges\.cloudflare/u, "turnstile"],
  [/geetest/u, "slider"],
];

export function classifyIframeSrc(src: string): CaptchaType | null {
  for (const [re, t] of IFRAME_TYPE_PATTERNS) {
    if (re.test(src)) return t;
  }
  return null;
}

// ---------- 结构化信号评分（关键词无关的检测路径） ----------
// 设计动机：国内站点命名无规律（validateCode/securityCode/randomImg/……），
// 关键词表永远追不齐。但文字验证码有稳定的结构特征：
//   1. src 是动态端点（.do/.action/.php 或无扩展名/带随机 query）——静态图资产几乎不做验证码
//   2. 旁边必有一个短文本输入框（maxlength 4-8）——验证码要人填，这是最强信号
//   3. 常带点击刷新行为（onclick/手型/"换一张"）
//   4. 宽高比宽扁（字符横排）
// 评分 >= STRUCTURAL_THRESHOLD 即认定为文字验证码，关键词命中则照旧直接通过。

// 阈值 5 的数学含义：input(3) + 至少另一个信号才过线——输入框配对成为事实必需。
// 设计修正（google 图片误报事件）：无配对输入的"验证码"检测出来也无法填写，
// 唯一效果是扫描特效糊用户一脸。input-less 组合（dynamic2+click1+aspect1=4）永久出局；
// 手动求解（popup/右键）不受影响——那是用户明确意图，不是猜测。
export const STRUCTURAL_THRESHOLD = 5;

const IMG_EXT_RE = /\.(png|jpe?g|gif|webp|svg|bmp|ico)(\?|#|$)/i;
const RANDOM_QUERY_RE = /[?&](t|ts|time|r|rand|random|_|nonce|timestamp)=/i;
const REFRESH_HINT_RE = /刷新|换一张|换一换|看不清|refresh|reload/i;

/** src 动态度评分：0=静态资产，1=可疑 query，2=动态端点 */
export function scoreDynamicSrc(src: string): number {
  if (!src || src.startsWith("data:")) return 0;
  // CDN 图片管线参数（xxx.jpg@400w_250h[.webp]）是内容图的铁证：
  // 验证码必须每次新生成，永远不会走 CDN 尺寸管线。bilibili 误报事件的根因之一。
  if (/\.(png|jpe?g|gif|webp|bmp)@/i.test(src)) return 0;
  if (!IMG_EXT_RE.test(src)) return 2; // 无图片扩展名：.do/.action/.jsp/无后缀
  if (RANDOM_QUERY_RE.test(src)) return 1;
  return 0;
}

// 输入框负关键词：邮政/促销/邀请码也是"code"，但它们不是验证码。
// 子串匹配下 zipcode/promo-code/invitecode 全命中 INPUT_KEYWORDS 的 code——
// 电商结算页促销码框 + 商品图的组合是实测推演出来的误报向量
const INPUT_NEGATIVE_RE = /zip|postal|promo|invite|coupon|discount|giftcard|gift-card/i;

/** 输入框是否是"验证码输入框"：可见文本输入 + maxlength ≤8，或命中输入关键词 */
export function isCaptchaLikeInput(inp: HTMLInputElement, keywords: string[]): boolean {
  const type = (inp.getAttribute("type") ?? "text").toLowerCase();
  if (!["text", ""].includes(type)) return false;
  if (inp.type === "hidden" || inp.type === "password") return false;
  if (INPUT_NEGATIVE_RE.test(identityText(inp))) return false;
  if (matchKeyword(identityText(inp), keywords)) return true;
  const ml = inp.maxLength;
  if (ml >= 4 && ml <= 8) return true;
  return false;
}

/**
 * 几何配对：验证码输入框物理上必然贴着图——并排（横向间隙小、纵轴重叠）
 * 或正下方（纵向间隙小、横轴重叠）。这是结构不变量；
 * 4 层祖先容器内任意远的 input 都算配对是结算页误报的机制根源。
 * rect 全零（jsdom/未布局）时放行——此时无几何信息，回退到容器语义。
 */
export function isInputNearImage(
  imgRect: { left: number; top: number; width: number; height: number },
  inpRect: { left: number; top: number; width: number; height: number },
): boolean {
  if (!imgRect.width && !inpRect.width) return true; // 无布局信息，不据此排除
  const gapX = Math.max(
    0,
    Math.max(imgRect.left - (inpRect.left + inpRect.width), inpRect.left - (imgRect.left + imgRect.width)),
  );
  const gapY = Math.max(
    0,
    Math.max(imgRect.top - (inpRect.top + inpRect.height), inpRect.top - (imgRect.top + imgRect.height)),
  );
  const overlapX = Math.min(imgRect.left + imgRect.width, inpRect.left + inpRect.width) - Math.max(imgRect.left, inpRect.left) > 0;
  const overlapY = Math.min(imgRect.top + imgRect.height, inpRect.top + inpRect.height) - Math.max(imgRect.top, inpRect.top) > 0;
  // 并排：横向间隙 ≤160 且纵轴重叠；上下排：纵向间隙 ≤100 且横轴重叠或错位不大
  if (overlapY && gapX <= 160) return true;
  if (overlapX && gapY <= 100) return true;
  // 紧凑表单里输入框与图部分重叠/嵌入式也放行
  if (gapX === 0 && gapY === 0) return true;
  return false;
}

/** 在图片附近找验证码输入框（结构化版：不要求关键词，maxlength 4-8 即可） */
export function findCaptchaInputStructural(el: Element): HTMLInputElement | null {
  const containers: (Element | null)[] = [el.closest("form")];
  let p = el.parentElement;
  for (let i = 0; i < 4 && p; i++) {
    containers.push(p);
    p = p.parentElement;
  }
  const imgRect = el.getBoundingClientRect();
  for (const container of containers) {
    if (!container) continue;
    const inputs = Array.from(
      container.querySelectorAll<HTMLInputElement>("input"),
    );
    // 可见性粗判：offsetWidth 在 jsdom 恒 0，实环境可靠；隐藏 input 的 type 已排除
    const hit = inputs.find(
      (inp) =>
        isCaptchaLikeInput(inp, []) &&
        isInputNearImage(imgRect, inp.getBoundingClientRect()),
    );
    if (hit) return hit;
  }
  return null;
}

export interface StructuralInput {
  src: string;
  width: number;
  height: number;
  hasPairedInput: boolean;
  /** onclick 存在 / cursor:pointer / title-alt 含刷新提示 */
  clickRefresh: boolean;
}

/** 结构化评分：纯函数便于单测。返回分数与分项（日志排障用） */
export function scoreStructural(input: StructuralInput): { score: number; parts: Record<string, number> } {
  const parts: Record<string, number> = {};
  parts.input = input.hasPairedInput ? 3 : 0;
  parts.dynamicSrc = scoreDynamicSrc(input.src);
  parts.clickRefresh = input.clickRefresh ? 1 : 0;
  const ratio = input.height > 0 ? input.width / input.height : 0;
  parts.aspect = ratio >= 1.5 && ratio <= 6 ? 1 : 0;
  const score = Object.values(parts).reduce((a, b) => a + b, 0);
  return { score, parts };
}

export interface ScanOptions {
  keywords: Settings["keywords"];
  minSize: { w: number; h: number };
  maxSize: { w: number; h: number };
}

/**
 * 图片是否处在"内容网格"中：沿父链向上 3 层，任一容器内存在 ≥4 张
 * 与目标尺寸相近（±40%）的 img 即判定。验证码是表单里的孤立图片，
 * 内容站（google 图片/视频站/电商列表）的图则是网格化批量渲染的。
 * 性能：找到 4 张即停，容器 img 数量级与扫描循环本身同阶，成本可忽略。
 */
export function isInImageGrid(img: Element, w: number, h: number): boolean {
  let container = img.parentElement;
  for (let depth = 0; depth < 3 && container; depth++) {
    let similar = 0;
    for (const other of Array.from(container.querySelectorAll("img"))) {
      if (other === img) continue;
      const r = other.getBoundingClientRect();
      const ow = r.width || (other as HTMLImageElement).naturalWidth;
      const oh = r.height || (other as HTMLImageElement).naturalHeight;
      if (ow <= 0 || oh <= 0) continue;
      if (
        Math.abs(ow - w) <= w * 0.4 &&
        Math.abs(oh - h) <= h * 0.4
      ) {
        similar++;
        if (similar >= 4) return true;
      }
    }
    container = container.parentElement;
  }
  return false;
}

/**
 * 扫描当前文档。在 iframe 内运行时只扫 iframe 自己的 DOM
 * （all_frames: true 保证每个 frame 独立注入）。
 */
export function scanDocument(doc: Document, opts: ScanOptions): DetectedCaptcha[] {
  const results: DetectedCaptcha[] = [];
  const seen = new Set<Element>();

  // 1. 图片验证码: 关键词命中直接通过；未命中走结构化评分（命名无关兼容性）
  for (const img of Array.from(doc.querySelectorAll("img"))) {
    if (seen.has(img)) continue;
    const text = identityText(img);
    if (matchKeyword(text, opts.keywords.exclude)) continue;
    const keywordHit =
      matchKeyword(text, opts.keywords.captcha) ||
      matchKeyword(text, opts.keywords.clickSelect);
    const rect = img.getBoundingClientRect();
    const w = rect.width || img.naturalWidth;
    const h = rect.height || img.naturalHeight;

    if (keywordHit) {
      const type = classifyType(text, opts.keywords);
      if (type === "unknown") continue;
      // 点选图天然比文字验证码大（常 300×200+），用单独宽门控；
      // 文字/数学的小尺寸门控是为了排除 avatar/logo，点选靠关键词已够精确
      const gate = type === "click-select"
        ? { min: { w: 100, h: 60 }, max: { w: 800, h: 600 } }
        : { min: opts.minSize, max: opts.maxSize };
      if (!withinSize(w, h, gate.min, gate.max)) continue;
      const input =
        findAssociatedInput(img, opts.keywords) ??
        findCaptchaInputStructural(img) ??
        undefined;
      // 文字验证码必须有配对输入框——博客配图 email-verify-flow.png 撞 verify
      // 关键词的事件证明：无配对的"关键词命中"在内容页面是稳定误报源。
      // 点选/滑块自包含（答案写在图上），豁免。
      if (type === "text" && !input) continue;
      seen.add(img);
      results.push({
        type: type === "text" ? "text" : type,
        element: img,
        image: img,
        input,
      });
      continue;
    }

    // 结构化路径：尺寸先过硬门控（与文字验证码同标准），再评分
    if (!withinSize(w, h, opts.minSize, opts.maxSize)) continue;
    // 硬排除：srcset/懒加载是响应式内容图管线标志，验证码从不使用
    if (img.hasAttribute("srcset") || img.getAttribute("loading") === "lazy") continue;
    // 硬排除：内容网格。验证码在表单中是孤立图片；google 图片/视频封面墙里
    // 的图处在大量相似尺寸图片的网格中——数到 4 张相似即判内容图
    if (isInImageGrid(img, w, h)) continue;
    const pairedInput =
      findAssociatedInput(img, opts.keywords) ?? findCaptchaInputStructural(img);
    // 注意：不把"在 <a>/<button> 里"算作刷新证据——内容型站点所有图都在链接里，
    // 该信号零信息量（bilibili 批量误报的根因）。只保留有区分度的证据。
    const clickRefresh =
      img.hasAttribute("onclick") ||
      REFRESH_HINT_RE.test(text) ||
      (typeof getComputedStyle !== "undefined" && getComputedStyle(img).cursor === "pointer");
    const { score } = scoreStructural({
      src: img.getAttribute("src") ?? "",
      width: w,
      height: h,
      hasPairedInput: pairedInput !== null,
      clickRefresh,
    });
    if (score < STRUCTURAL_THRESHOLD) continue;
    seen.add(img);
    results.push({
      type: "text",
      element: img,
      image: img,
      input: pairedInput ?? undefined,
    });
  }

  // 2. canvas 验证码
  for (const canvas of Array.from(doc.querySelectorAll("canvas"))) {
    if (seen.has(canvas)) continue;
    const text = identityText(canvas);
    if (
      !matchKeyword(text, opts.keywords.captcha) &&
      !matchKeyword(text, opts.keywords.clickSelect)
    )
      continue;
    const type = classifyType(text, opts.keywords);
    if (type === "unknown") continue;
    const rect = canvas.getBoundingClientRect();
    const gate = type === "click-select"
      ? { min: { w: 100, h: 60 }, max: { w: 800, h: 600 } }
      : { min: opts.minSize, max: opts.maxSize };
    if (!withinSize(rect.width, rect.height, gate.min, gate.max)) continue;
    seen.add(canvas);
    results.push({
      type,
      element: canvas,
      image: canvas,
      input: findAssociatedInput(canvas, opts.keywords) ?? undefined,
    });
  }

  // 3. 滑块: 容器命中滑块关键词
  for (const el of Array.from(doc.querySelectorAll("div, span"))) {
    const text = `${el.id} ${typeof el.className === "string" ? el.className : ""}`.toLowerCase();
    if (!text.trim() || !matchKeyword(text, opts.keywords.slider)) continue;
    if (matchKeyword(text, opts.keywords.exclude)) continue;
    const rect = el.getBoundingClientRect();
    if (rect.width < 20 || rect.height < 20) continue;
    // 只记录最外层一个，避免嵌套重复
    if (results.some((r) => r.element.contains(el) || el.contains(r.element))) continue;
    results.push({ type: "slider", element: el as HTMLElement });
  }

  // 4. iframe 验证码（本 frame 内嵌入的 iframe）
  for (const iframe of Array.from(doc.querySelectorAll("iframe"))) {
    const src = iframe.src || "";
    const type = classifyIframeSrc(src) ?? classifyType(identityText(iframe), opts.keywords);
    if (!type || type === "unknown") continue;
    results.push({ type, element: iframe, iframe });
  }

  return results;
}

/** 在验证码图片附近找关联输入框：同表单 / 同父容器内命中输入关键词的 input */
export function findAssociatedInput(
  el: Element,
  keywords: Settings["keywords"],
): HTMLInputElement | null {
  // 先查同 form
  const form = el.closest("form");
  const containers: (Element | null)[] = [form];
  // 向上最多 4 层找公共容器
  let p = el.parentElement;
  for (let i = 0; i < 4 && p; i++) {
    containers.push(p);
    p = p.parentElement;
  }
  for (const container of containers) {
    if (!container) continue;
    const inputs = Array.from(
      container.querySelectorAll<HTMLInputElement>("input[type=text], input:not([type])"),
    );
    const hit = inputs.find(
      (inp) =>
        matchKeyword(identityText(inp), keywords.input) &&
        !INPUT_NEGATIVE_RE.test(identityText(inp)) &&
        isInputNearImage(el.getBoundingClientRect(), inp.getBoundingClientRect()),
    );
    if (hit) return hit;
  }
  return null;
}
