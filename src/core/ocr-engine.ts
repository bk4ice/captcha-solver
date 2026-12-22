// ddddocr CRNN OCR 引擎。
// 模型与字符集从 OPFS 读取（下载管线产出），onnxruntime-web 在 offscreen 内运行。
// 预处理/CTC 解码逻辑参考 MakotoArai-CN/ddddocr-webjs。

import type { OcrEngine, OcrResult } from "./types";
import { decodeImage, ocrPreprocess, ocrPreprocessPalette } from "./image-processor";
import { decodePngPalette } from "./png-palette";
import { readModelFile, readModelText } from "./model-downloader";

const MODEL_ID = "ddddocr-common";
const MODEL_FILE = "common.onnx";
const CHARSET_FILE = "charsets.json";

export interface OcrEngineOptions {
  /** ort 模块（offscreen 页面 import 后传入） */
  ort: unknown;
  /** wasm 文件所在目录 URL */
  wasmPaths: string;
  numThreads?: number;
}

interface OrtLike {
  env: {
    wasm: { wasmPaths: string; numThreads: number; simd: boolean };
    logLevel: string;
  };
  Tensor: new (
    type: string,
    data: Float32Array,
    dims: number[],
  ) => unknown;
  InferenceSession: {
    create(model: ArrayBuffer, options: unknown): Promise<OrtSession>;
  };
}

interface OrtSession {
  run(feeds: Record<string, unknown>): Promise<Record<string, OrtValue>>;
  release(): Promise<void>;
}

interface OrtValue {
  dims: number[];
  data: unknown;
}

/** CTC 解码：去连续重复，跳过 blank(0)。独立导出以便 Node 端端到端测试。 */
export function decodeCtc(data: ArrayLike<unknown>, charset: string[]): string {
  const chars: string[] = [];
  let prev = -1;
  for (let i = 0; i < data.length; i++) {
    const v = data[i];
    const idx = typeof v === "bigint" ? Number(v) : typeof v === "number" ? Math.round(v) : 0;
    if (idx === prev) continue;
    prev = idx;
    if (idx <= 0 || idx >= charset.length) continue;
    const ch = charset[idx];
    if (ch) chars.push(ch);
  }
  return chars.join("");
}

/**
 * logits 版 CTC 解码：输入 [T, 1, vocab] time-major 的 float logits，
 * 逐时间步 argmax 后走同样的 collapse。新版 ddddocr 模型（54MB）输出此格式。
 */
export function decodeLogitsCtc(
  data: ArrayLike<number>,
  seqLen: number,
  vocab: number,
  charset: string[],
): string {
  const indices: number[] = new Array<number>(seqLen);
  for (let t = 0; t < seqLen; t++) {
    let best = 0;
    let bestVal = -Infinity;
    const base = t * vocab;
    for (let c = 0; c < vocab; c++) {
      const v = data[base + c] as number;
      if (v > bestVal) {
        bestVal = v;
        best = c;
      }
    }
    indices[t] = best;
  }
  return decodeCtc(indices, charset);
}

export class DdddOcrEngine implements OcrEngine {
  readonly id = MODEL_ID;
  readonly task = "ocr" as const;
  readonly runtime = "onnx-wasm" as const;
  charset: string[] = [];

  private ort: OrtLike;
  private wasmPaths: string;
  private numThreads: number;
  private session: OrtSession | null = null;

  constructor(options: OcrEngineOptions) {
    this.ort = options.ort as OrtLike;
    this.wasmPaths = options.wasmPaths;
    this.numThreads = options.numThreads ?? 2;
  }

  isLoaded(): boolean {
    return this.session !== null;
  }

  async load(): Promise<void> {
    if (this.session) return;

    this.ort.env.wasm.wasmPaths = this.wasmPaths;
    this.ort.env.wasm.numThreads = this.numThreads;
    this.ort.env.wasm.simd = true;
    this.ort.env.logLevel = "error";

    const [modelBuf, charsetText] = await Promise.all([
      readModelFile(MODEL_ID, MODEL_FILE),
      readModelText(MODEL_ID, CHARSET_FILE),
    ]);
    // charsets.json: { "charset": "0123456789abc...", ... } 或字符串数组
    const parsed: unknown = JSON.parse(charsetText);
    if (Array.isArray(parsed)) {
      this.charset = parsed as string[];
    } else if (parsed && typeof parsed === "object" && "charset" in parsed) {
      const cs = (parsed as { charset: string }).charset;
      this.charset = Array.from(cs);
    } else {
      throw new Error("unexpected charsets.json format");
    }

    this.session = await this.ort.InferenceSession.create(modelBuf, {
      executionProviders: ["wasm"],
      graphOptimizationLevel: "all",
    });
  }

  async unload(): Promise<void> {
    if (!this.session) return;
    await this.session.release();
    this.session = null;
  }

  async infer(blob: Blob): Promise<OcrResult> {
    if (!this.session) await this.load();
    const session = this.session;
    if (!session) throw new Error("session not ready");
    const start = performance.now();
    // 调色板 PNG 走索引平面管线（复刻 PIL quirk，即模型训练分布），其余走浏览器解码
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const pal = await decodePngPalette(bytes);
    const tensorData = pal
      ? ocrPreprocessPalette(pal, 64)
      : ocrPreprocess(await decodeImage(blob), 64);
    const width = tensorData.length / 64;
    const tensor = new this.ort.Tensor("float32", tensorData, [1, 1, 64, width]);
    const results = await session.run({ input1: tensor });
    // 输出名随模型版本变化（旧 "output" / 新 "387"），取第一个输出
    const output = Object.values(results)[0];
    if (!output) throw new Error("model returned no output");
    const text = this.decodeOutput(output);
    return {
      text,
      confidence: 1, // ddddocr common 输出 argmax 序列，无逐字置信度
      elapsedMs: Math.round(performance.now() - start),
    };
  }

  /**
   * 两种模型输出格式自适应：
   * - 旧版（28.9MB）：int64 [1, seqlen]，模型内嵌 argmax，直接 collapse
   * - 新版（54MB）：float32 [seqlen, 1, vocab]，需先逐时间步 argmax
   */
  private decodeOutput(output: OrtValue): string {
    if (output.dims.length === 3) {
      const [seqLen, , vocab] = output.dims;
      return decodeLogitsCtc(output.data as ArrayLike<number>, seqLen, vocab, this.charset);
    }
    return decodeCtc(output.data as ArrayLike<unknown>, this.charset);
  }
}
