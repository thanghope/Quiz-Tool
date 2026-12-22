# Quiz-Tool
Tạo đề trắc nghiệm từ văn bản, Word, PDF, ảnh và làm bài trực tuyến.

## Chạy và đăng lên GitHub Pages
    npm install
    npm start        # chạy thử
    npm test         # test bộ nhận diện đề
    npm run deploy   # đăng lên gh-pages

## Định dạng đọc được ngay (0 token)
- `Câu 1:` hoặc `1)`; phương án `A.` `B.` (mỗi dòng hoặc chung một dòng)
- Đáp án: `Đáp án: B`, `*B.`, `Chọn B`, bảng đáp án cuối đề, gạch chân/tô sáng trong Word
- Đúng/sai: `a) ... [Đ]`; trả lời ngắn: `Đáp án: 5`
- Công thức LaTeX `$...$`

## AI (Gemini)
Bấm **Cài đặt AI**, dán key lấy tại https://aistudio.google.com/apikey.
Key lưu trong trình duyệt của từng người dùng. **Không viết key vào mã nguồn.**

Cách tiết kiệm token: đề đúng mẫu không gọi AI; chỉ giải các câu thiếu đáp án;
giải thích từng câu khi bấm; đề dài được chia đoạn; kết quả được lưu cache;
dùng Flash-Lite với mức suy luận tối thiểu.

Đổi model mặc định hoặc nhà cung cấp: `src/lib/ai.js`.
