# Dựng flow Power Automate gửi thông báo Teams

Tài liệu cho owner. HR Portal không còn dùng App registration trong Entra ID, nên mọi thông báo Teams (nhắc chấm công, duyệt đơn, báo cáo, link đăng nhập site) đi qua một flow Power Automate do owner dựng:

1. Service gọi `POST` tới URL của flow, kèm header `X-HR-Secret` và body JSON `{ action, target, key, recipient, kind, card, messageId }`.
2. Flow kiểm secret rồi làm một trong ba việc:
   - `post` + `user`: gửi `card` (một Adaptive Card) vào chat 1-1 giữa Flow bot và `recipient` (nhắc chấm công, báo cáo, link đăng nhập).
   - `post` + `group`: gửi `card` vào **Nhóm Admin** (group chat gồm các Admin), `recipient` là ID group chat; trả lại ID tin Teams (`messageId`). Dùng cho việc cần Admin quyết (đơn ân hạn). Tin agent gửi vào **Nhóm dự án** cũng đi đường này (mục 2.11).
   - `update` + `group`: thay nội dung tin `messageId` trong Nhóm Admin bằng `card` mới, sau khi Admin quyết trên site ("Accepted by Ngọc at 09:12").
3. Flow trả mã HTTP cho service biết đã gửi được hay chưa (bảng ở mục 6).

Mọi thẻ có dòng tiêu đề `[HR PORTAL - TENOMAD]`, vì tin đến từ "Workflows" chứ không mang tên bot.

Flow quyết định cả hướng làm của bản này: nếu tenant chặn trigger HTTP hoặc chặn app Workflows thì cách gửi này không dùng được. Vì vậy owner làm theo thứ tự: hỏi quản trị tenant (mục 1), dựng flow (mục 2), lưu URL và secret (mục 3), chạy thử và gửi lại bảng kết quả (mục 4, 5).

Teams chỉ cho mỗi connection Flow bot gửi khoảng **25 tin mỗi 5 phút** (đo ngày 01/12: tin thứ 24-25 trong 5 phút bị từ chối với lỗi 429). Lúc 08:00 có khoảng 120 thông báo, nên cần **nhiều bản flow giống hệt nhau, mỗi bản một connection Teams riêng** (mục 2.9); service chia tin cho các bản.

> Tên nút và tên màn hình dưới đây lấy theo tài liệu Microsoft Learn và giao diện designer mới (2025-2026). Giao diện Power Automate đổi khá thường xuyên. Chỗ nào đánh dấu **[cần kiểm]** là chỗ tài liệu Microsoft không ghi rõ: owner làm theo tên gần nhất trên màn hình và ghi lại tên thật vào bảng ở mục 5.

## 1. Hỏi quản trị tenant trước

Gửi quản trị Microsoft 365 / Power Platform của công ty hai câu hỏi sau. **Một trong hai câu trả lời là "không" thì dừng, không dựng flow, báo lại cho người build** (khi đó phải chọn hướng khác).

| # | Câu hỏi | Vì sao cần |
| :--- | :--- | :--- |
| 1 | Chính sách DLP (Data policies) của Power Platform ở môi trường mà owner dựng flow có cho phép trigger **"When an HTTP request is received"** (connector **Request**) với tùy chọn **"Who can trigger the flow?" = "Anyone"** không? | Service gọi flow bằng URL có chữ ký, không có token Entra. Hai tùy chọn còn lại ("Any user in my tenant", "Specific users in my tenant") bắt buộc người gọi gửi token OAuth của Entra, mà ta không có App registration. Microsoft Learn ghi "Anyone" là thiết lập kiểu cũ (legacy) nhưng vẫn còn; quản trị có thể chặn trigger này trong DLP. |
| 2 | App **Workflows** (tên cũ: Power Automate) có được bật ở trạng thái **Allow** trong Teams admin center không? | Action "Post card in a chat or channel" của connector Teams cần app này được phép thì mới gửi được tin. |

Hỏi thêm (không chặn, nhưng cần biết):

- Tenant là tenant thương mại (commercial), không phải GCC/GCCH/DoD. Flow bot không dùng được ở tenant chính phủ.
- Owner có license **Power Automate Premium** (hoặc gói khác có connector Premium). Trigger HTTP và action Response là Premium.

## 2. Dựng flow

Toàn bộ flow:

```
When an HTTP request is received
└─ Condition: header X-HR-Secret đúng?
   ├─ True
   │  └─ Switch: action-target                      (mục 2.4)
   │     ├─ Case post-user                           (mục 2.4, 2.5)
   │     │  ├─ Post card in a chat or channel        (Flow bot, chat 1-1 với recipient)
   │     │  ├─ Response 200                          (chạy khi Post card thành công)
   │     │  └─ Condition: Teams báo 429?             (chạy khi Post card "has failed" / "has timed out")
   │     │     ├─ True:  Response 429 + Retry-After
   │     │     └─ False: Response 502
   │     ├─ Case post-group                          (mục 2.6)
   │     │  ├─ Post card to group                    (Flow bot, group chat có ID = recipient)
   │     │  ├─ Response 200 {"ok":true,"messageId":...}
   │     │  └─ Condition 429 / 502                   (như case post-user)
   │     ├─ Case update-group                        (mục 2.7)
   │     │  ├─ Update card in group                  (Flow bot, group chat = recipient, tin = messageId)
   │     │  ├─ Response 200
   │     │  └─ Condition 429 / 502                   (như case post-user)
   │     └─ Default: Response 400
   └─ False
      └─ Response 401
```

> **BẮT BUỘC có bước Response ở mọi nhánh.** Flow không có bước Response thì trigger trả ngay **202** cho service, trước khi gửi thẻ. Service không biết thẻ đã đi hay chưa, nên ghi thông báo đó là `Lỗi` và **không gửi lại** (để tránh một tin đến nhiều lần). Thiếu Response là mọi thông báo đều thành `Lỗi`.

### 2.0 Chuẩn bị secret

Tạo một chuỗi ngẫu nhiên làm secret (trên VPS hoặc máy có `openssl`):

```bash
openssl rand -hex 32
```

Giữ chuỗi này để dán vào bước 2.2 và vào `/etc/hr-portal.env` ở mục 3. Không gửi qua chat, email.

### 2.1 Tạo flow và trigger HTTP

1. Vào [make.powerautomate.com](https://make.powerautomate.com), chọn đúng môi trường (Environment) mà quản trị đã xác nhận ở mục 1.
2. **Create** → **Instant cloud flow** → chọn **Skip** (bỏ qua chọn trigger) hoặc chọn thẳng trigger **"When an HTTP request is received"** nếu có trong danh sách. Đặt tên flow, ví dụ `HR Portal - Notify`.
3. Bấm vào trigger **"When an HTTP request is received"** (connector **Request**). Trong phần tham số:
   - **Who can trigger the flow?**: chọn **Anyone**.
   - **Request Body JSON Schema**: dán schema dưới đây.
   - **Method** (nếu có, nằm trong phần tham số nâng cao): `POST`. **[cần kiểm]**: có bản designer không hiện ô này; để trống cũng được.

```json
{
  "type": "object",
  "properties": {
    "action": { "type": "string" },
    "target": { "type": "string" },
    "key": { "type": "string" },
    "recipient": { "type": "string" },
    "kind": { "type": "string" },
    "card": { "type": "object" },
    "messageId": { "type": "string" }
  },
  "required": ["action", "target", "key", "recipient", "kind", "card"]
}
```

Ý nghĩa các trường:

| Trường | Nội dung |
| :--- | :--- |
| `action` | `post` (gửi tin mới) hoặc `update` (thay nội dung tin đã gửi vào Nhóm Admin). |
| `target` | `user` (chat 1-1) hoặc `group` (Nhóm Admin, Nhóm dự án). `update` luôn đi với `group`. |
| `key` | Mã duy nhất của thông báo. Flow không bắt buộc dùng; có thể dùng để tự chống trùng nếu muốn. |
| `recipient` | `target = user`: email (UPN) Microsoft 365 của người nhận. `target = group`: ID group chat (dạng `19:...@thread.v2`) của Nhóm Admin (lấy từ `NOTIFY_ADMIN_CHAT_ID`) hoặc của Nhóm dự án. |
| `kind` | Loại thông báo (`CHECK_IN`, `APPROVAL`, `LOGIN_LINK`, ...). Chỉ để xem trong lịch sử chạy. |
| `card` | Adaptive Card 1.4 hoàn chỉnh: dòng `[HR PORTAL - TENOMAD]`, tiêu đề, 1-3 dòng chữ và đúng một nút `Action.OpenUrl` mở trang trên site. Riêng Tin agent (`kind = AGENT_MESSAGE`): nút mở link người gửi đưa, không có link thì không có nút. |
| `messageId` | Chỉ có khi `action = update`: ID tin Teams mà flow đã trả ở lần `post` + `group`. |

URL của trigger chỉ hiện **sau khi lưu flow lần đầu** (mục 2.8).

### 2.2 Kiểm header `X-HR-Secret`

1. Bấm **+** dưới trigger → thêm action **Condition** (nhóm **Control**).
2. Ô bên trái: chọn **Expression** (biểu tượng *fx*) và nhập:

   ```
   triggerOutputs()?['headers']?['X-HR-Secret']
   ```

3. Toán tử: **is equal to**.
4. Ô bên phải: dán secret đã tạo ở 2.0.

Lưu ý: secret nằm thẳng trong flow, nên ai được quyền sửa flow (co-owner) sẽ thấy nó. Không thêm co-owner nếu không cần.

### 2.3 Nhánh False: trả 401

Trong nhánh **False** thêm action **Response** (connector **Request**, Premium):

- **Status Code**: `401`
- **Body**: `{"error":"unauthorized"}`

Không thêm action nào khác trong nhánh này: secret sai thì không gửi gì.

### 2.4 Nhánh True: Switch và case post-user

Trong nhánh **True** thêm action **Switch** (nhóm **Control**):

- **On**: expression `concat(triggerBody()?['action'], '-', triggerBody()?['target'])`.
- Thêm ba case với **Equals** lần lượt là `post-user`, `post-group`, `update-group` (mục 2.4 tới 2.7).
- Nhánh **Default**: action **Response**, **Status Code** `400`, **Body** `{"error":"unknown action"}`.

Flow đã dựng từ trước (chưa có Switch): thêm Switch dưới Condition, rồi chuyển các bước của mục 2.4-2.5 vào case `post-user` (kéo thả action vào case, hoặc tạo lại). **[cần kiểm]** designer có cho kéo action vào case không; nếu không thì tạo lại các bước trong case, xóa bản cũ.

Trong case **post-user** thêm action **Post card in a chat or channel** (connector **Microsoft Teams**). Đăng nhập connector bằng tài khoản owner nếu được hỏi.

| Ô | Giá trị |
| :--- | :--- |
| **Post as** | **Flow bot** |
| **Post in** | **Chat with Flow bot** |
| **Recipient** | Dynamic content `recipient` của trigger (hoặc expression `triggerBody()?['recipient']`) |
| **Adaptive Card** | Expression `triggerBody()?['card']` |

- **[cần kiểm]** Ô **Adaptive Card**: có bản designer nhận object, có bản đòi chuỗi JSON. Nếu lưu flow bị báo lỗi kiểu dữ liệu, hoặc chạy thử (a) mà thẻ hiện ra trống/lỗi, đổi expression thành `string(triggerBody()?['card'])`. Ghi lại cách nào chạy được vào bảng mục 5.
- **[cần kiểm]** Ô **Recipient** có thể là ô chọn người; bấm vào ô rồi chọn nhập giá trị tùy ý (custom value) để đưa dynamic content vào.

Tắt thử lại tự động của action này:

1. Mở **Settings** của action **Post card in a chat or channel**.
2. Mục **Retry policy**: chọn **None**. **[cần kiểm]**: tên mục và vị trí có thể khác trong designer mới.

Lý do: mặc định action Premium tự thử lại tới 12 lần, giãn tới khoảng 1 giờ. Trong lúc đó flow không trả lời, service hết thời gian chờ (30 giây) và tự gửi lại, nên một thông báo có thể đến nhiều lần. Service đã có cơ chế thử lại riêng (2, 4, 8, 16 phút), flow chỉ cần báo lỗi ngay.

### 2.5 Case post-user: trả 200, 429 hoặc 502

Vẫn trong case **post-user**, ngay dưới **Post card in a chat or channel**:

**a) Response 200** (thành công)

Thêm action **Response**:

- **Status Code**: `200`
- **Body**: `{"ok":true}`

Giữ **Run after** mặc định (chạy khi bước trước **is successful**).

**b) Nhánh lỗi: Condition "Teams báo 429?"**

Thêm một action **Condition** song song với Response 200, cùng nằm ngay dưới Post card. **[cần kiểm]** Trong designer mới: di chuột vào mũi tên giữa Post card và Response 200, bấm **+** → **Add a parallel branch**. Nếu không tìm thấy, có thể đặt Condition ngay dưới Response 200 rồi sửa Run after như sau, kết quả vẫn đúng vì khi Post card thành công thì Condition bị bỏ qua, khi Post card lỗi thì Response 200 bị bỏ qua.

- Mở **Settings** của Condition → **Run after**: chọn **Post card in a chat or channel**, tích **has failed** và **has timed out**, bỏ tích **is successful**.
- Ô bên trái, chọn **Expression** (*fx*):

  ```
  outputs('Post_card_in_a_chat_or_channel')?['statusCode']
  ```

- Toán tử **is equal to**. Ô bên phải **cũng nhập bằng *fx***: `429`. Gõ thẳng `429` vào ô thì designer có thể coi là chuỗi, so với số 429 không bao giờ bằng, và mọi lỗi 429 thành 502 (đã gặp khi thử ngày 01/12).

Khi bị giới hạn tốc độ, Post card lỗi với body dạng `{"statusCode":429,"message":"Rate limit is exceeded. Try again in 16 seconds. ..."}` (đã thấy khi chạy thử ngày 01/12).

**c) Nhánh True của Condition: Response 429**

Thêm action **Response**:

- **Status Code**: `429`
- **Headers**: `Retry-After` = expression

  ```
  if(contains(string(outputs('Post_card_in_a_chat_or_channel')?['body']?['message']), 'Try again in '), first(split(last(split(string(outputs('Post_card_in_a_chat_or_channel')?['body']?['message']), 'Try again in ')), ' ')), '60')
  ```

  Lấy số giây trong câu "Try again in N seconds", không có thì `60`.
- **Body**: `{"error":"Teams rate limit"}`

Nhờ bước này service biết là bị giới hạn: tạm ngừng gọi riêng bản flow này tới hết `Retry-After`, chuyển tin sang bản flow khác, và **không tính** là một lần gửi lỗi. Thiếu bước này thì 429 thành 502, mỗi lần bị giới hạn bị tính là một lần thử, dồn nhiều có thể hết 5 lần thử và thông báo thành `Lỗi`.

**d) Nhánh False của Condition: Response 502** (gửi thẻ lỗi vì lý do khác)

Thêm action **Response**:

- **Status Code**: `502`
- **Headers**: `Content-Type` = `application/json`
- **Body**: chọn **Expression** và nhập:

  ```
  addProperty(json('{}'), 'error', coalesce(outputs('Post_card_in_a_chat_or_channel')?['body']?['error']?['message'], string(outputs('Post_card_in_a_chat_or_channel')?['body']), 'Post card failed'))
  ```

  Kết quả là body dạng `{"error":"<lỗi>"}`. Dùng expression thay cho gõ tay `{"error":"..."}` để lỗi có dấu ngoặc kép không làm hỏng JSON.

- `Post_card_in_a_chat_or_channel` là tên nội bộ của action (tên hiển thị, dấu cách thành `_`). Đổi tên action thì phải sửa theo trong cả ba expression của mục này. Expression body 502 đã chạy đúng khi thử ngày 01/12.

Khi Post card lỗi, lịch sử chạy (run history) của flow vẫn hiện **Failed** dù Response 429 hoặc 502 đã chạy. Đó là bình thường.

### 2.6 Case post-group: gửi thẻ vào Nhóm Admin

Nhóm Admin là một group chat Teams gồm các Admin. Chuẩn bị trước:

1. Tạo group chat (ví dụ tên `Nhóm Admin HR`) gồm các Admin. **Tài khoản của connection Teams ở mọi bản flow** (mục 2.9) phải là thành viên chat này, vì Flow bot chỉ đăng được vào chat mà người sở hữu connection có mặt. **[cần kiểm]** điều kiện này trên tenant.
2. Lấy ID group chat (dạng `19:...@thread.v2`): mở chat trong Teams trên trình duyệt, ID nằm trong địa chỉ trang sau `/conversations/` hoặc `/chat/` (đã mã hóa URL, `%3A` là `:`, `%40` là `@`). **[cần kiểm]** vị trí trong URL. Cách khác: trong action Post card dưới đây chọn chat từ danh sách **Group chat**, lưu, rồi xem **Code view** (Peek code) của action để thấy ID.
3. Ghi ID vào `NOTIFY_ADMIN_CHAT_ID` (mục 3). Service gửi ID này trong `recipient`, nên flow không cần ghi cứng ID.

Trong case **post-group** thêm action **Post card in a chat or channel**, đổi tên action thành **Post card to group** (menu **...** → **Rename**):

| Ô | Giá trị |
| :--- | :--- |
| **Post as** | **Flow bot** |
| **Post in** | **Group chat** |
| **Group chat** | Chọn nhập giá trị tùy ý (custom value), expression `triggerBody()?['recipient']` |
| **Adaptive Card** | Như case post-user: `triggerBody()?['card']` (hoặc `string(...)`) |

Đặt **Retry policy** của action này là **None** như mục 2.4.

Ngay dưới, làm các bước như mục 2.5, chỉ khác:

- **Response 200**: **Body** là expression

  ```
  addProperty(json('{"ok":true}'), 'messageId', string(body('Post_card_to_group')?['id']))
  ```

  Service lưu `messageId` này để cập nhật thẻ sau khi Admin quyết. **[cần kiểm]** tên trường ID tin trong output của action (`id` hay `messageId`): mở lịch sử một lần chạy thử (g), xem **Outputs** của **Post card to group**. Thiếu `messageId` thì thẻ vẫn gửi được nhưng sau khi Admin quyết, service gửi một thẻ mới thay vì sửa thẻ cũ.
- Condition 429 và các expression ở mục 2.5 b-d: thay `Post_card_in_a_chat_or_channel` bằng `Post_card_to_group`.

### 2.7 Case update-group: cập nhật thẻ sau khi Admin quyết

Sau mỗi lần Admin chọn Accept / Pending / Reject hoặc mở lại một việc trên site, service gọi flow với `action = update` để thay thẻ trong Nhóm Admin, ví dụ thành "Accepted by Ngọc at 09:12". Thẻ mới giữ nút mở việc trên site.

Trong case **update-group** thêm action **Update an adaptive card in a chat or channel** (connector **Microsoft Teams**), đổi tên thành **Update card in group**:

| Ô | Giá trị |
| :--- | :--- |
| **Post as** | **Flow bot** |
| **Post in** | **Group chat** |
| **Group chat** | Custom value, expression `triggerBody()?['recipient']` |
| **Message ID** | Expression `triggerBody()?['messageId']` |
| **Adaptive Card** | Như case post-user: `triggerBody()?['card']` (hoặc `string(...)`) |

- **[cần kiểm]** tên action và tên các ô trên designer.
- **[cần kiểm]** một bản flow có sửa được tin do bản flow khác (connection khác) gửi không. Tin đều do Flow bot gửi nên dự kiến được; chạy thử (h) với hai bản flow khác nhau để chắc chắn.

Đặt **Retry policy** là **None**, rồi làm các bước như mục 2.5 với tên `Update_card_in_group` thay cho `Post_card_in_a_chat_or_channel`. **Response 200** giữ body `{"ok":true}`.

### 2.8 Lưu và lấy URL

1. Bấm **Save**.
2. Mở lại trigger **When an HTTP request is received**, copy ô **HTTP URL** (nút copy cạnh ô). **[cần kiểm]** tên ô trên màn hình.
3. URL đúng có dạng `https://<...>.environment.api.powerplatform.com:443/powerautomate/automations/direct/workflows/<id>/triggers/manual/paths/invoke?...`. Từ cuối 2025, Microsoft chuyển URL trigger HTTP từ domain `logic.azure.com` sang `environment.api.powerplatform.com`; URL có `logic.azure.com` là dạng cũ, đã ngừng hoạt động. Nếu thấy URL dạng cũ thì lưu lại flow và copy lại; vẫn dạng cũ thì báo lại.
4. Phần sau dấu `?` chứa chữ ký (`sig`) cho phép gọi flow. Copy nguyên cả chuỗi.

### 2.9 Nhân bản flow cho đủ tốc độ

Mỗi connection Teams gửi được khoảng 25 tin mỗi 5 phút. Cần khoảng **5 bản flow** để 120 tin lúc 08:00 đi hết trong khoảng 5 phút (ít bản hơn vẫn chạy, chỉ chậm hơn: 1 bản mất khoảng 24 phút).

1. Dựng xong và chạy thử đạt bản đầu tiên (mục 4).
2. Ở danh sách **My flows**, mở menu **...** của flow → **Save As** (tạo bản sao). Đặt tên `HR Portal - Notify 2`, `3`, ... **[cần kiểm]** tên lệnh; bản sao thường ở trạng thái tắt, bật lên (**Turn on**).
3. Trong bản sao, mở từng action Teams (**Post card in a chat or channel**, **Post card to group**, **Update card in group**) → đổi connection (menu **...** của action hoặc mục **Connections** **[cần kiểm]**) sang **một connection Microsoft Teams mới**. Mỗi bản flow một connection riêng, không dùng chung.
   - Nên đăng nhập connection mới bằng **tài khoản khác** (ví dụ tài khoản dịch vụ hoặc của người khác trong công ty có Teams). Tin vẫn hiện là từ **Workflows**, người nhận không thấy khác biệt.
   - **[cần kiểm]** Chưa rõ giới hạn 25 tin tính theo connection hay theo tài khoản. Nếu tạo thêm connection bằng chính tài khoản owner, bài thử (f) ở mục 4 sẽ cho biết có tăng được tốc độ không.
4. Giữ nguyên secret ở bước Condition: mọi bản dùng **cùng một secret**.
5. Lưu, copy URL của từng bản (mục 2.8). Mỗi bản có URL khác nhau.
6. Tài khoản của connection mới phải là thành viên group chat Nhóm Admin (mục 2.6).
7. Sửa flow sau này (đổi secret, sửa bước) thì sửa **tất cả** các bản.

### 2.10 Giới hạn đồng thời của trigger

Service gọi tối đa **5 request cùng lúc** (cộng mọi bản flow), chia vòng tròn cho các bản đang không bị tạm dừng, và chờ mỗi request tối đa **30 giây**. Vì vậy:

- **Để mặc định** phần **Concurrency control** trong **Settings** của trigger **When an HTTP request is received** (tắt, flow chạy song song không giới hạn). **[cần kiểm]** tên mục trên designer mới.
- Nếu bật thì đặt **Degree of parallelism** ít nhất là **5**. Đặt thấp hơn thì các lần gọi dư phải xếp hàng trong Power Automate; xếp quá 30 giây là service tính hết giờ và gửi lại sau, tin có thể đến hai lần.
- Giới hạn đồng thời không giúp né giới hạn 25 tin mỗi 5 phút của Teams: muốn nhanh hơn thì thêm bản flow (mục 2.9).

### 2.11 Nhóm dự án

Agent AI của nhân viên gửi được tin vào group chat của một dự án logwork (ADR 0018). Tin đi qua case `post-group` có sẵn, **không phải sửa flow**. Với mỗi nhóm:

1. Thêm **tài khoản của connection Teams ở mọi bản flow** (mục 2.9) vào group chat. Service chia tin vòng tròn cho các bản, nên thiếu tài khoản của một bản thì tin lúc gửi được lúc lỗi. **[cần kiểm]** điều kiện này trên tenant.
2. Mở group chat trong Teams trên trình duyệt và copy địa chỉ trang, hoặc lấy ID như bước 2 của mục 2.6.
3. Admin hoặc CEO vào trang **Logwork projects** (`/admin/du-an-logwork`), sửa dự án, dán địa chỉ hoặc ID vào ô **Teams group chat**. Dự án phải có mã thì agent mới gửi được. Channel, chat 1-1 và Nhóm Admin bị từ chối.
4. Chạy thử (g) ở mục 4 với `CHAT_ID` là ID nhóm này, **qua từng bản flow**.

## 3. Lưu URL và secret

**URL của trigger là bí mật.** Ai có URL và secret là gửi được tin Teams tới bất kỳ ai trong công ty dưới danh nghĩa Flow bot của owner.

Chỉ lưu ở **một chỗ**: file `/etc/hr-portal.env` trên VPS (quyền `600`, như các biến khác trong [deploy.md](deploy.md)):

```bash
NOTIFY_FLOW_URLS=https://...bản 1...&sig=...,https://...bản 2...&sig=...
NOTIFY_FLOW_SECRET=<chuỗi ở mục 2.0>
NOTIFY_ADMIN_CHAT_ID=19:...@thread.v2
```

`NOTIFY_FLOW_URLS` là URL của các bản flow, cách nhau bằng dấu phẩy, không có dấu cách. `NOTIFY_ADMIN_CHAT_ID` là ID group chat Nhóm Admin (mục 2.6); không phải bí mật, nhưng sai ID thì mọi thẻ cần Admin quyết đều lỗi.

- Không commit, không dán vào chat, email, ticket, log. Gửi bảng kết quả (mục 5) thì **không** kèm URL và secret.
- Bị lộ: đổi secret ở Condition (mục 2.2) và trong `/etc/hr-portal.env`, rồi khởi động lại service. Nếu lộ URL, tạo lại URL bằng cách tạo lại trigger (xóa trigger, thêm lại, lưu). **[cần kiểm]** Microsoft có hướng dẫn "Regenerate the SAS key used in HTTP trigger flows", owner xem cách đó có làm được trên tenant không.

## 4. Chạy thử

Chạy trên VPS (bash). Trên Windows dùng WSL hoặc Git Bash.

Nạp URL và secret vào biến của phiên shell, không để lại trong lịch sử lệnh (`read -s` không hiện chữ khi dán):

```bash
read -rs FLOW_URL      # dán URL rồi Enter
read -rs FLOW_SECRET   # dán secret rồi Enter
OWNER=owner@congty.com # email Microsoft 365 của owner, sửa lại
```

Hàm gửi thử, in mã trả về và thời gian flow trả lời:

```bash
send() {  # send <recipient> <secret> <tiêu đề>
  local now; now=$(date +%H:%M:%S)
  echo "Gửi lúc $now"
  curl -sS -X POST "$FLOW_URL" \
    -H 'Content-Type: application/json' \
    -H "X-HR-Secret: $2" \
    -w '\nHTTP %{http_code}, flow trả lời sau %{time_total}s\n' \
    --data @- <<EOF
{
  "action": "post",
  "target": "user",
  "key": "test-$(date +%s)",
  "recipient": "$1",
  "kind": "TEST",
  "card": {
    "type": "AdaptiveCard",
    "\$schema": "http://adaptivecards.io/schemas/adaptive-card.json",
    "version": "1.4",
    "body": [
      { "type": "TextBlock", "text": "[HR PORTAL - TENOMAD]", "weight": "Bolder", "size": "Medium", "wrap": true },
      { "type": "TextBlock", "text": "$3", "weight": "Bolder", "wrap": true },
      { "type": "TextBlock", "text": "Thẻ thử gửi lúc $now.", "wrap": true }
    ],
    "actions": [
      { "type": "Action.OpenUrl", "title": "Mở trang chấm công", "url": "https://example.com/" }
    ]
  }
}
EOF
}
```

Thẻ trên có cùng dạng với thẻ service sẽ gửi (`apps/api/src/notify/notification-card.ts`): dòng `[HR PORTAL - TENOMAD]`, tiêu đề, một dòng chữ, đúng một nút `Action.OpenUrl`.

### (a) Thẻ tới tài khoản owner

```bash
send "$OWNER" "$FLOW_SECRET" "Thử (a)"
```

Mong đợi:

- In ra `HTTP 200`, body `{"ok":true}`.
- Trong Teams của owner, chat với **Workflows** (Flow bot) có thẻ "HR Portal: Thử (a)" và nút "Mở trang chấm công"; bấm nút mở `https://example.com/`.

### (b) Recipient không tồn tại

```bash
send "khong-ton-tai-$(date +%s)@congty.com" "$FLOW_SECRET" "Thử (b)"
```

(Đổi `congty.com` thành domain thật của công ty.)

Mong đợi: `HTTP 502`, body dạng `{"error":"..."}`. Ghi lại nội dung `error` vào bảng. Nếu ra `200` thì flow nhận là đã gửi dù người nhận không có: báo lại. Nếu ra `502` mà không có body JSON thì kiểm lại Response 502 (mục 2.5 b).

### (c) Sai secret

```bash
send "$OWNER" "sai-secret" "Thử (c)"
```

Mong đợi: `HTTP 401`, và **không** có tin nào đến Teams.

Ra `202` ở bất kỳ lệnh nào: flow thiếu bước Response ở nhánh tương ứng, xem lại mục 2.

### (d) Độ trễ

Chạy lại (a) 3 lần, cách nhau khoảng 1 phút. Mỗi lần ghi:

- giờ gửi (dòng `Gửi lúc ...`),
- thời gian flow trả lời (`flow trả lời sau ...s`),
- giờ tin xuất hiện trong Teams (giờ trên tin nhắn, hoặc tự xem đồng hồ).

Service chờ flow tối đa **30 giây** mỗi lần gọi. "Flow trả lời sau" vượt 30 giây thì báo lại.

### (e) Tùy chọn: gửi dồn

Lúc 08:00 service gửi khoảng 120 thông báo cùng lúc. Tài liệu connector Teams ghi giới hạn các thao tác Flow bot là **25 lần mỗi 300 giây cho mỗi connection**, nên cần biết flow phản ứng thế nào khi vượt. Lệnh dưới gửi 30 thẻ liên tiếp tới chính owner (owner sẽ nhận tới 30 tin):

```bash
for i in $(seq 1 30); do send "$OWNER" "$FLOW_SECRET" "Dồn $i" | grep '^HTTP'; done
```

Mong đợi (sau khi có bước 429 ở mục 2.5): khoảng 23-25 lệnh đầu ra `200`, các lệnh sau ra `429` (không phải 502). Xem header `Retry-After` bằng cách thêm `-D -` vào lệnh `curl` trong hàm `send`. Ghi lại số lệnh 200, số lệnh 429, và số tin đến Teams.

Kết quả ngày 01/12 trên bản flow đầu: chưa có bước 429 thì 23 lệnh 200, 7 lệnh 502 với lỗi `Rate limit is exceeded. Try again in 16 seconds`; sau khi có bước 429 thì 25 lệnh 200, lệnh thứ 26 và 27 ra `429` với `Retry-After: 242` và `240`, body `{"error":"Teams rate limit"}`. Giới hạn là 25 tin trong cửa sổ trượt 5 phút.

### (f) Hai bản flow có giới hạn riêng không

Làm sau khi có bản thứ hai (mục 2.9), và **chờ 5 phút** sau bài (e) để giới hạn của bản 1 hết. Nạp URL bản 2 vào `FLOW_URL2` (`read -rs FLOW_URL2`), rồi gửi 20 tin qua bản 1 và 20 tin qua bản 2:

```bash
for i in $(seq 1 20); do send "$OWNER" "$FLOW_SECRET" "Bản 1 - $i" | grep '^HTTP'; done
FLOW_URL1=$FLOW_URL; FLOW_URL=$FLOW_URL2
for i in $(seq 1 20); do send "$OWNER" "$FLOW_SECRET" "Bản 2 - $i" | grep '^HTTP'; done
FLOW_URL=$FLOW_URL1
```

Mong đợi: cả 40 lệnh ra `200`. Nếu bản 2 ra `429` sớm (trước khoảng 25 tin cộng dồn của cả hai) thì giới hạn tính chung, nhân bản flow không tăng tốc độ: báo lại.

### (g) Thẻ vào Nhóm Admin

Làm sau khi có case post-group (mục 2.6). Nạp ID group chat: `CHAT_ID='19:...@thread.v2'`. Hàm `group` gửi một thẻ (`post`) hoặc thay thẻ đã gửi (`update`):

```bash
group() {  # group <post|update> <dòng chữ> [messageId]
  local mid=""; [ -n "$3" ] && mid=", \"messageId\": \"$3\""
  curl -sS -X POST "$FLOW_URL" \
    -H 'Content-Type: application/json' \
    -H "X-HR-Secret: $FLOW_SECRET" \
    -w '\nHTTP %{http_code}\n' \
    --data @- <<EOF
{
  "action": "$1", "target": "group", "key": "test-group", "recipient": "$CHAT_ID", "kind": "TEST"$mid,
  "card": {
    "type": "AdaptiveCard", "\$schema": "http://adaptivecards.io/schemas/adaptive-card.json", "version": "1.4",
    "body": [
      { "type": "TextBlock", "text": "[HR PORTAL - TENOMAD]", "weight": "Bolder", "size": "Medium", "wrap": true },
      { "type": "TextBlock", "text": "Approval request", "weight": "Bolder", "wrap": true },
      { "type": "TextBlock", "text": "$2", "wrap": true }
    ],
    "actions": [{ "type": "Action.OpenUrl", "title": "View request", "url": "https://example.com/" }]
  }
}
EOF
}
group post "A new request is waiting for an Admin decision."
```

Mong đợi: `HTTP 200`, body `{"ok":true,"messageId":"..."}` với `messageId` khác rỗng; thẻ hiện trong Nhóm Admin. Body thiếu `messageId` thì xem lại Response 200 ở mục 2.6.

Trước khi mở tính năng gửi Tin agent, chạy lại bước này với một group chat **khác** Nhóm Admin (mục 2.11).

### (h) Cập nhật thẻ trong Nhóm Admin

Dùng `messageId` vừa nhận ở (g):

```bash
group update "Accepted by Ngọc at 09:12" '<messageId ở (g)>'
```

Mong đợi: `HTTP 200`; thẻ ở (g) đổi dòng chữ thành "Accepted by Ngọc at 09:12" ngay tại chỗ, không có tin mới. Nếu đã có bản flow thứ hai: chạy lại lệnh qua URL bản 2 (`FLOW_URL=$FLOW_URL2`) với cùng `messageId` để chắc bản khác sửa được tin của bản 1.

Xong thì đóng shell (hoặc `unset FLOW_URL FLOW_SECRET`).

## 5. Bảng kết quả gửi lại

Điền rồi gửi lại cho người build. **Không** kèm URL và secret.

| Mục | Kết quả |
| :--- | :--- |
| Câu hỏi 1 (DLP cho trigger HTTP "Anyone") | Được / Bị chặn |
| Câu hỏi 2 (app Workflows trong Teams) | Được / Bị chặn |
| Domain của URL trigger | `...environment.api.powerplatform.com` / khác: ... |
| Ô Adaptive Card dùng expression nào | `triggerBody()?['card']` / `string(triggerBody()?['card'])` |
| Retry policy của Post card đã đặt None | Có / Không tìm thấy |
| Số bản flow đã dựng (mục 2.9) | ... |
| Tên màn hình, tên ô khác với tài liệu | ... |

| Lệnh | Mã HTTP | Body | Tin đến Teams? | Ghi chú |
| :--- | :--- | :--- | :--- | :--- |
| (a) Thẻ tới owner | | | | Nút mở đúng link? |
| (b) Recipient không tồn tại | | | | Nội dung `error` |
| (c) Sai secret | | | | |
| (e) Gửi dồn 30 thẻ | Số lệnh 200: ... / 429: ... / mã khác: ... | | Số tin đến: ... | `Retry-After` = ... |
| (f) 20 tin mỗi bản, 2 bản | Bản 1: ... lệnh 200 / Bản 2: ... lệnh 200 | | | Connection bản 2 dùng tài khoản nào |
| (g) Thẻ vào Nhóm Admin | | Có `messageId`? | | Trường ID trong output của Post card to group |
| (h) Cập nhật thẻ | | | Thẻ đổi tại chỗ? | Bản 2 sửa được tin của bản 1? |

| Lần đo (d) | Giờ gửi | Flow trả lời sau (giây) | Giờ tin đến |
| :--- | :--- | :--- | :--- |
| 1 | | | |
| 2 | | | |
| 3 | | | |

## 6. Mã trả về mà service hiểu

| Mã | Ý nghĩa | Service làm gì |
| :--- | :--- | :--- |
| **200** | Teams đã nhận thẻ (hoặc đã cập nhật thẻ) | Ghi `Đã gửi`; thẻ Nhóm Admin thì lưu `messageId` trong body để cập nhật sau |
| **202** | Flow thiếu bước Response, không biết thẻ đã đi chưa | Ghi `Lỗi` ngay, **không gửi lại** |
| **401** | Sai secret | Lỗi, thử lại theo lịch (sai secret thì cả 5 lần đều lỗi: sửa `NOTIFY_FLOW_SECRET`) |
| **429** | Teams hoặc Power Automate giới hạn tốc độ | Tạm dừng gọi **bản flow đó** tới mốc `Retry-After` (không có header thì 60 giây), gửi tin qua bản khác, không tính là một lần thử |
| **502** | Gửi thẻ vào Teams lỗi | Thử lại sau 2, 4, 8, 16 phút; hết 5 lần thì `Lỗi` |
| Mã khác, timeout 30 giây, lỗi mạng | | Thử lại như 502 |

Thông báo `Lỗi` hoặc `Chờ gửi` quá 15 phút hiện ở mục "Thông báo gửi lỗi" trong báo cáo ngày của Admin.

Service đã kiểm các mã này bằng test với máy chủ HTTP giả (`apps/api/src/notify/`, `apps/api/tests/uat/uat-17-magic-link.test.ts`): 200 ghi `Đã gửi`; flow chết thì thử đủ 5 lần ở các mốc 2, 4, 8, 16 phút rồi `Lỗi` và lên báo cáo ngày Admin; khởi động lại service vẫn gửi tiếp dòng `Chờ gửi`.

## 7. Kết quả chạy thử thật

Tổng hợp từ bảng mục 5 do owner gửi lại. Ô "Chưa có" là chưa nhận kết quả; điền khi có rồi cập nhật cấu hình nếu cần.

| Mục | Kết quả |
| :--- | :--- |
| DLP cho trigger HTTP "Anyone", app Workflows trong Teams | Chưa có (flow đã chạy được ngày 01/12 nên không bị chặn ở môi trường thử; chưa có xác nhận bằng văn bản của quản trị tenant) |
| (a) thẻ tới owner, (b) recipient không tồn tại, (c) sai secret | Chưa có |
| (d) độ trễ: flow trả lời sau / tin đến Teams sau | Chưa có |
| (e) gửi dồn 30 thẻ, một bản flow | 01/12: chưa có bước 429 thì 23 lệnh `200`, 7 lệnh `502` (`Rate limit is exceeded. Try again in 16 seconds`); có bước 429 thì 25 lệnh `200`, lệnh 26 và 27 ra `429` với `Retry-After` 242 và 240 giây. Giới hạn: **25 tin trong cửa sổ trượt 5 phút mỗi connection** |
| (f) hai bản flow có giới hạn riêng không | Chưa có. Chưa có kết quả này thì chưa biết thêm bản flow có tăng tốc độ không |
| Số bản flow đã dựng (`NOTIFY_FLOW_URLS`) | Chưa có. Cần khoảng 5 bản để ~120 thông báo lúc 08:00 đi hết trong ~5 phút; 1 bản mất ~24 phút |
| Concurrency control của trigger (mục 2.10) | Chưa có |
| Tên màn hình, tên ô khác tài liệu (các chỗ **[cần kiểm]**) | Chưa có |

Hành vi khi bị giới hạn tốc độ (theo (e) và code): flow trả `429` kèm `Retry-After`, service ngừng gọi riêng bản đó tới hết thời gian chờ, gửi tin qua bản khác ngay trong lượt, không tính là một lần thử. Mọi bản đều bị tạm dừng thì lượt gửi dừng, các tin còn `Chờ gửi` và đi tiếp khi một bản hết tạm dừng.
