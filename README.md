# Captcha Solver

A Chrome extension that detects CAPTCHAs on web pages and solves them in place — image CAPTCHAs with a local OCR engine that runs entirely offline, reCAPTCHA/hCaptcha image grids through vision AI services you configure yourself.

![image captcha solved](docs/screenshots/1-image-captcha-solved.png)

## Features

- **Image CAPTCHAs** — detected, recognized and filled automatically. The OCR engine (ddddocr CRNN, ONNX/WASM) runs inside the browser. After a one-time model download it works fully offline; CAPTCHA images never leave your device.
- **Arithmetic CAPTCHAs** — reads the question and enters the evaluated answer.
- **reCAPTCHA v2 / hCaptcha image grids** — identifies targets (traffic lights, buses, crosswalks…) through a pluggable vision AI backend and clicks the tiles. Requires your own API key.

![recaptcha grid](docs/screenshots/2-recaptcha-grid-solving.png)

- **Slider puzzles** — local image analysis locates the gap, then drags with a human-like Bézier trajectory.
- **Human-like input** — per-character typing rhythm, framework-aware filling (works with React-controlled inputs).
- **Bilingual UI** — Chinese and English, follows the browser language.
- **Site blacklist** — disable the extension where you don't want it.

Not supported: reCAPTCHA v3 / invisible / enterprise.

## Privacy

Local-first. Image CAPTCHA recognition is 100% offline. Nothing is collected, no telemetry, no tracking.

The only case anything leaves the device: when you explicitly configure a cloud vision AI service for grid challenges, grid images are sent to the endpoint you chose. See [PRIVACY.md](PRIVACY.md).

## Vision AI backends

For reCAPTCHA/hCaptcha grids you bring your own backend — the extension does not ship keys or route through any server of ours:

- Alibaba Cloud Bailian, Zhipu, SiliconFlow, OpenAI, Gemini, Claude, OpenRouter
- Self-hosted: Ollama, vLLM, or any OpenAI-compatible endpoint
- Local multimodal models running in the browser via WebGPU/WASM (experimental)

Multiple keys can be pooled for rotation. Configuration lives in Settings → Vision services.

## Install

### From source

```bash
corepack pnpm install
corepack pnpm build
```

Then in Chrome: `chrome://extensions` → enable Developer mode → "Load unpacked" → select `dist/`.

Open the settings page, go to the model hub and download the OCR model (~29 MB; multiple mirror sources selectable, including ModelScope for users in China).

## Development

```bash
corepack pnpm dev    # vite dev server with HMR
corepack pnpm build  # type-check + production build into dist/
corepack pnpm test   # vitest unit tests
```

Layout:

```
src/
├── core/            platform-independent logic (unit-testable)
│                    detection, extraction, OCR, auto-fill, trajectory,
│                    model catalog/download/pool, vision providers
├── extension/
│   ├── background/  service worker — orchestration, messaging
│   ├── content/     content script — detection, solving UI overlay
│   ├── offscreen/   offscreen document — onnxruntime-web inference host
│   ├── popup/       toolbar popup
│   └── options/     settings SPA (React)
└── shared/          storage adapter, i18n
```

The architecture and the reasoning behind it are documented in [DESIGN.md](DESIGN.md).

## Notes on permissions

The extension requests broad permissions because CAPTCHAs appear on arbitrary sites and interactive challenges verify input authenticity:

- `<all_urls>` — detection must run wherever a CAPTCHA appears
- `debugger` — slider/click challenges reject synthetic events (`isTrusted`); used only during active solving, detached immediately after
- `offscreen` — WASM inference needs DOM APIs unavailable in service workers
- `unlimitedStorage` — the OCR model is cached in OPFS

## License

[MIT](LICENSE)

---

## 中文简介

本地优先的验证码自动识别扩展。图形验证码由浏览器内的本地 OCR 引擎离线识别，图片不出设备；reCAPTCHA/hCaptcha 图像网格通过你自己配置的视觉 AI 服务识别（支持阿里云百炼、智谱、硅基流动、OpenAI、Gemini、Claude、OpenRouter，以及自部署的 Ollama / vLLM）。不收集任何数据，无遥测。设置页支持中文界面，模型下载默认提供魔搭镜像源。

安装与使用见上文英文部分，命令相同。
