# Captcha Solver

[English](README.md) | 简体中文

一个 Chrome 扩展：自动检测网页中的验证码并就地求解——图形验证码由浏览器内的本地 OCR 引擎离线识别，reCAPTCHA/hCaptcha 图像网格通过你自己配置的视觉 AI 服务处理。

![图形验证码识别效果](docs/screenshots/1-image-captcha-solved.png)

## 功能

- **图形验证码**——自动检测、识别并填写。OCR 引擎（ddddocr CRNN，ONNX/WASM）完全在浏览器内运行。模型首次下载后纯离线工作，验证码图片永不离开你的设备。
- **算术验证码**——读出题目后填入计算结果，而不是题目原文。
- **reCAPTCHA v2 / hCaptcha 图像网格**——通过可插拔的视觉 AI 后端识别目标（红绿灯、巴士、人行横道……）并自动点选。需要自备 API Key。

![reCAPTCHA 网格点选](docs/screenshots/2-recaptcha-grid-solving.png)

- **滑块拼图**——本地图像分析定位缺口，以贝塞尔曲线拟人轨迹拖动。
- **拟人化输入**——逐字符输入节奏，框架感知填写（兼容 React 受控输入框）。
- **双语界面**——中英文，自动跟随浏览器语言。
- **站点黑名单**——可以在不想用的网站上停用。

不支持：reCAPTCHA v3 / invisible / enterprise。

## 隐私

本地优先。图形验证码识别 100% 离线，不收集任何数据，无遥测，无追踪。

唯一会出设备的数据：当你主动配置了云端视觉 AI 服务时，网格挑战的图片会发送到你选择的端点。详见 [PRIVACY.md](PRIVACY.md)。

## 视觉 AI 后端

网格挑战需要自备后端——扩展不内置任何 Key，也不经过我们的服务器：

- 阿里云百炼、智谱、硅基流动、OpenAI、Gemini、Claude、OpenRouter
- 自部署：Ollama、vLLM，或任何 OpenAI 兼容端点
- 浏览器内运行的本地多模态模型（WebGPU/WASM，实验性）

支持配置多个 Key 轮询。入口：设置页 → 视觉服务。

## 安装

### 从源码构建

```bash
corepack pnpm install
corepack pnpm build
```

然后打开 Chrome：`chrome://extensions` → 开启开发者模式 → "加载已解压的扩展程序" → 选择 `dist/`。

打开设置页，进入模型中心下载 OCR 模型（约 29 MB；多个镜像源可选，国内用户默认走魔搭）。

## 开发

```bash
corepack pnpm dev    # vite 开发服务器，带 HMR
corepack pnpm build  # 类型检查 + 生产构建到 dist/
corepack pnpm test   # vitest 单元测试
```

目录结构：

```
src/
├── core/            平台无关逻辑（可单测）
│                    检测、图片提取、OCR、自动填写、轨迹、
│                    模型目录/下载/池化、视觉服务接入
├── extension/
│   ├── background/  service worker —— 编排与消息中转
│   ├── content/     content script —— 检测与求解界面
│   ├── offscreen/   offscreen 文档 —— onnxruntime-web 推理宿主
│   ├── popup/       工具栏弹窗
│   └── options/     设置页 SPA（React）
└── shared/          存储适配、i18n
```

架构设计与权衡记录在 [DESIGN.md](DESIGN.md)。

## 权限说明

扩展申请了较多权限，原因是验证码出现在任意网站上，且交互式验证码会校验输入的真实性：

- `<all_urls>`——检测必须能运行在任何出现验证码的页面
- `debugger`——滑块/点选挑战会拒绝合成事件（`isTrusted`）；仅在求解进行中 attach，结束后立即 detach
- `offscreen`——WASM 推理需要 service worker 中不可用的 DOM API
- `unlimitedStorage`——OCR 模型缓存于 OPFS

## 许可证

[MIT](LICENSE)
