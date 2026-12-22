// 共享 UI 组件：视觉收口于此，页面只管结构。
// 设计原则：边框代替阴影、单色 accent、数据用等宽字体。

import type { ReactNode } from "react";
import { useSettingsStore } from "./store";

export function SettingsCard({
  title,
  children,
  actions,
}: {
  title: string;
  children: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <section
      style={{
        background: "var(--panel)",
        border: "1px solid var(--border)",
        borderRadius: 8,
        padding: "14px 18px 16px",
        marginBottom: 14,
      }}
    >
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          marginBottom: 10,
          gap: 12,
        }}
      >
        <h2
          style={{
            margin: 0,
            fontSize: 13,
            fontWeight: 600,
            letterSpacing: "0.01em",
          }}
        >
          {title}
        </h2>
        {actions}
      </div>
      {children}
    </section>
  );
}

export function SettingsRow({
  label,
  hint,
  children,
  vertical,
}: {
  label: string;
  hint?: string;
  children: ReactNode;
  /** 宽内容（关键词列表等）用纵向布局：标签在上，内容全宽在下，
      否则单行 flex 的 space-between 会把长内容顶出卡片 */
  vertical?: boolean;
}) {
  return (
    <div
      style={{
        display: "flex",
        flexDirection: vertical ? "column" : "row",
        justifyContent: "space-between",
        alignItems: vertical ? "stretch" : "center",
        gap: vertical ? 6 : 16,
        padding: "8px 0",
        borderBottom: "1px solid var(--border)",
      }}
    >
      <div style={{ minWidth: 0 }}>
        <div style={{ fontSize: 13, color: "var(--text)" }}>{label}</div>
        {hint && (
          <div style={{ fontSize: 12, color: "var(--muted)", marginTop: 2 }}>
            {hint}
          </div>
        )}
      </div>
      <div style={vertical ? { minWidth: 0 } : { flexShrink: 0 }}>{children}</div>
    </div>
  );
}

export function Toggle({
  checked,
  onChange,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <button
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      style={{
        width: 34,
        height: 20,
        borderRadius: 10,
        border: "none",
        padding: 0,
        background: checked ? "var(--accent)" : "var(--border-strong)",
        position: "relative",
        cursor: "pointer",
        transition: "background 0.15s",
        flexShrink: 0,
      }}
    >
      <span
        style={{
          position: "absolute",
          top: 2,
          left: checked ? 16 : 2,
          width: 16,
          height: 16,
          borderRadius: "50%",
          background: "#fff",
          transition: "left 0.15s",
          boxShadow: "0 1px 2px rgba(0,0,0,0.2)",
        }}
      />
    </button>
  );
}

// 自定义 chevron 的 select：原生箭头是各平台样式泄漏的重灾区
export function Select<T extends string>({
  value,
  options,
  onChange,
}: {
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
}) {
  return (
    <span style={{ position: "relative", display: "inline-flex", alignItems: "center" }}>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value as T)}
        style={{
          appearance: "none",
          WebkitAppearance: "none",
          height: 28,
          padding: "0 24px 0 10px",
          borderRadius: "var(--radius)",
          border: "1px solid var(--border)",
          background: "var(--panel)",
          color: "var(--text)",
          fontSize: 13,
          fontFamily: "inherit",
          cursor: "pointer",
        }}
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
      <svg
        width="10"
        height="6"
        viewBox="0 0 10 6"
        style={{ position: "absolute", right: 9, pointerEvents: "none", color: "var(--muted)" }}
      >
        <path d="M1 1l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
      </svg>
    </span>
  );
}

export function NumberInput({
  value,
  min,
  max,
  step,
  onChange,
}: {
  value: number;
  min?: number;
  max?: number;
  step?: number;
  onChange: (v: number) => void;
}) {
  return (
    <input
      type="number"
      value={value}
      min={min}
      max={max}
      step={step}
      onChange={(e) => {
        const v = Number(e.target.value);
        if (!Number.isNaN(v)) onChange(v);
      }}
      style={{
        width: 90,
        fontVariantNumeric: "tabular-nums",
      }}
    />
  );
}

export function KeywordChips({
  keywords,
  onChange,
}: {
  keywords: string[];
  onChange: (kws: string[]) => void;
}) {
  const zh = useSettingsStore((st) => st.settings.lang) === "zh";
  return (
    <div style={{ display: "flex", flexWrap: "wrap", gap: 6, alignItems: "center" }}>
      {keywords.map((k) => (
        <span
          key={k}
          style={{
            background: "var(--panel-2)",
            border: "1px solid var(--border)",
            borderRadius: 4,
            padding: "1px 8px",
            fontSize: 12,
            fontFamily: "var(--mono)",
            display: "inline-flex",
            alignItems: "center",
            gap: 6,
          }}
        >
          {k}
          <a
            href="#"
            onClick={(e) => {
              e.preventDefault();
              onChange(keywords.filter((x) => x !== k));
            }}
            style={{ color: "var(--muted)", lineHeight: 1 }}
          >
            ×
          </a>
        </span>
      ))}
      <input
        placeholder={zh ? "+ 添加" : "+ Add"}
        style={{
          width: 80,
          padding: "2px 8px",
          fontSize: 12,
          borderRadius: 4,
          border: "1px dashed var(--border-strong)",
          background: "transparent",
          color: "var(--text)",
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            const v = (e.target as HTMLInputElement).value.trim();
            if (v && !keywords.includes(v)) onChange([...keywords, v]);
            (e.target as HTMLInputElement).value = "";
          }
        }}
      />
    </div>
  );
}
