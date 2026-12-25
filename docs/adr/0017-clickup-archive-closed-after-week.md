---
status: accepted
---

# Bản lưu ClickUp được đóng một lần khi tuần đã qua

Bổ sung ADR 0005: trước đây HR Portal không đụng tới trạng thái task, nên bản lưu của các tuần đã qua vẫn mở trên ClickUp cho tới khi có người đóng tay. Nay job cuối ngày làm việc đầu tiên của tuần mới đóng các bản lưu của tuần làm việc liền trước, cho những người đang bật Sync ClickUp.

## Considered Options

- Đóng ngay ở ngày làm việc cuối của tuần: dòng thêm vào cuối tuần sẽ rơi vào task đã đóng. Không chọn.
- Mỗi tối đóng lại mọi bản lưu tuần trước, không lưu gì: không cần thêm cột, nhưng task ai đó cố ý mở lại sẽ bị đóng lại. Chọn lưu lúc đã đóng trên từng bản lưu.
- Mở lại task khi có logwork bổ sung: thêm thông báo và thêm lần đóng nữa, trong khi bản lưu chỉ để lưu trữ. Không chọn.

## Consequences

- Trạng thái đóng lấy từ List chứa task (trạng thái loại `closed`), vì tên trạng thái khác nhau giữa các List.
- Đóng lỗi thì chỉ ghi log, và job các ngày sau trong tuần đóng tiếp. Hết tuần mà vẫn lỗi thì bản lưu ở lại trạng thái mở. Token hỏng thì báo Nhóm Admin như khi sync.
- Sync tay tuần đã đóng vẫn ghi đè tên và mô tả, không đổi trạng thái. Task mới do sync tay tạo cho tuần cũ hơn tuần làm việc liền trước không được tự đóng.
- Sau kỳ nghỉ dài, tuần được đóng là tuần làm việc cuối trước kỳ nghỉ.
- Người đã tắt Sync ClickUp thì bản lưu cũ giữ nguyên trạng thái.
- Bản lưu của các tuần trước khi có tính năng này không được đóng hàng loạt.
