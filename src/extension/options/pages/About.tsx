import { useSettingsStore } from "../store";
import { SettingsCard } from "../components";

export function AboutPage() {
  const { settings } = useSettingsStore();
  const zh = settings.lang === "zh";

  return (
    <div>
      <SettingsCard title={zh ? "关于" : "About"}>
        <p style={{ fontSize: 13, lineHeight: 1.8, margin: 0 }}>
          {zh
            ? "本地优先的验证码自动识别与填写 Chrome 扩展。默认完全离线（ONNX/WASM），隐私、零成本、低延迟。"
            : "A local-first captcha solver Chrome extension. Fully offline by default (ONNX/WASM): private, free, low latency."}
        </p>
        <p style={{ fontSize: 13, color: "var(--muted)", marginTop: 12 }}>
          {zh ? "版本" : "Version"}: {chrome.runtime.getManifest().version}
        </p>
      </SettingsCard>
    </div>
  );
}
