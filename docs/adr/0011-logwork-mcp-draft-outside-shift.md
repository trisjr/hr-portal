---
status: proposed
---

# Agent ghi logwork ngoài ca thành bản nháp, chủ xác nhận trên site

ADR 0010 cho agent AI ghi, sửa, xóa logwork của chính chủ mà không cần duyệt từng dòng. Ta muốn logwork phản ánh việc làm trong giờ, nên siết lại: lượt thêm dòng qua MCP chỉ vào logwork khi chủ đang trong ca (có ca đã có mốc In, chưa có mốc Out mà khung Out còn mở); ngoài ra thành bản nháp logwork. Chủ xác nhận bản nháp trên trang Logwork; khi đó bản nháp thành dòng logwork của ngày ghi trên bản nháp, giờ nhập là lúc xác nhận. Bản nháp chưa phải logwork nên không tính cho ngày thiếu logwork, báo cáo hay Sync ClickUp. Thay một phần ADR 0010.

## Considered Options

- Thêm trạng thái nháp vào dòng logwork: mọi chỗ đọc logwork (ngày thiếu logwork, báo cáo, Sync ClickUp, xuất Excel) phải lọc, quên một chỗ là nháp lọt ra. Không chọn; bản nháp là khái niệm riêng, dòng logwork vẫn không có trạng thái.
- Mọi lượt ghi qua MCP đều thành nháp: an toàn nhất nhưng bắt người dùng xác nhận cả việc ghi ngay trong giờ. Không chọn.
- Giờ làm việc theo khung ca cố định (08:00–12:00, 13:30–17:30): dễ đoán, nhưng phải tự xử lý nghỉ phép, ngày lễ, làm bù. Chọn theo mốc chấm công thật.
- Cho agent tự xác nhận hoặc cho Head, Admin xác nhận hộ: mất ý nghĩa xác nhận của chính chủ. Không chọn.

## Consequences

- Xét theo lúc agent gọi, không theo ngày của dòng: trong ca thì ghi bù ngày cũ vẫn vào logwork luôn. Quên bấm Out chiều thì tới 23:59 vẫn tính là trong ca. Mốc In do Admin chấm hộ cũng tính.
- Vẫn một tool `add_logwork_entry`; server quyết và trả `recorded` hoặc `draft`, kèm lời nhắc vào trang Logwork xác nhận. Không có tool xác nhận.
- Agent không sửa hay xóa dòng logwork nữa, kể cả dòng chính nó vừa ghi trong ca; `update_logwork_entry` và `delete_logwork_entry` chỉ nhận bản nháp. Tool đọc trả cả bản nháp, có đánh dấu.
- Bản nháp dùng chung `requestId` chống trùng và hạn 30 lượt ghi mỗi phút của token.
- Luật ghi của site kiểm cả lúc tạo nháp lẫn lúc xác nhận; hạng mục ngừng dùng thì phải đổi trước khi xác nhận, tháng đã chốt thì bản nháp chỉ còn bỏ được.
- Trên trang Logwork, chủ sửa, bỏ, xác nhận từng bản nháp hoặc cả ngày; xác nhận cả ngày thì các dòng cùng giờ nhập, xếp theo thứ tự tạo nháp. Bản nháp không tự hết hạn, không nhắc, không vào Nhóm Admin; chỉ chủ thấy.
- Dòng đã ghi qua MCP trước thay đổi này giữ nguyên là logwork.
