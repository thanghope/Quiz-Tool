import React, { useState } from "react";
import RichText from "./RichText";
import { hasAnswer, parseQuestions, toText, toDocument } from "../lib/parser";
import { estimateSolve, solveMissing } from "../lib/ai";
import { load, save } from "../lib/storage";

const L = (i) => String.fromCharCode(65 + i);

export default function Review({ quiz, setQuiz, ai, needKey, onStart, onBack }) {
  const [editing, setEditing] = useState(null); // {id, text, error}
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [copied, setCopied] = useState("");
  const [settings, setSettings] = useState(() => ({
    mode: "exam",
    shuffleQ: true,
    shuffleO: true,
    saPoints: 0.25,
    ...load("qt.settings", {}),
    minutes: quiz.questions.length,
  }));
  const set = (patch) => setSettings((s) => ({ ...s, ...patch }));

  const qs = quiz.questions;
  const missing = qs.filter((q) => !hasAnswer(q));
  const update = (id, patch) =>
    setQuiz((z) => ({ ...z, questions: z.questions.map((q) => (q.id === id ? { ...q, ...patch } : q)) }));

  const solve = async () => {
    if (!ai.key) return needKey();
    setError("");
    try {
      const res = await solveMissing(ai, qs, quiz.images, setBusy);
      setQuiz((z) => ({
        ...z,
        questions: z.questions.map((q) => (q.id in res ? { ...q, answer: res[q.id], aiAnswer: true } : q)),
      }));
      if (!Object.keys(res).length) setError("AI chưa trả lời được câu nào. Thử đổi model.");
    } catch (e) {
      setError(e.message);
    }
    setBusy("");
  };

  const applyEdit = () => {
    const type = qs.find((q) => q.id === editing.id).type;
    const head = { sa: "PHẦN III. Trả lời ngắn\n", tf: "PHẦN II. Đúng sai\n", mc: "" }[type];
    const got = parseQuestions(head + editing.text).questions;
    if (got.length !== 1) return setEditing({ ...editing, error: "Cần đúng 1 câu, giữ dòng “Câu …:” và các phương án." });
    const { id, context, num, ...changed } = got[0];
    update(editing.id, changed);
    setEditing(null);
  };

  const download = () => {
    const url = URL.createObjectURL(new Blob([toDocument(qs)], { type: "text/plain;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `${quiz.title || "de-thi"}.txt`;
    a.click();
    URL.revokeObjectURL(url);
    setCopied("Đã tải file .txt. Dán hoặc tải lại file này để mở lại đề.");
  };

  const start = () => {
    const { minutes, ...keep } = settings;
    save("qt.settings", keep);
    onStart({ ...settings, minutes: Math.max(0, +minutes || 0) });
  };

  return (
    <main className="narrow">
      <button className="link" onClick={onBack}>
        Về trang đầu
      </button>
      <input
        className="title-input"
        aria-label="Tên đề"
        value={quiz.title}
        onChange={(e) => setQuiz((z) => ({ ...z, title: e.target.value }))}
      />
      <p className="lead">
        {qs.length} câu. Bấm vào phương án để sửa đáp án.
        {missing.length > 0 && ` Còn ${missing.length} câu chưa có đáp án (không tính điểm).`}
      </p>

      <div className="setup">
        <div className="grid">
          <label className="field">
            Thời gian (phút, 0 = không giới hạn)
            <input type="number" min="0" value={settings.minutes} onChange={(e) => set({ minutes: e.target.value })} />
          </label>
          <label className="field">
            Chế độ
            <select value={settings.mode} onChange={(e) => set({ mode: e.target.value })}>
              <option value="exam">Thi thử: chấm khi nộp</option>
              <option value="practice">Luyện tập: chấm từng câu</option>
            </select>
          </label>
          {qs.some((q) => q.type === "sa") && (
            <label className="field">
              Điểm câu trả lời ngắn
              <select value={settings.saPoints} onChange={(e) => set({ saPoints: +e.target.value })}>
                <option value={0.25}>0,25 (môn khác)</option>
                <option value={0.5}>0,5 (môn Toán)</option>
              </select>
            </label>
          )}
        </div>
        <div className="checks">
          <label className="check">
            <input type="checkbox" checked={settings.shuffleQ} onChange={(e) => set({ shuffleQ: e.target.checked })} />
            Trộn câu
          </label>
          <label className="check">
            <input type="checkbox" checked={settings.shuffleO} onChange={(e) => set({ shuffleO: e.target.checked })} />
            Trộn phương án
          </label>
        </div>
        <div className="actions start">
          <button className="btn primary" onClick={start} disabled={!qs.length || !!busy}>
            Bắt đầu làm bài
          </button>
          {missing.length > 0 && (
            <button className="btn" onClick={solve} disabled={!!busy}>
              AI giải {missing.length} câu thiếu<small>khoảng {estimateSolve(missing)} token</small>
            </button>
          )}
          <button className="link" onClick={download}>
            Tải đề .txt
          </button>
        </div>
        {busy && <p className="note busy" role="status">{busy}…</p>}
        {error && <p className="note error" role="alert">{error}</p>}
        {copied && <p className="hint" role="status">{copied}</p>}
      </div>

      <ol className="sheet">
        {qs.map((q, i) => (
          <li key={q.id} className="q">
            <div className="q-head">
              <b>Câu {i + 1}</b>
              {!hasAnswer(q) && <span className="tag bad">Chưa có đáp án</span>}
              {q.aiAnswer && <span className="tag">AI giải, nên kiểm tra lại</span>}
              <span className="spacer" />
              <button className="link" onClick={() => setEditing({ id: q.id, text: toText({ ...q, context: "" }, i) })}>
                Sửa
              </button>
              <button
                className="link danger"
                onClick={() => setQuiz((z) => ({ ...z, questions: z.questions.filter((x) => x.id !== q.id) }))}
              >
                Xoá
              </button>
            </div>
            {editing?.id === q.id ? (
              <>
                <textarea
                  className="edit"
                  aria-label={`Sửa câu ${i + 1}`}
                  value={editing.text}
                  onChange={(e) => setEditing({ ...editing, text: e.target.value })}
                />
                {editing.error && <p className="note error">{editing.error}</p>}
                <div className="actions start">
                  <button className="btn primary" onClick={applyEdit}>
                    Lưu câu
                  </button>
                  <button className="btn" onClick={() => setEditing(null)}>
                    Huỷ
                  </button>
                </div>
              </>
            ) : (
              <>
                {q.context && (
                  <blockquote>
                    <RichText text={q.context} images={quiz.images} />
                  </blockquote>
                )}
                <p className="stem">
                  <RichText text={q.text} images={quiz.images} />
                </p>
                {q.type === "mc" &&
                  q.options.map((o, k) => (
                    <button
                      key={k}
                      className={`opt${q.answer === k ? " right" : ""}`}
                      aria-pressed={q.answer === k}
                      onClick={() => update(q.id, { answer: k, aiAnswer: false })}
                    >
                      <span className="bubble">{L(k)}</span>
                      <RichText text={o} images={quiz.images} />
                    </button>
                  ))}
                {q.type === "tf" &&
                  q.options.map((o, k) => (
                    <div key={k} className="tf-row">
                      <span>
                        {String.fromCharCode(97 + k)}) <RichText text={o} images={quiz.images} />
                      </span>
                      <span className="tf-pick">
                        {[true, false].map((v) => (
                          <button
                            key={String(v)}
                            aria-pressed={q.answer[k] === v}
                            className={q.answer[k] === v ? "on" : ""}
                            onClick={() =>
                              update(q.id, { answer: q.answer.map((a, j) => (j === k ? v : a)), aiAnswer: false })
                            }
                          >
                            {v ? "Đúng" : "Sai"}
                          </button>
                        ))}
                      </span>
                    </div>
                  ))}
                {q.type === "sa" && (
                  <label className="field short">
                    Đáp án
                    <input value={q.answer ?? ""} onChange={(e) => update(q.id, { answer: e.target.value, aiAnswer: false })} />
                  </label>
                )}
              </>
            )}
          </li>
        ))}
      </ol>
    </main>
  );
}
