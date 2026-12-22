import { useState } from "react";
import { useSettingsStore } from "../store";
import { SettingsCard, SettingsRow, Select } from "../components";

/** 站点规则：按 host 覆盖求解行为 + 自定义选择器 */
export function SiteRulesPage() {
  const { settings, update } = useSettingsStore();
  const zh = settings.lang === "zh";
  const [newHost, setNewHost] = useState("");
  const [expanded, setExpanded] = useState<string | null>(null);

  const rules = settings.siteRules ?? {};
  const hosts = Object.keys(rules).sort();

  const setRule = (host: string, patch: Partial<(typeof rules)[string]>) => {
    update({
      siteRules: {
        ...rules,
        [host]: { ...rules[host], mode: rules[host]?.mode ?? "auto", ...patch },
      },
    });
  };

  const removeRule = (host: string) => {
    const next = { ...rules };
    delete next[host];
    update({ siteRules: next });
  };

  const addRule = () => {
    const host = newHost.trim().toLowerCase();
    if (!host || rules[host]) return;
    setRule(host, { mode: "auto" });
    setNewHost("");
    setExpanded(host);
  };

  return (
    <div>
      <SettingsCard title={zh ? "站点规则" : "Site Rules"}>
        <div style={{ fontSize: 12, color: "var(--muted)", marginBottom: 8 }}>
          {zh
            ? "按站点覆盖行为：禁用自动求解，或指定自定义的验证码图片/输入框选择器。"
            : "Per-site overrides: disable solving or set custom selectors."}
        </div>

        <div style={{ display: "flex", gap: 8, marginBottom: 12 }}>
          <input
            type="text"
            value={newHost}
            placeholder="example.com"
            onChange={(e) => setNewHost((e.target as HTMLInputElement).value)}
            onKeyDown={(e) => e.key === "Enter" && addRule()}
            style={{ width: 220 }}
          />
          <button onClick={addRule}>{zh ? "添加" : "Add"}</button>
        </div>

        {hosts.length === 0 ? (
          <div style={{ color: "var(--muted)", fontSize: 13 }}>
            {zh ? "暂无规则。添加一个站点开始。" : "No rules yet."}
          </div>
        ) : (
          hosts.map((host) => {
            const rule = rules[host];
            const open = expanded === host;
            return (
              <div
                key={host}
                style={{
                  border: "1px solid var(--border)",
                  borderRadius: 6,
                  padding: "8px 12px",
                  marginBottom: 8,
                }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <span style={{ fontFamily: "monospace", flex: 1 }}>{host}</span>
                  <Select
                    value={rule.mode}
                    options={[
                      { value: "auto", label: zh ? "自动" : "Auto" },
                      { value: "manual", label: zh ? "仅手动" : "Manual" },
                      { value: "disabled", label: zh ? "禁用" : "Disabled" },
                    ]}
                    onChange={(v) => setRule(host, { mode: v })}
                  />
                  <button onClick={() => setExpanded(open ? null : host)}>
                    {open ? "▲" : "▼"}
                  </button>
                  <button onClick={() => removeRule(host)}>{zh ? "删除" : "✕"}</button>
                </div>
                {open && (
                  <div style={{ marginTop: 8 }}>
                    <SettingsRow label={zh ? "图片选择器" : "Image selector"}>
                      <input
                        type="text"
                        value={rule.imageSelector ?? ""}
                        placeholder="#captchaImg"
                        onChange={(e) =>
                          setRule(host, {
                            imageSelector: (e.target as HTMLInputElement).value || undefined,
                          })
                        }
                        style={{ width: 220, fontFamily: "monospace" }}
                      />
                    </SettingsRow>
                    <SettingsRow label={zh ? "输入框选择器" : "Input selector"}>
                      <input
                        type="text"
                        value={rule.inputSelector ?? ""}
                        placeholder="#captcha"
                        onChange={(e) =>
                          setRule(host, {
                            inputSelector: (e.target as HTMLInputElement).value || undefined,
                          })
                        }
                        style={{ width: 220, fontFamily: "monospace" }}
                      />
                    </SettingsRow>
                  </div>
                )}
              </div>
            );
          })
        )}
      </SettingsCard>
    </div>
  );
}
