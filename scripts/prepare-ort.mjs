// 把 onnxruntime-web 的 wasm/worker 文件拷到 public/ort，
// offscreen 页面运行时通过 chrome.runtime.getURL('ort/...') 加载。
import { cpSync, mkdirSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const src = join(root, "node_modules", "onnxruntime-web", "dist");
const dest = join(root, "public", "ort");

mkdirSync(dest, { recursive: true });

let copied = 0;
for (const name of readdirSync(src)) {
  // 实证结论（2026-12-18 probe5 浏览器实测）：
  // vite 打包后 ort 的 wasm EP 实际加载链是 jsep.mjs → jsep.wasm，
  // 与是否使用 webgpu 无关。缺 jsep.wasm 报 "both async and sync fetching failed"，
  // 缺 jsep.mjs 报 "no available backend"。
  // 而基础版 ort-wasm-simd-threaded.wasm/.mjs 从未被请求（逐个移除实测均不影响识别）。
  // asyncify 是已拆除的本地 VLM 遗产。最终只需两个文件。
  if (
    name === "ort-wasm-simd-threaded.jsep.mjs" ||
    name === "ort-wasm-simd-threaded.jsep.wasm"
  ) {
    cpSync(join(src, name), join(dest, name));
    copied++;
  }
}
console.log(`[prepare-ort] copied ${copied} files to public/ort`);
