// 图片预处理：解码 → RGB 缩放(Lanczos-3) → PIL 灰度 → 归一化。
// 严格对齐 python ddddocr 的 PIL 管线（先缩放后灰度，LANCZOS 重采样，
// ITU-R 601 整数灰度），保证 OCR 输入逐比特一致。
// 纯数组运算，可在 offscreen 与单测环境运行。

export interface GrayImage {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

export interface RgbImage {
  /** RGB 三通道交错（无 alpha） */
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

export function dataUrlToBlob(dataUrl: string): Blob {
  const m = dataUrl.match(/^data:([^;,]+);base64,(.*)$/u);
  if (!m) throw new Error("not a base64 data url");
  const bin = atob(m[2]);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type: m[1] });
}

/** RGBA → RGB，透明像素合成到白色背景（PIL convert('RGB') 无此步，这里预先合成） */
export function rgbaToRgb(rgba: Uint8ClampedArray): Uint8ClampedArray {
  const out = new Uint8ClampedArray((rgba.length / 4) * 3);
  for (let i = 0, j = 0; i < rgba.length; i += 4, j += 3) {
    const a = rgba[i + 3] / 255;
    out[j] = Math.round(rgba[i] * a + 255 * (1 - a));
    out[j + 1] = Math.round(rgba[i + 1] * a + 255 * (1 - a));
    out[j + 2] = Math.round(rgba[i + 2] * a + 255 * (1 - a));
  }
  return out;
}

export async function decodeImage(blob: Blob): Promise<RgbImage> {
  const bitmap = await createImageBitmap(blob);
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("no 2d context");
  ctx.fillStyle = "#FFFFFF";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bitmap, 0, 0);
  const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  bitmap.close();
  return {
    data: rgbaToRgb(imageData.data),
    width: canvas.width,
    height: canvas.height,
  };
}

/** PIL convert('L') 等价：ITU-R 601-2 定点整数 L = (19595R + 38470G + 7471B + 0x8000) >> 16（含四舍五入偏置） */
export function rgbToGrayscalePil(rgb: Uint8ClampedArray): Uint8ClampedArray {
  const out = new Uint8ClampedArray(rgb.length / 3);
  for (let i = 0, j = 0; i < rgb.length; i += 3, j++) {
    out[j] = (rgb[i] * 19595 + rgb[i + 1] * 38470 + rgb[i + 2] * 7471 + 0x8000) >> 16;
  }
  return out;
}

/** 兼容旧接口：RGBA 直接灰度（BT.709），新管线勿用 */
export function toGrayscale(rgba: Uint8ClampedArray): Uint8ClampedArray {
  const gray = new Uint8ClampedArray(rgba.length / 4);
  for (let i = 0; i < rgba.length; i += 4) {
    const a = rgba[i + 3] / 255;
    const r = rgba[i] * a + 255 * (1 - a);
    const g = rgba[i + 1] * a + 255 * (1 - a);
    const b = rgba[i + 2] * a + 255 * (1 - a);
    gray[i / 4] = Math.round(0.2126 * r + 0.7152 * g + 0.0722 * b);
  }
  return gray;
}

function lanczosKernel(x: number): number {
  if (x === 0) return 1;
  const ax = Math.abs(x);
  if (ax >= 3) return 0;
  const px = Math.PI * x;
  return (3 * Math.sin(px) * Math.sin(px / 3)) / (px * px);
}

// ---- Pillow 定点重采样（严格复刻 libImaging/Resample.c）----
// Pillow 对 uint8 图像用 int32 定点系数（PRECISION_BITS=22），
// 中间pass输出也量化为 uint8。浮点实现会产生 ±1-2 偏差，
// 对调色板索引平面这种离散输入足以改变字符识别结果。

const PRECISION_BITS = 22;

interface Coeffs {
  /** 每输出像素的量化后整数系数（长度 outSize * ksize 紧凑存储用 bounds 偏移） */
  k: Int32Array;
  /** 每输出像素 [xmin, xmax] */
  bounds: Int32Array;
  ksize: number;
}

function precomputeCoeffs(inSize: number, outSize: number): Coeffs {
  const scale = inSize / outSize;
  const filterscale = Math.max(1, scale);
  const support = 3 * filterscale;
  const ksize = Math.ceil(support) * 2 + 1;
  const k = new Int32Array(outSize * ksize);
  const bounds = new Int32Array(outSize * 2);

  for (let xx = 0; xx < outSize; xx++) {
    const center = (xx + 0.5) * scale;
    // C 的 (int) 转换是向零截断
    let xmin = Math.trunc(center - support + 0.5);
    if (xmin < 0) xmin = 0;
    let xmax = Math.trunc(center + support + 0.5);
    if (xmax > inSize) xmax = inSize;
    xmax -= xmin;

    // double 权重并归一化
    const w: number[] = [];
    let ww = 0;
    for (let x = 0; x < xmax; x++) {
      const weight = lanczosKernel((x + xmin - center + 0.5) / filterscale);
      w.push(weight);
      ww += weight;
    }
    // 量化为 int32 定点（round half away from zero）
    for (let x = 0; x < ksize; x++) {
      const wn = x < xmax && ww !== 0 ? w[x] / ww : 0;
      k[xx * ksize + x] =
        wn < 0
          ? Math.trunc(-0.5 + wn * 2 ** PRECISION_BITS) | 0
          : Math.trunc(0.5 + wn * 2 ** PRECISION_BITS) | 0;
    }
    bounds[xx * 2] = xmin;
    bounds[xx * 2 + 1] = xmax;
  }
  return { k, bounds, ksize };
}

/** 单通道一方向 pass，uint8 输入 uint8 输出，整数累加 */
function resamplePass8(
  input: Uint8ClampedArray,
  output: Uint8ClampedArray,
  inLen: number,
  outLen: number,
  rows: number,
  channels: number,
  horizontal: boolean,
  coeffs: Coeffs,
): void {
  const { k, bounds, ksize } = coeffs;
  const roundingBias = 1 << (PRECISION_BITS - 1);
  for (let row = 0; row < rows; row++) {
    for (let o = 0; o < outLen; o++) {
      const xmin = bounds[o * 2];
      const xmax = bounds[o * 2 + 1];
      for (let c = 0; c < channels; c++) {
        let ss = roundingBias;
        for (let x = 0; x < xmax; x++) {
          const srcIdx = horizontal
            ? (row * inLen + xmin + x) * channels + c
            : (xmin + x) * rows * channels + row * channels + c;
          ss += input[srcIdx] * k[o * ksize + x];
        }
        const dstIdx = horizontal
          ? (row * outLen + o) * channels + c
          : o * rows * channels + row * channels + c;
        // clip8: 算术右移后夹取
        const shifted = Math.floor(ss / 2 ** PRECISION_BITS);
        output[dstIdx] = shifted < 0 ? 0 : shifted > 255 ? 255 : shifted;
      }
    }
  }
}

/**
 * Pillow LANCZOS 精确复刻：定点 int32 系数 + 中间 pass uint8 量化。
 * 通道独立，输入 RGB 三通道交错（或复制成三通道的单通道图）。
 */
export function resizeLanczos(
  img: RgbImage,
  newWidth: number,
  newHeight: number,
): RgbImage {
  const { data, width, height } = img;
  const channels = 3;

  // Pillow 方向选择逻辑：高缩小程度超过宽两倍时垂直优先（我们基本走水平优先）
  const horizontalFirst = !(height - newHeight > 0 && height - newHeight > (width - newWidth) * 2);

  let current: { data: Uint8ClampedArray; width: number; height: number } = {
    data,
    width,
    height,
  };

  const passes = horizontalFirst
    ? (["h", "v"] as const)
    : (["v", "h"] as const);

  for (const pass of passes) {
    if (pass === "h") {
      if (current.width === newWidth) continue;
      const coeffs = precomputeCoeffs(current.width, newWidth);
      const out = new Uint8ClampedArray(newWidth * current.height * channels);
      resamplePass8(current.data, out, current.width, newWidth, current.height, channels, true, coeffs);
      current = { data: out, width: newWidth, height: current.height };
    } else {
      if (current.height === newHeight) continue;
      const coeffs = precomputeCoeffs(current.height, newHeight);
      const out = new Uint8ClampedArray(current.width * newHeight * channels);
      resamplePass8(current.data, out, current.height, newHeight, current.width, channels, false, coeffs);
      current = { data: out, width: current.width, height: newHeight };
    }
  }
  return { data: current.data, width: newWidth, height: newHeight };
}

/** 双线性缩放（滑块/检测用，OCR 管线勿用） */
export function resize(
  img: GrayImage,
  newWidth: number,
  newHeight: number,
): GrayImage {
  const { data, width, height } = img;
  const result = new Uint8ClampedArray(newWidth * newHeight);
  const xRatio = width / newWidth;
  const yRatio = height / newHeight;
  for (let y = 0; y < newHeight; y++) {
    for (let x = 0; x < newWidth; x++) {
      const px = x * xRatio;
      const py = y * yRatio;
      const x1 = Math.floor(px);
      const x2 = Math.min(x1 + 1, width - 1);
      const y1 = Math.floor(py);
      const y2 = Math.min(y1 + 1, height - 1);
      const fx = px - x1;
      const fy = py - y1;
      const v1 = data[y1 * width + x1];
      const v2 = data[y1 * width + x2];
      const v3 = data[y2 * width + x1];
      const v4 = data[y2 * width + x2];
      result[y * newWidth + x] = Math.round(
        v1 * (1 - fx) * (1 - fy) + v2 * fx * (1 - fy) + v3 * (1 - fx) * fy + v4 * fx * fy,
      );
    }
  }
  return { data: result, width: newWidth, height: newHeight };
}

/** ddddocr common 风格：/255 */
export function normalize(data: Uint8ClampedArray): Float32Array {
  const out = new Float32Array(data.length);
  for (let i = 0; i < data.length; i++) out[i] = data[i] / 255;
  return out;
}

/**
 * OCR 输入管线（对齐 python ddddocr）：
 * RGB → Lanczos 缩放到高 64（宽按比例）→ PIL 灰度 → /255，shape [1,1,64,w]
 */
export function ocrPreprocess(img: RgbImage, targetHeight = 64): Float32Array {
  const scale = targetHeight / img.height;
  const targetWidth = Math.max(1, Math.floor(img.width * scale));
  const resized = resizeLanczos(img, targetWidth, targetHeight);
  const gray = rgbToGrayscalePil(resized.data);
  return normalize(gray);
}

/** 旧接口兼容：灰度图输入。新代码用 ocrPreprocess */
export function toOcrTensor(img: GrayImage, targetHeight = 64): Float32Array {
  // 灰度图扩展成 RGB 再走统一管线，保证行为一致
  const rgb = new Uint8ClampedArray(img.data.length * 3);
  for (let i = 0; i < img.data.length; i++) {
    rgb[i * 3] = rgb[i * 3 + 1] = rgb[i * 3 + 2] = img.data[i];
  }
  return ocrPreprocess({ data: rgb, width: img.width, height: img.height }, targetHeight);
}

/**
 * 调色板 PNG 专用管线。
 * Pillow 对 P 模式图像强制使用 NEAREST 重采样（Image.resize 中
 * `if self.mode in ("1", "P"): resample = NEAREST`），与传入的
 * resample 参数无关——ddddocr 的模型训练分布就是最近邻放大后的
 * 索引平面经调色板映射的灰度图。
 * 映射公式 floor((x+0.5)*scale)，与 Pillow 定点实现仅在浮点边界
 * 列相差一个源像素（实测 11584 像素中 19 个），影响可忽略。
 */
export function ocrPreprocessPalette(
  img: { indices: Uint8Array; palette: Uint8Array; width: number; height: number },
  targetHeight = 64,
): Float32Array {
  const scale = targetHeight / img.height;
  const targetWidth = Math.max(1, Math.floor(img.width * scale));

  // NEAREST 放大索引平面
  const xMap = new Int32Array(targetWidth);
  for (let x = 0; x < targetWidth; x++) {
    xMap[x] = Math.min(img.width - 1, Math.floor((x + 0.5) * (img.width / targetWidth)));
  }
  const yMap = new Int32Array(targetHeight);
  for (let y = 0; y < targetHeight; y++) {
    yMap[y] = Math.min(img.height - 1, Math.floor((y + 0.5) * (img.height / targetHeight)));
  }

  // 索引→调色板 RGB→PIL 灰度
  const pixels = targetWidth * targetHeight;
  const rgb = new Uint8ClampedArray(pixels * 3);
  const paletteLen = img.palette.length / 3;
  for (let y = 0; y < targetHeight; y++) {
    const srcRow = yMap[y] * img.width;
    const dstRow = y * targetWidth;
    for (let x = 0; x < targetWidth; x++) {
      let idx = img.indices[srcRow + xMap[x]];
      if (idx >= paletteLen) idx = 0;
      const o = (dstRow + x) * 3;
      rgb[o] = img.palette[idx * 3];
      rgb[o + 1] = img.palette[idx * 3 + 1];
      rgb[o + 2] = img.palette[idx * 3 + 2];
    }
  }
  const gray = rgbToGrayscalePil(rgb);
  return normalize(gray);
}
