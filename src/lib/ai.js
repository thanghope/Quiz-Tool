// Gemini API (BYOK). Muốn đổi nhà cung cấp chỉ cần sửa file này.
// Tiết kiệm token: prompt ngắn, trả về văn bản thuần (không JSON), chia đoạn,
// cache theo nội dung, chỉ gửi câu cần xử lý.
import { parseQuestions, findKeyStart, hasAnswer, toText } from "./parser";
import { load, save, addUsage } from "./storage";

const BASE = "https://generativelanguage.googleapis.com/v1beta";

export const MODELS = [
  { id: "gemini-3.5-flash-lite", label: "3.5 Flash-Lite (rẻ, nhanh)" },
  { id: "gemini-3.8-flash", label: "3.8 Flash (chính xác hơn, tốn hơn)" },
];
export const DEFAULT_MODEL = MODELS[0].id;

export const estimateTokens = (s) => Math.ceil(s.length / 3);

const FORMAT = `Định dạng (văn bản thuần, không markdown, không lời dẫn):
Câu 1: <nội dung>
A. <phương án>
*B. <phương án đúng>
C. <phương án>
D. <phương án>

Câu đúng/sai:
Câu 2: <nội dung>
a) <ý> [Đ]
b) <ý> [S]

Câu trả lời ngắn:
Câu 3: <nội dung>
Đáp án: <giá trị>

Công thức viết LaTeX trong $...$.`;

function thinkingFor(model) {
  if (/^gemini-3.*flash-lite/.test(model)) return { thinkingLevel: "minimal" };
  if (/^gemini-3.*flash/.test(model)) return { thinkingLevel: "low" };
  if (/^gemini-2\.5-flash/.test(model)) return { thinkingBudget: 0 };
  return undefined;
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

function errorText(status, msg) {
  if (status === 400 && /api key/i.test(msg)) return "API key không hợp lệ. Mở Cài đặt AI để kiểm tra lại.";
  if (status === 401 || status === 403) return "API key bị từ chối. Kiểm tra key và quyền trong Google AI Studio.";
  if (status === 404) return "Model này không dùng được. Chọn model khác trong Cài đặt AI.";
  if (status === 429) return "Hết hạn mức (quota). Chờ khoảng 1 phút rồi thử lại, hoặc đổi sang Flash-Lite.";
  if (status >= 500) return "Máy chủ Gemini đang quá tải. Thử lại sau ít phút.";
  return `Lỗi Gemini ${status}: ${msg}`;
}

export async function listModels(key) {
  const r = await fetch(`${BASE}/models?pageSize=1000`, { headers: { "x-goog-api-key": key } });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(errorText(r.status, d.error?.message || ""));
  return (d.models || [])
    .filter((m) => m.supportedGenerationMethods?.includes("generateContent"))
    .map((m) => m.name.replace("models/", ""))
    .filter((n) => n.startsWith("gemini") && !/image|tts|live|audio|embed|robotics|computer/.test(n));
}

async function call({ key, model }, parts, maxOut, signal) {
  if (!key) throw new Error("Chưa có API key. Mở Cài đặt AI để dán key.");
  let thinking = thinkingFor(model);
  let retried = false;
  for (;;) {
    const r = await fetch(`${BASE}/models/${encodeURIComponent(model)}:generateContent`, {
      method: "POST",
      signal,
      headers: { "Content-Type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify({
        contents: [{ role: "user", parts }],
        generationConfig: { maxOutputTokens: maxOut, ...(thinking && { thinkingConfig: thinking }) },
      }),
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) {
      const msg = d.error?.message || "";
      if (r.status === 400 && thinking && /thinking/i.test(msg)) {
        thinking = undefined;
        continue;
      }
      if (!retried && [429, 500, 503].includes(r.status)) {
        retried = true;
        await wait(4000);
        continue;
      }
      throw new Error(errorText(r.status, msg));
    }
    const u = d.usageMetadata || {};
    addUsage(u.promptTokenCount || 0, (u.candidatesTokenCount || 0) + (u.thoughtsTokenCount || 0));
    const c = d.candidates?.[0];
    const text = (c?.content?.parts || [])
      .filter((p) => !p.thought)
      .map((p) => p.text || "")
      .join("")
      .replace(/^```\w*\n?|```\s*$/g, "")
      .replace(/^\*\*(.+?)\*\*/gm, "$1")
      .trim();
    const truncated = c?.finishReason === "MAX_TOKENS";
    if (!text && !truncated) {
      throw new Error(
        c?.finishReason === "RECITATION"
          ? "Gemini từ chối chép lại nội dung này (trùng tài liệu có bản quyền). Hãy dán chữ trực tiếp."
          : `Gemini không trả về nội dung (${c?.finishReason || d.promptFeedback?.blockReason || "không rõ"}).`
      );
    }
    return { text, truncated };
  }
}

// ---------- cache ----------
function hash(s) {
  let a = 0xdeadbeef;
  let b = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    a = Math.imul(a ^ c, 2654435761);
    b = Math.imul(b ^ c, 1597334677);
  }
  return `${(a >>> 0).toString(36)}${(b >>> 0).toString(36)}${s.length}`;
}

async function cached(cfg, parts, maxOut, signal, keep = () => true) {
  const k = hash(cfg.model + JSON.stringify(parts));
  const store = load("qt.cache", {});
  if (store[k]) return { text: store[k].text, truncated: false };
  const res = await call(cfg, parts, maxOut, signal);
  if (!res.truncated && keep(res.text)) {
    const fresh = load("qt.cache", {});
    fresh[k] = { text: res.text, at: Date.now() };
    const keys = Object.keys(fresh).sort((x, y) => fresh[y].at - fresh[x].at);
    keys.slice(20).forEach((x) => delete fresh[x]);
    save("qt.cache", fresh);
  }
  return res;
}

// ---------- chia đoạn ----------
export function splitChunks(text, limit = 7000) {
  const lines = text.split("\n");
  const keyAt = findKeyStart(lines);
  const key = keyAt >= 0 ? lines.slice(keyAt).join("\n") : "";
  const body = keyAt >= 0 ? lines.slice(0, keyAt) : lines;
  const blocks = [[]];
  let afterPassage = false;
  let grouped = 0; // số câu còn lại thuộc đoạn dẫn
  for (const l of body) {
    const passage = /^\s*(Đọc\s|Read\s|Cho đoạn|Dựa vào|Sử dụng|PHẦN\s)/i.test(l);
    const q = /^\s*((Câu|Question|Bài)\s*\d+|\d{1,3}\s*[.)])/i.test(l);
    if (passage || (q && !afterPassage && grouped <= 0)) blocks.push([]);
    if (passage) {
      afterPassage = true;
      const r = l.match(/câu\s*(\d+)\s*(?:đến|tới|-|–)\s*(?:câu)?\s*(\d+)/i);
      grouped = r ? Math.min(10, r[2] - r[1] + 1) : 0;
    } else if (q) {
      afterPassage = false;
      grouped--;
    }
    blocks[blocks.length - 1].push(l);
  }
  const chunks = [];
  let cur = "";
  for (const b of blocks) {
    let s = b.join("\n");
    if (cur && cur.length + s.length > limit) {
      chunks.push(cur);
      cur = "";
    }
    while (s.length > limit * 1.5) {
      // khối không có ranh giới câu: cắt theo dòng trống
      let at = s.lastIndexOf("\n\n", limit);
      if (at < limit / 2) at = s.lastIndexOf("\n", limit);
      if (at < limit / 2) at = limit;
      chunks.push(s.slice(0, at));
      s = s.slice(at);
    }
    cur += (cur ? "\n" : "") + s;
  }
  if (cur.trim()) chunks.push(cur);
  return chunks.map((c) => (key ? `${c}\n\n${key}` : c));
}

// ---------- 1. nhận diện đề ----------
const extractPrompt = (solve) => `Chép nguyên văn mọi câu hỏi trong tài liệu sang định dạng dưới. Không sửa nội dung, không bỏ câu.
Dấu * (hoặc [Đ]/[S]) lấy theo đáp án có trong tài liệu (khoanh, gạch chân, tô màu, bảng đáp án).
${
  solve
    ? 'Câu không có đáp án: tự giải và dùng ~ thay cho * (đúng/sai: [Đ~] [S~]; trả lời ngắn: "Đáp án: ~x").'
    : "Câu không có đáp án: không đánh dấu."
}
Đoạn dẫn chung: ghi dòng "Đọc đoạn sau (từ câu X đến câu Y):" rồi nội dung, đặt trước câu X.
Giữ nguyên ký hiệu ⟦imgN⟧ và thẻ <u></u>. Hình không chép được thì ghi [Hình: mô tả ngắn].
${FORMAT}`;

/** null = không ước tính được (PDF không đếm được trang) */
export function estimateExtract(text, files) {
  if (files.some((f) => f.mime === "application/pdf" && !f.pages)) return null;
  const chunks = text.trim() ? splitChunks(text).length : 0;
  const media = files.reduce((s, f) => s + (f.mime === "application/pdf" ? f.pages * 1100 : 1900), 0);
  return estimateTokens(text) * 2 + Math.max(chunks, files.length ? 1 : 0) * 220 + media;
}

export async function extractQuestions(cfg, { text, files, solve }, onStep, signal) {
  const all = [];
  const prompt = extractPrompt(solve);
  const useful = (t) => parseQuestions(t).questions.length > 0; // không cache kết quả hỏng
  const chunks = text.trim() ? splitChunks(text.replace(/\uE000/g, "<u>").replace(/\uE001/g, "</u>")) : [];
  for (let i = 0; i < chunks.length; i++) {
    onStep?.(chunks.length > 1 ? `Đang đọc đoạn ${i + 1}/${chunks.length}` : "Đang đọc đề");
    const maxOut = Math.min(32000, Math.ceil(estimateTokens(chunks[i]) * 1.8) + 2000);
    let res = await cached(cfg, [{ text: `${prompt}\n\nTÀI LIỆU:\n${chunks[i]}` }], maxOut, signal, useful);
    if (res.truncated) res = await cached(cfg, [{ text: `${prompt}\n\nTÀI LIỆU:\n${chunks[i]}` }], 32000, signal, useful);
    all.push(...parseQuestions(res.text).questions);
  }
  if (files.length) {
    const media = files.map((f) => ({ inlineData: { mimeType: f.mime, data: f.data } }));
    let done = [];
    for (let round = 0; round < 4; round++) {
      onStep?.(round ? `Đề dài, đang đọc tiếp từ câu ${done.length + 1}` : "Đang đọc file");
      const more = done.length
        ? `\nĐã chép ${done.length} câu đầu. Chỉ chép tiếp từ câu thứ ${done.length + 1} trở đi.`
        : "";
      const res = await cached(cfg, [...media, { text: prompt + more }], 32000, signal, useful);
      const got = parseQuestions(res.text).questions;
      if (res.truncated) got.pop(); // câu cuối có thể bị cắt dở
      done = done.concat(got);
      if (!res.truncated || !got.length) break;
    }
    all.push(...done);
  }
  return all;
}

// ---------- 2. soạn đề ----------
const TYPE_NAME = { mc: "trắc nghiệm 4 phương án", tf: "đúng/sai 4 ý", sa: "trả lời ngắn (đáp án là số hoặc vài từ)" };

export const estimateGenerate = ({ source, count, explain }) =>
  estimateTokens(source) + 250 + count * (explain ? 150 : 100);

export async function generateQuestions(cfg, { source, count, level, types, explain }, signal) {
  const prompt = `Soạn đúng ${count} câu hỏi mới từ nội dung/chủ đề dưới đây, bằng ngôn ngữ của nội dung. Mức độ: ${level}.
Loại câu: ${types.map((t) => TYPE_NAME[t]).join(", ")}.
Đáp án đúng đánh dấu * ([Đ]/[S] cho đúng/sai). Phương án nhiễu hợp lý, vị trí đáp án đúng rải đều.
${explain ? 'Sau mỗi câu thêm 1 dòng "Giải thích: ..." tối đa 25 từ, không nhắc chữ cái phương án.' : "Không giải thích."}
${FORMAT}

NỘI DUNG:
${source}`;
  const maxOut = Math.min(32000, count * (explain ? 320 : 240) + 1500);
  const res = await call(cfg, [{ text: prompt }], maxOut, signal); // không cache: mỗi lần một đề mới
  const got = parseQuestions(res.text).questions;
  if (res.truncated) got.pop();
  return got.slice(0, count);
}

// ---------- 3. giải câu thiếu đáp án ----------
const imageParts = (textBlob, images) =>
  [...new Set([...textBlob.matchAll(/⟦img(\d+)⟧/g)].map((m) => +m[1]))].flatMap((n) => {
    const m = images[n]?.match(/^data:(image\/(?:png|jpeg|webp));base64,(.+)$/);
    return m ? [{ text: `⟦img${n}⟧:` }, { inlineData: { mimeType: m[1], data: m[2] } }] : [];
  });

export const estimateSolve = (qs) => qs.reduce((s, q, i) => s + estimateTokens(toText(q, i)) + 12, 150);

export async function solveMissing(cfg, questions, images, onStep, signal) {
  const todo = questions.filter((q) => !hasAnswer(q));
  const result = {};
  for (let at = 0; at < todo.length; at += 20) {
    const batch = todo.slice(at, at + 20);
    onStep?.(`Đang giải ${at + batch.length}/${todo.length} câu`);
    let lastCtx = "";
    const body = batch
      .map((q, i) => {
        const ctx = q.context === lastCtx ? "" : q.context;
        lastCtx = q.context;
        const tag = { mc: "TN", tf: "ĐS", sa: "TLN" }[q.type];
        return `[${tag}] ${toText({ ...q, context: ctx, explain: "" }, i, { withAnswer: false })}`;
      })
      .join("\n\n");
    const prompt = `Giải các câu sau. Mỗi câu đúng 1 dòng "<số câu>|<đáp án>": TN = 1 chữ cái; ĐS = chuỗi Đ/S theo thứ tự ý (vd ĐSSĐ); TLN = giá trị. Không giải thích.\n\n${body}`;
    const res = await cached(cfg, [...imageParts(body, images), { text: prompt }], batch.length * 100 + 3000, signal);
    for (const line of res.text.split("\n")) {
      const m = line.match(/^\s*(?:Câu\s*)?(\d+)\s*[|:.\-]\s*(.+?)\s*$/i);
      const q = m && batch[+m[1] - 1];
      if (!q) continue;
      if (q.type === "mc") {
        const i = m[2].toUpperCase().charCodeAt(0) - 65;
        if (i >= 0 && i < q.options.length) result[q.id] = i;
      } else if (q.type === "tf") {
        const seq = m[2].match(/[ĐDS]/gi);
        if (seq?.length === q.options.length) result[q.id] = seq.map((x) => !/s/i.test(x));
      } else result[q.id] = m[2];
    }
  }
  return result;
}

// ---------- 4. giải thích từng câu ----------
export async function explainQuestion(cfg, q, images, signal) {
  const body = toText({ ...q, explain: "", aiAnswer: false }, 0);
  const prompt = `Giải thích tối đa 80 từ, tiếng Việt, công thức trong $...$, vì sao đáp án đánh dấu (* hoặc [Đ]/[S]) đúng. Không nhắc chữ cái phương án. Nếu đáp án đánh dấu sai, nói rõ và nêu đáp án đúng.\n\n${body}`;
  const res = await cached(cfg, [...imageParts(body, images), { text: prompt }], 2000, signal);
  return res.text;
}
