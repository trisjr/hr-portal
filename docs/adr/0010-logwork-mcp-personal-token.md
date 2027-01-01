---
status: accepted
---

# Agent AI ghi logwork qua MCP bằng token cá nhân

Một phần bị thay bởi ADR 0011: ngoài ca, lượt ghi của agent thành bản nháp; agent không còn sửa, xóa dòng logwork. Một phần bị thay bởi ADR 0013: mọi người Active tạo được token cá nhân. Một phần bị thay bởi ADR 0018: MCP không còn chỉ cho logwork, token có quyền gửi thì gửi được Tin agent. Một phần bị thay bởi ADR 0020: token có quyền quản lý Ngày lễ thì sửa được Ngày lễ và Ngày làm thay của cả công ty. Một phần bị thay bởi ADR 0021: token có quyền quản lý dự án thì thêm, sửa được Dự án logwork. Token cá nhân nay được quản lý ở trang Settings (#362).

Nhân viên muốn để agent AI (Claude Code, VS Code/Copilot) tự soạn và ghi logwork. Ta mở endpoint MCP `/mcp` ngay trong `apps/api`, chỉ cho logwork, xác thực bằng token cá nhân do chính người phải logwork tạo trên trang Logwork. Mỗi token chỉ đọc và ghi logwork của chính chủ, qua đúng các luật ghi của site; dòng ghi qua agent vẫn là tự khai, server không bắt duyệt từng dòng. Bật bằng cờ `MCP_ENABLED`, mặc định tắt.

## Considered Options

- Một agent trung tâm ghi logwork cho nhiều người (ví dụ đọc ClickUp hay GitHub của cả team): trái luật "không ai ghi logwork của người khác" và định nghĩa logwork là tự khai. Không chọn; muốn làm thì cần ADR mới.
- Làm OAuth ngay, HR Portal tự làm authorization server trên nền magic link: cần cho claude.ai connector và ChatGPT, vì hai client này không gửi được token riêng của từng người. Cỡ L, trong khi bản đầu chỉ cần Claude Code và VS Code. Để giai đoạn 2; tool và lõi ghi giữ nguyên, chỉ thay bước nhận diện người gọi.
- Đăng nhập bằng Microsoft Entra: phần Entra cho client MCP còn preview, ChatGPT và VS Code chưa dùng được, và service đang không có App registration Entra (ADR 0008). Không chọn.
- Server MCP stdio riêng gọi HTTP API: vướng kiểm `Origin` và cookie phiên của `/api/*`, còn hàng đợi ghi logwork nằm trong bộ nhớ của service duy nhất. Không chọn.

## Consequences

- Chỉ logwork: agent không chấm công, không quyết ngày thiếu logwork, không có tool ClickUp. Dòng ghi qua MCP vẫn tự đi theo Sync ClickUp như dòng nhập trên site.
- Kể cả Head, Admin và CEO cũng chỉ đọc logwork của chính mình qua MCP.
- Agent được sửa và xóa mọi dòng của chính chủ, kể cả dòng nhập tay; xóa luôn phải hỏi người dùng xác nhận.
- Chỉ người Active và phải logwork mới tạo được token. Một người có nhiều token, mỗi token có tên, hạn tối đa 90 ngày, chỉ hiện một lần lúc tạo, chủ tự thu hồi và thấy lần dùng gần nhất. Admin không xem hay thu hồi token của người khác; người không còn Active thì token hết tác dụng ở request kế tiếp.
- Mỗi dòng lưu nguồn ghi (`site`/`mcp`) và token đã ghi, nhưng không hiện nhãn trên trang, báo cáo hay Nhóm Admin. Chưa có nhật ký sửa, xóa logwork, cho cả site lẫn MCP.
- Thêm dòng bắt buộc có `requestId` để agent gọi lại không sinh dòng trùng. Mỗi token tối đa 30 lượt ghi và 120 lượt đọc mỗi phút, đếm trong bộ nhớ.
- Bản đầu có 5 tool: `get_logwork_context`, `list_logwork_days`, `add_logwork_entry`, `update_logwork_entry`, `delete_logwork_entry`. Chưa có tool ghi nhiều dòng một lượt.
- `list_logwork_days` đọc theo mode (`daily` mặc định, `weekly`, `monthly`, `top5`) và chỉ trả dòng logwork, không kèm chi tiết trừ khi agent xin, để mỗi lượt đọc tốn ít token (#316). Dự án và bản nháp chỉ có ở `get_logwork_context`.
