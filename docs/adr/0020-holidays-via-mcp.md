---
status: accepted
---

# Agent AI quản lý Ngày lễ và Ngày làm thay qua MCP

Admin, CEO và owner muốn nhờ agent AI nhập lịch nghỉ từ thông báo của nhà nước hay công ty thay vì gõ từng dòng trên trang Ngày lễ. Ta mở thêm tool trên `/mcp` để xem, thêm, đổi tên, xóa Ngày lễ và Ngày làm thay, đi qua đúng các luật ghi của trang. Chỉ token cá nhân được bật quyền quản lý Ngày lễ lúc tạo mới thấy các tool này, và chủ token phải đang là Admin, CEO hoặc owner ở mỗi request. Thay một phần ADR 0010 (MCP chỉ đụng tới dữ liệu của chính chủ token).

## Considered Options

- Chỉ xét role, mọi token của Admin đều dùng được: ít code hơn, nhưng token cũ được tạo chỉ để ghi logwork; lộ một token là sửa được công của cả công ty. Không chọn, cùng lý do với quyền gửi Tin agent (ADR 0018).
- Chỉ cho Admin và owner, chặn CEO: trái ADR 0012, và CEO vẫn sửa được trên trang. Không chọn.
- Agent chỉ ghi được từ hôm nay trở đi: tránh được việc tính lại công đã qua, nhưng MCP và trang thành hai bộ luật. Không chọn; agent sửa lùi được như trang, tới ngày 1 tháng trước.
- Tool nhập nhiều kỳ nghỉ một lượt: phải thêm luật cho lượt có một kỳ sai, trong khi cả năm chỉ có vài kỳ. Không chọn.
- Ít tool hơn, có tham số chọn Ngày lễ hay Ngày làm thay: hai loại nhận ngày khác nhau (nhiều ngày và đúng một ngày) nên agent dễ gọi sai. Không chọn.

## Consequences

- Owner không có hồ sơ nhân viên Active thì không tạo được token, nên chỉ sửa trên trang.
- Quyền chọn lúc tạo, không đổi được sau đó; token đã có không tự có quyền này. Chủ thôi là Admin, CEO hoặc owner thì mất quyền ở request kế tiếp, token vẫn ghi logwork được.
- Xem danh sách Ngày lễ qua MCP cũng cần quyền này.
- Mọi lượt ghi mang cờ để client hỏi người dùng trước. Cờ do client thực hiện, server không ép được; agent chạy không người trực vẫn có thể sửa công của ngày đã qua.
- Kết quả lượt ghi báo ngày nào được tính lại công và tháng đã chốt nào phải xuất lại bảng công bằng tay.
- Lượt ghi qua MCP để lại một dòng log của service (người, token, tool, các ngày). Chưa có nhật ký trong cơ sở dữ liệu, cho cả trang lẫn MCP.
- Tên server MCP vẫn là `hr-portal-logwork`, để không ai phải sửa cấu hình agent.
