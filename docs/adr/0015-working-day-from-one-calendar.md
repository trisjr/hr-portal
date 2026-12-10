---
status: proposed
---

# Ngày làm việc tính từ một lịch chung, gồm cả Ngày làm thay

Nhà nước đôi khi dời một ngày làm việc sang Thứ 7 để kỳ nghỉ lễ dài hơn, và công ty có thể chọn đi làm ngày đó (issue #113). Trước đây "ngày làm việc" ngầm là T2–T6 trừ Ngày lễ, và nhiều chỗ tự kiểm tra cuối tuần bằng thứ trong tuần thay vì hỏi lịch: đánh giá ngày, sync Bảng giờ, Excel bảng công, báo cáo và biểu đồ tuần, chấm hộ, cả các test double. Ta định nghĩa lại: ngày làm việc = (T2–T6 ∪ Ngày làm thay) − Ngày lễ, và mọi chỗ cần biết một ngày có phải ngày làm việc hay không đều hỏi một lịch chung, không tự suy từ thứ trong tuần.

Ngày làm thay là một ngày Thứ 7 hoặc Chủ nhật áp cho cả công ty, đứng riêng (không gắn với Ngày lễ nào), và trong ngày đó mọi luật chạy như một ngày thường: 2 ca, ca vắng, Ro, ân hạn, thiếu logwork, báo cáo 18:00, Bảng giờ, nghỉ phép, chấm hộ.

## Considered Options

- Vá từng chỗ đang kiểm tra cuối tuần cho biết thêm Ngày làm thay: ít thay đổi trước mắt, nhưng mỗi tính năng mới lại có thể tự viết `dayOfWeek >= 6` và quên ngày làm thay. Không chọn.
- Ghép mỗi Ngày làm thay với một Ngày lễ: khớp cách nhà nước thông báo, nhưng thêm ràng buộc và xóa dây chuyền mà tính công không cần. Không chọn.
- Không làm, công ty chỉ khai Ngày lễ: vẫn là cách tạm cho tới khi có tính năng này, nhưng không ghi nhận được công của ngày Thứ 7 đi làm.

## Consequences

- Một ngày không thể vừa là Ngày lễ vừa là Ngày làm thay: thêm bên này vào ngày đã có bên kia bị từ chối.
- Ngày làm thay được thêm, đổi tên, xóa trên trang Ngày lễ, cùng quyền và cùng khung sửa lùi như Ngày lễ; sau mỗi thay đổi công được tính lại. Không gửi thông báo Teams.
- Ân hạn vẫn tính theo tuần lịch T2–CN, nên ngày làm thay dùng chung lượt ân hạn của tuần đó.
- Báo cáo tuần gửi vào ngày làm việc cuối của tuần, nên tuần có Thứ 7 làm thay thì báo cáo tuần gửi 18:00 Thứ 7. Các màn hình theo tuần thêm cột cho ngày làm thay khi tuần có ngày đó.
- Thứ trong tuần vẫn dùng cho việc không phải luật ngày làm việc, như tên thứ hiển thị hay tính số tuần ISO.
