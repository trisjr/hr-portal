---
status: accepted
---

# CEO có toàn bộ quyền thao tác của Admin

ADR 0001 ghi rằng Head và CEO không phải duyệt gì, và từ đó CEO chỉ được xem: báo cáo vai CEO, logwork và Chi tiết chấm công của mọi người. Ngày 09/12 đã quyết cấp cho CEO toàn bộ quyền của Admin. Phần "CEO không duyệt gì" của ADR 0001 vì vậy không còn đúng; phần còn lại của ADR 0001 giữ nguyên.

CEO giờ làm được mọi việc Admin làm: quyết đơn và xử lý ca vắng, ngày thiếu logwork trong Nhóm Admin, chấm hộ, xuất bảng công và tải file xuất, quản lý Nhân viên, Unit, Ngày lễ, Hạng mục logwork, sync ClickUp cho Unit. CEO cũng nhận các thông báo của Admin (`ADMIN_ALERT`, `EXPORT_READY` khi đóng tháng) và tín hiệu realtime `approvals`. Như Admin, CEO không xử lý việc của chính mình.

## Considered Options

- Đổi role của CEO thành Admin trong dữ liệu nhân sự: mất báo cáo vai CEO và mất nhãn CEO trong danh sách nhân viên. Không chọn.
- Chỉ cho CEO vào các trang Admin, không nhận thông báo Admin và không được ghi làm người duyệt: CEO phải tự vào trang mới biết có việc. Không chọn.
- Xếp Admin và CEO chung một danh sách khi chọn người ghi vào trường người duyệt của đơn: CEO có mã nhân viên nhỏ sẽ đứng tên gần như mọi đơn. Không chọn.

## Consequences

- Trường người duyệt của đơn vẫn ghi Admin đang hoạt động có mã nhân viên nhỏ nhất; chỉ khi không còn Admin nào khác người nộp mới ghi CEO. Admin hay CEO nào cũng quyết được đơn. Báo cáo Admin đếm đơn chờ CEO như đơn chờ Admin.
- Ngày 09/12 quyết thêm: CEO là cấp cao nhất nên phải xem được mọi thông tin Admin xem. Trang Báo cáo của CEO theo vai Admin, và báo cáo ngày, tuần gửi CEO thẻ vai Admin thay cho thẻ vai CEO. Báo cáo vai CEO (chỉ tỷ lệ, không tên nhân viên, issue #39) không còn ai nhận.
- Câu báo không đủ quyền đổi từ "Only Admin …" thành "Only Admin and CEO …".
