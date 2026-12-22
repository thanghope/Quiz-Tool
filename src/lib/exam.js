import { hasAnswer } from "./parser";

export function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// phương án kiểu "Cả A và B", "Tất cả đều đúng" thì giữ nguyên thứ tự
const FIXED = /(cả\s+[A-D](?![\p{L}])|(?<![\p{L}])[A-D]\s*(?:và|,|&)\s*[A-D](?![\p{L}])|tất cả|cả \d|(?:đáp án|ý|phương án|câu) trên|đều (?:đúng|sai)|all of the above|none of)/iu;
const LETTER_REF = /(?:đáp án|phương án|chọn|ý)\s+[A-Da-d](?![\p{L}])|(?:^|\n)\s*[a-d]\)/iu;

const canShuffle = (q) => !q.options.some((o) => FIXED.test(o)) && !LETTER_REF.test(q.explain || "");

/** Xáo câu trong cùng loại, giữ nguyên nhóm câu chung đoạn dẫn */
function orderQuestions(questions, doShuffle) {
  if (!doShuffle) return questions.map((_, i) => i);
  const runs = [];
  questions.forEach((q, i) => {
    let run = runs[runs.length - 1];
    if (!run || run.type !== q.type) runs.push((run = { type: q.type, groups: [] }));
    const g = run.groups[run.groups.length - 1];
    if (g && q.context && questions[g[0]].context === q.context) g.push(i);
    else run.groups.push([i]);
  });
  return runs.flatMap((r) => shuffle(r.groups).flat());
}

export function newAttempt(quiz, settings, subset) {
  const list = subset || quiz.questions;
  const order = orderQuestions(list, settings.shuffleQ).map((i) => list[i].id);
  const perm = {};
  list.forEach((q) => {
    const ids = q.options.map((_, i) => i);
    perm[q.id] = settings.shuffleO && canShuffle(q) ? shuffle(ids) : ids;
  });
  const now = Date.now();
  return {
    quiz,
    settings,
    order,
    perm,
    answers: {},
    checked: {},
    flags: {},
    startedAt: now,
    endAt: settings.minutes > 0 ? now + settings.minutes * 60000 : null,
    finishedAt: null,
    partial: !!subset,
  };
}

export const isAnswered = (q, a) =>
  q.type === "tf" ? !!a && q.options.every((_, i) => a[i] !== undefined) : a !== undefined && a !== "";

const num = (s) => {
  const t = String(s).trim().replace("−", "-").replace(",", ".");
  return /^-?\d+(\.\d+)?$/.test(t) ? Number(t) : null;
};
const sameShort = (a, b) =>
  String(b)
    .split(/\s*(?:\|| hoặc )\s*/i)
    .some((x) => {
      const [p, q] = [num(a), num(x)];
      if (p !== null && q !== null) return Math.abs(p - q) < 1e-9;
      const n = (s) => String(s).normalize("NFC").toLowerCase().replace(/\$/g, "").replace(/\s+/g, " ").trim();
      return n(a) === n(x);
    });

/** Thang điểm THPT: TN 0,25; đúng/sai 0,1–0,25–0,5–1; trả lời ngắn 0,25 hoặc 0,5 */
export function grade(q, a, saPoints = 0.25) {
  if (!hasAnswer(q)) return { state: "nokey", earned: 0, max: 0 };
  if (q.type === "tf") {
    const n = q.options.length;
    const right = q.options.filter((_, i) => a?.[i] === q.answer[i]).length;
    const frac = n === 4 ? [0, 0.1, 0.25, 0.5, 1][right] : right / n;
    const state = right === n ? "right" : isAnswered(q, a) || a ? (right ? "part" : "wrong") : "blank";
    return { state, earned: frac, max: 1 };
  }
  const max = q.type === "sa" ? saPoints : 0.25;
  if (!isAnswered(q, a)) return { state: "blank", earned: 0, max };
  const ok = q.type === "sa" ? sameShort(a, q.answer) : a === q.answer;
  return { state: ok ? "right" : "wrong", earned: ok ? max : 0, max };
}

export function summarize(attempt, list) {
  let earned = 0;
  let max = 0;
  const count = { right: 0, part: 0, wrong: 0, blank: 0, nokey: 0 };
  for (const q of list) {
    const g = grade(q, attempt.answers[q.id], attempt.settings.saPoints);
    earned += g.earned;
    max += g.max;
    count[g.state]++;
  }
  return { score10: max ? Math.round((earned / max) * 1000) / 100 : null, count };
}
