import { describe, expect, it } from "vitest";
import {
  classifyIframeSrc,
  classifyType,
  identityText,
  matchKeyword,
  withinSize,
} from "../src/core/captcha-detector";
import type { Settings } from "../src/core/types";

const kw: Settings["keywords"] = {
  captcha: ["captcha", "verify", "yzm", "验证码"],
  input: ["captcha", "code", "yzm"],
  slider: ["geetest", "nc_", "slider", "滑块"],
  clickSelect: ["click", "select", "点选"],
  exclude: ["avatar", "logo", "icon"],
};

describe("identityText", () => {
  it("拼接 id/class/属性并小写", () => {
    const el = {
      id: "MyCaptcha",
      className: "verify-box",
      getAttribute: (n: string) => (n === "alt" ? "Check Code" : null),
    };
    expect(identityText(el)).toBe("mycaptcha verify-box check code");
  });
});

describe("matchKeyword", () => {
  it("大小写不敏感", () => {
    expect(matchKeyword("some CAPTCHA img", kw.captcha)).toBe(true);
    expect(matchKeyword("photo", kw.captcha)).toBe(false);
  });
});

describe("withinSize", () => {
  it("边界包含", () => {
    expect(withinSize(50, 20, { w: 50, h: 20 }, { w: 400, h: 150 })).toBe(true);
    expect(withinSize(49, 20, { w: 50, h: 20 }, { w: 400, h: 150 })).toBe(false);
    expect(withinSize(401, 20, { w: 50, h: 20 }, { w: 400, h: 150 })).toBe(false);
  });
});

describe("classifyType", () => {
  it("iframe 厂商优先", () => {
    expect(classifyType("recaptcha-widget", kw)).toBe("recaptcha");
    expect(classifyType("hcaptcha-frame", kw)).toBe("hcaptcha");
  });
  it("滑块/点选优先于普通文字", () => {
    expect(classifyType("slider-captcha", kw)).toBe("slider");
    expect(classifyType("click-select-captcha", kw)).toBe("click-select");
  });
  it("普通验证码", () => {
    expect(classifyType("img-captcha", kw)).toBe("text");
    expect(classifyType("random", kw)).toBe("unknown");
  });
});

describe("国内站点命名（真实默认关键词表）", () => {
  // 21tb.com 实例：<img id="validateCodeImg" src="login.securityCode.do">
  // 修复前身份文本 validatecodeimg login.securitycode.do 无关键词命中，漏检
  it("validateCodeImg + securityCode.do 判定为 text", async () => {
    const { DEFAULT_SETTINGS } = await import("../src/core/config");
    const el = {
      id: "validateCodeImg",
      getAttribute: (n: string) => (n === "src" ? "login.securityCode.do" : n === "alt" ? "" : null),
    };
    const text = identityText(el);
    expect(classifyType(text, DEFAULT_SETTINGS.keywords)).toBe("text");
  });
});

describe("classifyIframeSrc", () => {
  it("识别厂商 iframe", () => {
    expect(classifyIframeSrc("https://www.google.com/recaptcha/api2/anchor")).toBe("recaptcha");
    expect(classifyIframeSrc("https://js.hcaptcha.com/1/api.js")).toBe("hcaptcha");
    expect(classifyIframeSrc("https://challenges.cloudflare.com/cdn-cgi/challenge-platform")).toBe("turnstile");
    expect(classifyIframeSrc("https://example.com/video")).toBeNull();
  });
});
