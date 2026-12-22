// 滑块拼图缺口定位：模板匹配（ddddocr slide_match 的 JS 简化版）。
// 边缘检测 + 归一化互相关扫描，不依赖检测模型。
// 纯数组运算，可单测。

/** RGBA/RGB/灰度 → 灰度数组 */
function toGray(data: Uint8ClampedArray, channels: 1 | 3 | 4): Uint8ClampedArray {
  if (channels === 1) return data;
  const step = channels;
  const out = new Uint8ClampedArray(data.length / step);
  for (let i = 0, j = 0; i < data.length; i += step, j++) {
    const a = step === 4 ? data[i + 3] / 255 : 1;
    const r = data[i] * a + 255 * (1 - a);
    const g = data[i + 1] * a + 255 * (1 - a);
    const b = data[i + 2] * a + 255 * (1 - a);
    out[j] = Math.round(0.299 * r + 0.587 * g + 0.114 * b);
  }
  return out;
}

/** 水平梯度幅值边缘图 */
function edgeMap(gray: Uint8ClampedArray, width: number, height: number): Float32Array {
  const out = new Float32Array(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 1; x < width - 1; x++) {
      const i = y * width + x;
      out[i] = Math.abs(gray[i + 1] - gray[i - 1]);
    }
  }
  return out;
}

/**
 * 在背景图中滑动拼图片，找缺口 x 坐标。
 * piece 为带 alpha 的 RGBA；alpha>128 的区域为有效遮罩。
 * bg 与 piece 需为相同缩放尺度（natural size）。
 *
 * @returns 缺口左边缘在背景图中的 x 像素坐标，以及匹配置信分
 */
export function matchSliderGap(
  bg: { data: Uint8ClampedArray; width: number; height: number; channels?: 1 | 3 | 4 },
  piece: { data: Uint8ClampedArray; width: number; height: number; channels?: 1 | 3 | 4 },
): { x: number; score: number } {
  const bgGray = toGray(bg.data, bg.channels ?? 4);
  const pieceGray = toGray(piece.data, piece.channels ?? 4);
  const bgEdge = edgeMap(bgGray, bg.width, bg.height);
  const pieceEdge = edgeMap(pieceGray, piece.width, piece.height);

  // piece 遮罩：alpha 通道，边缘显著的点
  const hasAlpha = (piece.channels ?? 4) === 4;
  const mask = new Uint8Array(piece.width * piece.height);
  let maskCount = 0;
  for (let i = 0; i < mask.length; i++) {
    const on = hasAlpha ? piece.data[i * 4 + 3] > 128 : pieceEdge[i] > 20;
    mask[i] = on ? 1 : 0;
    if (on) maskCount++;
  }
  if (maskCount === 0) return { x: 0, score: 0 };

  // 扫描：piece 在 bg 中的合法 x 范围。y 固定为 piece 当前在 bg 中的垂直位置——
  // 但多数滑块 piece 与缺口的 y 一致，扫描全图的所有 y 更稳。为效率只扫 piece
  // 高度能放下的位置。
  let bestX = 0;
  let bestScore = -1;
  const maxX = bg.width - piece.width;
  const maxY = bg.height - piece.height;
  for (let oy = 0; oy <= maxY; oy++) {
    for (let ox = 0; ox <= maxX; ox++) {
      let num = 0;
      let denA = 0;
      let denB = 0;
      for (let py = 0; py < piece.height; py++) {
        const bgRow = (oy + py) * bg.width;
        const pieceRow = py * piece.width;
        for (let px = 0; px < piece.width; px++) {
          const pi = pieceRow + px;
          if (!mask[pi]) continue;
          const a = pieceEdge[pi];
          const b = bgEdge[bgRow + ox + px];
          num += a * b;
          denA += a * a;
          denB += b * b;
        }
      }
      const score = denA > 0 && denB > 0 ? num / Math.sqrt(denA * denB) : 0;
      if (score > bestScore) {
        bestScore = score;
        bestX = ox;
      }
    }
  }
  return { x: bestX, score: bestScore };
}

// 以上暴力扫描 O(W²H²) 对大图较慢，但滑块图典型尺寸 300×150、piece 50×50，
// 约 300*150*50*50/4 ≈ 28M 次乘加，JS 几十毫秒可接受。
