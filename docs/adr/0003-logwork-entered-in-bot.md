---
status: proposed
---

# Logwork nhập thẳng vào bot, bỏ đọc ClickUp

Một phần bị thay bởi ADR 0013: mọi người Active được logwork, `LogworkRequired` chỉ quyết ai bị xét ngày thiếu logwork.

Spec v1.0 lấy logwork từ ClickUp làm "Proof-of-Work độc lập", nhưng thực tế nhân viên chỉ tự khai văn bản tự do trong mô tả một task report mỗi tuần, và team không dùng ClickUp cho việc gì khác. Bot phải parse markdown nên sinh trạng thái `Lỗi đọc`, phụ thuộc token, giới hạn request và định dạng API của ClickUp. Ta cho nhân viên nhập logwork có cấu trúc trên site HR (trang Logwork và màn Check-out chiều), lưu ở database của bot. Mỗi dòng nhập khi xong một việc, gồm giờ nhập do bot ghi, hạng mục, nội dung và có thể kèm nhiều link; dòng không có trạng thái. Logwork không khóa; ngày thiếu logwork vẫn do Admin xử lý như ADR 0001. Chờ BOM xác nhận việc bỏ tính "độc lập" của ClickUp.

## Consequences

- Cắt hẳn khi deploy bản bỏ ClickUp, không chạy song song, không có mốc cutover riêng: mọi ngày làm việc từ `GO_LIVE_DATE` nhập logwork trên site. Không import từ ClickUp; `LogworkStatus` và `ClickUpTasks` đã lưu chỉ bị tính lại khi ngày đó có lượt Check-out chiều hay dòng logwork mới.
- `Lỗi đọc` chỉ còn cho dữ liệu cũ, rồi bỏ hẳn khỏi model khi production không còn ngày nào mang nó (#228); bỏ báo lỗi đọc lúc 18:00 và việc đọc lại ClickUp ở job cuối ngày. Bỏ `ClickUpUserId`, chỉ dựa vào `LogworkRequired`.
- Giờ của dòng là lúc bấm thêm, không sửa được, sửa nội dung không đổi giờ; dòng ghi bù cho ngày cũ hiện cả ngày nhập. Các dòng trong ngày xếp theo giờ.
- Báo cáo tuần đếm số dòng logwork theo người và Unit, thay cho đếm task Done và In Progress; không gộp dòng, không có gợi ý chép việc từ ngày trước.
- Ngày thiếu logwork xét ở job cuối ngày, không phải 18:00. `LogworkStatus` theo dòng thực tế cho tới khi Admin quyết rồi giữ nguyên, nên ghi bù sau Reject không gỡ vi phạm. Logwork sửa được tới mốc chốt tháng, sau đó chỉ xem.
- Member xem logwork của mình, Head xem của Unit mình, Admin và CEO xem của tất cả.
