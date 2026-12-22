// 结构化验证码检测：关键词无关路径的评分逻辑。
// 动机：21tb 事件——国内站点命名无规律，关键词表追不齐；
// 结构信号（动态 src / 短输入框 / 点击刷新 / 宽高比）才是稳定特征。

import { describe, expect, it } from "vitest";
import {
  scoreDynamicSrc,
  scoreStructural,
  STRUCTURAL_THRESHOLD,
} from "../src/core/captcha-detector";

describe("scoreDynamicSrc", () => {
  it("动态端点（无图片扩展名）= 2", () => {
    expect(scoreDynamicSrc("login.securityCode.do")).toBe(2);
    expect(scoreDynamicSrc("/captcha")).toBe(2);
    expect(scoreDynamicSrc("https://x.com/verify.jsp")).toBe(2);
    expect(scoreDynamicSrc("/Kaptcha.jpg.action")).toBe(2);
  });
  it("图片扩展名 + 随机 query = 1", () => {
    expect(scoreDynamicSrc("/captcha.png?t=12345")).toBe(1);
    expect(scoreDynamicSrc("/img/code.jpg?rand=abc")).toBe(1);
  });
  it("静态资产 = 0", () => {
    expect(scoreDynamicSrc("/assets/logo.png")).toBe(0);
    expect(scoreDynamicSrc("https://cdn.x.com/banner.jpg?v=2")).toBe(0); // v= 版本号也算随机？见下
  });
  it("data URL 不参与", () => {
    expect(scoreDynamicSrc("data:image/png;base64,xxx")).toBe(0);
  });
});

describe("scoreStructural 综合评分", () => {
  const base = {
    src: "login.securityCode.do",
    width: 120,
    height: 48,
    hasPairedInput: true,
    clickRefresh: false,
  };

  it("21tb 场景（无任何关键词）：动态src+配对输入+宽扁 = 6 分，过阈值", () => {
    const { score, parts } = scoreStructural(base);
    expect(score).toBeGreaterThanOrEqual(STRUCTURAL_THRESHOLD);
    expect(parts.input).toBe(3);
    expect(parts.dynamicSrc).toBe(2);
  });

  it("静态产品图 + 普通输入框（无 maxlength）= 低分，不误报", () => {
    const { score } = scoreStructural({
      src: "/static/product.png",
      width: 200,
      height: 100,
      hasPairedInput: false, // 搜索框无 maxlength 4-8，结构配对失败
      clickRefresh: false,
    });
    expect(score).toBeLessThan(STRUCTURAL_THRESHOLD);
  });

  it("只有动态 src 没有输入框配对 = 不过阈值（可能是验证码但无法填写，不招惹）", () => {
    const { score } = scoreStructural({ ...base, hasPairedInput: false, clickRefresh: true });
    // dynamicSrc 2 + clickRefresh 1 + aspect 1 = 4 < 5
    // 设计修正（google 图片误报事件）：无配对输入的检测本质是猜测，
    // 唯一效果是特效糊脸。手动求解（popup/右键）覆盖该场景——那是用户明确意图
    expect(score).toBe(4);
    expect(score).toBeLessThan(STRUCTURAL_THRESHOLD);
  });

  it("宽高比排除方形/竖图", () => {
    const square = scoreStructural({ ...base, width: 100, height: 100 });
    expect(square.parts.aspect).toBe(0);
    const wide = scoreStructural({ ...base, width: 350, height: 50 });
    expect(wide.parts.aspect).toBe(0); // 7:1 超宽不算，正常验证码 2-4:1（6:1 边界内放行）
    const normal = scoreStructural({ ...base, width: 130, height: 50 });
    expect(normal.parts.aspect).toBe(1);
  });
});

describe("bilibili 误报回归（2026-12 事件）", () => {
  it("CDN 尺寸管线后缀 = 静态内容图，不计动态分", () => {
    // bilibili 内容图典型 URL：扩展名后接 @尺寸参数，无扩展名结尾
    expect(scoreDynamicSrc("https://i0.hdslb.com/bfs/space/abc123.jpg@400w_250h")).toBe(0);
    expect(scoreDynamicSrc("https://i0.hdslb.com/bfs/space/abc123.png@400w_250h.webp")).toBe(0);
    expect(scoreDynamicSrc("https://i0.hdslb.com/bfs/face/def456.jpg@96w_96h_1e_1c")).toBe(0);
  });

  it("视频封面场景：CDN图+宽扁+无输入框 = 远低于阈值", () => {
    const { score } = scoreStructural({
      src: "https://i0.hdslb.com/bfs/space/abc123.jpg@400w_250h",
      width: 400,
      height: 250,
      hasPairedInput: false,
      clickRefresh: false, // 修正后"在 <a> 里"不再算证据
    });
    // 只有 aspect 1 分，离阈值 4 很远
    expect(score).toBe(1);
  });

  it("真验证码不受误伤：动态端点+输入框+宽扁照旧过阈值", () => {
    const { score } = scoreStructural({
      src: "login.securityCode.do",
      width: 120,
      height: 48,
      hasPairedInput: true,
      clickRefresh: false,
    });
    expect(score).toBeGreaterThanOrEqual(STRUCTURAL_THRESHOLD);
  });

  it("google 图片场景：无扩展名 CDN 图+宽扁+可点击 = 不过阈值", () => {
    // encrypted-tbn0.gstatic.com/images?q=tbn:xxx —— 无扩展名被误判动态 +2，
    // 叠加宽扁+pointer 刚好 4 分。阈值 5 后此类组合永久出局
    const { score } = scoreStructural({
      src: "https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcXx",
      width: 275,
      height: 183,
      hasPairedInput: false,
      clickRefresh: true,
    });
    expect(score).toBeLessThan(STRUCTURAL_THRESHOLD);
  });

  it("真验证码不受误伤：输入框+任一其他信号即过线", () => {
    // 动态端点+输入框 = 5
    expect(scoreStructural({
      src: "login.securityCode.do",
      width: 120, height: 48,
      hasPairedInput: true, clickRefresh: false,
    }).score).toBeGreaterThanOrEqual(STRUCTURAL_THRESHOLD);
    // 静态src+输入框+宽扁+点击 = 5
    expect(scoreStructural({
      src: "/static/code.png",
      width: 120, height: 48,
      hasPairedInput: true, clickRefresh: true,
    }).score).toBeGreaterThanOrEqual(STRUCTURAL_THRESHOLD);
  });
});
