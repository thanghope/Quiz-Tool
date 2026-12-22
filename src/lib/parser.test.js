import { parseQuestions, toDocument, U0, U1 } from "./parser";
import { grade } from "./exam";
import { splitChunks } from "./ai";

const one = (s) => parseQuestions(s).questions;

test("định dạng cũ 1) vẫn chạy và chấm đúng", () => {
  const [q] = one("1) 1+1=?\nA. 1\nB. 2\nC. 3\nD. 4\nĐáp án: B");
  expect(q.answer).toBe(1);
  expect(grade(q, 1).state).toBe("right");
});

test("Câu n:, phương án chung dòng, dấu *, Chọn X sau lời giải", () => {
  const qs = one(`Câu 1: Thủ đô? A. Huế B. Hà Nội C. Vinh D. Cần Thơ
Đáp án: B
Câu 2 (0,25 điểm). Chọn từ đúng
A. x    *B. y    C. z    D. t
Câu 3: 2+3=
A. 4
B. 5
Lời giải
Ta có 2+3=5.
Chọn B.`);
  expect(qs.map((q) => q.answer)).toEqual([1, 1, 1]);
  expect(qs[0].options).toEqual(["Huế", "Hà Nội", "Vinh", "Cần Thơ"]);
  expect(qs[2].explain).toBe("Ta có 2+3=5.");
});

test("phát biểu đánh số trong câu không bị tách thành câu mới", () => {
  const qs = one("Câu 1: Cho các phát biểu:\n1. Sắt dẫn điện.\n2. Nhôm nhẹ.\nSố phát biểu đúng là\nA. 1\nB. 2\nC. 0\nD. 3");
  expect(qs).toHaveLength(1);
  expect(qs[0].answer).toBeNull();
});

test("đề 3 phần + bảng đáp án cuối đề", () => {
  const qs = one(`PHẦN I. Câu trắc nghiệm nhiều phương án
Câu 1. a
A. 1
B. 2
C. 3
D. 4
PHẦN II. Câu trắc nghiệm đúng sai
Câu 1. Cho hàm số
a) ý một
b) ý hai
c) ý ba
d) ý bốn
PHẦN III. Câu trả lời ngắn
Câu 1. Tính 25:2
ĐÁP ÁN
PHẦN I
1. C
PHẦN II
1. a) Đ b) S c) S d) Đ
PHẦN III
1. 12,5`);
  expect(qs.map((q) => q.type)).toEqual(["mc", "tf", "sa"]);
  expect(qs[0].answer).toBe(2);
  expect(qs[1].answer).toEqual([true, false, false, true]);
  expect(qs[2].answer).toBe("12,5");
  expect(grade(qs[1], { 0: true, 1: false, 2: true, 3: true }).earned).toBe(0.5);
  expect(grade(qs[2], "12.5").state).toBe("right");
});

test("bảng đáp án dạng 2 hàng", () => {
  const body = [1, 2, 3].map((n) => `Câu ${n}: q\nA. a\nB. b\nC. c\nD. d`).join("\n");
  expect(one(`${body}\nBẢNG ĐÁP ÁN\nCâu\t1\t2\t3\nĐáp án\tB\tC\tA`).map((q) => q.answer)).toEqual([1, 2, 0]);
});

test("gạch chân nhãn = đáp án; gạch chân trong từ (phát âm) thì giữ", () => {
  const [a] = one(`Câu 1: x\nA. một\n${U0}B${U1}. hai`);
  expect(a.answer).toBe(1);
  expect(a.options[1]).toBe("hai");
  const [b] = one(`Câu 1: Phát âm\nA. h${U0}ea${U1}d\nB. m${U0}ea${U1}t`);
  expect(b.answer).toBeNull();
  expect(b.options[0]).toBe(`h${U0}ea${U1}d`);
});

test("đoạn dẫn chung và đề không đánh số", () => {
  const qs = one(`Đọc đoạn sau (từ câu 1 đến câu 2):
Nội dung đoạn.
Câu 1: a
A. 1
B. 2
Câu 2: b
A. 1
B. 2`);
  expect(qs.every((q) => q.context.includes("Nội dung đoạn."))).toBe(true);
  expect(one("Trời màu gì?\nA. xanh\nB. đỏ\n\nLá màu gì?\nA. xanh\nB. tím")).toHaveLength(2);
});

test("xuất ra rồi đọc lại không mất dữ liệu", () => {
  const src = one("Câu 1: a\nA. 1\n~B. 2\nGiải thích: vì thế\nCâu 2: đúng sai?\na) x [Đ~]\nb) y [S~]\nCâu 3: tính\nĐáp án: ~7");
  const back = one(toDocument(src));
  const strip = (l) => l.map(({ id, num, ...q }) => q);
  expect(strip(back)).toEqual(strip(src));
  expect(src.map((q) => q.aiAnswer)).toEqual([true, true, true]);
});

test("chia đoạn theo ranh giới câu, giữ bảng đáp án", () => {
  const body = Array.from({ length: 120 }, (_, i) => `Câu ${i + 1}: ${"nội dung ".repeat(10)}\nA. a\nB. b\nC. c\nD. d`).join("\n");
  const chunks = splitChunks(`${body}\nĐÁP ÁN\n${Array.from({ length: 120 }, (_, i) => `${i + 1}.A`).join(" ")}`);
  expect(chunks.length).toBeGreaterThan(1);
  chunks.forEach((c) => expect(c).toContain("ĐÁP ÁN"));
  const all = chunks.flatMap((c) => one(c));
  expect(all).toHaveLength(120);
  expect(all.every((q) => q.answer === 0)).toBe(true);
});

test("phương án dính liền, lời giải cuối đề, đoạn dẫn sau khi đánh số lại", () => {
  expect(one("Câu 1: 1+1?\nA.1 B.2 C.3 D.4")[0].options).toEqual(["1", "2", "3", "4"]);
  const r = parseQuestions("Câu 1: a\nA. 1\nB. 2\nHƯỚNG DẪN GIẢI\nCâu 1. Chọn B\nvì vậy");
  expect([r.questions.length, r.failed.length, r.questions[0].answer]).toEqual([1, 0, 1]);
  const [q] = one("Đọc đoạn sau (từ câu 5 đến câu 8):\nNội dung.\nCâu 1: a\nA. 1\nB. 2");
  expect(q.context).toContain("Nội dung.");
});

test("đầu đề có chữ ĐÁP ÁN không bị coi là bảng đáp án", () => {
  expect(one("ĐÁP ÁN\nCâu 1: Đâu đúng?\nA. x\n*B. y\nCâu 2: Sau đó?\nA. x\nB. y")).toHaveLength(2);
});
