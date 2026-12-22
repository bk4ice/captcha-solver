// 视觉推理服务管理（kiss-translator 式多实例服务卡片）：云端 API 与自建端点一视同仁。
// 功能：预设添加、编辑全部参数、Key 多行轮询、拉取模型列表、连通性测试、激活切换。

import { useState } from "react";
import { useSettingsStore } from "../store";
import { SettingsCard, SettingsRow, Select } from "../components";
import {
  VISION_PRESETS,
  createServiceFromPreset,
  type VisionService,
} from "@core/vision-providers";
import type { VisionServiceProbeResponse } from "@core/types";

function genId(): string {
  // crypto.randomUUID 在部分扩展页面不可用，手写
  return `svc-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

async function probe(
  action: "test" | "models",
  service: VisionService,
): Promise<VisionServiceProbeResponse> {
  const requestId = genId();
  return new Promise((resolve) => {
    chrome.runtime.sendMessage(
      { type: "vision-service-probe", requestId, action, service },
      (res: VisionServiceProbeResponse) => {
        resolve(res ?? { type: "vision-service-probe-result", requestId, ok: false, error: "no response" });
      },
    );
  });
}

const inputStyle: React.CSSProperties = { width: 260 };
const narrowStyle: React.CSSProperties = { width: 90 };

function ServiceEditor({
  service,
  zh,
  onChange,
}: {
  service: VisionService;
  zh: boolean;
  onChange: (patch: Partial<VisionService>) => void;
}) {
  const [probeState, setProbeState] = useState<string>("");
  const [models, setModels] = useState<string[] | null>(null);
  const [showKeys, setShowKeys] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [busy, setBusy] = useState(false);

  const preset = VISION_PRESETS.find(
    (p) => p.baseUrl === service.baseUrl || p.protocol === service.protocol && service.name === p.label,
  );

  const runProbe = async (action: "test" | "models") => {
    setBusy(true);
    setProbeState(zh ? "请求中…" : "Probing…");
    try {
      const res = await probe(action, service);
      if (!res.ok) {
        setProbeState(`✗ ${res.error}`);
      } else if (action === "test") {
        setProbeState(
          zh
            ? `✓ 连接成功（${res.elapsedMs}ms）模型回复: ${res.text}`
            : `✓ OK (${res.elapsedMs}ms) reply: ${res.text}`,
        );
      } else {
        setModels(res.models ?? []);
        setProbeState(
          zh ? `✓ 拉到 ${res.models?.length ?? 0} 个模型` : `✓ ${res.models?.length ?? 0} models`,
        );
      }
    } catch (e) {
      setProbeState(`✗ ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setBusy(false);
    }
  };

  const keyCount = service.apiKeys.split(/[\r\n]+/).filter((k) => k.trim()).length;

  return (
    <div style={{ marginTop: 10, borderTop: "1px dashed var(--border)", paddingTop: 6 }}>
      {preset?.hint && (
        <div style={{ fontSize: 12, color: "var(--muted)", padding: "4px 0" }}>
          {zh ? preset.hint : (preset.hintEn ?? preset.hint)}
          {preset.keyUrl && (
            <>
              {" · "}
              <a href={preset.keyUrl} target="_blank" rel="noreferrer">
                {zh ? "申请 Key" : "Get API Key"}
              </a>
            </>
          )}
        </div>
      )}

      <SettingsRow label={zh ? "名称" : "Name"}>
        <input
          type="text"
          value={service.name}
          onChange={(e) => onChange({ name: (e.target as HTMLInputElement).value })}
          style={inputStyle}
        />
      </SettingsRow>

      <SettingsRow label="URL" hint={zh ? "OpenAI 兼容填到 /v1 层级，勿带 /chat/completions" : "Base URL up to /v1"}>
        <input
          type="text"
          value={service.baseUrl}
          placeholder="https://.../v1"
          onChange={(e) => onChange({ baseUrl: (e.target as HTMLInputElement).value })}
          style={inputStyle}
        />
      </SettingsRow>

      <SettingsRow
        label="API Key"
        hint={zh ? `支持多行，每行一个 Key 轮询使用（当前 ${keyCount} 个）` : `One key per line, rotated (${keyCount} keys)`}
      >
        <span style={{ display: "inline-flex", gap: 6, alignItems: "flex-start" }}>
          <textarea
            rows={Math.min(4, Math.max(1, keyCount))}
            value={service.apiKeys}
            placeholder="sk-..."
            onChange={(e) => onChange({ apiKeys: (e.target as HTMLTextAreaElement).value })}
            style={{
              width: 220,
              fontFamily: showKeys ? "monospace" : undefined,
              // 简易脱敏：不显示时当密码框
              ...({ WebkitTextSecurity: showKeys ? "none" : "disc" } as React.CSSProperties),
              fontSize: 12,
              resize: "vertical",
            }}
          />
          <button type="button" onClick={() => setShowKeys(!showKeys)} style={{ fontSize: 12 }}>
            {showKeys ? (zh ? "隐藏" : "Hide") : (zh ? "显示" : "Show")}
          </button>
        </span>
      </SettingsRow>

      <SettingsRow label={zh ? "模型" : "Model"}>
        <span style={{ display: "inline-flex", gap: 6, alignItems: "center" }}>
          {models && models.length > 0 ? (
            <Select
              value={service.model}
              options={[
                ...(models.includes(service.model) || !service.model
                  ? []
                  : [{ value: service.model, label: service.model }]),
                ...models.map((m) => ({ value: m, label: m })),
              ]}
              onChange={(v) => onChange({ model: v })}
            />
          ) : (
            <input
              type="text"
              value={service.model}
              onChange={(e) => onChange({ model: (e.target as HTMLInputElement).value })}
              style={{ width: 170 }}
            />
          )}
          {service.modelListUrl && (
            <button type="button" disabled={busy} onClick={() => runProbe("models")} style={{ fontSize: 12 }}>
              {zh ? "拉取模型" : "Fetch"}
            </button>
          )}
        </span>
      </SettingsRow>

      <div style={{ padding: "8px 0", display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
        <button type="button" disabled={busy} onClick={() => runProbe("test")}>
          {zh ? "测试连接" : "Test connection"}
        </button>
        <button type="button" onClick={() => setShowAdvanced(!showAdvanced)} style={{ fontSize: 12 }}>
          {showAdvanced ? (zh ? "收起高级" : "Hide advanced") : (zh ? "高级设置" : "Advanced")}
        </button>
        {probeState && (
          <span style={{ fontSize: 12, color: probeState.startsWith("✓") ? "var(--success)" : "var(--danger)", wordBreak: "break-all" }}>
            {probeState}
          </span>
        )}
      </div>

      {showAdvanced && (
        <div style={{ background: "var(--panel-2)", borderRadius: 8, padding: "4px 12px 8px" }}>
          <SettingsRow label={zh ? "超时（秒）" : "Timeout (s)"}>
            <input
              type="number"
              min={5}
              max={120}
              value={service.timeout}
              onChange={(e) => onChange({ timeout: Number((e.target as HTMLInputElement).value) || 30 })}
              style={narrowStyle}
            />
          </SettingsRow>
          <SettingsRow label={zh ? "重试次数" : "Retries"}>
            <input
              type="number"
              min={0}
              max={5}
              value={service.retry}
              onChange={(e) => onChange({ retry: Number((e.target as HTMLInputElement).value) || 0 })}
              style={narrowStyle}
            />
          </SettingsRow>
          <SettingsRow label="Temperature" hint="0.0 - 2.0">
            <input
              type="number"
              min={0}
              max={2}
              step={0.1}
              value={service.temperature}
              onChange={(e) => onChange({ temperature: Number((e.target as HTMLInputElement).value) })}
              style={narrowStyle}
            />
          </SettingsRow>
          <SettingsRow label="Max Tokens">
            <input
              type="number"
              min={16}
              max={8192}
              value={service.maxTokens}
              onChange={(e) => onChange({ maxTokens: Number((e.target as HTMLInputElement).value) || 512 })}
              style={narrowStyle}
            />
          </SettingsRow>
          <SettingsRow label={zh ? "并发上限" : "Concurrency"} hint={zh ? "同时进行的请求数" : "Max parallel requests"}>
            <input
              type="number"
              min={1}
              max={10}
              value={service.fetchLimit}
              onChange={(e) => onChange({ fetchLimit: Number((e.target as HTMLInputElement).value) || 1 })}
              style={narrowStyle}
            />
          </SettingsRow>
          <SettingsRow label={zh ? "请求间隔 (ms)" : "Interval (ms)"} hint={zh ? "同一服务两次请求的最小间隔" : "Min interval between requests"}>
            <input
              type="number"
              min={0}
              max={10000}
              step={100}
              value={service.fetchInterval}
              onChange={(e) => onChange({ fetchInterval: Number((e.target as HTMLInputElement).value) || 0 })}
              style={narrowStyle}
            />
          </SettingsRow>
          <SettingsRow label={zh ? "模型列表 URL" : "Model list URL"} hint={zh ? "留空则隐藏拉取按钮" : "Empty to disable fetch"}>
            <input
              type="text"
              value={service.modelListUrl}
              onChange={(e) => onChange({ modelListUrl: (e.target as HTMLInputElement).value })}
              style={inputStyle}
            />
          </SettingsRow>
          <SettingsRow label="Custom Header" hint={zh ? "JSON，合并进请求头" : "JSON merged into headers"}>
            <textarea
              rows={2}
              value={service.customHeader}
              placeholder='{"X-Custom": "v"}'
              onChange={(e) => onChange({ customHeader: (e.target as HTMLTextAreaElement).value })}
              style={{ width: 240, fontFamily: "monospace", fontSize: 11, resize: "vertical" }}
            />
          </SettingsRow>
          <SettingsRow label="Custom Body" hint={zh ? "JSON，合并进请求体" : "JSON merged into body"}>
            <textarea
              rows={2}
              value={service.customBody}
              placeholder='{"enable_thinking": false}'
              onChange={(e) => onChange({ customBody: (e.target as HTMLTextAreaElement).value })}
              style={{ width: 240, fontFamily: "monospace", fontSize: 11, resize: "vertical" }}
            />
          </SettingsRow>
        </div>
      )}
    </div>
  );
}

function ServiceCard({ service, zh }: { service: VisionService; zh: boolean }) {
  const { settings, update } = useSettingsStore();
  const [expanded, setExpanded] = useState(false);
  const isActive = settings.activeVisionServiceId === service.id;

  const patch = (p: Partial<VisionService>) => {
    update({
      visionServices: settings.visionServices.map((s) =>
        s.id === service.id ? { ...s, ...p } : s,
      ),
    });
  };

  const remove = () => {
    const rest = settings.visionServices.filter((s) => s.id !== service.id);
    update({
      visionServices: rest,
      activeVisionServiceId:
        isActive ? (rest[0]?.id ?? "") : settings.activeVisionServiceId,
    });
  };

  const protocolLabel =
    service.protocol === "openai-compat" ? (zh ? "OpenAI 兼容" : "OpenAI-compatible") : service.protocol;

  return (
    <div
      style={{
        border: `1px solid ${isActive ? "var(--accent)" : "var(--border)"}`,
        borderRadius: 8,
        padding: "10px 14px",
        marginBottom: 10,
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
        <label style={{ display: "flex", alignItems: "center", gap: 4, fontSize: 12, cursor: "pointer" }}>
          <input
            type="radio"
            name="active-vision-service"
            checked={isActive}
            onChange={() => update({ activeVisionServiceId: service.id })}
          />
          {zh ? "激活" : "Active"}
        </label>
        <div style={{ flex: 1, minWidth: 0 }}>
          <span style={{ fontSize: 13, fontWeight: 600 }}>{service.name}</span>
          <span style={{ fontSize: 11, color: "var(--muted)", marginLeft: 8 }}>
            {protocolLabel} · {service.model || (zh ? "未设模型" : "no model")}
          </span>
        </div>
        <label style={{ display: "flex", alignItems: "center", gap: 4, fontSize: 12 }}>
          <input
            type="checkbox"
            checked={service.enabled}
            onChange={(e) => patch({ enabled: (e.target as HTMLInputElement).checked })}
          />
          {zh ? "启用" : "On"}
        </label>
        <button type="button" onClick={() => setExpanded(!expanded)} style={{ fontSize: 12 }}>
          {expanded ? (zh ? "收起" : "Collapse") : (zh ? "编辑" : "Edit")}
        </button>
        <button
          type="button"
          onClick={() => {
            if (confirm(zh ? `删除服务「${service.name}」？` : `Delete "${service.name}"?`)) remove();
          }}
          style={{ fontSize: 12, color: "var(--danger)" }}
        >
          {zh ? "删除" : "Delete"}
        </button>
      </div>
      {expanded && <ServiceEditor service={service} zh={zh} onChange={patch} />}
    </div>
  );
}

export function VisionServicesCard() {
  const { settings, update } = useSettingsStore();
  const zh = settings.lang === "zh";
  const [presetId, setPresetId] = useState(VISION_PRESETS[0].id);

  const addService = () => {
    const preset = VISION_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    const svc = createServiceFromPreset(preset, genId());
    update({
      visionServices: [...settings.visionServices, svc],
      // 第一个服务自动激活
      activeVisionServiceId: settings.activeVisionServiceId || svc.id,
    });
  };

  return (
    <SettingsCard
      title={zh ? "视觉推理服务" : "Vision Inference Services"}
      actions={
        <span style={{ display: "inline-flex", gap: 6, alignItems: "center" }}>
          <Select
            value={presetId}
            options={VISION_PRESETS.map((p) => ({ value: p.id, label: p.label }))}
            onChange={setPresetId}
          />
          <button type="button" onClick={addService}>
            {zh ? "添加服务" : "Add"}
          </button>
        </span>
      }
    >
      <div style={{ fontSize: 12, color: "var(--muted)", marginBottom: 10 }}>
        {zh
          ? "用于 reCAPTCHA/hCaptcha 网格分类与点选。云端 API（阿里百炼/硅基流动等）与本地网络自建服务（vLLM/Ollama）一视同仁；多 Key 轮询，多实例自由切换。"
          : "For reCAPTCHA/hCaptcha grids and click-select. OpenAI-compatible (incl. local Ollama/vLLM), Gemini and Claude protocols; multi-key rotation, multiple instances."}
      </div>
      {!settings.visionServices.some((svc) => svc.id === settings.activeVisionServiceId && svc.enabled) && (
        <div
          style={{
            marginBottom: 10,
            padding: "8px 12px",
            borderRadius: 6,
            background: "color-mix(in srgb, var(--warning) 10%, transparent)",
            border: "1px solid color-mix(in srgb, var(--warning) 40%, transparent)",
            fontSize: 12,
            lineHeight: 1.7,
          }}
        >
          {zh
            ? "还未配置可用的推理服务：右上角选预设添加 → 展开编辑填 URL/Key/模型 → 测试连接 → 启用并激活。"
            : "No active service yet: add a preset above, edit URL/key/model, test connection, then enable and activate it."}
        </div>
      )}
      {settings.visionServices.length === 0 ? (
        <div style={{ color: "var(--muted)", fontSize: 13 }}>
          {zh ? "尚无服务，从右上角选择预设添加" : "No services yet — pick a preset above"}
        </div>
      ) : (
        settings.visionServices.map((svc) => <ServiceCard key={svc.id} service={svc} zh={zh} />)
      )}
    </SettingsCard>
  );
}
