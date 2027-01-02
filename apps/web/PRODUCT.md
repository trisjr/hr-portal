# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

- **Member** (khoảng 25 nhân viên Tenomad, làm Full-Remote, 4 Unit: Mountain, Ocean, Pixel, Moon Nomad): người dùng chính. Mở site từ link trong thông báo Teams, chủ yếu trên điện thoại, để bấm 4 mốc mỗi ngày (In/Out sáng, In/Out chiều), xem ca hôm nay.
- **Head**: trưởng một Unit, duyệt đơn của thành viên Unit mình, xem báo cáo theo Unit.
- **Admin** (người làm HR): duyệt đơn `LATE_GRACE` và đơn của Head, chấm hộ, xuất bảng công tháng, quản lý danh sách nhân viên; làm chủ yếu trên desktop.
- **CEO**: xem báo cáo ngày và tuần toàn công ty.
- **Owner**: người vận hành hệ thống, nhận cùng thông báo với Admin, đăng nhập được dù không có trong danh sách nhân viên.

## Product Purpose

Site HR nội bộ của Tenomad: chấm công 2 ca mỗi ngày, đối chiếu logwork nhập trên site làm bằng chứng làm việc thật, duyệt đơn, báo cáo theo quyền xem và xuất bảng công tháng cho HR. Teams chỉ là nơi nhận thông báo (qua Power Automate); mọi thao tác làm trên site.

Thành công là công của mọi người được tính đúng mà không ai phải gõ báo cáo tay. Coi là thất bại dù giao diện vẫn chạy: tính sai công, phạt hai lần cho cùng số phút, có người không nhận được thông báo mà không ai biết, mất lượt bấm khi nhiều người bấm cùng lúc.

## Positioning

Công cụ nội bộ viết riêng cho quy tắc tính công của Tenomad (ca, ân hạn, làm bù, phút thiếu hụt lũy kế), không phải sản phẩm HR bán ra. Mọi câu chữ, nhận xét và báo cáo sinh từ quy tắc cố định, không dùng AI.

## Operating Context

- Ngày làm việc Thứ 2 đến Thứ 6, hai ca: sáng 08:00–12:00, chiều 13:30–17:30 (cấu hình được), khung đúng giờ 15 phút. Múi giờ nghiệp vụ `Asia/Ho_Chi_Minh`.
- Nhịp trong ngày: thông báo Teams nhắc từng mốc, người dùng bấm link mở site, bấm mốc rồi đóng. Ca thiếu mốc tự thành Ro khi khung đóng, Admin chấm hộ nếu có lý do. Sau giờ làm có báo cáo ngày cho Admin, Head, CEO; báo cáo tuần; chốt công cuối tháng.
- Đăng nhập bằng magic link gửi qua Teams, phiên 7 ngày tự gia hạn. Không có Entra ID hay SharePoint.
- Thuật ngữ nghiệp vụ theo `GLOSSARY.md` ở gốc repo (Ca, Mốc, Ca đang mở, Chấm hộ, Ân hạn, Làm bù, Unit, Head, Admin).

## Capabilities and Constraints

- Trang hiện có: Hôm nay (chấm công), Công của tôi (công của chính mình theo tháng, chỉ xem), Duyệt đơn và chi tiết đơn, Chấm hộ, Xuất công, Nhân viên (thêm, sửa, nhập CSV/Excel), Báo cáo ngày và tuần, 403, 404. Mỗi trang chỉ hiện theo vai.
- Chấm công phải xong trong một chạm; không chèn bước phụ cản việc bấm mốc.
- Copy giao diện chỉ viết tiếng Anh. Route URL và tài liệu nội bộ vẫn là tiếng Việt.
- Chỉ dùng nội bộ Tenomad: một công ty, không đa tenant, không bán.
- Không dùng AI để sinh nội dung hiển thị.
- Một service Node.js/TypeScript phục vụ cả API và bản build web trên một origin. Web là Vite + React SPA, Tailwind v4 + shadcn/ui.
- Ngoài phạm vi: báo trước đi muộn và OT (HR đã bỏ khỏi sản phẩm).

## Evidence on Hand

- Spec gốc: `docs/requirements/HR-Portal-Dev-Spec-M365.md`; quyết định sau đó: `docs/adr/` và `GLOSSARY.md`.
- 16 kịch bản UAT ở `apps/api/tests/uat/`; dữ liệu giả cho dev ở `apps/api/scripts/dev-fake.ts`.
- Không có testimonial, số liệu sử dụng hay khách hàng bên ngoài; không bịa thêm.

## Product Principles

1. **Công đúng trước mọi thứ.** Không thay đổi giao diện nào được làm mờ hay làm sai con số công, phút thiếu hụt hay trạng thái ca.
2. **Một chạm cho việc hằng ngày.** Bấm mốc là việc lặp 4 lần mỗi ngày của mọi người; nó phải nhanh nhất và ít ma sát nhất.
3. **Nói rõ trạng thái và bước tiếp theo.** Người dùng luôn biết ca của mình đang ở đâu và phải làm gì, bằng chữ chứ không chỉ bằng màu.
4. **Quy tắc minh bạch, không đoán.** Mọi kết quả giải thích được bằng quy tắc tính công; không có nội dung sinh bằng AI.
5. **Đúng quyền xem.** Mỗi vai chỉ thấy và làm được phần của mình.
