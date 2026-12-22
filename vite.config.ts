// 构建后处理：
// 1. 把 src/extension/offscreen/offscreen.html 拷到 dist 对应路径（offscreen 页面不注册到 manifest，crxjs 不会自动输出）
// 2. 把 content.css 内联进 content script loader（manifest 的 content_scripts.css 指向 src 路径，dist 里没有该文件）
import {
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { crx } from "@crxjs/vite-plugin";
import manifest from "./manifest.config";

const root = dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  plugins: [
    react(),
    crx({ manifest }),
    {
      name: "post-process-dist",
      apply: "build",
      closeBundle() {
        // 1. offscreen.html
        const src = join(root, "src/extension/offscreen/offscreen.html");
        const dest = join(root, "dist/src/extension/offscreen/offscreen.html");
        mkdirSync(dirname(dest), { recursive: true });
        const html = readFileSync(src, "utf8");
        const assets = readdirSync(join(root, "dist/assets")).filter((f) =>
          /^offscreen(-[A-Za-z0-9_-]+)?\.js$/.test(f),
        );
        let content = html;
        if (assets.length > 0) {
          content = html.replace(
            './offscreen.ts"',
            `../../../assets/${assets[0]}"`,
          );
        }
        writeFileSync(dest, content);
        console.log(`[post-process] wrote ${dest}`);

        // 2. content.css 内联进 loader
        const css = readFileSync(
          join(root, "src/extension/content/content.css"),
          "utf8",
        );
        const loaders = readdirSync(join(root, "dist/assets")).filter((f) =>
          /^content\.ts-loader(-[A-Za-z0-9_-]+)?\.js$/.test(f),
        );
        for (const loader of loaders) {
          const p = join(root, "dist/assets", loader);
          const js = readFileSync(p, "utf8");
          const styleTag = `<style>${css}</style>`;
          // 在 'use strict' 前插入样式（loader 是 IIFE，'use strict' 在函数体开头）
          const patched = js.replace(
            "'use strict';",
            `document.head.insertAdjacentHTML("afterbegin", ${JSON.stringify(
              styleTag,
            )});\n  'use strict';`,
          );
          writeFileSync(p, patched);
          console.log(`[post-process] inlined content.css into ${p}`);
        }

        // 3. 删除被打进 assets 的 jsep wasm 死重：ort 实际用 public/ort 的副本（wasmPaths 覆盖）
        for (const f of readdirSync(join(root, "dist/assets"))) {
          if (/^ort-.*\.wasm$/.test(f)) {
            rmSync(join(root, "dist/assets", f));
            console.log(`[post-process] removed duplicate wasm asset ${f}`);
          }
        }
      },
    },
  ],
  resolve: {
    alias: {
      "@core": join(root, "src/core"),
      "@shared": join(root, "src/shared"),
    },
  },
  build: {
    outDir: "dist",
    chunkSizeWarningLimit: 4096,
    target: "chrome120",
    rollupOptions: {
      // 额外入口：offscreen.ts 独立 chunk（offscreen.html 不注册到 manifest，由 post-process 插件拷贝）
      input: [join(root, "src/extension/offscreen/offscreen.ts")],
      output: {
        // 稳定文件名，不带内容 hash。
        // 扩展场景 hash 零收益：所有资源本地打包，没有 CDN 缓存一致性问题。
        // 而代价是实的——开发者模式重 build 后，Chrome 内存中的旧 manifest
        // 引用已消失的 hash 文件名，所有页面注入失败（ERR_FILE_NOT_FOUND），
        // 用户必须手动到 chrome://extensions 点刷新才能恢复。
        // 稳定文件名后重 build 同名覆盖，刷新页面即自愈。
        entryFileNames: "assets/[name].js",
        chunkFileNames: "assets/[name].js",
        // loader 也要稳定：crxjs 把 content script loader 作为 asset 发射，
        // 其文件名正是 manifest content_scripts.js 里的引用——跨 build 稳定是自愈关键
        assetFileNames: "assets/[name][extname]",
      },
    },
  },
  server: {
    port: 5173,
    strictPort: true,
    hmr: { port: 5173 },
  },
});
