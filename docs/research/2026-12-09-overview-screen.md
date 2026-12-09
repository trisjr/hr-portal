# Màn hình Overview (`/tong-quan`): nghiên cứu và đề xuất nội dung

Ngày: 09/12/2026. Phạm vi: trang `/tong-quan` của `apps/web`, nhóm Management trên sidebar. Đây là tài liệu nghiên cứu, chưa sửa code.

Quy ước: **[đã kiểm]** là điều em đã đọc trong code hoặc nguồn gốc ở phiên này. **[suy luận]** là kết luận của em, chưa chạy thử. Số dòng ghi theo commit `c500813`.

## 1. Tóm tắt

- Hiện `/tong-quan` chỉ chuyển sang báo cáo ngày hôm nay (`apps/web/src/App.tsx:37`, `apps/web/src/pages/Report.tsx:748`). Issue #26 giữ URL này "for the real Overview page after go-live". Mục Overview hiện cho owner, Admin, CEO và Head có Unit (`apps/web/src/components/ui/app-shell.tsx:82-87`, `:98-99`). Owner không có hồ sơ vào `/` thì bị chuyển sang đây (`apps/web/src/pages/Today.tsx:350-351`).
- Bối cảnh đã đổi nhiều so với tài liệu Today ngày 03/12:
  - Head không còn duyệt gì (#31; `GLOSSARY.md:19-21`; `apps/api/src/site/pending.ts:16`).
  - CEO có toàn quyền Admin và xem báo cáo vai Admin; báo cáo vai CEO không còn ai nhận (`docs/adr/0012-ceo-has-admin-rights.md:9`, `:20`).
  - Báo cáo đã có chart (`apps/web/PARITY.md:45`).
  - Today đã làm khối "Needs action" (tối đa 5 đơn chờ, `Today.tsx:147`, `:165-213`), nhưng **không làm** khối "Hôm nay của công ty/Unit" (P0-3 của tài liệu Today). Issue #26 dời lối vào đó sang Overview.
- Ba màn đã có chia nhau phần việc: Today là việc của chính mình và hàng chờ duyệt; Reports là bản tường thuật đầy đủ của một ngày hoặc một tuần; Attendance detail là bảng từng người để tra cứu. Chỗ còn trống là **một màn nhìn một lần thấy tình hình lúc này và việc cần làm**, có link sang ba màn kia. Overview nên lấp đúng chỗ đó, không lặp danh sách dài của Reports.
- Đề xuất ưu tiên:
  - **P0-1:** dải "Lúc này" theo pha trong ngày: phải chấm công, đã check-in, chưa check-in hoặc ca vắng, đi muộn, nghỉ, Ro, ca đang mở; kèm danh sách ngắn người chưa check-in.
  - **P0-2:** "Việc chờ quyết" đếm theo loại (đơn ân hạn, ca vắng, ngày thiếu logwork), kèm mốc chốt công tháng và số việc chưa quyết của tháng sắp chốt.
  - **P0-3:** "Sức khỏe vận hành": thông báo gửi lỗi, lỗi dữ liệu. Chỉ nổi lên khi khác 0.
  - **P1:** xu hướng 5 ngày của On-time và Attendance; so sánh Unit (hiện không ai thấy); người vi phạm lặp lại tuần này; với Head thêm "chưa có logwork hôm nay".
  - **P2:** trạng thái sync Bảng giờ và ClickUp; link sang Attendance detail đã lọc sẵn; ngày lễ sắp tới.
  - **Cách làm:** endpoint mới `GET /api/overview` trả số có cấu trúc, dựng từ các hàm `*Data` đã có (**đề xuất**). Phương án rẻ hơn và phương án giữ nguyên redirect ở mục 6.1.

## 2. Hiện trạng và phần việc của các màn đã có

### 2.1 `/tong-quan` hôm nay

| Điều | Nguồn |
| :--- | :--- |
| Route `/tong-quan` dùng chung `ReportRedirect` với `/bao-cao` | `apps/web/src/App.tsx:36-37` |
| `ReportRedirect` chuyển tới `/bao-cao/ngay/<hôm nay giờ VN>` | `apps/web/src/pages/Report.tsx:748` |
| Mục Overview: nhóm Management, cùng điều kiện với Reports (`canSeeReports`) | `apps/web/src/components/ui/app-shell.tsx:82-87`, `:98-99`, `:124-125` |
| Owner không có hồ sơ vào `/` thì tới `/tong-quan` | `apps/web/src/pages/Today.tsx:350-351`; `apps/web/PARITY.md:19` |
| Báo cáo dựng lại ở mỗi lần gọi, nên redirect đã cho số "lúc này" | `apps/api/src/site/reports.ts:18-31` |
| Trang Report không nghe tín hiệu realtime: không có `useLiveReload` trong `Report.tsx` **[đã kiểm bằng grep]** | so với `apps/web/src/lib/use-live-reload.ts:65-84` |

### 2.2 Ba màn đã có phủ gì

| Màn | Dành cho | Nội dung | Nguồn |
| :--- | :--- | :--- | :--- |
| Today (`/`) | Mọi người | 4 mốc của mình, lý do ngày/ca không có mốc, ghi chú chấm hộ, "Needs action" có tối đa 5 đơn chờ quyết (chỉ Admin, CEO) kèm "View all (n)" | `Today.tsx:147`, `:165-213`, `:215-240`; `apps/api/src/api/today.ts:28-91` |
| Reports (`/bao-cao/ngay`, `/bao-cao/tuan`) | Owner, Admin, CEO vai Admin; Head vai Unit | Báo cáo ngày Admin có 17 section: 5 dải chỉ số (có tỷ lệ kèm sparkline 5 ngày), cơ cấu ca, xếp hạng đi muộn, và 10 danh sách (việc ngay, đơn chờ, ca vắng, ngày thiếu logwork, chưa check-in, chưa check-out, nghỉ, thiếu dữ liệu, lỗi dữ liệu, thông báo lỗi). Xem được ngày, tuần bất kỳ | `apps/api/src/reports/daily/admin.ts:151-305`; `apps/api/src/site/reports.ts:9-16` |
| Attendance detail (`/chi-tiet-cham-cong`) | Admin, CEO mọi người; Head theo Unit | Bảng ngày hoặc tuần mỗi người một dòng, nhóm theo Unit, nút lọc Late, Ro, Leave, Proxy, Note, panel 4 mốc. Nghe tín hiệu `attendance`, `today` | `apps/web/src/pages/AttendanceDetail.tsx:244-254`, `:747-749`; `apps/api/src/api/attendance-detail.ts:31-39`; #185 |

Hệ quả cho Overview **[suy luận]**:

- Không cần lại danh sách tên dài: Reports và Attendance detail đã có.
- Không cần chọn ngày: xem kỳ cũ thuộc Reports.
- Điều còn thiếu là bản tóm tắt nhìn một lần, tự cập nhật trong ngày, và chỉ thẳng tới chỗ xử lý.

### 2.3 Những gì trong tài liệu cũ không còn đúng

- `apps/web/PRODUCT.md:12-14` vẫn ghi Head duyệt đơn và CEO chỉ xem báo cáo. Spec gốc `docs/requirements/HR-Portal-Dev-Spec-M365.md` cũng còn giải trình, Head duyệt và mốc 18:15. ADR 0001, ADR 0012 và glossary thắng (CLAUDE.md, mục "Domain sources and precedence").
- Tài liệu `docs/research/2026-12-03-today-screen.md` còn "Tự điền", To-do giải trình và nhận xét "section là chuỗi đã render". Các điều này đã bị bỏ hoặc đã đổi (ADR 0001; `packages/contract/src/index.ts:327-385` nay có số thô). Em không dùng số dòng của tài liệu đó.
- Code còn dấu vết cũ, không nên dựng Overview lên trên:
  - `pendingFor` nhánh Head (`apps/api/src/reports/metrics/pending.ts:59-60`) và section "Pending Your Approval" của báo cáo ngày Head (`apps/api/src/reports/daily/head.ts:146-159`). Head không còn là người duyệt, nên danh sách này luôn rỗng **[suy luận từ `site/pending.ts:16` và `docs/adr/0012-ceo-has-admin-rights.md:19`]**.
  - Section "Explanations" của báo cáo ngày Admin vẫn đếm `LATE_GRACE`, `MISSING_PUNCH`, `NO_LOGWORK` là "giải trình" (`pending.ts:8`, `daily/admin.ts:86-88`).

## 3. Dữ liệu hiện có

### 3.1 Tầng 1: web đã gọi được, DTO đã có

| Dữ liệu | Endpoint, DTO | Ghi chú |
| :--- | :--- | :--- |
| Vai, Unit, owner | `GET /api/me` (`apps/api/src/api/app.ts:130`), `MeDto` (`packages/contract/src/index.ts:31-44`) | Đủ để chọn khối theo vai |
| Báo cáo ngày theo vai | `GET /api/reports/:period/:date` (`app.ts:198-213`), `ReportDto` (`index.ts:340-391`) | Ô chỉ số có `figure` số thô, sparkline 5 ngày, vạch so hôm trước (`index.ts:327-338`; `daily/admin.ts:183-202`). Cơ cấu ca là `breakdown` có số (`index.ts:351-363`). **Danh sách vẫn là chữ** (`index.ts:342-348`). Tìm section chỉ bằng `heading` (`apps/api/src/reports/labels.ts:23-41`), đổi nhãn là vỡ |
| Đơn chờ người xem quyết | `GET /api/approvals` (`app.ts:185-190`), `ApprovalListItemDto` (`index.ts:398-404`) | Có loại đơn, ngày công, ca, tên. **Không có `createdAt`**, nên chỉ biết "ngày công cũ nhất", không biết đơn đã chờ bao lâu. Chỉ Admin, CEO; không gồm đơn của chính mình (`site/pending.ts:7-24`) |
| Bảng chấm công mọi người trong phạm vi | `GET /api/attendance-detail?from=&to=` (`app.ts:248`), `AttendanceTableDto` (`index.ts:591-623`) | 4 mốc, trạng thái 2 ca, cờ chấm hộ, ghi chú mốc, Unit; Head chỉ Unit mình (`attendance-detail.ts:31-39`). Trạng thái `null` khi ca đang mở, nên web phải tự suy ra "chưa check-in" từ giờ ca (`index.ts:586-590`) |
| Đơn chờ trong Today | `GET /api/today`, `TodayDto.pending` (`index.ts:299-302`) | Trùng `/api/approvals` |
| Tín hiệu realtime | `GET /api/events`; `LIVE_SIGNALS = today, approvals, attendance` (`index.ts:21-22`) | Admin, CEO nghe `approvals` và `attendance`; Head chỉ `attendance` (`apps/api/src/api/events.ts:24-29`). Người không có hồ sơ nhận 403 (`events.ts:37-38`) |

### 3.2 Tầng 2: server đã tính, cần endpoint hoặc DTO mới

| Dữ liệu | Nguồn | Ghi chú |
| :--- | :--- | :--- |
| Bức tranh ngày của Admin | `AdminDailyData` (`apps/api/src/reports/daily/admin.ts:49-75`, tính ở `:79-145`) | `checkIn/checkOut` kèm tên người chưa làm, `openShifts`, `attendance`, `onTime`, xu hướng 5 ngày, `shiftMix`, `late` (phút, ân hạn), `leaves`, `missing` (gồm Ro Out chiều của ngày làm việc trước, `:97-104`), `absentShifts`, `missingLogwork`, `dataErrors`, `notificationFailures`, số ca chấm hộ (`:135`) |
| Ca vắng, ngày thiếu logwork chưa quyết | `absentShifts`, `missingLogwork` (`daily/admin.ts:68-71`, `:139-140`) | Lấy trên cả dataset, tức từ đầu tháng trước (`apps/api/src/reports/window.ts:12-14`). Đủ để đếm việc tồn của tháng sắp chốt |
| Bức tranh ngày của Head | `HeadDailyData` (`apps/api/src/reports/daily/head.ts:29-46`) | `members`, `present`, `checkIn/checkOut`, `noLogwork` (`:77-82`), `onTime` và xu hướng, `memberMix`, `late`, `absent` kèm lý do, `exceptions` (làm bù, ca `Chờ`) |
| Cơ cấu ca, cơ cấu người | `shiftMix` (`apps/api/src/reports/metrics/charts.ts:101-128`), `memberMix` (`:195-208`) | Đã tách "đang mở" khỏi kết quả |
| Tỷ lệ | `attendanceRate`, `onTimeRate`, `absenceRate` (`apps/api/src/reports/metrics/rates.ts:35`, `:52`, `:58`) | `absenceRate` hiện chỉ báo cáo CEO dùng (`daily/ceo.ts:25`, `weekly/ceo.ts:37`) |
| Xếp hạng Unit | `rankUnits` (`apps/api/src/reports/metrics/ranking.ts:28-68`) | Chỉ `weekly/ceo.ts:40` gọi. `audienceFor` không bao giờ trả vai CEO (`site/reports.ts:9-16`), nên **hiện không ai thấy xếp hạng Unit** (cũng xem ADR 0012:20) |
| Người vi phạm lặp lại | `repeatViolators` (`apps/api/src/reports/metrics/violations.ts:56`) | Báo cáo tuần Admin, Head dùng (`weekly/admin.ts:109`, `weekly/head.ts:84`) |
| Lỗi dữ liệu | `dataErrors` (`apps/api/src/reports/metrics/data-errors.ts:38-99`) | 5 loại: thứ tự mốc, số Head của Unit, Head không có Unit, nghỉ việc thiếu ngày kết thúc, nghỉ phép chồng (`:9-14`) |
| Thông báo gửi lỗi | `notificationFailures` (`data-errors.ts:108-120`) | Trạng thái `Lỗi`, hoặc `Chờ gửi` từ 15 phút |
| Mốc chốt công | `monthClosesAt`, `openRange` (`apps/api/src/jobs/schedule.ts:103`, `:170-176`) | 10:30 ngày 1 tháng sau; trước giờ đó tháng trước còn mở |
| Lịch trong ngày | `daySlots` (`schedule.ts:64-82`); `ABSENT_AM_AT` 08:30, `ABSENT_PM_AT` 14:00, `CHAIN_1800_AT` (`schedule.ts:9-12`) | Dùng để đổi nhãn theo pha (mục 6.2) |
| Tuổi của đơn chờ | `HrRequestDto.createdAt` (`index.ts:60`) | Có trên đơn, chỉ thiếu ở `ApprovalListItemDto` |

### 3.3 Tầng 3: chưa lưu hoặc chưa tính

- **Kết quả sync Bảng giờ gần nhất.** Kết quả chỉ báo vào Nhóm Admin (`docs/adr/0008-timesheet-synced-to-sharepoint-list.md:18-19`). API sync tay chỉ trả `started` (`index.ts:215-218`). Scheduler chỉ nhớ slot đã chạy trong bộ nhớ (`apps/api/src/jobs/scheduler.ts:72`). Muốn hiện trên Overview phải lưu kết quả.
- **Tổng hợp Sync ClickUp toàn công ty.** Chỉ có lần sync gần nhất của chính người xem (`index.ts:182-195`) và kết quả của một lượt Admin sync tay (`index.ts:201-213`).
- **Mục tiêu cho tỷ lệ.** Chưa có. `rateFigure` ghi "chưa có mục tiêu nên không có tone" (`charts.ts:60-61`).
- **Số dư ngày phép.** Không có trong model (xem tài liệu Today 03/12, câu hỏi 8).

## 4. Nhu cầu theo vai

### 4.1 Admin (HR)

- **Việc chính:** xử lý mọi đơn ân hạn, ca vắng, ngày thiếu logwork trong Nhóm Admin; chấm hộ; nhận báo cáo vận hành (`GLOSSARY.md:7-9`, `:125-127`).
- **Khoảng hở HR đã nêu:** "Admin không có cách nào biết **ai chưa check-in** đầu ca để xác nhận nghỉ phép, nghỉ không lương hay vắng không phép" (#31, Problem Statement). Job ca vắng 08:30 và 14:00 trả lời một phần, bằng thẻ trong Nhóm Admin (#31 stories 28-29; `schedule.ts:11-12`).
- **Trong ngày Admin cần biết:**
  - Bao nhiêu người phải chấm công, bao nhiêu đã vào, ai chưa vào (#31; spec `HR-Portal-Dev-Spec-M365.md:153`: "Ai đang thiếu chấm công? Ai đi muộn hôm nay?").
  - Còn bao nhiêu việc chờ mình quyết, việc nào sắp tới hạn chốt tháng. Ca vắng chưa quyết thành "Chờ" trong file nháp (#31 stories 65-67).
  - Hệ thống có gửi thông báo được không. `apps/web/PRODUCT.md:21` coi "có người không nhận được thông báo mà không ai biết" là thất bại.
- **Spec gốc** đặt báo cáo ngày của Admin là "Kiểm tra dữ liệu thiếu, sai lệch ... để xử lý ngay" (`HR-Portal-Dev-Spec-M365.md:165`). Báo cáo đó gửi lúc 18:00 (`schedule.ts:9`, `:78`). Overview là bản "trong giờ" của cùng nhu cầu **[suy luận]**.

### 4.2 CEO

- Có toàn bộ quyền Admin, nhận thông báo Admin và xem mọi thông tin Admin xem (`docs/adr/0012-ceo-has-admin-rights.md:9`, `:20`; `GLOSSARY.md:11-13`). Vì vậy **Overview của CEO là Overview của Admin**. Quy tắc "CEO không thấy tên" (issue #39) đã hết hiệu lực.
- Spec gốc giao cho CEO góc nhìn vĩ mô: "Nắm các bất thường nghiêm trọng", "so sánh hiệu suất giữa các Unit" (`HR-Portal-Dev-Spec-M365.md:167`, `:275`, `:396`, `:425`). Phần so sánh Unit hiện không ai thấy (mục 3.2). Đây là thứ duy nhất CEO từng có mà nay mất **[suy luận]**.
- CEO có thể không phải chấm công (#31 story 37: "people with attendance not required (e.g. CEO)"). Khi đó Today của CEO thường trống, và Overview mới là trang CEO dùng nhiều nhất **[suy luận]**.

### 4.3 Head có Unit

- Không duyệt đơn; nhận cảnh báo và báo cáo của Unit mình (`GLOSSARY.md:19-21`). Nhận một tin gộp danh sách ca vắng của Unit lúc 08:30 và 14:00 (#31 story 42). Mọi việc Head xác nhận cho Admin đều làm ngoài hệ thống (#31, Out of Scope: "Head actions in the bot").
- Báo cáo ngày Head liệt kê thành viên chưa có logwork (#31 story 53; `daily/head.ts:36-37`, `:77-82`).
- Spec gốc: Head "Nắm tình trạng Member trong Unit", và với báo cáo tuần "nhận diện Member có vấn đề lặp lại nhiều lần" (`HR-Portal-Dev-Spec-M365.md:166`). Phần "phê duyệt nhanh" trong cùng dòng đã bị bỏ (ADR 0001).
- Vậy Overview của Head là **bản chỉ đọc** của Unit mình: ai vắng, ai muộn, ai chưa logwork, ai lặp lại vi phạm. Không có nút duyệt.
- Phạm vi: Head xem theo Unit ghi trên bản ghi của ngày đó (`attendance-detail.ts:26-39`; ADR 0007). Head không có Unit không thấy Overview (`app-shell.tsx:86`).

### 4.4 Owner không có hồ sơ nhân viên

- "Người vận hành hệ thống, nhận cùng thông báo với Admin" (`apps/web/PRODUCT.md:15`). Xem báo cáo vai Admin (`site/reports.ts:10`).
- Các giới hạn làm Overview của Owner chỉ đọc:
  - Không quyết được đơn: `pendingForViewer` cần hồ sơ (`site/pending.ts:11-16`). Sidebar không có Approvals (`app-shell.tsx:102-103`). Link "View request" trong báo cáo bị ẩn (`PARITY.md:51`).
  - Xuất công trả 403 (`PARITY.md:43`).
  - Không có SSE: `/api/events` trả 403 khi không có hồ sơ (`events.ts:37-38`). Overview của Owner chỉ tải lại khi tab hiện lại hoặc có mạng lại (`use-live-reload.ts:65-84`).
- Owner vào `/` là tới thẳng Overview (`Today.tsx:350-351`), nên Overview là **trang chính** của Owner. Phần Owner quan tâm nhất **[suy luận]**: sức khỏe vận hành (thông báo lỗi, lỗi dữ liệu Unit/Head).

### 4.5 Tài liệu đề xuất cho HR (PDF)

`docs/resources/HR Portal - Đề xuất chấm công cho team HR.pdf` là bản đề xuất 18 trang ngày 30/11. Em đối chiếu chữ của trang 11 và 12 bằng `pdftotext`; các trang khác em đọc qua bản tóm tắt của một agent, chưa đối chiếu từng chữ.

- Trang 11 "Mỗi vai xem đúng phần của mình":
  - Admin và owner xem "Ai đã check-in hoặc check-out, ca thiếu dữ liệu, đơn chờ duyệt, ngoại lệ, thông báo gửi lỗi".
  - CEO xem "Tỷ lệ toàn công ty, xếp hạng Unit, điểm nóng. Không có tên nhân viên".
  - Báo cáo "được dựng lại mỗi lần mở, nên số liệu là của lúc xem".
- Không trang nào nói tới dashboard hay trang tổng quan riêng.
- Trang 12: chốt công tự động và gửi link cho Admin; "File này là bản nháp: ca còn chờ ghi “Chờ” và được tô màu". Admin "bấm “Xuất công” sau khi xử lý hết ca Chờ".
- Phần Head duyệt, đơn giải trình và CEO không thấy tên đã bị thay bởi #31 và ADR 0012. Phản hồi của HR với bản này được tóm trong #31 ("HR feedback (03/12) and the proposal of 30/11 are the source").

## 5. Tham khảo sản phẩm

Chỉ ghi trang chính hãng em đã mở trực tiếp ngày 09/12/2026.

| Sản phẩm | Màn quản lý hiển thị gì | Nguồn |
| :--- | :--- | :--- |
| Connecteam | Tab Today của Time Clock, "available to admins only": hàng bộ lọc nhanh có số đếm (running late, scheduled, late clock-ins, clocked in now, on time off), danh sách ai đang vào/ra, cột so ca theo lịch với giờ vào thật, "View Issues", dòng hoạt động trong ngày. Bấm một nhóm để ra danh sách người và nhắn tin | https://help.connecteam.com/en/articles/6198031-the-time-clock-s-today-tab |
| When I Work | Dashboard "only available to users with supervisor, manager, or admin access": Today's Schedule, Today's Snapshot (việc hôm nay cần chú ý), Attendance Notices (vào/ra sớm muộn, vắng; "Clear All Notices" cho 7 ngày gần nhất), Coverage, "Pay Period Complete" kèm nút Close Pay Period | https://help.wheniwork.com/articles/using-the-dashboard-scheduling-and-attendance-computer/ |
| Hubstaff | Dashboard có widget Who's Online, "Late & Missed Shifts" cho tuần làm việc hiện tại kèm "View Report", giờ làm hôm nay/tuần này so kỳ trước, Time Off Requested, Upcoming Time Off, Timesheets to approve. Tab All/Me đổi giữa đội và cá nhân | https://support.hubstaff.com/dashboard-widgets/ |
| Factorial | Widget Team Status "gives a real-time overview of which employees are currently clocked in, out, or missing their scheduled start". Ba trạng thái Clocked In, Not in the Office, Missed Clock-In; bấm tên mở lịch sử chấm trong ngày | https://help.factorialhr.com/team-status-widget-?kb_language=en_US |
| Factorial | Tab "Missing Clock-In" có số đếm; "Managers can see how late each employee is"; gửi nhắc chấm công từ widget. Trang tải **không trọn** (bị cắt cuối) | https://help.factorialhr.com/about-time-tracking-alerts?kb_language=en_US |
| Jibble | Dashboard cho owner, manager, admin: ngày lễ và nghỉ sắp tới (3 mục), biểu đồ giờ làm lọc ngày/tuần/tháng, widget Who's in/out. "These filters have no effect on upcoming holidays, the location map, and the who's in/out widget." "Managers can only see the members they manage." | https://www.jibble.io/help/managing-your-team-on-the-dashboard |
| BambooHR | Widget My Team ở trang chủ: "Managers can now see when their hourly direct reports are clocked in/clocked out" | https://www.bamboohr.com/product-updates/time-tracking-data-added-to-my-team-widget |
| Rippling (**blog của hãng, không phải help center**) | Một màn cả tuần: "who's scheduled, who's clocked in, who's on break", đơn chờ duyệt, bản ghi cần xem lại (thiếu chấm, sai mã việc) | https://www.rippling.com/blog/introducing-the-new-rippling-time |
| Clockify | Team view "designed for managers and administrators": tổng giờ, ai đang chạy timer hoặc mục ghi gần nhất. Thiên về giờ theo dự án, ít liên quan | https://clockify.me/help/getting-started/navigate-your-dashboard |

Không dùng làm căn cứ:

- Deputy (`help.deputy.com`): trả 403.
- Zoho People: trang tổng quan Attendance của admin (https://help.zoho.com/portal/en/kb/people/administrator-guide/attendance-management/overview/articles/attendance-service-overview) không mô tả dashboard nào.
- Personio, Homebase, Keka: không mở được ở lần nghiên cứu 03/12, em không thử lại.

**Mẫu chung:**

1. Đầu màn là số đếm theo trạng thái "lúc này"; bấm vào ra danh sách người (Connecteam, Factorial, Jibble, Hubstaff).
2. Có một khối ngoại lệ cần xử lý trong khoảng ngắn: 7 ngày (When I Work), tuần hiện tại (Hubstaff), "Missed Clock-In" (Factorial).
3. Có hàng chờ duyệt dạng đếm, link sang trang duyệt (Hubstaff, When I Work, Rippling).
4. Có mốc đóng kỳ công: "Pay Period Complete" và Close Pay Period (When I Work). Tương ứng chốt công tháng của HR Portal.
5. Lọc theo quyền: quản lý chỉ thấy người mình quản lý (Jibble); màn Today chỉ cho admin (Connecteam).
6. Khối "lúc này" không theo bộ lọc kỳ (Jibble).
7. Em **không** thấy sản phẩm nào trong danh sách đặt bảng xếp hạng giữa các nhóm lên dashboard. Đề xuất so sánh Unit dựa vào spec gốc (`HR-Portal-Dev-Spec-M365.md:396`, `:425`), không dựa vào sản phẩm.

**Hướng dẫn thiết kế** (em mở ngày 03/12 cho tài liệu Today, không mở lại):

- Dashboard vận hành phục vụ việc gấp; "Their goal is not to facilitate exploration". Ưu tiên độ dài và vị trí, tránh gauge. https://www.nngroup.com/articles/dashboards-preattentive/
- "The most important data should have the highest contrast and occupy the largest area". https://carbondesignsystem.com/data-visualization/dashboards/
- Nhiều khối trống trên cùng một trang thì dùng empty state chỉ có chữ. https://carbondesignsystem.com/patterns/empty-states-pattern/

## 6. Đề xuất

Thang effort (gồm test, ước lượng thô): **XS** dưới 2 giờ, **S** tới nửa ngày, **M** 1 đến 2 ngày, **L** trên 2 ngày.

### 6.1 Cách lấy dữ liệu (chọn 1)

- **(A) Đề xuất: endpoint mới `GET /api/overview`.**
  - Server gọi `audienceFor`, nạp dataset một lần như báo cáo ngày (`site/reports.ts:23-26`), rồi trả `OverviewDto` có cấu trúc. Nguồn: các trường của `AdminDailyData`/`HeadDailyData`, `rankUnits`, `openRange`/`monthClosesAt`, và đếm đơn chờ theo loại.
  - Web nghe `attendance` và `approvals` qua `useLiveReload`.
  - Ưu: một request; quy tắc (ca đang mở, ca vắng, Ro) chỉ nằm ở server. Nhược: thêm DTO vào contract.
  - Effort: M cho P0, cộng S mỗi khối P1.
- **(B) Không thêm backend.** Web ghép từ `/api/reports/ngay/<hôm nay>`, `/api/approvals`, `/api/attendance-detail`.
  - Ưu: làm được ngay.
  - Nhược: 3 request. Tìm section theo `heading` chữ (`labels.ts:23-41`). Danh sách chỉ là chữ. Web phải tự suy ra "chưa check-in" từ giờ ca, tức lặp quy tắc domain ở frontend.
  - Chỉ nên làm bản tạm. Effort: S đến M.
- **(C) Giữ redirect, sửa Reports.** Thêm `useLiveReload` cho báo cáo ngày hôm nay và đưa các khối "Immediate Actions" lên đầu.
  - Ưu: rẻ nhất.
  - Nhược: báo cáo ngày Admin có 17 section (`daily/admin.ts:156-304`), không nhìn một lần được. Owner vẫn mở trang chính là một bản báo cáo dài. Không giải quyết so sánh Unit.
  - Effort: S.

### 6.2 Nhãn theo pha trong ngày

Cùng một con số mang nghĩa khác nhau theo giờ. Overview nên đổi nhãn theo pha, không chỉ hiện số **[suy luận]**:

| Pha (giờ VN, cấu hình mặc định) | Điều đang xảy ra | Nhãn nên dùng |
| :--- | :--- | :--- |
| Trước 07:45 | Khung In chưa mở; khung In mở trước giờ ca 15 phút (`GLOSSARY.md:45-47`; ca sáng 08:00, `PRODUCT.md:29`) | "N người phải chấm công hôm nay · M nghỉ phép" |
| 07:45 đến 08:30 | Đang vào ca | "Chưa check-in". **Chưa phải ca vắng** (`GLOSSARY.md:129-131`) |
| Từ 08:30 | Job ca vắng tạo việc cho Admin (`schedule.ts:11`, `:73`) | "Ca vắng chờ quyết" |
| 12:00 đến 14:00 | Out sáng, In chiều; ca chiều thành ca vắng lúc 14:00 (`schedule.ts:12`, `:76`) | Như trên, cho ca chiều |
| Khung đóng | Ca có In mà thiếu Out thành Ro (ADR 0001) | "Ro" |
| Từ 18:00 | Báo cáo ngày được gửi (`schedule.ts:9`, `:78`) | Thêm link "Báo cáo hôm nay" |
| Cuối ngày | Ngày thiếu logwork xét ở job cuối ngày (`docs/adr/0003-logwork-entered-in-bot.md:15`); Ro của Out chiều báo ở báo cáo ngày làm việc kế tiếp (`daily/admin.ts:97-104`) | Việc mới vào "Việc chờ quyết" sáng hôm sau |

Giữ đúng thuật ngữ: **Ca đang mở** đếm theo ca, **Chưa check-out** đếm theo người (`GLOSSARY.md:49-55`).

### 6.3 P0

**P0-1. Dải "Lúc này" kèm danh sách ngắn người chưa check-in**

- **Hiển thị:**
  - Ô số: phải chấm công hôm nay; đã check-in x/y (meter); chưa check-in hoặc ca vắng (theo pha); đang làm (Chưa check-out); đi muộn (kèm số được ân hạn); nghỉ (P, Ô, KL); Ro; ca đang mở.
  - Một danh sách tối đa 8 tên "Chưa check-in" (sau 08:30 là "Ca vắng"), kèm "Xem tất cả" sang `/chi-tiet-cham-cong`.
  - Ngày lễ hoặc cuối tuần: một dòng chữ thay cho dải số.
- **Nguồn:** `AdminDailyData.checkIn/checkOut/openShifts/late/leaves/missing/shiftMix` (`daily/admin.ts:49-75`); Head dùng `HeadDailyData` (`daily/head.ts:29-46`).
- **Tầng:** 2 (A). Với (B): đếm từ `AttendanceTableDto` ở web, tầng 1, nhưng phải lặp quy tắc.
- **Vai:** Admin, CEO, Owner toàn công ty, có tên. Head chỉ Unit mình.
- **Vì sao:** đúng khoảng hở HR nêu ở #31. Spec đặt "Ai đang thiếu chấm công? Ai đi muộn hôm nay?" làm trọng tâm theo dõi ngày (`HR-Portal-Dev-Spec-M365.md:153`). Connecteam, Factorial, Jibble, Hubstaff đều đặt khối này đầu dashboard.
- **Effort:** M (cùng phần khung của A).

**P0-2. "Việc chờ quyết" và "Chốt công tháng"**

- **Hiển thị:**
  - Ba số đếm: đơn ân hạn, ca vắng, ngày thiếu logwork, gồm cả việc `Tạm hoãn`. Mỗi số kèm ngày công cũ nhất. Một nút "Mở Approvals".
  - Dòng chốt công: "Chốt công tháng MM/YYYY lúc 10:30 ngày dd/mm · còn k ca vắng, j ngày thiếu logwork chưa quyết". Chỉ hiện trong vài ngày cuối tháng và tới giờ chốt (câu hỏi 6).
  - Không lặp từng dòng đơn: Today đã có 5 dòng đơn chờ lâu nhất (`Today.tsx:147`, `:165-213`).
- **Nguồn:**
  - Số đếm: `/api/approvals` theo `type` (tầng 1), hoặc `absentShifts`, `missingLogwork`, `pending` của `AdminDailyData` (tầng 2).
  - Mốc chốt: `monthClosesAt`, `openRange` (`schedule.ts:103`, `:170-176`), tầng 2. Web tự tính "10:30 ngày 1" được, nhưng là lặp quy tắc của ADR 0001.
  - "Đã chờ bao lâu" cần thêm `createdAt` vào `ApprovalListItemDto` (tầng 2, `index.ts:60`, `:398-404`).
- **Lưu ý về số:** `/api/approvals` bỏ đơn của chính người xem (`site/pending.ts:7-9`), còn báo cáo Admin đếm mọi đơn (`daily/admin.ts:91`). Hai số có thể lệch 1 với Admin có đơn của chính mình. Overview nên dùng cùng cách đếm với trang Approvals.
- **Vai:** Admin, CEO có nút. Owner chỉ thấy số, không có nút, vì không quyết được (`site/pending.ts:16`). Head không có khối này.
- **Vì sao:** #31 stories 65-67 (ca vắng chưa quyết thành "Chờ" trong file nháp). When I Work đặt "Pay Period Complete" ngay trên dashboard. Hubstaff và Rippling có hàng chờ duyệt.
- **Effort:** S (sau P0-1 theo A); S nếu chỉ dùng tầng 1.

**P0-3. "Sức khỏe vận hành"**

- **Hiển thị:**
  - Thông báo gửi lỗi hôm nay (người nhận, loại, lỗi).
  - Lỗi dữ liệu: thứ tự mốc sai, Unit thiếu hoặc thừa Head, Head không có Unit, nghỉ việc thiếu ngày kết thúc, nghỉ phép chồng.
  - Khi cả hai bằng 0: một dòng chữ "Notifications and data OK". Khác 0 thì khối dùng màu cảnh báo và link sang báo cáo ngày.
- **Nguồn:** `notificationFailures` (`data-errors.ts:108-120`), `dataErrors` (`data-errors.ts:9-14`, `:38-99`).
- **Tầng:** 2 (A). Với (B) lấy từ section "Data Errors" và "Failed Notifications" của báo cáo (`daily/admin.ts:292-303`), tầng 1.
- **Realtime:** ghi outbox không phát tín hiệu: chỉ có `today`, `approvals`, `attendance` (`index.ts:21-22`; ADR 0006). Khối này chỉ cập nhật khi trang tải lại vì tín hiệu khác hoặc khi tab hiện lại.
- **Vai:** Admin, CEO, Owner. Không cho Head.
- **Vì sao:** `PRODUCT.md:21` coi việc thông báo lỗi mà không ai biết là thất bại. Owner là người vận hành (`PRODUCT.md:15`). Hiện lỗi chỉ thấy ở cuối báo cáo ngày.
- **Effort:** S.

### 6.4 P1

**P1-1. Xu hướng 5 ngày làm việc**

- **Hiển thị:** On-time và Attendance hôm nay, kèm sparkline 5 ngày và vạch so hôm trước. Ghi rõ "n ca đang mở" khi ngày chưa xong, vì Attendance bỏ ca đang mở khỏi mẫu số (`rates.ts:35`; `labels.ts:218-219`).
- **Nguồn:** `attendanceTrend`, `onTimeTrend` (`daily/admin.ts:57-59`, `:122-123`); Head chỉ có On-time (`daily/head.ts:38-40`). `figure` trong `ReportDto` đã chở sẵn (`index.ts:327-338`).
- **Tầng:** 1 qua báo cáo, hoặc 2 qua A.
- **Vì sao:** Hubstaff đặt "worked today" so với kỳ trước. Không tô tốt/xấu vì chưa có mục tiêu (`charts.ts:60-61`).
- **Effort:** XS (dùng lại sparkline của `apps/web/src/components/charts.tsx`).

**P1-2. So sánh Unit (Admin, CEO)**

- **Hiển thị:** 4 thanh ngang Attendance và On-time theo Unit, tuần này tính tới hôm nay. Kèm số người check-in hôm nay theo Unit.
- **Nguồn:** `rankUnits` (`ranking.ts:28-68`). Hiện không ai thấy (mục 3.2).
- **Tầng:** 2.
- **Vì sao:** spec giao việc so sánh Unit cho CEO (`HR-Portal-Dev-Spec-M365.md:396`, `:425`); ADR 0012 làm phần này rơi khỏi mọi báo cáo. Công ty có 4 Unit (`PRODUCT.md:11`), vừa một khối nhỏ.
- **Lưu ý:** không có sản phẩm nào em mở đặt khối này trên dashboard (mục 5). Có thể đặt ở báo cáo tuần thay vì Overview (câu hỏi 3).
- **Effort:** S.

**P1-3. Người vi phạm lặp lại tuần này**

- **Hiển thị:** người có từ 2 vi phạm trong tuần tính tới hôm nay (`GLOSSARY.md:111-113`), tên và số vi phạm. Admin, CEO toàn công ty; Head Unit mình.
- **Nguồn:** `repeatViolators` (`violations.ts:56`) trên fact của tuần hiện tại.
- **Tầng:** 2 (báo cáo tuần đã có, nhưng phải mở `/bao-cao/tuan`).
- **Vì sao:** Hubstaff có "Late & Missed Shifts" cho tuần hiện tại. Spec giao Head "nhận diện Member có vấn đề lặp lại" (`HR-Portal-Dev-Spec-M365.md:166`).
- **Effort:** S.

**P1-4. Head: "Chưa có logwork hôm nay"**

- **Hiển thị:** tên thành viên phải logwork mà chưa có dòng nào. Chỉ hiện từ giữa buổi chiều (câu hỏi 7).
- **Nguồn:** `HeadDailyData.noLogwork` (`daily/head.ts:36-37`, `:77-82`).
- **Tầng:** 1 qua section "Without Logwork" của báo cáo Head (`labels.ts:96`), hoặc 2.
- **Vì sao:** #31 story 53. Đây là việc Head nhắc được ngay trong ngày, trước khi thành ngày thiếu logwork lúc cuối ngày (ADR 0003:15).
- **Effort:** XS.

### 6.5 P2

- **Trạng thái sync Bảng giờ và ClickUp.** Tầng 3 (mục 3.3): phải lưu kết quả lần chạy trước. Chỉ đáng làm nếu Nhóm Admin không đủ. Effort: M.
- **Link sang Attendance detail đã lọc sẵn.** Bộ lọc Late/Ro/Leave đang là state của component, không nằm trên URL (`AttendanceDetail.tsx:1058`); URL chỉ có `view`, `date`, `person` (`:1059-1068`). Thêm `?exception=` để ô "Ro" trên Overview mở đúng danh sách. Effort: S.
- **Ngày lễ sắp tới.** Jibble có. Giá trị thấp với Admin, vì Admin tự nhập ngày lễ. Effort: XS.

### 6.6 Bố cục gợi ý

Số và tên trong sơ đồ chỉ để minh họa. Desktop, vai Admin, lúc 09:10:

~~~
+--------------------------------------------------------------------------+
| Overview                                      Wed 09/12 · updated 09:10  |
+--------------------------------------------------------------------------+
| LÚC NÀY (P0-1)                                                           |
| [Phải chấm 24] [Check-in 19/24 ====- ] [Ca vắng 3] [Muộn 2 · 1 ân hạn]   |
| [Nghỉ 2] [Ro 0] [Ca đang mở 24]                                          |
| Ca vắng chờ quyết: Trần B · Lê C · Phạm D                 Xem tất cả >   |
+-------------------------------------+------------------------------------+
| VIỆC CHỜ QUYẾT (P0-2)               | SỨC KHỎE VẬN HÀNH (P0-3)           |
| Đơn ân hạn 1 · từ 08/12             | ! 2 thông báo gửi lỗi              |
| Ca vắng 3 · từ 09/12                |   1 Unit có 2 Head                 |
| Ngày thiếu logwork 2 · từ 07/12     |                    Báo cáo ngày >  |
| Chốt công 12/2026: 10:30 01/01      |                                    |
|                     Mở Approvals >  |                                    |
+-------------------------------------+------------------------------------+
| XU HƯỚNG 5 NGÀY (P1-1)   On-time 91% ~^~  · Attendance 96% (24 mở)       |
| UNIT TUẦN NÀY (P1-2)     Mountain ===== Ocean ==== Pixel ===== Moon ===  |
| THEO DÕI TUẦN (P1-3)     Nguyễn A · 3 vi phạm                            |
+--------------------------------------------------------------------------+
~~~

- **Điện thoại:** P0-1 (thu còn 4 ô đầu và danh sách), rồi P0-2, P0-3, rồi P1.
- **Head:** P0-1 theo Unit, P1-4, P1-3, P1-1. Không có P0-2, P0-3, P1-2.
- **Owner:** P0-3 lên đầu (vì là trang chính của Owner), rồi P0-1, P0-2 chỉ có số.
- **Mẫu giao diện:** dải số theo "Dải snapshot" (`apps/web/DESIGN.md:328-330`); lưới panel theo hàng "RUN SNAPSHOT" và "ACTIVE ALERTS" (`DESIGN.md:295`); danh sách theo `DESIGN.md:323`. Khối trống là một dòng chữ.

## 7. Những thứ không nên đưa vào

| Không đưa | Lý do |
| :--- | :--- |
| OT, giờ OT, báo trước đi muộn | Đã bỏ khỏi hệ thống (`docs/adr/0002-no-ot-no-late-notice.md:3`; `PRODUCT.md:42`) |
| Đơn giải trình, hạn giải trình, mốc tự điền, "Quên bấm" | Đã bỏ (`docs/adr/0001-no-explanation-proxy-punch-only.md:3`; #31). Không mượn section "Explanations" cũ của báo cáo (`daily/admin.ts:86-88`) |
| Đơn chờ Head duyệt, "Pending Your Approval" cho Head | Head không duyệt (`GLOSSARY.md:19-21`; `site/pending.ts:16`). Section cũ ở `daily/head.ts:146-159` |
| Bản CEO không tên | ADR 0012:20: CEO xem như Admin; báo cáo vai CEO không còn ai nhận |
| Bộ chọn ngày, tuần; biểu đồ nhiều tuần | Thuộc Reports. Spec tách theo dõi ngày khỏi tổng hợp tuần (`HR-Portal-Dev-Spec-M365.md:144-146`); NN/g tách dashboard vận hành khỏi phân tích |
| Lặp đủ danh sách tên của báo cáo | Reports và Attendance detail đã có (mục 2.2) |
| Đẩy dữ liệu qua SSE, polling vài giây | ADR 0006: tín hiệu không mang dữ liệu, client gọi lại API; polling chỉ là lưới an toàn (`docs/adr/0006-realtime-sse-signal-only.md:7`, `:12`) |
| Thiết bị bấm, IP, cảnh báo "ngoài văn phòng" | Chỉ để tra cứu khi tranh chấp, không thành vi phạm (`docs/adr/0007-punch-device-audit-only.md:7`, `:11-12`) |
| Tô tốt/xấu cho tỷ lệ | Chưa có mục tiêu (`charts.ts:60-61`) |
| Nhận xét, "kiến nghị" sinh tự động | Không dùng AI cho nội dung hiển thị (`PRODUCT.md:25`, `:40`) |
| Số task Done/In Progress, "hoạt động ClickUp" | Logwork nhập trên site, ClickUp chỉ là bản lưu (ADR 0003, ADR 0005); "hoạt động ClickUp" là tên phải tránh (`GLOSSARY.md:141`) |
| Số dư ngày phép | Không có trong model |
| Bản đồ vị trí, chi phí nhân công | Có ở Connecteam, When I Work, nhưng công ty làm Full-Remote (`PRODUCT.md:11`) và hệ thống không tính lương |
| Widget kéo thả, tùy biến | Quá nặng cho một công ty khoảng 25 người (`PRODUCT.md:11`) |
| Nút "Nhắc" người chưa check-in | Cần loại thông báo Power Automate mới, và đã có nhắc 1-1 cho 4 mốc (#31 story 73). Để ở câu hỏi mở |

## 8. Câu hỏi mở cho anh và HR

1. **Cách lấy dữ liệu:** (A) endpoint `/api/overview` **(đề xuất)**, (B) web ghép từ 3 API có sẵn, hay (C) giữ redirect và sửa Reports?
2. **CEO:** cùng Overview với Admin **(đề xuất, theo ADR 0012)**, hay đưa so sánh Unit và xu hướng lên đầu cho CEO?
3. **So sánh Unit (P1-2):** đặt trên Overview, hay đưa lại vào báo cáo tuần vai Admin cho hợp vai "tổng hợp tuần" của spec?
4. **Trang chính:** CEO không phải chấm công thì `/` có nên chuyển sang Overview như Owner không? Admin vẫn giữ Today làm trang chính **(đề xuất)**?
5. **Tên trên Overview:** Admin, CEO, Owner thấy tên người chưa check-in và ca vắng; Head chỉ thấy tên trong Unit. Anh đồng ý không?
6. **Dòng chốt công:** hiện từ khi nào? Đề xuất: từ ngày làm việc cuối tháng tới 10:30 ngày 1, hoặc luôn hiện khi còn việc chưa quyết của tháng trước.
7. **Head "chưa có logwork" (P1-4):** hiện từ mấy giờ? Hiện cả ngày dễ thành nhắc nhở thừa vào buổi sáng.
8. **Owner:** có muốn thấy số việc chờ quyết (không có nút) không, hay chỉ sức khỏe vận hành và bức tranh lúc này?
9. **Sync Bảng giờ, ClickUp (P2):** Nhóm Admin có đủ không, hay cần lưu kết quả để hiện trên Overview?
10. **Dọn code cũ** (ngoài phạm vi Overview): section "Pending Your Approval" của báo cáo Head và "Explanations" của báo cáo Admin. Có mở issue riêng không?

## 9. Nguồn

**Mã nguồn và tài liệu trong repo:** đường dẫn ghi tại chỗ. Issue GitHub `trisjr/hr-portal`: #24, #26, #31, #185.

**Nguồn ngoài, đã mở trực tiếp ngày 09/12/2026:**

- https://help.connecteam.com/en/articles/6198031-the-time-clock-s-today-tab
- https://help.wheniwork.com/articles/using-the-dashboard-scheduling-and-attendance-computer/
- https://support.hubstaff.com/dashboard-widgets/
- https://help.factorialhr.com/team-status-widget-?kb_language=en_US
- https://help.factorialhr.com/about-time-tracking-alerts?kb_language=en_US (tải không trọn)
- https://www.jibble.io/help/managing-your-team-on-the-dashboard
- https://www.bamboohr.com/product-updates/time-tracking-data-added-to-my-team-widget
- https://www.rippling.com/blog/introducing-the-new-rippling-time (blog của hãng)
- https://clockify.me/help/getting-started/navigate-your-dashboard
- https://help.zoho.com/portal/en/kb/people/administrator-guide/attendance-management/overview/articles/attendance-service-overview (không mô tả dashboard, không dùng làm căn cứ)

**Mở ngày 03/12/2026 cho tài liệu Today, không mở lại:**

- https://www.nngroup.com/articles/dashboards-preattentive/
- https://carbondesignsystem.com/data-visualization/dashboards/
- https://carbondesignsystem.com/patterns/empty-states-pattern/

**Không mở được:** https://help.deputy.com/hc/en-au/articles/4657349033999-Getting-started-as-a-Location-Manager-in-Deputy (403).
