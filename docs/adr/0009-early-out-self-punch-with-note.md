---
status: accepted
---

# Nhân viên tự bấm Out trước giờ hết ca, bắt buộc kèm ghi chú mốc

ADR 0001 để chấm hộ là đường duy nhất cho người về trước giờ. Thực tế người về sớm không bấm được Out, ca thành Ro, rồi Admin phải chấm hộ từng ngày mà vẫn không biết lý do. HR đã đồng ý (08/12) cho nhân viên tự bấm Out từ lúc ca có In đến giờ hết ca, bắt buộc kèm ghi chú mốc. Ghi chú chỉ để Admin đọc, không ai duyệt, không đổi cách tính công: về sớm vẫn tính phút thiếu hụt và vẫn là vi phạm. In muộn không đủ điều kiện ân hạn cũng có ô ghi chú mốc, không bắt buộc. Đây không phải đơn giải trình quay lại, vì không có đơn hay hàng chờ nào cho Admin.

## Considered Options

- Giữ chấm hộ là đường duy nhất, chỉ thêm ô lý do ở thẻ Check-out: người về sớm vẫn không bấm được Out lúc rời đi, Admin vẫn phải chấm hộ từng ngày. Không chọn.
- Lý do thành đơn để Admin duyệt, duyệt thì không tính về sớm: chính là đơn giải trình HR đã bỏ ngày 03/12, thêm việc cho Admin thay vì bớt. Không chọn.
- Cho bấm Out lần nữa sau giờ hết ca để đè mốc Out sớm bấm nhầm: mốc tự bấm sửa được mốc tự bấm, nguồn mốc khó tin hơn. Không chọn; bấm nhầm thì Admin chấm hộ.

## Consequences

- Đã có Out thì bấm lại không ghi đè, kể cả Out sớm. Ô ghi chú bắt buộc là bước xác nhận chống bấm nhầm.
- Out sớm ca chiều đi cùng luồng logwork của Out chiều thường.
- Chấm hộ đè giờ mốc thì ghi chú mốc giữ nguyên; xóa mốc thì ghi chú mất theo.
- Ghi chú mốc hiện ở màn Chi tiết chấm công, ở cột Notes của Bảng giờ (ADR 0008), và cho chính nhân viên đó: trên thẻ Check-in/Check-out ở trang Hôm nay và ở từng mốc của My month. Cột Notes gộp cả lý do đơn ân hạn của ngày. Không gửi thông báo cho Admin hay Head. Owner phải thêm cột Notes vào List và flow sau khi deploy.
