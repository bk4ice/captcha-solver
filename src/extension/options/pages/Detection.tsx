import { useSettingsStore } from "../store";
import {
  KeywordChips,
  NumberInput,
  SettingsCard,
  SettingsRow,
  Toggle,
} from "../components";

export function DetectionPage() {
  const { settings, update } = useSettingsStore();
  const zh = settings.lang === "zh";

  const setKw = (key: keyof typeof settings.keywords) => (kws: string[]) =>
    update({ keywords: { ...settings.keywords, [key]: kws } });

  return (
    <div>
      <SettingsCard title={zh ? "扫描设置" : "Scan Settings"}>
        <SettingsRow label={zh ? "扫描间隔 (ms)" : "Scan interval (ms)"}>
          <NumberInput
            value={settings.scanIntervalMs}
            min={500}
            max={10000}
            step={100}
            onChange={(v) => update({ scanIntervalMs: v })}
          />
        </SettingsRow>
        <SettingsRow
          label={zh ? "深度扫描" : "Deep scan"}
          hint={zh ? "注入所有子 iframe" : "Inject into all iframes"}
        >
          <Toggle
            checked={settings.deepScan}
            onChange={(v) => update({ deepScan: v })}
          />
        </SettingsRow>
        <SettingsRow label={zh ? "最小尺寸 (px)" : "Min size (px)"}>
          <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
            <NumberInput
              value={settings.minSize.w}
              min={10}
              onChange={(v) => update({ minSize: { ...settings.minSize, w: v } })}
            />
            <span>×</span>
            <NumberInput
              value={settings.minSize.h}
              min={10}
              onChange={(v) => update({ minSize: { ...settings.minSize, h: v } })}
            />
          </div>
        </SettingsRow>
        <SettingsRow label={zh ? "最大尺寸 (px)" : "Max size (px)"}>
          <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
            <NumberInput
              value={settings.maxSize.w}
              min={50}
              onChange={(v) => update({ maxSize: { ...settings.maxSize, w: v } })}
            />
            <span>×</span>
            <NumberInput
              value={settings.maxSize.h}
              min={20}
              onChange={(v) => update({ maxSize: { ...settings.maxSize, h: v } })}
            />
          </div>
        </SettingsRow>
      </SettingsCard>

      <SettingsCard title={zh ? "关键词" : "Keywords"}>
        <SettingsRow label={zh ? "验证码关键词" : "Captcha keywords"} vertical>
          <KeywordChips
            keywords={settings.keywords.captcha}
            onChange={setKw("captcha")}
          />
        </SettingsRow>
        <SettingsRow label={zh ? "输入框关键词" : "Input keywords"} vertical>
          <KeywordChips
            keywords={settings.keywords.input}
            onChange={setKw("input")}
          />
        </SettingsRow>
        <SettingsRow label={zh ? "滑块关键词" : "Slider keywords"} vertical>
          <KeywordChips
            keywords={settings.keywords.slider}
            onChange={setKw("slider")}
          />
        </SettingsRow>
        <SettingsRow label={zh ? "点选关键词" : "Click-select keywords"} vertical>
          <KeywordChips
            keywords={settings.keywords.clickSelect}
            onChange={setKw("clickSelect")}
          />
        </SettingsRow>
        <SettingsRow label={zh ? "排除模式" : "Exclude patterns"} vertical>
          <KeywordChips
            keywords={settings.keywords.exclude}
            onChange={setKw("exclude")}
          />
        </SettingsRow>
      </SettingsCard>

      <SettingsCard title={zh ? "站点黑名单" : "Site Blacklist"}>
        <KeywordChips
          keywords={settings.siteBlacklist}
          onChange={(kws) => update({ siteBlacklist: kws })}
        />
      </SettingsCard>
    </div>
  );
}
