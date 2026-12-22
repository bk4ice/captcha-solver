// Options SPA 入口：hash 路由 + 左侧边栏

import React from "react";
import { createRoot } from "react-dom/client";
import { HashRouter, Route, Routes } from "react-router-dom";
import { Navigator } from "./Navigator";
import { useSettingsStore } from "./store";
import { OverviewPage } from "./pages/Overview";
import { DetectionPage } from "./pages/Detection";
import { EngineHubPage } from "./pages/EngineHub";
import { AutoFillPage } from "./pages/AutoFill";
import { InteractivePage } from "./pages/Interactive";
import { SiteRulesPage } from "./pages/SiteRules";
import { StatsPage } from "./pages/Stats";
import { AboutPage } from "./pages/About";

function App() {
  const lang = useSettingsStore((s) => s.settings.lang);
  return (
    <div style={{ display: "flex", minHeight: "100vh" }}>
      <Navigator lang={lang} />
      <main style={{ flex: 1, padding: "28px 36px 64px", maxWidth: 880 }}>
        <Routes>
          <Route path="/" element={<OverviewPage />} />
          <Route path="/detection" element={<DetectionPage />} />
          <Route path="/engines" element={<EngineHubPage />} />
          <Route path="/autofill" element={<AutoFillPage />} />
          <Route path="/interactive" element={<InteractivePage />} />
          <Route path="/site-rules" element={<SiteRulesPage />} />
          <Route path="/stats" element={<StatsPage />} />
          <Route path="/about" element={<AboutPage />} />
        </Routes>
      </main>
    </div>
  );
}

createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <HashRouter>
      <App />
    </HashRouter>
  </React.StrictMode>,
);
