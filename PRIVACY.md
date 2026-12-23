# Privacy Policy / 隐私政策

> 部署说明：Chrome Store 要求隐私政策以 URL 形式提交。将本文件内容托管到任意公开可访问的页面（GitHub Pages / 个人站点 / Gist 均可），然后在商店后台填入该 URL。

*Last updated: 2026-12-18 / 最后更新：2026-12-18*

## English

**Captcha Solver does not collect, transmit, or share any personal data.**

### What happens on your device

- **Image CAPTCHA recognition** runs entirely inside your browser using a local OCR engine. CAPTCHA images are processed in memory and never uploaded anywhere.
- **Settings** are stored locally in your browser via `chrome.storage` and never synced to any server operated by us.

### What you explicitly configure

- If you enable **reCAPTCHA/hCaptcha grid solving**, the CAPTCHA grid images (composed screenshots of the challenge tiles) are sent to the vision AI service **you configure yourself** (e.g. a cloud vision API with your own key, or a self-hosted OpenAI-compatible endpoint). This happens only when a grid challenge is being solved, only to the endpoint you chose, and is governed by that provider's privacy policy — not ours. We operate no servers and receive nothing.
- If you never configure a vision service, no image ever leaves your device. Grid solving simply does not activate.

### What we never do

- No analytics, no telemetry, no crash reporting, no tracking pixels
- No cookies, no fingerprinting, no advertising identifiers
- No sale or sharing of any data (we have none to sell)

### Permissions usage

| Permission | Why |
|---|---|
| `<all_urls>` host access | CAPTCHAs appear on arbitrary websites; detection must run in the page context |
| `debugger` | Slider and click-interactive CAPTCHAs require kernel-level trusted input events (sites reject synthetic events via `isTrusted` checks). Used only during active CAPTCHA solving, never for reading page content |
| `unlimitedStorage` | The local OCR model (~29 MB) exceeds default storage quotas |
| `storage` | Persisting your settings locally |
| `offscreen` | Hosting the OCR inference engine in an offscreen document |
| `alarms` | Warming up the OCR engine after browser startup |
| `scripting` | Injecting the solver into CAPTCHA iframes (reCAPTCHA/hCaptcha) |
| `webNavigation` | Enumerating frames so slider coordinates map to the correct iframe |
| `contextMenus` | Manual "solve this CAPTCHA" trigger |

Contact: [在此填入你的联系方式或 GitHub Issues 地址]

---

## 中文

**Captcha Solver 不收集、传输或共享任何个人数据。**

### 在你设备上发生的事

- **图形验证码识别**完全在浏览器内由本地 OCR 引擎完成。验证码图片仅在内存中处理，从不上传到任何地方。
- **设置**通过 `chrome.storage` 存储在浏览器本地，从不同步到我们运营的任何服务器。

### 由你显式配置的行为

- 如果你启用了 **reCAPTCHA/hCaptcha 网格求解**，挑战网格的合成图片会被发送到**你自己配置的**视觉 AI 服务（例如带你自己 Key 的云端视觉 API，或自建的 OpenAI 兼容端点）。这只发生在网格挑战求解时，只发往你选择的端点，并受该服务商的隐私政策约束——而非我们的。我们不运营任何服务器，什么也收不到。
- 如果你从未配置视觉服务，没有任何图片会离开你的设备，网格求解也不会激活。

### 我们永远不做的事

- 无分析、无遥测、无崩溃上报、无追踪
- 无 Cookie、无指纹、无广告标识符
- 不出售或共享任何数据（我们根本没有数据可卖）

联系方式：[在此填入你的联系方式或 GitHub Issues 地址]
