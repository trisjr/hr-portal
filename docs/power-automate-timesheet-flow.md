# Dựng List và flow Power Automate cho Bảng giờ

Tài liệu cho owner. Mỗi đêm lúc 23:00, HR Portal chép **Bảng giờ** (giờ 4 mốc và Giờ làm của từng người, từng ngày làm việc) sang một SharePoint List tên `HR_Timesheet` để HR xem (ADR 0008). HR Portal không có App registration trong Entra ID, nên việc ghi List đi qua một flow Power Automate có trigger HTTP, giống flow thông báo Teams ([power-automate-flow.md](power-automate-flow.md)):

1. Service gọi `POST` tới URL của flow, kèm header `X-HR-Secret` và body JSON `{ rows: [...] }`, mỗi lần tối đa 100 dòng.
2. Flow kiểm secret, rồi với từng dòng: tìm item trên List có Title bằng `key` của dòng; có thì sửa, chưa có thì tạo. Gửi lại cùng một dòng nhiều lần không sinh dòng trùng.
3. Flow trả **200** khi mọi dòng đã ghi, **401** khi sai secret, **502** khi có dòng ghi lỗi.

Những điều cần biết trước:

- List chỉ để xem. HR Portal là nguồn: sửa tay trên List sẽ bị ghi đè ở lần dòng đó đổi. HR Portal **không bao giờ xóa** dòng trên List; dòng thừa (người thôi phải chấm công, đổi ngày vào làm) thì HR xóa tay.
- Mỗi đêm service tính lại các dòng từ ngày đầu tháng trước tới hôm nay và chỉ gửi những dòng đã đổi kể từ lần gửi thành công trước. Lần chạy đầu gửi cả cửa sổ (khoảng 1.000 dòng, nhiều lô).
- Lô nào lỗi thì đêm sau service tự gửi lại; đêm có lỗi thì Nhóm Admin nhận một cảnh báo ghi số dòng chưa đẩy được.
- Site và List đích chỉ nằm trong flow. Chuyển List sang chỗ khác thì sửa flow, không cần deploy lại service.
- List và flow dựng trước khi có cột **Notes** (ADR 0009) thì làm thêm mục 7 để bật cột này. Service gửi trường `notes` ngay sau khi deploy; flow chưa sửa thì chỉ bỏ qua trường đó, không lỗi.
- Chưa đặt `TIMESHEET_FLOW_URL` thì job 23:00 chỉ ghi log "Sync Bảng giờ đang tắt", kể cả ở production. Vì vậy service deploy được trước khi dựng xong List và flow.

Tenant đã cho phép trigger HTTP "Anyone" và owner đã có license Premium cho flow thông báo, nên không cần xin quản trị tenant gì thêm. Chỉ cần quyền **Edit** trên List mới cho tài khoản đứng tên connection SharePoint của flow (mục 2.3).

> Tên nút và tên màn hình dưới đây lấy theo tài liệu Microsoft Learn và giao diện mới (2025-2026). Chỗ đánh dấu **[cần kiểm]** là chỗ tài liệu Microsoft không ghi rõ: làm theo tên gần nhất trên màn hình và ghi lại tên thật vào bảng ở mục 5.

## 1. Dựng List `HR_Timesheet`

### 1.1 Tạo List

1. Mở site SharePoint mà HR đang dùng (site có sổ nghỉ phép/WFH là hợp lý nhất), ở trang **Home** của site hoặc ⚙ → **Site contents**. Đừng mở một thư viện tài liệu (như "Documents"): nút **Add New** trong thư viện chỉ tạo file và folder, không có **List**.
2. Ở thanh lệnh trên cùng của trang Home hoặc Site contents: **+ New** → **List** → **Blank list**. Tên: `HR_Timesheet`. Bỏ tích "Show in site navigation" nếu không muốn hiện ở menu.

   Không thấy **List** trong menu **+ New**: tài khoản cần quyền Edit trở lên trên site. Cách khác: mở app **Microsoft Lists** → **+ New list** → **Blank list**, ô **Save to** chọn site HR.

### 1.2 Tạo cột

Tên cột dưới đây là tên flow dùng ở mục 2.6. Đặt đúng chữ hoa, chữ thường và dấu cách.

| Cột | Loại | Thiết lập |
| :--- | :--- | :--- |
| **Title** | (cột có sẵn) | Giữ nguyên tên. Chứa khóa dòng `ATT-YYYYMMDD-<PersonnelID>`. **More options** → bật **Enforce unique values** (SharePoint sẽ hỏi tạo index cho cột, chọn đồng ý). Ẩn khỏi view ở mục 1.3 |
| **Date** | Date and time | **Include time**: tắt (Date only). Bắt buộc có giá trị |
| **Employee ID** | Single line of text | Mã nhân viên trong HR Portal (`TNM…`) |
| **Employee Name** | Single line of text | Họ tên đầy đủ |
| **Morning In** | Single line of text | Giờ In sáng `HH:mm` giờ Việt Nam; trống khi không có mốc |
| **Morning Out** | Single line of text | Giờ Out sáng, như trên |
| **Afternoon In** | Single line of text | Giờ In chiều, như trên |
| **Afternoon Out** | Single line of text | Giờ Out chiều, như trên |
| **Worked Hours** | Number | **Number of decimal places**: 2. Giờ làm dạng số thập phân (8 giờ 25 phút là `8.42`) |
| **Notes** | Multiple lines of text | **Type of text**: Plain text. Ghi chú mốc và lý do đơn ân hạn trong ngày, mỗi mục một dòng; trống khi không có |

Vì sao giờ là cột chữ chứ không phải cột ngày giờ: cột ngày giờ của SharePoint đổi theo múi giờ của site và của người xem, giờ dễ bị lệch. Chữ `HH:mm` luôn hiện đúng giờ Việt Nam mà HR Portal tính.

### 1.3 View và index

1. Mở view **All Items** → **Edit current view** (hoặc menu cột → **Show/hide columns**): bỏ tích **Title**, sắp theo **Date** giảm dần. Thêm view khác (lọc theo tháng, theo người) tùy HR.
2. **List settings** → **Indexed columns** → **Create a new index** → chọn **Date**. **[cần kiểm]** tên mục trên màn hình.

Index cột **Date** phải có **trước khi List vượt 5.000 dòng** (khoảng sau một năm). Quá 5.000 dòng mà cột lọc chưa có index thì view lọc theo Date báo lỗi vượt ngưỡng (list view threshold), và lúc đó SharePoint có thể không cho tạo index nữa. Title đã có index từ bước bật **Enforce unique values**, nhờ vậy bước tìm theo Title của flow không vướng ngưỡng này.

### 1.4 Quyền

- Tài khoản đứng tên connection SharePoint của flow cần quyền **Edit** trên List. Nên dùng **tài khoản dịch vụ** (không phải tài khoản cá nhân), để người đó nghỉ việc hay đổi mật khẩu không làm flow ngừng.
- HR và Admin chỉ cần quyền **Read** để xem. Ai có quyền Edit vẫn sửa được dòng, nhưng sửa tay sẽ bị ghi đè.

## 2. Dựng flow `HR Portal - Timesheet`

Toàn bộ flow:

```
When an HTTP request is received
└─ Condition: header X-HR-Secret đúng?
   ├─ True
   │  ├─ Scope "Ghi dòng"
   │  │  └─ Apply to each: rows
   │  │     ├─ Get items (Title = key, lấy 1 item)
   │  │     └─ Condition: đã có item?
   │  │        ├─ True:  Update item
   │  │        └─ False: Create item
   │  ├─ Response 200          (chạy khi Scope thành công)
   │  └─ Response 502          (chạy khi Scope lỗi hoặc quá giờ)
   └─ False
      └─ Response 401
```

> **BẮT BUỘC có bước Response ở mọi nhánh.** Flow không có Response thì trigger trả ngay **202**; service chỉ coi **200** là thành công, nên 202 bị tính là lô lỗi và mọi đêm đều có cảnh báo.

### 2.0 Chuẩn bị secret

Tạo một secret **riêng** cho flow này, khác `NOTIFY_FLOW_SECRET` của flow thông báo, để lộ secret của flow này không mở được flow kia và ngược lại:

```bash
openssl rand -hex 32
```

Giữ chuỗi này để dán vào bước 2.2 và vào biến môi trường ở mục 3. Không gửi qua chat, email.

### 2.1 Tạo flow và trigger HTTP

1. Vào [make.powerautomate.com](https://make.powerautomate.com), chọn đúng môi trường (Environment) của flow thông báo.
2. **Create** → **Instant cloud flow** → trigger **"When an HTTP request is received"**. Tên flow: `HR Portal - Timesheet`.
3. Trong tham số của trigger:
   - **Who can trigger the flow?**: **Anyone**.
   - **Request Body JSON Schema**: dán schema dưới đây.

```json
{
  "type": "object",
  "properties": {
    "rows": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "key": { "type": "string" },
          "date": { "type": "string" },
          "employeeId": { "type": "string" },
          "employeeName": { "type": "string" },
          "morningIn": { "type": ["string", "null"] },
          "morningOut": { "type": ["string", "null"] },
          "afternoonIn": { "type": ["string", "null"] },
          "afternoonOut": { "type": ["string", "null"] },
          "workedHours": { "type": "number" },
          "notes": { "type": ["string", "null"] }
        }
      }
    }
  },
  "required": ["rows"]
}
```

Ý nghĩa các trường của mỗi dòng:

| Trường | Nội dung | Cột trên List |
| :--- | :--- | :--- |
| `key` | Mã bản ghi chấm công `ATT-YYYYMMDD-<PersonnelID>`, khóa của dòng | Title |
| `date` | Ngày `YYYY-MM-DD` | Date |
| `employeeId` | Mã nhân viên `TNM…` | Employee ID |
| `employeeName` | Họ tên | Employee Name |
| `morningIn`, `morningOut`, `afternoonIn`, `afternoonOut` | Giờ `HH:mm` giờ Việt Nam, `null` khi không có mốc | Morning In, Morning Out, Afternoon In, Afternoon Out |
| `workedHours` | Giờ làm, số thập phân 2 chữ số (`8.42`) | Worked Hours |
| `notes` | Ghi chú mốc của từng mốc và lý do đơn ân hạn của ca (ở dòng In của ca đó, bất kể đơn đã duyệt, từ chối hay đang chờ), mỗi mục một dòng theo thứ tự In sáng, Out sáng, In chiều, Out chiều, dạng `<Mốc> HH:mm: <nội dung>` (ví dụ `Out chiều 15:00: đi khám bệnh`). `null` khi không có mục nào | Notes |

### 2.2 Kiểm header `X-HR-Secret`, nhánh False trả 401

1. Dưới trigger thêm action **Condition**. Ô trái: **Expression** `triggerOutputs()?['headers']?['X-HR-Secret']`; toán tử **is equal to**; ô phải: secret ở 2.0.
2. Nhánh **False**: action **Response**, **Status Code** `401`, **Body** `{"error":"unauthorized"}`. Không thêm gì khác: sai secret thì không ghi gì.

### 2.3 Nhánh True: Scope và Apply to each

1. Trong nhánh **True** thêm action **Scope** (nhóm **Control**), đổi tên thành `Ghi dòng`.
2. Trong Scope thêm **Apply to each**, ô **Select an output from previous steps**: expression `triggerBody()?['rows']`.
3. **Settings** của Apply to each → **Concurrency control**: bật, **Degree of parallelism** `20`. **[cần kiểm]** tên mục. Lý do: chạy lần lượt 100 dòng, mỗi dòng hai lần gọi SharePoint, có thể quá 2 phút; service chờ mỗi lô tối đa **2 phút** rồi tính là lỗi. Các dòng trong một lô có `key` khác nhau nên chạy song song không đụng nhau.

Lần đầu thêm action SharePoint, Power Automate hỏi tạo connection: đăng nhập bằng tài khoản dịch vụ có quyền Edit trên List (mục 1.4).

### 2.4 Tìm item theo Title

Trong Apply to each thêm action **Get items** (connector **SharePoint**):

| Ô | Giá trị |
| :--- | :--- |
| **Site Address** | Site chứa `HR_Timesheet` |
| **List Name** | `HR_Timesheet` |
| **Filter Query** | `Title eq '@{items('Apply_to_each')?['key']}'` |
| **Top Count** | `1` |

`Apply_to_each` là tên nội bộ của action Apply to each (tên hiển thị, dấu cách thành `_`). Đổi tên action thì sửa theo trong mọi expression của mục 2.4-2.6. Khóa chỉ gồm chữ, số và `-` nên không cần thoát dấu `'`.

### 2.5 Có item thì sửa, chưa có thì tạo

Dưới Get items thêm **Condition**:

- Ô trái, **Expression**: `length(outputs('Get_items')?['body/value'])`
- Toán tử **is greater than**, ô phải nhập bằng **Expression**: `0` (gõ thẳng `0` thì designer có thể coi là chuỗi).

Nhánh **True**: action **Update item** (SharePoint), **Site Address** và **List Name** như 2.4, **Id**: expression `first(outputs('Get_items')?['body/value'])?['ID']`, các cột điền như bảng ở 2.6.

Nhánh **False**: action **Create item** (SharePoint), **Site Address** và **List Name** như 2.4, các cột điền như bảng ở 2.6.

### 2.6 Giá trị các cột (Update item và Create item)

| Cột | Expression |
| :--- | :--- |
| **Title** | `items('Apply_to_each')?['key']` |
| **Date** | `items('Apply_to_each')?['date']` |
| **Employee ID** | `items('Apply_to_each')?['employeeId']` |
| **Employee Name** | `items('Apply_to_each')?['employeeName']` |
| **Morning In** | `items('Apply_to_each')?['morningIn']` |
| **Morning Out** | `items('Apply_to_each')?['morningOut']` |
| **Afternoon In** | `items('Apply_to_each')?['afternoonIn']` |
| **Afternoon Out** | `items('Apply_to_each')?['afternoonOut']` |
| **Worked Hours** | `items('Apply_to_each')?['workedHours']` |
| **Notes** | `items('Apply_to_each')?['notes']` |

- Giờ là `null` thì ô phải thành trống, kể cả khi trước đó có giá trị (ví dụ Chấm hộ xóa một mốc). **[cần kiểm]** bằng bài thử (b) ở mục 4: nếu ô cũ vẫn giữ giá trị, đổi expression thành `coalesce(items('Apply_to_each')?['morningIn'], '')` cho cả bốn cột giờ và cột **Notes**.
- **[cần kiểm]** cột **Date** hiện đúng ngày gửi lên, không lùi một ngày do múi giờ của site (bài thử (a)). Lệch thì báo lại.

### 2.7 Trả 200 hoặc 502

Trong nhánh **True** của Condition kiểm secret, **ngay dưới Scope `Ghi dòng`** (ngoài Scope):

**a) Response 200**: **Status Code** `200`, **Body** `{"ok":true}`. Giữ **Run after** mặc định (Scope **is successful**).

**b) Response 502**: thêm song song với Response 200 (**Add a parallel branch**), hoặc ngay dưới Response 200. **Settings** → **Run after**: chọn Scope `Ghi dòng`, tích **has failed** và **has timed out**, bỏ **is successful** (nếu đặt dưới Response 200 thì cũng chọn theo Scope chứ không theo Response 200). **[cần kiểm]** vị trí trên designer mới.

- **Status Code**: `502`
- **Body**: `{"error":"some rows failed"}`

Một dòng lỗi không làm dừng các dòng khác: Apply to each vẫn chạy hết rồi mới báo lỗi, Scope lỗi, flow trả 502. Service coi **cả lô** là lỗi và gửi lại cả lô vào đêm sau; dòng nào đã ghi rồi thì chỉ bị ghi lại cùng nội dung.

### 2.8 Lưu và lấy URL

1. **Save**, mở lại trigger, copy **HTTP URL**. URL đúng có domain `environment.api.powerplatform.com` như flow thông báo.
2. Copy nguyên cả chuỗi, kể cả phần chữ ký `sig` sau dấu `?`.

## 3. Lưu URL và secret

**URL và secret là bí mật**: ai có cả hai là ghi được dòng tùy ý vào List.

Đặt ở biến môi trường của service (file `/etc/hr-portal.env` trên VPS theo [deploy.md](deploy.md), hoặc mục Environment của app trên Dokploy), rồi khởi động lại service:

```bash
TIMESHEET_FLOW_URL=https://...&sig=...
TIMESHEET_FLOW_SECRET=<chuỗi ở mục 2.0>
```

- `TIMESHEET_FLOW_URL` phải là https. Đặt URL mà thiếu `TIMESHEET_FLOW_SECRET` thì service từ chối khởi động và in tên biến thiếu.
- Muốn tắt sync: xóa `TIMESHEET_FLOW_URL` rồi khởi động lại. Job 23:00 chỉ ghi log, không báo Admin.
- Service che URL và secret thành `***` trong log và cảnh báo, nhưng vẫn không dán chúng vào chat, email, ticket.
- Bị lộ: đổi secret ở Condition (mục 2.2) và trong biến môi trường; lộ URL thì tạo lại trigger để có URL mới.

## 4. Chạy thử

Chạy trên VPS (bash). Nạp URL và secret không để lại trong lịch sử lệnh:

```bash
read -rs FLOW_URL      # dán URL rồi Enter
read -rs FLOW_SECRET   # dán secret rồi Enter
```

Hàm gửi một dòng thử (người `TNM999` không có thật, xóa dòng này trên List sau khi thử xong):

```bash
row() {  # row <secret> <date YYYY-MM-DD> <morningIn hoặc null> <workedHours>
  local mi=null; [ "$3" != null ] && mi="\"$3\""
  curl -sS -X POST "$FLOW_URL" \
    -H 'Content-Type: application/json' \
    -H "X-HR-Secret: $1" \
    -w '\nHTTP %{http_code}, flow trả lời sau %{time_total}s\n' \
    --data @- <<EOF
{ "rows": [ {
  "key": "ATT-$(echo "$2" | tr -d -)-TNM999", "date": "$2",
  "employeeId": "TNM999", "employeeName": "Dòng thử",
  "morningIn": $mi, "morningOut": "12:00", "afternoonIn": "13:30", "afternoonOut": "17:30",
  "workedHours": $4
} ] }
EOF
}
```

**(a) Tạo dòng mới**

```bash
row "$FLOW_SECRET" 2026-12-07 08:10 7.83
```

Mong đợi: `HTTP 200`. List có một dòng Date 07/12/2026 (đúng ngày, không lùi), Employee ID `TNM999`, Morning In `08:10`, Worked Hours `7.83`.

**(b) Gửi lại cùng khóa: sửa, không tạo trùng**

```bash
row "$FLOW_SECRET" 2026-12-07 null 4
```

Mong đợi: `HTTP 200`. Vẫn **một** dòng `ATT-20261207-TNM999`; Morning In thành trống, Worked Hours `4`. Còn `08:10` thì xem 2.6.

**(c) Sai secret**

```bash
row sai-secret 2026-12-08 08:00 8
```

Mong đợi: `HTTP 401`, List không có dòng ngày 08/12.

**(d) Dòng lỗi**

```bash
row "$FLOW_SECRET" 2026-13-45 08:00 8
```

Mong đợi: `HTTP 502` (ngày không có thật nên Create item lỗi), không có dòng mới.

**(e) Thời gian một lô đầy**

Sau khi bật sync, xem lịch sử chạy (run history) của flow sau lần chạy 23:00 đầu tiên (lần này gửi nhiều lô 100 dòng). Mỗi lần chạy phải xong dưới 2 phút. Gần hoặc quá 2 phút thì tăng **Degree of parallelism** ở 2.3, hoặc báo lại.

Xong thì xóa các dòng `TNM999` trên List và đóng shell (hoặc `unset FLOW_URL FLOW_SECRET`).

## 5. Bảng kết quả gửi lại

Điền rồi gửi lại cho người build. **Không** kèm URL và secret.

| Mục | Kết quả |
| :--- | :--- |
| Index cột Date đã tạo | Có / Không |
| Title bật Enforce unique values | Có / Không |
| Connection SharePoint dùng tài khoản nào (dịch vụ / cá nhân) | ... |
| Degree of parallelism của Apply to each | ... |
| (a) Tạo dòng: mã HTTP, Date hiện đúng ngày? | ... |
| (b) Gửi lại: mã HTTP, còn một dòng? Morning In trống? | ... |
| (c) Sai secret | ... |
| (d) Dòng lỗi | ... |
| (e) Thời gian chạy lâu nhất của một lô 100 dòng | ... |
| Tên màn hình, tên ô khác với tài liệu | ... |

## 6. Mã trả về mà service hiểu

| Mã | Ý nghĩa | Service làm gì |
| :--- | :--- | :--- |
| **200** | Mọi dòng của lô đã ghi | Ghi nhận lô đã gửi; dòng không đổi thì các đêm sau không gửi lại |
| **401** | Sai secret | Cả lô lỗi; sửa `TIMESHEET_FLOW_SECRET` hoặc secret trong flow cho khớp |
| **502** | Có dòng ghi lỗi | Cả lô lỗi |
| Mã khác (kể cả 202), quá 2 phút, lỗi mạng | | Cả lô lỗi |

Lô lỗi không chặn các lô sau trong cùng đêm. Hết lượt mà có lô lỗi thì Nhóm Admin nhận **một** cảnh báo ghi số dòng chưa đẩy được và lỗi đầu tiên (đã che URL và secret); đêm sau service gửi lại các dòng đó.

Mỗi lượt chạy tối đa **30 phút**. Khi chỉ còn chưa tới 2 phút (thời gian chờ một lô), service không gửi lô mới: các dòng chưa gửi tính vào số dòng chưa đẩy trong cùng cảnh báo đó và được gửi ở lượt sau.

## 7. Thêm cột Notes cho List và flow đã dựng

Làm một lần nếu List `HR_Timesheet` và flow đã dựng trước khi có cột **Notes** (ADR 0009). Service đã deploy gửi được ngay: flow cũ bỏ qua trường `notes`, nên làm mục này lúc nào cũng được.

1. Trên List `HR_Timesheet`: **+ Add column** → **Multiple lines of text**, tên `Notes`, **Type of text** chọn Plain text (như bảng ở mục 1.2). Thêm cột vào view **All Items** nếu cần.
2. Trong flow `HR Portal - Timesheet`:
   - Trigger: thay **Request Body JSON Schema** bằng schema ở mục 2.1 (có thêm `notes`).
   - **Update item** và **Create item**: điền cột **Notes** bằng `items('Apply_to_each')?['notes']` (mục 2.6).
   - **Save**. URL của trigger không đổi.
3. Kiểm lại bằng một lần chạy thử như mục 4 (a), thêm `"notes": "Out chiều 15:00: thử"` vào dòng: ô Notes của dòng `TNM999` hiện đúng chữ đó. Xóa dòng thử sau đó.

**Gửi lại cả cửa sổ một lần.** Thêm trường `notes` làm đổi dấu băm của mọi dòng, nên đêm 23:00 đầu tiên sau khi deploy bản có `notes`, service gửi lại toàn bộ cửa sổ (từ đầu tháng trước tới hôm nay, khoảng 1.000 dòng, nhiều lô) như lần chạy đầu. Đây là điều đã tính trước, chỉ xảy ra một lần; các đêm sau chỉ gửi dòng đổi như cũ. Nếu đêm đó flow chưa có cột Notes, cột này sẽ chỉ được điền cho dòng nào đổi về sau: muốn điền đủ cả cửa sổ thì làm mục này trước đêm deploy.
