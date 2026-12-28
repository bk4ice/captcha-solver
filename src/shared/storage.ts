// chrome.storage 适配层：单一 blob + 版本迁移 + 热更新订阅。

import { DEFAULT_SETTINGS, SETTINGS_KEY } from "@core/config";
import { createServiceFromPreset, VISION_PRESETS } from "@core/vision-providers";
import type { VisionService } from "@core/vision-providers";
import type { Settings } from "@core/types";

/** 首装默认语言跟随浏览器 UI 语言：非中文环境给英文界面 */
function defaultLang(): "zh" | "en" {
  try {
    const ui = chrome?.i18n?.getUILanguage?.() ?? "";
    return ui.toLowerCase().startsWith("zh") ? "zh" : "en";
  } catch {
    return "en";
  }
}

function freshDefaults(): Settings {
  return { ...DEFAULT_SETTINGS, lang: defaultLang() };
}

export async function loadSettings(): Promise<Settings> {
  // chrome.storage 在部分 content script iframe 上下文是 undefined（hcaptcha 实测），
  // 此时降级为向 service worker 消息代理查询——chrome.runtime 在所有注入上下文可用
  if (typeof chrome !== "undefined" && chrome.storage?.local) {
    const obj = await chrome.storage.local.get(SETTINGS_KEY);
    const raw = obj[SETTINGS_KEY] as Partial<Settings> | undefined;
    if (!raw) return freshDefaults();
    return migrate(raw);
  }
  if (typeof chrome !== "undefined" && chrome.runtime?.sendMessage) {
    const res = await chrome.runtime.sendMessage({ type: "get-settings-proxy" });
    if (res?.settings) return migrate(res.settings as Partial<Settings>);
  }
  return freshDefaults();
}

export async function saveSettings(settings: Settings): Promise<void> {
  await chrome.storage.local.set({ [SETTINGS_KEY]: settings });
}

/** 版本化迁移：旧版本 → 当前版本，缺失字段用默认值补齐 */
export function migrate(raw: Partial<Settings>): Settings {
  const base: Settings = { ...DEFAULT_SETTINGS };
  const merged: Settings = {
    ...base,
    ...raw,
    keywords: { ...base.keywords, ...(raw.keywords ?? {}) },
    captchaTypes: { ...base.captchaTypes, ...(raw.captchaTypes ?? {}) },
    engines: { ...base.engines, ...(raw.engines ?? {}) },
    visionServices: raw.visionServices ?? base.visionServices,
    math: { ...base.math, ...(raw.math ?? {}) },
    debug: { ...base.debug, ...(raw.debug ?? {}) },
    minSize: { ...base.minSize, ...(raw.minSize ?? {}) },
    maxSize: { ...base.maxSize, ...(raw.maxSize ?? {}) },
  };
  // v1 → v2：clickSelect 关键词与下载源顺序有缺陷，强制重置为 v2 默认值
  if ((raw.version ?? 1) < 2) {
    merged.keywords = { ...base.keywords };
    merged.sourceOrder = [...base.sourceOrder];
  }
  // v3 → v4：engines.cloud 单配置迁移为 visionServices 多实例
  if ((raw.version ?? 1) < 4 && !raw.visionServices) {
    const legacy = (
      raw.engines as { cloud?: { apiKey?: string; baseUrl?: string; model?: string; timeout?: number; retry?: number } } | undefined
    )?.cloud;
    if (legacy && (legacy.apiKey || legacy.baseUrl)) {
      // 不从 base.visionServices 取模板——默认列表已为空，模板直接由 preset 构造
      const baseSvc = createServiceFromPreset(VISION_PRESETS[0], "legacy-migrated");
      const migrated: VisionService = {
        ...baseSvc,
        apiKeys: legacy.apiKey ?? "",
        baseUrl: legacy.baseUrl || baseSvc.baseUrl,
        model: legacy.model || baseSvc.model,
        timeout: legacy.timeout ?? baseSvc.timeout,
        retry: legacy.retry ?? baseSvc.retry,
      };
      merged.visionServices = [migrated];
      merged.activeVisionServiceId = migrated.id;
    }
  }
  // v4 → v5：云端已下线/退役模型映射到继任者。
  // 依据（2026-12 核查）：qwen-vl-plus 百炼已下线（继任 qwen3.8 系）；
  // gpt-4o-mini 2027-01-14 退役（OpenAI 官方替代 gpt-6-luna）；
  // gemini-2.0-flash / claude-sonnet-4-5 同周期退役。
  // 用户自填模型（ollama 的 qwen3-vl:8b 等）不在表内，原样保留
  if ((raw.version ?? 1) < 5) {
    const SUCCESSOR: Record<string, string> = {
      "qwen-vl-plus": "qwen3.8-flash",
      "gemini-2.0-flash": "gemini-3.8-flash",
      "claude-sonnet-4-5": "claude-sonnet-5-5",
      "gpt-4o-mini": "gpt-6-luna",
    };
    merged.visionServices = merged.visionServices.map((svc) =>
      SUCCESSOR[svc.model] ? { ...svc, model: SUCCESSOR[svc.model] } : svc,
    );
  }
  // 关键词表永远与默认值取并集：新增关键词（如 validate/securitycode）能送达老用户，
  // 代价是用户删不掉内置词（可接受，误伤靠 exclude 表与站点黑名单控制）
  for (const key of ["captcha", "input", "slider", "clickSelect", "exclude"] as const) {
    merged.keywords[key] = [
      ...new Set([...base.keywords[key], ...(raw.keywords?.[key] ?? [])]),
    ];
  }
  merged.version = base.version;
  return merged;
}

export function onSettingsChanged(
  cb: (settings: Settings) => void,
): (changes: Record<string, chrome.storage.StorageChange>) => void {
  return (changes) => {
    if (!changes[SETTINGS_KEY]) return;
    cb(migrate(changes[SETTINGS_KEY].newValue as Partial<Settings>));
  };
}
