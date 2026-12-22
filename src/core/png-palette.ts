// PNG 调色板模式（color type 3）解码器。
//
// 为什么需要它：python ddddocr 的 PIL 管线对 P 模式 PNG 直接在**调色板索引**
// 上做 LANCZOS 插值（PIL 的 quirk），模型训练分布就是这种输入。
// 浏览器 createImageBitmap 会把 PNG 解码成 RGB，丢掉这个分布特征，
// 实测准确率差 3-6 个百分点（benchmark 验证）。这里自行解析 PNG，
// 取出原始索引平面与调色板，复刻 PIL 的输入分布。
//
// 仅支持：color type 3、非交错（interlace 0）。不满足时返回 null 走浏览器解码。

export interface PaletteImage {
  /** 每像素调色板索引，width*height */
  indices: Uint8Array;
  /** RGB 三元组数组，长度 3*count */
  palette: Uint8Array;
  width: number;
  height: number;
}

const PNG_SIG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

function readU32(b: Uint8Array, off: number): number {
  return ((b[off] << 24) | (b[off + 1] << 16) | (b[off + 2] << 8) | b[off + 3]) >>> 0;
}

async function inflate(data: Uint8Array): Promise<Uint8Array> {
  const ds = new DecompressionStream("deflate");
  const stream = new Blob([data as BlobPart]).stream().pipeThrough(ds);
  const buf = await new Response(stream).arrayBuffer();
  return new Uint8Array(buf);
}

/**
 * 解析 PNG，若是调色板模式则返回索引平面与调色板，否则返回 null。
 * 解析失败（非 PNG、交错、压缩异常等）也返回 null——调用方回退浏览器解码。
 */
export async function decodePngPalette(bytes: Uint8Array): Promise<PaletteImage | null> {
  try {
    if (bytes.length < 33) return null;
    for (let i = 0; i < 8; i++) if (bytes[i] !== PNG_SIG[i]) return null;

    let width = 0;
    let height = 0;
    let bitDepth = 0;
    let colorType = 0;
    let interlace = 0;
    let palette: Uint8Array | null = null;
    const idat: Uint8Array[] = [];

    let off = 8;
    while (off + 12 <= bytes.length) {
      const len = readU32(bytes, off);
      const type = String.fromCharCode(bytes[off + 4], bytes[off + 5], bytes[off + 6], bytes[off + 7]);
      const dataStart = off + 8;
      if (dataStart + len > bytes.length) return null;
      if (type === "IHDR") {
        width = readU32(bytes, dataStart);
        height = readU32(bytes, dataStart + 4);
        bitDepth = bytes[dataStart + 8];
        colorType = bytes[dataStart + 9];
        interlace = bytes[dataStart + 12];
      } else if (type === "PLTE") {
        palette = bytes.slice(dataStart, dataStart + len);
      } else if (type === "IDAT") {
        idat.push(bytes.slice(dataStart, dataStart + len));
      } else if (type === "IEND") {
        break;
      }
      off = dataStart + len + 4; // skip crc
    }

    if (colorType !== 3 || interlace !== 0 || !palette || idat.length === 0) return null;
    if (![1, 2, 4, 8].includes(bitDepth)) return null;
    if (width <= 0 || height <= 0 || width > 4096 || height > 4096) return null;

    const compressed = new Uint8Array(idat.reduce((n, c) => n + c.length, 0));
    let p = 0;
    for (const c of idat) {
      compressed.set(c, p);
      p += c.length;
    }
    const raw = await inflate(compressed);

    // 扫描线：每行 1 字节 filter + ceil(width*bitDepth/8) 字节数据
    const stride = Math.ceil((width * bitDepth) / 8);
    const expected = height * (stride + 1);
    if (raw.length < expected) return null;

    // 先按字节平面去滤镜，filter bpp 恒为 1（bitDepth <= 8）
    const plane = new Uint8Array(stride * height);
    for (let y = 0; y < height; y++) {
      const filter = raw[y * (stride + 1)];
      const rowOff = y * (stride + 1) + 1;
      const outOff = y * stride;
      const prevOff = (y - 1) * stride;
      for (let x = 0; x < stride; x++) {
        const v = raw[rowOff + x];
        const a = x > 0 ? plane[outOff + x - 1] : 0;
        const b = y > 0 ? plane[prevOff + x] : 0;
        const c = x > 0 && y > 0 ? plane[prevOff + x - 1] : 0;
        let val: number;
        switch (filter) {
          case 0: val = v; break;
          case 1: val = v + a; break;
          case 2: val = v + b; break;
          case 3: val = v + ((a + b) >> 1); break;
          case 4: {
            const pp = a + b - c;
            const pa = Math.abs(pp - a);
            const pb = Math.abs(pp - b);
            const pc = Math.abs(pp - c);
            val = v + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c);
            break;
          }
          default: return null;
        }
        plane[outOff + x] = val & 0xff;
      }
    }

    // 按 bitDepth 展开为每像素一个索引
    const indices = new Uint8Array(width * height);
    if (bitDepth === 8) {
      for (let y = 0; y < height; y++) {
        indices.set(plane.subarray(y * stride, y * stride + width), y * width);
      }
    } else {
      const perByte = 8 / bitDepth; // 8,4,2
      const mask = (1 << bitDepth) - 1;
      for (let y = 0; y < height; y++) {
        const rowOff = y * stride;
        for (let x = 0; x < width; x++) {
          const byteIdx = Math.floor(x / perByte);
          const shift = 8 - bitDepth * ((x % perByte) + 1);
          indices[y * width + x] = (plane[rowOff + byteIdx] >> shift) & mask;
        }
      }
    }

    return { indices, palette, width, height };
  } catch {
    return null;
  }
}
