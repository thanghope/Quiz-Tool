import React, { useState } from "react";
import Modal from "./Modal";
import { MODELS, listModels } from "../lib/ai";
import { load, save } from "../lib/storage";

export default function Settings({ ai, onSave, onClose }) {
  const [key, setKey] = useState(ai.key);
  const [model, setModel] = useState(ai.model);
  const [show, setShow] = useState(false);
  const [extra, setExtra] = useState([]);
  const [msg, setMsg] = useState("");
  const [usage, setUsage] = useState(() => load("qt.usage", { in: 0, out: 0 }));

  const check = async () => {
    setMsg("Đang kiểm tra…");
    try {
      const ids = await listModels(key.trim());
      setExtra(ids.filter((id) => !MODELS.some((m) => m.id === id)));
      setMsg(`Key dùng được. Có thêm ${ids.length} model trong danh sách.`);
    } catch (e) {
      setMsg(e.message);
    }
  };

  const options = [...MODELS, ...extra.map((id) => ({ id, label: id }))];
  if (!options.some((m) => m.id === model)) options.push({ id: model, label: model });

  return (
    <Modal title="Cài đặt AI" onClose={onClose}>
      <label className="field">
        Gemini API key
        <span className="row">
          <input
            type={show ? "text" : "password"}
            value={key}
            onChange={(e) => setKey(e.target.value)}
            placeholder="Dán key vào đây"
            autoComplete="off"
          />
          <button type="button" className="btn" onClick={() => setShow(!show)}>
            {show ? "Ẩn" : "Hiện"}
          </button>
        </span>
      </label>
      <p className="hint">
        Lấy key miễn phí tại{" "}
        <a href="https://aistudio.google.com/apikey" target="_blank" rel="noreferrer">
          Google AI Studio
        </a>
        . Key chỉ lưu trong trình duyệt này và chỉ gửi tới Google.
      </p>
      <label className="field">
        Model
        <select value={model} onChange={(e) => setModel(e.target.value)}>
          {options.map((m) => (
            <option key={m.id} value={m.id}>
              {m.label}
            </option>
          ))}
        </select>
      </label>
      <p className="hint">
        Đã dùng: {usage.in.toLocaleString("vi-VN")} token vào, {usage.out.toLocaleString("vi-VN")} token ra.{" "}
        <button
          type="button"
          className="link"
          onClick={() => {
            save("qt.usage", null);
            save("qt.cache", null);
            setUsage({ in: 0, out: 0 });
            window.dispatchEvent(new Event("qt-usage"));
          }}
        >
          Đặt lại và xoá cache
        </button>
      </p>
      {msg && <p className="note" role="status">{msg}</p>}
      <div className="actions">
        <button className="btn" onClick={check} disabled={!key.trim()}>
          Kiểm tra key
        </button>
        <button className="btn primary" onClick={() => onSave({ key: key.trim(), model })}>
          Lưu
        </button>
      </div>
    </Modal>
  );
}
