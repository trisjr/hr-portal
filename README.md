# HR Portal

Chấm công 2 ca mỗi ngày, logwork nhập trên site, báo cáo và bảng công tháng cho Tenomad. Thuật ngữ nằm ở [GLOSSARY.md](GLOSSARY.md), quyết định ở [docs/adr/](docs/adr/).

## Cấu trúc

pnpm monorepo:

| Thư mục | Nội dung |
| :--- | :--- |
| `apps/api` | Service Node.js/TypeScript (Hono): domain chấm công, dữ liệu PostgreSQL, jobs, báo cáo, gửi thông báo Teams qua flow Power Automate, JSON `/api/*`, đăng nhập magic link (`/dang-nhap`, `/auth/*`), và phục vụ bản build của web |
| `apps/web` | Site HR: Vite + React SPA, gọi `/api/*` (xem [apps/web/DESIGN.md](apps/web/DESIGN.md)) |
| `packages/contract` | Kiểu DTO dùng chung giữa API và web |
| `docs/` | Thiết kế, plan, [hướng dẫn triển khai](docs/deploy.md), [hướng dẫn dựng flow thông báo](docs/power-automate-flow.md), [hướng dẫn dựng List và flow Bảng giờ](docs/power-automate-timesheet-flow.md), [hướng dẫn dựng flow Mail nhắc đi muộn](docs/power-automate-late-reminder-flow.md) |

## Yêu cầu

- Node `>=24` (`.nvmrc`).
- pnpm 10.

## Bắt đầu

```bash
pnpm install
pnpm dev
```

`pnpm dev` chạy song song hai tiến trình, không cần `.env` thật (không cần flow Power Automate):

- API dữ liệu giả (`apps/api/scripts/dev-fake.ts`) ở `http://127.0.0.1:3978`.
- Vite ở `http://localhost:5173`, proxy `/api`, `/auth`, `/dev-login` sang API.

Mở `http://localhost:5173/dev-login?as=member` để đăng nhập giả rồi vào trang Hôm nay. `as` nhận `member`, `head`, `admin`, `ceo`, `owner`, `unknown` (người không có trong danh sách nhân viên). Phiên hết hạn hoặc bấm Đăng xuất thì FE chuyển tới `/dang-nhap`. Dev-fake không gửi link đăng nhập, nên mở lại `/dev-login` để vào tiếp.

Đồng hồ giả đứng yên ở Thứ Hai 07/12/2026 08:05 (đổi giờ bắt đầu bằng `DEV_CLOCK_START`). Để thử trang Hôm nay tự mở, đóng khung theo giờ, mở `http://localhost:5173/dev-clock?at=07:59`: đồng hồ tua tới 07:59 giờ VN của ngày đang giả rồi chạy tiếp theo giờ thật, và trình duyệt về trang Hôm nay. `at` nhận `HH:MM` hoặc ISO đủ ngày giờ (vd `2026-12-07T13:29:50+07:00`). Route này chỉ có ở dev-fake như `/dev-login`.

Dev-fake không chạy lịch jobs. Để xem sync Bảng giờ (job 23:00, ADR 0008), mở `http://localhost:5173/dev-timesheet`: route chạy đúng job đó cho ngày đang giả vào một List giả trong bộ nhớ và trả JSON các dòng List đang giữ. Bấm mốc trên trang Hôm nay rồi mở lại để thấy dòng đổi.

Dev-fake không gửi mail thật. Bấm Send trên trang Late reminders xong, mở `http://localhost:5173/dev-mails` để xem các mail đáng lẽ đã gửi.

Dữ liệu nằm trong bộ nhớ, tắt server là mất. Đồng hồ đứng yên ở Thứ Hai 07/12/2026 08:05 (giờ VN, trong khung check-in sáng); đặt `DEV_CLOCK_START=2026-12-07T13:40:00+07:00` để chạy ở giờ khác.

> **Cảnh báo:** dev-fake chỉ dùng cho dev. Nó có route `/dev-login` cho phép chọn bất kỳ vai nào mà không cần mật khẩu. Script tôn trọng `APP_ENV` có sẵn trong môi trường (chỉ mặc định `development` khi chưa đặt; đặt rỗng `APP_ENV=` thì bị từ chối) và từ chối chạy khi `APP_ENV` khác `development` hoặc khi `NODE_ENV=production`, kể cả khi chạy qua `pnpm dev` (có test chạy qua `pnpm run dev:fake`). Nó chỉ nghe `127.0.0.1` và không được import từ `src/` hay `main.ts`: server production (`createServer`) không có route này (có test kiểm). Cổng 3978 trùng cổng production nên không bao giờ chạy `pnpm dev` trên máy chủ thật.

### Vì sao `SITE_BASE_URL` là `http://localhost:5173` khi dev

Mọi `POST` tới API phải có header `Origin` khớp origin của `SITE_BASE_URL` (chống CSRF). Trình duyệt ở dev đứng ở `http://localhost:5173` và proxy của Vite chuyển nguyên `Origin`, nên dev-fake đặt `SITE_BASE_URL=http://localhost:5173` (đổi bằng biến môi trường cùng tên). Cách này đơn giản hơn viết lại `Origin` trong proxy và không nới kiểm tra nào ở production. Vite đặt `strictPort` ở 5173: đổi sang cổng khác thì mọi `POST` bị 403.

## Lệnh

Từ gốc repo:

| Lệnh | Việc |
| :--- | :--- |
| `pnpm dev` | API giả + Vite (như trên) |
| `pnpm test` | Test của mọi workspace (`pnpm -r test`) |
| `pnpm typecheck` | `tsc --noEmit` mọi workspace |
| `pnpm lint` | ESLint mọi workspace |
| `pnpm build` | Build web ra `apps/web/dist` (có `tsc --noEmit` trước). API chạy bằng `tsx`, không có bước build |
| `pnpm start` | API production: `NODE_ENV=production`, phục vụ luôn bản build của web |
| `pnpm dev:api` | API thật với `apps/api/.env`: Postgres ở `DATABASE_URL` (tự tạo schema); để trống `NOTIFY_FLOW_URLS` thì thông báo chỉ ghi log, link đăng nhập lấy bằng `login-link` |

Lệnh riêng một workspace: `pnpm --filter @hr-portal/api <script>` hoặc `pnpm --filter @hr-portal/web <script>`. Script vận hành của API:

| Lệnh | Việc |
| :--- | :--- |
| `pnpm --filter @hr-portal/api import:hr [--employees <file>] [--leaves <file>] [--holidays <file>] [--delete-leaves <file>] [--delete-holidays <file>] [--apply]` | Nạp, xóa nhân viên, nghỉ phép, ngày lễ từ CSV. Ngày lễ quản lý chính trên trang Ngày lễ (`/admin/ngay-le`); CLI dùng để nạp hàng loạt. Cột `Unit` là tên Unit đã có trên trang Units, chỉ kiểm khi `--apply`. Ngày lễ trùng Ngày làm thay thì không ghi gì; chạy thử cũng báo trùng khi đã đặt `DATABASE_URL` (chỉ đọc). Không `--apply` thì chỉ kiểm |
| `pnpm --filter @hr-portal/api login-link <email>` | In link đăng nhập dùng một lần (10 phút) khi flow hoặc Teams lỗi |
| `pnpm --filter @hr-portal/api stress` | Stress test 25 người trên Postgres tạm trong bộ nhớ (PGlite), không đụng `DATABASE_URL` |

Các script chạy trong `apps/api/` (đường dẫn file tương đối tính từ đó), đọc `apps/api/.env` nếu có, không có thì lấy biến từ môi trường. Chạy trên VPS: [docs/deploy.md](docs/deploy.md#4-script-vận-hành). UAT: `apps/api/tests/uat`.

## Biến môi trường

Nạp từ `apps/api/.env` khi chạy `pnpm dev:api` (mẫu: `apps/api/.env.example`), hoặc từ môi trường của tiến trình khi `pnpm start`. API đọc và kiểm bằng `apps/api/src/shared/config.ts`, thiếu hoặc sai thì từ chối khởi động và in biến nào sai.

| Biến | Bắt buộc | Ý nghĩa |
| :--- | :---: | :--- |
| `APP_ENV` | có | `development` hoặc `production`. Production bắt buộc `SITE_BASE_URL` là https và cấm `DEV_CLOCK_START` |
| `PORT` | không | Cổng nghe, mặc định `3978` |
| `GO_LIVE_DATE` | có | Ngày chạy thật đầu tiên (`YYYY-MM-DD`) |
| `SHIFT_MORNING_START`, `SHIFT_MORNING_END`, `SHIFT_AFTERNOON_START`, `SHIFT_AFTERNOON_END` | không | Giờ các ca, `HH:MM` giờ VN. Mặc định 08:00, 12:00, 13:30, 17:30 |
| `ON_TIME_WINDOW_MINUTES` | không | Khung đúng giờ (phút), mặc định 15 |
| `CHECK_IN_OPENS_BEFORE_MINUTES` | không | Khung bấm In mở trước giờ bắt đầu ca bao nhiêu phút (0–60), mặc định 15. Bấm In trong khoảng này vẫn chỉ là đúng giờ, không được cộng phút nào |
| `CHECK_OUT_REMINDER_DELAY_MINUTES` | không | Thông báo Check-out gửi sau giờ hết ca bao nhiêu phút (0–60), mặc định 5, chung cho hai ca. Phải ngắn hơn giờ nghỉ trưa. Không đổi khung bấm Out; người đã có Out lúc gửi thì không nhận |
| `SITE_BASE_URL` | có | Origin công khai của site, không path, ví dụ `https://hr.example.com`. Link trong thông báo, link đăng nhập và kiểm `Origin` của `POST` đều lấy từ đây |
| `SESSION_SECRET` | có | Khóa ký cookie phiên, ít nhất 32 ký tự |
| `OWNER_EMAIL` | có | Người vận hành, nhận cùng thông báo của Admin, đăng nhập được dù không có trong danh sách nhân viên |
| `DATABASE_URL` | có | Chuỗi kết nối PostgreSQL, `postgres://user:pass@host:5432/db`. Database trống thì service tự tạo schema khi khởi động |
| `DATA_DIR` | không | Thư mục chứa `exports/` (file xuất công), mặc định `./data` (tính từ thư mục chạy, tức `apps/api`; production nên đặt đường dẫn tuyệt đối) |
| `NOTIFY_FLOW_URLS` | production | URL các bản flow Power Automate gửi thông báo Teams, cách nhau dấu phẩy, mọi URL https. Development để trống thì chỉ ghi log |
| `NOTIFY_FLOW_SECRET` | production | Secret gửi trong header `X-HR-Secret`, chung cho mọi bản flow |
| `CLICKUP_ARCHIVE_TOKEN` | không | Token ClickUp (`pk_...`) của tài khoản dịch vụ, ghi bản lưu logwork vào Folder ClickUp của Unit (ADR 0005). Để trống thì tắt hẳn tính năng; `CLICKUP_API_TOKEN` cũ không còn được đọc |
| `TIMESHEET_FLOW_URL` | không | URL https của flow Power Automate `HR Portal - Timesheet`, ghi Bảng giờ vào SharePoint List `HR_Timesheet` lúc 23:00 mỗi đêm (ADR 0008, [hướng dẫn dựng](docs/power-automate-timesheet-flow.md)). Để trống thì job 23:00 chỉ ghi log, ở mọi môi trường kể cả production |
| `TIMESHEET_FLOW_SECRET` | khi có `TIMESHEET_FLOW_URL` | Secret gửi trong header `X-HR-Secret` cho flow Bảng giờ, riêng với `NOTIFY_FLOW_SECRET` |
| `LATE_REMINDER_FLOW_URL` | không | URL https của flow Power Automate `HR Portal - Late reminder`, gửi Mail nhắc đi muộn khi HR bấm Send (ADR 0019, [hướng dẫn dựng](docs/power-automate-late-reminder-flow.md)). Để trống thì trang Late reminders chỉ xem được danh sách và mail, nút Send bị khóa. Development không gọi flow dù có đặt: chỉ ghi log người nhận và tiêu đề |
| `LATE_REMINDER_FLOW_SECRET` | khi có `LATE_REMINDER_FLOW_URL` | Secret gửi trong header `X-HR-Secret` cho flow Mail nhắc đi muộn, riêng với secret của hai flow kia |
| `MCP_ENABLED` | không | `true` bật endpoint `/mcp` và bảng token cá nhân trên trang Settings, để agent AI (Claude Code, VS Code) đọc và ghi logwork của chính chủ (ADR 0010), và gửi tin Teams cho đồng nghiệp hoặc Nhóm dự án khi token được bật quyền gửi (ADR 0018, [thêm Nhóm dự án](docs/power-automate-flow.md#211-nhóm-dự-án)), và quản lý Ngày lễ, Ngày làm thay khi token của Admin, CEO hoặc owner được bật quyền đó (ADR 0020), và quản lý Dự án logwork khi token của Admin hoặc CEO được bật quyền đó (ADR 0021). Bỏ trống hoặc `false`: tắt, `/mcp` và API token trả 404 |
| `DEV_CLOCK_START` | không | Chỉ dev: coi như service khởi động tại mốc ISO này. Dev-fake cũng nhận biến này |
| `TRUST_PROXY` | không | `loopback` (mặc định): chỉ tin `X-Forwarded-For` khi kết nối từ loopback (Caddy cùng máy). `private`: tin cả kết nối từ mạng nội bộ (10/8, 172.16/12, 192.168/16, fc00::/7), dùng sau Traefik của Dokploy; image Docker đặt sẵn. Không mở cổng API ra ngoài khi dùng `private` |
| `WEB_DIST_DIR` | không | Thư mục bản build của web. Bỏ trống thì dùng `apps/web/dist`; đường dẫn tương đối tính từ thư mục chạy API. Không có `index.html` thì service vẫn chạy, các trang web trả 503 |

## Chạy production: một origin, một cổng

API phục vụ cả `/api/*`, `/auth/*` và bản build của web trên một cổng, nên cookie phiên `hr_session` dùng chung và không cần CORS:

```bash
pnpm install
pnpm build   # tạo apps/web/dist
pnpm start   # NODE_ENV=production, nghe PORT (mặc định 3978)
```

Kiểm nhanh: `GET /` không phiên trả 302 `/dang-nhap?returnTo=…`, `GET /dang-nhap` trả 200, `GET /api/me` không phiên trả 401 JSON, file dưới `/assets/` có `Cache-Control: immutable`. `HEAD` tới route của web trả cùng status và header như `GET`, không body.

Triển khai bằng Dokploy (đang dùng): [docs/deploy-dokploy.md](docs/deploy-dokploy.md). Triển khai bằng systemd (thư mục dữ liệu, nạp dữ liệu lần đầu, systemd, sao lưu, Caddy, header an toàn, health check): [docs/deploy.md](docs/deploy.md).
