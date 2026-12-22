// 复刻 neis.ffcs.cn/cas/login 的关键 DOM：img#captchaImg（data-url 验证码）+ input#captcha。
// 验证码内容由 PIL 生成，真值写入 /truth 供测试断言。
import { createServer } from "node:http";
import { execSync } from "node:child_process";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";

const TRUTH_FILE = resolve("test/fixtures/fixture-truth.txt");
const PNG_FILE = resolve("test/fixtures/fixture-captcha.png");

if (!existsSync(PNG_FILE)) {
  const py = `import random, string
from PIL import Image, ImageDraw, ImageFont
random.seed(7)
text = "".join(random.choice(string.ascii_lowercase + string.digits) for _ in range(5))
font = ImageFont.truetype("C:/Windows/Fonts/arial.ttf", 34)
img = Image.new("RGB", (150, 46), (255, 255, 255))
d = ImageDraw.Draw(img)
for j, ch in enumerate(text):
    d.text((12 + j * 27, 4), ch, font=font, fill=(random.randint(0, 120),) * 3)
for _ in range(2):
    d.line([(random.randint(0, 150), random.randint(0, 46)) for _ in range(2)], fill=(180,) * 3, width=1)
img.save(r"${PNG_FILE}")
open(r"${TRUTH_FILE}", "w").write(text)
print(text)
`;
  const pyFile = resolve("test/fixtures/gen-fixture.py");
  writeFileSync(pyFile, py);
  console.log("generated truth:", execSync(`uv run --with pillow python "${pyFile}"`).toString().trim());
}

const truth = readFileSync(TRUTH_FILE, "utf8").trim();
const b64 = readFileSync(PNG_FILE).toString("base64");
const dataUrl = `data:image/png;base64,${b64}`;

const html = `<!DOCTYPE html>
<html><head><title>登录</title></head>
<body>
<form>
  <input type="text" name="username" id="username" placeholder="用户名">
  <input type="password" name="password" id="password" placeholder="密码">
  <div><img id="captchaImg" alt="点击刷新" src="${dataUrl}" onclick="void 0"></div>
  <input type="text" name="authCode" id="captcha" placeholder="请输入验证码" autocomplete="off">
  <input type="hidden" id="mark" value="testkey">
  <button type="submit" id="loginBtn">登录</button>
</form>
</body></html>`;

const server = createServer((req, res) => {
  if (req.url.startsWith("/cas/captcha")) {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ code: "0", msg: "ok", data: { image: dataUrl, key: "testkey" } }));
    return;
  }
  // e2e 测试灌 OPFS 用：直接返回模型文件
  if (req.url.startsWith("/model/common.onnx")) {
    res.writeHead(200, { "content-type": "application/octet-stream" });
    res.end(readFileSync(resolve("test/fixtures/common.onnx")));
    return;
  }
  if (req.url.startsWith("/model/charsets.json")) {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(readFileSync(resolve("test/fixtures/charsets.json")));
    return;
  }
  // ---- 点选验证码 fixture：canvas 上固定位置画字，点击坐标记入 window.__clicks ----
  // 字符位置（CSS 像素）：甲(45,40) 乙(150,100) 丙(240,50) 丁(90,110)
  // 提示"请按顺序点击 乙丁甲" → 期望点击顺序 (150,100) (90,110) (45,40)
  if (req.url.startsWith("/click-select")) {
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    res.end(`<!DOCTYPE html>
<html><head><title>点选测试</title></head>
<body>
<div class="captcha-panel">
  <div class="click-select-tip">请按顺序点击 乙丁甲</div>
  <canvas id="click-select-img" class="click-select-captcha" width="300" height="150"
    style="width:300px;height:150px;border:1px solid #999"></canvas>
</div>
<script>
  const cv = document.getElementById("click-select-img");
  const ctx = cv.getContext("2d");
  ctx.fillStyle = "#f5f5f5"; ctx.fillRect(0, 0, 300, 150);
  ctx.font = "28px sans-serif"; ctx.fillStyle = "#333";
  const chars = [["甲",45,40],["乙",150,100],["丙",240,50],["丁",90,110]];
  for (const [ch,x,y] of chars) ctx.fillText(ch, x - 14, y + 10);
  ctx.strokeStyle = "#ccc";
  for (let i = 0; i < 3; i++) {
    ctx.beginPath(); ctx.moveTo(Math.random()*300, Math.random()*150);
    ctx.lineTo(Math.random()*300, Math.random()*150); ctx.stroke();
  }
  window.__clicks = [];
  cv.addEventListener("click", (e) => {
    window.__clicks.push({ x: e.offsetX, y: e.offsetY });
    document.title = "clicks:" + window.__clicks.length;
  });
</script>
</body></html>`);
    return;
  }

  // ---- iframe 嵌套页：测 capture-region 基建 ----
  if (req.url.startsWith("/iframe-host")) {
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    res.end(`<!DOCTYPE html><html><head><title>iframe host</title></head><body>
      <div style="margin:50px 0 0 80px">
        <iframe src="/iframe-inner" width="400" height="300" style="border:2px solid red"></iframe>
      </div></body></html>`);
    return;
  }
  if (req.url.startsWith("/iframe-inner")) {
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    res.end(`<!DOCTYPE html><html><head><title>inner</title></head>
      <body style="background:#3a7"><div id="inner-box" style="width:100px;height:60px;background:#ff0;margin:20px">inner</div></body></html>`);
    return;
  }

  // ---- mock OpenAI 兼容 vision 端点 ----
  // 不真看图：返回与 fixture 固定坐标对应的百分比序列。
  // 乙(150,100)/300x150 → 50,66.7；丁(90,110) → 30,73.3；甲(45,40) → 15,26.7
  if (req.url.startsWith("/mock-vision/v1/chat/completions")) {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      const grid = body.includes("网格");
      const text = grid ? "1,5,9" : "50,66.7\n30,73.3\n15,26.7";
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({
        choices: [{ message: { content: text } }],
        usage: { total_tokens: 10 },
      }));
    });
    return;
  }
  if (req.url.startsWith("/mock-vision/v1/models")) {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ data: [{ id: "mock-vl-1" }, { id: "mock-vl-2" }] }));
    return;
  }

  res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
  res.end(html);
});
server.listen(8931, "127.0.0.1", () => {
  console.log(`fixture server on http://127.0.0.1:8931/cas/login truth=${truth}`);
});

// 额外路由：给 e2e 测试灌 OPFS 用
import { createServer as _cs } from "node:http";
