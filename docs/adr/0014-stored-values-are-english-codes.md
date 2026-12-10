---
status: proposed
---

# Giá trị lưu trữ là mã tiếng Anh, nhãn chỉ ở lớp hiển thị

Spec gốc dựng trên SharePoint Choice column nên lấy luôn nhãn tiếng Việt làm giá trị (`Sáng`, `Chờ duyệt`, `Tự bấm Teams`…), trong khi loại đơn và loại thẻ là mã tiếng Anh (`ABSENT_SHIFT`, `CHECK_IN`). Hai quy ước bị ghép vào cùng một định danh, như `REQ-20261207-TNM008-ABSENT_SHIFT-Sáng`, và UI web vốn đã dịch mọi giá trị sang nhãn tiếng Anh nên chữ tiếng Việt trong DB không phục vụ ai. Ta chọn một quy ước: mọi giá trị enum lưu xuống DB, đi qua contract hay ghép vào mã đơn, khóa thẻ là mã tiếng Anh `SCREAMING_SNAKE`; nhãn hiển thị chỉ nằm trong các bảng nhãn của web, bot và báo cáo.

## Considered Options

- Chỉ đổi phần ghép vào mã đơn và khóa thẻ, giữ giá trị cột: phạm vi nhỏ hơn nhưng vẫn còn hai quy ước, chỉ dời chỗ trộn. Không chọn.
- Đổi cho dữ liệu mới, giữ dữ liệu cũ: DB trộn hai format mãi, đơn và thẻ đang mở không khớp khóa. Không chọn; migration đổi tại chỗ mọi giá trị và mọi mã, khóa cũ.

## Consequences

- Mã nghiệp vụ của bảng công `P`, `Ô`, `KL`, `L`, `Ro` giữ nguyên: đó là mã HR dùng, không phải nhãn tiếng Việt.
- Mã ô `Chờ` của bảng công không phải mã HR nên cũng đổi thành mã tiếng Anh.
- Link `/duyet/<mã đơn>` trong các thẻ Teams gửi trước khi migrate trỏ tới mã cũ và không mở được nữa; ta chấp nhận, không giữ lớp đổi mã cũ.
- Biên ra ngoài giữ chữ phía ngoài đang dùng: SharePoint `HR_Timesheet` (ADR 0008), Excel bảng công, payload flow Power Automate và sổ nghỉ phép đọc bởi `import:hr`. Adapter ở biên đổi giữa mã và chữ, nên dấu băm Bảng giờ không đổi và không phải sync lại.
- Ngoại lệ ở Excel bảng công: cột Old Value / New Value của sheet log điều chỉnh, với dòng `Status`, nay hiện nhãn tiếng Anh dịch từ mã đã lưu (vd. "Accepted (P, full day, time-rule breach)", như nhãn trong UI), không còn chữ tiếng Việt cũ.
