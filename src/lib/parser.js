// Nhận diện đề ngay trên máy (0 token).
// U0..U1 đánh dấu đoạn gạch chân / tô sáng.
export const U0 = "\uE000";
export const U1 = "\uE001";

const CAU = /^\s*(?:Câu(?:\s+hỏi)?|Question|Bài|Q)\s*(\d+)\s*(?:\([^)]*\))?\s*[.:)\-]?\s*/i;
const NUM = /^\s*(\d{1,3})\s*[.)](?!\d)\s*/;
const SECTION = /^\s*PHẦN\s+(?:IV|V|I{1,3}|\d)(?![\p{L}\p{N}])/iu;
const PASSAGE = /^\s*(?:Đọc\s|Read\s|Cho đoạn|Dựa vào (?:đoạn|thông tin|bảng|hình|dữ)|Sử dụng (?:thông tin|đoạn|dữ)|Mark the letter)/i;
const ANSWER = /^\s*(?:=>\s*|→\s*)?(?:(?:Đáp\s*án(?:\s+đúng)?(?:\s+là)?|ĐA)\s*[:\-.]?|(?:Answer|Key)\s*:)\s*(.+)$/i;
const CHOOSE = /^\s*Chọn\s+(?:đáp\s+án\s+|phương\s+án\s+)?([A-D])\s*\.?\s*$/i;
const EXPLAIN = /^\s*(?:(?:Lời giải|Giải thích|Hướng dẫn giải|Explanation)(?:\s+chi tiết)?\s*(?:[:.]\s*(.*))?|Giải\s*:\s*(.*))$/i;
const OPT_UP = /^\s*([*~]?)\s*([A-H])\s*[.)]\s*/;
const OPT_LOW = /^\s*([*~]?)\s*([a-h])\s*\)\s*/;
const KEY_HEAD = /^\s*(?:BẢNG\s+)?ĐÁP\s+ÁN(?:\s+(?:CHI TIẾT|THAM KHẢO|TRẮC NGHIỆM))?\s*:?\s*$/i;
const KEY_HEAD_INLINE = /^\s*(?:BẢNG\s+)?ĐÁP\s+ÁN\s*:?\s*(?=1\s*[.\-:)]?\s*[A-D](?![\p{L}]))/iu;

// ---------- dòng = {t: chữ, m: mặt nạ nhấn mạnh} ----------
function toLines(raw) {
  const s = String(raw)
    .normalize("NFC")
    .replace(/<u>/gi, U0)
    .replace(/<\/u>/gi, U1)
    .replace(/\r\n?/g, "\n")
    .replace(/\u00a0/g, " ");
  const lines = [];
  let t = "";
  let m = [];
  let on = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === U0) on++;
    else if (c === U1) on = Math.max(0, on - 1);
    else if (c === "\n") {
      lines.push({ t, m });
      t = "";
      m = [];
    } else {
      t += c;
      m.push(on > 0);
    }
  }
  lines.push({ t, m });
  return lines;
}

const cut = (l, a, b = l.t.length) => ({ t: l.t.slice(a, b), m: l.m.slice(a, b) });

function trimSeg(l) {
  const a = l.t.length - l.t.trimStart().length;
  const b = l.t.trimEnd().length;
  return cut(l, a, Math.max(a, b));
}

function render(seg) {
  let out = "";
  let on = false;
  for (let i = 0; i < seg.t.length; i++) {
    if (!!seg.m[i] !== on) {
      out += seg.m[i] ? U0 : U1;
      on = !on;
    }
    out += seg.t[i];
  }
  return on ? out + U1 : out;
}

// Tách "A. x   B. y   C. z   D. w" nằm chung một dòng
function splitInline(line) {
  for (const re of [/(^|\s)([*~]?[A-H])[.)]/g, /(^|\s)([*~]?[a-h])\)(?=\s|$)/g]) {
    const marks = [];
    let x;
    while ((x = re.exec(line.t))) {
      marks.push({ at: x.index + x[1].length, code: x[2].slice(-1).charCodeAt(0) });
    }
    let best = [];
    for (let i = 0; i < marks.length; i++) {
      const run = [marks[i]];
      for (let j = i + 1; j < marks.length; j++) {
        if (marks[j].code === run[run.length - 1].code + 1) run.push(marks[j]);
      }
      if (run.length > best.length) best = run;
    }
    if (best.length < 2) continue;
    const atStart = !line.t.slice(0, best[0].at).trim();
    const fromA = best.length >= 3 && (best[0].code === 65 || best[0].code === 97);
    if (!atStart && !fromA) continue;
    const parts = [];
    if (!atStart) parts.push(cut(line, 0, best[0].at));
    best.forEach((mk, i) => parts.push(cut(line, mk.at, best[i + 1]?.at)));
    return parts;
  }
  return [line];
}

// ---------- bảng đáp án cuối đề ----------
export function findKeyStart(texts) {
  for (let i = 0; i < texts.length; i++) {
    if (KEY_HEAD_INLINE.test(texts[i])) return i;
    if (KEY_HEAD.test(texts[i])) {
      const rest = texts.slice(i + 1, i + 40).join("\n");
      const pairs = rest.match(/\d+\s*[.\-:)]?\s*(?:[A-D]|[ĐS])(?![\p{L}])/gu);
      const nums = rest.match(/(?<![\p{L}])\d+(?![\p{L}])/gu);
      const hasOptions = texts.slice(i + 1, i + 40).some((t) => /^\s*\*?A\s*[.)]\s*\S+\s*$/.test(t));
      if (!hasOptions && ((pairs && pairs.length >= 2) || (nums && nums.length >= 3))) return i;
    }
  }
  return -1;
}

function parseKey(texts) {
  const key = {};
  const put = (k, v) => key[k] ?? (key[k] = v);
  for (let i = 0; i < texts.length; i++) {
    const line = texts[i];
    // dạng bảng: hàng số câu, hàng dưới là đáp án
    const nums = line.match(/(?<![\p{L}])\d{1,3}(?![\p{L}.,])/gu);
    const next = texts[i + 1] || "";
    const letters = next.match(/(?<![\p{L}])[A-D](?![\p{L}])/gu);
    if (nums && nums.length >= 3 && letters && letters.length === nums.length && !/[A-D](?![\p{L}])/u.test(line.replace(/^\D+/, ""))) {
      nums.forEach((n, k) => put(`mc:${+n}`, letters[k]));
      i++;
      continue;
    }
    let x;
    const tf = /(\d+)\s*[.\-:)]?\s*((?:(?:[a-d]\s*[).\-:]?\s*)?(?:Đúng|Sai|Đ|S)(?![\p{L}])[\s,;\-]*){4}|[ĐS]{4})/giu;
    let rest = line;
    while ((x = tf.exec(line))) {
      put(`tf:${+x[1]}`, x[2]);
      rest = rest.replace(x[0], " ");
    }
    const mc = /(\d+)\s*[.\-:)]?\s*([A-D])(?![\p{L}])/gu;
    while ((x = mc.exec(rest))) put(`mc:${+x[1]}`, x[2]);
    const sa = /(\d+)\s*[.\-:)]\s*([-−]?\d+(?:[.,]\d+)?)(?![\p{L}\d.,]*\s*[.\-:)])/gu;
    while ((x = sa.exec(rest))) put(`sa:${+x[1]}`, x[2]);
  }
  return key;
}

const toBool = (v) => /^đ/i.test(v.trim());

function parseTF(raw, n) {
  const out = Array(n).fill(null);
  const re = /([a-h])\s*[).\-:]?\s*(Đúng|Sai|Đ|S)(?![\p{L}])/giu;
  let x;
  let hit = 0;
  while ((x = re.exec(raw))) {
    const i = x[1].toLowerCase().charCodeAt(0) - 97;
    if (i < n) {
      out[i] = toBool(x[2]);
      hit++;
    }
  }
  if (hit) return out;
  const seq = raw.match(/Đúng|Sai|Đ|S/gi);
  if (seq && seq.length === n && /^(?:Đúng|Sai|[ĐS\s,;\-.])+$/i.test(raw.trim())) return seq.map(toBool);
  return null;
}

// phương án bị tô/gạch chân ở nhãn hoặc toàn bộ nội dung => dấu hiệu đáp án
function readEmphasis(seg) {
  const x = OPT_UP.exec(seg.full.t) || OPT_LOW.exec(seg.full.t);
  const labelAt = x ? x[0].search(/[A-Ha-h]/) : 0;
  const body = seg.body;
  const chars = [...body.t].map((c, i) => [c, body.m[i]]).filter(([c]) => /[\p{L}\p{N}]/u.test(c));
  const allBody = chars.length > 0 && chars.every(([, m]) => m);
  return !!seg.full.m[labelAt] || allBody;
}

let uid = 0;
const newId = () => `q${Date.now().toString(36)}${(uid++).toString(36)}`;

function build(cur, key) {
  const low = cur.lower;
  const answerRaw = cur.answerRaw?.trim();
  let opts = cur.options.map((o) => {
    const emph = readEmphasis(o);
    const body = emph ? { t: o.body.t, m: [] } : o.body;
    let text = render(trimSeg(body));
    let tfMark = null;
    let tfAI = false;
    const x = text.match(/\s*[[(]\s*(Đúng|Sai|Đ|S)(~?)\s*[\])]\s*\.?\s*$/i);
    if (x) {
      tfMark = toBool(x[1]);
      tfAI = x[2] === "~";
      text = text.slice(0, x.index).trim();
    }
    return { text, star: o.star, emph, tfMark, tfAI };
  });

  const stem = trimSeg(cur.stem);
  const q = {
    id: newId(),
    num: cur.num,
    type: "mc",
    text: render(stem),
    context: cur.context || "",
    explain: cur.explain.join("\n").trim(),
    answer: null,
    aiAnswer: false,
  };

  const isTF =
    opts.length >= 2 &&
    (cur.sec === "tf" ||
      (low &&
        (opts.some((o) => o.tfMark !== null) ||
          /đúng\s*(?:hay|\/|,|-)?\s*sai/i.test(stem.t) ||
          (answerRaw && /Đ|Đúng|Sai/i.test(answerRaw) && parseTF(answerRaw, opts.length)))));

  if (isTF) {
    q.type = "tf";
    q.options = opts.map((o) => o.text);
    const fromKey = key[`tf:${cur.num}`];
    let ans = null;
    if (opts.some((o) => o.tfMark !== null)) {
      ans = opts.map((o) => o.tfMark);
      q.aiAnswer = opts.some((o) => o.tfAI);
    } else if (answerRaw) {
      ans = parseTF(answerRaw.replace(/^~/, ""), opts.length);
      q.aiAnswer = !!ans && answerRaw.startsWith("~");
    } else if (fromKey) ans = parseTF(fromKey, opts.length);
    else if (opts.some((o) => o.star)) ans = opts.map((o) => !!o.star);
    else if (opts.some((o) => o.emph) && !opts.every((o) => o.emph)) ans = opts.map((o) => o.emph);
    q.answer = ans || Array(opts.length).fill(null);
    return q;
  }

  if (opts.length >= 2) {
    // "[Đ]" trong phương án trắc nghiệm thường là nội dung, không phải đáp án
    q.options = opts.map((o) => (o.tfMark === null ? o.text : `${o.text} (${o.tfMark ? "Đ" : "S"})`));
    const starred = opts.findIndex((o) => o.star);
    const x = answerRaw?.match(/^(~?)\s*[*(]?\s*([A-H])(?![\p{L}])/iu);
    const marked = opts.map((o, i) => (o.emph ? i : -1)).filter((i) => i >= 0);
    const fromKey = key[`mc:${cur.num}`];
    const idx = (l) => {
      const i = l.toUpperCase().charCodeAt(0) - 65;
      return i < opts.length ? i : null;
    };
    if (starred >= 0) {
      q.answer = starred;
      q.aiAnswer = opts[starred].star === "~";
    } else if (x) {
      q.answer = idx(x[2]);
      q.aiAnswer = x[1] === "~";
    } else if (fromKey) q.answer = idx(fromKey);
    else if (marked.length === 1) q.answer = marked[0];
    return q;
  }

  if (opts.length === 0) {
    const raw = answerRaw || key[`sa:${cur.num}`];
    if (raw || cur.sec === "sa") {
      q.type = "sa";
      q.options = [];
      q.aiAnswer = !!raw && raw.startsWith("~");
      q.answer = raw ? raw.replace(/^~\s*/, "").replace(/\.$/, "").trim() : null;
      return q;
    }
  }
  return null;
}

/** @returns {{questions: object[], failed: number[]}} */
export function parseQuestions(raw) {
  let lines = toLines(raw);
  const keyAt = findKeyStart(lines.map((l) => l.t));
  let key = {};
  if (keyAt >= 0) {
    key = parseKey(lines.slice(keyAt).map((l) => l.t.replace(KEY_HEAD_INLINE, "")));
    lines = lines.slice(0, keyAt);
  }
  lines = lines.flatMap(splitInline);

  const useCau = lines.some((l) => CAU.test(l.t));
  const START = useCau ? CAU : NUM;
  const numbered = lines.some((l) => START.test(l.t));

  const questions = [];
  const failed = [];
  let cur = null;
  let sec = null;
  let passage = null; // {text, from, to, used}
  let collecting = false;
  let auto = 0;
  let blank = false;

  const flush = () => {
    if (!cur) return;
    const sol = !cur.options.length && cur.stem.t.match(/^\s*(?:Chọn|Đáp án)(?:\s+đáp án)?\s*[:.]?\s*([A-D])(?![\p{L}])/iu);
    const orig = sol && questions.find((q) => q.num === cur.num && q.type === "mc");
    if (orig) {
      const i = sol[1].toUpperCase().charCodeAt(0) - 65;
      if (orig.answer === null && i < orig.options.length) orig.answer = i;
      if (!orig.explain) orig.explain = cur.explain.join("\n").trim();
      cur = null;
      return;
    }
    const q = build(cur, key);
    if (q) questions.push(q);
    else failed.push(cur.num);
    cur = null;
  };
  const start = (num, stem) => {
    flush();
    collecting = false;
    let context = "";
    if (passage) {
      const inRange = !passage.used || (num >= passage.from && num <= passage.to);
      if (inRange) {
        context = passage.text.join("\n").trim();
        passage.used = true;
      }
    }
    cur = { num, stem, sec, context, options: [], explain: [], answerRaw: null, inExplain: false, lower: false };
  };
  const complete = () => !cur || cur.options.length >= 2 || cur.answerRaw !== null;

  for (const line of lines) {
    const t = line.t;
    if (!t.trim()) {
      blank = true;
      continue;
    }
    const wasBlank = blank;
    blank = false;
    let x;

    if (SECTION.test(t)) {
      flush();
      passage = null;
      collecting = false;
      sec = /đúng\s*(?:hay|\/|,|-)?\s*sai/i.test(t) ? "tf" : /trả lời ngắn/i.test(t) ? "sa" : "mc";
      continue;
    }
    if (PASSAGE.test(t) && complete()) {
      flush();
      const r = t.match(/(?:câu|questions?)\s*(\d+)\s*(?:đến|tới|to|-|–)\s*(?:câu|question)?\s*(\d+)/i);
      passage = { text: [render(line)], from: r ? +r[1] : 0, to: r ? +r[2] : 0, used: false };
      collecting = true;
      continue;
    }
    if ((x = START.exec(t))) {
      start(+x[1], cut(line, x[0].length));
      continue;
    }
    if (collecting) {
      passage.text.push(render(line));
      continue;
    }
    if (cur && ((x = ANSWER.exec(t)) || (x = CHOOSE.exec(t)))) {
      if (cur.answerRaw === null) cur.answerRaw = x[1];
      continue;
    }
    if (cur && (x = EXPLAIN.exec(t))) {
      cur.inExplain = true;
      const rest = x[1] || x[2];
      if (rest) cur.explain.push(rest);
      continue;
    }
    if (!cur) {
      if (!numbered && !OPT_UP.test(t)) start(++auto, line);
      continue;
    }
    if (!cur.inExplain) {
      let lower = false;
      x = OPT_UP.exec(t);
      if (!x) {
        x = OPT_LOW.exec(t);
        lower = !!x;
      }
      if (x) {
        const i = x[2].toLowerCase().charCodeAt(0) - 97;
        if (i === cur.options.length && (i === 0 || lower === cur.lower)) {
          cur.lower = lower;
          cur.options.push({ star: x[1], full: line, body: cut(line, x[0].length) });
          continue;
        }
      }
    }
    // đề không đánh số: dòng mới sau câu đã đủ => câu mới
    if (!numbered && complete() && (wasBlank || cur.answerRaw !== null) && !cur.inExplain) {
      start(++auto, line);
      continue;
    }
    if (cur.inExplain || cur.answerRaw !== null) cur.explain.push(render(line));
    else if (cur.options.length) {
      const o = cur.options[cur.options.length - 1];
      o.body = { t: `${o.body.t} ${line.t.trim()}`, m: [...o.body.m, false, ...trimSeg(line).m] };
    } else {
      cur.stem = { t: `${cur.stem.t}\n${t}`, m: [...cur.stem.m, false, ...line.m] };
    }
  }
  flush();
  return { questions, failed };
}

export const hasAnswer = (q) =>
  q.type === "tf" ? q.answer.every((a) => a !== null) : q.answer !== null && q.answer !== "";

/** Xuất về định dạng chuẩn (dùng để sửa câu, tải .txt, gửi AI) */
export function toText(q, i, { withAnswer = true } = {}) {
  const u = (s) => s.split(U0).join("<u>").split(U1).join("</u>");
  const out = [];
  if (q.context) out.push(u(q.context));
  out.push(`Câu ${i + 1}: ${u(q.text)}`);
  if (q.type === "mc") {
    q.options.forEach((o, k) =>
      out.push(`${withAnswer && q.answer === k ? (q.aiAnswer ? "~" : "*") : ""}${String.fromCharCode(65 + k)}. ${u(o)}`)
    );
  } else if (q.type === "tf") {
    q.options.forEach((o, k) => {
      const a = q.answer[k];
      const mark = withAnswer && a !== null ? ` [${a ? "Đ" : "S"}${q.aiAnswer ? "~" : ""}]` : "";
      out.push(`${String.fromCharCode(97 + k)}) ${u(o)}${mark}`);
    });
  } else if (withAnswer && q.answer !== null) {
    out.push(`Đáp án: ${q.aiAnswer ? "~" : ""}${q.answer}`);
  }
  if (withAnswer && q.explain) out.push(`Giải thích: ${u(q.explain)}`);
  return out.join("\n");
}

export const toDocument = (questions) => {
  const names = { mc: "PHẦN I. Trắc nghiệm", tf: "PHẦN II. Trắc nghiệm đúng sai", sa: "PHẦN III. Trả lời ngắn" };
  const mixed = questions.some((q) => q.type !== "mc");
  let last = null;
  let n = 0;
  return questions
    .map((q) => {
      let head = "";
      if (mixed && q.type !== last) {
        head = `${names[q.type]}\n\n`;
        n = 0;
      }
      last = q.type;
      return head + toText(q, n++);
    })
    .join("\n\n");
};
