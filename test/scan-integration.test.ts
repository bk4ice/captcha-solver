// @vitest-environment jsdom
// scanDocument 全链路集成测试：真实选择器/真实 DOM 结构，几何用矩形桩。
// 矩阵设计原则：每个用例对应一个真实世界场景——误报侧（FP）与漏报侧（FN）并重。

import { describe, expect, it } from "vitest";
import { scanDocument, isInputNearImage, type ScanOptions } from "../src/core/captcha-detector";

const OPTS: ScanOptions = {
  keywords: {
    captcha: ["captcha", "verify", "vcode", "yzm", "验证码", "kaptcha", "mtcaptcha", "validate", "securitycode", "seccode", "authcode", "checkcode"],
    input: ["captcha", "verify", "code", "yzm", "验证码"],
    slider: ["geetest", "nc_", "slider", "drag", "拼图", "滑块"],
    clickSelect: ["click-select", "clickselect", "点选", "按顺序"],
    exclude: ["avatar", "logo", "icon", "banner", "ad-", "bg-"],
  },
  minSize: { w: 50, h: 20 },
  maxSize: { w: 400, h: 150 },
};

/** jsdom 无布局：给元素打矩形桩。img 同时桩 naturalWidth/Height */
function stubRect(el: Element, rect: { left: number; top: number; width: number; height: number }) {
  Object.defineProperty(el, "getBoundingClientRect", {
    value: () => ({ ...rect, right: rect.left + rect.width, bottom: rect.top + rect.height, x: rect.left, y: rect.top, toJSON: () => ({}) }),
    configurable: true,
  });
  if (el instanceof HTMLImageElement) {
    Object.defineProperty(el, "naturalWidth", { value: rect.width, configurable: true });
    Object.defineProperty(el, "naturalHeight", { value: rect.height, configurable: true });
  }
}

function doc(html: string): Document {
  document.body.innerHTML = html;
  return document;
}

function scanImgs(d: Document) {
  return scanDocument(d, OPTS);
}

afterEach(() => {
  document.body.innerHTML = "";
});
import { afterEach } from "vitest";

// ================= 误报侧：内容站场景，一个都不能检出 =================

describe("误报侧：内容站", () => {
  it("google 图片网格：无扩展名 CDN 缩略图 + 宽扁 + 链接包裹 → 零检出", () => {
    const imgs = Array.from({ length: 8 }, (_, i) =>
      `<a href="/imgres?imgurl=x${i}"><img class="thumb" src="https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcX${i}" width="275" height="183"></a>`,
    ).join("");
    const d = doc(`<div id="grid">${imgs}</div>`);
    for (const img of d.querySelectorAll("img")) {
      stubRect(img, { left: 0, top: 0, width: 275, height: 183 });
    }
    expect(scanImgs(d)).toHaveLength(0);
  });

  it("bilibili 封面墙：CDN 尺寸管线后缀 → 零检出", () => {
    const imgs = Array.from({ length: 6 }, (_, i) =>
      `<a href="/video/BV${i}"><img src="https://i0.hdslb.com/bfs/space/abc${i}.jpg@400w_250h" width="400" height="250"></a>`,
    ).join("");
    const d = doc(`<div>${imgs}</div>`);
    for (const img of d.querySelectorAll("img")) {
      stubRect(img, { left: 0, top: 0, width: 400, height: 250 });
    }
    expect(scanImgs(d)).toHaveLength(0);
  });

  it("电商结算页：promo-code 输入框 + 商品图 → 负关键词阻断配对，零检出", () => {
    const d = doc(`
      <div class="checkout">
        <div class="items">
          <a href="/p/1"><img src="/cdn/product-x1.do" width="200" height="80"></a>
        </div>
        <div class="coupon">
          <input type="text" name="promo-code" placeholder="促销码" maxlength="6">
        </div>
      </div>`);
    const img = d.querySelector("img")!;
    const inp = d.querySelector("input")!;
    // 即便几何上很近（同页视觉相邻），负关键词也必须阻断
    stubRect(img, { left: 100, top: 100, width: 200, height: 80 });
    stubRect(inp, { left: 100, top: 190, width: 200, height: 30 });
    expect(scanImgs(d)).toHaveLength(0);
  });

  it("电商结算页：zipcode 邮编输入框同理 → 零检出", () => {
    const d = doc(`
      <form>
        <img src="/assets/banner-checkout.do" width="300" height="90">
        <input type="text" name="zipcode" placeholder="邮编">
      </form>`);
    const img = d.querySelector("img")!;
    const inp = d.querySelector("input")!;
    stubRect(img, { left: 50, top: 50, width: 300, height: 90 });
    stubRect(inp, { left: 50, top: 150, width: 200, height: 28 });
    // zipcode 被负关键词排除；无配对 → 结构分封顶 4，不过线
    // （注意：banner- 前缀命中 exclude 词，双保险）
    expect(scanImgs(d)).toHaveLength(0);
  });

  it("远距离输入框不配成对：几何门控拦截", () => {
    const d = doc(`
      <div class="page">
        <img src="/randompic.do" width="120" height="48">
        <div class="far-away">
          <input type="text" name="code" maxlength="6">
        </div>
      </div>`);
    const img = d.querySelector("img")!;
    const inp = d.querySelector("input")!;
    stubRect(img, { left: 100, top: 100, width: 120, height: 48 });
    // 输入框在 500px 外——不是这对图形的输入框
    stubRect(inp, { left: 100, top: 600, width: 200, height: 30 });
    expect(scanImgs(d)).toHaveLength(0);
  });

  it("微信扫码登录：QR 图 + 无文字输入框 → 零检出", () => {
    const d = doc(`
      <div class="login">
        <img class="qrcode" src="/login/qr.png" width="140" height="140" alt="扫码登录">
        <input type="password" name="pwd">
      </div>`);
    const img = d.querySelector("img")!;
    stubRect(img, { left: 100, top: 100, width: 140, height: 140 });
    // QR 无关键词命中、无文本输入框（password 已排除）、且是方图无 aspect 分
    expect(scanImgs(d)).toHaveLength(0);
  });

  it("文章头图：宽扁 + 链接 + 无输入框 → 零检出", () => {
    const d = doc(`
      <article>
        <a href="/post/1"><img src="/cdn-cgi/image/width=800/hero" width="360" height="140"></a>
        <p>正文...</p>
      </article>`);
    const img = d.querySelector("img")!;
    stubRect(img, { left: 0, top: 0, width: 360, height: 140 });
    expect(scanImgs(d)).toHaveLength(0);
  });

  it("srcset 响应式图一律硬排除，哪怕其他信号全中", () => {
    const d = doc(`
      <form>
        <img src="/img/code.do" srcset="/img/code.do 1x, /img/code@2x.do 2x" width="120" height="48" onclick="x()">
        <input type="text" name="code" maxlength="6">
      </form>`);
    const img = d.querySelector("img")!;
    const inp = d.querySelector("input")!;
    stubRect(img, { left: 100, top: 100, width: 120, height: 48 });
    stubRect(inp, { left: 230, top: 105, width: 150, height: 30 });
    expect(scanImgs(d)).toHaveLength(0);
  });
});

// ================= 漏报侧：真验证码场景，必须检出 =================

describe("漏报侧：真验证码", () => {
  it("21tb 场景：动态端点 + maxlength 输入框 + 宽扁，零关键词 → 检出", () => {
    const d = doc(`
      <form>
        <img src="login.randomImg.do?r=1" width="120" height="48">
        <input type="text" maxlength="6" placeholder="请输入">
      </form>`);
    const img = d.querySelector("img")!;
    const inp = d.querySelector("input")!;
    stubRect(img, { left: 100, top: 100, width: 120, height: 48 });
    stubRect(inp, { left: 230, top: 105, width: 120, height: 30 });
    const hits = scanImgs(d);
    expect(hits).toHaveLength(1);
    expect(hits[0].input).toBe(inp);
  });

  it("标准命名：id=验证码 关键词路径直出 → 检出", () => {
    const d = doc(`
      <form>
        <img id="login验证码" src="/static/x.png" width="100" height="40">
        <input type="text" name="captcha">
      </form>`);
    const img = d.querySelector("img")!;
    const inp = d.querySelector("input")!;
    stubRect(img, { left: 100, top: 100, width: 100, height: 40 });
    stubRect(inp, { left: 210, top: 105, width: 120, height: 30 });
    expect(scanImgs(d)).toHaveLength(1);
  });

  it("静态 src + 关键词输入框 + 宽扁 + 点击刷新 → 5 分检出", () => {
    const d = doc(`
      <form>
        <img src="/static/code.png" width="130" height="50" onclick="this.src+='?t=1'" title="看不清换一张">
        <input type="text" name="verifycode">
      </form>`);
    const img = d.querySelector("img")!;
    const inp = d.querySelector("input")!;
    stubRect(img, { left: 100, top: 100, width: 130, height: 50 });
    stubRect(inp, { left: 240, top: 108, width: 130, height: 30 });
    expect(scanImgs(d)).toHaveLength(1);
  });

  it("缓存戳动态（?t=）+ 输入框 + 宽扁 → 5 分检出", () => {
    const d = doc(`
      <form>
        <img src="/captcha.png?t=12345" width="120" height="48">
        <input type="text" maxlength="4">
      </form>`);
    const img = d.querySelector("img")!;
    const inp = d.querySelector("input")!;
    stubRect(img, { left: 100, top: 100, width: 120, height: 48 });
    stubRect(inp, { left: 230, top: 105, width: 110, height: 30 });
    expect(scanImgs(d)).toHaveLength(1);
  });

  it("输入框在图片正下方（堆叠布局）→ 几何配对成立，检出", () => {
    const d = doc(`
      <form>
        <div><img src="/randompic.do" width="120" height="48"></div>
        <div><input type="text" maxlength="6"></div>
      </form>`);
    const img = d.querySelector("img")!;
    const inp = d.querySelector("input")!;
    stubRect(img, { left: 100, top: 100, width: 120, height: 48 });
    stubRect(inp, { left: 100, top: 155, width: 180, height: 30 });
    expect(scanImgs(d)).toHaveLength(1);
  });

  it("嵌套深的验证码：4 层容器内 + 近距离 → 检出", () => {
    const d = doc(`
      <div class="a"><div class="b"><div class="c"><div class="d">
        <img src="/verify.jsp" width="110" height="44">
        <span><input type="text" maxlength="5"></span>
      </div></div></div></div>`);
    const img = d.querySelector("img")!;
    const inp = d.querySelector("input")!;
    stubRect(img, { left: 100, top: 100, width: 110, height: 44 });
    stubRect(inp, { left: 220, top: 105, width: 110, height: 30 });
    expect(scanImgs(d)).toHaveLength(1);
  });
});

// ================= 几何配对单元矩阵 =================

describe("isInputNearImage 几何矩阵", () => {
  const img = { left: 100, top: 100, width: 120, height: 48 };
  it("右侧并排 20px → true", () => {
    expect(isInputNearImage(img, { left: 240, top: 105, width: 120, height: 30 })).toBe(true);
  });
  it("正下方 10px → true", () => {
    expect(isInputNearImage(img, { left: 100, top: 158, width: 180, height: 30 })).toBe(true);
  });
  it("右 200px 超出 → false", () => {
    expect(isInputNearImage(img, { left: 420, top: 105, width: 120, height: 30 })).toBe(false);
  });
  it("下方 300px 超出 → false", () => {
    expect(isInputNearImage(img, { left: 100, top: 460, width: 180, height: 30 })).toBe(false);
  });
  it("左侧并排 → true", () => {
    expect(isInputNearImage(img, { left: -60, top: 105, width: 140, height: 30 })).toBe(true);
  });
  it("全零矩形（无布局）→ true 回退容器语义", () => {
    expect(isInputNearImage({ left: 0, top: 0, width: 0, height: 0 }, { left: 0, top: 0, width: 0, height: 0 })).toBe(true);
  });
  it("水平重叠但垂直偏离 500px → false", () => {
    expect(isInputNearImage(img, { left: 110, top: 700, width: 180, height: 30 })).toBe(false);
  });
});

describe("追加误报侧", () => {
  it("博客配图 email-verify-flow.png：撞 verify 关键词但无配对输入 → 零检出", () => {
    const d = doc(`
      <article>
        <img src="/img/email-verify-flow.png" width="360" height="120" alt="验证流程图">
        <p>教程正文……</p>
      </article>`);
    const img = d.querySelector("img")!;
    stubRect(img, { left: 0, top: 0, width: 360, height: 120 });
    expect(scanImgs(d)).toHaveLength(0);
  });

  it("头像命中 exclude 词 → 零检出（即便其他信号全中）", () => {
    const d = doc(`
      <form>
        <img class="avatar-verify" src="/u/avatar.do" width="120" height="48">
        <input type="text" maxlength="6">
      </form>`);
    const img = d.querySelector("img")!;
    const inp = d.querySelector("input")!;
    stubRect(img, { left: 100, top: 100, width: 120, height: 48 });
    stubRect(inp, { left: 230, top: 105, width: 120, height: 30 });
    expect(scanImgs(d)).toHaveLength(0);
  });
});

describe("追加漏报侧", () => {
  it("输入框在图片之前（左/上）→ 照常配对检出", () => {
    const d = doc(`
      <form>
        <input type="text" maxlength="6">
        <img src="/codegen.do" width="120" height="48">
      </form>`);
    const img = d.querySelector("img")!;
    const inp = d.querySelector("input")!;
    stubRect(img, { left: 230, top: 100, width: 120, height: 48 });
    stubRect(inp, { left: 90, top: 105, width: 120, height: 30 });
    expect(scanImgs(d)).toHaveLength(1);
  });

  it("canvas 验证码（关键词命中）→ 检出", () => {
    const d = doc(`
      <form>
        <canvas class="captcha-canvas" width="120" height="48"></canvas>
        <input type="text" maxlength="4">
      </form>`);
    const canvas = d.querySelector("canvas")!;
    stubRect(canvas, { left: 100, top: 100, width: 120, height: 48 });
    const inp = d.querySelector("input")!;
    stubRect(inp, { left: 230, top: 105, width: 110, height: 30 });
    expect(scanImgs(d).length).toBeGreaterThanOrEqual(1);
  });
});
