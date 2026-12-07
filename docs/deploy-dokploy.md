# Triển khai bằng Dokploy

Cách triển khai đang dùng: Dokploy build image từ `Dockerfile` ở gốc repo, chạy **đúng 1 container**, Traefik của Dokploy cấp HTTPS cho `hr-portal.nomad.id.vn`. Dữ liệu nằm trong một service PostgreSQL của Dokploy; file xuất công nằm trong volume `hr-portal-data` gắn vào `/data`. Những gì không nói ở đây (ý nghĩa biến, `import:hr`, CSP, đăng nhập, health check) giống [deploy.md](deploy.md); bỏ qua phần systemd và Caddy ở đó.

Image đã đặt sẵn `APP_ENV=production`, `NODE_ENV=production`, `DATA_DIR=/data`, `TRUST_PROXY=private`, chạy bằng user `node` và nghe cổng 3978. Header an toàn (CSP, HSTS, X-Frame-Options, Referrer-Policy, `no-store` cho `/api/*`) do app tự đặt, không cần middleware Traefik.

## 1. DNS

Bản ghi `A` `hr-portal.nomad.id.vn` trỏ về IP VPS. Nếu dùng Cloudflare thì để **DNS only** (mây xám): bật proxy thì phần tử cuối của `X-Forwarded-For` là IP Cloudflare, giới hạn tốc độ theo IP sẽ gộp mọi người làm một.

## 2. Tạo PostgreSQL trong Dokploy

Cùng Project → **Create Service → Database → PostgreSQL**, đặt tên `hr-portal-db`, Database Name `hr_portal`, đặt user và mật khẩu, bản 17. Bấm **Deploy**. Không mở External Port: app nói chuyện với DB qua mạng nội bộ của Dokploy. Chép **Internal Connection URL** (dạng `postgresql://user:pass@<host nội bộ>:5432/hr_portal`) để dùng ở bước dưới.

## 3. Tạo Application trong Dokploy

1. Project → **Create Service → Application**, đặt tên `hr-portal`.
2. **General → Provider:** GitHub, repo `hr-portal`, branch `main`. **Build Type:** `Dockerfile`, Docker File `Dockerfile`, Docker Context Path `.`. Bật **Autodeploy**: mỗi push lên `main` Dokploy tự build và deploy (webhook đi qua GitHub App của Dokploy, không cần cấu hình thêm bên GitHub).
3. **Environment:** dán các biến dưới (không commit chỗ khác):

   ```bash
   GO_LIVE_DATE=2026-12-07
   DATABASE_URL=<Internal Connection URL của hr-portal-db>
   SITE_BASE_URL=https://hr-portal.nomad.id.vn
   SESSION_SECRET=<openssl rand -hex 32>
   OWNER_EMAIL=<email Microsoft 365 của owner>
   NOTIFY_FLOW_URLS=<URL bản 1>,<URL bản 2>,...
   NOTIFY_FLOW_SECRET=<secret của flow>
   NOTIFY_ADMIN_CHAT_ID=<ID group chat Nhóm Admin>
   ```

   `SITE_BASE_URL` phải đúng origin trên (https, không `/` cuối), nếu không mọi `POST` bị 403.
4. **Advanced → Volumes:** thêm **Volume Mount**, Volume Name `hr-portal-data`, Mount Path `/data`. Không dùng bind mount vào thư mục code: deploy lại không được làm mất dữ liệu.
5. **Advanced → Cluster Settings:** Replicas `1`. **Advanced → Swarm Settings → Update Config:**

   ```json
   { "Parallelism": 1, "Order": "stop-first", "FailureAction": "rollback" }
   ```

   Bắt buộc `stop-first`: jobs và dispatcher thông báo chạy trong tiến trình, hai container cùng lúc sẽ gửi thông báo đôi và chạy job hai lần trên cùng DB. Container cũ nhận SIGTERM và có 10 giây dừng gọn.
6. **Advanced → Ports:** để trống. Chỉ Traefik được nói chuyện với container; `TRUST_PROXY=private` tin `X-Forwarded-For` từ mạng nội bộ nên không được mở cổng 3978 ra ngoài.
7. **Domains:** Host `hr-portal.nomad.id.vn`, Path `/`, Container Port `3978`, bật **HTTPS**, Certificate **Let's Encrypt**.

## 4. Deploy lần đầu và nạp dữ liệu

Bấm **Deploy**. Database trống thì service tự tạo schema khi khởi động, log trong Dokploy (tab **Logs**) có `Service đã khởi động`. Lúc này chưa có nhân viên nào, chỉ `OWNER_EMAIL` đăng nhập được. SSH vào VPS và nạp dữ liệu bằng chính image và biến môi trường của service:

```bash
SVC=$(docker service ls --format '{{.Name}}' | grep hr-portal)     # tên service Dokploy đặt, ví dụ hr-portal-abc123
IMAGE=$(docker service inspect "$SVC" --format '{{.Spec.TaskTemplate.ContainerSpec.Image}}')
VOL=$(docker volume ls --format '{{.Name}}' | grep hr-portal-data)  # volume Dokploy đã tạo
(umask 077; docker service inspect "$SVC" --format '{{range .Spec.TaskTemplate.ContainerSpec.Env}}{{println .}}{{end}}' > /root/hr-portal.env)

hrportal() {  # hrportal <script> [tham số...]: chạy script vận hành trong container tạm, cùng image, env và volume với service
  docker run --rm -it --network dokploy-network --env-file /root/hr-portal.env -v "$VOL":/data -v /root/hr-portal-import:/import:ro "$IMAGE" pnpm "$@"
}
```

Chép các file CSV (định dạng ở [deploy.md mục 4.1](deploy.md#41-nạp-dữ-liệu-lần-đầu-bằng-importhr)) vào `/root/hr-portal-import/` (`chmod 644` để user `node` trong container đọc được), rồi:

```bash
hrportal import:hr --employees /import/nhan-vien.csv --leaves /import/nghi-phep.csv --holidays /import/ngay-le.csv          # chạy thử
hrportal import:hr --employees /import/nhan-vien.csv --leaves /import/nghi-phep.csv --holidays /import/ngay-le.csv --apply  # ghi
```

`--network dokploy-network` để container tạm tới được host nội bộ của `hr-portal-db`. Xong thì `rm /root/hr-portal.env` (file có secret); lần sau cần thì tạo lại bằng lệnh trên.

Kiểm tra:

```bash
curl -s -o /dev/null -w '%{http_code}\n' https://hr-portal.nomad.id.vn/dang-nhap   # 200
curl -s -o /dev/null -w '%{http_code}\n' https://hr-portal.nomad.id.vn/api/me      # 401
curl -sI 'https://hr-portal.nomad.id.vn/auth/verify?token=x' | grep -i referrer     # same-origin
```

## 5. Vận hành

- **Sửa dữ liệu** (`import:hr`, [deploy.md mục 4.2](deploy.md#42-sửa-dữ-liệu)): chạy được khi service đang chạy, dùng `hrportal import:hr ...` như trên, hoặc mở **Docker Terminal** của app trong Dokploy rồi gõ `pnpm import:hr ...` (thư mục làm việc đã là `apps/api`; file CSV phải nằm trong container, ví dụ chép vào `/data/import/`).
- **Link đăng nhập khi flow lỗi:** Docker Terminal của app, `pnpm login-link owner@congty.com`.
- **Cập nhật phiên bản:** merge vào `main` là tự deploy (Autodeploy, bước 3.2). Autodeploy không chạy test: kiểm `pnpm test` trước khi merge. Theo dõi ở tab **Deployments**; cần deploy lại tay thì bấm **Deploy**. Migration DB chạy khi khởi động; giữ nguyên `SESSION_SECRET` thì người dùng không bị đăng xuất.
- **Đổi biến môi trường:** sửa ở tab Environment rồi **Redeploy**.

## 6. Sao lưu ra ngoài VPS

Service không tự sao lưu. **Bắt buộc trước go-live** bật cả hai, tới một Destination S3/R2/B2 (Settings → Destinations):

- **Database:** `hr-portal-db` → tab **Backups** → thêm lịch hằng ngày (ví dụ `0 18 * * *` UTC, tức 01:00 giờ VN), giữ ít nhất 30 bản.
- **File xuất công:** app `hr-portal` → **Volume Backups** cho volume `hr-portal-data`, hằng ngày.

**Khôi phục:** Stop app `hr-portal`; khôi phục DB từ tab Backups của `hr-portal-db` (hoặc `pg_restore --clean --if-exists --no-owner` vào `DATABASE_URL`); chép lại `exports/` vào volume nếu cần (chủ `1000:1000`); Start app.
