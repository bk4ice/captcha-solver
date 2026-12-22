# Captcha Solver — Chrome 插件设计方案

> 验证码自动识别与填写的 Chrome 扩展。核心诉求：**准确、快速、适配度高**。
> 参考项目：[Mieru-OCR](https://github.com/MakotoArai-CN/Mieru-OCR)（架构）、[kiss-translator](https://github.com/fishjar/kiss-translator)（设置页）。

---

## 1. 产品定位

**国内站点通吃 + 数据不出域的混合验证码方案。** 不做"更好的 NopeCHA"——云服务厂商不愿做国内长尾、做不到数据主权，这两个生态位才是本项目的存在理由。

### 1.1 场景优先级（2026-12 实测修订）

| 优先级 | 场景 | 方案 | 成本 |
|---|---|---|---|
| **P0** | 国内站点字符验证码（4-6 位英数，.do/.action 动态端点，命名无规律） | 结构化检测 + ddddocr 本地 OCR | 本地免费，毫秒级 |
| **P1** | reCAPTCHA/hCaptcha 网格/点选/拖拽 | 自托管 VLM（vLLM/OpenAI 兼容端点） | 自有显卡，边际成本零 |
| P2 | 滑块/拼图 | 模板匹配 + CDP 可信输入拖拽 | 本地免费 |
| 不做 | 与 NopeCHA/CapSolver 在通用 hcaptcha 上正面拼准确率 | — | 没有护城河，不值得 |

### 1.2 核心优势（相对主流插件）

1. **国内长尾站点覆盖**：结构化信号评分检测，不依赖关键词表——主流插件（NopeCHA/CapSolver/Buster）完全不覆盖这类站点
2. **数据不出域**：验证码截图不出内网。对企业内网/政务场景是刚需而非优势
3. **零边际成本**：自托管 VLM 一次部署无限使用；云服务按次收费永无止境
4. **模型主权**：可换模型、可针对特定验证码风格 fine-tune

### 1.3 本地浏览器 VLM 实测结论（2026-12，RTX 3080 实测）

**当前不可用，降级为实验特性。** 在 onnxruntime-web 1.31 + transformers.js 4.3 下：

- Qwen3.5-0.8B-ONNX webgpu 推理：prefill 139 token 耗时 40-49s，decode 仅 2.8-3.4 tok/s
- fp16 与 q4f16 速度一致——排除量化内核缺失；推理期间 GPU 功耗/利用率与空闲几乎无差别——**重活被静默退回 CPU**
- 结论：onnxruntime-web 的 WebGPU EP 对该模型族算子覆盖不足，非用户可修。等待上游修复前，本地 VLM 不作为依赖路径
- ddddocr OCR 不受影响：纯 CNN 小模型，WASM 路径成熟稳定，继续作为 P0 主力

### 1.4 演进方向

**数据护城河**：求解成功后（经用户同意）回收题目截图+答案，积累 fine-tune 专用验证码小模型，部署于自托管 vLLM。届时准确率与成本同时领先，且小模型本地推理的故事才可能重启。

---

## 1.5 后续计划（界面已移除，条件成熟时重启）

> 以下能力从用户界面隐藏以保持简洁，基础设施代码保留在仓库中。重启条件满足前先回来看这一节。

### A. ddddocr YOLOX 检测接入（优先级高，等滑块场景立项）

- **用途**：滑块拼图缺口 x 坐标定位；中文点选验证码的字块检测
- **资产**：模型已验证可下载——`common_det.onnx`（20MB），源：`raw.githubusercontent.com/MakotoArai-CN/ddddocr-webjs/main/public/common_det.onnx`（gh-proxy/ghfast 镜像同路径）
- **现状**：推理入口未接任何求解链路；CDP 可信拖拽已就绪，缺的就是缺口定位这一环
- **重启条件**：国内站点滑块验证码场景立项时

### B. 本地浏览器 VLM（等上游修复）

- **阻塞点**：onnxruntime-web WebGPU EP 对 Qwen3.5-VL 算子覆盖不足（实测见 1.3）。跟踪 onnxruntime-web 更新日志中 MatMulNBits/VLM 相关算子的 WebGPU 实现
- **基础设施保留**：`src/core/vlm-local.ts`（catalog/加载/推理）、`vlm-bench.ts`（8 例 benchmark）、offscreen 推理链路、token 心跳与进度广播全部可用，上游修复后接回 UI 即可
- **重启条件**：用独立测试页重跑验证 decode ≥10 tok/s

### C. moondream2 pointing 修复（低优先）

- transformers.js 输入构造有 bug（`tokens: 1, features 729` 不匹配），且中文指令理解能力存疑。仅在 B 重启后仍有 pointing 需求时考虑

### D. reCAPTCHA 13 类专用分类器（已废弃，不重启）

- 原 v1 设想的 YOLO26n-cls 自训练路线。废弃原因：固定 13 类追不上 reCAPTCHA 题类演变；通用 VLM 理解任意指令是正解；训练数据精力全部并入 1.4 数据护城河路线

### E. 数据护城河实施（长期）

- 求解成功后（经用户同意）回收题目截图+答案；积累量级后 fine-tune 专用模型部署于自托管 vLLM
- 这是唯一通向"比主流插件更强"的路径

---

## 2. 验证码类型覆盖

| 类型 | 说明 | 求解方法 | v1 | v2 |
|---|---|---|---|---|
| 图片文字 | 经典 4-6 位字母数字，带干扰线/噪点 | OCR（ddddocr/PaddleOCR） | ✅ | |
| 数学表达式 | `3+4=?` | OCR + 计算 | ✅ | |
| MTCaptcha | 扭曲文字（iframe） | OCR（ddddocr） | ✅ | |
| 滑块/拼图 | 拖动到缺口位置 | 模板匹配 + 人类化拖拽 | ✅ | |
| 点选文字 | "请按顺序点击图中文字" | YOLO 检测 + OCR + 顺序点击 | ✅ | |
| reCAPTCHA v2 checkbox | "I'm not a robot" | 模拟人类鼠标移动+点击 | ✅ | |
| reCAPTCHA v2 图片网格 | 3×3 / 4×4 分类 | YOLOv8n-cls ONNX | ✅ | |
| hCaptcha 图片网格 | "select all X" tiles | YOLOv8n-cls ONNX | ✅ | |
| hCaptcha 区域选择 | 点击图中特定部位 | YOLOv8s ONNX（检测/分割） | | ✅ |
| hCaptcha 多选题 | 文字选项 | ViT/CLIP 零样本 或 LLM | | ✅ |
| Cloudflare Turnstile | 浏览器指纹+PoW | 辅助点击（非 ML） | | ✅ |
| 音频验证码 | 听音输入 | 不处理（v3 考虑 ASR） | | |

---

## 3. 技术架构

### 3.1 整体数据流

```
┌─────────────────────────────────────────────────────────────────┐
│  Page DOM (all_frames: true)                                    │
│  ┌───────────────────────────────────────────────────────────┐  │
│  │  Content Script                                           │  │
│  │  - CaptchaDetector: 关键词扫描 + 尺寸门控 + iframe 检测    │  │
│  │  - 图片提取: <img>→canvas→dataURL / background fetch      │  │
│  │  - AutoFill: native value setter + InputEvent + 框架修补  │  │
│  │  - Interaction: 滑块拖拽 / 点选 / checkbox 点击           │  │
│  └──────────────────────────┬────────────────────────────────┘  │
│                             │ chrome.runtime.sendMessage         │
│                             ▼                                    │
│  ┌───────────────────────────────────────────────────────────┐  │
│  │  Service Worker (background)                               │  │
│  │  - 消息路由                                               │  │
│  │  - Offscreen 生命周期管理                                  │  │
│  │  - 跨域图片 fetch (host_permissions: <all_urls>)          │  │
│  │  - 站点规则匹配                                           │  │
│  │  - 统计 & 诊断                                            │  │
│  └──────────────────────────┬────────────────────────────────┘  │
│                             │                                    │
│                             ▼                                    │
│  ┌───────────────────────────────────────────────────────────┐  │
│  │  Offscreen Document (推理引擎)                             │  │
│  │  - onnxruntime-web (WASM + WebGPU)                        │  │
│  │  - OCR: ddddocr CRNN / PaddleOCR                          │  │
│  │  - Detection: YOLOv8 (ddddocr det / 自定义)               │  │
│  │  - Classification: YOLOv8n-cls (reCAPTCHA/hCaptcha tiles) │  │
│  │  - 模型池: 预加载 + 按需加载 + 闲置卸载                   │  │
│  └───────────────────────────────────────────────────────────┘  │
│                                                                  │
│  ┌───────────────────────────────────────────────────────────┐  │
│  │  Options Page (React SPA)                                 │  │
│  │  - 左侧边栏导航 + 搜索深链                                │  │
│  │  - 设置存储: chrome.storage.local (单一 blob + 版本迁移)  │  │
│  │  - 模型存储: OPFS / IndexedDB                             │  │
│  └───────────────────────────────────────────────────────────┘  │
└─────────────────────────────────────────────────────────────────┘
```

### 3.2 Manifest (MV3)

```json
{
  "manifest_version": 3,
  "name": "Captcha Solver",
  "version": "1.0.0",
  "minimum_chrome_version": "120",
  "default_locale": "zh_CN",
  "permissions": [
    "storage",
    "scripting",
    "offscreen",
    "alarms",
    "contextMenus"
  ],
  "host_permissions": ["<all_urls>"],
  "background": {
    "service_worker": "background.js",
    "type": "module"
  },
  "content_scripts": [{
    "matches": ["<all_urls>"],
    "js": ["content.js"],
    "css": ["content.css"],
    "all_frames": true,
    "run_at": "document_idle"
  }],
  "action": {
    "default_popup": "popup.html"
  },
  "options_page": "options.html",
  "csp": {
    "extension_pages": "script-src 'self' 'wasm-unsafe-eval'; object-src 'self'"
  }
}
```

### 3.3 项目结构

```
captcha-solver/
├── manifest.json
├── package.json
├── vite.config.ts
├── tsconfig.json
├── src/
│   ├── core/                    # 平台无关的核心逻辑
│   │   ├── types.ts             # 所有类型定义
│   │   ├── config.ts            # 默认配置 + 关键词列表
│   │   ├── captcha-detector.ts  # DOM 扫描 + 验证码检测
│   │   ├── image-extractor.ts   # 图片提取 (img→canvas→dataURL)
│   │   ├── ocr-engine.ts        # OCR 引擎接口 + ddddocr 实现
│   │   ├── detection-engine.ts  # YOLO 检测引擎
│   │   ├── classifier-engine.ts # YOLO 分类引擎 (reCAPTCHA/hCaptcha tiles)
│   │   ├── calculator.ts        # 数学表达式解析
│   │   ├── auto-fill.ts         # 框架感知自动填写
│   │   ├── slider-solver.ts     # 滑块求解
│   │   ├── click-select-solver.ts # 点选求解
│   │   ├── checkbox-solver.ts   # reCAPTCHA/hCaptcha checkbox
│   │   ├── trajectory.ts        # 人类化鼠标轨迹
│   │   ├── pointer.ts           # 合成事件分发
│   │   ├── engine-pool.ts       # 模型池 (预加载/按需/卸载)
│   │   ├── model-catalog.ts     # 模型目录 (manifest)
│   │   ├── model-downloader.ts  # 模型下载管理器
│   │   └── site-rule.ts         # 站点规则
│   ├── extension/
│   │   ├── background/
│   │   │   └── service-worker.ts # 消息路由 + offscreen 管理
│   │   ├── content/
│   │   │   └── content.ts        # content script 入口
│   │   ├── offscreen/
│   │   │   ├── offscreen.html
│   │   │   └── offscreen.ts      # 推理引擎宿主
│   │   ├── popup/
│   │   │   ├── popup.html
│   │   │   └── popup.tsx         # 快速操作面板
│   │   └── options/
│   │       ├── options.html
│   │       ├── options.tsx       # React SPA 入口
│   │       ├── Navigator.tsx     # 左侧边栏
│   │       ├── pages/            # 各设置页面
│   │       │   ├── Overview.tsx
│   │       │   ├── Detection.tsx
│   │       │   ├── EngineHub.tsx       # 引擎中心 (tabs)
│   │       │   ├── EngineOcr.tsx
│   │       │   ├── EngineClassifier.tsx
│   │       │   ├── EngineLlm.tsx
│   │       │   ├── EngineCloud.tsx
│   │       │   ├── AutoFill.tsx
│   │       │   ├── Interactive.tsx
│   │       │   ├── SiteRules.tsx
│   │       │   ├── Stats.tsx
│   │       │   └── About.tsx
│   │       └── components/       # 共享 UI 组件
│   │           ├── SettingsCard.tsx
│   │           ├── SettingsRow.tsx
│   │           ├── ModelCard.tsx
│   │           └── ...
│   └── shared/
│       ├── i18n.ts               # 国际化
│       └── storage.ts            # 存储适配层
├── public/
│   ├── models/                   # 内置模型
│   │   ├── ddddocr-common.onnx   # ~2MB (CRNN OCR)
│   │   ├── ddddocr-det.onnx      # ~10MB (YOLOX 检测)
│   │   └── charsets.json
│   └── ort/                      # onnxruntime-web
│       ├── ort.min.js
│       └── ort-wasm.wasm
└── _locales/
    ├── zh_CN/messages.json
    └── en/messages.json
```

---

## 4. 引擎架构（核心设计）

### 4.1 设计原则

参考 kiss-translator 的 LocalAI 模块：
- **统一 Catalog**：所有模型/引擎在一个目录中声明（id, task, runtime, backend, source, files, sha256）
- **下载管理器**：暂停/恢复/取消 + sha256 校验 + OPFS 存储
- **多运行时**：onnx (WASM/WebGPU) / transformers.js / WebLLM / cloud API
- **Prompt 模板**：LLM 引擎支持可编辑提示词模板（`{{variable}}` 替换）
- **测试运行**：每个引擎 tab 有"上传图片→运行→看结果"的测试面板

### 4.2 引擎接口

```typescript
// 统一引擎接口
interface Engine<TInput, TOutput> {
  readonly id: string;
  readonly task: EngineTask;
  readonly runtime: EngineRuntime;
  load(): Promise<void>;
  unload(): Promise<void>;
  infer(input: TInput): Promise<TOutput>;
  isLoaded(): boolean;
}

type EngineTask =
  | "ocr"              // 文字识别
  | "detection"        // 目标检测 (滑块缺口/点选文字)
  | "classification"   // 图片分类 (reCAPTCHA/hCaptcha tiles)
  | "segmentation"     // 图片分割 (hCaptcha 区域选择)
  | "vlm"             // 视觉语言模型 (零样本/新类型)
  | "cloud-api";      // 云端 API

type EngineRuntime =
  | "onnx-wasm"       // onnxruntime-web WASM
  | "onnx-webgpu"     // onnxruntime-web WebGPU
  | "transformers"    // transformers.js
  | "wllama"          // WebLLM (GGUF)
  | "cloud";          // 云端 API

// OCR 引擎
interface OcrEngine extends Engine<ImageData, OcrResult> {
  readonly charset: string[];
}
interface OcrResult {
  text: string;
  confidence: number;
  elapsedMs: number;
}

// 分类引擎 (reCAPTCHA/hCaptcha)
interface ClassifierEngine extends Engine<TileImage[], ClassificationResult> {
  readonly classes: string[];
}
interface ClassificationResult {
  labels: (string | null)[];  // 每个 tile 的类别
  confidences: number[];
  matchedIndices: number[];   // 匹配目标类别的 tile 索引
  elapsedMs: number;
}

// 检测引擎 (滑块/点选)
interface DetectionEngine extends Engine<ImageData, DetectionResult> {
}
interface DetectionResult {
  boxes: BoundingBox[];       // {x, y, w, h, label, confidence}
  elapsedMs: number;
}
```

### 4.3 模型 Catalog

```typescript
// model-catalog.ts — 所有模型的单一事实来源
const CATALOG: ModelManifest[] = [
  // === OCR ===
  {
    id: "ddddocr-common",
    name: "ddddocr CRNN (内置)",
    task: "ocr",
    runtime: "onnx-wasm",
    backend: ["wasm"],
    builtin: true,            // 随扩展打包
    files: [{ path: "models/ddddocr-common.onnx", size: 2_100_000 }],
  },
  {
    id: "ddddocr-common-q8",
    name: "ddddocr CRNN (q8 量化)",
    task: "ocr",
    runtime: "onnx-wasm",
    backend: ["wasm"],
    source: "MakotoArai-CN/ddddocr-webjs",
    files: [{ path: "common_q8.onnx", size: 13_000_000, sha256: "..." }],
  },
  {
    id: "ppocr-v6-tiny",
    name: "PP-OCRv6 tiny (中英日/50 语言)",
    task: "ocr",
    runtime: "onnx-webgpu",
    backend: ["webgpu", "wasm"],
    source: "paddle-model-ecology",
    files: [
      { path: "det.onnx", size: 1_792_000, sha256: "..." },
      { path: "rec.onnx", size: 4_526_000, sha256: "..." },
    ],
  },
  {
    id: "ppocr-v6-small",
    name: "PP-OCRv6 small (中英日/50 语言)",
    task: "ocr",
    runtime: "onnx-webgpu",
    backend: ["webgpu", "wasm"],
    source: "paddle-model-ecology",
    files: [
      { path: "det.onnx", size: 9_891_000, sha256: "..." },
      { path: "rec.onnx", size: 21_319_000, sha256: "..." },
    ],
  },

  // === 检测 (滑块/点选) ===
  {
    id: "ddddocr-det",
    name: "ddddocr YOLOX 检测 (按需下载)",
    task: "detection",
    runtime: "onnx-wasm",
    backend: ["wasm"],
    source: "MakotoArai-CN/ddddocr-webjs",
    files: [{ path: "common_det.onnx", size: 10_000_000, sha256: "..." }],
  },

  // === 分类 (reCAPTCHA/hCaptcha tiles) ===
  // 基于 Plesner et al. (ETH 2024): YOLOv8-cls 13 类, top-5 99.5%, 100% 求解率
  // 2026 升级: YOLO26n-cls (NMS-free, 10MB), 同架构 drop-in, 更快更准
  {
    id: "recaptcha-cls-yolo26n",
    name: "reCAPTCHA 13 类分类器 (YOLO26n-cls, 224px)",
    task: "classification",
    runtime: "onnx-webgpu",
    backend: ["webgpu", "wasm"],
    source: "Plesner et al. 2024 (YOLOv8-cls) → 升级 YOLO26n-cls (NMS-free)",
    inputSize: 224,           // 224px 输入, 640px 的 28x 吞吐
    classes: ["bicycle", "bus", "chimney", "crosswalk", "hydrant",
              "motorcycle", "parking_meter", "stairs", "taxi",
              "tractor", "traffic_light", "bridge", "boat"],
    files: [{ path: "yolo26n_cls_recaptcha.onnx", size: 10_000_000, sha256: "..." }],
    // 推理速度: WebGPU ~14ms/tile, WASM ~38ms/tile (Apple M4, YOLO26n)
    // 9-tile 网格: WebGPU ~126ms, WASM ~342ms
  },
  {
    id: "recaptcha-grid-efficientnet",
    name: "reCAPTCHA 4×4 网格评分 (EfficientNet-B1)",
    task: "classification",
    runtime: "onnx-wasm",
    backend: ["wasm"],
    source: "CaptchaRaptor/captchaplugin (生产验证)",
    inputSize: 450,           // 450×450 整网格输入, 16 位置评分
    files: [{ path: "efficientnet_b1_grid.onnx", size: 20_000_000, sha256: "..." }],
  },
  {
    id: "hcaptcha-cls-yolo26n",
    name: "hCaptcha 分类 (YOLO26n-cls)",
    task: "classification",
    runtime: "onnx-webgpu",
    backend: ["webgpu", "wasm"],
    source: "QIN2DIM/hcaptcha-challenger (YOLOv8n → 升级 YOLO26n)",
    files: [{ path: "yolo26n_cls_hcaptcha.onnx", size: 10_000_000, sha256: "..." }],
  },

  // === 分割 (hCaptcha 区域选择) ===
  {
    id: "hcaptcha-seg-yolo26s",
    name: "hCaptcha 区域分割 (YOLO26s-seg)",
    task: "segmentation",
    runtime: "onnx-webgpu",
    backend: ["webgpu", "wasm"],
    source: "QIN2DIM/hcaptcha-challenger (YOLOv8s-seg 42.6MB → 升级 YOLO26s-seg)",
    files: [{ path: "yolo26s_seg.onnx", size: 42_600_000, sha256: "..." }],
  },

  // === CLIP 零样本 (轻量 VLM 替代) ===
  // QIN2DIM 用 CLIP-ViT 做自监督 challenge 的零样本匹配
  // ~10-20MB, WASM 可跑, 比 VLM 轻 10-100x
  {
    id: "clip-vit-b32",
    name: "CLIP ViT-B/32 (零样本匹配)",
    task: "vlm",
    runtime: "onnx-wasm",
    backend: ["wasm", "webgpu"],
    source: "QIN2DIM/hcaptcha-challenger (textual_CLIP-ViT-L-14)",
    files: [{ path: "clip_vit_b32.onnx", size: 15_000_000, sha256: "..." }],
  },

  // === VLM (零样本/新类型, opt-in 下载) ===
  // SmolVLM-256M: 180MB, 最小可用 VLM, 1-3s/图 (WebGPU)
  // Qwen3.5-VL: 最新一代, transformers.js 4.3 支持 (2026-03), 比 Qwen2.5-VL 更准更快
  {
    id: "smolvlm-256m",
    name: "SmolVLM 256M (零样本, 轻量)",
    task: "vlm",
    runtime: "transformers",
    backend: ["webgpu", "wasm"],
    source: "HuggingFace SmolVLM-256M-Instruct",
    optIn: true,              // 非默认下载
    files: [{ path: "smolvlm-256m.onnx", size: 180_000_000, sha256: "..." }],
  },
  {
    id: "qwen3.5-vl",
    name: "Qwen3.5-VL (零样本, 高精度)",
    task: "vlm",
    runtime: "transformers",
    backend: ["webgpu"],
    source: "Qwen/Qwen3.5-VL (transformers.js 4.3, PR #1551)",
    optIn: true,
    files: [{ path: "qwen3.5-vl.onnx", size: 2_500_000_000, sha256: "..." }],
  },

  // === 云端 API ===
  {
    id: "cloud-2captcha",
    name: "2Captcha API",
    task: "cloud-api",
    runtime: "cloud",
    source: "2captcha.com",
  },
  {
    id: "cloud-capsolver",
    name: "CapSolver API",
    task: "cloud-api",
    runtime: "cloud",
    source: "capsolver.com",
  },
  {
    id: "cloud-mistral-vision",
    name: "Mistral Vision API",
    task: "cloud-api",
    runtime: "cloud",
    source: "mistral.ai",
  },
];
```

### 4.4 推理路由（分层 fallback）

```
验证码出现
  │
  ├─ 图片文字/数学/MTCaptcha
  │    → Tier 0: 感知哈希缓存 (IndexedDB, 跳过推理)
  │    → Tier 1: OCR Engine (ddddocr CRNN, WASM, ~50ms)
  │    → Tier 2: Fallback OCR (PaddleOCR, WebGPU)
  │    → Tier 3: Cloud API (可选, 付费)
  │
  ├─ 滑块
  │    → Tier 1: 模板匹配 (OpenCV, 无 ML, ~10ms)
  │    → Tier 2: Detection Engine (ddddocr YOLOX, WASM)
  │    → 找到缺口 → 人类化拖拽 (Bézier 曲线, Plesner 2024 验证)
  │
  ├─ 点选文字
  │    → Tier 1: Detection Engine (YOLOX) → 逐框 OCR
  │    → 解析提示词顺序 → 顺序点击
  │
  ├─ reCAPTCHA v2
  │    ├─ checkbox → 模拟人类鼠标移动 + 点击 (无需 ML)
  │    │   Plesner 2024: 需要 VPN + Bézier 轨迹, 否则 ~20 次后升级
  │    └─ 图片网格 (3×3 / 4×4)
  │         → Tier 0: 感知哈希缓存 (CaptchaRaptor 模式)
  │         → Tier 1: YOLO26n-cls (13 类, NMS-free, WebGPU ~14ms/tile)
  │         │   3×3: 逐 tile 分类, 9×14ms = 126ms
  │         │   4×4: EfficientNet-B1 整网格评分, 16 位置
  │         → Tier 2: CLIP ViT-B/32 零样本 (15MB, WASM)
  │         │   匹配 challenge 短语 → tile 相似度
  │         → Tier 3: VLM (SmolVLM-256M / Qwen3.5-VL, opt-in)
  │         │   或 Cloud API (Mistral Vision / 2Captcha)
  │         → 点击匹配 tiles → 验证按钮
  │
  └─ hCaptcha
       ├─ 图片网格 → 同 reCAPTCHA 路由
       ├─ 区域选择 → YOLO26s-seg (42MB, WebGPU)
       │   或 CLIP 零样本 (轻量替代)
       └─ 多选题 → CLIP 零样本 / VLM / Cloud API
```

**分层设计原则**：
- **Tier 0 (缓存)**：感知哈希 + IndexedDB，重复 tile 跳过推理（CaptchaRaptor 生产验证）
- **Tier 1 (主力)**：YOLO11n/26n ONNX，~10MB，WebGPU 15ms/tile，WASM 46ms/tile
- **Tier 2 (零样本)**：CLIP ViT-B/32，~15MB，WASM 可跑，处理 YOLO 未覆盖的类别
- **Tier 3 (兜底)**：VLM (SmolVLM 180MB / Qwen2.5-VL 2.9GB, opt-in) 或 Cloud API
- **关键发现**：VLM 零样本准确率 ~50-80%（CAPTURE/VIPER 2025-2026），远低于 fine-tuned YOLO 的 99.5%（Plesner 2024），所以 VLM 只做 fallback 不做主力

### 4.5 模型池管理

```typescript
// engine-pool.ts
class EnginePool {
  private engines = new Map<string, Engine>();
  private loadedIds = new Set<string>();

  // 扩展启动时预加载 (offscreen document)
  async preload(ids: string[]) { ... }

  // 按需加载
  async get<T extends Engine>(id: string): Promise<T> { ... }

  // 闲置卸载 (5 分钟无使用)
  async evictIdle(timeoutMs = 300_000) { ... }

  // 内存监控: 超过阈值时卸载最小模型
  async evictByMemory(thresholdMB = 512) { ... }
}
```

- **预加载**：扩展安装后首次启动，offscreen document 加载 ddddocr OCR（~2MB）
- **按需加载**：遇到 reCAPTCHA 网格时，下载+加载 YOLOv8n-cls（~12MB）
- **闲置卸载**：5 分钟未使用的模型自动卸载，释放内存
- **WASM 冷启动**：onnxruntime-web 首次加载 ~2-4s，预加载后后续推理 <100ms

---

## 5. 检测与交互

### 5.1 验证码检测 (Content Script)

```typescript
// captcha-detector.ts
class CaptchaDetector {
  // 关键词扫描 (参考 Mieru-OCR)
  static CAPTCHA_KEYWORDS = [
    "captcha", "verify", "vcode", "yzm", "验证码", "kaptcha",
    "recaptcha", "hcaptcha", "mtcaptcha", "funcaptcha",
    "geetest", "nc-container", "slider", "拼图", "滑块",
  ];
  static INPUT_KEYWORDS = ["captcha", "verify", "code", "yzm", "验证码"];
  static SLIDER_KEYWORDS = ["geetest", "nc_", "slider", "drag", "拼图", "滑块"];
  static CLICK_SELECT_KEYWORDS = ["click", "select", "点选", "点击", "按顺序"];

  // 尺寸门控
  static MIN_SIZE = { width: 50, height: 20 };
  static MAX_SIZE = { width: 400, height: 150 };

  // 排除模式 (避免误检)
  static EXCLUDE_PATTERNS = ["avatar", "logo", "icon", "banner", "ad-", "bg-"];

  // 扫描: MutationObserver + setInterval(2s)
  scan(): DetectedCaptcha[] { ... }

  // 类型分类
  classify(el: HTMLElement): CaptchaType {
    // "text" | "math" | "slider" | "click-select" | "recaptcha" | "hcaptcha" | "mtcaptcha" | "turnstile"
  }
}

interface DetectedCaptcha {
  type: CaptchaType;
  element: HTMLElement;
  image?: HTMLImageElement | HTMLCanvasElement;
  input?: HTMLInputElement;
  iframe?: HTMLIFrameElement;
  // slider-specific
  sliderHandle?: HTMLElement;
  sliderTrack?: HTMLElement;
  // click-select-specific
  promptText?: string;
  // recaptcha/hcaptcha-specific
  tiles?: HTMLImageElement[];
  checkbox?: HTMLElement;
}
```

### 5.2 iframe 验证码处理

```typescript
// 关键: all_frames: true 让 content script 注入到每个 iframe
// 在 iframe 内部直接读 DOM (绕过同源策略)

// reCAPTCHA iframe (google.com/recaptcha/api2/anchor)
// hCaptcha iframe (hcaptcha.com/1/.../...)
// MTCaptcha iframe (mtcaptcha.com/...)

// 图片提取路径:
// 1. iframe 内 <img src> → canvas → toDataURL (同源, 不 tainted)
// 2. 或: 把 src URL 发给 background → fetch (扩展 origin 免 CORS) → dataURL
// 3. 或: 直接读 <img>.src (如果是 data: URI 或 blob:)
```

### 5.3 自动填写

```typescript
// auto-fill.ts (参考 Mieru-OCR)
class AutoFill {
  // 框架感知: 修补 React _valueTracker / Vue / Angular
  fill(input: HTMLInputElement, text: string, mode: "typewriter" | "instant") {
    if (mode === "instant") {
      const nativeSetter = Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype, "value"
      )!.set!;
      nativeSetter.call(input, text);
      input.dispatchEvent(new InputEvent("input", { inputType: "insertText" }));
      input.dispatchEvent(new Event("change", { bubbles: true }));
      this.patchReact(input);
      this.patchVue(input);
    } else {
      // typewriter: 逐字符, 50-150ms 间隔
    }
  }

  // reCAPTCHA/hCaptcha: 点击匹配的 tiles
  clickTiles(tiles: HTMLImageElement[], matchedIndices: number[]) {
    for (const i of matchedIndices) {
      this.moveAndClick(tiles[i]);  // 人类化鼠标移动 + 点击
    }
    this.clickButton("verify");     // 点击验证按钮
  }

  // checkbox: 模拟人类鼠标移动 + 点击
  clickCheckbox(el: HTMLElement) {
    const trajectory = humanDragTrajectory(
      getMousePos(), getCenter(el), "normal"
    );
    for (const point of trajectory) {
      dispatchPointerMove(point);
    }
    dispatchClick(getCenter(el));
  }
}
```

### 5.4 人类化轨迹

```typescript
// trajectory.ts (参考 Mieru-OCR)
function humanDragTrajectory(
  from: Point, to: Point, profile: "fast" | "normal" | "cautious"
): Point[] {
  // 加速 → 减速 → 过冲-回正 + 随机抖动
  // fast: 300-500ms, normal: 500-1000ms, cautious: 1000-2000ms
}
```

---

## 6. 设置页设计

### 6.1 技术栈

| 组件 | 选择 | 理由 |
|---|---|---|
| 构建 | Vite + TypeScript | 快、完整 |
| UI 框架 | React 18 | 组件化 |
| UI 组件 | shadcn/ui + Tailwind CSS | 轻量、可定制、现代 |
| 状态管理 | Zustand | 简洁、选择性订阅、性能好 |
| 路由 | react-router (hash) | 深链支持 |
| 国际化 | 自研 i18n (参考 kiss-translator) | zh_CN + en |
| 包管理 | pnpm | 项目要求 |

### 6.2 导航结构（左侧边栏）

```
📋 总览
🔍 检测
⚡ 识别引擎          ← 内部 tabs
   ├── 引擎中心
   ├── OCR
   ├── 图像分类
   ├── 检测/分割
   ├── VLM (大模型)
   └── 云端 API
✍️ 填写
🎮 交互辅助
🌐 站点规则
📊 统计与诊断
ℹ️ 关于
```

### 6.3 各页面详细设计

#### 总览 (Overview)

```
┌─────────────────────────────────────────────────┐
│  导入/导出/重置  [按钮]                          │
├─────────────────────────────────────────────────┤
│  全局设置                                        │
│  ┌───────────────────────────────────────────┐  │
│  │ 自动检测        [开关]  默认开             │  │
│  │ 自动填写        [开关]  默认开             │  │
│  │ 填写模式        [typewriter | instant]     │  │
│  │ 半自动模式      [开关]  识别后弹浮层确认   │  │
│  │ 自动提交        [开关]  默认关             │  │
│  │ 自动勾选协议    [开关]  默认关             │  │
│  │ 保留焦点        [开关]  默认开             │  │
│  │ 主题            [auto | light | dark]     │  │
│  │ 语言            [zh | en]                 │  │
│  └───────────────────────────────────────────┘  │
└─────────────────────────────────────────────────┘
```

#### 检测 (Detection)

```
┌─────────────────────────────────────────────────┐
│  扫描设置                                        │
│  ┌───────────────────────────────────────────┐  │
│  │ 扫描间隔        [2000] ms  (500-10000)    │  │
│  │ 深度扫描        [开关]  注入所有子 iframe  │  │
│  │ 最小尺寸        [50]×[20] px             │  │
│  │ 最大尺寸        [400]×[150] px           │  │
│  └───────────────────────────────────────────┘  │
│                                                  │
│  关键词 (可编辑 chips)                           │
│  ┌───────────────────────────────────────────┐  │
│  │ 验证码关键词  [captcha] [verify] [yzm] ... │  │
│  │ 输入框关键词 [code] [captcha] ...          │  │
│  │ 滑块关键词    [geetest] [nc_] [slider] ... │  │
│  │ 点选关键词    [click] [select] [点选] ...  │  │
│  │ 排除模式      [avatar] [logo] [icon] ...  │  │
│  └───────────────────────────────────────────┘  │
│                                                  │
│  站点黑名单                                      │
│  ┌───────────────────────────────────────────┐  │
│  │ [example.com] [another.com] [+ 添加]      │  │
│  └───────────────────────────────────────────┘  │
└─────────────────────────────────────────────────┘
```

#### 识别引擎 (Engine Hub) — 内部 tabs

**Tab 1: 引擎中心**

```
┌─────────────────────────────────────────────────┐
│  模型中心                    存储: 12MB / 512MB  │
│  [任务分类 ▼: 全部|OCR|分类|检测|VLM|云端]       │
│  [下载源 ▼: HF镜像|魔搭|HuggingFace]            │
├─────────────────────────────────────────────────┤
│  ┌─ ddddocr CRNN (内置) ─────────────────────┐  │
│  │  OCR  2.1MB  [已安装 ✓]                   │  │
│  └───────────────────────────────────────────┘  │
│  ┌─ PP-OCRv6 tiny ──────────────────────────┐  │
│  │  OCR  6.3MB  [未安装]  [下载]            │  │
│  │  ▸ 包含文件: det.onnx (1.8MB) rec.onnx.. │  │
│  └───────────────────────────────────────────┘  │
│  ┌─ reCAPTCHA 57 类分类器 ──────────────────┐  │
│  │  分类  12MB  [下载中 45%] [暂停] [取消]  │  │
│  └───────────────────────────────────────────┘  │
│  ...                                            │
└─────────────────────────────────────────────────┘
```

**Tab 2: OCR**

```
┌─────────────────────────────────────────────────┐
│  OCR 引擎                                       │
│  ┌───────────────────────────────────────────┐  │
│  │ Active Engine  [ddddocr CRNN ▼]          │  │
│  │  - ddddocr CRNN (内置, WASM)             │  │
│  │  - PP-OCRv6 tiny (WebGPU)               │  │
│  │  - PP-OCRv6 small (WebGPU)              │  │
│  │  - 自定义模型...                        │  │
│  │                                           │  │
│  │ Fallback Engine [PP-OCRv6 tiny ▼]       │  │
│  │  (主引擎失败时自动切换)                   │  │
│  │                                           │  │
│  │ 计算后端     [WASM | WebGPU]             │  │
│  │ 预处理       [simple | standardize]      │  │
│  │ 输入高度     [64] px                     │  │
│  │ 字符集       [auto | 自定义...]          │  │
│  └───────────────────────────────────────────┘  │
│                                                  │
│  测试运行                                       │
│  ┌───────────────────────────────────────────┐  │
│  │ [上传图片]  [预览]                         │  │
│  │ [开始识别]  [停止]                         │  │
│  │ 结果: "abc123"  置信度: 0.97  耗时: 45ms  │  │
│  └───────────────────────────────────────────┘  │
│                                                  │
│  自定义模型                                     │
│  ┌───────────────────────────────────────────┐  │
│  │ [上传 ONNX]  [上传 charsets.json]         │  │
│  │ 模型名: [________]  字符集: [________]    │  │
│  └───────────────────────────────────────────┘  │
└─────────────────────────────────────────────────┘
```

**Tab 3: 图像分类 (reCAPTCHA/hCaptcha)**

```
┌─────────────────────────────────────────────────┐
│  图像分类引擎                                   │
│  ┌───────────────────────────────────────────┐  │
│  │ Active Engine  [reCAPTCHA 57 类 ▼]       │  │
│  │  - reCAPTCHA 57 类 (YOLO11x-cls, 224px)  │  │
│  │  - hCaptcha (YOLOv8n-cls)               │  │
│  │  - 自定义...                            │  │
│  │                                           │  │
│  │ 计算后端     [WASM | WebGPU]             │  │
│  │ 输入尺寸     [224] px                    │  │
│  │ 置信度阈值   [0.5]                       │  │
│  │                                           │  │
│  │ Fallback     [VLM | 云端 API | 无]       │  │
│  │  (未知类别时的降级策略)                    │  │
│  └───────────────────────────────────────────┘  │
│                                                  │
│  测试运行                                       │
│  ┌───────────────────────────────────────────┐  │
│  │ [上传 3×3 网格图]  [预览]                  │  │
│  │ 目标类别: [traffic lights ▼]              │  │
│  │ [开始分类]                                │  │
│  │ 结果: tiles [0,2,5,7] 匹配  耗时: 120ms  │  │
│  └───────────────────────────────────────────┘  │
└─────────────────────────────────────────────────┘
```

**Tab 4: 检测/分割 (滑块/点选)**

```
┌─────────────────────────────────────────────────┐
│  检测/分割引擎                                  │
│  ┌───────────────────────────────────────────┐  │
│  │ 检测引擎   [ddddocr YOLOX ▼]             │  │
│  │ 分割引擎   [YOLOv8s-seg ▼]              │  │
│  │ 计算后端   [WASM | WebGPU]               │  │
│  │ NMS 阈值   [0.45]                        │  │
│  │ 检测阈值   [0.1]                         │  │
│  └───────────────────────────────────────────┘  │
│                                                  │
│  测试运行                                       │
│  ┌───────────────────────────────────────────┐  │
│  │ [上传图片]  [预览]  [开始检测]            │  │
│  │ 结果: 3 个框  耗时: 80ms                  │  │
│  │ [canvas 显示检测框]                       │  │
│  └───────────────────────────────────────────┘  │
└─────────────────────────────────────────────────┘
```

**Tab 5: VLM (大模型)**

```
┌─────────────────────────────────────────────────┐
│  视觉语言模型 (零样本/新类型)                    │
│  ┌───────────────────────────────────────────┐  │
│  │ 模型       [Qwen2.5-VL 0.5B ▼]          │  │
│  │  本地 (GGUF, WebLLM)                     │  │
│  │  云端 (OpenAI-compatible API)            │  │
│  │                                           │  │
│  │ 计算后端   [WebGPU | WASM]               │  │
│  │ Max Tokens [256]                          │  │
│  │                                           │  │
│  │ Prompt 模板  [编辑 ▼]                    │  │
│  │ ┌─────────────────────────────────────┐  │  │
│  │ │ You are a CAPTCHA solver.           │  │  │
│  │ │ Question: {{question}}              │  │  │
│  │ │ Image: {{image}}                    │  │  │
│  │ │ Options: {{options}}                │  │  │
│  │ │ Respond with the index number only. │  │  │
│  │ └─────────────────────────────────────┘  │  │
│  │ [恢复默认]                                │  │
│  └───────────────────────────────────────────┘  │
│                                                  │
│  测试运行                                       │
│  ┌───────────────────────────────────────────┐  │
│  │ [上传图片]  问题: [________]              │  │
│  │ [开始推理]                                │  │
│  │ 结果: "3"  耗时: 2.3s                    │  │
│  └───────────────────────────────────────────┘  │
└─────────────────────────────────────────────────┘
```

**Tab 6: 云端 API**

```
┌─────────────────────────────────────────────────┐
│  云端求解 API (付费 fallback)                   │
│  ┌───────────────────────────────────────────┐  │
│  │ 服务商     [2Captcha ▼]                  │  │
│  │  - 2Captcha                               │  │
│  │  - CapSolver                              │  │
│  │  - NopeCHA                                │  │
│  │  - Mistral Vision                         │  │
│  │  - 自定义 (OpenAI-compatible)             │  │
│  │                                           │  │
│  │ API Key    [________________]             │  │
│  │ 超时       [30] s                         │  │
│  │ 重试       [2] 次                         │  │
│  │                                           │  │
│  │ 启用场景   [☑ reCAPTCHA] [☑ hCaptcha]    │  │
│  │           [☐ 图片文字] [☐ 滑块]          │  │
│  │  (仅在本地引擎失败时调用)                  │  │
│  └───────────────────────────────────────────┘  │
│                                                  │
│  测试运行                                       │
│  ┌───────────────────────────────────────────┐  │
│  │ [上传图片]  类型: [reCAPTCHA ▼]          │  │
│  │ [开始求解]                                │  │
│  │ 结果: "abc"  耗时: 1.2s  费用: $0.003   │  │
│  └───────────────────────────────────────────┘  │
└─────────────────────────────────────────────────┘
```

#### 填写 (Auto-Fill)

```
┌─────────────────────────────────────────────────┐
│  填写设置                                        │
│  ┌───────────────────────────────────────────┐  │
│  │ 填写模式       [typewriter | instant]     │  │
│  │ typewriter 间隔 [100] ms (50-300)        │  │
│  │ 保留焦点       [开关]  默认开             │  │
│  │ 自动提交       [开关]  默认关             │  │
│  │ 提交延迟       [500] ms                  │  │
│  │ 自动勾选协议   [开关]  默认关             │  │
│  │ 协议选择器     [input[type=checkbox]]     │  │
│  └───────────────────────────────────────────┘  │
│                                                  │
│  数学验证码                                      │
│  ┌───────────────────────────────────────────┐  │
│  │ 自动计算       [开关]  默认开             │  │
│  │ 输出模式       [结果 | 算式 | 两者]      │  │
│  │ 支持运算符     [+ - × ÷ ^ ()]           │  │
│  └───────────────────────────────────────────┘  │
└─────────────────────────────────────────────────┘
```

#### 交互辅助 (Interactive Assist)

```
┌─────────────────────────────────────────────────┐
│  滑块/拼图                                       │
│  ┌───────────────────────────────────────────┐  │
│  │ 启用           [开关]  默认开             │  │
│  │ 拖拽速度       [normal ▼]                │  │
│  │  - fast (300-500ms)                      │  │
│  │  - normal (500-1000ms)                   │  │
│  │  - cautious (1000-2000ms)                │  │
│  │ 缺口检测       [模板匹配 | YOLO]         │  │
│  │ 最大重试       [3] 次                    │  │
│  └───────────────────────────────────────────┘  │
│                                                  │
│  点选文字                                        │
│  ┌───────────────────────────────────────────┐  │
│  │ 启用           [开关]  默认开             │  │
│  │ 点击间隔       [250] ms (100-500)        │  │
│  │ 最大重试       [3] 次                    │  │
│  └───────────────────────────────────────────┘  │
│                                                  │
│  reCAPTCHA / hCaptcha                            │
│  ┌───────────────────────────────────────────┐  │
│  │ checkbox 辅助  [开关]  默认开             │  │
│  │ 图片网格辅助  [开关]  默认开             │  │
│  │ 区域选择辅助  [开关]  默认关 (v2)       │  │
│  │ 多选题辅助    [开关]  默认关 (v2)       │  │
│  │ 最大重试       [3] 次                    │  │
│  │ 重试间隔       [2000] ms                 │  │
│  └───────────────────────────────────────────┘  │
│                                                  │
│  Cloudflare Turnstile                            │
│  ┌───────────────────────────────────────────┐  │
│  │ 辅助点击     [开关]  默认关              │  │
│  │ (非 ML, 仅模拟人类交互)                    │  │
│  └───────────────────────────────────────────┘  │
│                                                  │
│  调试                                            │
│  ┌───────────────────────────────────────────┐  │
│  │ 调试覆盖层   [开关]  显示检测框/轨迹      │  │
│  │ 日志级别     [info | debug | verbose]     │  │
│  └───────────────────────────────────────────┘  │
└─────────────────────────────────────────────────┘
```

#### 站点规则 (Site Rules)

```
┌─────────────────────────────────────────────────┐
│  规则列表                    [+ 添加规则]       │
│  ┌───────────────────────────────────────────┐  │
│  │ example.com  滑块  [编辑] [删除]         │  │
│  │  URL 匹配: origin-path                    │  │
│  │  验证码选择器: .geetest_slider            │  │
│  │  输入选择器:   #captcha-input             │  │
│  │  拖拽速度:     cautious                   │  │
│  │  延迟:         1000ms                     │  │
│  └───────────────────────────────────────────┘  │
│  ┌───────────────────────────────────────────┐  │
│  │ another.com  图片文字  [编辑] [删除]     │  │
│  │  ...                                       │  │
│  └───────────────────────────────────────────┘  │
│                                                  │
│  规则订阅                                        │
│  ┌───────────────────────────────────────────┐  │
│  │ 订阅 URL   [https://.../rules.json]      │  │
│  │ 自动更新   [30] 分钟                      │  │
│  │ [测试连接]  [立即更新]                    │  │
│  └───────────────────────────────────────────┘  │
└─────────────────────────────────────────────────┘
```

#### 统计与诊断 (Stats & Diagnostics)

```
┌─────────────────────────────────────────────────┐
│  识别统计                                        │
│  ┌───────────────────────────────────────────┐  │
│  │ 站点          类型    成功  失败  平均耗时 │  │
│  │ example.com   滑块    12    2    800ms    │  │
│  │ another.com   文字    45    3    120ms    │  │
│  │ google.com    reCAP   8     1    1.2s     │  │
│  └───────────────────────────────────────────┘  │
│  [清除统计]                                      │
│                                                  │
│  诊断导出                                        │
│  ┌───────────────────────────────────────────┐  │
│  │ [导出 JSON]  包含: 设置/统计/日志/模型状态│  │
│  └───────────────────────────────────────────┘  │
└─────────────────────────────────────────────────┘
```

### 6.4 设置存储

```typescript
// 参考 kiss-translator: 单一 blob + 版本迁移
interface Settings {
  version: number;  // 当前 = 1

  // 总览
  autoDetect: boolean;
  autoFill: boolean;
  fillMode: "typewriter" | "instant";
  semiAuto: boolean;
  autoSubmit: boolean;
  autoCheckAgreement: boolean;
  preserveFocus: boolean;
  theme: "auto" | "light" | "dark";
  lang: "zh" | "en";

  // 检测
  scanIntervalMs: number;
  deepScan: boolean;
  minSize: { w: number; h: number };
  maxSize: { w: number; h: number };
  keywords: {
    captcha: string[];
    input: string[];
    slider: string[];
    clickSelect: string[];
    exclude: string[];
  };
  siteBlacklist: string[];

  // 引擎
  engines: {
    ocr: { active: string; fallback: string; backend: string; preprocess: string };
    classifier: { active: string; fallback: string; backend: string; threshold: number };
    detection: { active: string; backend: string; nms: number; threshold: number };
    vlm: { model: string; backend: string; maxTokens: number; prompt: string };
    cloud: { provider: string; apiKey: string; timeout: number; retry: number; scenarios: string[] };
  };

  // 填写
  typewriterIntervalMs: number;
  submitDelayMs: number;
  agreementSelectors: string[];
  math: { autoCalculate: boolean; outputMode: string; operators: string };

  // 交互
  slider: { enabled: boolean; speed: string; detection: string; maxRetry: number };
  clickSelect: { enabled: boolean; intervalMs: number; maxRetry: number };
  recaptcha: { checkbox: boolean; grid: boolean; maxRetry: number; retryDelayMs: number };
  hcaptcha: { grid: boolean; areaSelect: boolean; multipleChoice: boolean };
  turnstile: { assistClick: boolean };
  debug: { overlay: boolean; logLevel: string };

  // 站点规则
  siteRules: SiteRule[];
  ruleSubscriptions: { url: string; intervalMin: number }[];
}

// 存储: chrome.storage.local, key = "captcha_solver_settings_v1"
// 迁移: normalizeStoredSetting() — 版本化, 旧版本自动迁移
// 热更新: storage.onChanged → content script / offscreen 立即生效
```

---

## 7. Popup 设计

```
┌─────────────────────────────────────────┐
│  Captcha Solver              [⚙ 设置]  │
├─────────────────────────────────────────┤
│  当前页面: example.com                   │
│                                          │
│  检测到: 1 个验证码                      │
│  ┌──────────────────────────────────┐   │
│  │ [验证码图片预览]                  │   │
│  │ 类型: 滑块                        │   │
│  │ 状态: 等待处理                    │   │
│  └──────────────────────────────────┘   │
│                                          │
│  [🔍 识别]  [⏸ 暂停]  [▶ 自动]         │
│                                          │
│  最近: 3 成功 / 1 失败 (今天)           │
└─────────────────────────────────────────┘
```

- **识别**：手动触发当前页面的验证码识别
- **暂停/自动**：切换 auto-detect 开关
- **预览**：显示检测到的验证码图片
- **快捷操作**：复制结果、选择输入框

---

## 8. 右键菜单

```
图片右键 → "识别此验证码"
  → 提取图片 → OCR → 复制结果到剪贴板
  → 如果有关联输入框 → 自动填写
```

---

## 9. 版本规划

### v1.0 — 核心可用

- [x] 架构: MV3 + content script + service worker + offscreen
- [x] 检测: 关键词扫描 + 尺寸门控 + iframe 支持
- [x] OCR: ddddocr CRNN (内置) + PaddleOCR (可选下载)
- [x] 数学: 表达式解析 + 自动计算
- [x] 滑块: 模板匹配 + Bézier 人类化拖拽 (Plesner 2024 验证)
- [x] 点选: YOLOX 检测 + 逐框 OCR + 顺序点击
- [x] reCAPTCHA: checkbox 辅助 + 3×3 网格 (YOLO26n-cls) + 4×4 网格 (EfficientNet-B1)
- [x] hCaptcha: 图片网格 (YOLO26n-cls)
- [x] MTCaptcha: OCR (ddddocr)
- [x] 感知哈希缓存 (Tier 0, CaptchaRaptor 模式)
- [x] 填写: typewriter/instant + 框架修补
- [x] 设置页: 完整 UI (所有 tabs)
- [x] 引擎中心: Catalog + 下载管理器 + 模型池
- [x] 云端 API: 2Captcha (可选 fallback)
- [x] 站点规则: 基本 CRUD
- [x] Popup + 右键菜单
- [x] i18n: zh_CN + en

### v1.1 — 零样本 + 增强

- [ ] CLIP ViT-B/32 零样本 (Tier 2, 15MB, WASM)
- [ ] hCaptcha 区域选择 (YOLO26s-seg, 42MB)
- [ ] hCaptcha 多选题 (CLIP 零样本)
- [ ] VLM: SmolVLM-256M (180MB, opt-in, WebGPU) + Qwen3.5-VL (2.5GB, opt-in)
- [ ] 更多云端 API (CapSolver, NopeCHA, Mistral Vision)
- [ ] 规则订阅 (远程 JSON 包)
- [ ] 统计面板增强

### v2.0 — 扩展

- [ ] Qwen3.5-VL (2.5GB, opt-in, WebGPU, transformers.js 4.3)
- [ ] Cloudflare Turnstile 辅助
- [ ] 音频验证码 (ASR)
- [ ] Firefox 支持 (event page 推理)
- [ ] Tampermonkey 油猴脚本
- [ ] 自定义模型训练工具
- [ ] 云同步 (WebDAV/Gist)

---

## 10. 关键参考

| 项目 | 参考内容 | 链接 |
|---|---|---|
| Mieru-OCR | 架构 (MV3+offscreen+ddddocr)、检测、填写、滑块、点选 | github.com/MakotoArai-CN/Mieru-OCR |
| kiss-translator | 设置页 (sidebar+tabs)、Catalog、下载管理器、Prompt 模板、i18n | github.com/fishjar/kiss-translator |
| Plesner et al. 2024 | YOLOv8-cls 13 类 reCAPTCHA, 100% 求解率, top-5 99.5%, Bézier 轨迹 | arxiv.org/abs/2409.08831 |
| YOLO26 (2026-01) | 最新 YOLO, NMS-free 架构, 更快更准, @ultralytics/yolo npm 包 | docs.ultralytics.com/models/yolo26 |
| CaptchaRaptor | 生产 Chrome 扩展, EfficientNet-B1 + 感知哈希缓存 + SQLite | github.com/CaptchaRaptor/captchaplugin |
| hcaptcha-challenger | hCaptcha 模型 (YOLO/ResNet/ViT/CLIP), MoE 架构, 2.6k stars | github.com/QIN2DIM/hcaptcha-challenger |
| recaptcha_ia_solver | YOLOv8s-cls + OIV7 fallback, 9-10/10 准确率 | github.com/cateyelow/recaptcha_ia_solver |
| waguriagentic/captcha-solver | Hybrid (YOLO + Mistral Vision) 架构 | github.com/waguriagentic/captcha-solver |
| ddddocr_web | ddddocr ONNX/WASM 移植 | github.com/lyc8503/ddddocr_web |
| 1simo/recaptcha-classification-57k-224 | reCAPTCHA 57 类 YOLO11x-cls 224px 模型 | huggingface.co/1simo/recaptcha-classification-57k-224 |
| CAPTURE (2025) | 11 LVLM × 25 子类型 benchmark, VLM 零样本 ~50-80% | arxiv.org/abs/2512.11323 |
| VIPER Strike (2026) | GPT-4o 零样本 reCAPTCHA 50%, 4.1s/solve | arxiv.org/abs/2601.06461 |
| @ultralytics/yolo (npm) | 官方浏览器 YOLO 包, WebGPU/WASM, Rust 预处理, YOLO26 支持 | github.com/ultralytics/inference |
| Qwen3.5-VL (transformers.js 4.3) | 最新 VLM, 2026-03 支持, 比 Qwen2.5-VL 更准 | github.com/huggingface/transformers.js/pull/1551 |

---

## 11. 技术风险与对策

| 风险 | 影响 | 对策 |
|---|---|---|
| WASM 冷启动 2-4s | 首次识别慢 | offscreen 预加载 ddddocr; 其他模型按需下载 |
| 合成事件 isTrusted=false | 行为指纹类验证码可能拒绝 | Bézier 人类化轨迹 (Plesner 2024 验证) + VPN; 不承诺 100% 通过 |
| hCaptcha/reCAPTCHA 频繁更换 challenge 类型 | YOLO 模型过时 | CLIP 零样本 (Tier 2) + VLM (Tier 3) + 云端 API fallback |
| OPFS 存储限制 (~100MB) | 大模型存不下 | 按需下载+卸载; VLM 做 opt-in; 云端 API 作为大模型替代 |
| 跨域 iframe 图片 tainted | canvas 无法读取 | background fetch (扩展 origin 免 CORS) |
| React/Vue 框架绑定 | 填写后状态不同步 | native setter + InputEvent + _valueTracker 修补 |
| VLM 零样本准确率仅 50-80% | 复杂验证码可能失败 | VLM 只做 fallback, 主力用 fine-tuned YOLO (99.5%) |
| onnxruntime-web WASM 多 session 限制 | 大模型 + YOLO 共存失败 | YOLO 用 WebGPU + VLM 用 WASM 分离; 或 VLM 用 transformers.js |
| Chrome ArrayBuffer 2GB 上限 | 2.9GB VLM 无法一次性加载 | 分块加载或 WebGPU buffer; 或选 SmolVLM-256M (180MB) |
