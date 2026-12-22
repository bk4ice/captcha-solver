import { useEffect, useState } from "react";
import { useSettingsStore } from "../store";
import { SettingsCard, SettingsRow, Select, Toggle } from "../components";
import type { SiteStat } from "@core/types";

const STATS_KEY = "captcha_solver_stats_v1";

export function StatsPage() {
  const { settings, update } = useSettingsStore();
  const zh = settings.lang === "zh";
  const [stats, setStats] = useState<Record<string, SiteStat> | null>(null);

  useEffect(() => {
    chrome.storage.local.get(STATS_KEY).then((obj) => {
      setStats((obj[STATS_KEY] as Record<string, SiteStat>) ?? {});
    });
  }, []);

  const rows = stats ? Object.values(stats) : [];

  return (
    <div>
      <SettingsCard
        title={zh ? "识别统计" : "Recognition Stats"}
        actions={
          <button
            onClick={() => {
              chrome.storage.local.remove(STATS_KEY).then(() => setStats({}));
            }}
          >
            {zh ? "清除统计" : "Clear"}
          </button>
        }
      >
        {rows.length === 0 ? (
          <div style={{ color: "var(--muted)", fontSize: 13 }}>
            {zh ? "暂无数据" : "No data yet"}
          </div>
        ) : (
          <table style={{ width: "100%", fontSize: 13, borderCollapse: "collapse" }}>
            <thead>
              <tr style={{ textAlign: "left", color: "var(--muted)" }}>
                <th style={{ padding: "6px 8px" }}>{zh ? "站点" : "Site"}</th>
                <th style={{ padding: "6px 8px" }}>{zh ? "类型" : "Type"}</th>
                <th style={{ padding: "6px 8px" }}>{zh ? "成功" : "Success"}</th>
                <th style={{ padding: "6px 8px" }}>{zh ? "失败" : "Failure"}</th>
                <th style={{ padding: "6px 8px" }}>{zh ? "平均耗时" : "Avg"}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((s) => (
                <tr key={`${s.host}|${s.captchaType}`}>
                  <td style={{ padding: "6px 8px" }}>{s.host}</td>
                  <td style={{ padding: "6px 8px" }}>{s.captchaType}</td>
                  <td style={{ padding: "6px 8px" }}>{s.success}</td>
                  <td style={{ padding: "6px 8px" }}>{s.failure}</td>
                  <td style={{ padding: "6px 8px" }}>
                    {s.success + s.failure > 0
                      ? `${Math.round(s.totalElapsedMs / (s.success + s.failure))}ms`
                      : "-"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </SettingsCard>

      <SettingsCard title={zh ? "诊断与调试" : "Diagnostics"}>
        <SettingsRow
          label={zh ? "日志级别" : "Log level"}
          hint={
            zh
              ? "info 为发布态：静默运行。debug/verbose 开启后：页面控制台输出日志，popup 出现「复制诊断日志」入口（需刷新页面生效）"
              : "info is production-silent. debug/verbose enables console output and the popup diagnostics entry (page refresh required)"
          }
        >
          <Select
            value={settings.debug.logLevel}
            options={[
              { value: "info", label: "info" },
              { value: "debug", label: "debug" },
              { value: "verbose", label: "verbose" },
            ]}
            onChange={(v) =>
              update({
                debug: { ...settings.debug, logLevel: v as "info" | "debug" | "verbose" },
              })
            }
          />
        </SettingsRow>
        <SettingsRow
          label={zh ? "调试覆盖层" : "Debug overlay"}
          hint={zh ? "显示检测框/轨迹" : "Show detection boxes / trajectories"}
        >
          <Toggle
            checked={settings.debug.overlay}
            onChange={(v) => update({ debug: { ...settings.debug, overlay: v } })}
          />
        </SettingsRow>
      </SettingsCard>
    </div>
  );
}
