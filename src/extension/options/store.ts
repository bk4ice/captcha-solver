// 设置页全局 store：settings 状态 + 持久化 + 热更新。

import { create } from "zustand";
import { DEFAULT_SETTINGS } from "@core/config";
import { loadSettings, onSettingsChanged, saveSettings } from "@shared/storage";
import type { Settings } from "@core/types";

interface SettingsStore {
  settings: Settings;
  ready: boolean;
  update: (patch: Partial<Settings>) => void;
  reset: () => Promise<void>;
  exportJson: () => string;
  importJson: (json: string) => Promise<void>;
}

export const useSettingsStore = create<SettingsStore>((set, get) => ({
  settings: { ...DEFAULT_SETTINGS },
  ready: false,

  update: (patch) => {
    const next = { ...get().settings, ...patch };
    set({ settings: next });
    void saveSettings(next);
  },

  reset: async () => {
    set({ settings: { ...DEFAULT_SETTINGS } });
    await saveSettings({ ...DEFAULT_SETTINGS });
  },

  exportJson: () => JSON.stringify(get().settings, null, 2),

  importJson: async (json) => {
    const parsed = JSON.parse(json) as Partial<Settings>;
    const next = { ...DEFAULT_SETTINGS, ...parsed };
    set({ settings: next });
    await saveSettings(next);
  },
}));

// 初始化 + 跨页面热更新
void loadSettings().then((settings) => {
  useSettingsStore.setState({ settings, ready: true });
});
chrome.storage.onChanged.addListener(
  onSettingsChanged((settings) => {
    useSettingsStore.setState({ settings });
  }),
);
