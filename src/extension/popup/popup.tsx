// Popup：快速操作面板（原生 DOM，不引入 React，保持轻量）。

import { loadSettings } from "@shared/storage";
import type { ContentStateResponse } from "@core/types";

const $ = (id: string) => document.getElementById(id)!;

const tabId = await chrome.tabs.query({ active: true, currentWindow: true }).then(
  (tabs) => tabs[0]?.id,
);

// 语言先行：所有 UI 文案统一走 L()
const settings0 = await loadSettings();
const zh = settings0.lang === "zh";
const L = (zhText: string, enText: string) => (zh ? zhText : enText);

// 静态元素翻译（html 默认中文，此处覆盖为当前语言）
document.title = "Captcha Solver";
$("btn-settings").title = L("设置", "Settings");
$("auto-text").textContent = L("自动", "Auto");
$("auto-label").title = L("自动检测并识别页面验证码", "Auto-detect and solve captchas");
$("btn-identify").textContent = L("立即识别", "Solve now");
$("btn-copy-logs").textContent = L("复制诊断日志", "Copy diagnostic logs");
$("btn-copy-logs").title = L("收集本页所有 frame 的诊断日志", "Collect logs from all frames");

// 查询 content script 状态
try {
  const res = (await chrome.tabs.sendMessage(tabId!, {
    type: "get-state",
  })) as ContentStateResponse | undefined;
  if (res) {
    $("detect-dot").classList.toggle("active", res.captchaCount > 0);
    $("detect-status").textContent =
      res.captchaCount > 0
        ? L(`检测到 ${res.captchaCount} 个验证码`, `${res.captchaCount} captcha(s) found`)
        : L("未检测到验证码", "No captcha found");
  } else {
    $("detect-status").textContent = L("页面未注入（刷新后生效）", "Not injected (refresh page)");
  }
} catch {
  $("detect-status").textContent = L("页面未注入（刷新后生效）", "Not injected (refresh page)");
}

$("btn-settings").addEventListener("click", () => {
  void chrome.runtime.openOptionsPage();
});

$("btn-identify").addEventListener("click", async () => {
  $("status").textContent = L("识别中…", "Solving…");
  if (tabId === undefined) {
    $("status").textContent = L("无活动标签页", "No active tab");
    return;
  }
  try {
    // 逐 frame 发送，避免无验证码的 frame 抢先响应盖过真正有验证码的 frame
    const frames = await chrome.webNavigation.getAllFrames({ tabId });
    type SolveRes = { ok: boolean; text?: string; error?: string } | undefined;
    const results = await Promise.all(
      (frames ?? []).map((f) =>
        chrome.tabs
          .sendMessage(tabId, { type: "manual-solve" }, { frameId: f.frameId })
          .then((r) => r as SolveRes)
          .catch(() => undefined),
      ),
    );
    const ok = results.find((r) => r?.ok);
    if (ok) {
      $("status").textContent = L(`结果: ${ok.text ?? ""}`, `Result: ${ok.text ?? ""}`);
    } else {
      const errs = results.map((r) => r?.error).filter(Boolean);
      $("status").textContent = zh ? `失败: ${errs[0] ?? "无验证码"}` : `Failed: ${errs[0] ?? "no captcha"}`;
    }
  } catch {
    $("status").textContent = L("识别失败", "Solve failed");
  }
});

const settings = settings0;
let auto = settings.autoDetect;
const switchEl = $("auto-switch");
const renderSwitch = () => {
  switchEl.classList.toggle("on", auto);
  switchEl.setAttribute("aria-checked", String(auto));
};
renderSwitch();

const toggleAuto = async () => {
  auto = !auto;
  renderSwitch();
  const { saveSettings } = await import("@shared/storage");
  await saveSettings({ ...settings, autoDetect: auto });
};
switchEl.parentElement!.addEventListener("click", toggleAuto);
switchEl.addEventListener("keydown", (e) => {
  if (e.key === " " || e.key === "Enter") {
    e.preventDefault();
    void toggleAuto();
  }
});

// 复制诊断日志：逐 frame 收集环形缓冲（已去重折叠），合并后写剪贴板。
// 仅调试模式（logLevel debug/verbose）可见——发布版界面不出现排障入口
if (settings.debug?.logLevel && settings.debug.logLevel !== "info") {
  $("btn-copy-logs-row").style.display = "block";
}
$("btn-copy-logs").addEventListener("click", async () => {
  if (tabId === undefined) {
    $("status").textContent = L("无活动标签页", "No active tab");
    return;
  }
  try {
    const frames = await chrome.webNavigation.getAllFrames({ tabId });
    type LogsRes = { type: string; logs: string[]; url: string } | undefined;
    const results = await Promise.all(
      (frames ?? []).map((f) =>
        chrome.tabs
          .sendMessage(tabId, { type: "get-logs" }, { frameId: f.frameId })
          .then((r) => r as LogsRes)
          .catch(() => undefined),
      ),
    );
    const sections: string[] = [];
    let total = 0;
    for (const r of results) {
      if (!r?.logs?.length) continue;
      total += r.logs.length;
      const shortUrl = (r.url ?? "").slice(0, 80);
      sections.push(`--- ${shortUrl} ---\n${r.logs.join("\n")}`);
    }
    if (total === 0) {
      $("status").textContent = L("暂无日志（先操作触发识别）", "No logs yet (trigger a solve first)");
      return;
    }
    const header = `captcha-solver 诊断日志 ${new Date().toLocaleString()}`;
    await navigator.clipboard.writeText(`${header}\n${sections.join("\n\n")}`);
    $("status").textContent = L(`已复制 ${total} 条日志`, `Copied ${total} log entries`);
  } catch (e) {
    $("status").textContent = L("收集失败: ", "Collect failed: ") + (e instanceof Error ? e.message : String(e));
  }
});
