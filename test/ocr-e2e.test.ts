// 端到端验证：真实 common.onnx + 真实验证码图 + 生产预处理/解码代码。
// 基准输出由 python ddddocr 生成（test/fixtures/expected.json）。
// 跑前准备（已提交产物的不用重复）：
//   fixtures 内 gen*.png/.rgba/common.onnx/charsets.json 由 scripts 注释流程生成

import { describe, it, expect, beforeAll } from "vitest";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";
import { rgbaToRgb, ocrPreprocess } from "@core/image-processor";
import { decodeCtc } from "@core/ocr-engine";

const fixtures = join(dirname(fileURLToPath(import.meta.url)), "fixtures");

interface Fixture {
  file: string;
  truth: string;
  reference: string;
  width: number;
  height: number;
}

const FIXTURES: Fixture[] = [
  // reference 由同一 common.onnx + python PIL 预处理产出，是逐比特正确性基准；
  // truth 是图片真实文字，reference 与 truth 的大小写差异是 28.9MB 小模型本身的精度局限
  { file: "gen0", truth: "hbVrpo", reference: "hbvrpo", width: 208, height: 70 },
  { file: "gen1", truth: "VgRV", reference: "vgrv", width: 152, height: 70 },
  { file: "gen2", truth: "fLBcbf", reference: "fLBcbf", width: 208, height: 70 },
];

let ort: typeof import("onnxruntime-web");
let session: import("onnxruntime-web").InferenceSession;
let charset: string[] = [];

beforeAll(async () => {
  ort = await import("onnxruntime-web");
  const wasmDir = join(__dirname, "../node_modules/onnxruntime-web/dist") + "/";
  ort.env.wasm.wasmPaths = pathToFileURL(wasmDir).href;
  ort.env.logLevel = "error";
  const modelBuf = readFileSync(join(fixtures, "common.onnx"));
  session = await ort.InferenceSession.create(
    modelBuf.buffer.slice(modelBuf.byteOffset, modelBuf.byteOffset + modelBuf.byteLength),
    { executionProviders: ["wasm"] },
  );
  const parsed = JSON.parse(readFileSync(join(fixtures, "charsets.json"), "utf8")) as unknown;
  charset = Array.isArray(parsed)
    ? (parsed as string[])
    : Array.from((parsed as { charset: string }).charset);
}, 120_000);

describe("ocr e2e: preprocessing + decodeCtc + real model", () => {
  for (const fx of FIXTURES) {
    it(`${fx.file} matches ddddocr reference`, async () => {
      const rgba = new Uint8ClampedArray(readFileSync(join(fixtures, `${fx.file}.rgba`)));
      const rgb = rgbaToRgb(rgba);
      const tensorData = ocrPreprocess(
        { data: rgb, width: fx.width, height: fx.height },
        64,
      );
      const width = tensorData.length / 64;
      const tensor = new ort.Tensor("float32", tensorData, [1, 1, 64, width]);
      const results = await session.run({ input1: tensor });
      const text = decodeCtc(results.output.data as ArrayLike<unknown>, charset);
      // 与 python ddddocr 的基准输出完全一致即证明 JS 管线逐比特正确，
      // 不强求等于 truth（模型本身有误差，gen1 基准就有大小写错误）
      expect(text).toBe(fx.reference);
    }, 60_000);
  }
});
