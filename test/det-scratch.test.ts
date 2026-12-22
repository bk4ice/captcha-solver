import { it, expect } from "vitest";
import { classifyType } from "../src/core/captcha-detector";
const kw = {
  captcha: ["captcha","verify","vcode","yzm","验证码","kaptcha","mtcaptcha"],
  input: ["captcha"],
  slider: ["geetest","nc_","slider","drag","拼图","滑块"],
  clickSelect: ["click-select","clickselect","点选","按顺序"],
  exclude: ["avatar","logo","icon","banner","ad-","bg-"],
};
it("classify click-select canvas", () => {
  expect(classifyType("click-select-img click-select-captcha", kw)).toBe("click-select");
});
