// 模型目录：所有可下载/内置模型的单一事实来源。
// 文件级 URL 按下载源分开（github / huggingface / hf-mirror / modelscope），
// 缺的源在下载时跳过，按 sourceOrder 回退。

import type { ModelManifest } from "./types";

// ddddocr-webjs 仓库自带 ONNX（GitHub raw 直连）
const GH_DDDDOCR = "https://raw.githubusercontent.com/MakotoArai-CN/ddddocr-webjs/main/public";
// HF 镜像站对 HF 文件的代理；ddddocr 无官方 HF 仓，占位结构保留
// 魔搭（ModelScope）文件直链格式: https://modelscope.cn/models/<org>/<name>/resolve/master/<path>

export const CATALOG: ModelManifest[] = [
  // === OCR ===
  {
    id: "ddddocr-common",
    name: "ddddocr CRNN",
    task: "ocr",
    runtime: "onnx-wasm",
    backend: ["wasm"],
    description: "经典 4-6 位字母数字验证码，~50ms/次",
    files: [
      {
        path: "common.onnx",
        size: 28_909_337,
        urls: {
          github: `${GH_DDDDOCR}/common.onnx`,
          ghproxy: `https://gh-proxy.com/https://raw.githubusercontent.com/MakotoArai-CN/ddddocr-webjs/main/public/common.onnx`,
          ghfast: `https://ghfast.top/https://raw.githubusercontent.com/MakotoArai-CN/ddddocr-webjs/main/public/common.onnx`,
        },
      },
      {
        path: "charsets.json",
        size: 73_672,
        urls: {
          github: `${GH_DDDDOCR}/charsets.json`,
          ghproxy: `https://gh-proxy.com/https://raw.githubusercontent.com/MakotoArai-CN/ddddocr-webjs/main/public/charsets.json`,
          ghfast: `https://ghfast.top/https://raw.githubusercontent.com/MakotoArai-CN/ddddocr-webjs/main/public/charsets.json`,
        },
      },
    ],
  },

];

export function getModel(id: string): ModelManifest | undefined {
  return CATALOG.find((m) => m.id === id);
}

export function catalogByTask(task: string): ModelManifest[] {
  return CATALOG.filter((m) => m.task === task);
}
