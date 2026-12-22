// 左侧边栏导航：几何线条图标 + Linear 式激活态（柔和底色，无硬边框）

import { NavLink } from "react-router-dom";

// 14px 线性图标，stroke 随 currentColor——emoji 是平台渲染碎片化的来源
const ICONS: Record<string, string> = {
  overview:
    '<rect x="1.5" y="1.5" width="4.5" height="4.5" rx="1"/><rect x="8" y="1.5" width="4.5" height="4.5" rx="1"/><rect x="1.5" y="8" width="4.5" height="4.5" rx="1"/><rect x="8" y="8" width="4.5" height="4.5" rx="1"/>',
  detection:
    '<circle cx="6" cy="6" r="4.2"/><path d="M9.2 9.2L13 13"/>',
  engines:
    '<path d="M7.8 1.5L3.5 8h3l-.8 4.5L10 6.5H7l.8-5z"/>',
  autofill:
    '<path d="M9.5 2.5l2 2L5 11H3v-2l6.5-6.5z"/><path d="M8.5 4l1.5 1.5"/>',
  interactive:
    '<rect x="1.5" y="4" width="11" height="6" rx="3"/><circle cx="9" cy="7" r="2"/>',
  siteRules:
    '<circle cx="7" cy="7" r="5.5"/><path d="M1.5 7h11M7 1.5c-3.5 3.5-3.5 7.5 0 11 3.5-3.5 3.5-7.5 0-11z"/>',
  stats:
    '<path d="M2.5 12.5v-4M5.5 12.5v-7M8.5 12.5v-5M11.5 12.5v-9"/>',
  about:
    '<circle cx="7" cy="7" r="5.5"/><path d="M7 6v3.5M7 4.2v.3"/>',
};

function Icon({ d }: { d: string }) {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 14 14"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.3"
      strokeLinecap="round"
      strokeLinejoin="round"
      style={{ flexShrink: 0, opacity: 0.85 }}
      dangerouslySetInnerHTML={{ __html: d }}
    />
  );
}

const NAV = [
  { to: "/", icon: "overview", key: "nav.overview" },
  { to: "/detection", icon: "detection", key: "nav.detection" },
  { to: "/engines", icon: "engines", key: "nav.engines" },
  { to: "/autofill", icon: "autofill", key: "nav.autofill" },
  { to: "/interactive", icon: "interactive", key: "nav.interactive" },
  { to: "/site-rules", icon: "siteRules", key: "nav.siteRules" },
  { to: "/stats", icon: "stats", key: "nav.stats" },
  { to: "/about", icon: "about", key: "nav.about" },
];

export function Navigator({ lang }: { lang: "zh" | "en" }) {
  const labels: Record<string, string> = {
    "nav.overview": lang === "zh" ? "总览" : "Overview",
    "nav.detection": lang === "zh" ? "检测" : "Detection",
    "nav.engines": lang === "zh" ? "识别引擎" : "Engines",
    "nav.autofill": lang === "zh" ? "填写" : "Auto-Fill",
    "nav.interactive": lang === "zh" ? "类型开关" : "Type Toggles",
    "nav.siteRules": lang === "zh" ? "站点规则" : "Site Rules",
    "nav.stats": lang === "zh" ? "统计与诊断" : "Stats",
    "nav.about": lang === "zh" ? "关于" : "About",
  };
  return (
    <nav
      style={{
        width: 196,
        flexShrink: 0,
        borderRight: "1px solid var(--border)",
        background: "var(--panel)",
        minHeight: "100vh",
        padding: "14px 10px",
        position: "sticky",
        top: 0,
        alignSelf: "flex-start",
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 8,
          padding: "2px 8px 14px",
          marginBottom: 6,
          borderBottom: "1px solid var(--border)",
        }}
      >
        {/* 品牌标记：实心方块 + 内嵌闪电，无渐变 */}
        <span
          style={{
            width: 20,
            height: 20,
            borderRadius: 5,
            background: "var(--accent)",
            display: "inline-flex",
            alignItems: "center",
            justifyContent: "center",
            flexShrink: 0,
          }}
        >
          <svg width="11" height="11" viewBox="0 0 14 14" fill="#fff">
            <path d="M7.8 1.5L3.5 8h3l-.8 4.5L10 6.5H7l.8-5z" />
          </svg>
        </span>
        <span style={{ fontWeight: 600, fontSize: 13, letterSpacing: "0.01em" }}>
          Captcha Solver
        </span>
      </div>
      {NAV.map((item) => (
        <NavLink
          key={item.to}
          to={item.to}
          end={item.to === "/"}
          style={({ isActive }) => ({
            display: "flex",
            alignItems: "center",
            gap: 8,
            padding: "5px 8px",
            marginBottom: 1,
            borderRadius: 5,
            fontSize: 13,
            fontWeight: isActive ? 500 : 400,
            textDecoration: "none",
            color: isActive ? "var(--accent-strong)" : "var(--text-2)",
            background: isActive ? "var(--accent-soft)" : "transparent",
          })}
        >
          <Icon d={ICONS[item.icon]} />
          {labels[item.key]}
        </NavLink>
      ))}
    </nav>
  );
}
