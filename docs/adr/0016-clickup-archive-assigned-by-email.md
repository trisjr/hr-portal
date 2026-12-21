---
status: proposed
---

# Bản lưu ClickUp được gán cho chính người đó, khớp theo email

Một phần thay ADR 0005: ADR đó để task không gán người và bỏ `ClickUpUserId`, vì trước đây ID ClickUp phải nhập tay cho từng người. Nay các Unit muốn mỗi bản lưu ClickUp hiện đúng người trên ClickUp (lọc theo assignee, xem việc của từng người). Ta gán bản lưu cho chính người có logwork, tìm tài khoản ClickUp bằng cách khớp email nhân viên với email member của Workspace mà token dịch vụ thấy được. ID tìm được lưu lại kèm email đã dùng để khớp, nên lần sync sau không phải tra lại.

## Considered Options

- Nhập tay ClickUp user ID cho từng nhân viên như thời ClickUp là nguồn logwork: thêm việc cho Admin và dễ sai. Không chọn.
- Tra member của Workspace ở mọi lượt sync, không lưu: đơn giản, nhưng job cuối ngày gọi lại cùng một danh sách cho từng người. Không chọn.
- Lưu ID vào bảng nhân viên: `import:hr` và form nhân viên ghi đè cả hàng, phải giữ cột này ở mọi đường ghi, và DTO nhân viên đổi theo. Không chọn; ID nằm ở chỗ lưu riêng của Sync ClickUp.

## Consequences

- ID đã lưu chỉ dùng khi email đã khớp vẫn trùng email hiện tại của nhân viên (không phân biệt hoa thường); email đổi thì khớp lại.
- Không khớp được email (chưa vào Workspace, khác email, guest không thấy được) thì vẫn ghi bản lưu, không gán ai, lượt sync vẫn thành công; chỉ ghi log. Không lưu kết quả không khớp, lần sync sau tra lại.
- ClickUp không nhận ID đã lưu (người đã rời Workspace) thì bỏ ID đó và ghi lại bản lưu không gán ai.
- Chỉ thêm người vào assignee, không bao giờ bỏ: assignee người khác tự thêm trên ClickUp được giữ. Tên và mô tả vẫn bị ghi đè như ADR 0005. Bản lưu cũ được gán ở lần sync kế tiếp.
- Người được gán có thể nhận thông báo ClickUp mỗi lần sync ghi lại bản lưu.
- Không gửi thẻ vào Nhóm Admin vì lỗi gán người.
