import { useSettingsStore } from "../store";
import { SettingsCard, SettingsRow, Select, Toggle } from "../components";

export function OverviewPage() {
  const { settings, update, reset, exportJson, importJson } = useSettingsStore();
  const zh = settings.lang === "zh";

  const download = () => {
    const blob = new Blob([exportJson()], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "captcha-solver-settings.json";
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div>
      <SettingsCard
        title={zh ? "全局设置" : "Global Settings"}
        actions={
          <div style={{ display: "flex", gap: 8 }}>
            <button onClick={download}>{zh ? "导出" : "Export"}</button>
            <button
              onClick={() => {
                const text = prompt(zh ? "粘贴设置 JSON" : "Paste settings JSON");
                if (text) importJson(text).catch((e) => alert(String(e)));
              }}
            >
              {zh ? "导入" : "Import"}
            </button>
            <button
              onClick={() => {
                if (confirm(zh ? "重置所有设置？" : "Reset all settings?")) void reset();
              }}
            >
              {zh ? "重置" : "Reset"}
            </button>
          </div>
        }
      >
        <SettingsRow label={zh ? "自动检测" : "Auto detect"}>
          <Toggle
            checked={settings.autoDetect}
            onChange={(v) => update({ autoDetect: v })}
          />
        </SettingsRow>
        <SettingsRow label={zh ? "自动填写" : "Auto fill"}>
          <Toggle
            checked={settings.autoFill}
            onChange={(v) => update({ autoFill: v })}
          />
        </SettingsRow>
        <SettingsRow label={zh ? "填写模式" : "Fill mode"}>
          <Select
            value={settings.fillMode}
            options={[
              { value: "typewriter", label: "typewriter" },
              { value: "instant", label: "instant" },
            ]}
            onChange={(v) => update({ fillMode: v })}
          />
        </SettingsRow>
        <SettingsRow label={zh ? "保留焦点" : "Preserve focus"}>
          <Toggle
            checked={settings.preserveFocus}
            onChange={(v) => update({ preserveFocus: v })}
          />
        </SettingsRow>
        <SettingsRow label={zh ? "语言" : "Language"}>
          <Select
            value={settings.lang}
            options={[
              { value: "zh", label: "中文" },
              { value: "en", label: "English" },
            ]}
            onChange={(v) => update({ lang: v })}
          />
        </SettingsRow>
      </SettingsCard>
    </div>
  );
}
