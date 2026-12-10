# UAT: test nghiệm thu

16 kịch bản UAT của spec gốc mục III, UAT #17 (đăng nhập magic link, plan bỏ Entra), UAT #18 (nhập logwork trên màn Check-out chiều, ADR 0003) và UAT #19 (trang Logwork, issue #59), mỗi kịch bản một file `uat-NN-<slug>.test.ts`. Test dựng bằng `createHarness`
(`apps/api/src/jobs/testing/harness.ts`) và đi qua handler thật (`routeAction`, `exportMonth`), domain, báo cáo, exporter thật,
repo trong bộ nhớ, `FakeClock`. Dữ liệu và kết quả mong đợi lấy từ design; chỗ spec gốc khác design ghi ở comment đầu file.

Các đường dẫn `src/`, `scripts/`, `tests/` trong file này tính từ `apps/api/`, và mọi lệnh (`pnpm vitest`, `pnpm stress`) chạy từ thư mục đó
(hoặc từ gốc repo với `pnpm --filter @hr-portal/api ...`).

- `support.ts`: giả lập phía người dùng site (`SiteSim`): dựng màn người nhận thấy bằng `viewOfIntent`, bấm nút
  với `data` như site gửi lên `POST /api/actions` (`routeAction`), xuất công qua `exportMonth`; đọc file Excel.
- `sample-month.ts`: dữ liệu mẫu 25 người × tháng 12/2026 cho UAT #16.
- `xuatcong-postgres.ts`: một lần `/xuatcong` trên Postgres trong bộ nhớ (PGlite) để đo thời gian.

## 1. Trạng thái 18 kịch bản

Chạy ngày 04/12/2026, từ `apps/api/`: `TZ=UTC pnpm vitest run tests/uat/`: **19 file, 98 pass, 4 skip** (cả 4 `it.skip` đều cần môi trường thật E1a, E5).

| UAT | Kịch bản | File | Trạng thái |
| :---: | :--- | :--- | :--- |
| 1 | 08:00 mọi người nhận thông báo, link tới trang Check-in sáng | `uat-01-trang-check-in-0800.test.ts` | Xanh (4 test), 1 skip cần E1a |
| 2 | Bấm Check-in 08:05 trên site: bản ghi mới, trang đổi trạng thái | `uat-02-check-in-sang.test.ts` | Xanh (3 test), 1 skip cần E1a |
| 3 | 12:00 Check-out sáng: bấm trên site, ghi Out sáng | `uat-03-check-out-sang.test.ts` | Xanh (4 test) |
| 4 | 13:30 Check-in chiều: bấm trên site, ghi In chiều | `uat-04-check-in-chieu.test.ts` | Xanh (3 test) |
| 5 | 17:30 Check-out chiều trên site, trang hiện các dòng logwork nhập trên site | `uat-05-check-out-chieu-co-task.test.ts` | Xanh (2 test) |
| 6 | 17:30 Check-out chiều trên site, 0 dòng logwork: cảnh báo, vẫn cho check-out | `uat-06-check-out-chieu-khong-task.test.ts` | Xanh (2 test) |
| 7 | 25 `POST` chấm công đồng thời qua HTTP | `uat-07-stress-25-nguoi.test.ts` (lõi ở `scripts/stress/`) | Xanh (1 test lõi stress + 1 test 25 `POST /api/actions` qua `createApi`), trên Postgres (PGlite) |
| 8 | Muộn < 30 phút: lý do lúc check-in trên site, Admin duyệt trên site; ân hạn, làm bù đủ | `uat-08-muon-an-han-lam-bu.test.ts` | Xanh (6 test) |
| 9 | Muộn: Admin từ chối trên site, trừ công theo bảng bậc | `uat-09-muon-bi-tu-choi.test.ts` | Xanh (4 test), 1 skip cần E5 |
| 10 | Nghỉ phép (`HR_Leaves`, như cũ): không nhận thông báo, mục Nghỉ phép | `uat-10-nghi-phep.test.ts` | Xanh (6 test) |
| 11 | Trang chấm hộ và `HR_Adjustment_Logs` | `uat-11-cham-cong-ho.test.ts` | Xanh (4 test) |
| 12 | 18:00 trang báo cáo ngày vai Admin; link đến Admin và owner | `uat-12-bao-cao-ngay-admin.test.ts` | Xanh (14 test) |
| 13 | 18:00 trang báo cáo ngày vai Head kèm link duyệt đơn chờ; link đến mỗi Head | `uat-13-bao-cao-ngay-head.test.ts` | Xanh (4 test) |
| 14 | 18:00 trang báo cáo ngày vai CEO (chỉ tỷ lệ); link đến CEO | `uat-14-bao-cao-ngay-ceo.test.ts` | Xanh (3 test) |
| 15 | Thứ 6: 3 trang báo cáo tuần; link 18:00 đến Admin, owner, Head và CEO | `uat-15-bao-cao-tuan.test.ts` | Xanh (4 test) |
| 16 | Trang xuất công | `uat-16-xuat-cong.test.ts` | Xanh (6 test, đã nối `rescanLeaves` thật), 1 skip cần E5 |
| 17 | Magic link đầu cuối: xin link, flow nhận thẻ `LOGIN_LINK`, đăng nhập, link dùng một lần; flow chết thì thử 5 lần rồi `FAILED` và lên báo cáo ngày Admin; khởi động lại vẫn gửi tiếp `QUEUED` | `uat-17-magic-link.test.ts` (`buildService` trên Postgres (PGlite), `createFlowClient` tới máy chủ HTTP giả) | Xanh (5 test) |
| 18 | Thêm, sửa, xóa dòng logwork trên màn Check-out chiều; mỗi lần ghi tính lại `LogworkStatus`, `ClickUpTasks`; `Lỗi đọc` đã lưu giữ nguyên qua job cả ngày (cả job cuối ngày) khi không có lần ghi mới | `uat-18-logwork-check-out-chieu.test.ts` | Xanh (14 test) |
| 19 | Trang Logwork: ngày làm việc của tháng (mới nhất trước, đánh dấu nghỉ phép cả ngày); thêm, sửa, xóa dòng của ngày trước trong tháng chưa chốt tính lại `LogworkStatus` ngày đó; tháng đã chốt, ngày sau hôm nay, cuối tuần, ngày lễ bị từ chối | `uat-19-trang-logwork.test.ts` | Xanh (6 test) |
| 20 | Dòng logwork có giờ và link, không có trạng thái: giờ là lúc thêm, sửa không đổi; dòng trong ngày xếp theo giờ; link không phải `http(s)` bị từ chối; lượt ghi kèm status bị bỏ qua; `ClickUpTasks` là `[HH:MM] Hạng mục — Nội dung` kèm link thụt vào | `uat-20-dong-logwork-gio-link.test.ts` | Xanh (6 test) |

## 2. Test cần môi trường thật

Ghi bằng `it.skip`, lý do nằm ngay trong tên test (tổng 4 test). Phần kiểm tay trên `HR-Portal-Dev` và VPS (Power Automate gửi
thông báo tới điện thoại, link mở đúng trang, đăng nhập Entra thật) ghi ở mục "Kết quả DoD" của plan.

| UAT | Test | Lý do | Cần |
| :---: | :--- | :--- | :--- |
| 1 | `cần E1a: thông báo 08:00 đến Teams thật của mọi người phải chấm công...` | Flow Power Automate gửi thông báo thật từ `HR_Notifications` và đối chiếu `HR_Portal_State` thật | E1a |
| 2 | `cần E1a: trang chuyển trạng thái đúng trên điện thoại và desktop ...` | Giao diện trang sau khi bấm chỉ kiểm được trên trình duyệt thật, đăng nhập Entra thật | E1a |
| 9 | `cần E5: cách gộp cột KL và Công bị trừ ...` | Cách gộp chờ file bảng công HR (design mục 12) | E5 |
| 16 | `cần E5: tên và thứ tự cột của 3 sheet ...` | Chờ file bảng công HR | E5 |

## 3. Stress test (UAT #7, DoD P2 D9)

- Lõi: `scripts/stress/stress.ts` (`runStress(instances, workDate)` trả báo cáo kiểm được). Test: `scripts/stress/stress.test.ts`
  và `uat-07-stress-25-nguoi.test.ts`, chạy trên một instance Postgres trong bộ nhớ (PGlite, `pgStressWorld` trong `scripts/stress/testing.ts`).
- CLI: `pnpm stress [--date YYYY-MM-DD]` (`scripts/stress/run.ts`), đọc `.env` bằng `loadConfig`, chạy trên một Postgres tạm
  trong bộ nhớ (PGlite), không đụng `DATABASE_URL`; file xuất vào thư mục tạm, xóa khi xong. Không có `--date` thì lấy ngày làm việc đầu tiên, từ khoảng 10 năm sau
  ngày chạy, chưa có bản ghi STRESS nào.
- `scripts/stress` gọi thẳng handler `routeAction` (đích của `POST /api/actions`) trong process, người bấm lấy từ danh sách nhân viên,
  không qua HTTP. Phần HTTP có test riêng ở `uat-07`: 25 `POST /api/actions` `punch confirm` song song qua `createApi(...).request`
  (phiên và header `Origin` như trình duyệt) cho đúng 25 bản ghi, không lượt nào lỗi. Bản ghi chấm công, đơn, log điều chỉnh,
  nghỉ phép, ngày lễ nằm trong Postgres. Nhân viên `STRESS-01`..`STRESS-25` (Member, Head `STRESS-24`, Admin `STRESS-25`) và
  nhật ký thông báo của họ chỉ nằm trong bộ nhớ. Không gửi thông báo.
- **Thời gian `uat-07`** (đo 01/12/2026 sau khi chuyển sang Postgres, 1 lần chạy, thời gian vitest của từng test, gồm cả nạp PGlite):
  lõi stress (2 kịch bản, 50 lượt) 630 ms; 25 `POST /api/actions` song song qua `createApi` 213 ms.

### Kịch bản 1: 25 người cùng bấm

25 lượt Check-in sáng cùng lúc, mỗi người một bản ghi mới, giờ bấm 08:00 + i phút (có người đúng giờ, có người muộn).
Kiểm: đủ 25 bản ghi, mỗi bản ghi đúng một item, đúng RecordID, In sáng đúng giờ bấm, SourceAudit có `Tự bấm Teams`;
0 dòng log điều chỉnh (tự bấm không ghi log). Trước khi chạy mà ngày đó đã có bản ghi STRESS thì báo không đạt.

### Kịch bản 2: 25 lượt cùng lúc vào 1 bản ghi

**Một "lượt"** là một lời gọi handler có thể ghi bản ghi `ATT-<ngày>-STRESS-01`. Bản ghi chỉ có 4 mốc và Check-in lặp lại là
idempotent (không ghi gì), nên 25 lần bấm Check-in không chứng minh được "không mất lượt". Em chọn 25 lượt sao cho **mỗi
lượt để lại dấu vết riêng kiểm được, và kết quả cuối không phụ thuộc thứ tự chạy**:

| Lượt | Số lượt | Đường ghi | Dấu vết kiểm |
| :--- | :---: | :--- | :--- |
| Check-out chiều tự bấm (18:05) | 1 | `handlePunch` | Out chiều = 18:05 |
| Admin chấm hộ Out sáng 12:00 | 1 | `submitProxy` → `writeDay` | Out sáng = 12:00; đúng 1 dòng log `ADMIN_PROXY` OutMorning từ trống |
| Admin chấm hộ "1 nhân viên" ghi đè In chiều, 23 giờ khác nhau (13:31..13:53) | 23 | `submitProxy` → `writeDay` | 23 dòng log `ADMIN_PROXY` nối thành **một chuỗi** giá trị cũ → mới |

Chuẩn bị (tuần tự, không tính lượt): Check-in sáng. Cả 25 lượt chạy lúc 18:05. Mỗi mốc chỉ do một loại lượt ghi.
Chuỗi log chấm hộ đạt khi: 23 giá trị mới đôi một khác nhau và đúng 23 giờ đã gửi; đúng 1 dòng có giá trị cũ trống; mỗi
giá trị cũ khác trống là giá trị mới của đúng một dòng khác; In chiều cuối là giá trị mới duy nhất không làm giá trị cũ
của dòng nào. Hai lượt cùng đọc một bản ghi rồi cùng ghi (mất lượt) để lại hai dòng cùng giá trị cũ, nên chuỗi gãy.

**Thước đo (cả 2 kịch bản)**: 0 lượt bị reject (promise của handler lỗi), 0 `notice` (handler trả message thay vì trang), bản ghi
cuối đủ mốc như bảng trên, đủ dòng log (kịch bản 1: 0; kịch bản 2: 24), cột tính toán của bản ghi cuối khớp `computeDay`
trên chính các mốc đó, SourceAudit đủ nguồn (kịch bản 2: `Tự bấm Teams` và `ADMIN_PROXY`).

**Chỗ chưa đủ mạnh:**
- Chưa có lượt **làm mới của jobs** (`src/jobs` chưa cài). Phần 2 nên thêm lượt tính lại không đổi mốc và kiểm cột tính toán.
- Mỗi đường tự bấm chỉ có 1 lượt và chỉ kiểm bằng giá trị cuối, vì tự bấm không ghi log.
- **Duyệt `LATE_GRACE` song song với lượt ghi mốc** không có trong kịch bản. Em đã tái hiện được một lỗi ở đường này (báo cáo
  gửi lead, mục "Phát hiện"): `writeDay` đọc đơn trước khi vào hàng đợi, nên lượt ghi mốc chạy sau lượt duyệt có thể ghi cột
  tính toán từ trạng thái đơn cũ. Kịch bản 2 dùng chấm hộ, không có đơn nào để domain xét, nên không bắt được.
- Service chạy **1 process** (spec mục 3), nên stress chỉ chạy một instance; không còn kiểm nhiều process cùng ghi.
- Log điều chỉnh ghi sau `mutate`; process chết giữa hai bước thì mất dòng log (design mục 5 chấp nhận), không kiểm ở đây.

## 4. `/xuatcong`: thời gian (plan P2 Q1)

Dữ liệu: 25 người phải chấm công (cộng CEO và 1 người `Active = Không` thiếu `EndDate`), tháng 12/2026, `GoLiveDate` 07/12,
434 bản ghi chấm công, 3 nghỉ phép, 2 ngày lễ, 3 đơn, 1 dòng log.

- **Thời gian trên bộ nhớ** (đồng hồ thật, từ lúc gọi `exportMonth` qua `rescanLeaves` thật tới lúc có link): khoảng 110–150 ms (gồm `rescanLeaves` nguội và xuất Excel). Ngưỡng 15 giây.
- **Thời gian test `uat-16`** (đo 01/12/2026, 3 lần chạy `tests/uat/`, thời gian vitest của từng test, gồm cả dựng dữ liệu 25 người × tháng):
  test xuất công trên bộ nhớ (link trong ≤ 15 giây) 194–258 ms; mỗi test trong 6 test xanh dưới 650 ms. Sau khi chuyển sang Postgres (1 lần chạy): test một lần `/xuatcong` trên Postgres 878 ms, gồm nạp PGlite và dữ liệu.
- **Trên Postgres** (`xuatcong-postgres.ts`: mọi repo là repo Postgres (PGlite) bọc qua `RepoCache` và `createJobs` thật, sau khi làm nóng cache như service đang chạy): test kiểm thời gian lệnh ≤ 15 giây; chưa ghi lại số đo riêng của lệnh.
