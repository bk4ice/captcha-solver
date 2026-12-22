// 图片提取: <img>/<canvas> → dataURL。
// 跨域无 CORS 的图片会 taint canvas，抛错由调用方 fallback 到 background fetch。

export class TaintedCanvasError extends Error {
  constructor() {
    super("canvas tainted by cross-origin image");
    this.name = "TaintedCanvasError";
  }
}

export function extractDataUrl(
  source: HTMLImageElement | HTMLCanvasElement,
): string {
  if (source instanceof HTMLCanvasElement) {
    return safeToDataUrl(source, source.width, source.height);
  }
  // data: / blob: 直接返回
  if (/^(data:|blob:)/u.test(source.src)) return source.src;

  const w = source.naturalWidth;
  const h = source.naturalHeight;
  if (!w || !h) throw new Error("image not loaded");
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("no 2d context");
  ctx.drawImage(source, 0, 0);
  return safeToDataUrl(canvas, w, h);
}

function safeToDataUrl(canvas: HTMLCanvasElement, w: number, h: number): string {
  try {
    return canvas.toDataURL("image/png");
  } catch (e) {
    if (e instanceof DOMException && e.name === "SecurityError") {
      throw new TaintedCanvasError();
    }
    throw e;
  }
}
