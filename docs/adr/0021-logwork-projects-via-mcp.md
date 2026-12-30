---
status: accepted
---

# Agent AI quản lý Dự án logwork qua MCP

Admin và CEO muốn nhờ agent AI thêm và sửa Dự án logwork thay vì nhập từng dự án trên trang Logwork projects. Ta mở thêm tool trên `/mcp` để xem, thêm và sửa dự án (tên, mã ClickUp, mô tả, ngừng dùng hoặc dùng lại), đi qua đúng các luật ghi của trang. Chỉ token cá nhân được bật quyền quản lý dự án lúc tạo mới thấy các tool này, và chủ token phải đang là Admin hoặc CEO ở mỗi request. Thay một phần ADR 0010 (MCP chỉ đụng tới dữ liệu của chính chủ token).

## Considered Options

- Gộp vào quyền quản lý Ngày lễ (ADR 0020): bớt một công tắc, nhưng token được tạo chỉ để sửa Ngày lễ sẽ tự có thêm quyền. Không chọn.
- Chỉ xét role, mọi token của Admin và CEO đều dùng được: ít code hơn, nhưng token cũ được tạo chỉ để ghi logwork. Không chọn, cùng lý do với ADR 0018 và 0020.
- Cho cả owner như Ngày lễ: trang Logwork projects chỉ cho Admin và CEO, nên MCP sẽ rộng quyền hơn trang. Không chọn.
- Agent gắn hoặc đổi được Nhóm dự án: token có thêm quyền gửi tin sẽ gắn được một nhóm bất kỳ rồi gửi tin vào đó, mở lại đường mà ADR 0018 đã chặn. Không chọn; gắn nhóm chỉ làm trên trang.
- Bắt buộc có mã ClickUp khi thêm qua MCP: tránh được dự án mà agent không thấy, nhưng MCP và trang thành hai bộ luật. Không chọn.

## Consequences

- Ba tool: `list_logwork_projects`, `add_logwork_project`, `update_logwork_project`. Danh sách gồm cả dự án ngừng dùng và dự án chưa có mã, nên lượt sửa chọn dự án bằng ID chứ không bằng mã. Xem danh sách này cũng cần quyền quản lý dự án.
- Agent chỉ biết dự án có Nhóm dự án hay chưa, không thấy ID nhóm. Đổi thứ tự vẫn làm trên trang. Không có tool xóa vì dự án không bao giờ bị xóa, và không có tool thêm nhiều dự án một lượt.
- Quyền chọn lúc tạo, không đổi được sau đó; token đã có không tự có quyền này. Chủ thôi là Admin hoặc CEO thì mất quyền ở request kế tiếp, token vẫn ghi logwork được.
- Mọi lượt ghi mang cờ để client hỏi người dùng trước. Cờ do client thực hiện, server không ép được.
- Dự án thêm mà không có mã thì `get_logwork_context` bỏ qua và không agent nào ghi logwork vào được; chỉ token quản lý được dự án vẫn thấy nó qua `list_logwork_projects`. Mô tả tool dặn agent hỏi người dùng về mã.
- Mô tả tool cảnh báo hai hệ quả có sẵn của lượt đổi tên và ngừng dùng, giống như trên trang. Bản nháp logwork giữ tên cũ, nên chủ bản nháp phải chọn lại dự án mới xác nhận được. Đổi tên giữa tuần thì logwork tuần đó tách thành hai bản lưu ClickUp: bản cũ mất mã và hiện tên cũ, bản mới dùng mã.
- Lượt thêm không cần `requestId`: gọi lại thì bị từ chối vì trùng tên.
- Lượt ghi qua MCP để lại một dòng log của service (người, token, tool, dự án), và tính vào hạn mức đọc, ghi chung của token.
