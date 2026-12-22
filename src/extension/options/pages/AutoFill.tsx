import { useSettingsStore } from "../store";
import { NumberInput, SettingsCard, SettingsRow, Toggle } from "../components";

export function AutoFillPage() {
  const { settings, update } = useSettingsStore();
  const zh = settings.lang === "zh";

  return (
    <div>
      <SettingsCard title={zh ? "填写设置" : "Fill Settings"}>
        <SettingsRow label={zh ? "typewriter 间隔 (ms)" : "Typewriter interval (ms)"}>
          <NumberInput
            value={settings.typewriterIntervalMs}
            min={30}
            max={500}
            step={10}
            onChange={(v) => update({ typewriterIntervalMs: v })}
          />
        </SettingsRow>
        <SettingsRow label={zh ? "自动提交" : "Auto submit"}>
          <Toggle
            checked={settings.autoSubmit}
            onChange={(v) => update({ autoSubmit: v })}
          />
        </SettingsRow>
      </SettingsCard>

      <SettingsCard title={zh ? "数学验证码" : "Math Captcha"}>
        <SettingsRow label={zh ? "自动计算" : "Auto calculate"}>
          <Toggle
            checked={settings.math.autoCalculate}
            onChange={(v) => update({ math: { ...settings.math, autoCalculate: v } })}
          />
        </SettingsRow>
      </SettingsCard>
    </div>
  );
}
