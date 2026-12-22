// 轻量 i18n：chrome.i18n 用于 manifest/消息，UI 文案用本表。
// 参考 kiss-translator 的自研方案，zh_CN + en。

import type { Settings } from "@core/types";

type Dict = Record<string, string>;

const zh: Dict = {
  "nav.overview": "总览",
  "nav.detection": "检测",
  "nav.engines": "识别引擎",
  "nav.autofill": "填写",
  "nav.interactive": "交互辅助",
  "nav.siteRules": "站点规则",
  "nav.stats": "统计与诊断",
  "nav.about": "关于",

  "hub.center": "引擎中心",
  "hub.ocr": "OCR",
  "hub.classifier": "图像分类",
  "hub.detection": "检测/分割",
  "hub.vlm": "VLM (大模型)",
  "hub.cloud": "云端 API",

  "overview.title": "全局设置",
  "overview.autoDetect": "自动检测",
  "overview.autoFill": "自动填写",
  "overview.fillMode": "填写模式",
  "overview.semiAuto": "半自动模式（识别后弹浮层确认）",
  "overview.autoSubmit": "自动提交",
  "overview.preserveFocus": "保留焦点",
  "overview.theme": "主题",
  "overview.lang": "语言",
  "overview.import": "导入",
  "overview.export": "导出",
  "overview.reset": "重置",

  "detection.title": "扫描设置",
  "detection.interval": "扫描间隔 (ms)",
  "detection.deepScan": "深度扫描（注入所有子 iframe）",
  "detection.minSize": "最小尺寸 (px)",
  "detection.maxSize": "最大尺寸 (px)",
  "detection.keywords": "关键词",
  "detection.blacklist": "站点黑名单",

  "engines.ocr.active": "主引擎",
  "engines.ocr.fallback": "备用引擎",
  "engines.ocr.backend": "计算后端",
  "engines.ocr.test": "测试运行",
  "engines.ocr.upload": "上传图片",
  "engines.ocr.run": "开始识别",
  "engines.ocr.result": "结果",
  "engines.ocr.confidence": "置信度",
  "engines.ocr.elapsed": "耗时",

  "models.title": "模型中心",
  "models.storage": "存储",
  "models.download": "下载",
  "models.downloading": "下载中",
  "models.installed": "已安装",
  "models.pause": "暂停",
  "models.resume": "继续",
  "models.cancel": "取消",
  "models.remove": "删除",
  "models.source": "下载源",
  "models.empty": "暂无可下载模型",

  "popup.title": "Captcha Solver",
  "popup.settings": "设置",
  "popup.detected": "检测到",
  "popup.none": "未检测到验证码",
  "popup.identify": "识别",
  "popup.pause": "暂停",
  "popup.auto": "自动",
  "popup.today": "今天",

  "about.title": "关于",
  "about.desc": "本地优先的验证码自动识别与填写扩展",
  "about.version": "版本",
};

const en: Dict = {
  "nav.overview": "Overview",
  "nav.detection": "Detection",
  "nav.engines": "Engines",
  "nav.autofill": "Auto-Fill",
  "nav.interactive": "Interactive",
  "nav.siteRules": "Site Rules",
  "nav.stats": "Stats & Diagnostics",
  "nav.about": "About",

  "hub.center": "Engine Hub",
  "hub.ocr": "OCR",
  "hub.classifier": "Classifier",
  "hub.detection": "Detection/Segmentation",
  "hub.vlm": "VLM",
  "hub.cloud": "Cloud API",

  "overview.title": "Global Settings",
  "overview.autoDetect": "Auto detect",
  "overview.autoFill": "Auto fill",
  "overview.fillMode": "Fill mode",
  "overview.semiAuto": "Semi-auto (confirm before fill)",
  "overview.autoSubmit": "Auto submit",
  "overview.preserveFocus": "Preserve focus",
  "overview.theme": "Theme",
  "overview.lang": "Language",
  "overview.import": "Import",
  "overview.export": "Export",
  "overview.reset": "Reset",

  "detection.title": "Scan Settings",
  "detection.interval": "Scan interval (ms)",
  "detection.deepScan": "Deep scan (all iframes)",
  "detection.minSize": "Min size (px)",
  "detection.maxSize": "Max size (px)",
  "detection.keywords": "Keywords",
  "detection.blacklist": "Site blacklist",

  "engines.ocr.active": "Active engine",
  "engines.ocr.fallback": "Fallback engine",
  "engines.ocr.backend": "Backend",
  "engines.ocr.test": "Test Run",
  "engines.ocr.upload": "Upload image",
  "engines.ocr.run": "Recognize",
  "engines.ocr.result": "Result",
  "engines.ocr.confidence": "Confidence",
  "engines.ocr.elapsed": "Elapsed",

  "models.title": "Model Hub",
  "models.storage": "Storage",
  "models.download": "Download",
  "models.downloading": "Downloading",
  "models.installed": "Installed",
  "models.pause": "Pause",
  "models.resume": "Resume",
  "models.cancel": "Cancel",
  "models.remove": "Remove",
  "models.source": "Source",
  "models.empty": "No downloadable models",

  "popup.title": "Captcha Solver",
  "popup.settings": "Settings",
  "popup.detected": "Detected",
  "popup.none": "No captcha found",
  "popup.identify": "Identify",
  "popup.pause": "Pause",
  "popup.auto": "Auto",
  "popup.today": "Today",

  "about.title": "About",
  "about.desc": "Local-first captcha solver extension",
  "about.version": "Version",
};

const DICTS: Record<Settings["lang"], Dict> = { zh: zh, en: en };

export function t(key: string, lang: Settings["lang"] = "zh"): string {
  return DICTS[lang][key] ?? DICTS.zh[key] ?? key;
}
