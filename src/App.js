import React, { useCallback, useEffect, useState } from "react";
import Home from "./components/Home";
import Review from "./components/Review";
import Exam from "./components/Exam";
import Settings from "./components/Settings";
import { DEFAULT_MODEL } from "./lib/ai";
import { newAttempt, summarize } from "./lib/exam";
import { load, save } from "./lib/storage";

const usageTotal = () => {
  const u = load("qt.usage", { in: 0, out: 0 });
  return u.in + u.out;
};

export default function App() {
  const [ai, setAi] = useState(() => load("qt.ai", { key: "", model: DEFAULT_MODEL }));
  const [showSettings, setShowSettings] = useState(false);
  const [usage, setUsage] = useState(usageTotal);
  const [screen, setScreen] = useState("home");
  const [draft, setDraft] = useState(() => ({ text: load("qt.draft", ""), images: [], media: [], title: "" }));
  const [quiz, setQuiz] = useState(null);
  const [attempt, setAttempt] = useState(() => load("qt.attempt", null));
  const [saved, setSaved] = useState(() => load("qt.sets", []));
  const [storageFull, setStorageFull] = useState(false);

  useEffect(() => {
    const on = () => setUsage(usageTotal());
    window.addEventListener("qt-usage", on);
    return () => window.removeEventListener("qt-usage", on);
  }, []);
  useEffect(() => void save("qt.draft", draft.images.length ? null : draft.text), [draft.text, draft.images]);
  useEffect(() => void save("qt.attempt", attempt), [attempt]);
  useEffect(() => setStorageFull(!save("qt.sets", saved)), [saved]);

  // đề đang sửa / đang làm được đồng bộ vào thư viện
  const upsert = useCallback((z, patch) => {
    setSaved((list) => {
      const old = list.find((s) => s.id === z.id);
      const next = { ...old, ...z, ...patch };
      return old ? list.map((s) => (s.id === z.id ? next : s)) : [next, ...list].slice(0, 30);
    });
  }, []);
  useEffect(() => {
    if (quiz && screen === "review") upsert(quiz);
  }, [quiz, screen, upsert]);

  // ghi điểm cao nhất
  useEffect(() => {
    if (!attempt?.finishedAt || attempt.partial) return;
    const { score10 } = summarize(attempt, attempt.quiz.questions);
    if (score10 !== null)
      setSaved((list) =>
        list.map((s) => (s.id === attempt.quiz.id ? { ...s, best: Math.max(s.best ?? 0, score10) } : s))
      );
  }, [attempt?.finishedAt]);

  const go = (s) => {
    setScreen(s);
    window.scrollTo(0, 0);
  };
  const openReview = (z) => {
    setQuiz(z);
    go("review");
  };
  const fromQuestions = (questions, images, title) =>
    openReview({
      id: `z${Date.now().toString(36)}`,
      title: title || `Đề ngày ${new Date().toLocaleDateString("vi-VN")}`,
      questions,
      images,
    });
  const start = (z, settings, subset) => {
    const doing = attempt && !attempt.finishedAt && Object.keys(attempt.answers).length > 0;
    if (doing && !window.confirm(`Bài “${attempt.quiz.title}” đang làm dở sẽ bị bỏ. Tiếp tục?`)) return;
    setAttempt(newAttempt(z, settings, subset));
    go("exam");
  };
  const addExplain = (id, explain) => {
    const patch = (z) => ({ ...z, questions: z.questions.map((q) => (q.id === id ? { ...q, explain } : q)) });
    setAttempt((a) => ({ ...a, quiz: patch(a.quiz) }));
    setSaved((list) => list.map((s) => (s.id === attempt.quiz.id ? patch(s) : s)));
  };

  const pending = attempt && !attempt.finishedAt;

  return (
    <>
      <header className="top">
        <button className="brand" onClick={() => go("home")}>
          <span className="bubble filled" aria-hidden="true" />
          Quiz Tool
        </button>
        <span className="spacer" />
        {usage > 0 && <span className="usage">{usage.toLocaleString("vi-VN")} token</span>}
        <button className="btn" onClick={() => setShowSettings(true)}>
          Cài đặt AI
        </button>
      </header>

      {storageFull && (
        <p className="note warn narrow">Bộ nhớ trình duyệt đã đầy. Xoá bớt đề đã lưu (đề có nhiều hình chiếm nhiều chỗ).</p>
      )}

      {screen === "home" && (
        <>
          {pending && (
            <div className="note narrow resume">
              Bạn đang làm dở “{attempt.quiz.title}”.
              <button className="btn primary" onClick={() => go("exam")}>
                Làm tiếp
              </button>
              <button className="link danger" onClick={() => setAttempt(null)}>
                Bỏ bài này
              </button>
            </div>
          )}
          <Home
            draft={draft}
            setDraft={setDraft}
            ai={ai}
            needKey={() => setShowSettings(true)}
            onQuiz={fromQuestions}
            saved={saved}
            onEdit={openReview}
            onOpen={(s) =>
              start(s, {
                mode: "exam",
                shuffleQ: true,
                shuffleO: true,
                saPoints: 0.25,
                ...load("qt.settings", {}),
                minutes: s.questions.length,
              })
            }
            onDelete={(s) =>
              window.confirm(`Xoá đề “${s.title}”?`) && setSaved((l) => l.filter((x) => x.id !== s.id))
            }
          />
        </>
      )}
      {screen === "review" && quiz && (
        <Review
          quiz={quiz}
          setQuiz={setQuiz}
          ai={ai}
          needKey={() => setShowSettings(true)}
          onStart={(settings) => start(quiz, settings)}
          onBack={() => go("home")}
        />
      )}
      {screen === "exam" && attempt && (
        <Exam
          key={attempt.startedAt}
          attempt={attempt}
          setAttempt={setAttempt}
          ai={ai}
          needKey={() => setShowSettings(true)}
          onExit={() => go("home")}
          onRetry={(subset) => start(attempt.quiz, attempt.settings, subset)}
          onExplain={addExplain}
        />
      )}

      {showSettings && (
        <Settings
          ai={ai}
          onClose={() => setShowSettings(false)}
          onSave={(next) => {
            setAi(next);
            save("qt.ai", next);
            setShowSettings(false);
          }}
        />
      )}
    </>
  );
}
