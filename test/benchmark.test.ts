// 批量准确率基准：真实 common.onnx + 生产预处理/解码管线跑 1000 张标注验证码。
// 默认跳过（数据不提交仓库），准备好数据后手动跑：
//   RUN_BENCH=1 npx vitest run test/benchmark.test.ts
// 数据准备见 benchmark/README.md
import { describe, it, expect, beforeAll } from "vitest";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";
import { rgbaToRgb, ocrPreprocess, ocrPreprocessPalette } from "@core/image-processor";
import { decodePngPalette } from "@core/png-palette";
import { decodeCtc, decodeLogitsCtc } from "@core/ocr-engine";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const dataDir = join(root, "benchmark/data");
const ready =
  process.env.RUN_BENCH === "1" && existsSync(join(dataDir, "meta.json"));

interface Meta {
  label: string;
  width: number;
  height: number;
  rgba: string;
}

describe.skipIf(!ready)("benchmark: ddddocr-common on labeled dataset", () => {
  let ort: typeof import("onnxruntime-web");
  let session: import("onnxruntime-web").InferenceSession;
  let charset: string[] = [];

  beforeAll(async () => {
    ort = await import("onnxruntime-web");
    ort.env.wasm.wasmPaths = pathToFileURL(
      join(root, "node_modules/onnxruntime-web/dist") + "/",
    ).href;
    ort.env.logLevel = "error";
    const modelPath = process.env.BENCH_MODEL ?? join(root, "test/fixtures/common.onnx");
    const charsetPath = process.env.BENCH_CHARSET ?? join(root, "test/fixtures/charsets.json");
    const modelBuf = readFileSync(modelPath);
    session = await ort.InferenceSession.create(
      modelBuf.buffer.slice(modelBuf.byteOffset, modelBuf.byteOffset + modelBuf.byteLength),
      { executionProviders: ["wasm"] },
    );
    const parsed = JSON.parse(
      readFileSync(charsetPath, "utf8"),
    ) as unknown;
    charset = Array.isArray(parsed)
      ? (parsed as string[])
      : Array.from((parsed as { charset: string }).charset);
  }, 120_000);

  it("reports accuracy", async () => {
    const meta = JSON.parse(readFileSync(join(dataDir, "meta.json"), "utf8")) as Record<string, Meta>;
    const entries = Object.entries(meta);
    let exact = 0;
    let ciExact = 0;
    let totalChars = 0;
    let correctChars = 0;
    const failures: { file: string; truth: string; got: string }[] = [];
    const t0 = Date.now();

    for (const [fname, m] of entries) {
      // 与生产路径一致：调色板 PNG 走索引平面管线
      const pngBytes = new Uint8Array(readFileSync(join(dataDir, "sample", fname)));
      const pal = await decodePngPalette(pngBytes);
      let tensorData: Float32Array;
      if (pal) {
        tensorData = ocrPreprocessPalette(pal, 64);
      } else {
        const rgba = new Uint8ClampedArray(readFileSync(join(dataDir, "rgba", m.rgba)));
        tensorData = ocrPreprocess({ data: rgbaToRgb(rgba), width: m.width, height: m.height }, 64);
      }
      const width = tensorData.length / 64;
      const tensor = new ort.Tensor("float32", tensorData, [1, 1, 64, width]);
      const results = await session.run({ input1: tensor });
      const output = Object.values(results)[0];
      const text = output.dims.length === 3
        ? decodeLogitsCtc(output.data as ArrayLike<number>, output.dims[0], output.dims[2], charset)
        : decodeCtc(output.data as ArrayLike<unknown>, charset);

      if (text === m.label) exact++;
      if (text.toLowerCase() === m.label.toLowerCase()) ciExact++;
      for (let i = 0; i < Math.max(text.length, m.label.length); i++) {
        totalChars++;
        if (text[i] === m.label[i]) correctChars++;
      }
      if (text !== m.label) failures.push({ file: fname, truth: m.label, got: text });
    }

    const ms = Date.now() - t0;
    const n = entries.length;
    const report = {
      samples: n,
      exact: `${exact}/${n} = ${((exact / n) * 100).toFixed(2)}%`,
      caseInsensitive: `${ciExact}/${n} = ${((ciExact / n) * 100).toFixed(2)}%`,
      perChar: `${correctChars}/${totalChars} = ${((correctChars / totalChars) * 100).toFixed(2)}%`,
      avgLatencyMs: Math.round(ms / n),
      failures,
    };
    writeFileSync(join(root, "benchmark/report.json"), JSON.stringify(report, null, 2));
    console.log("\n=== benchmark ===");
    console.log("exact:            ", report.exact);
    console.log("case-insensitive: ", report.caseInsensitive);
    console.log("per-char:         ", report.perChar);
    console.log("avg latency:      ", report.avgLatencyMs, "ms/img");
    console.log("report: benchmark/report.json");
    // 不 assert 阈值——这是测量工具不是门禁；回归门禁另行设定
    expect(n).toBeGreaterThan(0);
  }, 600_000);
});
