import React, { useEffect, useMemo, useRef, useState } from "react";
import RichText from "./RichText";
import Modal from "./Modal";
import { grade, isAnswered, summarize } from "../lib/exam";
import { explainQuestion } from "../lib/ai";

const L = (i) => String.fromCharCode(65 + i);
const clock = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
const vi = (n) => n.toLocaleString("vi-VN");

function Timer({ attempt, onTimeout }) {
  const [now, setNow] = useState(Date.now());
  const done = attempt.finishedAt;
  useEffect(() => {
    if (done) return;
    const id = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(id);
  }, [done]);
  const left = attempt.endAt ? Math.max(0, Math.ceil((attempt.endAt - now) / 1000)) : null;
  useEffect(() => {
    if (left === 0 && !done) onTimeout();
  }, [left, done, onTimeout]);
  const spent = Math.floor(((done || now) - attempt.startedAt) / 1000);
  if (done) return <div className="timer">Làm trong {clock(spent)}</div>;
  return (
    <div className={`timer${left !== null && left <= 60 ? " low" : ""}`} role="timer">
      {left !== null ? `Còn ${clock(left)}` : clock(spent)}
    </div>
  );
}

export default function Exam({ attempt, setAttempt, ai, needKey, onExit, onRetry, onExplain }) {
  const { quiz, settings, order, perm, answers, checked, flags, finishedAt } = attempt;
  const practice = settings.mode === "practice";
  const list = useMemo(() => {
    const byId = new Map(quiz.questions.map((q) => [q.id, q]));
    return order.map((id) => byId.get(id));
  }, [quiz, order]);

  const [confirm, setConfirm] = useState(false);
  const [wrongOnly, setWrongOnly] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [explaining, setExplaining] = useState({});
  const refs = useRef({});

  const answered = list.filter((q) => isAnswered(q, answers[q.id])).length;
  const finish = React.useCallback(() => {
    setConfirm(false);
    setAttempt((a) => (a.finishedAt ? a : { ...a, finishedAt: Math.min(Date.now(), a.endAt || Infinity) }));
    window.scrollTo({ top: 0, behavior: "smooth" });
  }, [setAttempt]);

  const reveal = (q) => !!finishedAt || (practice && !!checked[q.id]);
  const answer = (q, value) => {
    if (reveal(q)) return;
    setAttempt((a) => {
      const done = practice && q.type !== "sa" && isAnswered(q, value);
      return { ...a, answers: { ...a.answers, [q.id]: value }, checked: done ? { ...a.checked, [q.id]: true } : a.checked };
    });
  };

  const explain = async (q) => {
    if (!ai.key) return needKey();
    setExplaining((e) => ({ ...e, [q.id]: { busy: true } }));
    try {
      const text = await explainQuestion(ai, q, quiz.images);
      onExplain(q.id, text);
      setExplaining((e) => ({ ...e, [q.id]: {} }));
    } catch (err) {
      setExplaining((e) => ({ ...e, [q.id]: { error: err.message } }));
    }
  };

  const summary = finishedAt ? summarize(attempt, list) : null;
  const jump = (id) => {
    setSheetOpen(false);
    refs.current[id]?.scrollIntoView({ behavior: "smooth", block: "start" });
  };
  const wrong = finishedAt ? list.filter((q) => ["wrong", "part", "blank"].includes(grade(q, answers[q.id]).state)) : [];

  return (
    <main className="exam">
      <div className="exam-main">
        <button className="link" onClick={onExit}>
          {finishedAt ? "Về trang đầu" : "Thoát (bài được lưu, đồng hồ vẫn chạy)"}
        </button>
        <h1>{quiz.title}</h1>

        {summary && (
          <div className="result">
            <div className="score" aria-label="Điểm">
              {summary.score10 === null ? "?" : vi(summary.score10)}
            </div>
            <div>
              <p>
                Đúng {summary.count.right} câu
                {summary.count.part > 0 && `, đúng một phần ${summary.count.part}`}, sai {summary.count.wrong}, bỏ trống{" "}
                {summary.count.blank}
                {summary.count.nokey > 0 && `. ${summary.count.nokey} câu không có đáp án nên không tính`}.
              </p>
              <div className="actions start">
                <button className="btn primary" onClick={() => onRetry()}>
                  Làm lại
                </button>
                {wrong.length > 0 && (
                  <button className="btn" onClick={() => onRetry(wrong)}>
                    Làm lại {wrong.length} câu chưa đúng
                  </button>
                )}
                <label className="check">
                  <input type="checkbox" checked={wrongOnly} onChange={(e) => setWrongOnly(e.target.checked)} />
                  Chỉ xem câu chưa đúng
                </label>
              </div>
            </div>
          </div>
        )}

        <ol className="sheet">
          {list.map((q, i) => {
            if (wrongOnly && finishedAt && !wrong.includes(q)) return null;
            const show = reveal(q);
            const a = answers[q.id];
            const g = show ? grade(q, a, settings.saPoints) : null;
            const ex = explaining[q.id] || {};
            const newContext = q.context && q.context !== list[i - 1]?.context;
            return (
              <li key={q.id} className="q" ref={(el) => (refs.current[q.id] = el)}>
                {(newContext || (wrongOnly && q.context)) && (
                  <blockquote>
                    <RichText text={q.context} images={quiz.images} />
                  </blockquote>
                )}
                <div className="q-head">
                  <b>Câu {i + 1}</b>
                  {g && (
                    <span className={`tag ${g.state === "right" ? "good" : g.state === "nokey" ? "" : "bad"}`}>
                      {{ right: "Đúng", part: "Đúng một phần", wrong: "Sai", blank: "Bỏ trống", nokey: "Không có đáp án" }[g.state]}
                    </span>
                  )}
                  <span className="spacer" />
                  {!finishedAt && (
                    <button
                      className={`link${flags[q.id] ? " flagged" : ""}`}
                      aria-pressed={!!flags[q.id]}
                      onClick={() => setAttempt((x) => ({ ...x, flags: { ...x.flags, [q.id]: !x.flags[q.id] } }))}
                    >
                      {flags[q.id] ? "Bỏ đánh dấu" : "Xem lại sau"}
                    </button>
                  )}
                </div>
                <p className="stem">
                  <RichText text={q.text} images={quiz.images} />
                </p>

                {q.type === "mc" &&
                  perm[q.id].map((orig, k) => {
                    const picked = a === orig;
                    let cls = picked ? " picked" : "";
                    if (show && q.answer === orig) cls += " right";
                    else if (show && picked && q.answer !== null) cls += " wrong";
                    return (
                      <button key={orig} className={`opt${cls}`} aria-pressed={picked} disabled={show} onClick={() => answer(q, orig)}>
                        <span className="bubble">{L(k)}</span>
                        <RichText text={q.options[orig]} images={quiz.images} />
                      </button>
                    );
                  })}

                {q.type === "tf" &&
                  perm[q.id].map((orig, k) => (
                    <div key={orig} className="tf-row">
                      <span>
                        {String.fromCharCode(97 + k)}) <RichText text={q.options[orig]} images={quiz.images} />
                        {show && q.answer[orig] !== null && (
                          <em className={a?.[orig] === q.answer[orig] ? "good" : "bad"}> {q.answer[orig] ? "Đúng" : "Sai"}</em>
                        )}
                      </span>
                      <span className="tf-pick">
                        {[true, false].map((v) => (
                          <button
                            key={String(v)}
                            className={a?.[orig] === v ? "on" : ""}
                            aria-pressed={a?.[orig] === v}
                            disabled={show}
                            onClick={() => answer(q, { ...a, [orig]: v })}
                          >
                            {v ? "Đúng" : "Sai"}
                          </button>
                        ))}
                      </span>
                    </div>
                  ))}

                {q.type === "sa" && (
                  <div className="row">
                    <input
                      className="short-input"
                      aria-label={`Trả lời câu ${i + 1}`}
                      placeholder="Câu trả lời"
                      value={a ?? ""}
                      disabled={show}
                      onChange={(e) => answer(q, e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && practice && a)
                          setAttempt((x) => ({ ...x, checked: { ...x.checked, [q.id]: true } }));
                      }}
                    />
                    {practice && !show && (
                      <button className="btn" disabled={!a} onClick={() => setAttempt((x) => ({ ...x, checked: { ...x.checked, [q.id]: true } }))}>
                        Kiểm tra
                      </button>
                    )}
                    {show && q.answer !== null && (
                      <span>
                        Đáp án: <b><RichText text={q.answer} /></b>
                      </span>
                    )}
                  </div>
                )}

                {show && q.explain && (
                  <p className="explain">
                    <RichText text={q.explain} images={quiz.images} />
                  </p>
                )}
                {show && !q.explain && (
                  <button className="link" disabled={ex.busy} onClick={() => explain(q)}>
                    {ex.busy ? "Đang giải thích…" : "AI giải thích câu này"}
                  </button>
                )}
                {ex.error && <p className="note error">{ex.error}</p>}
              </li>
            );
          })}
        </ol>
      </div>

      <aside className={`panel${sheetOpen ? " open" : ""}`}>
        <div className="panel-bar">
          <Timer attempt={attempt} onTimeout={finish} />
          <button className="btn toggle" aria-expanded={sheetOpen} onClick={() => setSheetOpen(!sheetOpen)}>
            Phiếu {answered}/{list.length}
          </button>
        </div>
        <div className="panel-body">
          <p className="panel-title">
            Phiếu trả lời <span>{answered}/{list.length}</span>
          </p>
          <div className="bubbles">
            {list.map((q, i) => {
              const state = reveal(q) ? grade(q, answers[q.id], settings.saPoints).state : "";
              const filled = isAnswered(q, answers[q.id]) ? " filled" : "";
              return (
                <button
                  key={q.id}
                  className={`bubble${filled}${flags[q.id] && !finishedAt ? " flag" : ""} ${state}`}
                  onClick={() => jump(q.id)}
                  aria-label={`Câu ${i + 1}${filled ? ", đã trả lời" : ""}`}
                >
                  {i + 1}
                </button>
              );
            })}
          </div>
          {!finishedAt && (
            <button className="btn primary wide" onClick={() => setConfirm(true)}>
              Nộp bài
            </button>
          )}
        </div>
      </aside>

      {confirm && (
        <Modal title="Nộp bài?" onClose={() => setConfirm(false)}>
          <p>
            {answered < list.length
              ? `Bạn còn ${list.length - answered} câu chưa làm xong.`
              : "Bạn đã trả lời hết các câu."}
          </p>
          <div className="actions">
            <button className="btn" onClick={() => setConfirm(false)}>
              Làm tiếp
            </button>
            <button className="btn primary" onClick={finish}>
              Nộp bài
            </button>
          </div>
        </Modal>
      )}
    </main>
  );
}
