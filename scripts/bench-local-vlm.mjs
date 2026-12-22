// Node 端本地 VLM benchmark：加载 transformers.js 模型，对 benchmark/cases 逐例推理评分。
// 用法: node scripts/bench-local-vlm.mjs <modelKey> [--host=https://hf-mirror.com]
// modelKey: qwen2b | qwen0.8b | moondream
import { readFileSync } from "node:fs";
import { performance } from "node:perf_hooks";

const MODELS = {
  qwen2b: {
    hfId: "onnx-community/Qwen3.5-2B-ONNX",
    arch: "qwen",
    dtype: { embed_tokens: "q4", vision_encoder: "fp16", decoder_model_merged: "q4" },
  },
  "qwen0.8b": {
    hfId: "onnx-community/Qwen3.5-0.8B-ONNX",
    arch: "qwen",
    dtype: { embed_tokens: "q4", vision_encoder: "fp16", decoder_model_merged: "q4" },
  },
  moondream: {
    hfId: "Xenova/moondream2",
    arch: "moondream",
    dtype: { embed_tokens: "fp32", vision_encoder: "fp32", decoder_model_merged: "q4" },
  },
};

const modelKey = process.argv[2] ?? "qwen2b";
const hostArg = process.argv.find((a) => a.startsWith("--host="));
const spec = MODELS[modelKey];
if (!spec) {
  console.error(`unknown model: ${modelKey}; choose from ${Object.keys(MODELS).join(", ")}`);
  process.exit(1);
}

const T = await import("@huggingface/transformers");
if (hostArg) {
  T.env.remoteHost = hostArg.split("=")[1];
}
T.env.cacheDir = "./benchmark/.model-cache";

function buildGridPrompt(target, rows, cols) {
  // 小模型实测：V4 严格格式会复读模板，简单指令准确率最高
  const total = rows * cols;
  return (
    `这张${rows}×${cols}网格图的格子从左到右、从上到下编号1-${total}。` +
    `哪些格子包含"${target}"？只回答编号，逗号分隔，没有就答无。`
  );
}

function parseGridAnswer(text, maxCell) {
  const clean = text.trim();
  if (/^无$/.test(clean)) return [];
  const cells = new Set();
  const take = (line) => {
    for (const n of line.match(/\d+/g) ?? []) {
      const v = parseInt(n, 10);
      if (v >= 1 && v <= maxCell) cells.add(v);
    }
  };
  const lines = clean.split(/\r?\n/).filter((l) => l.trim());
  const ansLine = [...lines].reverse().find((l) => /答案|answer|结果/i.test(l));
  if (ansLine) take(ansLine.split(/[:：]/).pop() ?? ansLine);
  let hasVerdicts = false;
  if (cells.size === 0) {
    for (const m of text.matchAll(/(\d{1,2})\s*[:：]\s*(有|无)/g)) {
      hasVerdicts = true;
      if (m[2] !== "有") continue;
      const v = parseInt(m[1], 10);
      if (v >= 1 && v <= maxCell) cells.add(v);
    }
  }
  if (cells.size === 0 && !hasVerdicts) take(lines[lines.length - 1] ?? clean);
  return [...cells].sort((a, b) => a - b);
}

console.log(`[${modelKey}] loading ${spec.hfId} …`);
const t0 = performance.now();

let infer;
if (spec.arch === "qwen") {
  const processor = await T.AutoProcessor.from_pretrained(spec.hfId);
  const model = await T.Qwen3_5ForConditionalGeneration.from_pretrained(spec.hfId, {
    dtype: spec.dtype,
  });
  console.log(`loaded in ${((performance.now() - t0) / 1000).toFixed(0)}s`);
  infer = async (imagePath, question) => {
    const image = await T.RawImage.read(imagePath);
    const conversation = [
      { role: "user", content: [{ type: "image" }, { type: "text", text: question }] },
    ];
    const text = processor.apply_chat_template(conversation, { add_generation_prompt: true });
    const inputs = await processor(text, image);
    const outputs = await model.generate({ ...inputs, do_sample: false, max_new_tokens: 128 });
    const inputLen = inputs.input_ids.dims.at(-1);
    const trimmed = outputs.slice(null, [inputLen, null]);
    const decoded = processor.batch_decode(trimmed, { skip_special_tokens: true });
    return String(decoded[0] ?? "").trim();
  };
} else {
  const processor = await T.AutoProcessor.from_pretrained(spec.hfId);
  const tokenizer = await T.AutoTokenizer.from_pretrained(spec.hfId);
  const model = await T.Moondream1ForConditionalGeneration.from_pretrained(spec.hfId, {
    dtype: spec.dtype,
  });
  console.log(`loaded in ${((performance.now() - t0) / 1000).toFixed(0)}s`);
  infer = async (imagePath, question) => {
    const text = `<image>\n\nQuestion: ${question}\n\nAnswer:`;
    const text_inputs = tokenizer(text);
    const image = await T.RawImage.read(imagePath);
    const vision_inputs = await processor(image);
    const output = await model.generate({
      ...text_inputs, ...vision_inputs, do_sample: false, max_new_tokens: 128,
    });
    const decoded = tokenizer.batch_decode(output, { skip_special_tokens: false });
    const full = String(decoded[0] ?? "");
    const m = full.match(/Answer:\s*([\s\S]*?)(?:<\|endoftext\|>|$)/);
    return (m?.[1] ?? full).trim();
  };
}

const cases = JSON.parse(readFileSync("benchmark/cases/truth.json", "utf8"));
let exact = 0, miss = 0, extra = 0, truthCount = 0, totalMs = 0;
for (let i = 0; i < cases.length; i++) {
  const c = cases[i];
  const prompt = buildGridPrompt(c.target, 3, 3);
  const t1 = performance.now();
  let answer = "";
  try {
    answer = await infer(c.file, prompt);
  } catch (e) {
    console.log(`#${i + 1} ERROR: ${e.message?.slice(0, 120)}`);
    continue;
  }
  const ms = performance.now() - t1;
  totalMs += ms;
  const pred = parseGridAnswer(answer, 9);
  const isExact = pred.length === c.truth.length && pred.every((v, j) => v === c.truth[j]);
  miss += c.truth.filter((v) => !pred.includes(v)).length;
  extra += pred.filter((v) => !c.truth.includes(v)).length;
  truthCount += c.truth.length;
  if (isExact) exact++;
  console.log(
    `#${i + 1} [${c.target}] truth=${c.truth.join(",")} pred=${pred.join(",") || "无"} ${isExact ? "✓" : "✗"} (${(ms / 1000).toFixed(1)}s) raw=${answer.replace(/\n/g, "|").slice(0, 90)}`,
  );
}
console.log(
  `\n[${modelKey}] exact ${exact}/${cases.length} = ${Math.round((exact / cases.length) * 100)}% | miss ${miss}/${truthCount} | extra ${extra} | avg ${(totalMs / cases.length / 1000).toFixed(1)}s`,
);
process.exit(0);
