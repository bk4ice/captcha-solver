// 云端视觉 LLM 多平台架构（参照 kiss-translator 的 apiType/实例分离设计）。
//
// 协议族（protocol）决定请求/响应格式：
// - openai-compat: /chat/completions，覆盖 OpenAI、阿里云百炼、硅基流动、智谱、
//   OpenRouter，以及本地推理 Ollama /v1、vLLM——它们全是 OpenAI 兼容协议
// - gemini: Google 原生 generateContent（inline_data 图片）
// - claude: Anthropic 原生 messages（image block）
//
// 同一协议可有多个服务实例（VisionService），用户自选激活哪个。
// 借鉴 kiss-translator 的可调项：多 Key 轮询、并发/间隔限流、
// temperature/maxTokens、customHeader/customBody 合并厂商怪癖参数。

export type VisionProtocol = "openai-compat" | "gemini" | "claude";

export interface VisionService {
  /** 实例唯一 id */
  id: string;
  /** 用户可改的名称 */
  name: string;
  protocol: VisionProtocol;
  baseUrl: string;
  /** 多个 Key 换行分隔存储，请求时轮询 */
  apiKeys: string;
  model: string;
  /** 模型列表接口（可选，用于 UI 拉取模型）；空串=不拉 */
  modelListUrl: string;
  timeout: number;
  retry: number;
  temperature: number;
  maxTokens: number;
  /** 并发上限 */
  fetchLimit: number;
  /** 同一服务两次请求的最小间隔 ms */
  fetchInterval: number;
  /** JSON 文本，合并进请求头 */
  customHeader: string;
  /** JSON 文本，合并进请求体 */
  customBody: string;
  /** 是否作为当前激活服务 */
  enabled: boolean;
}

export interface VisionPreset {
  id: string;
  label: string;
  protocol: VisionProtocol;
  baseUrl: string;
  model: string;
  modelListUrl?: string;
  /** key 申请页面，UI 展示链接用 */
  keyUrl?: string;
  hint?: string;
  /** hint 的英文版；缺省回退 hint */
  hintEn?: string;
}

export const VISION_PRESETS: VisionPreset[] = [
  {
    id: "qwen",
    label: "阿里云百炼",
    protocol: "openai-compat",
    baseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1",
    model: "qwen3.8-flash",
    modelListUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1/models",
    keyUrl: "https://bailian.console.aliyun.com/#/api-key",
    hint: "国内直连，新用户有免费额度",
    hintEn: "China-direct access, free quota for new users",
  },
  {
    id: "siliconflow",
    label: "硅基流动",
    protocol: "openai-compat",
    baseUrl: "https://api.siliconflow.cn/v1",
    model: "Qwen/Qwen3-VL-32B-Instruct",
    modelListUrl: "https://api.siliconflow.cn/v1/models",
    keyUrl: "https://cloud.siliconflow.cn/account/ak",
    hint: "国内直连，多模型聚合",
    hintEn: "China-direct, multi-model aggregator",
  },
  {
    id: "zhipu",
    label: "智谱 AI",
    protocol: "openai-compat",
    baseUrl: "https://open.bigmodel.cn/api/paas/v4",
    model: "glm-5.3-flash",
    modelListUrl: "https://open.bigmodel.cn/api/paas/v4/models",
    keyUrl: "https://open.bigmodel.cn/usercenter/apikeys",
    hint: "glm-5.3-flash 原生多模态，低成本",
    hintEn: "glm-5.3-flash: natively multimodal, low cost",
  },
  {
    id: "openai",
    label: "OpenAI",
    protocol: "openai-compat",
    baseUrl: "https://api.openai.com/v1",
    model: "gpt-6-luna",
    modelListUrl: "https://api.openai.com/v1/models",
    keyUrl: "https://platform.openai.com/api-keys",
  },
  {
    id: "openrouter",
    label: "OpenRouter",
    protocol: "openai-compat",
    baseUrl: "https://openrouter.ai/api/v1",
    model: "qwen/qwen3-vl-32b-instruct",
    modelListUrl: "https://openrouter.ai/api/v1/models",
    keyUrl: "https://openrouter.ai/keys",
  },
  {
    id: "ollama",
    label: "Ollama",
    protocol: "openai-compat",
    baseUrl: "http://localhost:11434/v1",
    model: "qwen3-vl:8b",
    modelListUrl: "http://localhost:11434/v1/models",
    hint: "本地运行免 Key；需 ollama pull qwen3-vl:8b 并设 OLLAMA_ORIGINS",
    hintEn: "Runs locally, no key; needs ollama pull qwen3-vl:8b and OLLAMA_ORIGINS",
  },
  {
    id: "vllm",
    label: "vLLM",
    protocol: "openai-compat",
    baseUrl: "http://localhost:8000/v1",
    model: "",
    modelListUrl: "http://localhost:8000/v1/models",
    hint: "vllm serve 的 OpenAI 兼容端点",
    hintEn: "OpenAI-compatible endpoint served by vLLM",
  },
  {
    id: "gemini",
    label: "Google Gemini",
    protocol: "gemini",
    baseUrl: "https://generativelanguage.googleapis.com/v1beta",
    model: "gemini-3.8-flash",
    modelListUrl: "https://generativelanguage.googleapis.com/v1beta/models",
    keyUrl: "https://aistudio.google.com/apikey",
    hint: "原生协议，免费额度慷慨",
    hintEn: "Native protocol, generous free tier",
  },
  {
    id: "claude",
    label: "Anthropic Claude",
    protocol: "claude",
    baseUrl: "https://api.anthropic.com/v1",
    model: "claude-sonnet-5-5",
    keyUrl: "https://console.anthropic.com/settings/keys",
  },
  {
    id: "custom",
    label: "自定义服务",
    protocol: "openai-compat",
    baseUrl: "",
    model: "",
    hint: "任何兼容端点；非 OpenAI 协议可用 customHeader/customBody 微调",
    hintEn: "Any compatible endpoint; use customHeader/customBody for non-OpenAI variants",
  },
];

export function createServiceFromPreset(preset: VisionPreset, id: string): VisionService {
  return {
    id,
    name: preset.label,
    protocol: preset.protocol,
    baseUrl: preset.baseUrl,
    apiKeys: "",
    model: preset.model,
    modelListUrl: preset.modelListUrl ?? "",
    timeout: 30,
    retry: 2,
    temperature: 0,
    maxTokens: 512,
    fetchLimit: 2,
    fetchInterval: 200,
    customHeader: "",
    customBody: "",
    enabled: true,
  };
}

// ---------- Key 轮询（SW 内存态，模块化以便测试） ----------

const keyCursors = new Map<string, number>();

/** 从多行 key 文本中按轮询取下一个；单 key 时恒定返回 */
export function pickApiKey(svc: VisionService): string {
  const keys = svc.apiKeys.split(/[\r\n]+/).map((k) => k.trim()).filter(Boolean);
  if (keys.length === 0) return "";
  if (keys.length === 1) return keys[0];
  const cursor = (keyCursors.get(svc.id) ?? 0) + 1;
  keyCursors.set(svc.id, cursor);
  return keys[cursor % keys.length];
}

// ---------- 限流器：并发上限 + 最小间隔（per service） ----------

interface LimiterState {
  running: number;
  lastStart: number;
  queue: (() => void)[];
}

const limiters = new Map<string, LimiterState>();

function getLimiter(id: string): LimiterState {
  let l = limiters.get(id);
  if (!l) {
    l = { running: 0, lastStart: 0, queue: [] };
    limiters.set(id, l);
  }
  return l;
}

async function acquireSlot(svc: VisionService): Promise<() => void> {
  const l = getLimiter(svc.id);
  if (l.running >= svc.fetchLimit) {
    await new Promise<void>((resolve) => l.queue.push(resolve));
  }
  l.running++;
  // 最小间隔：距上次启动不足 fetchInterval 时等待差值
  const wait = svc.fetchInterval - (Date.now() - l.lastStart);
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  l.lastStart = Date.now();
  let released = false;
  return () => {
    if (released) return;
    released = true;
    l.running--;
    const next = l.queue.shift();
    if (next) next();
  };
}

// ---------- 协议适配 ----------

interface ChatMessage {
  role: string;
  content: unknown;
}

function splitDataUrl(dataUrl: string): { mime: string; base64: string } {
  const m = dataUrl.match(/^data:([^;,]+);base64,(.*)$/s);
  if (!m) throw new Error("bad data url");
  return { mime: m[1], base64: m[2] };
}

function parseJsonObj(text: string): Record<string, unknown> {
  if (!text.trim()) return {};
  try {
    const v: unknown = JSON.parse(text);
    if (v && typeof v === "object" && !Array.isArray(v)) {
      return v as Record<string, unknown>;
    }
  } catch {
    // 用户配置错误不致命，静默忽略
  }
  return {};
}

interface PreparedRequest {
  url: string;
  headers: Record<string, string>;
  body: Record<string, unknown>;
  extract: (data: unknown) => string;
}

function prepareOpenAICompat(
  svc: VisionService,
  apiKey: string,
  dataUrl: string,
  prompt: string,
): PreparedRequest {
  const messages: ChatMessage[] = [
    {
      role: "user",
      content: [
        { type: "image_url", image_url: { url: dataUrl } },
        { type: "text", text: prompt },
      ],
    },
  ];
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
  return {
    url: `${svc.baseUrl.replace(/\/+$/, "")}/chat/completions`,
    headers,
    body: {
      model: svc.model,
      messages,
      max_tokens: svc.maxTokens,
      temperature: svc.temperature,
    },
    extract: (data) => {
      const d = data as {
        choices?: { message?: { content?: string | { text?: string }[] } }[];
      };
      const content = d.choices?.[0]?.message?.content;
      if (typeof content === "string") return content;
      if (Array.isArray(content)) return content.map((c) => c.text ?? "").join("");
      return "";
    },
  };
}

function prepareGemini(
  svc: VisionService,
  apiKey: string,
  dataUrl: string,
  prompt: string,
): PreparedRequest {
  const { mime, base64 } = splitDataUrl(dataUrl);
  const base = svc.baseUrl.replace(/\/+$/, "");
  return {
    url: `${base}/models/${svc.model}:generateContent`,
    headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
    body: {
      contents: [
        {
          role: "user",
          parts: [{ inline_data: { mime_type: mime, data: base64 } }, { text: prompt }],
        },
      ],
      generationConfig: { temperature: svc.temperature, maxOutputTokens: svc.maxTokens },
    },
    extract: (data) => {
      const d = data as {
        candidates?: { content?: { parts?: { text?: string }[] } }[];
      };
      return (d.candidates?.[0]?.content?.parts ?? []).map((p) => p.text ?? "").join("");
    },
  };
}

function prepareClaude(
  svc: VisionService,
  apiKey: string,
  dataUrl: string,
  prompt: string,
): PreparedRequest {
  const { mime, base64 } = splitDataUrl(dataUrl);
  return {
    url: `${svc.baseUrl.replace(/\/+$/, "")}/messages`,
    headers: {
      "Content-Type": "application/json",
      "x-api-key": apiKey,
      "anthropic-version": "2023-06-01",
      // 浏览器扩展直连必需
      "anthropic-dangerous-direct-browser-access": "true",
    },
    body: {
      model: svc.model,
      max_tokens: svc.maxTokens,
      temperature: svc.temperature,
      messages: [
        {
          role: "user",
          content: [
            { type: "image", source: { type: "base64", media_type: mime, data: base64 } },
            { type: "text", text: prompt },
          ],
        },
      ],
    },
    extract: (data) => {
      const d = data as { content?: { type: string; text?: string }[] };
      return (d.content ?? []).filter((b) => b.type === "text").map((b) => b.text ?? "").join("");
    },
  };
}

const PROTOCOL_ADAPTERS: Record<
  VisionProtocol,
  (svc: VisionService, apiKey: string, dataUrl: string, prompt: string) => PreparedRequest
> = {
  "openai-compat": prepareOpenAICompat,
  gemini: prepareGemini,
  claude: prepareClaude,
};

/** 调用视觉 LLM，统一入口。带 Key 轮询、限流、超时、重试、自定义头/体合并。 */
export async function callVisionService(
  svc: VisionService,
  dataUrl: string,
  prompt: string,
): Promise<string> {
  if (!svc.model) throw new Error(`服务「${svc.name}」未配置模型名`);
  if (!svc.baseUrl) throw new Error(`服务「${svc.name}」未配置接口地址`);
  const adapter = PROTOCOL_ADAPTERS[svc.protocol];
  if (!adapter) throw new Error(`未知协议 ${svc.protocol}`);

  const needsKey = svc.protocol !== "openai-compat" || !svc.baseUrl.includes("localhost") && !svc.baseUrl.includes("127.0.0.1");
  const apiKey = pickApiKey(svc);
  if (needsKey && !apiKey && svc.protocol !== "openai-compat") {
    throw new Error(`服务「${svc.name}」未配置 API Key`);
  }

  const req = adapter(svc, apiKey, dataUrl, prompt);
  // 自定义合并（kiss-translator 同款：customHeader/customBody 纯 JSON 合并）
  Object.assign(req.headers, parseJsonObj(svc.customHeader) as Record<string, string>);
  Object.assign(req.body, parseJsonObj(svc.customBody));

  const release = await acquireSlot(svc);
  let lastError: Error | null = null;
  try {
    for (let attempt = 0; attempt <= svc.retry; attempt++) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), svc.timeout * 1000);
      try {
        const res = await fetch(req.url, {
          method: "POST",
          headers: req.headers,
          body: JSON.stringify(req.body),
          signal: controller.signal,
        });
        if (!res.ok) {
          const text = await res.text().catch(() => "");
          if (res.status === 401 || res.status === 403) {
            throw new Error(`API Key 无效或无权访问模型 ${svc.model}（HTTP ${res.status}, ${svc.baseUrl}）`);
          }
          if (res.status === 429) {
            // 限流响应：换 key 重试值得，等待更久
            throw new Error(`服务限流（HTTP 429）`);
          }
          // 模型不支持图片输入（纯文本模型配进了视觉服务槽）——vLLM/Ollama 的
          // 典型报错是 "At most 0 image(s) may be provided" / "does not support images"，
          // 翻译成可操作信息，别让原始 HTTP 400 吓住用户
          if (/\b0 image|does not support images|image.*not (supported|allowed)|no image/i.test(text)) {
            throw new Error(
              `模型「${svc.model}」不支持图片输入——它不是多模态（VL）模型。` +
              `视觉服务需要 VL 模型（如 Qwen-VL 系、GLM-4V、InternVL 等），请更换模型名或模型`,
            );
          }
          throw new Error(
            `${svc.name} HTTP ${res.status}（POST ${req.url}）: ${text.slice(0, 200)}` +
            (res.status === 404 && svc.protocol === "openai-compat" && !/\/v\d+[a-z0-9]*$/i.test(svc.baseUrl.replace(/\/+$/, ""))
              ? "——提示：OpenAI 兼容服务的 URL 通常要以 /v1 结尾"
              : ""),
          );
        }
        const data: unknown = await res.json();
        const text = req.extract(data);
        if (!text) throw new Error(`${svc.name} 返回空内容`);
        return text;
      } catch (e) {
        lastError = e instanceof Error ? e : new Error(String(e));
        if (lastError.message.includes("API Key 无效")) break;
        if (attempt < svc.retry) {
          await new Promise((r) => setTimeout(r, 800 * (attempt + 1)));
        }
      } finally {
        clearTimeout(timer);
      }
    }
    throw lastError ?? new Error(`${svc.name} 调用失败`);
  } finally {
    release();
  }
}

/** 拉取模型列表（OpenAI 兼容 /models 格式；Gemini 格式适配） */
export async function fetchModelList(svc: VisionService): Promise<string[]> {
  if (!svc.modelListUrl) throw new Error("该服务未配置模型列表接口");
  const apiKey = pickApiKey(svc);
  const headers: Record<string, string> = {};
  if (svc.protocol === "gemini") {
    headers["x-goog-api-key"] = apiKey;
  } else if (apiKey) {
    headers.Authorization = `Bearer ${apiKey}`;
  }
  Object.assign(headers, parseJsonObj(svc.customHeader) as Record<string, string>);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15_000);
  try {
    const res = await fetch(svc.modelListUrl, { headers, signal: controller.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = (await res.json()) as {
      data?: { id: string }[];
      models?: { name: string }[];
    };
    if (Array.isArray(data.data)) return data.data.map((m) => m.id).sort();
    if (Array.isArray(data.models)) {
      return data.models.map((m) => m.name.replace(/^models\//, "")).sort();
    }
    return [];
  } finally {
    clearTimeout(timer);
  }
}

/** 网格 prompt（benchmark/grid-bench.py 实测最优：逐格有/无 + 答案行，exact 83%） */
export function buildGridPrompt(target: string, rows: number, cols: number): string {
  const total = rows * cols;
  const verdicts = Array.from({ length: total }, (_, i) => `${i + 1}:无`).join(" ");
  return (
    `这张图片是 ${rows}×${cols} 网格，格子从左到右、从上到下编号 1 到 ${total}，每格左上角标有红色编号。\n` +
    `请逐格判断：每格是否包含"${target}"（目标只占格子边缘一角也算包含）。\n` +
    `输出格式严格如下（不要多余文字）：\n` +
    `${verdicts}\n` +
    `答案:3,5`
  );
}

/**
 * 简单网格 prompt：本地小模型（≤4B）实测最优。
 * V4 严格格式在 2B 上会复读模板（benchmark 实测 0%），简单指令反而 100%。
 */
export function buildSimpleGridPrompt(target: string, rows: number, cols: number): string {
  const total = rows * cols;
  return (
    `这张${rows}×${cols}网格图的格子从左到右、从上到下编号1-${total}。` +
    `哪些格子包含"${target}"？只回答编号，逗号分隔，没有就答无。`
  );
}

/** 解析网格答案：优先"答案:"行；兼容逐格"N:有"格式；兜底纯数字。 */
export function parseGridAnswer(text: string, maxCell: number): number[] {
  const clean = text.trim();
  if (/^无$/.test(clean)) return [];
  const cells = new Set<number>();
  const take = (line: string) => {
    for (const n of line.match(/\d+/g) ?? []) {
      const v = parseInt(n, 10);
      if (v >= 1 && v <= maxCell) cells.add(v);
    }
  };
  const lines = clean.split(/\r?\n/).filter((l) => l.trim());
  // 1) "答案:" / "answer" 行最权威
  const ansLine = [...lines].reverse().find((l) => /答案|answer|结果/i.test(l));
  if (ansLine) take(ansLine.split(/[:：]/).pop() ?? ansLine);
  // 2) 逐格 "N:有/无" 判定（V4 格式的主体）
  const verdictRe = /(\d{1,2})\s*[:：]\s*(有|无)/g;
  let hasVerdicts = false;
  if (cells.size === 0) {
    for (const m of text.matchAll(verdictRe)) {
      hasVerdicts = true;
      if (m[2] !== "有") continue;
      const v = parseInt(m[1], 10);
      if (v >= 1 && v <= maxCell) cells.add(v);
    }
  }
  // 3) 兜底：单行纯数字回答——判定行存在时绝不用（否则 "9:无" 会被当成格号 9）
  if (cells.size === 0 && !hasVerdicts) take(lines[lines.length - 1] ?? clean);
  return [...cells].sort((a, b) => a - b);
}
