---
status: proposed
---

# Mọi người Active được logwork, `LogworkRequired` chỉ quyết nghĩa vụ

ADR 0003 dùng `LogworkRequired` để quyết cả ai được ghi logwork lẫn ai bị xét ngày thiếu logwork, và ADR 0010 chỉ cho người phải logwork tạo token cá nhân. Người không phải logwork cũng muốn ghi lại việc mình làm, nên ta tách hai nghĩa: mọi người Active ghi được logwork, kể cả người không chấm công; `LogworkRequired` chỉ còn quyết nghĩa vụ. Thay một phần ADR 0003 và ADR 0010.

## Considered Options

- Chỉ mở cho người có chấm công: ngày nhập logwork giữ theo lịch chấm công, thay đổi nhỏ hơn, nhưng người không chấm công (CEO, Admin) vẫn không ghi được. Không chọn.
- Với người không chấm công, coi là trong ca theo khung cố định 08:00–12:00, 13:30–17:30: ADR 0011 đã bỏ khung cố định vì phải tự xử lý nghỉ phép, ngày lễ. Không chọn.
- Với người không chấm công, cho agent luôn ghi thẳng: mất bước tự xác nhận của ADR 0011. Không chọn.

## Consequences

- Người phải logwork là người có `LogworkRequired` và có chấm công. Người có `LogworkRequired` mà không chấm công (`AttendanceRequired = Không`) chỉ ghi tự nguyện: trang Logwork, màn Check-out và agent đều coi là không bắt buộc.
- Người ghi tự nguyện không có ngày thiếu logwork, không có thẻ trong Nhóm Admin, không bao giờ vi phạm; `LogworkStatus` vẫn là `Không áp dụng` dù có dòng.
- Ngày nhập logwork của mọi người là ngày làm việc, không phải ngày lễ, từ `GoLiveDate` và `StartDate` tới hôm nay, không quá `EndDate`; không còn đòi `AttendanceRequired`.
- Người không chấm công không bao giờ có mốc In, nên mọi lượt ghi của agent đều thành bản nháp. Đây là chủ ý, không phải lỗi.
- Trang Logwork và form logwork trên màn Check-out chiều như người phải logwork, chỉ không có cảnh báo chưa có logwork. Head, Admin, CEO xem được logwork của họ theo quyền đọc cũ.
- Dòng tự nguyện vẫn đếm vào số dòng logwork của báo cáo tuần và đi theo Sync ClickUp như mọi dòng.
- `ClickUpTasks` của bản ghi chấm công liệt kê dòng khi ngày có dòng, theo dòng chứ không theo `LogworkStatus`. Người không chấm công không có bản ghi nên logwork của họ không lên bảng công.
- Đổi `LogworkRequired` không sửa quá khứ: logwork và token giữ nguyên, ngày thiếu logwork đã tạo vẫn để Admin xử lý; Admin Reject thì vẫn là vi phạm.
