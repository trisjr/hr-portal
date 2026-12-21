---
status: accepted
---

# Không có OT và báo trước đi muộn trong hệ thống

Bản đề xuất ngày 30/11 có đăng ký OT, thẻ chấm OT, tính giờ OT theo loại ngày và cột OT trong bảng công, cùng lệnh báo trước đi muộn. HR phản hồi ngày 03/12 bỏ hẳn OT khỏi hệ thống, không dời sang giai đoạn 2: OT vẫn đi qua hệ thống biểu mẫu sẵn có của HR. Báo trước đi muộn cũng không nằm trong phạm vi đã thống nhất. Vì vậy bot không ghi nhận OT dưới bất kỳ hình thức nào. Giờ làm sau 17:30 chỉ dùng làm bù cho số phút đi muộn đã được ân hạn, phần dư không được ghi lại.

## Consequences

- Đi muộn vẫn hỏi lý do như cũ; có lý do thì tạo đơn ân hạn cho Admin. Không còn đường nào để báo trước và được tính khác.
- Bảng công không có cột OT ở sheet nào.
- Thẻ hoặc trang cũ gửi verb `otPunch`, `otRequest`, `lateNotice` thì nhận lỗi "không hỗ trợ" thay vì lỗi thẻ không hợp lệ chung.
- Admin vẫn chấm hộ được vào ngày không làm việc. Mốc đó không sinh công hay giờ OT nào.
- Migration 2 chỉ xóa các cột OT và báo trước, không xóa dòng, vì production chưa có dữ liệu loại này. Môi trường khác nếu còn đơn OT hoặc báo trước cũ thì phải tự dọn.
