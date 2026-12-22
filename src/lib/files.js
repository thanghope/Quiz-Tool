import mammoth from "mammoth";
import JSZip from "jszip";
import { U0, U1 } from "./parser";

const CAU = /^\s*(Câu|Question|Bài)\s*\d+/i;
const SUP = { 0: "⁰", 1: "¹", 2: "²", 3: "³", 4: "⁴", 5: "⁵", 6: "⁶", 7: "⁷", 8: "⁸", 9: "⁹", "+": "⁺", "-": "⁻", n: "ⁿ" };
const SUB = { 0: "₀", 1: "₁", 2: "₂", 3: "₃", 4: "₄", 5: "₅", 6: "₆", 7: "₇", 8: "₈", 9: "₉", "+": "₊", "-": "₋" };
const script = (s, map, mark) =>
  [...s].every((c) => c in map) ? [...s].map((c) => map[c]).join("") : s.trim() ? `${mark}(${s})` : s;

/** HTML của mammoth -> văn bản, giữ gạch chân/tô sáng, ảnh, số tự động */
export function htmlToText(html) {
  const doc = new DOMParser().parseFromString(html, "text/html");
  const images = [];
  const lines = [];
  const explicit = [...doc.body.querySelectorAll("p,li,td,h1,h2,h3,h4")].some((e) => CAU.test(e.textContent));
  let qNum = 0;

  const inline = (node) => {
    if (node.nodeType === 3) return node.textContent;
    const tag = node.nodeName;
    if (tag === "BR") return "\n";
    if (tag === "IMG") return `⟦img${images.push(node.getAttribute("src")) - 1}⟧`;
    if (tag === "OL" || tag === "UL") return "";
    const inner = [...node.childNodes].map(inline).join("");
    if (tag === "U" || tag === "MARK") return U0 + inner + U1;
    if (tag === "SUP") return script(inner, SUP, "^");
    if (tag === "SUB") return script(inner, SUB, "_");
    return inner;
  };

  const list = (el, depth) => {
    const items = [...el.children].filter((c) => c.nodeName === "LI");
    let letters = false;
    if (el.nodeName === "OL") {
      const prev = (lines[lines.length - 1] || "").replace(/[\uE000\uE001]/g, "").trim();
      const nested = items.some((li) => li.querySelector("ol"));
      const few = !nested && items.length >= 2 && items.length <= 6;
      // danh sách đứng ngay trước "A." là các phát biểu, không phải phương án
      const statements = /^\s*\*?A\s*[.)]/.test(el.nextElementSibling?.textContent || "");
      letters = depth > 0 || (!statements && (CAU.test(prev) || (few && (explicit || /[?:]$/.test(prev)))));
    }
    items.forEach((li, i) => {
      let text = inline(li);
      const plain = text.replace(/[\uE000\uE001]/g, "").trim();
      const labelled = /^([*]?[A-Ha-h][.)]|(Câu|Question|Bài)\s*\d|\d+[.)])/i.test(plain);
      if (el.nodeName === "OL" && !labelled && plain) {
        if (letters) text = `${String.fromCharCode(65 + i)}. ${text}`;
        else if (!explicit) text = `Câu ${++qNum}: ${text}`;
      }
      if (text.trim()) lines.push(text);
      [...li.children].filter((c) => /^(OL|UL)$/.test(c.nodeName)).forEach((c) => list(c, depth + 1));
    });
  };

  const block = (el) => {
    const tag = el.nodeName;
    if (tag === "OL" || tag === "UL") return list(el, 0);
    if (tag === "TABLE") {
      el.querySelectorAll("tr").forEach((tr) => {
        const cells = [...tr.children].map((td) =>
          ([...td.children].length ? [...td.children].map(inline).join(" ") : inline(td)).trim()
        );
        lines.push(cells.join("\t"));
      });
      return;
    }
    lines.push(inline(el));
  };

  [...doc.body.children].forEach(block);
  return { text: lines.join("\n"), images };
}

// ảnh lớn làm đầy bộ nhớ trình duyệt và tốn token
async function shrink(src) {
  if (!src || src.length < 200000) return src;
  try {
    const blob = await (await fetch(src)).blob();
    const { data, mime } = await readImage(blob);
    return `data:${mime};base64,${data}`;
  } catch {
    return src;
  }
}

async function readDocx(file) {
  const arrayBuffer = await file.arrayBuffer();
  const { value } = await mammoth.convertToHtml({ arrayBuffer }, { styleMap: ["u => u", "highlight => mark"] });
  const out = htmlToText(value);
  out.images = await Promise.all(out.images.map(shrink));
  try {
    const zip = await JSZip.loadAsync(arrayBuffer);
    const xml = await zip.file("word/document.xml")?.async("string");
    if (xml && /<m:oMath[ >]|<w:object[ >]/.test(xml)) {
      out.warning =
        "File này có công thức (Equation/MathType) mà bộ đọc Word không giữ được. Hãy xuất ra PDF rồi tải lên để AI đọc.";
    }
  } catch {
    /* không kiểm tra được thì bỏ qua */
  }
  return out;
}

const toBase64 = (blob) =>
  new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(",")[1]);
    r.onerror = () => reject(new Error("Không đọc được file."));
    r.readAsDataURL(blob);
  });

async function readImage(file) {
  const bmp = await createImageBitmap(file);
  const k = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bmp.width * k);
  canvas.height = Math.round(bmp.height * k);
  const g = canvas.getContext("2d");
  g.fillStyle = "#fff";
  g.fillRect(0, 0, canvas.width, canvas.height);
  g.drawImage(bmp, 0, 0, canvas.width, canvas.height);
  const data = canvas.toDataURL("image/jpeg", 0.85).split(",")[1];
  return { name: file.name, mime: "image/jpeg", data };
}

/** @returns {{text?, images?, warning?, media?}} */
export async function readFile(file) {
  const name = file.name.toLowerCase();
  if (name.endsWith(".docx")) return readDocx(file);
  if (name.endsWith(".txt") || name.endsWith(".md")) return { text: await file.text(), images: [] };
  if (file.type === "application/pdf" || name.endsWith(".pdf")) {
    if (file.size > 14e6) throw new Error("PDF quá lớn (tối đa 14 MB). Hãy tách nhỏ file.");
    const data = await toBase64(file);
    const pages = (atob(data).match(/\/Type\s*\/Page(?![a-zA-Z])/g) || []).length;
    return { media: { name: file.name, mime: "application/pdf", data, pages } };
  }
  if (file.type.startsWith("image/")) return { media: await readImage(file) };
  if (name.endsWith(".doc")) throw new Error("File .doc cũ chưa đọc được. Mở bằng Word và lưu lại thành .docx.");
  throw new Error("Chỉ nhận .docx, .txt, .pdf hoặc ảnh.");
}
