# Dựng flow Power Automate gửi Mail nhắc đi muộn

Tài liệu cho owner. Mỗi tháng, HR mở trang **Late reminders** trên HR Portal và bấm **Send** để gửi **Mail nhắc đi muộn** cho từng người. HR Portal không tự gửi được email, nên mail đi qua một flow Power Automate riêng, dùng kết nối Outlook của người làm HR (ADR 0019):

1. Service gọi `POST` tới URL của flow, mỗi lần **một người**, kèm header `X-HR-Secret` và body JSON `{ to, cc, subject, html }`.
2. Flow kiểm secret rồi gửi mail bằng Outlook.
3. Flow trả **200** khi Outlook đã nhận lệnh gửi, **401** khi sai hoặc thiếu secret, **502** khi gửi lỗi.

Những điều cần biết trước:

- Flow này tách khỏi [flow thông báo Teams](power-automate-flow.md) và [flow Bảng giờ](power-automate-timesheet-flow.md). Nó hỏng thì nhắc chấm công và link đăng nhập vẫn chạy.
- Tin nhắc đi muộn hằng tuần trên Teams đi qua flow thông báo, không qua flow này.
- Không ai tự gửi lại: service không, flow cũng không (mục 2.4). Lỗi thì trang hiện ngay để HR tự bấm lại.
- Deploy service trước khi dựng flow được: chưa đặt biến môi trường thì trang vẫn xem được danh sách, chỉ nút **Send** bị khóa.
- Cần có: license Power Automate Premium (trigger HTTP là Premium, owner đã có cho hai flow kia), và **người làm HR ngồi cùng** ở bước 2.3 để tự đăng nhập.

> **[cần kiểm]** là chỗ chưa đối chiếu được với tài liệu Microsoft hiện hành, hoặc tài liệu không ghi rõ: làm theo tên gần nhất trên màn hình rồi ghi lại vào bảng ở mục 8. Mục 8 cũng ghi các tên còn lại đã được đối chiếu bằng nguồn nào.

## 1. Chuẩn bị secret

Tạo một secret **riêng**, khác `NOTIFY_FLOW_SECRET` và `TIMESHEET_FLOW_SECRET`, để lộ secret của một flow không mở được flow khác:

```bash
openssl rand -hex 32
```

Giữ chuỗi này để dán vào bước 2.2 và mục 3. Không gửi qua chat, email.

## 2. Dựng flow `HR Portal - Late reminder`

Toàn bộ flow:

```
When an HTTP request is received
└─ Condition: header X-HR-Secret đúng?
   ├─ True
   │  ├─ Send an email (V2)
   │  ├─ Response 200      (chạy khi Send an email thành công)
   │  └─ Response 502      (chạy khi Response 200 bị bỏ qua)
   └─ False
      └─ Response 401
```

> **BẮT BUỘC có bước Response ở mọi nhánh.** Flow không có Response thì trigger trả ngay **202**, trước khi gửi mail. Service chỉ coi **200** là đã gửi, nên trang báo lỗi dù mail có thể đã đi; HR bấm gửi lại là người nhận có hai mail.

### 2.1 Tạo flow và trigger HTTP

1. Vào [make.powerautomate.com](https://make.powerautomate.com), chọn đúng môi trường (Environment) của hai flow kia.
2. **Create** → **Instant cloud flow** → trigger **"When an HTTP request is received"**. Tên flow: `HR Portal - Late reminder`.
3. Trong tham số của trigger:
   - **Who can trigger the flow?**: **Anyone**. Hai lựa chọn còn lại đòi token Entra mà HR Portal không có.
   - **Request Body JSON Schema**: dán schema dưới đây.

```json
{
  "type": "object",
  "properties": {
    "to": { "type": "string" },
    "cc": { "type": "array", "items": { "type": "string" } },
    "subject": { "type": "string" },
    "html": { "type": "string" }
  },
  "required": ["to", "cc", "subject", "html"]
}
```

| Trường | Nội dung |
| :--- | :--- |
| `to` | Email người nhận, đúng một địa chỉ |
| `cc` | Danh sách email được CC (Head của Unit). Không có ai thì là danh sách rỗng `[]` |
| `subject` | Tiêu đề mail |
| `html` | Toàn bộ nội dung mail dạng HTML, service đã dựng sẵn. Flow không sửa gì |

### 2.2 Kiểm header `X-HR-Secret`, nhánh False trả 401

1. Dưới trigger thêm action **Condition** (nhóm **Control**). Ô trái: **Expression** (*fx*) `triggerOutputs()?['headers']?['X-HR-Secret']`; toán tử **is equal to**; ô phải: secret ở mục 1.
2. Nhánh **False**: action **Response** (connector **Request**), **Status Code** `401`, **Body** `{"error":"unauthorized"}`. Không thêm gì khác trong nhánh này: sai secret, hoặc không có header, thì không gửi gì.

### 2.3 Nhánh True: Send an email (V2)

Trong nhánh **True** thêm action **Send an email (V2)** của connector **Office 365 Outlook**. Đừng nhầm với **Outlook.com** (tài khoản cá nhân) và **Mail** (gửi từ địa chỉ chung của Microsoft).

**Kết nối quyết định hộp thư gửi.** Mail đi từ hộp thư của tài khoản đăng nhập ở bước này, bất kể ai bấm **Send** trên HR Portal, và thư trả lời về hộp thư đó. Vì vậy:

- Khi Power Automate hỏi đăng nhập, **người làm HR tự nhập** tài khoản công ty của mình. Không gửi mật khẩu cho owner.
- Cửa sổ đăng nhập tự lấy tài khoản của owner thì mở Power Automate trong cửa sổ ẩn danh (InPrivate) rồi làm lại.
- Đăng nhập xong, kiểm lại tên tài khoản ghi trên action: phải là của người làm HR.
- Người làm HR nên biết: kết nối này nằm trong tài khoản Power Automate của owner, và connector Outlook không chỉ gửi mà còn đọc được hộp thư. Owner chỉ dùng nó cho flow này.

Điền các ô (**CC** nằm trong **Advanced parameters** → **Show all**):

| Ô | Giá trị (nhập bằng **Expression**) |
| :--- | :--- |
| **To** | `triggerBody()?['to']` |
| **Subject** | `triggerBody()?['subject']` |
| **Body** | `triggerBody()?['html']`, xem dưới |
| **CC** | `if(empty(triggerBody()?['cc']), null, join(triggerBody()?['cc'], ';'))` |

- **To**: nếu ô là ô chọn người, chuyển sang nhập giá trị tùy ý (custom value). **[cần kiểm]**
- **CC**: Outlook nhận một chuỗi địa chỉ cách nhau bằng dấu `;`, còn service gửi một danh sách. `join` đổi `["a@example.com","b@example.com"]` thành `a@example.com;b@example.com`. Danh sách rỗng thì trả `null`, coi như không điền ô CC. Đừng bỏ phần `if`: chuỗi rỗng có thể bị Outlook từ chối vì không phải địa chỉ email. **[cần kiểm]** bằng bài thử (b).
- **Body**: ô này là khung soạn thảo. Bấm nút **`</>`** (code view) trên thanh công cụ của ô **trước**, rồi mới chèn expression, để HTML không bị hiện thành chữ. Sau khi lưu, mở tab **Code view** của action: phần Body chỉ nên có `@{triggerBody()?['html']}`, không có thẻ nào bọc ngoài. **[cần kiểm]**
- Các ô khác để trống. **Reply To** để trống thì thư trả lời về hộp thư gửi.

### 2.4 Tắt tự gửi lại

Trong action **Send an email (V2)**: **Settings** → **Networking** → **Retry policy**: chọn **None**. **[cần kiểm]** vị trí trên designer của Power Automate.

Lý do: mặc định, Outlook trả lời chậm hoặc báo lỗi tạm thời thì flow tự gửi lại, trong khi lần trước có thể đã đi. Người nhận sẽ có hai mail.

### 2.5 Trả 200 hoặc 502

Vẫn trong nhánh **True**, lần lượt dưới **Send an email (V2)**:

**a) Response 200**: **Status Code** `200`, **Body** `{"ok":true}`. Giữ **Run after** mặc định (Send an email **Is successful**), nên 200 chỉ được trả khi bước gửi đã thành công.

**b) Response 502**: đặt **ngay dưới Response 200**, không đặt ở nhánh song song (tài liệu Microsoft ghi Response không dùng được trong nhánh song song). **Settings** → **Run after** → mở bước Response 200: tích **Is skipped** trước, rồi bỏ **Is successful**.

- **Status Code**: `502`
- **Body**: `{"error":"send failed"}`

Cách chạy: gửi lỗi hoặc quá giờ thì Response 200 bị bỏ qua, nên Response 502 chạy. Gửi thành công thì Response 200 chạy, nên Response 502 bị bỏ qua.

Ở cả ba Response, giữ **Asynchronous response** tắt (mặc định). Bật lên thì flow trả 202 như khi thiếu Response. **[cần kiểm]** tên mục trên designer của Power Automate.

200 nghĩa là Outlook đã nhận lệnh gửi, chưa phải người nhận đã có mail. Địa chỉ đúng dạng nhưng không tồn tại vẫn ra 200; thư báo không gửi được về hộp thư của người làm HR.

### 2.6 Che nội dung mail trong lịch sử chạy

Mail chứa số liệu đi muộn của từng người. Làm bước này **trước khi** gửi mail thật.

Power Automate giữ lịch sử chạy (run history) khoảng 30 ngày, gồm đầu vào và đầu ra của từng bước. Không che thì những người sau mở một lần chạy là đọc được người nhận, CC, nội dung mail và cả secret trong header:

- owner và mọi co-owner của flow;
- quản trị môi trường Power Platform, vì họ có thể tự thêm mình làm owner. **[cần kiểm]**

Cách che, ở **Settings** → **Security** của từng bước:

| Bước | Bật |
| :--- | :--- |
| **When an HTTP request is received** | **Secure inputs** và **Secure outputs** |
| **Send an email (V2)** | **Secure inputs** và **Secure outputs** |

Bước đã bật có hình ổ khóa. Lịch sử chạy hiện "Content not shown due to security configuration." thay cho nội dung. Ba bước Response chỉ có chữ cố định nên không cần bật. Condition không có thiết lập này.

- Chỉ che các lần chạy **sau** khi bật; lần chạy cũ vẫn xem được tới khi hết hạn lưu. **[cần kiểm]**
- Ai sửa được flow thì tắt được thiết lập này, và đọc được secret trong Condition. Không thêm co-owner nếu không cần; người làm HR chỉ cần đăng nhập kết nối, không cần làm co-owner.
- Mail còn nằm ở hai chỗ ngoài lịch sử chạy: thư mục **Sent Items** của hộp thư gửi, và bản lưu trong cơ sở dữ liệu HR Portal.
- Khi cần xem lỗi mà nội dung bị che: tắt tạm, chạy lại bằng dữ liệu giả ở mục 4, xong bật lại. Không tắt khi HR đang gửi mail thật.

### 2.7 Lưu và lấy URL

1. **Save**, mở lại trigger, copy **HTTP URL**. **[cần kiểm]** tên ô. URL đúng có domain `environment.api.powerplatform.com` như hai flow kia.
2. Copy nguyên cả chuỗi, kể cả phần chữ ký `sig` sau dấu `?`.

## 3. Bật và tắt gửi mail

**URL và secret là bí mật**: ai có cả hai là gửi được mail bất kỳ từ hộp thư của người làm HR.

Chạy thử xong (mục 4) thì đặt hai biến ở biến môi trường của service (file `/etc/hr-portal.env` trên VPS theo [deploy.md](deploy.md), hoặc mục Environment của app trên Dokploy), rồi khởi động lại service:

```bash
LATE_REMINDER_FLOW_URL=https://...&sig=...
LATE_REMINDER_FLOW_SECRET=<chuỗi ở mục 1>
```

- `LATE_REMINDER_FLOW_URL` phải là https, và phải có `LATE_REMINDER_FLOW_SECRET` đi kèm.
- **Tắt gửi**: xóa **cả hai** biến rồi khởi động lại. Trang **Late reminders** vẫn xem được danh sách và xem trước mail, nút **Send** bị khóa. Tin nhắc hằng tuần trên Teams không bị ảnh hưởng.
- Không commit, không dán URL và secret vào chat, email, ticket.
- Lộ secret: tạo secret mới, đổi ở Condition (mục 2.2) và trong biến môi trường. Lộ URL: tạo lại chữ ký theo [Regenerate the SAS key](https://learn.microsoft.com/en-us/power-automate/regenerate-sas-key) của Microsoft, hoặc xóa trigger rồi thêm lại; sau đó cập nhật `LATE_REMINDER_FLOW_URL`.

## 4. Chạy thử

Không cần HR Portal: chạy từ máy bất kỳ có bash và `curl` (Windows dùng WSL hoặc Git Bash). Mọi mail thử đi từ hộp thư của người làm HR, nên báo trước cho họ.

Nạp URL, secret và một địa chỉ của chính bạn. `read -s` không hiện chữ và không để lại trong lịch sử lệnh:

```bash
read -rs FLOW_URL      # dán URL rồi Enter
read -rs FLOW_SECRET   # dán secret rồi Enter
read -r TO             # email của bạn, để nhận mail thử
```

Hàm gửi một mail thử với người và số liệu bịa:

```bash
mail_thu() {  # mail_thu <secret> <to> <cc dạng JSON> <tiêu đề>
  curl -sS -X POST "$FLOW_URL" \
    -H 'Content-Type: application/json' \
    -H "X-HR-Secret: $1" \
    -w '\nHTTP %{http_code}, flow trả lời sau %{time_total}s\n' \
    --data-binary @- <<EOF
{
  "to": "$2",
  "cc": $3,
  "subject": "$4",
  "html": "<p>Chào <b>Nguyễn Văn Thử</b>,</p><p>Đây là mail thử, số liệu không có thật.</p><table border='1' cellpadding='6' style='border-collapse:collapse'><tr><th>Ngày</th><th>Ca</th><th>Check-in</th><th>Muộn</th></tr><tr><td>07/12/2026</td><td>Sáng</td><td>08:22</td><td>22 phút</td></tr></table>"
}
EOF
}
```

**(a) Có CC**

```bash
mail_thu "$FLOW_SECRET" "$TO" "[\"$TO\"]" "Thử (a): có CC"
```

Mong đợi: `HTTP 200`, body `{"ok":true}`. Mail đến từ **hộp thư của người làm HR**, ô CC có địa chỉ của bạn, chữ có dấu hiện đúng, bảng hiện thành bảng chứ không phải mã HTML. Bấm **Reply**: người nhận thư trả lời là người làm HR.

Muốn thử nhiều người CC thì thay cả tham số thứ ba bằng `'["<email 1>","<email 2>"]'` (dùng dấu nháy đơn bọc ngoài), với địa chỉ của người đã đồng ý.

**(b) Không CC**

```bash
mail_thu "$FLOW_SECRET" "$TO" '[]' "Thử (b): không CC"
```

Mong đợi: `HTTP 200`, mail đến không có CC. Ra `502` thì xem lại expression **CC** ở mục 2.3.

**(c) Sai secret và thiếu secret**

```bash
mail_thu sai-secret "$TO" '[]' "Thử (c): sai secret"
curl -sS -X POST "$FLOW_URL" -H 'Content-Type: application/json' -w '\nHTTP %{http_code}\n' \
  --data "{\"to\":\"$TO\",\"cc\":[],\"subject\":\"Thử (c): thiếu secret\",\"html\":\"<p>Thử</p>\"}"
```

Mong đợi: cả hai ra `HTTP 401`, body `{"error":"unauthorized"}`, và **không** có mail nào đến.

**(d) Gửi lỗi**

```bash
mail_thu "$FLOW_SECRET" khong-phai-email '[]' "Thử (d): địa chỉ sai"
```

Mong đợi: `HTTP 502`, body `{"error":"send failed"}`.

**(e) Lịch sử chạy đã che**

Mở lần chạy của bài (a) trong lịch sử chạy: trigger và **Send an email (V2)** không hiện địa chỉ, nội dung mail hay secret.

Xong thì đóng shell (hoặc `unset FLOW_URL FLOW_SECRET TO`).

**Lần gửi thật đầu tiên**: đặt biến môi trường (mục 3), rồi trên trang **Late reminders** gửi cho **một người đã đồng ý**. Kiểm bố cục trong Outlook, CC và địa chỉ trả lời trước khi gửi cho mọi người.

## 5. Khi chủ hộp thư đổi mật khẩu hoặc nghỉ việc

Trong cả hai trường hợp, chỉ Mail nhắc đi muộn ngừng: bước gửi lỗi, flow trả 502, trang báo từng người gửi lỗi. Không mail nào tự gửi bù sau khi sửa; HR bấm gửi lại.

**Đổi mật khẩu.** Coi như phải nối lại sau mỗi lần đổi hoặc đặt lại mật khẩu. Tài liệu Microsoft không thống nhất: có trang ghi mỗi lần đổi mật khẩu đều làm hỏng kết nối, có trang ghi còn tùy cách đổi. Cách nối lại:

1. Trong Power Automate mở **Data** → **Connections** (menu mới có thể nằm trong **More** **[cần kiểm]**), tìm kết nối **Office 365 Outlook** của người làm HR.
2. Bấm **Fix connection**. Người làm HR tự đăng nhập lại.
3. Chạy thử (b) ở mục 4. URL và secret không đổi, không cần deploy.

Bật xác thực nhiều bước hay đổi chính sách đăng nhập của công ty cũng có thể làm hỏng kết nối. Không ai gửi mail trong khoảng 90 ngày cũng vậy. Cách sửa như trên.

**Nghỉ việc.** Tài khoản bị khóa hoặc xóa thì kết nối hỏng hẳn, và thư trả lời cho mail cũ vẫn về hộp thư đó. Trước ngày nghỉ:

1. Đổi sang kết nối của người làm HR mới: mở **Send an email (V2)** → **Change connection** ở cuối khung action **[cần kiểm]** → thêm kết nối mới, người mới tự đăng nhập. Hoặc chuyển sang hộp thư chung (mục 6).
2. **Save**, chạy thử (a) và kiểm mail đi từ hộp thư mới.
3. Xóa kết nối cũ trong **Connections**. Nhờ quản trị Microsoft 365 chuyển tiếp thư của hộp thư cũ nếu cần.

## 6. Chuyển sang hộp thư chung

Khi HR có hộp thư chung (shared mailbox), chỉ sửa trong flow. URL trigger và secret không đổi nên **không cần deploy hay sửa biến môi trường**.

1. Nhờ quản trị Microsoft 365 cấp quyền **Full Access** và **Send As** trên hộp thư chung cho tài khoản đứng tên kết nối Outlook. **[cần kiểm]** quyền tối thiểu. Quyền mới có thể cần một lúc mới có hiệu lực.
2. Trong nhánh **True**, thêm action **Send an email from a shared mailbox (V2)** ngay dưới **Send an email (V2)**. Ô **Original Mailbox Address**: địa chỉ hộp thư chung. Các ô **To**, **Subject**, **Body**, **CC** điền như mục 2.3.
3. Xóa **Send an email (V2)** cũ. Không để cả hai, vì mỗi người sẽ nhận hai mail.
4. Đặt lại cho action mới: **Retry policy** là **None** (mục 2.4), **Secure inputs** và **Secure outputs** (mục 2.6).
5. Kiểm **Run after** của Response 200 (action mới **Is successful**) và Response 502 (Response 200 **Is skipped**).
6. **Save**, chạy lại cả mục 4. Mail phải đi từ hộp thư chung, và thư trả lời về đó.

- Microsoft ghi action này không chạy với hộp thư chung được chuyển từ hộp thư cá nhân. Hãy tạo hộp thư chung mới.
- Kết nối vẫn là của một người: người đó nghỉ việc thì vẫn phải đổi kết nối như mục 5, nhưng địa chỉ gửi và nơi nhận trả lời giữ nguyên.

## 7. Lỗi thường gặp

| Hiện tượng | Nguyên nhân | Cách sửa |
| :--- | :--- | :--- |
| `202` | Nhánh đó thiếu Response, hoặc Response bật **Asynchronous response**. Mail có thể đã đi | Thêm Response (mục 2.2, 2.5), tắt **Asynchronous response** |
| `401`, body `{"error":"unauthorized"}` | Secret trong flow khác secret gửi lên; hay gặp là dán thừa dấu cách | Dán lại secret ở Condition và biến môi trường |
| `401` nhưng body khác, lịch sử chạy không có lần chạy nào | **Who can trigger the flow?** không phải **Anyone**, hoặc URL thiếu phần `sig` | Chọn lại **Anyone**, lưu, copy lại nguyên URL |
| Mọi mail đều `502` | Kết nối Outlook hỏng (đổi mật khẩu, tài khoản bị khóa) | Nối lại (mục 5) |
| Chỉ mail không CC ra `502` | Ô **CC** nhận chuỗi rỗng | Dùng đúng expression có `if(empty(...), null, ...)` (mục 2.3) |
| Chỉ mail có CC ra `502` | Địa chỉ CC sai, hoặc thiếu `join` | Kiểm email của Head, kiểm expression **CC** |
| `502` với một người, nhưng mail vẫn đến | Outlook trả lời quá chậm nên bước gửi bị tính là lỗi | Trước khi gửi lại, xem **Sent Items** của hộp thư gửi |
| `504`, hoặc trang báo không rõ kết quả | Flow trả lời chậm hơn thời gian chờ, mail có thể đã đi | Xem **Sent Items** trước khi gửi lại; kiểm **Retry policy** là **None** |
| `200` nhưng người nhận không có mail | Địa chỉ không tồn tại, hoặc mail vào thư rác | Xem thư báo lỗi trong hộp thư gửi, kiểm email nhân viên |
| Một người nhận hai mail | Còn **Retry policy** mặc định, còn hai action gửi, hoặc HR gửi lại sau khi không rõ kết quả | Mục 2.4 và mục 6; xem **Sent Items** trước khi gửi lại |
| Mail hiện mã HTML thay vì bảng | Expression **Body** chèn khi chưa bật code view | Xóa ô **Body**, bấm **`</>`**, chèn lại (mục 2.3) |
| Mail đi từ hộp thư của owner | Kết nối đăng nhập bằng tài khoản owner | Đổi kết nối, người làm HR tự đăng nhập (mục 2.3) |
| Lịch sử chạy hiện nội dung mail | Chưa bật **Secure inputs**, **Secure outputs**, hoặc lần chạy trước khi bật | Mục 2.6 |

Gửi lỗi thì lịch sử chạy của flow vẫn hiện **Failed** dù Response 502 đã chạy. Đó là bình thường.

## 8. Đối chiếu với tài liệu Microsoft

Đối chiếu ngày 31/12/2026. Lúc viết không mở được trực tiếp learn.microsoft.com, nên chưa có tên nào được kiểm trên designer thật:

- **Đọc bản gốc trên GitHub của Microsoft**: Response và mã 202/504, **Asynchronous response**, **Run after**, **Retry policy**, phạm vi của **Secure inputs/outputs**, hàm `join` và `empty`, các lý do kết nối hỏng. Phần lớn viết cho Azure Logic Apps, nền của Power Automate, nên vị trí trên màn hình có thể khác.
- **Chỉ đọc đoạn trích qua công cụ tìm kiếm**: tên hai action Outlook và các ô **CC**, **Reply To**, **Original Mailbox Address**; dấu `;`; **Who can trigger the flow?**; nơi bật **Secure inputs/outputs**; thời hạn 30 ngày; quyền xem của co-owner; **Fix connection**.

Các chỗ **[cần kiểm]**: điền rồi gửi lại cho người build, **không** kèm URL và secret.

| Mục | Cần kiểm | Kết quả |
| :--- | :--- | :--- |
| 2.3 | Ô **To** nhận expression trực tiếp hay phải chọn custom value | ... |
| 2.3 | CC là `null` thì gửi được, không có CC (bài thử (b)) | ... |
| 2.3 | Nút **`</>`** của ô **Body**, và Body không bị bọc thêm thẻ | ... |
| 2.4 | Vị trí **Retry policy** | ... |
| 2.5 | Tên **Asynchronous response** | ... |
| 2.6 | Quản trị môi trường tự thêm mình làm owner được không | ... |
| 2.6 | Lần chạy trước khi bật che còn xem được không | ... |
| 2.7 | Tên ô chứa URL của trigger | ... |
| 5 | Chỗ mở **Connections**, chỗ đổi kết nối của action | ... |
| 6 | Quyền tối thiểu trên hộp thư chung | ... |
| | Tên màn hình, tên ô khác với tài liệu | ... |
