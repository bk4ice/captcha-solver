import { describe, expect, it } from "vitest";
import { CATALOG, getModel } from "../src/core/model-catalog";
import { pickSource } from "../src/core/model-downloader";

describe("model-catalog", () => {
  it("id 唯一", () => {
    const ids = CATALOG.map((m) => m.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("ocr 模型都有文件与 github 源", () => {
    for (const m of CATALOG.filter((x) => x.task === "ocr")) {
      expect(m.files.length).toBeGreaterThan(0);
      for (const f of m.files) {
        expect(f.urls.github ?? f.urls.modelscope).toBeTruthy();
        expect(f.size).toBeGreaterThan(0);
      }
    }
  });

  it("getModel 查找", () => {
    expect(getModel("ddddocr-common")?.name).toContain("ddddocr");
    expect(getModel("nope")).toBeUndefined();
  });
});

describe("pickSource", () => {
  const file = {
    path: "x.onnx",
    size: 10,
    urls: {
      github: "https://gh/x",
      modelscope: "https://ms/x",
    },
  };

  it("按 sourceOrder 优先", () => {
    expect(pickSource(file, ["modelscope", "github"])?.kind).toBe("modelscope");
    expect(pickSource(file, ["github", "modelscope"])?.kind).toBe("github");
  });

  it("缺源跳过", () => {
    expect(pickSource(file, ["hf-mirror", "github"])?.url).toBe("https://gh/x");
  });

  it("全缺返回 null", () => {
    expect(pickSource(file, ["huggingface"])).toBeNull();
  });
});
