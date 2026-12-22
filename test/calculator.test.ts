import { describe, expect, it } from "vitest";
import { evalExpr, extractExpr, normalizeExpr, solveMath } from "../src/core/calculator";

describe("normalizeExpr", () => {
  it("转换全角符号", () => {
    expect(normalizeExpr("３＋４＝？")).toBe("3+4");
  });
  it("去掉结尾 =? 与空格", () => {
    expect(normalizeExpr("12 - 5 = ?")).toBe("12-5");
  });
});

describe("extractExpr", () => {
  it("从杂质文本中提取算式", () => {
    expect(extractExpr("请计算: 3 + 4 = ?")).toBe("3+4");
  });
  it("无算式返回 null", () => {
    expect(extractExpr("abc123")).toBeNull();
  });
});

describe("evalExpr", () => {
  it("四则运算与优先级", () => {
    expect(evalExpr("2+3*4")).toBe(14);
    expect(evalExpr("(2+3)*4")).toBe(20);
    expect(evalExpr("10/4")).toBe(2.5);
    expect(evalExpr("2^3")).toBe(8);
    expect(evalExpr("-3+5")).toBe(2);
  });
  it("除零返回 null", () => {
    expect(evalExpr("5/0")).toBeNull();
  });
  it("非法字符返回 null", () => {
    expect(evalExpr("3 & 4")).toBeNull();
  });
});

describe("solveMath", () => {
  it("识别并计算数学题", () => {
    expect(solveMath("3+4=?")).toBe("7");
    expect(solveMath("12-5")).toBe("7");
    expect(solveMath("6×7=？")).toBe("42");
  });
  it("普通文字返回 null", () => {
    expect(solveMath("abc123")).toBeNull();
  });
  it("小数结果保留两位", () => {
    expect(solveMath("10/4")).toBe("2.5");
  });
});
