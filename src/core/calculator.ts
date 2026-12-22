// 数学验证码解析：OCR 结果如 "3+4=?" / "12-5" / "6×7" → 计算结果。
// 不支持则返回 null，不做 eval，手写递归下降。

const FULLWIDTH_MAP: Record<string, string> = {
  "＋": "+",
  "－": "-",
  "×": "*",
  "x": "*",
  "X": "*",
  "÷": "/",
  "（": "(",
  "）": ")",
  "？": "?",
  "＝": "=",
};

// 全角数字 ０-９ (U+FF10-U+FF19)
function normalizeFullwidthDigits(s: string): string {
  return s.replace(/[\uFF10-\uFF19]/gu, (c) =>
    String.fromCharCode(c.charCodeAt(0) - 0xfee0),
  );
}

export function normalizeExpr(raw: string): string {
  let s = raw.trim();
  for (const [k, v] of Object.entries(FULLWIDTH_MAP)) s = s.split(k).join(v);
  s = normalizeFullwidthDigits(s);
  // 去掉结尾的 =? / = / ? 和空格
  s = s.replace(/[\s=？?]+$/u, "").replace(/\s+/gu, "");
  return s;
}

/** 提取字符串里最像算式的部分（OCR 结果可能带杂质字符） */
export function extractExpr(raw: string): string | null {
  const normalized = normalizeExpr(raw);
  const m = normalized.match(/\d[\d+\-*/^().]*[+\-*/^][\d+\-*/^().]*\d/);
  return m ? m[0] : null;
}

export function evalExpr(expr: string): number | null {
  const tokens = tokenize(expr);
  if (!tokens) return null;
  let pos = 0;

  function peek() {
    return tokens![pos];
  }
  function next() {
    return tokens![pos++];
  }

  // expr := term (('+'|'-') term)*
  function parseExpr(): number | null {
    let v = parseTerm();
    if (v === null) return null;
    while (peek() === "+" || peek() === "-") {
      const op = next();
      const rhs = parseTerm();
      if (rhs === null) return null;
      v = op === "+" ? v + rhs : v - rhs;
    }
    return v;
  }
  // term := factor (('*'|'/'|'^') factor)*
  function parseTerm(): number | null {
    let v = parseFactor();
    if (v === null) return null;
    while (peek() === "*" || peek() === "/" || peek() === "^") {
      const op = next();
      const rhs = parseFactor();
      if (rhs === null) return null;
      if (op === "*") v *= rhs;
      else if (op === "/") {
        if (rhs === 0) return null;
        v /= rhs;
      } else v = Math.pow(v, rhs);
    }
    return v;
  }
  // factor := number | '(' expr ')' | '-' factor
  function parseFactor(): number | null {
    const t = peek();
    if (t === "-") {
      next();
      const v = parseFactor();
      return v === null ? null : -v;
    }
    if (t === "(") {
      next();
      const v = parseExpr();
      if (next() !== ")") return null;
      return v;
    }
    if (t !== undefined && /^\d+(\.\d+)?$/.test(t)) {
      next();
      return parseFloat(t);
    }
    return null;
  }

  const result = parseExpr();
  if (result === null || pos !== tokens.length) return null;
  return result;
}

function tokenize(expr: string): string[] | null {
  const out: string[] = [];
  let i = 0;
  while (i < expr.length) {
    const c = expr[i];
    if (/[0-9.]/.test(c)) {
      let num = "";
      while (i < expr.length && /[0-9.]/.test(expr[i])) num += expr[i++];
      out.push(num);
    } else if ("+-*/^()".includes(c)) {
      out.push(c);
      i++;
    } else {
      return null; // 非法字符
    }
  }
  return out.length ? out : null;
}

/**
 * 判断 OCR 文本是否为数学题，是则返回计算结果字符串。
 * 除不尽时保留整数（验证码场景一般是整数运算）。
 */
export function solveMath(ocrText: string): string | null {
  const expr = extractExpr(ocrText);
  if (!expr || !/[+\-*/^]/u.test(expr)) return null;
  const v = evalExpr(expr);
  if (v === null || !Number.isFinite(v)) return null;
  return Number.isInteger(v) ? String(v) : v.toFixed(2).replace(/0+$/u, "").replace(/\.$/u, "");
}
