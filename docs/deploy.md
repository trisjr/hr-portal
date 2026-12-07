# Triển khai lên VPS

> Đang triển khai bằng Dokploy: xem [deploy-dokploy.md](deploy-dokploy.md). Tài liệu này mô tả cách chạy trực tiếp bằng systemd và Caddy; các mục dữ liệu, script vận hành, CSP, đăng nhập vẫn dùng chung.

Một VPS, một tiến trình Node.js (đúng 1 instance, vì jobs và dispatcher thông báo chạy trong bộ nhớ của tiến trình), Caddy đứng trước cấp HTTPS. Dữ liệu nằm trong PostgreSQL (`DATABASE_URL`), file xuất công nằm trong `DATA_DIR/exports`; thông báo Teams đi qua flow Power Automate ([power-automate-flow.md](power-automate-flow.md)); đăng nhập site bằng magic link gửi vào Teams. Service không dùng App registration Entra hay SharePoint.

Site HR và API cùng một origin, một cổng: API phục vụ `/api/*`, `/dang-nhap`, `/auth/*`, `/exports/*` và bản build của web (`apps/web/dist`), nên cookie phiên `hr_session` dùng chung và không có CORS. Biến môi trường: xem bảng trong [README.md](../README.md#biến-môi-trường).

## 1. Build

Trên VPS (hoặc build ở nơi khác rồi chép `apps/web/dist` lên):

```bash
git pull
pnpm install --frozen-lockfile      # cài đủ, không dùng --prod: API chạy bằng tsx (devDependency)
pnpm --filter @hr-portal/web build     # tạo apps/web/dist, gồm cả font self-hosted
```

Dữ liệu nằm trong PostgreSQL, kết nối qua driver `pg` (thuần JS, không cần thư viện native). Cần một database rỗng và một user có quyền tạo bảng trong database đó, ví dụ trên chính VPS:

```bash
sudo -u postgres createuser --pwprompt hrportal
sudo -u postgres createdb --owner hrportal hr_portal
```

Đã kiểm với PostgreSQL 17.

`pnpm build` ở gốc repo là lệnh tương đương. Bản build chỉ có file tĩnh (không script inline; font nằm trong `dist/assets`, riêng subset cyrillic-ext đủ nhỏ nên Vite nhúng thành `data:` trong CSS), nên CSP chặt ở mục 6 dùng được.

> **Không chạy `pnpm dev` trên VPS.** `dev-fake` nghe `127.0.0.1:3978`, đúng cổng Caddy proxy tới, và có `/dev-login` đăng nhập không cần mật khẩu. Script đã từ chối khi `APP_ENV` khác `development` hoặc `NODE_ENV=production`, nhưng đừng dựa vào đó: trên máy chủ chỉ chạy qua systemd (`hr-portal`).

## 2. Cấu hình và thư mục dữ liệu

Đặt biến môi trường trong `/etc/hr-portal.env` (chủ `root`, quyền `600`, không commit). Đây là **chỗ duy nhất** giữ secret: service (systemd) và các script vận hành (mục 4) đều đọc file này, không tạo `apps/api/.env` trên VPS.

```bash
APP_ENV=production
GO_LIVE_DATE=2026-12-07
SITE_BASE_URL=https://<subdomain>
SESSION_SECRET=<openssl rand -hex 32>
OWNER_EMAIL=<email Microsoft 365 của owner>
DATABASE_URL=postgres://hrportal:<mật khẩu>@127.0.0.1:5432/hr_portal
DATA_DIR=/var/lib/hr-portal
NOTIFY_FLOW_URLS=<URL bản 1>,<URL bản 2>,...
NOTIFY_FLOW_SECRET=<secret của flow>
NOTIFY_ADMIN_CHAT_ID=<ID group chat Nhóm Admin>
```

Các biến còn lại (giờ ca, `PORT`, `WEB_DIST_DIR`) có mặc định, xem README. `WEB_DIST_DIR` bỏ trống thì API dùng `apps/web/dist` trong repo.

- `SITE_BASE_URL` phải trùng đúng origin người dùng gõ vào trình duyệt: mọi `POST` phải có `Origin` khớp nó, và link trong thông báo, link đăng nhập trỏ về đó.
- `NOTIFY_FLOW_URLS`, `NOTIFY_FLOW_SECRET`, `NOTIFY_ADMIN_CHAT_ID`: cách dựng flow, lấy URL và ID group chat Nhóm Admin ở [power-automate-flow.md](power-automate-flow.md). URL flow là bí mật như secret.
- `DATABASE_URL` dạng `postgres://user:pass@host:5432/db` (hoặc `postgresql://`). Mật khẩu có ký tự đặc biệt thì mã hóa URL (`@` thành `%40`).
- **`DATA_DIR` dùng đường dẫn tuyệt đối, nằm trên đĩa bền** (không phải `/tmp`, không phải ổ tạm của nhà cung cấp). Mặc định `./data` tính từ thư mục chạy, mà `pnpm --filter @hr-portal/api ...` chạy trong `apps/api`, nên sẽ thành `/opt/hr-portal/apps/api/data`, lẫn với code. Thư mục chứa `exports/` (file xuất công).
- Chỉ user `hrportal` đọc ghi được `DATA_DIR` (file xuất công có dữ liệu chấm công):

```bash
sudo install -d -o hrportal -g hrportal -m 700 /var/lib/hr-portal
```

## 3. Chạy API production

Ví dụ unit systemd `/etc/systemd/system/hr-portal.service` (tự khởi động lại khi crash hoặc VPS reboot, log vào journal):

```ini
[Unit]
Description=HR Portal
After=network-online.target
Wants=network-online.target

[Service]
User=hrportal
WorkingDirectory=/opt/hr-portal
EnvironmentFile=/etc/hr-portal.env
ExecStart=/usr/bin/pnpm --filter @hr-portal/api start
Restart=always
RestartSec=5
# API chờ tối đa 10 giây cho request đang chạy, rồi dừng jobs và dispatcher khi nhận SIGTERM.
TimeoutStopSec=20

[Install]
WantedBy=multi-user.target
```

```bash
sudo systemctl daemon-reload && sudo systemctl enable --now hr-portal
journalctl -u hr-portal -f
```

`pnpm start` chạy `NODE_ENV=production node --import tsx src/main.ts` trong `apps/api`. Service nghe `PORT` (mặc định 3978) trên mọi interface của máy; chặn cổng này ở firewall và chỉ mở 80/443 ra ngoài để Caddy là đường vào duy nhất.

- Database chưa có bảng thì service tự tạo schema khi khởi động, nhưng chưa có nhân viên nào: chỉ `OWNER_EMAIL` đăng nhập được cho tới khi nạp dữ liệu ở mục 4.1. Không kết nối được Postgres thì thoát mã 1.
- Thiếu `apps/web/dist/index.html` thì service vẫn khởi động (jobs và `/api/*` chạy), các trang web trả 503 kèm hướng dẫn build, và log có dòng "Chưa có bản build của web".
- Thông báo nằm trong bảng `notifications`; dispatcher gửi ngay khi có thông báo mới và quét lại mỗi 60 giây. Khởi động lại giữa chừng không mất thông báo: dòng `Chờ gửi` được gửi tiếp.

## 4. Script vận hành

Các script đọc cùng `/etc/hr-portal.env` với service và phải chạy dưới user `hrportal` (`DATA_DIR` thuộc `hrportal`). Cách gọn nhất là `systemd-run`, cho script đúng môi trường như service:

```bash
hrportal() {  # hrportal <script> [tham số...]
  sudo systemd-run --uid=hrportal --gid=hrportal --pty --wait --collect --quiet \
    -p EnvironmentFile=/etc/hr-portal.env --working-directory=/opt/hr-portal \
    /usr/bin/pnpm --filter @hr-portal/api "$@"
}
```

Script chạy trong `apps/api`, nên **đường dẫn file CSV phải là đường dẫn tuyệt đối**, và file phải đọc được bởi `hrportal` (ví dụ đặt ở `/var/lib/hr-portal/import/`). Dòng `.env not found. Continuing without it.` ở đầu là bình thường: trên VPS biến lấy từ `/etc/hr-portal.env`.

### 4.1 Nạp dữ liệu lần đầu bằng `import:hr`

```
pnpm --filter @hr-portal/api import:hr [--employees <file>] [--leaves <file>] [--holidays <file>]
                                    [--delete-leaves <file>] [--delete-holidays <file>] [--apply]
```

- Không có `--apply`: chỉ kiểm file, in số dòng hợp lệ và lỗi, **không mở DB**. Luôn chạy thử trước.
- Có lỗi ở bất kỳ file nào: in hết lỗi (`<số dòng>: <cột> <lý do>`, số dòng như số hàng trong Excel, hàng tiêu đề là 1), thoát mã 1 và **không ghi gì**. Không chọn file nào hoặc sai tham số: mã 2.
- Có `--apply` và mọi file sạch: chạy migration, tạo bảng nếu database chưa có, rồi ghi theo thứ tự nhân viên → nghỉ phép → ngày lễ → xóa nghỉ phép → xóa ngày lễ, in số đã ghi và đã xóa.
- Chạy lại cùng file không nhân đôi dữ liệu: nhân viên ghi đè theo `PersonnelID`, nghỉ phép trùng `(PersonnelID, Date, Type, Half)` bỏ qua, ngày lễ trùng `Date` cập nhật tên.
- Email hoặc tên ngắn đã thuộc nhân viên khác trong DB thì dừng ở dòng đó với lỗi `Email đã thuộc về <PersonnelID>` hoặc `Tên ngắn đã thuộc về <PersonnelID>`, thoát mã 1; các dòng trước đã ghi. Sửa file rồi chạy lại.

CSV dạng UTF-8 (có BOM cũng được, Excel "CSV UTF-8" dùng được), phân cách bằng dấu phẩy, ô có dấu phẩy hoặc xuống dòng đặt trong nháy kép. Tiêu đề cột đúng chữ hoa thường như dưới. Boolean nhận `true/false/có/không/1/0` (không phân biệt hoa thường), **ô boolean trống là true**; ngày dạng `YYYY-MM-DD`.

`nhan-vien.csv` (bắt buộc có cột `PersonnelID, FullName, Email, Role, StartDate`; các cột khác được bỏ; `Role` là `Member`, `Head`, `Admin` hoặc `CEO`; `Unit`, `EndDate`, `ShortName` trống là không có; `ShortName` là tên ngắn, không có khoảng trắng, không trùng người khác dù khác hoa thường):

```csv
PersonnelID,FullName,Email,Unit,Role,AttendanceRequired,LogworkRequired,Active,StartDate,EndDate,UnitHistory
TNM001,Nguyễn Văn A,a@congty.com,Ocean,Member,có,có,có,2026-01-05,,
TNM010,Phạm Thị B,b@congty.com,Ocean,Head,có,có,có,2025-06-01,,
TNM020,Trần Văn C,c@congty.com,,Admin,có,không,có,2024-03-01,,
TNM030,Lê Văn D,d@congty.com,,CEO,không,không,có,2020-01-01,,
```

`nghi-phep.csv` (`Type` là `P`, `Ô` hoặc `KL`; `Half` là `Cả ngày`, `Sáng` hoặc `Chiều`):

```csv
PersonnelID,Date,Type,Half
TNM001,2026-12-10,P,Cả ngày
TNM010,2026-12-11,Ô,Sáng
```

`ngay-le.csv`:

```csv
Date,Name
2026-12-25,Giáng sinh
2027-01-01,Tết Dương lịch
```

Lần đầu nên nạp trước khi bật service:

```bash
hrportal import:hr --employees /var/lib/hr-portal/import/nhan-vien.csv --leaves /var/lib/hr-portal/import/nghi-phep.csv \
  --holidays /var/lib/hr-portal/import/ngay-le.csv            # chạy thử, đọc tóm tắt
hrportal import:hr --employees /var/lib/hr-portal/import/nhan-vien.csv --leaves /var/lib/hr-portal/import/nghi-phep.csv \
  --holidays /var/lib/hr-portal/import/ngay-le.csv --apply    # ghi
sudo systemctl enable --now hr-portal
```

Owner không cần có trong file nhân viên: `OWNER_EMAIL` luôn đăng nhập được.

### 4.2 Sửa dữ liệu trước khi có trang quản trị

**Ngày lễ quản lý trên trang Ngày lễ** (`/admin/ngay-le`, menu Admin, cho Admin và owner): thêm theo khoảng ngày, đổi tên, xóa cả đợt hoặc từng ngày. Thêm hoặc xóa tính lại công ngay, không chờ vòng 5 phút. Ngày trước ngày 1 tháng trước chỉ xem. `--holidays` và `--delete-holidays` dưới đây giữ cho nạp hàng loạt, ví dụ cả năm từ CSV.

Nhân viên, nghỉ phép và nạp ngày lễ hàng loạt sửa bằng `import:hr` (chạy được khi service đang chạy):

- **Thêm hoặc sửa:** file chỉ cần các dòng thay đổi (`--employees`, `--leaves`, `--holidays`). Nhân viên ghi đè **mọi cột** theo `PersonnelID`, nên dòng sửa phải đủ cột như lúc nạp, kẻo cột bỏ trống trở về mặc định.
- **Nghỉ việc:** đặt `Active` = `không` và `EndDate`, không xóa dòng.
- **Xóa nghỉ phép:** `--delete-leaves <file>`, cùng cột với file nghỉ phép; xóa dòng khớp đủ `PersonnelID, Date, Type, Half`.
- **Xóa ngày lễ hàng loạt:** `--delete-holidays <file>`, chỉ cần cột `Date`.
- Dòng xóa không tìm thấy chỉ in cảnh báo `Cảnh báo: không có ...`, không làm thoát mã lỗi.
- Service đọc lại nhân viên, nghỉ phép, ngày lễ và tính lại công trong vòng 5 phút; không cần restart.

### 4.3 Khi flow hoặc Teams lỗi: `login-link`

Đăng nhập site phụ thuộc flow và Teams: flow lỗi thì người chưa có phiên không nhận được link (phiên còn hạn vẫn dùng bình thường). Owner có quyền SSH lấy link trực tiếp:

```
pnpm --filter @hr-portal/api login-link <email>
```

```bash
hrportal login-link owner@congty.com
```

- In ra một URL `<SITE_BASE_URL>/auth/verify?token=...`, **dùng một lần, hết hạn sau 10 phút**. Không gửi Teams, không tính giới hạn tốc độ. Link mới vô hiệu link cũ của cùng email.
- Chỉ cấp cho nhân viên `Active` hoặc `OWNER_EMAIL`; email khác thì in lý do và thoát mã 1. Thiếu email: mã 2. Database chưa có schema: báo lỗi "Cơ sở dữ liệu chưa có schema".
- Link là mật khẩu dùng một lần: chỉ đưa cho đúng người, qua kênh riêng.
- Xem thông báo nào đang lỗi: mục "Thông báo gửi lỗi" trong báo cáo ngày của Admin, hoặc `journalctl -u hr-portal`.

## 5. Sao lưu

Service không tự sao lưu. Cần sao lưu hai thứ: database Postgres và thư mục `<DATA_DIR>/exports` (file xuất công đã gửi link).

> **Bắt buộc trước go-live: có bản sao lưu nằm ngoài VPS.** Kiểm đã có bản ở ngoài trước 07/12.

Ví dụ `pg_dump` mỗi ngày sau 01:00 giờ VN, giữ 30 bản, rồi `rclone` (remote `offsite` tới S3, Backblaze B2, Google Drive...) đẩy ra ngoài:

```bash
# /etc/cron.d/hr-portal-backup  (giờ của cron theo múi giờ VPS; ví dụ VPS đặt Asia/Ho_Chi_Minh).
# Chạy bằng root vì chỉ root đọc được /etc/hr-portal.env; tạo trước: sudo install -d -m 700 /var/lib/hr-portal-backups
0 1 * * * root set -a; . /etc/hr-portal.env; pg_dump -Fc "$DATABASE_URL" -f /var/lib/hr-portal-backups/hr-portal-$(date +\%Y\%m\%d).dump && ls -1t /var/lib/hr-portal-backups/*.dump | tail -n +31 | xargs -r rm
30 1 * * * root rclone copy /var/lib/hr-portal-backups offsite:hr-portal-backups && rclone copy /var/lib/hr-portal/exports offsite:hr-portal-exports
```

`pg_dump` cho bản nhất quán khi service đang chạy. `rclone copy` không xóa ở đích, nên bản ngoài VPS giữ lâu hơn 30 ngày. Nếu dùng Postgres có sẵn sao lưu (dịch vụ managed, hoặc Dokploy), dùng sao lưu đó thay cho `pg_dump`.

- **Khôi phục:** `sudo systemctl stop hr-portal`; `pg_restore --clean --if-exists --no-owner -d "$DATABASE_URL" <bản .dump>`; chép lại `exports/` nếu cần; `sudo systemctl start hr-portal`.

## 6. Caddy: một origin, một cổng, header an toàn

Toàn bộ lưu lượng đi qua một `reverse_proxy` tới API. Không tách `/api` và file tĩnh sang hai nơi, kẻo cookie và kiểm `Origin` lệch. Caddy giữ nguyên header `Origin` của trình duyệt, đúng thứ API cần, và đặt `X-Forwarded-For` có IP client ở cuối (giới hạn tốc độ xin link đăng nhập đọc phần tử cuối này, chỉ khi kết nối tới từ loopback).

API tự đặt mọi header an toàn (`apps/api/src/server.ts`): CSP, `Strict-Transport-Security`, `X-Frame-Options: DENY`, `Referrer-Policy` (riêng `/auth/verify` là `same-origin`), `Cache-Control: no-store` cho `/api/*`, cùng `X-Content-Type-Options: nosniff` và `Cache-Control` cho file tĩnh. Caddy chỉ cần cấp HTTPS và proxy. Ví dụ `/etc/caddy/Caddyfile`:

```caddyfile
hr.example.com {
	encode zstd gzip
	header -Server
	reverse_proxy 127.0.0.1:3978
}
```

Vì sao CSP như vậy:

- `script-src 'self'`, `font-src 'self' data:`: bản build không có script inline và dùng font self-hosted (`@fontsource-variable`), không gọi CDN hay Google Fonts. `data:` cần vì Vite nhúng subset font nhỏ (Hanken Grotesk cyrillic-ext) thành `url(data:font/woff2;base64,...)` trong CSS; thiếu thì khi trang có ký tự Cyrillic mở rộng, trình duyệt báo "Refused to load the font".
- `style-src 'self' 'unsafe-inline'`: React và Radix gắn `style="..."` lên phần tử (vị trí popover, độ rộng), CSP chặn thuộc tính này nếu thiếu `'unsafe-inline'`. Script vẫn bị khóa chặt.
- `connect-src 'self'`: FE chỉ gọi `/api/*` cùng origin.
- `frame-ancestors 'none'` cùng `X-Frame-Options: DENY`: không cho nhúng site vào iframe (clickjacking); header cũ giữ cho trình duyệt đời cũ.
- `form-action 'self'`: các form đều gửi về chính site (`POST /auth/request`, `POST /auth/verify`, `POST /auth/logout` rồi redirect sang `/dang-nhap`). Không còn chuyển hướng sang trang đăng nhập Microsoft nên đã bỏ `https://login.microsoftonline.com`.
- Trang `/auth/verify` cần `Referrer-Policy: same-origin`, **không** dùng `no-referrer`: với `no-referrer` trình duyệt gửi `Origin: null` khi bấm nút xác nhận và API trả 403.

Sau khi đổi Caddyfile: `sudo caddy validate --config /etc/caddy/Caddyfile && sudo systemctl reload caddy`. Mở site, bảng điều khiển trình duyệt không được có lỗi "Refused to ..." (CSP) ở trang đăng nhập, trang xác nhận link, trang Hôm nay, khi bấm Check-in và Đăng xuất. Kiểm header của trang xác nhận: `curl -sI 'https://hr.example.com/auth/verify?token=x' | grep -i referrer` phải ra `same-origin`.

## 7. Đăng nhập và phiên

- Người dùng nhập email ở `/dang-nhap`; nếu là nhân viên `Active` (hoặc owner) thì nhận link qua Teams (chat với Workflows), bấm link rồi bấm nút xác nhận. Link dùng **một lần**, hết hạn sau **10 phút**; trình xem trước link của Teams không làm mất link.
- Phản hồi luôn giống nhau dù email lạ, không `Active` hay bị giới hạn (mỗi email 3 lần mỗi 15 phút; mỗi IP 200 lần mỗi 15 phút, chỉ đếm email không hợp lệ, nên cả văn phòng chung một IP vẫn xin được).
- Phiên là cookie `hr_session` ký bằng `SESSION_SECRET`, sống **7 ngày** và tự gia hạn 7 ngày khi dùng lúc đã cấp quá 24 giờ. Đổi `SESSION_SECRET` là đăng xuất mọi người.
- Nhân viên nghỉ việc: đặt `Active = không` (mục 4.2) là **mất quyền trong vòng 5 phút**, dù cookie còn hạn: mỗi request tra lại danh sách nhân viên (bản service làm mới mỗi 5 phút). Không cần đổi secret.
- Máy dùng chung: nhắc người dùng bấm Đăng xuất.

## 8. Health check

Route của web (mọi đường dẫn ngoài `/api`, `/auth`, `/dang-nhap`, `/exports`) nhận cả `GET` lẫn `HEAD`; `HEAD` trả cùng status và header như `GET`, không có body, nên `curl -I` hay monitor mặc định dùng `HEAD` đều dùng được. Service chưa có endpoint `/health` riêng:

```bash
curl -s -o /dev/null -w '%{http_code}\n' https://hr.example.com/dang-nhap   # 200: trang đăng nhập
curl -s -o /dev/null -w '%{http_code}\n' https://hr.example.com/api/me      # 401 khi chưa có phiên: tiến trình đang trả lời
curl -s -o /dev/null -w '%{http_code}\n' https://hr.example.com/            # 302 sang /dang-nhap?returnTo=... khi chưa đăng nhập
```

Với monitor bên ngoài, đặt `GET /dang-nhap` mong đợi 200, hoặc `GET /api/me` mong đợi 401.

## 9. Cập nhật phiên bản

```bash
cd /opt/hr-portal && git pull && pnpm install --frozen-lockfile && pnpm build
sudo systemctl restart hr-portal
```

Migration của DB chạy tự động khi khởi động. Phiên đăng nhập là cookie ký bằng `SESSION_SECRET`, nên giữ nguyên khóa này thì người dùng không bị đăng xuất khi restart. Thông báo đang `Chờ gửi` được gửi tiếp sau restart. API đọc `index.html` mỗi lần có request, nên bản build mới có hiệu lực ngay cả khi chưa restart; restart chỉ cần khi code API đổi.
