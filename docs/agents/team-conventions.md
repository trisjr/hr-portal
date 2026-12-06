# Quy ước chung cho các teammate

Mọi agent trong `.claude/agents/` đọc file này trước khi bắt đầu việc.

## Nguồn sự thật

- Quyết định và thuật ngữ: `docs/adr/` và `GLOSSARY.md` ở gốc repo. Dùng đúng tên tiếng Anh trong glossary cho identifier.
- Hành vi hiện tại: test của module. Test domain ghi mã quy tắc trong tên (`R8`, `R14`).
- Spec gốc: `docs/requirements/HR-Portal-Dev-Spec-M365.md`, viết cho thời SharePoint/Teams. Chỉ đọc làm bối cảnh; lệch với ADR, glossary hay test thì các nguồn kia thắng.
- Chỗ các nguồn đều không nói rõ: ghi lại chỗ mơ hồ, đề xuất một cách hiểu, rồi hỏi. Mọi giả định đều phải ghi trong báo cáo.

## Contract

- `apps/api/src/shared/` là contract giữa các module. Gọi module khác qua interface trong đó và dùng fake khi cần test.
- Contract thiếu hoặc sai: nhắn lead, kèm chữ ký (signature) muốn đổi và lý do. Trong lúc chờ, tiếp tục với phần không bị chặn.

## Thời gian

- Lưu mốc giờ dạng UTC, tính toán nghiệp vụ theo `Asia/Ho_Chi_Minh`.
- Code nhận thời điểm hiện tại (`now`) qua tham số hoặc qua clock được inject, để test được với giờ giả.
- Test chạy với múi giờ cố định, không phụ thuộc múi giờ của máy.

## Bí mật

Token, client secret, site ID đọc từ biến môi trường. Thêm tên biến (không kèm giá trị) vào `.env.example`.
