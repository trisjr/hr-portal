---
status: accepted
---

# Realtime bằng SSE chỉ gửi tín hiệu, hub trong bộ nhớ

Trang Today phải tự cập nhật khi tới giờ mở hoặc đóng khung chấm công, và khi dữ liệu của người xem đổi ở chỗ khác (thiết bị khác, Admin chấm hộ hoặc quyết đơn, ngày lễ mới). Trang Approvals cũng phải tự cập nhật khi Admin khác quyết đơn. Ta tách hai việc. Chuyển trạng thái theo giờ do client tự hẹn giờ theo `nextChangeAt` mà server tính. Thay đổi do ghi dữ liệu thì server đẩy qua một kết nối SSE `GET /api/events` mỗi tab. Sự kiện chỉ là tín hiệu (`today`, `approvals`), không mang dữ liệu: client nhận tín hiệu thì gọi lại API như khi tải trang. Hub giữ danh sách kết nối trong bộ nhớ tiến trình; tín hiệu phát từ decorator bọc các repo ghi trong `service.ts`.

## Considered Options

- WebSocket: hai chiều nhưng action vẫn đi qua `POST /api/actions`, không cần chiều lên. Không chọn.
- Polling 15–30 giây: đơn giản nhưng trễ và tốn request khi không có gì đổi. Chỉ giữ dạng lưới an toàn: tải lại khi tab hiện lại, mạng nối lại hoặc SSE nối lại.
- Đẩy cả dữ liệu trong sự kiện: phải lặp lại quyền xem và cách dựng DTO ở đường thứ hai. Không chọn.
- Gọi `publish()` trong từng handler và job: dễ sót đường ghi mới. Không chọn.
- Pub/sub qua Postgres LISTEN/NOTIFY hoặc Redis: chỉ cần khi chạy nhiều instance. Chưa cần.

## Consequences

- Thêm một lý do phải chạy đúng 1 instance (cùng với scheduler và outbox). Muốn chạy nhiều instance thì hub phải đi qua Postgres LISTEN/NOTIFY.
- Chủ đề do server gán theo người xem (`today:<personnelId>`, `approvals` cho Admin); client không tự đăng ký chủ đề. Ngày lễ phát cho mọi người.
- Chủ đề `attendance` cho Admin, CEO và Head: phát mỗi lần ghi bản ghi chấm công của bất kỳ ai, để trang Attendance detail của người xem người khác tải lại. Một chủ đề chung, không chia theo Unit: tín hiệu không mang dữ liệu và API áp lại phạm vi xem, nên Head có thể tải lại thừa khi người Unit khác chấm công.
- Nghỉ phép và Ngày lễ không phát từ decorator bọc repo mà phát sau khi cache làm mới xong, vì trang Today đọc hai thứ này qua cache. Nghỉ phép do `import:hr` (tiến trình riêng) ghi nên chỉ tới các tab ở lần làm mới kế tiếp, chậm nhất khoảng 5 phút.
- Session kiểm lúc mở kết nối và ở mỗi heartbeat (~25 giây); hết hạn hoặc nhân viên bị tắt thì đóng stream. Mỗi người tối đa ~10 kết nối, quá thì đóng kết nối cũ nhất.
- Thiết bị vừa bấm cũng nhận lại tín hiệu của chính nó và tải thêm một lần; chấp nhận để không phải đánh id kết nối.
- Đang gõ dở mà dữ liệu đổi: tải lại ngầm, form còn trên màn giữ nguyên chữ; form biến mất vì việc đã xong ở chỗ khác thì báo một toast.
