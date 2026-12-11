---
status: accepted
---

# Thiết bị bấm chỉ để tra cứu, giữ 3 tháng

Mỗi mốc nhân viên tự bấm lưu thêm thiết bị bấm: IP và User-Agent của request đã ghi mốc đó. Mục đích duy nhất là để cấp trên tra cứu khi có tranh chấp, nên thiết bị bấm không chặn bấm, không thành vi phạm và không ảnh hưởng cách tính công. Admin và CEO xem được mọi người. Head xem được người thuộc Unit mình vào ngày làm việc đang tra (theo Unit ghi trên bản ghi chấm công ngày đó, không theo Unit hiện tại). Member không xem được. Thiết bị bấm bị xóa khi ngày làm việc đã qua 3 tháng; giờ mốc và nguồn mốc vẫn giữ nguyên.

## Considered Options

- Chặn bấm hoặc ghi vi phạm khi IP nằm ngoài mạng công ty: IP mạng di động và VPN đổi liên tục, báo nhầm nhiều. Không chọn.
- Đánh dấu IP văn phòng (trong/ngoài văn phòng): chưa cần cho việc tra cứu. Sau này thêm được như một lớp hiển thị mà không đổi dữ liệu đã lưu.
- Mã định danh thiết bị bền vững (cookie, fingerprint) để bắt việc một máy bấm cho nhiều người: vượt quá mục đích tra cứu và đụng sâu hơn tới quyền riêng tư. Không chọn.
- Giữ thiết bị bấm vĩnh viễn cùng bản ghi chấm công: IP là dữ liệu cá nhân, mà tranh chấp thường xong trước khi chốt bảng công tháng sau. Không chọn.

## Consequences

- Mốc chấm hộ không có thiết bị bấm. Chấm hộ đè lên mốc tự bấm thì thiết bị bấm của mốc đó mất hẳn; lịch sử điều chỉnh chỉ giữ giờ cũ, không giữ thiết bị, để IP không nằm lại quá 3 tháng.
- Ngày đã quá 3 tháng thì màn tra cứu ghi "Đã hết hạn lưu" thay vì để trống.
- Thiết bị bấm không đưa vào file Excel bảng công.
- Bảng Attendance detail (ngày và tuần) hiện loại thiết bị (điện thoại, máy tính bảng, máy tính) và nhãn ngắn của từng mốc tự bấm; IP và User-Agent thô chỉ xem ở panel chi tiết của một người.
