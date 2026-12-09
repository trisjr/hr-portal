---
status: proposed
---

# Bảng giờ sync một chiều sang SharePoint List qua flow Power Automate

HR cần xem giờ 4 mốc và giờ làm của từng người, từng ngày trên SharePoint. Ta cho HR Portal chép bảng giờ sang một SharePoint List (`HR_Timesheet`) theo một chiều, qua một flow Power Automate có trigger HTTP, giống cách gửi thông báo Teams. HR Portal vẫn là nguồn; List chỉ để xem, sửa trên List sẽ bị ghi đè, HR Portal không đọc lại. Service vẫn không có App registration Entra.

## Considered Options

- App registration Entra với quyền `Sites.Selected` và gọi Microsoft Graph: phải xin admin consent, cấp quyền theo site, tự giữ và xoay vòng secret, đảo ngược quyết định không dùng Entra. Tenant đã cho phép trigger HTTP và owner đã có license Premium cho flow thông báo, nên flow rẻ hơn. Không chọn; xem lại nếu tenant chặn flow.
- File `.xlsx` mỗi tháng trong thư viện tài liệu, ghi đè cả file: HR muốn một bảng chung cho mọi tháng, lọc và xem trên List như sổ nghỉ phép đang dùng. Không chọn.
- Gửi lại toàn bộ cửa sổ mỗi lần chạy: khoảng 1.000 dòng mỗi đêm, flow chạy lâu và tốn action. Chọn so dấu băm từng dòng, chỉ gửi dòng đổi.

## Consequences

- Mỗi dòng có khóa là mã bản ghi chấm công (`ATT-YYYYMMDD-<PersonnelID>`) ở cột Title của List; flow tìm theo khóa đó, có thì sửa, chưa có thì tạo, nên gửi lặp không sinh trùng.
- Job chạy 23:00 mỗi ngày, tính lại các dòng từ đầu tháng trước đến hôm nay và chỉ gửi dòng có dấu băm khác lần gửi thành công trước. Dấu băm chỉ được lưu khi flow trả 200, nên dòng lỗi tự gửi lại ở lần sau; lần chạy có lỗi gửi một cảnh báo vào Nhóm Admin. Chấm hộ hay đổi tên quá cửa sổ thì dòng cũ trên List không được sửa.
- Admin bấm sync tay trên trang Xuất bảng công để chạy ngay cùng cửa sổ, không chờ 23:00. Lượt tay chạy nền, kết quả (kể cả thành công) báo vào Nhóm Admin; đang có lượt sync chạy thì từ chối, lượt 23:00 trùng lúc thì chờ lượt tay xong.
- HR Portal không bao giờ xóa dòng trên List. Người thôi phải chấm công hay đổi ngày vào làm thì dòng thừa do HR xóa tay.
- Site và List đích cấu hình trong flow. Tài khoản đứng tên connection SharePoint của flow cần quyền Edit trên List; nên là tài khoản dịch vụ.
- Không đặt URL flow thì job chỉ ghi log, kể cả ở production, để deploy được trước khi HR dựng xong flow.
