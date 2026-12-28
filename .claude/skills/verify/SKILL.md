---
name: verify
description: "Verify thay đổi của HR Portal bằng cách chạy app thật với dữ liệu giả rồi thử phá nó: bấm mốc, logwork, duyệt, báo cáo, phân quyền theo vai. Dùng một lần trước khi mở PR có đổi hành vi hoặc giao diện, và khi cần xem app chạy thật. Bỏ qua khi diff chỉ có tài liệu hoặc test."
---

# Verify

Verify là dùng app như người dùng rồi nhìn kết quả. `pnpm lint`, `typecheck`, `test` là việc của CI, không thay được bước nào dưới đây.

## 1. Lập danh sách ca

Đọc `git diff origin/main` (kể cả thay đổi chưa commit) và issue đang làm. Viết ra:

- mỗi tiêu chí nghiệm thu của issue là một ca;
- mỗi trang hoặc endpoint bị ảnh hưởng, kể cả trang khác dùng chung component hay quy tắc vừa sửa, có ít nhất một ca;
- các ca phá ở mục 3 áp dụng được.

Xong khi mọi file đổi hành vi trong diff thuộc ít nhất một ca.

## 2. Chạy app và đi từng ca

Dựng API dữ liệu giả phục vụ luôn bản build của web, trên một cổng trống (không dùng 3978 và 5173, để không đụng `pnpm dev` đang chạy ở worktree khác):

```bash
pnpm build
PORT=3990 SITE_BASE_URL=http://localhost:3990 pnpm --filter @hr-portal/api dev:fake   # chạy nền
```

`PORT` và `SITE_BASE_URL` phải cùng cổng, lệch thì mọi `POST` bị 403. Sửa code web thì build lại; sửa code API thì khởi động lại, dữ liệu giả về ban đầu.

**Probe** là script Playwright tạm, đặt ngoài repo và dùng Chrome có sẵn trên máy:

```bash
mkdir -p <thư mục tạm> && cd <thư mục tạm> && npm init -y && npm i playwright-core
```

```js
// probe.mjs, chạy bằng: node probe.mjs
import { chromium } from 'playwright-core';
const BASE = 'http://localhost:3990';
const browser = await chromium.launch({ channel: 'chrome' });
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
page.on('pageerror', (e) => console.log('PAGEERROR', e));
page.on('response', (r) => r.status() >= 400 && console.log(r.status(), r.url()));
await page.goto(BASE + '/dev-login?as=member&theme=light');
await page.getByRole('button', { name: 'Check in' }).click();
await page.getByText('In at', { exact: true }).waitFor();
await page.screenshot({ path: 'after-check-in.png', fullPage: true });
await browser.close();
```

- **Vai**: `/dev-login?as=` nhận `member`, `head`, `admin`, `ceo`, `owner`, `unknown`. Mỗi vai một `browser.newContext()` để không lẫn phiên.
- **Giờ**: đồng hồ của API đứng ở Thứ Hai 07/12/2026 08:05. `/dev-clock?at=12:00` (hoặc ISO đủ ngày giờ) tua tới đó rồi cho chạy tiếp. Trình duyệt vẫn theo ngày của máy, nên dòng ngày ở đầu trang Today lệch với đồng hồ giả là do môi trường thử.
- **Trạng thái khó dựng** (loading, rỗng, lỗi, đã khóa): chạy `pnpm --filter @hr-portal/web exec vite --port 5190` rồi mở `/<trang>-states.html?state=<tên>&theme=light|dark`; tên trạng thái ở `apps/web/src/dev/<trang>-states-main.tsx`.
- **Bảng giờ 23:00**: `/dev-timesheet` chạy job và trả các dòng đã ghi. Các job theo lịch khác không chạy ở dữ liệu giả: ghi vào "Chưa chạy" và dựa vào test.

Mở từng ảnh bằng tool đọc file và nhìn: probe chạy qua không thấy được chữ tràn hay khối đè nhau. Xong khi ca nào cũng có kết quả đã nhìn tận mắt.

## 3. Thử phá

- **Quyền**: vai không được phép gọi thẳng API (`context.request`) phải nhận 403, và mở URL trang phải thấy "Access denied". Ẩn menu chưa đủ.
- **Biên giờ**: ngay trước, đúng và ngay sau mốc mở hoặc đóng khung mà diff đụng tới.
- **Bấm lặp**: bấm hai lần liền, hoặc bấm ở hai tab, chỉ ghi một lần.
- **Dữ liệu xấu**: để trống, quá dài, ký tự lạ, ngày thuộc tháng đã chốt.
- **Màn hình**: 360px không cuộn ngang; cả theme sáng và tối; đi hết luồng bằng bàn phím.

## 4. Sửa, dọn và báo cáo

Ca hỏng do diff thì sửa, rồi chạy lại ca đó và các ca chung code. Lỗi có sẵn trên `main` thì ghi vào báo cáo, không sửa kèm. Ca đáng giữ thì chuyển thành test.

Dừng các server đã bật. `git status` không còn file của probe.

```text
Lệnh đã chạy: <lệnh> → <kết quả>
Đạt: <ca> — <điều đã thấy>
Hỏng, đã sửa: <ca> — <nguyên nhân>
Lỗi có sẵn: <ca> — <triệu chứng>
Chưa chạy: <ca> — <lý do>
```

App không chạy được thì đưa nguyên văn lỗi vào "Chưa chạy". Ca chưa chạy không bao giờ nằm ở "Đạt".
