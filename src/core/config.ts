import type { Settings } from "./types";
import { createServiceFromPreset, VISION_PRESETS } from "./vision-providers";

export const CAPTCHA_KEYWORDS = [
  "captcha",
  "verify",
  "vcode",
  "yzm",
  "验证码",
  "kaptcha",
  "mtcaptcha",
  // 国内站点常见命名：validateCode / securityCode / seccode / authcode / checkcode
  "validate",
  "securitycode",
  "seccode",
  "authcode",
  "checkcode",
];

export const INPUT_KEYWORDS = ["captcha", "verify", "code", "yzm", "验证码"];

export const SLIDER_KEYWORDS = ["geetest", "nc_", "slider", "drag", "拼图", "滑块"];

// 点选特征词。勿用 click/select/点击 单词——验证码图的 alt/title 常写
// "点击刷新""click to refresh"，会把普通文字验证码误判成点选
export const CLICK_SELECT_KEYWORDS = ["click-select", "clickselect", "点选", "按顺序"];

export const EXCLUDE_PATTERNS = ["avatar", "logo", "icon", "banner", "ad-", "bg-"];

export const SETTINGS_KEY = "captcha_solver_settings_v1";

export const DEFAULT_SETTINGS: Settings = {
  version: 5,

  autoDetect: true,
  autoFill: true,
  fillMode: "typewriter",
  semiAuto: false,
  autoSubmit: false,
  preserveFocus: true,
  theme: "auto",
  lang: "zh",

  captchaTypes: {
    textOcr: true,
    recaptcha: true,
    hcaptcha: true,
    clickSelect: true,
    slider: true,
  },

  scanIntervalMs: 2000,
  deepScan: true,
  showSolveIndicator: false,
  visionVerify: true,
  minSize: { w: 50, h: 20 },
  maxSize: { w: 400, h: 150 },
  keywords: {
    captcha: [...CAPTCHA_KEYWORDS],
    input: [...INPUT_KEYWORDS],
    slider: [...SLIDER_KEYWORDS],
    clickSelect: [...CLICK_SELECT_KEYWORDS],
    exclude: [...EXCLUDE_PATTERNS],
  },
  siteBlacklist: [],
  siteRules: {},

  engines: {
    ocr: { active: "ddddocr-common", fallback: "", backend: "wasm" },
    classifier: { active: "", backend: "webgpu", threshold: 0.5 },
    detection: { active: "ddddocr-det", backend: "wasm", threshold: 0.1 },
  },

  visionServices: [
    {
      ...createServiceFromPreset(VISION_PRESETS[0], "default-qwen"),
      // 未填 key 前不算可用，但仍作为默认激活占位
      enabled: true,
    },
  ],
  activeVisionServiceId: "default-qwen",

  // 国内默认 gh 代理优先，回退 GitHub 直连（魔搭无 ddddocr 镜像，勿加）
  sourceOrder: ["ghproxy", "ghfast", "github", "hf-mirror", "huggingface"],

  typewriterIntervalMs: 100,
  math: { autoCalculate: true },

  debug: { overlay: false, logLevel: "info" },
};
