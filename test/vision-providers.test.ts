// vision-providers 与 v3→v4 设置迁移的单元测试

import { describe, it, expect, beforeEach, vi } from "vitest";
import {
  callVisionService,
  createServiceFromPreset,
  pickApiKey,
  VISION_PRESETS,
  parseGridAnswer,
  type VisionService,
} from "../src/core/vision-providers";
import { migrate } from "../src/shared/storage";
import { DEFAULT_SETTINGS } from "../src/core/config";

function makeService(patch: Partial<VisionService> = {}): VisionService {
  return { ...createServiceFromPreset(VISION_PRESETS[0], "test-svc"), retry: 0, fetchInterval: 0, ...patch };
}

/** 构造 fetch 返回体 */
function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("pickApiKey 多 Key 轮询", () => {
  it("单 key 恒定返回", () => {
    const svc = makeService({ apiKeys: "sk-only" });
    expect(pickApiKey(svc)).toBe("sk-only");
    expect(pickApiKey(svc)).toBe("sk-only");
  });

  it("多 key 轮换且跳过空行", () => {
    const svc = makeService({ id: "rot", apiKeys: "k1\n\nk2\r\nk3" });
    const picks = new Set([pickApiKey(svc), pickApiKey(svc), pickApiKey(svc)]);
    expect(picks.size).toBeGreaterThanOrEqual(2);
  });

  it("无 key 返回空串", () => {
    expect(pickApiKey(makeService({ apiKeys: "  \n " }))).toBe("");
  });
});

describe("callVisionService 协议适配", () => {
  beforeEach(() => vi.restoreAllMocks());

  const png =
    "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

  it("openai-compat：Bearer 头 + chat/completions 端点 + 文本提取", async () => {
    const spy = vi.fn().mockResolvedValue(
      jsonResponse({ choices: [{ message: { content: "1,3" } }] }),
    );
    vi.stubGlobal("fetch", spy);
    const svc = makeService({ apiKeys: "sk-test", model: "m", baseUrl: "https://x.test/v1" });
    const text = await callVisionService(svc, png, "p");
    expect(text).toBe("1,3");
    const [url, init] = spy.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://x.test/v1/chat/completions");
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer sk-test");
  });

  it("gemini：x-goog-api-key + inline_data + candidates 提取", async () => {
    const spy = vi.fn().mockResolvedValue(
      jsonResponse({ candidates: [{ content: { parts: [{ text: "2" }] } }] }),
    );
    vi.stubGlobal("fetch", spy);
    const svc = makeService({
      protocol: "gemini",
      apiKeys: "gk",
      model: "gemini-3.8-flash",
      baseUrl: "https://g.test/v1beta",
    });
    const text = await callVisionService(svc, png, "p");
    expect(text).toBe("2");
    const [url, init] = spy.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://g.test/v1beta/models/gemini-3.8-flash:generateContent");
    expect((init.headers as Record<string, string>)["x-goog-api-key"]).toBe("gk");
    const body = JSON.parse(init.body as string);
    expect(body.contents[0].parts[0].inline_data.mime_type).toBe("image/png");
  });

  it("claude：x-api-key + image block + content 提取", async () => {
    const spy = vi.fn().mockResolvedValue(
      jsonResponse({ content: [{ type: "text", text: "1" }] }),
    );
    vi.stubGlobal("fetch", spy);
    const svc = makeService({
      protocol: "claude",
      apiKeys: "ck",
      model: "claude-x",
      baseUrl: "https://c.test/v1",
    });
    const text = await callVisionService(svc, png, "p");
    expect(text).toBe("1");
    const [url, init] = spy.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://c.test/v1/messages");
    const headers = init.headers as Record<string, string>;
    expect(headers["x-api-key"]).toBe("ck");
    expect(headers["anthropic-version"]).toBe("2023-06-01");
  });

  it("customBody/customHeader 合并进请求", async () => {
    const spy = vi.fn().mockResolvedValue(
      jsonResponse({ choices: [{ message: { content: "ok" } }] }),
    );
    vi.stubGlobal("fetch", spy);
    const svc = makeService({
      apiKeys: "sk",
      model: "m",
      baseUrl: "https://x.test/v1",
      customBody: '{"enable_thinking": false}',
      customHeader: '{"X-Custom": "yes"}',
    });
    await callVisionService(svc, png, "p");
    const [, init] = spy.mock.calls[0] as [string, RequestInit];
    expect((init.headers as Record<string, string>)["X-Custom"]).toBe("yes");
    expect(JSON.parse(init.body as string).enable_thinking).toBe(false);
  });

  it("401 不重试直接报错", async () => {
    const spy = vi.fn().mockResolvedValue(jsonResponse({}, 401));
    vi.stubGlobal("fetch", spy);
    const svc = makeService({ apiKeys: "sk", model: "m", baseUrl: "https://x.test/v1", retry: 3 });
    await expect(callVisionService(svc, png, "p")).rejects.toThrow("API Key 无效");
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it("本地 ollama（localhost）无 key 也能调通", async () => {
    const spy = vi.fn().mockResolvedValue(
      jsonResponse({ choices: [{ message: { content: "1" } }] }),
    );
    vi.stubGlobal("fetch", spy);
    const svc = makeService({
      apiKeys: "",
      model: "qwen3-vl:8b",
      baseUrl: "http://localhost:11434/v1",
    });
    const text = await callVisionService(svc, png, "p");
    expect(text).toBe("1");
    const [, init] = spy.mock.calls[0] as [string, RequestInit];
    expect((init.headers as Record<string, string>).Authorization).toBeUndefined();
  });
});

describe("parseGridAnswer", () => {
  it("解析编号、过滤越界", () => {
    expect(parseGridAnswer("1, 3, 5", 9)).toEqual([1, 3, 5]);
    expect(parseGridAnswer("包含的是第2和第7格", 9)).toEqual([2, 7]);
    expect(parseGridAnswer("1,99", 9)).toEqual([1]);
    expect(parseGridAnswer("无", 9)).toEqual([]);
  });
});

describe("settings v3→v4 迁移", () => {
  it("旧 engines.cloud 转成服务实例", () => {
    const legacy = {
      version: 3,
      engines: {
        cloud: {
          apiKey: "sk-legacy",
          baseUrl: "https://custom.test/v1",
          model: "my-vl",
          timeout: 45,
          retry: 1,
        },
      },
    } as never;
    const s = migrate(legacy);
    expect(s.version).toBe(5);
    expect(s.visionServices).toHaveLength(1);
    const svc = s.visionServices[0];
    expect(svc.apiKeys).toBe("sk-legacy");
    expect(svc.baseUrl).toBe("https://custom.test/v1");
    expect(svc.model).toBe("my-vl");
    expect(svc.timeout).toBe(45);
    expect(s.activeVisionServiceId).toBe(svc.id);
  });

  it("无旧配置时给默认 qwen 实例", () => {
    const s = migrate({ version: 3 } as never);
    expect(s.visionServices.length).toBeGreaterThanOrEqual(1);
    expect(s.visionServices[0].baseUrl).toContain("dashscope");
  });

  it("已有 visionServices 不被覆盖", () => {
    const custom = [{ ...DEFAULT_SETTINGS.visionServices[0], id: "mine", name: "我的" }];
    const s = migrate({ version: 5, visionServices: custom, activeVisionServiceId: "mine" } as never);
    expect(s.visionServices[0].id).toBe("mine");
    expect(s.activeVisionServiceId).toBe("mine");
  });
});

describe("settings v4→v5 失效模型迁移", () => {
  const svcWith = (model: string) => ({
    ...DEFAULT_SETTINGS.visionServices[0],
    model,
  });

  it("已下线模型映射到继任者", () => {
    const s = migrate({
      version: 4,
      visionServices: [
        svcWith("qwen-vl-plus"),
        svcWith("gemini-2.0-flash"),
        svcWith("claude-sonnet-4-5"),
        svcWith("gpt-4o-mini"),
      ],
    } as never);
    expect(s.visionServices.map((v) => v.model)).toEqual([
      "qwen3.8-flash",
      "gemini-3.8-flash",
      "claude-sonnet-5-5",
      "gpt-6-luna",
    ]);
  });

  it("用户自填的可用模型不受影响", () => {
    const s = migrate({
      version: 4,
      visionServices: [svcWith("qwen3-vl:8b"), svcWith("my-custom-vl")],
    } as never);
    expect(s.visionServices.map((v) => v.model)).toEqual(["qwen3-vl:8b", "my-custom-vl"]);
  });

  it("v5 配置不再重复迁移", () => {
    const s = migrate({
      version: 5,
      visionServices: [svcWith("qwen-vl-plus")],
    } as never);
    expect(s.visionServices[0].model).toBe("qwen-vl-plus");
  });
});
