import { useSettingsStore } from "../store";
import { SettingsCard, SettingsRow, Toggle } from "../components";

type CaptchaTypeKey = keyof import("@core/types").Settings["captchaTypes"];

export function InteractivePage() {
  const { settings, update } = useSettingsStore();
  const zh = settings.lang === "zh";

  const setType = (key: CaptchaTypeKey) => (v: boolean) =>
    update({ captchaTypes: { ...settings.captchaTypes, [key]: v } });

  const typeRows: {
    key: CaptchaTypeKey;
    zhLabel: string;
    enLabel: string;
    zhHint: string;
    enHint: string;
  }[] = [
    {
      key: "textOcr",
      zhLabel: "图片文字验证码",
      enLabel: "Image text captcha",
      zhHint: "OCR 识别字符/数学表达式并自动填写",
      enHint: "OCR letters/math and auto-fill the input",
    },
    {
      key: "recaptcha",
      zhLabel: "reCAPTCHA v2",
      enLabel: "reCAPTCHA v2",
      zhHint: "网格图片选择（红绿灯/巴士等），依赖视觉服务",
      enHint: "Grid image selection, needs vision service",
    },
    {
      key: "hcaptcha",
      zhLabel: "hCaptcha",
      enLabel: "hCaptcha",
      zhHint: "网格选择 / 拖拽 / 点位点击，依赖视觉服务",
      enHint: "Grid / drag / point-click, needs vision service",
    },
    {
      key: "clickSelect",
      zhLabel: "中文点选",
      enLabel: "Click-select captcha",
      zhHint: "按顺序点击汉字/图标（如极验点选）",
      enHint: "Click characters/icons in order",
    },
    {
      key: "slider",
      zhLabel: "滑块/旋转拼图",
      enLabel: "Slider/rotation puzzle",
      zhHint: "拖动滑块对齐缺口或旋转图片",
      enHint: "Drag slider to align the gap or rotate image",
    },
  ];

  return (
    <div>
      <SettingsCard
        title={zh ? "验证码类型" : "Captcha types"}
      >
        {typeRows.map((row) => (
          <SettingsRow
            key={row.key}
            label={zh ? row.zhLabel : row.enLabel}
            hint={zh ? row.zhHint : row.enHint}
          >
            <Toggle checked={settings.captchaTypes[row.key]} onChange={setType(row.key)} />
          </SettingsRow>
        ))}
        <div style={{ color: "var(--muted)", fontSize: 12, padding: "6px 4px 0" }}>
          {zh
            ? "修改后即时生效；reCAPTCHA/hCaptcha 如已在运行，禁用需刷新页面。"
            : "Applied immediately; disabling reCAPTCHA/hCaptcha needs a page refresh if already running."}
        </div>
      </SettingsCard>

    </div>
  );
}
