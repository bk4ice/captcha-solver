# MLLM 链路人工实测清单

自动化已验证：点选链路除真实 LLM 外全真（mock 服务 + 坐标断言，scripts/e2e-vision.mjs PASS）。
以下需要真实 LLM Key 与真实网站，按步骤执行，出问题把 **控制台日志 + 截图** 喂回来。

## 0. 准备（2 分钟）

1. 申请智谱 Key（免费够测）：https://open.bigmodel.cn/usercenter/apikeys
   - 备选：阿里云百炼 https://bailian.console.aliyun.com/#/api-key （qwen-vl 更强但更准，网格识别推荐）
2. 扩展设置页 → 引擎中心 → 云端视觉服务：
   - 右上角选「智谱 GLM-4V」→ 添加服务
   - 编辑 → 粘贴 Key → **测试连接**
   - 预期：`✓ 连接成功（xxxms）模型回复: ...`
   - 若 401：Key 错；若超时：网络不通（智谱国内直连应该秒回）
3. 确认该服务「激活」radio 已选中

## 1. reCAPTCHA v2（重点）

测试页（按挑战出现概率排序）：
- https://www.google.com/recaptcha/api2/demo —— 官方 demo，checkbox 必有，图形挑战看风控
- https://recaptcha-demo.appspot.com/recaptcha-v2-checkbox.php —— 同上
- 真实站点更容易出图形挑战（风控越严越常出）

观察点：
1. 勾选框是否被自动点击（checkbox 拟人点击）
2. 若出图形挑战（3×3 或 4×4 网格）：格子是否被自动点选
   - F12 控制台过滤 `[captcha-solver` 看日志：target 识别、LLM 回答、点击的格子编号
   - 3×3 动态网格：点击后图片可能刷新，应有多轮迭代日志
3. 验证按钮是否自动点击、挑战是否通过
4. 常见失败：
   - LLM 答非所问（不返回编号）→ 把 `llm answer` 日志喂回来，可能要调 prompt
   - 格子点错 → 模型能力问题，换 qwen3.8-flash 对比
   - 挑战根本不出现 → 正常现象，google 风控认为你不可疑就只点 checkbox

## 2. hCaptcha

- https://accounts.hcaptcha.com/demo —— 官方 demo
- 观察点同 reCAPTCHA，额外注意 tile 图片是否加载成功（跨域走 SW fetch 转 dataURL，失败会有 fetch-image 错误日志）

## 3. 滑块（本地模板匹配，不需 LLM）

- 淘宝/知乎登录页滑块（geetest 不在 v1 支持范围）
- 观察点：缺口识别日志 `gap match`、拖拽轨迹是否被反爬拒绝
- 滑块反爬不仅看轨迹还看设备指纹，失败不一定是我们的问题

## 4. 真实点选（国语验证码）

- 搜狗/360 等老站登录页偶发；极验点选不在 v1 范围
- 主要验证 MLLM 汉字识别+坐标精度

## 5. 回归确认

- https://www.google.com/recaptcha/api2/demo 之外，随便找个普通文字验证码站确认 OCR 填写不受影响
- 弹出层 popup 的状态显示（检测到 N 个验证码）是否符合预期

## 反馈格式

```
测试页URL:
现象: (预期 vs 实际)
控制台日志: [captcha-solver 开头的全部]
截图: (挑战界面)
使用的服务和模型: (如 智谱 glm-4.6v-flash)
```
