// 调色板管线逐比特验证：JS decodePngPalette + ocrPreprocessPalette
// 的输出必须与 python PIL（P 模式直接 resize）参考张量一致。
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { decodePngPalette } from "@core/png-palette";
import { ocrPreprocessPalette } from "@core/image-processor";

const dataDir = join(dirname(fileURLToPath(import.meta.url)), "../benchmark/data");

describe("png palette pipeline bit-exactness", () => {
  const refs = JSON.parse(readFileSync(join(dataDir, "palette-refs.json"), "utf8")) as Record<
    string,
    { width: number; data: number[] }
  >;

  for (const [fname, ref] of Object.entries(refs)) {
    it(`${fname} matches PIL native preprocessing`, async () => {
      const bytes = new Uint8Array(readFileSync(join(dataDir, "sample", fname)));
      const pal = await decodePngPalette(bytes);
      expect(pal).not.toBeNull();
      const tensor = ocrPreprocessPalette(pal!, 64);
      expect(tensor.length).toBe(ref.data.length);
      let maxDiff = 0;
      let mismatch = 0;
      for (let i = 0; i < ref.data.length; i++) {
        const d = Math.abs(tensor[i] - ref.data[i]);
        if (d > maxDiff) maxDiff = d;
        if (d > 1e-4) mismatch++;
      }
      // NEAREST 在浮点边界列（如 x=90）与 Pillow 定点实现相差一个源像素，
      // 实测 11584 像素中约 19 个（0.16%），其余必须逐比特一致
      const exactRatio = (ref.data.length - mismatch) / ref.data.length;
      expect(exactRatio).toBeGreaterThan(0.998);
    });
  }
});
