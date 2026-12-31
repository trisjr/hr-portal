---
status: accepted
---

# Mail nhắc đi muộn gửi qua flow riêng, từ hộp thư cá nhân của HR

HR muốn nhắc từng người về số liệu đi muộn: hằng tuần nhắc nhẹ qua Teams, hằng tháng gửi email đầy đủ. Tin nhắc đi muộn hằng tuần tự gửi lúc 18:00 ngày làm việc cuối tuần, qua hàng đợi và flow Teams đang có. Riêng email, HR Portal chưa có kênh gửi, chỉ có flow Power Automate gửi Teams và ghi Bảng giờ. Ta thêm một flow Power Automate thứ ba chỉ để gửi Mail nhắc đi muộn, dùng kết nối Outlook của người làm HR. Mail không đi qua hàng đợi thông báo: HR bấm gửi trên site, mỗi người một lượt gọi flow, lỗi thì hiện ngay để HR tự gửi lại.

## Considered Options

- Gửi email cả hằng tuần: mỗi tuần một mail có CC Head là quá nhiều. Không chọn.
- HR tự gửi từ file Excel: không phải thêm kênh gửi, nhưng kỳ nào cũng phải tách số liệu từng người bằng tay, dễ gửi nhầm số liệu của người này cho người khác. Không chọn.
- Hệ thống tự gửi mail tháng theo lịch: có thể gửi khi đơn ân hạn chưa duyệt hoặc mốc chưa sửa xong. Không chọn; xem lại khi cách gửi tay đã chạy ổn.
- Thêm nhánh email vào flow thông báo Teams: bớt một flow, nhưng sửa nhầm hoặc kết nối Outlook hỏng thì ảnh hưởng nhắc chấm công và link đăng nhập. Không chọn.
- Gửi mail qua hàng đợi thông báo: có sẵn thử lại tối đa 5 lần, nhưng flow trả lời chậm thì mail có thể đã đi, thử lại là gửi trùng. Không chọn cho mail; tin Teams hằng tuần vẫn dùng, vì nhận trùng một tin nhắc không đáng ngại.
- Gửi qua dịch vụ email như Resend: có khóa chống gửi trùng và không phụ thuộc kết nối Outlook của một người, nhưng số liệu đi muộn phải qua bên thứ ba, lưu ở Mỹ, và mail không đi từ hộp thư HR. Không chọn; xem lại khi HR Portal cần gửi nhiều loại mail tự động.
- Hộp thư chung của HR: đúng hơn về lâu dài, nhưng HR chọn tạm dùng hộp thư cá nhân. Đổi sau chỉ cần đổi kết nối trong flow.

## Consequences

- Tin hằng tuần không gửi thêm cho Head, vì báo cáo tuần của Head đã có số ca đi muộn của từng người.
- Admin hay CEO nào bấm gửi thì mail cũng đi từ cùng một hộp thư, và thư trả lời về hộp thư đó. HR Portal lưu người đã bấm.
- Chủ hộp thư đổi mật khẩu hoặc nghỉ việc thì flow có thể ngừng gửi; phải nối lại hoặc đổi kết nối.
- Quá hạn chờ flow nghĩa là không biết mail đã đi chưa. Site nói rõ điều này và không tự gửi lại.
- Nội dung từng mail đã gửi được lưu lại, vì chấm hộ hay duyệt ân hạn sau đó làm số liệu hiện tại khác với số liệu người nhận đã đọc.
- Chưa cấu hình flow thì vẫn xem được danh sách nhưng không gửi được, để deploy được trước khi dựng xong flow.
