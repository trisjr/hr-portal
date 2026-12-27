---
status: accepted
---

# Agent AI gửi tin Teams qua MCP dưới tên chủ token

Nhân viên muốn nhờ agent AI báo tiến độ, gửi báo cáo công việc vào group chat của dự án hoặc cho một đồng nghiệp. Ta mở thêm một tool trên `/mcp` để gửi Tin agent, đi qua hàng đợi thông báo và flow Power Automate đang có. Mọi người Active gửi được, nhưng chỉ bằng token cá nhân được bật quyền gửi lúc tạo; token đã có không tự có quyền này. Mỗi tin luôn ghi tên người gửi do server thêm. Thay một phần ADR 0010 (MCP chỉ cho logwork).

## Considered Options

- Chỉ Admin và CEO được gửi: ít rủi ro hơn, nhưng người cần báo tiến độ dự án là người làm dự án. Không chọn. HR Portal không lưu ai thuộc dự án nào, nên ai có quyền gửi cũng gửi được vào mọi Nhóm dự án.
- Mọi token đều gửi được: ít code hơn, nhưng token cũ được tạo chỉ để ghi logwork; lộ một token là gửi được tin mang tên HR Portal cho cả công ty. Không chọn.
- Agent gửi báo cáo ngày, báo cáo tuần có sẵn: các báo cáo này đã tự gửi và chứa dữ liệu chấm công, không hợp với nhóm dự án. Không chọn.
- Agent gửi thẳng ID group chat: linh hoạt hơn, nhưng gửi được cả vào Nhóm Admin và mọi nhóm mà tài khoản flow có mặt. Không chọn; agent gửi mã dự án, server tìm ID.
- Không bắt hỏi người dùng trước khi gửi: cần cho agent chạy theo lịch, nhưng tin đã gửi không thu hồi được. Không chọn.

## Consequences

- Dự án có thêm ID group chat, không bắt buộc, do Admin và CEO nhập bằng ID hoặc URL chat Teams; server tách ID và từ chối ID không đúng dạng `19:...@thread.v2`. Hai dự án dùng chung một nhóm được, nhưng không gắn được ID của Nhóm Admin. Chỉ group chat, chưa hỗ trợ channel.
- Gửi vào Nhóm dự án cần dự án đang dùng, có mã và có ID nhóm. Gửi 1-1 cần email hoặc Tên ngắn khớp đúng một người Active, mỗi lượt một người. Không có tool liệt kê nhân viên, và agent không thấy ID nhóm.
- Tin gồm tiêu đề (tối đa 100 ký tự), nội dung (tối đa 2.000 ký tự, cho in đậm và danh sách) và tối đa một link ở nút, nút ghi tên miền của link. Tiêu đề hay nội dung có link Markdown bị từ chối, để người nhận luôn biết link dẫn tới đâu.
- Tool mang cờ để client hỏi người dùng trước mỗi lượt gửi. Cờ do client thực hiện, server không ép được; agent chạy không người trực có thể kẹt ở bước này.
- Teams giới hạn khoảng 25 tin mỗi 5 phút cho mỗi connection, dùng chung với nhắc chấm công và link đăng nhập. Vì vậy Tin agent xếp sau mọi thông báo của HR Portal, mỗi người tối đa 5 tin và cả công ty tối đa 10 tin mỗi 5 phút, đếm theo người chứ không theo token.
- Mỗi lượt gửi bắt buộc có `requestId`. Tool trả "đã xếp hàng", không chờ Teams; gọi lại cùng `requestId` và nội dung thì chỉ trả trạng thái, khác nội dung thì báo lỗi.
- Lưu người gửi, token và nội dung cùng các thông báo khác. Không có trang lịch sử; tin lỗi hiện ở mục "Thông báo gửi lỗi" của Admin, không kèm nội dung.
- Chưa có sửa tin, hẹn giờ, đính kèm file hay nhắc tên (@mention).
- Tài khoản của mọi bản flow phải là thành viên của từng Nhóm dự án. Điều kiện này chưa kiểm trên production.
