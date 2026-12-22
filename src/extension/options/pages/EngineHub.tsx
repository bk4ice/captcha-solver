import { useEffect, useState } from "react";
import { useSettingsStore } from "../store";
import { SettingsCard, SettingsRow, Select } from "../components";
import { CATALOG } from "@core/model-catalog";
import {
  ModelDownloader,
  isModelDownloaded,
  removeModel,
} from "@core/model-downloader";
import type { ModelDownloadState } from "@core/types";
import { VisionServicesCard } from "./VisionServices";

function fmtBytes(n: number): string {
  if (n >= 1024 * 1024) return `${(n / 1024 / 1024).toFixed(1)}MB`;
  return `${(n / 1024).toFixed(0)}KB`;
}

function ModelCard({ modelId }: { modelId: string }) {
  const manifest = CATALOG.find((m) => m.id === modelId)!;
  const [state, setState] = useState<ModelDownloadState | null>(null);
  const [installed, setInstalled] = useState<boolean | null>(null);
  const { settings } = useSettingsStore();
  const zh = settings.lang === "zh";

  // OPFS 同 origin 共享：options 页直接下载，offscreen 推理时读取同一份文件
  const [downloader] = useState(
    () => new ModelDownloader({ onState: (s) => setState({ ...s }) }),
  );

  useEffect(() => {
    isModelDownloaded(manifest)
      .then(setInstalled)
      .catch(() => setInstalled(false));
  }, [manifest, state?.status]);

  const [error, setError] = useState<string | null>(null);

  const send = (action: "start" | "pause" | "resume" | "cancel") => {
    setError(null);
    (async () => {
      switch (action) {
        case "start":
        case "resume":
          await downloader.download(manifest, settings.sourceOrder);
          break;
        case "pause":
          downloader.pause(modelId);
          break;
        case "cancel":
          await downloader.cancel(modelId);
          await removeModel(modelId).catch(() => {});
          setInstalled(false);
          setState(null);
          break;
      }
    })().catch((e) => {
      setError(e instanceof Error ? e.message : String(e));
    });
  };

  const status =
    state?.status === "downloading"
      ? `${Math.round(state.progress * 100)}%`
      : state?.status === "paused"
        ? zh ? "已暂停" : "paused"
        : state?.status === "error"
          ? `error: ${state.error}`
          : installed === true
            ? zh ? "已安装" : "installed"
            : installed === null
              ? "…"
              : zh ? "未安装" : "not installed";

  return (
    <div
      style={{
        border: "1px solid var(--border)",
        borderRadius: 8,
        padding: "10px 14px",
        marginBottom: 10,
        display: "flex",
        justifyContent: "space-between",
        alignItems: "center",
        gap: 12,
      }}
    >
      <div style={{ minWidth: 0 }}>
        <div style={{ fontSize: 13, fontWeight: 600 }}>{manifest.name}</div>
        <div style={{ fontSize: 12, color: "var(--muted)" }}>
          {manifest.task} · {fmtBytes(manifest.files.reduce((s, f) => s + f.size, 0))} ·{" "}
          {status}
          {manifest.optIn ? " · opt-in" : ""}
          {error ? <span style={{ color: "var(--danger)" }}> · {error}</span> : null}
        </div>
      </div>
      <div style={{ display: "flex", gap: 6, flexShrink: 0 }}>
        {state?.status === "downloading" ? (
          <button onClick={() => send("pause")}>{zh ? "暂停" : "Pause"}</button>
        ) : state?.status === "paused" ? (
          <button onClick={() => send("resume")}>{zh ? "继续" : "Resume"}</button>
        ) : (
          <button onClick={() => send("start")}>{zh ? "下载" : "Download"}</button>
        )}
        <button onClick={() => send("cancel")}>{zh ? "删除" : "Remove"}</button>
      </div>
    </div>
  );
}

export function EngineHubPage() {
  const { settings, update } = useSettingsStore();
  const zh = settings.lang === "zh";
  const [storage, setStorage] = useState<{ usage: number; quota: number } | null>(null);

  const models = CATALOG;

  useEffect(() => {
    const storage = chrome.storage as unknown as {
      estimate?: () => Promise<{ usage?: number; quota?: number }>;
    };
    if (storage.estimate) {
      storage.estimate().then((est) =>
        setStorage({ usage: est.usage ?? 0, quota: est.quota ?? 0 }),
      );
    }
  }, []);

  return (
    <div>
      <SettingsCard
        title={zh ? "模型中心" : "Model Hub"}
        actions={
          <span style={{ fontSize: 12, color: "var(--muted)" }}>
            {storage
              ? `${fmtBytes(storage.usage)} / ${fmtBytes(storage.quota)}`
              : "…"}
          </span>
        }
      >
        <div style={{ display: "flex", gap: 8, marginBottom: 12 }}>
          <Select
            value={settings.sourceOrder[0]}
            options={[
              { value: "ghproxy", label: "GH 代理 (gh-proxy)" },
              { value: "ghfast", label: "GH 代理 (ghfast)" },
              { value: "github", label: "GitHub" },
              { value: "hf-mirror", label: "HF 镜像" },
              { value: "huggingface", label: "HuggingFace" },
              { value: "modelscope", label: "魔搭 ModelScope" },
            ]}
            onChange={(v) =>
              update({
                sourceOrder: [v, ...settings.sourceOrder.filter((s) => s !== v)],
              })
            }
          />
        </div>
        {models.length === 0 ? (
          <div style={{ color: "var(--muted)", fontSize: 13 }}>
            {zh ? "暂无可下载模型" : "No downloadable models"}
          </div>
        ) : (
          models.map((m) => <ModelCard key={m.id} modelId={m.id} />)
        )}
      </SettingsCard>

      <SettingsCard title={zh ? "OCR 引擎" : "OCR Engine"}>
        <SettingsRow label={zh ? "主引擎" : "Active engine"}>
          <Select
            value={settings.engines.ocr.active}
            options={CATALOG.filter((m) => m.task === "ocr").map((m) => ({
              value: m.id,
              label: m.name,
            }))}
            onChange={(v) =>
              update({ engines: { ...settings.engines, ocr: { ...settings.engines.ocr, active: v } } })
            }
          />
        </SettingsRow>
        <SettingsRow label={zh ? "计算后端" : "Backend"}>
          <Select
            value={settings.engines.ocr.backend}
            options={[
              { value: "wasm", label: "WASM" },
              { value: "webgpu", label: "WebGPU" },
            ]}
            onChange={(v) =>
              update({
                engines: {
                  ...settings.engines,
                  ocr: { ...settings.engines.ocr, backend: v },
                },
              })
            }
          />
        </SettingsRow>
      </SettingsCard>

      <VisionServicesCard />

    </div>
  );
}
