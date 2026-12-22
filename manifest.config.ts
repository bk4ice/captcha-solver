import { defineManifest } from "@crxjs/vite-plugin";

export default defineManifest({
  manifest_version: 3,
  name: "__MSG_extName__",
  description: "__MSG_extDescription__",
  version: "1.0.0",
  minimum_chrome_version: "120",
  default_locale: "zh_CN",
  permissions: ["storage", "offscreen", "alarms", "contextMenus", "unlimitedStorage", "webNavigation", "scripting", "debugger"],
  host_permissions: ["<all_urls>"],
  background: {
    service_worker: "src/extension/background/service-worker.ts",
    type: "module",
  },
  content_scripts: [
    {
      matches: ["<all_urls>"],
      js: ["src/extension/content/content.ts"],
      // css 由 post-process 内联进 loader（dist 无独立 css 文件）
      all_frames: true,
      run_at: "document_idle",
    },
  ],
  icons: {
    16: "icons/icon-16.png",
    32: "icons/icon-32.png",
    48: "icons/icon-48.png",
    128: "icons/icon-128.png",
  },
  action: {
    default_popup: "src/extension/popup/popup.html",
    default_title: "Captcha Solver",
    default_icon: {
      16: "icons/icon-16.png",
      32: "icons/icon-32.png",
      48: "icons/icon-48.png",
      128: "icons/icon-128.png",
    },
  },
  options_page: "src/extension/options/options.html",
  // offscreen 页面不注册到 manifest，由 chrome.offscreen.createDocument 动态创建
  content_security_policy: {
    extension_pages: "script-src 'self' 'wasm-unsafe-eval'; object-src 'self'",
  },
});
