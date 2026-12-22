import React, { useDeferredValue, useMemo, useRef, useState } from "react";
import { parseQuestions, hasAnswer } from "../lib/parser";
import { readFile } from "../lib/files";
import { estimateExtract, estimateGenerate, extractQuestions, generateQuestions } from "../lib/ai";

const SAMPLE = `Câu 1: Thủ đô của Việt Nam là gì?
A. Huế   B. Hà Nội   C. Đà Nẵng   D. Cần Thơ
Đáp án: B

Câu 2: Nghiệm của phương trình $2x - 6 = 0$ là
A. $x = 2$
*B. $x = 3$
C. $x = -3$
D. $x = 6$

Câu 3: Cho hàm số $y = x^2$. Xét tính đúng sai của các mệnh đề sau.
a) Đồ thị đi qua gốc toạ độ. [Đ]
b) Hàm số đồng biến trên $\\mathbb{R}$. [S]
c) $y(2) = 4$. [Đ]
d) Hàm số có giá trị lớn nhất bằng 0. [S]

Câu 4: Một tam giác vuông có hai cạnh góc vuông 3 và 4. Cạnh huyền bằng bao nhiêu?
Đáp án: 5`;

const approx = (n) => (n >= 1000 ? `${(n / 1000).toFixed(1)}k` : n);

export default function Home({ draft, setDraft, ai, needKey, onQuiz, saved, onOpen, onEdit, onDelete }) {
  const [tab, setTab] = useState("have");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [drag, setDrag] = useState(false);
  const [solve, setSolve] = useState(true);
  const abort = useRef(null);
  const fileRef = useRef(null);
  const [gen, setGen] = useState({ source: "", count: 10, level: "Thông hiểu", types: ["mc"], explain: false });

  const { text, images, media, warning } = draft;
  const deferred = useDeferredValue(text);
  const local = useMemo(() => parseQuestions(deferred), [deferred]);
  const total = local.questions.length;
  const missing = local.questions.filter((q) => !hasAnswer(q)).length;
  const hasInput = text.trim() || media.length;
  const estimate = useMemo(() => estimateExtract(deferred, media), [deferred, media]);

  const addFiles = async (files) => {
    setError("");
    for (const file of files) {
      try {
        setBusy(`Đang mở ${file.name}`);
        const r = await readFile(file);
        setDraft((d) => {
          if (r.media) return { ...d, media: [...d.media, r.media].slice(0, 10) };
          const offset = d.images.length;
          const t = r.text.replace(/⟦img(\d+)⟧/g, (_, n) => `⟦img${+n + offset}⟧`);
          return {
            ...d,
            text: d.text.trim() ? `${d.text}\n\n${t}` : t,
            images: [...d.images, ...r.images],
            warning: r.warning || d.warning,
            title: d.title || file.name.replace(/\.\w+$/, ""),
          };
        });
      } catch (e) {
        setError(`${file.name}: ${e.message}`);
      }
    }
    setBusy("");
  };

  const runAI = async (job, imgs, title) => {
    if (!ai.key) return needKey();
    setError("");
    abort.current = new AbortController();
    setBusy("Đang gọi AI");
    try {
      const questions = await job(abort.current.signal);
      if (!questions.length) throw new Error("AI không tìm thấy câu hỏi nào trong nội dung này.");
      onQuiz(questions, imgs, title);
    } catch (e) {
      if (e.name !== "AbortError") setError(e.message);
    } finally {
      abort.current = null;
      setBusy("");
    }
  };

  const extract = () =>
    runAI((signal) => extractQuestions(ai, { text, files: media, solve }, setBusy, signal), images, draft.title);
  const generate = () =>
    runAI((signal) => generateQuestions(ai, gen, signal), [], gen.source.trim().split("\n")[0].slice(0, 60));

  const toggleType = (t) =>
    setGen((g) => ({ ...g, types: g.types.includes(t) ? g.types.filter((x) => x !== t) : [...g.types, t] }));

  const localFirst = total > 0 && !media.length;

  return (
    <main className="narrow">
      <h1>Dán đề vào, làm bài luôn</h1>
      <p className="lead">Nhận đề từ Word, PDF hay ảnh chụp. Đề đúng mẫu được đọc ngay trên máy, không tốn token.</p>

      <div className="tabs" role="tablist">
        <button role="tab" aria-selected={tab === "have"} onClick={() => setTab("have")}>
          Tôi có đề
        </button>
        <button role="tab" aria-selected={tab === "make"} onClick={() => setTab("make")}>
          Nhờ AI soạn đề
        </button>
      </div>

      {tab === "have" ? (
        <section>
          <div
            className={`paper${drag ? " drag" : ""}`}
            onDragOver={(e) => {
              e.preventDefault();
              setDrag(true);
            }}
            onDragLeave={() => setDrag(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDrag(false);
              addFiles([...e.dataTransfer.files]);
            }}
          >
            <textarea
              aria-label="Nội dung đề"
              value={text}
              onChange={(e) => setDraft((d) => ({ ...d, text: e.target.value }))}
              onPaste={(e) => {
                const files = [...e.clipboardData.files];
                // copy từ Word thường kèm cả ảnh lẫn chữ: ưu tiên chữ
                if (files.length && !e.clipboardData.getData("text/plain").trim()) {
                  e.preventDefault();
                  addFiles(files);
                }
              }}
              placeholder={"Dán đề, kéo thả file, hoặc dán ảnh chụp đề vào đây.\n\nCâu 1: …\nA. …\nB. …\nĐáp án: B"}
            />
            {media.length > 0 && (
              <ul className="chips">
                {media.map((m, i) => (
                  <li key={i}>
                    {m.name}
                    <button
                      aria-label={`Bỏ ${m.name}`}
                      onClick={() => setDraft((d) => ({ ...d, media: d.media.filter((_, k) => k !== i) }))}
                    >
                      ×
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <div className="paper-foot">
              <button className="btn" onClick={() => fileRef.current.click()}>
                Chọn file
              </button>
              <input
                ref={fileRef}
                type="file"
                multiple
                hidden
                accept=".docx,.txt,.md,.pdf,image/*"
                onChange={(e) => {
                  addFiles([...e.target.files]);
                  e.target.value = "";
                }}
              />
              {!hasInput ? (
                <button className="link" onClick={() => setDraft((d) => ({ ...d, text: SAMPLE, title: "Đề mẫu" }))}>
                  Dùng đề mẫu
                </button>
              ) : (
                <button className="link" onClick={() => setDraft({ text: "", images: [], media: [], title: "" })}>
                  Xoá hết
                </button>
              )}
              <span className="count" role="status">
                {total > 0 && `Đọc được ${total} câu${missing ? `, ${missing} câu chưa có đáp án` : ""}`}
                {local.failed.length > 0 && `, ${local.failed.length} câu lỗi định dạng`}
              </span>
            </div>
          </div>
          {warning && <p className="note warn">{warning}</p>}

          <div className="actions start">
            {localFirst && (
              <button className="btn primary" disabled={!!busy} onClick={() => onQuiz(local.questions, images, draft.title)}>
                Tạo đề {total} câu
              </button>
            )}
            <button className={`btn${localFirst ? "" : " primary"}`} disabled={!hasInput || !!busy} onClick={extract}>
              Nhận diện bằng AI
              {hasInput && estimate !== null ? <small>khoảng {approx(estimate)} token</small> : null}
            </button>
            <label className="check">
              <input type="checkbox" checked={solve} onChange={(e) => setSolve(e.target.checked)} />
              AI tự giải câu không có đáp án
            </label>
          </div>
        </section>
      ) : (
        <section>
          <div className="paper">
            <textarea
              aria-label="Chủ đề hoặc tài liệu"
              value={gen.source}
              onChange={(e) => setGen({ ...gen, source: e.target.value })}
              placeholder="Ghi chủ đề (ví dụ: Sinh 12, di truyền quần thể) hoặc dán bài học cần ôn."
            />
          </div>
          <div className="grid">
            <label className="field">
              Số câu
              <input
                type="number"
                min="1"
                max="40"
                value={gen.count}
                onChange={(e) => setGen({ ...gen, count: e.target.value })}
                onBlur={() => setGen((g) => ({ ...g, count: Math.min(40, Math.max(1, Math.round(+g.count) || 10)) }))}
              />
            </label>
            <label className="field">
              Mức độ
              <select value={gen.level} onChange={(e) => setGen({ ...gen, level: e.target.value })}>
                {["Nhận biết", "Thông hiểu", "Vận dụng", "Vận dụng cao"].map((l) => (
                  <option key={l}>{l}</option>
                ))}
              </select>
            </label>
          </div>
          <div className="checks">
            {[
              ["mc", "4 phương án"],
              ["tf", "Đúng/sai"],
              ["sa", "Trả lời ngắn"],
            ].map(([t, label]) => (
              <label className="check" key={t}>
                <input type="checkbox" checked={gen.types.includes(t)} onChange={() => toggleType(t)} />
                {label}
              </label>
            ))}
            <label className="check">
              <input type="checkbox" checked={gen.explain} onChange={(e) => setGen({ ...gen, explain: e.target.checked })} />
              Kèm giải thích (tốn thêm token)
            </label>
          </div>
          <div className="actions start">
            <button
              className="btn primary"
              disabled={!gen.source.trim() || !gen.types.length || !(gen.count >= 1 && gen.count <= 40) || !!busy}
              onClick={generate}
            >
              Soạn đề<small>khoảng {approx(estimateGenerate({ ...gen, count: +gen.count || 0 }))} token</small>
            </button>
          </div>
        </section>
      )}

      {busy && (
        <p className="note busy" role="status">
          {busy}…
          {abort.current && (
            <button className="link" onClick={() => abort.current.abort()}>
              Huỷ
            </button>
          )}
        </p>
      )}
      {error && (
        <p className="note error" role="alert">
          {error}
        </p>
      )}

      {saved.length > 0 && (
        <section className="library">
          <h2>Đề đã lưu</h2>
          <ul>
            {saved.map((s) => (
              <li key={s.id}>
                <div>
                  <b>{s.title}</b>
                  <span>
                    {s.questions.length} câu{s.best != null && `, cao nhất ${s.best.toLocaleString("vi-VN")} điểm`}
                  </span>
                </div>
                <button className="btn" onClick={() => onOpen(s)}>
                  Làm bài
                </button>
                <button className="link" onClick={() => onEdit(s)}>
                  Sửa
                </button>
                <button className="link danger" onClick={() => onDelete(s)}>
                  Xoá
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </main>
  );
}
