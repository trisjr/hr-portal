---
status: accepted
---

# Sync logwork một chiều sang ClickUp để lưu trữ

Một phần bị thay bởi ADR 0016: bản lưu được gán cho chính người đó, tìm tài khoản ClickUp theo email. ADR 0017 thêm việc đóng bản lưu khi tuần đã qua.

ADR 0003 bỏ việc đọc logwork từ ClickUp, nhưng các Unit vẫn muốn có bản weekly report trên ClickUp như trước. Ta cho HR Portal ghi logwork sang ClickUp theo một chiều: mỗi người, mỗi tuần, mỗi hạng mục là một task (bản lưu ClickUp), nội dung luôn ghi đè từ logwork trên HR Portal. ClickUp chỉ là nơi lưu trữ; HR Portal không đọc lại, nên logwork, ngày thiếu logwork và báo cáo không phụ thuộc ClickUp. Tính năng là phần hỗ trợ: mỗi người tự bật cho mình, mặc định tắt.

## Considered Options

- Đồng bộ hai chiều hoặc nhận lại task do người dùng tự tạo theo tên: lại sinh lỗi đọc và trùng task như thời ClickUp là nguồn logwork. Không chọn.
- Mỗi Unit cấu hình một List cố định: chắc chắn hơn, nhưng các Unit đang xếp task theo List sprint trong một Folder. Chọn Folder và tự tìm List sprint của tuần, rồi giữ task ở List đã tạo.

## Consequences

- Một token ClickUp của tài khoản dịch vụ cho cả hệ thống; task không gán người, không cần lại `ClickUpUserId`.
- Sync tự động ở job cuối ngày chỉ cho tuần hiện tại; tuần đã qua chỉ sync khi có người chủ động kích hoạt (người đó cho tuần của mình, Admin cho một Unit hoặc một người đã bật). Bật Sync ClickUp là sync luôn tuần hiện tại; tắt thì giữ nguyên các task đã tạo.
- HR Portal chỉ sửa task do chính nó tạo, tìm theo task id đã lưu, không bao giờ theo tên. Mỗi lần sync ghi đè cả tên lẫn mô tả task: sửa tay trên ClickUp bị mất, đổi tên ngắn thì tên task đổi theo; xóa hết dòng thì task còn lại với nội dung rỗng.
- Sync lỗi không gửi thẻ vào Nhóm Admin, trừ khi token hỏng.
- Chi tiết dòng logwork không chép sang bản lưu: bản lưu chỉ có giờ, nội dung và link của từng dòng.
