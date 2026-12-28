// 全项目的类型单一事实来源。

import type { VisionService } from "./vision-providers";

// ---------- 验证码检测 ----------

export type CaptchaType =
  | "text" // 图片文字
  | "math" // 数学表达式
  | "slider" // 滑块/拼图
  | "click-select" // 点选文字
  | "recaptcha" // reCAPTCHA v2
  | "hcaptcha"
  | "mtcaptcha"
  | "turnstile"
  | "unknown";

export interface DetectedCaptcha {
  type: CaptchaType;
  element: HTMLElement;
  image?: HTMLImageElement | HTMLCanvasElement;
  input?: HTMLInputElement;
  iframe?: HTMLIFrameElement;
  sliderHandle?: HTMLElement;
  sliderTrack?: HTMLElement;
  promptText?: string;
}

// ---------- 引擎 ----------

export type EngineTask =
  | "ocr"
  | "detection"
  | "classification"
  | "segmentation"
  | "vlm"
  | "cloud-api";

export type EngineRuntime =
  | "onnx-wasm"
  | "onnx-webgpu"
  | "transformers"
  | "wllama"
  | "cloud";

export interface Engine<TInput, TOutput> {
  readonly id: string;
  readonly task: EngineTask;
  readonly runtime: EngineRuntime;
  load(): Promise<void>;
  unload(): Promise<void>;
  infer(input: TInput): Promise<TOutput>;
  isLoaded(): boolean;
}

export interface OcrResult {
  text: string;
  confidence: number;
  elapsedMs: number;
}

export interface BoundingBox {
  x: number;
  y: number;
  w: number;
  h: number;
  label: string;
  confidence: number;
}

export interface DetectionResult {
  boxes: BoundingBox[];
  elapsedMs: number;
}

export interface OcrEngine extends Engine<Blob, OcrResult> {
  readonly charset: string[];
}

// ---------- 模型目录 ----------

export type ModelSourceKind =
  | "github"
  | "huggingface"
  | "hf-mirror"
  | "modelscope"
  | "ghproxy"
  | "ghfast";

/** 单个文件的下载地址。按源类型给出，缺省的源在下载时跳过。 */
export type SourceUrls = Partial<Record<ModelSourceKind, string>>;

export interface ModelFile {
  /** 相对路径，也作为 OPFS 内的存储路径 */
  path: string;
  size: number;
  sha256?: string;
  urls: SourceUrls;
}

export interface ModelManifest {
  id: string;
  name: string;
  task: EngineTask;
  runtime: EngineRuntime;
  backend: ("wasm" | "webgpu")[];
  /** 随扩展打包（不走下载管线） */
  builtin?: boolean;
  /** 非默认下载，需要用户手动确认 */
  optIn?: boolean;
  description?: string;
  inputSize?: number;
  classes?: string[];
  files: ModelFile[];
}

export type DownloadStatus =
  | "idle"
  | "downloading"
  | "paused"
  | "verifying"
  | "done"
  | "error";

export interface ModelDownloadState {
  modelId: string;
  status: DownloadStatus;
  /** 0-1 */
  progress: number;
  downloadedBytes: number;
  totalBytes: number;
  error?: string;
}

// ---------- 设置 ----------

export interface Settings {
  version: number;

  autoDetect: boolean;
  autoFill: boolean;
  fillMode: "typewriter" | "instant";
  semiAuto: boolean;
  autoSubmit: boolean;
  preserveFocus: boolean;
  theme: "auto" | "light" | "dark";
  lang: "zh" | "en";

  /** 验证码类型开关：false 则该类型不检测不求解 */
  captchaTypes: {
    /** 图片文字/数学验证码（OCR） */
    textOcr: boolean;
    recaptcha: boolean;
    hcaptcha: boolean;
    /** 中文点选（按顺序点击汉字/图标） */
    clickSelect: boolean;
    /** 滑块/旋转拼图 */
    slider: boolean;
  };

  /** 视觉识别后端：remote=云端 OpenAI 兼容服务；local=本地 transformers.js VLM */

  scanIntervalMs: number;
  deepScan: boolean;
  /** 页面上是否显示求解状态提示（overlay + chip）。默认关：误检时视觉噪音大于价值 */
  showSolveIndicator: boolean;
  /** 用已配置的视觉模型复核检测候选，过滤误识别。服务不可用时自动回退原行为 */
  visionVerify: boolean;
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
  /** 站点规则：按 host 覆盖行为 */
  siteRules: Record<string, {
    mode: "auto" | "manual" | "disabled";
    /** 自定义验证码图片 CSS 选择器（可选） */
    imageSelector?: string;
    /** 自定义输入框 CSS 选择器（可选） */
    inputSelector?: string;
  }>;

  engines: {
    ocr: { active: string; fallback: string; backend: "wasm" | "webgpu" };
    classifier: { active: string; backend: "wasm" | "webgpu"; threshold: number };
    detection: { active: string; backend: "wasm" | "webgpu"; threshold: number };
  };

  /** 云端视觉 LLM 服务实例列表（kiss-translator 式多实例） */
  visionServices: VisionService[];
  /** 当前激活的视觉服务 id */
  activeVisionServiceId: string;

  /** 下载源优先级，靠前者优先 */
  sourceOrder: ModelSourceKind[];

  typewriterIntervalMs: number;
  math: { autoCalculate: boolean };

  debug: { overlay: boolean; logLevel: "info" | "debug" | "verbose" };
}

export interface CdpDragRequest {
  type: "cdp-drag";
  requestId: string;
  /** 相对发送者 iframe 视口的 CSS px 坐标 */
  from: { x: number; y: number };
  to: { x: number; y: number };
}

export interface CdpDragResponse {
  type: "cdp-drag-result";
  requestId: string;
  ok: boolean;
  error?: string;
}

// ---------- 消息协议 ----------
// content / popup / options → background → offscreen

export interface SolveOcrRequest {
  type: "solve-ocr";
  requestId: string;
  /** dataURL；跨域图片由 content 先走 fetch-image 转换 */
  dataUrl: string;
  /** 若为数学验证码，后台在 OCR 结果上再做一次表达式计算 */
  math?: boolean;
}

export interface SolveOcrResponse {
  type: "solve-ocr-result";
  requestId: string;
  ok: boolean;
  text?: string;
  confidence?: number;
  elapsedMs?: number;
  error?: string;
}

export interface FetchImageRequest {
  type: "fetch-image";
  url: string;
}

export interface FetchImageResponse {
  type: "fetch-image-result";
  ok: boolean;
  dataUrl?: string;
  error?: string;
}

export interface DownloadModelRequest {
  type: "model-download";
  modelId: string;
  action: "start" | "pause" | "resume" | "cancel";
}

export interface ModelCheckRequest {
  type: "model-check";
  modelId: string;
}

export interface ModelStateChanged {
  type: "model-state-changed";
  state: ModelDownloadState;
}

export interface TestOcrRequest {
  type: "test-ocr";
  dataUrl: string;
}

export interface ContentStateRequest {
  type: "content-get-state";
}

export interface ContentStateResponse {
  type: "content-state";
  host: string;
  captchaCount: number;
  lastResult?: { text: string; elapsedMs: number; at: number };
}

export interface SolveVisualRequest {
  type: "solve-visual";
  requestId: string;
  /** dataURL 图片 */
  dataUrl: string;
  /** 视觉任务提示词 */
  prompt: string;
}

export interface SolveVisualResponse {
  type: "solve-visual-result";
  requestId: string;
  ok: boolean;
  text?: string;
  error?: string;
}

/** 用未保存的草稿配置测试连通性/拉模型列表 */
export interface VisionServiceProbeRequest {
  type: "vision-service-probe";
  requestId: string;
  action: "test" | "models";
  service: VisionService;
}

export interface VisionServiceProbeResponse {
  type: "vision-service-probe-result";
  requestId: string;
  ok: boolean;
  /** test：模型返回的文本样例；models：模型 id 列表 */
  text?: string;
  models?: string[];
  elapsedMs?: number;
  error?: string;
}

/** iframe 内 content 请求截取自己视口区域（绕过跨域 canvas 污染） */
export interface CaptureRegionRequest {
  type: "capture-region";
  requestId: string;
}

export interface CaptureRegionResponse {
  type: "capture-region-result";
  requestId: string;
  ok: boolean;
  /** 裁剪后的 dataURL，即本 frame 视口的完整截图 */
  dataUrl?: string;
  error?: string;
}

/** SW 转发给顶层 frame：查询指定 src 的 iframe 在视口中的位置 */
export interface FrameRectRequest {
  type: "get-iframe-rect";
  requestId: string;
  /** 发起方 frame 的 URL，用于匹配 iframe.src */
  frameUrl: string;
}

export interface FrameRectResponse {
  type: "iframe-rect";
  requestId: string;
  found: boolean;
  rect?: { x: number; y: number; w: number; h: number };
  dpr?: number;
}

export type RuntimeMessage =
  | SolveOcrRequest
  | SolveVisualRequest
  | VisionServiceProbeRequest
  | CaptureRegionRequest
  | FrameRectRequest
  | FetchImageRequest
  | DownloadModelRequest
  | ModelCheckRequest
  | TestOcrRequest
  | ContentStateRequest
  | { type: "ocr-warmup" }
  | CdpDragRequest

// ---------- 统计 ----------

export interface SiteStat {
  host: string;
  captchaType: CaptchaType;
  success: number;
  failure: number;
  totalElapsedMs: number;
}
