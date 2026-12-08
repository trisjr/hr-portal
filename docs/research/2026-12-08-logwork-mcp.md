# MCP cho logwork: nghiên cứu để chốt thiết kế

Ngày: 08/12/2026. Phạm vi: một MCP server để AI agent thêm, sửa, xóa và đọc logwork thay cho người dùng, gắn vào HR Portal (`apps/api`). Đây là tài liệu nghiên cứu, chưa sửa code.

Quy ước: **[đã kiểm]** là điều em đã đọc trong code hoặc nguồn gốc. **[suy luận]** là kết luận của em, chưa chạy thử. **[chưa kiểm]** là điều em chưa tìm được nguồn gốc để xác nhận.

## 1. Tóm tắt

- **Đặt MCP ngay trong `apps/api`, endpoint `/mcp` cùng origin với site (phương án A).** Tool gọi thẳng các hàm logwork đang có, nên mọi luật ghi (không ghi ngày tương lai, chỉ ngày làm việc, tháng chưa chốt, hạng mục đang dùng, link `http(s)`) và việc tính lại `LogworkStatus`, ngày thiếu logwork, tín hiệu realtime đều giữ nguyên. Service chỉ chạy đúng một instance, và hàng đợi `logworkTurns` nằm trong bộ nhớ, nên không tách MCP ra tiến trình riêng.
- **Bản đặc tả mới nhất là 2026-07-28**, khác hẳn bản 2025: bỏ handshake `initialize`, bỏ phiên giao thức (`Mcp-Session-Id`), mỗi request tự mang phiên bản. Phần lớn client vẫn nói bản 2025, nên server phải phục vụ cả hai. SDK v2 (`@modelcontextprotocol/server` 2.4.0) làm sẵn việc này với `createMcpHandler`: mặc định không trạng thái, tạo server mới cho mỗi request, nhận cả client cũ.
- **Xác thực chia hai giai đoạn:**
  - **Giai đoạn 1, khuyến nghị làm trước:** personal access token (PAT). Người dùng tự tạo token trên site. Token chỉ dùng được cho `/mcp`, chỉ ghi logwork của chính chủ token, thu hồi được. Dùng được ngay với Claude Code và VS Code/Copilot, vì hai client này gửi được header `Authorization`.
  - **Giai đoạn 2, nếu anh cần claude.ai, Claude Desktop hay ChatGPT cho nhiều người:** HR Portal tự làm OAuth authorization server, đăng nhập bằng magic link sẵn có, hỗ trợ Client ID Metadata Documents (CIMD) và PKCE. Lý do: ChatGPT không gửi được API key tự đặt. Trên claude.ai, connector dùng API key là một credential chung cho mọi người dùng connector đó, nên cả công ty sẽ ghi dưới một danh tính.
  - **Chưa nên dùng Microsoft Entra.** CIMD của Entra còn là preview, không có SLA. ChatGPT và VS Code chưa đăng nhập được qua đường này. Service hiện cũng không có App registration Entra.
- **Bộ tool đề xuất, 5 tool:**
  - Hai tool chỉ đọc: `get_logwork_context` (người, hạng mục, hạn chốt) và `list_logwork_days` (ngày phải nhập logwork trong tháng, ngày nào còn trống).
  - Ba tool ghi: `add_logwork_entry`, `update_logwork_entry`, `delete_logwork_entry`.
  - Không có tool đọc hay ghi logwork của người khác, không có tool ClickUp, không có tool duyệt.
- **Phải sửa nhỏ trước khi gắn MCP:**
  - Đưa phần kiểm tra đầu vào (cắt khoảng trắng, `content` 1 đến 500 ký tự) ra khỏi bộ parse của form để MCP dùng chung.
  - Cho lượt thêm dòng trả về dòng vừa tạo (cần `lineId`).
  - Thêm khóa chống ghi trùng khi agent gọi lại.
  - Đánh dấu dòng do agent tạo.
  - Giới hạn tốc độ gọi tool. Đặc tả bắt buộc điều này, và hiện repo chỉ giới hạn lượt xin link đăng nhập.
- **Ước lượng thô** (thang của tài liệu này, mục 9): giai đoạn 1 cỡ M (2 đến 3 PR), giai đoạn 2 cỡ L.

## 2. Logwork hiện tại trong repo

### 2.1 Mô hình dữ liệu [đã kiểm]

- `LogworkEntry` (`apps/api/src/shared/model/logwork.ts:7-21`) có `lineId`, `personnelId`, `workDate`, `addedAt` (do server ghi, sửa dòng không đổi), `category` (lưu **tên** hạng mục, không lưu id), `content`, `links`. Dòng không có trạng thái (`GLOSSARY.md:132`, ADR 0003 `docs/adr/0003-logwork-entered-in-bot.md:7`).
- Bảng `logwork_entries` (`apps/api/src/data/postgres/migrations.ts:177-185`, `:203-206`): `id` tự tăng làm `lineId`, index `(personnel_id, work_date)`. Không có cột nguồn ghi, không có ràng buộc chống trùng.
- Repo (`apps/api/src/data/postgres/logwork-entry-repo.ts`):
  - `add` trả dòng vừa tạo (`:53-60`).
  - `update` và `remove` khớp đồng thời `id`, `personnel_id` và `work_date` (`:62-81`). Không ai sửa được dòng của người khác dù đoán đúng `lineId`.
- `LogworkCategory` (`logwork.ts:30-34`): Admin quản lý, ngừng dùng thì `active = false`, không bao giờ xóa. Danh sách đang dùng giữ thứ tự Admin đặt (`activeCategoryNames`, `:37-38`, bảng `migrations.ts:189-195`).
- DTO trong contract: `LogworkEntryDto`, `LogworkDayDto`, `LogworkMonthDto` (`packages/contract/src/index.ts:66-74`, `:95-101`, `:107-122`). Đủ làm khung cho `outputSchema` của tool đọc.

### 2.2 Luật ghi một dòng [đã kiểm]

Toàn bộ nằm trong `handleLogworkWrite` (`apps/api/src/bot/handlers/logwork.ts:158-192`), theo thứ tự:

| Bước | Luật | Nguồn |
| :--- | :--- | :--- |
| 1 | Người đó phải `LogworkRequired` | `handlers/logwork.ts:160`, `shared/model/employee.ts:44-45` |
| 2 | Không ghi ngày sau hôm nay; ngày phải là ngày làm việc trong phạm vi chấm công của người đó (`isScheduled`: Active, sau `GO_LIVE_DATE`, trong khoảng ngày vào/nghỉ việc) | `handlers/logwork.ts:48-64`, `jobs/recipients.ts:14-22` |
| 3 | Tháng chưa chốt: chốt lúc 10:30 ngày 1 tháng sau | `handlers/logwork.ts:164`, `jobs/schedule.ts:15`, `:103` |
| 4 | Link chỉ nhận `http:`/`https:` | `handlers/logwork.ts:165-167`, `shared/model/logwork.ts:41-48` |
| 5 | Hạng mục phải đang dùng; riêng khi sửa thì được giữ hạng mục cũ của dòng dù đã ngừng dùng | `handlers/logwork.ts:95-103` |
| 6 | Ghi dòng, rồi trong hàng đợi theo RecordID: cập nhật ngày thiếu logwork còn mở thành `Đã có logwork` (hoặc mở lại khi xóa hết dòng), tính lại `LogworkStatus` và `ClickUpTasks` qua `writeDay` | `handlers/logwork.ts:110-151`, `:171-189` |

Có hai điểm ảnh hưởng trực tiếp tới MCP:

- **Phần kiểm tra đầu vào nằm ở bộ parse, không nằm trong handler.** `content` được cắt khoảng trắng và giới hạn 1 đến 500 ký tự, `links` là một chuỗi nhiều dòng được tách và bỏ dòng trống. Cả hai do zod schema của `parseActionData` làm (`apps/api/src/bot/action-data.ts:95-103`, `:116-133`). Việc chặn ghi dòng của người khác (`OWNED_VERBS`) cũng nằm ở `routeAction` (`apps/api/src/bot/router.ts:14`, `:28-31`). MCP gọi thẳng `handleLogworkWrite` thì mất cả hai lớp này.
- **Lượt thêm dòng không trả dòng vừa tạo.** `writeEntry` bỏ kết quả của `add` và chỉ trả `true` (`handlers/logwork.ts:76-78`). `handleLogworkWrite` trả về màn Check-out chiều (`:190-191`), không phải dữ liệu. Tool `add_logwork_entry` cần trả `lineId` để agent sửa hoặc xóa sau đó, nên phải tách nhỏ handler (mục 6.3).

### 2.3 API JSON hiện có [đã kiểm]

| Route | Việc | Nguồn |
| :--- | :--- | :--- |
| `GET /api/logwork/:month` | Trang Logwork một tháng: `required`, `closesAt`, `closed`, hạng mục đang dùng, các ngày phải nhập logwork tới hôm nay (mới nhất trước) kèm dòng. `?person=` để đọc người khác nếu có quyền | `apps/api/src/api/app.ts:207-221`, `apps/api/src/api/logwork.ts:47-81` |
| `GET /api/logwork-people` | Bộ chọn người được đọc logwork | `app.ts:200-204`, `logwork.ts:33-41` |
| `POST /api/actions` | Verb `addLogwork`, `editLogwork`, `deleteLogwork`, chỉ nhận giá trị chuỗi | `app.ts:252-278`, `apps/api/src/api/messages.ts:10-20` |
| `/api/admin/logwork-categories` | Admin thêm, sửa, sắp hạng mục | `app.ts:479-497` |
| `/api/clickup-sync/*` | Bật/tắt và sync tay bản lưu ClickUp của chính mình | `app.ts:280-319` |

### 2.4 Ai được làm gì [đã kiểm]

- **Ghi:** chỉ chính mình. `routeAction` từ chối khi `personnelId` trong dữ liệu khác người bấm (`router.ts:28-31`). Comment của `canReadLogwork` ghi rõ "Không ai ghi logwork của người khác" (`logwork.ts:22-25`). Không có chấm hộ cho logwork; chấm hộ chỉ áp cho mốc.
- **Đọc:** của mình; Admin và CEO đọc mọi người; Head đọc người cùng Unit (`logwork.ts:26-30`, ADR 0003 `:16`).

### 2.5 Ngày thiếu logwork và job cuối ngày [đã kiểm]

- Slot `END_OF_DAY` (23:59, `jobs/schedule.ts:14`) làm mới `LogworkStatus` rồi tạo ngày thiếu logwork (`NO_LOGWORK`) cho người phải logwork có ít nhất một ca X mà không có dòng nào (`apps/api/src/jobs/scheduler.ts:163-169`, `apps/api/src/jobs/missing-logwork.ts:20-59`).
- Thêm dòng trước khi Admin quyết thì việc thành `Đã có logwork`, có một dòng `HR_Adjustment_Logs` nguồn `Có logwork` (`handlers/logwork.ts:110-151`, `shared/model/adjustment-log.ts:4-6`). Đã Reject thì thêm dòng sau không gỡ vi phạm (`domain/logwork.ts:26-29`, ADR 0003 `:15`).
- Hệ quả cho agent: thời điểm có giá trị là trước 23:59 của chính ngày đó. Ghi bù vẫn được tới khi chốt tháng, nhưng không gỡ vi phạm đã Reject.

### 2.6 ClickUp [đã kiểm]

Từ ADR 0005, ClickUp chỉ là nơi lưu trữ một chiều. HR Portal ghi sang, không bao giờ lấy dữ liệu từ ClickUp về (`docs/adr/0005-logwork-archived-to-clickup.md:7`). Mỗi người tự bật, job cuối ngày tự sync tuần hiện tại (`:17`, `scheduler.ts:169`). Agent không cần tool ClickUp: dòng ghi qua MCP vào cùng bảng nên tự đi theo luồng sync sẵn có **[suy luận]**.

### 2.7 Xác thực hiện tại: tái dùng được gì, chặn ở đâu [đã kiểm]

- **Đăng nhập** bằng magic link gửi vào Teams.
  - Token 32 byte, chỉ lưu hash SHA-256, sống 10 phút, dùng một lần (`apps/api/src/site/login-service.ts:10`, `:16`, `:41-47`, `:68-72`).
  - Giới hạn 3 link mỗi email và 200 lượt mỗi IP trong 15 phút (`:11-13`, `:58-59`).
  - `GET /auth/verify` chỉ dựng trang có nút, vì trình xem trước link của Teams mở GET (`apps/api/src/site/login-app.ts:37-43`).
- **Phiên** là cookie ký `hr_session` chứa `upn|hếtHạn`.
  - Sống 7 ngày, tự gia hạn sau 24 giờ (`apps/api/src/site/session.ts:6-9`, `:51-58`).
  - Cookie `httpOnly`, `SameSite=Lax` (`:18-24`).
  - Người xem được xác định bằng UPN qua `resolveViewer` (`apps/api/src/site/viewer.ts:12-17`).
- **Kiểm Origin:** mọi `POST/PUT/DELETE /api/*` có `Origin` khác `SITE_BASE_URL` (kể cả khi không gửi `Origin`) bị 403 (`apps/api/src/api/app.ts:107-115`).
- **Một origin cho mọi phần.** Thứ tự mount là `createApi`, login, exports rồi SPA (`apps/api/src/server.ts:56-59`). SPA bắt mọi đường dẫn còn lại bằng `app.all('*')` (`apps/api/src/site/web.ts:55`). Header an toàn đặt cho mọi response: CSP có `form-action 'self'`, `frame-ancestors 'none'` (`server.ts:17-35`). `Cache-Control: no-store` chỉ đặt cho `/api/` (`server.ts:53`).
- **Hạ tầng:** đúng 1 instance, vì job và dispatcher chạy trong bộ nhớ. Service không dùng App registration Entra hay SharePoint (`docs/deploy.md:5`). Caddy hoặc Dokploy giữ nguyên `Origin` (`docs/deploy.md:214`).

| Thành phần | Với MCP |
| :--- | :--- |
| `resolveViewer` / `employeeByUpn` | **Tái dùng**: từ token suy ra UPN hoặc `personnelId`, rồi lấy `Employee` Active làm `actor` |
| Mẫu token của `login_tokens` (random 32 byte, lưu hash, hết hạn, một lần) | **Tái dùng làm mẫu** cho PAT và cho mã OAuth |
| Trang `/dang-nhap` + `safeReturnTo` | **Tái dùng** cho bước đăng nhập của OAuth (giai đoạn 2). `safeReturnTo` giữ nguyên path kèm query nếu cùng origin (`apps/api/src/site/return-to.ts:2-12`), nên `/oauth/authorize?...` quay lại được sau khi đăng nhập |
| Middleware Origin của `/api/*` | **Chặn** nếu đặt MCP dưới `/api/`: client MCP ngoài trình duyệt thường không gửi `Origin`. Đặc tả chỉ yêu cầu 403 khi `Origin` **có mặt** và sai (mục 3.2) |
| Cookie `hr_session` | **Không dùng cho MCP.** Client MCP gửi bearer token, không gửi cookie trình duyệt. Dùng cookie còn mở đường CSRF |
| SPA fallback `app.all('*')` | **Chặn** nếu mount `/mcp` và `/.well-known/*` sau `createWeb`: phải mount trước |
| CSP `form-action 'self'` | **Rủi ro cho trang đồng ý OAuth** (mục 4.2) |

### 2.8 Những gì repo chưa có mà MCP cần [đã kiểm]

- **Không chống ghi trùng.** `add` luôn chèn dòng mới (`logwork-entry-repo.ts:53-60`). Agent gọi lại sau khi mất kết nối sẽ tạo dòng đôi.
- **Không biết dòng do ai hay cái gì tạo.** Không có cột nguồn (`migrations.ts:177-206`).
- **Không có nhật ký sửa dòng logwork.**
  - `writeDay` chỉ ghi `HR_Adjustment_Logs` cho thay đổi mốc (`apps/api/src/bot/day-write.ts:85-105`), và lượt logwork truyền `changes: []` (`handlers/logwork.ts:186`).
  - Nhật ký chỉ ghi lúc ngày thiếu logwork đổi trạng thái (`handlers/logwork.ts:128-138`).
  - Sửa hoặc xóa dòng không để lại dấu vết.
- **Không giới hạn tốc độ** cho `/api/*`. Chỉ lượt xin link đăng nhập có giới hạn (`login-service.ts:11-13`).
- Realtime đã sẵn: repo logwork được bọc để phát tín hiệu `today` sau mỗi lần thêm, sửa, xóa (`apps/api/src/realtime/signalling-repos.ts:63-84`). Dòng agent ghi sẽ hiện ngay trên site đang mở **[suy luận]**.

## 3. Đặc tả MCP

Bản đã đọc: **2026-07-28**, bản mới nhất. Thư mục `docs/specification` của repo `modelcontextprotocol/modelcontextprotocol` có `2024-11-05`, `2025-03-26`, `2025-06-18`, `2025-11-25`, `2026-07-28` và `draft`. Em đọc file nguồn `.mdx` trên nhánh `main` ngày 08/12/2026; bản hiển thị ở https://modelcontextprotocol.io/specification/2026-07-28.

### 3.1 Thay đổi lớn so với 2025-11-25 [đã kiểm]

Nguồn: https://modelcontextprotocol.io/specification/2026-07-28/changelog

- Bỏ handshake `initialize`. Mỗi request mang phiên bản và capability của client trong `_meta`. Server **MUST** có RPC `server/discover`.
- Bỏ phiên giao thức và header `Mcp-Session-Id`. `tools/list` không được thay đổi theo kết nối. Trạng thái qua nhiều lượt gọi phải là handle tường minh trong tham số tool.
- Thay request do server khởi xướng (`elicitation/create`, `sampling/createMessage`, `roots/list`) bằng mẫu Multi Round-Trip Requests (MRTR): server trả `resultType: "input_required"`, client gọi lại kèm câu trả lời.
- Thêm header bắt buộc `Mcp-Method` và `Mcp-Name` trên POST.
- Kết quả list phải có `ttlMs`, `cacheScope`.
- Bỏ khả năng nối lại SSE stream (`Last-Event-ID`).
- Deprecated: Roots, Sampling, Logging, và Dynamic Client Registration (thay bằng CIMD).

Server có thể phục vụ cả client "legacy" (2025, có `initialize`) và client "modern" (2026). Client modern gặp server legacy thì thất bại (https://modelcontextprotocol.io/specification/2026-07-28/basic/versioning, mục Compatibility Matrix). Vì vậy server nên chạy cả hai thế hệ **[suy luận]**: client đang dùng thực tế vẫn chủ yếu nói bản 2025. Claude Code chỉ dùng bản 2026 trên runtime v2 (mục 5).

### 3.2 Transport [đã kiểm]

- **stdio** dành cho server chạy cục bộ. Đặc tả khuyên **không** dùng phần authorization trên stdio (https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization, mục đầu).
- **Streamable HTTP** (https://modelcontextprotocol.io/specification/2026-07-28/basic/transports/streamable-http):
  - Một endpoint duy nhất; mỗi message của client là một HTTP POST mới.
  - Server **MUST** kiểm `Origin` trên mọi kết nối, và **MUST** trả 403 nếu `Origin` có mặt mà không hợp lệ. Server **SHOULD** xác thực mọi kết nối.
  - Mọi POST **MUST** có `MCP-Protocol-Version`, khớp với `_meta`; lệch thì 400.
  - Server trả hoặc JSON hoặc SSE stream cho một request.

### 3.3 Tools [đã kiểm]

Nguồn: https://modelcontextprotocol.io/specification/2026-07-28/server/tools

- `inputSchema` bắt buộc, `outputSchema` tùy chọn, đều là JSON Schema 2020-12. Có `outputSchema` thì server **MUST** trả `structuredContent` khớp schema, và **SHOULD** kèm bản JSON dạng text để tương thích ngược.
- `annotations` gồm `title`, `readOnlyHint`, `destructiveHint`, `idempotentHint`, `openWorldHint`. Tất cả chỉ là gợi ý, và client **MUST** coi là không đáng tin nếu server không đáng tin (schema `ToolAnnotations`).
- Lỗi nghiệp vụ trả trong kết quả với `isError: true` để model tự sửa; lỗi giao thức trả JSON-RPC error.
- Mục Security Considerations: server **MUST** kiểm đầu vào, kiểm quyền, **giới hạn tốc độ gọi tool**, làm sạch đầu ra. Client **SHOULD** hỏi xác nhận với thao tác nhạy cảm. Đặc tả cũng khuyên luôn có người trong vòng lặp, được quyền từ chối lượt gọi tool.
- Tên tool nên 1 đến 128 ký tự ASCII, phân biệt hoa thường, và `tools/list` nên có thứ tự cố định.

Claude Code dùng annotation như sau (https://code.claude.com/docs/en/mcp, mục "Mark tools that are safe to call twice" và "Require approval for a specific tool"):

- Tool có `idempotentHint` hoặc `readOnlyHint` được gọi lại một lần khi kết nối đứt.
- Tool `readOnlyHint` được chạy song song.
- Tool có `_meta["anthropic/requiresUserInteraction"]: true` luôn hỏi người dùng, kể cả ở chế độ bỏ qua quyền.

### 3.4 Elicitation, resources, prompts: có đáng dùng không

- **Elicitation** [đã kiểm]: có hai mode, `form` (dữ liệu đi qua client) và `url`. Ở bản 2026, server xin thêm thông tin bằng MRTR (https://modelcontextprotocol.io/specification/2026-07-28/client/elicitation). Claude Code khai báo cả hai mode trên kết nối tới server người dùng tự cấu hình. Trên connector claude.ai qua bản 2025 thì chỉ có `form`. **Đề xuất không dựa vào elicitation để xin xác nhận** **[suy luận]**: hỗ trợ không đều giữa các client, và lớp xác nhận tool của client (mục 3.3) đã đủ.
- **Resources** [suy luận]: không cần. Hạng mục và ngày cần nhập trả qua tool chỉ đọc thì mọi client đều dùng được. Resource phải đợi người dùng gắn vào bằng tay (Claude Code dùng `@`).
- **Prompts** [suy luận]: tùy chọn, ưu tiên thấp. Một prompt "logwork cuối ngày" (đọc ngày còn trống, gom việc từ git/PR, đề xuất dòng, chờ người duyệt rồi ghi) sẽ thành slash command trong Claude Code (https://code.claude.com/docs/en/mcp, mục "Use MCP prompts as commands").

## 4. Authorization

### 4.1 Đặc tả yêu cầu gì [đã kiểm]

Nguồn: https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization, `.../authorization/client-registration`, `.../authorization/security-considerations`

- Authorization là **OPTIONAL**. Khi có, transport HTTP **SHOULD** theo đặc tả này.
- **MCP server là OAuth 2.1 resource server.** Server **MUST**:
  - công bố Protected Resource Metadata (RFC 9728) và trỏ tới nó trong header `WWW-Authenticate` của response 401;
  - kiểm token được cấp đúng cho mình (audience, RFC 8707);
  - không nhận hay chuyển tiếp token khác.
- **Authorization server:**
  - **MUST** chạy OAuth 2.1.
  - **MUST** có metadata RFC 8414 hoặc OpenID Discovery, và metadata phải khai `code_challenge_methods_supported`. Thiếu trường này thì client phải từ chối.
  - **SHOULD** trả tham số `iss` (RFC 9207).
  - Với public client, **MUST** xoay vòng refresh token.
- **Client:** **MUST** gửi `resource` (RFC 8707) ở cả authorization request và token request, và dùng PKCE `S256`.
- **Thứ tự đăng ký client:**
  - Đăng ký trước (pre-registration).
  - CIMD (`client_id` là một URL HTTPS trỏ tới tài liệu JSON của client), khi AS khai `client_id_metadata_document_supported`.
  - Dynamic Client Registration (RFC 7591), nay đã deprecated, chỉ còn để tương thích.
- Redirect URI chỉ được là `localhost` hoặc HTTPS. AS **MUST** so khớp chính xác redirect URI.

### 4.2 Ba phương án cho repo này

| | (a) HR Portal tự làm AS trên magic link | (b) Personal access token | (c) Microsoft Entra ID |
| :--- | :--- | :--- | :--- |
| Ai đăng nhập | Nhân viên Active hoặc owner, qua `/dang-nhap` có sẵn | Người dùng đã đăng nhập site tạo token | Tài khoản M365 của công ty |
| Đúng đặc tả MCP | Đúng nếu làm đủ: PRM, metadata AS, PKCE, `resource`, `iss`, CIMD | Ngoài đặc tả OAuth. Đặc tả cho phép vì authorization là OPTIONAL, nhưng client chỉ dùng được nếu gửi được header tự đặt | Đúng, qua endpoint `/oauth21/2026-08` của Entra |
| Client dùng được | Claude Code, claude.ai/Desktop, ChatGPT, VS Code (mục 4.3) | Claude Code, VS Code/Copilot. claude.ai chỉ khi gói cá nhân (mục 4.3). **ChatGPT không** | Theo Microsoft: Claude, Claude Code, Codex. **ChatGPT, VS Code, GitHub Copilot không** dùng được CIMD của Entra |
| Công sức | L: authorize, consent, token, refresh xoay vòng, CIMD fetch, bảng lưu mã và token | S đến M: bảng token, trang tạo/thu hồi, middleware | M cho phần server. Thêm App registration, admin consent, ánh xạ tài khoản Entra sang `employees.email` |
| Rủi ro | Tự viết AS: dễ sai chi tiết bảo mật. SDK v2 không còn helper AS (mục 5) | Token dài hạn bị lộ thì bị ghi thay tới khi thu hồi; không có MFA | CIMD của Entra là preview, không SLA. Thêm phụ thuộc mà deploy hiện tránh (`docs/deploy.md:5`) |

Chi tiết từng phương án:

**(b) PAT** [suy luận, theo mẫu `login_tokens`]:

- Bảng `mcp_tokens`: `id`, `personnel_id`, `name`, `token_hash`, `created_at`, `last_used_at`, `expires_at`, `revoked_at`.
- Token có tiền tố riêng (ví dụ `hrp_`) để công cụ quét secret nhận ra.
- Trang trên site để tạo token (chỉ hiện một lần), xem danh sách, thu hồi. Nên có hạn tối đa, ví dụ 90 ngày.
- Middleware của `/mcp` tra hash, kiểm token chưa hết hạn và chưa thu hồi, rồi lấy lại `Employee` Active theo `personnelId`. Người nghỉ việc thì token chết theo.
- Token **chỉ** có hiệu lực ở `/mcp`, không bao giờ mở được `/api/*`.
- Không trả `WWW-Authenticate: Bearer resource_metadata=...` khi chưa có OAuth. Nếu có header đó, client sẽ thử chạy luồng OAuth không tồn tại.

**(a) AS tự làm** [suy luận]:

- `/.well-known/oauth-protected-resource/mcp`: `resource = <SITE_BASE_URL>/mcp`, `authorization_servers = [<SITE_BASE_URL>]`.
- `/.well-known/oauth-authorization-server`: khai `client_id_metadata_document_supported: true`, `code_challenge_methods_supported: ["S256"]`, `authorization_response_iss_parameter_supported: true`, `token_endpoint_auth_methods_supported: ["none"]`.
- `/oauth/authorize`:
  - Kiểm `client_id`: tải tài liệu CIMD. Nên giới hạn theo danh sách cho phép, ví dụ `https://claude.ai/oauth/mcp-oauth-client-metadata`, `https://claude.ai/oauth/claude-code-client-metadata`, `https://chatgpt.com/oauth/client.json`, để tránh SSRF và client lạ.
  - Kiểm `redirect_uri` khớp tài liệu, PKCE, và `resource` đúng `/mcp`.
  - Chưa có phiên thì chuyển sang `/dang-nhap?returnTo=<path+query>`.
  - Có phiên thì hiện trang đồng ý ghi rõ tên client và host của redirect URI.
- Đồng ý xong thì cấp mã một lần, sống 60 giây, rồi redirect về client kèm `code`, `state`, `iss`.
- `/oauth/token`:
  - Đổi mã lấy access token (khuyến nghị opaque, lưu hash, sống 1 giờ) và refresh token (xoay vòng mỗi lần dùng).
  - Kiểm PKCE và `resource`.
- **Rủi ro cần thử trước:** CSP hiện có `form-action 'self'` (`server.ts:27`). Nếu trang đồng ý là form POST rồi 302 sang `https://claude.ai/api/mcp/auth_callback` hay `https://chatgpt.com/...`, Chromium có thể chặn vì áp `form-action` cho cả redirect sau submit form **[chưa kiểm]**. Hai cách tránh: đặt CSP riêng cho route đồng ý, hoặc sau POST trả trang rồi điều hướng bằng GET.

**(c) Entra** [đã kiểm, https://learn.microsoft.com/en-us/entra/agent-id/client-id-metadata-documents, https://learn.microsoft.com/en-us/entra/agent-id/secure-mcp-server-with-entra-id, https://learn.microsoft.com/en-us/microsoft-365/copilot/extensibility/plugin-authentication-dynamic-client-registration]:

- Entra không có endpoint đăng ký RFC 7591, nên không dùng được DCR.
- CIMD của Entra đang public preview, "isn't recommended for production workloads". Microsoft cũng khuyên ưu tiên đăng ký client trước khi có thể.
- Muốn dùng: tạo App registration với Application ID URI đúng bằng URL `/mcp` (không có `/` cuối), và khai `authorization_servers` là `https://login.microsoftonline.com/<tenant>/oauth21/2026-08`.
- Token v2 có `aud` là GUID client ID của app, không phải URL; server phải kiểm `iss`, `aud`, `scp`.
- Lợi ích nếu sau này cần: SSO, MFA, Conditional Access, và tài khoản bị khóa trên M365 là mất quyền ngay **[suy luận]**.

### 4.3 Client nào hỗ trợ gì

| Client | Remote HTTP | Header tự đặt (PAT) | OAuth | Ghi chú | Nguồn |
| :--- | :--- | :--- | :--- | :--- | :--- |
| Claude Code | Có, `claude mcp add --transport http` | Có: `--header "Authorization: Bearer ..."`, hoặc `headersHelper` sinh header lúc kết nối | Có. Tự nhận CIMD, có DCR, có client đăng ký trước (`--client-id`, `--callback-port`) | Đã cấu hình header `Authorization` thì gặp 401 sẽ báo lỗi, không chuyển sang OAuth. Runtime v2 (SDK 2.0) nói được bản 2026-07-28 | https://code.claude.com/docs/en/mcp [đã kiểm] |
| claude.ai, Claude Desktop, Cowork (custom connector) | Có, nhưng kết nối đi từ hạ tầng Anthropic: server phải mở ra Internet, cổng 443 | Có mục "API key" và "Request headers", nhưng đó là **credential chung**: mọi người dùng connector đều vào bằng cùng credential | Có: "Claude's OAuth client (CIMD)", DCR, hoặc client tự đăng ký; redirect `https://claude.ai/api/mcp/auth_callback` | Gói Pro/Max cá nhân tự thêm connector với key của chính mình thì vẫn là một người một key **[suy luận]** | https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp, https://support.claude.com/en/articles/12489464-use-enterprise-search, https://support.claude.com/en/articles/11176164-use-connectors-to-extend-claude-s-capabilities [đã kiểm] |
| ChatGPT (và Codex qua plugin) | Có: endpoint HTTPS công khai hoặc Secure MCP Tunnel | **Không**: "nor can it present custom API keys" | Có: CIMD (ưu tiên), DCR, client định trước. Bắt buộc PKCE `S256`; dùng `iss` (RFC 9207) để có redirect URI cố định | | https://developers.openai.com/apps-sdk/build/auth, https://developers.openai.com/apps-sdk/deploy/connect-chatgpt [đã kiểm] |
| VS Code / GitHub Copilot | Có, `type: "http"` | Có: `headers`, giá trị lấy từ biến môi trường `${NAME}` | Có đăng nhập trình duyệt; `oauthClientId` cho client đăng ký trước | Trang của Microsoft liệt kê URL CIMD của VS Code (`https://vscode.dev/oauth/client-metadata.json`), nhưng tài liệu VS Code em đọc không nhắc CIMD hay DCR | https://code.visualstudio.com/docs/copilot/reference/mcp-configuration [đã kiểm]; mức hỗ trợ CIMD/DCR của VS Code **[chưa kiểm]** |

## 5. TypeScript SDK [đã kiểm]

Nguồn: npm registry ngày 08/12/2026; https://github.com/modelcontextprotocol/typescript-sdk (`docs/serving/hono.md`, `docs/serving/http.md`, `docs/serving/legacy-clients.md`, `docs/serving/authorization.md`, `docs/protocol-versions.md`, `docs/testing.md`)

- **Hai dòng SDK:**
  - v1 `@modelcontextprotocol/sdk` 1.32.2 (23/10/2026), một package gộp, kéo theo express, hono, cors...
  - **v2 là dòng ổn định**, tách package:
    - `@modelcontextprotocol/server` 2.4.0, phụ thuộc `zod ^4.2.0`, Node >= 20.
    - `@modelcontextprotocol/hono` 2.0.2, peer `hono ^4.11.4`.
    - `@modelcontextprotocol/client` 2.4.0, dùng cho test.
  - README của v2 ghi v2 cài đặc tả 2026-07-28 và thay cho package v1.
- **Tương thích repo:**
  - `apps/api` đang dùng `zod ^4.6.7`, `hono ^4.13.23`, Node >= 24 (`apps/api/package.json`).
  - Với TypeScript 6, v2 cần `"types": ["node"]`, và `tsconfig.base.json` đã có.
- **Gắn vào Hono:**
  - `createMcpHandler(factory)` trả một handler web-standard; route Hono gọi `handler.fetch(c.req.raw, { authInfo, parsedBody })`.
  - Factory chạy **một lần mỗi request** và nhận `era`, `authInfo`, `requestInfo`. Mỗi request là một `McpServer` mới, không giữ gì giữa các request.
  - Handler trong tool đọc người gọi qua `ctx.http.authInfo`.
- **Hai thế hệ client:** mặc định `legacy: 'stateless'` phục vụ luôn client bản 2025, mỗi request một instance, không có phiên. `GET` và `DELETE` kiểu cũ trả 405. Đặt `legacy: 'reject'` thì endpoint chỉ nhận bản 2026.
- **Host/Origin:**
  - `createMcpHonoApp` kiểm `Host` và `Origin` chống DNS rebinding cho máy local. Request không có `Origin` luôn qua.
  - Gắn vào app Hono sẵn có thì dùng thẳng `createMcpHandler` và tự kiểm `Origin` theo đặc tả **[suy luận]**.
  - Gọi `handler.fetch` mà không truyền `parsedBody` khi mount trong `createServer` hiện tại có chạy không thì phải thử (spike) **[chưa kiểm]**.
- **Auth:**
  - `requireBearerAuth({ verifier, requiredScopes, expectedResource })` của `@modelcontextprotocol/server` dùng cho host web-standard. Token thiếu hoặc sai trả 401 `invalid_token`, thiếu scope trả 403 `insufficient_scope`.
  - `oauthMetadataResponse` phục vụ tài liệu RFC 9728.
  - Có thể đặt `scopeChallenge` riêng cho từng tool.
  - **SDK v2 không còn helper làm authorization server.** Các helper v1 (`mcpAuthRouter`...) bị đóng băng ở `@modelcontextprotocol/server-legacy/auth`. Tài liệu khuyên dùng identity provider riêng. Phương án (a) vì vậy phải tự viết phần AS.
- **`@hono/mcp`** 0.4.0 (02/12/2026) có `StreamableHTTPTransport` và `simpleMcpAuthRouter`, nhưng peer là `@modelcontextprotocol/sdk ^1.32.2` (v1). Không chọn, vì v1 không nói bản 2026 qua `createMcpHandler` **[suy luận]**.
- **Test:** truyền `handler.fetch` làm `fetch` của `StreamableHTTPClientTransport` trong `@modelcontextprotocol/client`, rồi gọi tool ngay trong tiến trình, không cần mở cổng. Hợp với PGlite và `Clock` giả đang dùng **[suy luận]**.

## 6. Kiến trúc

### 6.1 So sánh

| | (A) `/mcp` trong `apps/api` | (B) Package stdio riêng gọi HTTP API | (C) Tiến trình MCP riêng dùng chung Postgres |
| :--- | :--- | :--- | :--- |
| Luật nghiệp vụ | Gọi thẳng hàm có sẵn | Gọi `POST /api/actions` | Phải nhập lại hoặc import code, chạy song song service |
| Xác thực | PAT hoặc OAuth ở `/mcp` | Phải có cookie `hr_session` (người dùng chép từ trình duyệt, hết hạn 7 ngày) và tự đặt `Origin`. Kiểm Origin chỉ chống CSRF, không phải xác thực | Như A |
| Client | Mọi client có remote HTTP, kể cả claude.ai và ChatGPT | Chỉ client chạy local (Claude Code, Desktop, VS Code) | Như A |
| Deploy | Đi cùng service, mỗi push `main` là lên (`.github/workflows/deploy.yml`) | Phải phát hành và cài package trên máy từng người | Thêm một service trên Dokploy |
| Đúng đắn | Một tiến trình, giữ hàng đợi `logworkTurns` | Như A, vì vẫn đi qua service | **Sai**: `logworkTurns` và `KeyedQueue` nằm trong bộ nhớ (`handlers/logwork.ts:66-70`), service phải là 1 instance (`docs/deploy.md:5`). Hai tiến trình cùng ghi thì tranh nhau tính lại `LogworkStatus` |
| Test | PGlite + `Clock` giả, gọi `handler.fetch` trong tiến trình | Cần dựng cả service | Như A nhưng thêm một gói |

**Đề xuất: (A).** (B) chỉ hợp làm thử nhanh trên máy một người. (C) không nên làm.

### 6.2 Gắn vào service [suy luận]

- Thêm `createMcpApp(deps)` (ví dụ `apps/api/src/mcp/`), mount trong `createServer` **trước** `createWeb` (`server.ts:56-59`), ở đường dẫn `/mcp`, **không** nằm dưới `/api/`.
- Đặt `Cache-Control: no-store` cho `/mcp`, vì middleware hiện chỉ đặt cho `/api/`.
- Kiểm `Origin` riêng cho `/mcp`: có `Origin` mà khác `SITE_BASE_URL` thì 403; không có thì cho qua. MCP không nhận cookie.
- Bật tắt bằng biến môi trường, ví dụ `MCP_ENABLED`, vì merge vào `main` là deploy ngay.
- Không cần bảng mới cho phiên giao thức, vì chế độ stateless.

### 6.3 Tách handler [suy luận]

`handleLogworkWrite` hiện vừa kiểm luật, vừa ghi, vừa dựng màn Check-out (`handlers/logwork.ts:158-192`). Đề xuất:

1. Tách lõi `writeLogwork(deps, actor, write)`. Hàm này trả `{ kind: 'ok', entry } | { kind: 'rejected', message }`. `entry` là dòng vừa thêm hoặc sửa (lấy từ `logworkEntries.add/update`), `null` khi xóa.
2. `handleLogworkWrite` gọi lõi rồi dựng view như cũ. Hành vi trang không đổi, test hiện có giữ nguyên.
3. Đưa schema `logworkContent` (`action-data.ts:96`) ra dùng chung. Tool MCP nhận `links` dạng mảng, nên dùng cùng luật cắt khoảng trắng và giới hạn độ dài, không cần định dạng nhiều dòng của form.
4. `actor` của MCP luôn lấy từ token. Input của tool **không có** `personnelId`.

## 7. Thiết kế tool

Tên dạng `snake_case`. Mô tả tool ghi bằng tiếng Anh, như thông báo của API. Mọi tool chỉ làm việc trên logwork của người sở hữu token.

| Tool | Việc | `readOnlyHint` | `destructiveHint` | `idempotentHint` | Cần người xác nhận |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `get_logwork_context` | Người, có phải logwork không, hôm nay, hạng mục đang dùng, hạn chốt tháng này và tháng trước | true | false | true | Không |
| `list_logwork_days` | Ngày phải nhập logwork trong một tháng tới hôm nay, kèm dòng; đánh dấu ngày trống | true | false | true | Không |
| `add_logwork_entry` | Thêm một dòng | false | false | true, vì `requestId` là bắt buộc (mục 8) | Theo cấu hình client |
| `update_logwork_entry` | Sửa hạng mục, nội dung, link của một dòng | false | true | true | Nên có |
| `delete_logwork_entry` | Xóa một dòng | false | true | true | **Có**: thêm `_meta["anthropic/requiresUserInteraction"]: true` |

`openWorldHint: false` cho cả 5 tool, vì tool không gọi ra hệ thống ngoài.

Phác thảo schema [suy luận], dựng từ DTO hiện có:

~~~ts
// get_logwork_context: input {}
output: {
  person: { personnelId: string; fullName: string };
  required: boolean;                 // LogworkRequired
  today: string;                     // YYYY-MM-DD, giờ Asia/Ho_Chi_Minh
  categories: string[];              // activeCategoryNames, đúng thứ tự Admin đặt
  months: { month: string; closesAt: string; closed: boolean }[]; // tháng này và tháng trước
  rules: string[];                   // tóm tắt luật ghi ở mục 2.2, để model đọc
}

// list_logwork_days: input { month: 'YYYY-MM' } (mặc định tháng hiện tại)
output: LogworkMonthDto & { days: (LogworkDayDto & { empty: boolean })[] } // empty = không có dòng và không nghỉ cả ngày

// add_logwork_entry
input: {
  workDate: string;                  // YYYY-MM-DD
  category: string;                  // tên hạng mục đang dùng, đọc từ get_logwork_context; server kiểm
  content: string;                   // 1..500 sau khi cắt khoảng trắng
  links?: string[];                  // http(s)
  requestId: string;                 // bắt buộc: UUID do agent sinh cho mỗi dòng mới, chống ghi trùng
}
output: { entry: LogworkEntryDto & { workDate: string }; dayEntries: LogworkEntryDto[] }

// update_logwork_entry: input { workDate, lineId, category, content, links? } → output như add
// delete_logwork_entry: input { workDate, lineId } → output { deleted: true; dayEntries: LogworkEntryDto[] }
~~~

Ghi chú thiết kế:

- `category` để `string`, không làm `enum` sinh từ danh sách đang dùng **[suy luận]**. Đặc tả cho phép `tools/list` đổi theo thời gian nhưng cấm đổi theo kết nối, và bản 2026 cho client cache kết quả list theo `ttlMs` (mục 3.1, https://modelcontextprotocol.io/specification/2026-07-28/server/tools mục Capabilities). Admin đổi tên hay ngừng dùng hạng mục thì client đang cache sẽ giữ `enum` cũ, và có thể chặn một hạng mục hợp lệ. Model đọc danh sách từ `get_logwork_context`, server kiểm như bước 5 ở mục 2.2. `update` vốn phải nhận cả hạng mục cũ của dòng, nên đằng nào cũng là `string`.
- Gọi lại `delete_logwork_entry` sau khi lần đầu đã xóa xong mà mất phản hồi sẽ nhận "This logwork line no longer exists." (`handlers/logwork.ts:169`). Mô tả tool nên nói rõ đây là kết quả đã xóa, hoặc server coi "không còn dòng" khi xóa là thành công **[suy luận]**.
- Lỗi nghiệp vụ trả `isError: true` cùng câu thông báo sẵn có của handler, ví dụ "You cannot log work for a future day." hay "This month is closed. Logwork can no longer be changed." (`handlers/logwork.ts:38-41`, `:164`). Model đọc được và tự sửa.
- Mô tả của `add_logwork_entry` nên ghi rõ: `addedAt` là lúc gọi tool và không sửa được; dòng ghi bù sẽ hiện cả ngày nhập (`handlers/logwork.ts:20-24`, ADR 0003 `:13`).
- **Có thể thêm sau:** `add_logwork_entries` ghi nhiều dòng của một ngày trong một lượt, giảm số lần hỏi xác nhận. Không làm ở bản đầu, vì một dòng lỗi giữa chừng sẽ để lại trạng thái nửa vời.
- **Không làm:**
  - đọc logwork của người khác (Head, Admin, CEO đang đọc được trên site), để thu hẹp vùng prompt injection và dữ liệu cá nhân;
  - Sync ClickUp;
  - quyết ngày thiếu logwork;
  - chấm công.

## 8. Rủi ro và an toàn

| Rủi ro | Hiện trạng | Đề xuất |
| :--- | :--- | :--- |
| Agent ghi cho người khác | Ghi chỉ cho chính mình (`router.ts:28-31`, repo khớp `personnel_id`) | `actor` chỉ lấy từ token, input không có `personnelId`. Nếu sau này cần "agent trung tâm ghi cho nhiều người" thì đó là đổi luật nghiệp vụ, cần ADR mới |
| Prompt injection qua dữ liệu đọc về | Dữ liệu đọc về chỉ là dòng của chính người đó và tên hạng mục do Admin đặt | Không mở tool đọc người khác. Trả dữ liệu trong `structuredContent`, không ghép vào câu lệnh. Server không bao giờ mở link (`shared/model/logwork.ts:19`). Rủi ro còn lại nằm ở phía client: nội dung từ nguồn khác (PR, issue) mà agent dùng để soạn dòng |
| Ghi trùng khi gọi lại | Không có chống trùng (mục 2.8). Claude Code tự gọi lại tool có `idempotentHint` khi đứt kết nối, với đúng tham số cũ | `requestId` bắt buộc trong input của `add_logwork_entry`. Thêm cột `request_id` và unique `(personnel_id, request_id)`. Gặp lại `requestId` với cùng nội dung thì trả dòng cũ; cùng `requestId` mà khác nội dung thì từ chối (`isError`), không lặng lẽ trả dòng cũ. Annotation cố định theo tool trong `tools/list`, không đổi theo từng lượt gọi, nên không thể "idempotent chỉ khi có `requestId`" |
| Không biết dòng do agent ghi | Không có cột nguồn | Thêm `source` (`site`/`mcp`) và `token_id`/`client_id`. Trang Logwork có thể hiện nhãn nhỏ "qua agent". Cần anh quyết có hiện ra không (mục 10) |
| Không có nhật ký sửa, xóa dòng | Chỉ có nhật ký lúc ngày thiếu logwork đổi trạng thái | Tối thiểu: log service (`deps.logger`) mỗi lượt ghi qua MCP với `personnelId`, `lineId`, verb, token id. Muốn tra lại được thì cần bảng nhật ký riêng cho logwork |
| Gọi tool quá nhiều | Không có giới hạn | Giới hạn theo token trong bộ nhớ, ví dụ 30 lượt ghi mỗi phút. Một instance nên không cần Redis. Quá giới hạn thì trả `isError`. Đặc tả bắt buộc (mục 3.3) |
| Token bị lộ | Chưa có token | PAT: lưu hash, có hạn, thu hồi được, hiện `last_used_at`, không ghi token ra log. OAuth: access token ngắn hạn, refresh token xoay vòng |
| Người nghỉ việc vẫn còn token | | Mỗi request tra lại `Employee` Active, như `resolveViewer` |
| Dòng "tự khai" do máy viết | Glossary định nghĩa logwork là các dòng nhân viên tự khai (`GLOSSARY.md:132`); ADR 0003 còn chờ BOM xác nhận việc bỏ tính "độc lập" (`:7`) | Câu hỏi chính sách, cần anh chốt (mục 10) |
| Deploy ngay khi merge | Mỗi push `main` là deploy | Cờ `MCP_ENABLED`, mặc định tắt |

## 9. Lộ trình gợi ý [suy luận]

Thang effort như các tài liệu research trước (gồm test, ước lượng thô): **XS** dưới 2 giờ, **S** tới nửa ngày, **M** 1 đến 2 ngày, **L** trên 2 ngày.

1. **Spike (S):** cài `@modelcontextprotocol/server`, mount `createMcpHandler` vào `createServer`. Chạy một tool chỉ đọc với client SDK trong vitest, rồi thử bằng Claude Code. Kiểm: `parsedBody`, client cũ và mới, `Origin`, CSP không ảnh hưởng `/mcp`.
2. **PR 1 (S):** tách lõi `writeLogwork` trả dòng (mục 6.3), dùng chung schema nội dung. Không đổi hành vi trang.
3. **PR 2 (M):**
   - bảng `mcp_tokens`, trang tạo và thu hồi token, middleware `/mcp`;
   - 2 tool chỉ đọc;
   - cờ `MCP_ENABLED`.
4. **PR 3 (M):**
   - 3 tool ghi;
   - cột `request_id` và `source`;
   - giới hạn tốc độ;
   - log service.
5. **Giai đoạn 2 (L), chỉ khi cần claude.ai hoặc ChatGPT cho nhiều người:** AS tự làm (mục 4.2 a). Làm kèm ADR, vì đây là quyết định khó đảo.

## 10. Câu hỏi mở cho anh

1. **Client nào sẽ dùng?** Nếu chỉ Claude Code và VS Code thì PAT là đủ (**khuyến nghị bắt đầu ở đây**). Nếu cần claude.ai (gói Team/Enterprise) hoặc ChatGPT thì phải làm OAuth.
2. **Mỗi người tự chạy agent ghi cho mình, hay một agent trung tâm ghi cho nhiều người?** Khuyến nghị: mỗi người tự ghi, đúng luật hiện tại. Agent trung tâm nghĩa là có danh tính ghi hộ logwork, điều repo đang cấm (`logwork.ts:22-25`), nên cần ADR.
3. **Có cần Microsoft Entra không?** Khuyến nghị: chưa, vì CIMD của Entra còn preview, ChatGPT và VS Code chưa dùng được. Xem lại khi Microsoft đưa ra GA, hoặc khi công ty muốn MFA và Conditional Access cho HR Portal nói chung.
4. **Dòng do agent ghi có cần nhãn riêng trên trang Logwork và trong báo cáo không?** Admin có cần biết khi quyết ngày thiếu logwork không?
5. **Chính sách:** agent tự soạn nội dung (từ commit, PR, lịch) rồi ghi có được coi là "tự khai" không? Hay bắt buộc người dùng duyệt từng dòng trước khi ghi? Nếu bắt buộc duyệt thì nên đặt `requiresUserInteraction` cho cả `add_logwork_entry`, không chỉ cho `delete`.
6. **Hạn của PAT:** đề xuất tối đa 90 ngày. Mỗi người được bao nhiêu token? Admin có xem hoặc thu hồi token của người khác được không?
7. **Có cho agent sửa, xóa dòng do chính người dùng nhập tay trên site không,** hay chỉ dòng do agent tạo?
8. **Có cần tool đọc logwork của người khác cho Head, Admin, CEO** (ví dụ để tóm tắt tuần của Unit) không? Khuyến nghị: không ở bản đầu.

## 11. Nguồn

**Mã nguồn và tài liệu trong repo:** các đường dẫn đã ghi tại chỗ.

**Nguồn ngoài, đã mở trực tiếp ngày 08/12/2026:**

- Đặc tả MCP 2026-07-28, file nguồn trong https://github.com/modelcontextprotocol/modelcontextprotocol/tree/main/docs/specification/2026-07-28:
  - https://modelcontextprotocol.io/specification/2026-07-28/changelog
  - https://modelcontextprotocol.io/specification/2026-07-28/basic/versioning
  - https://modelcontextprotocol.io/specification/2026-07-28/basic/transports/streamable-http
  - https://modelcontextprotocol.io/specification/2026-07-28/server/tools
  - https://modelcontextprotocol.io/specification/2026-07-28/client/elicitation
  - https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization
  - https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization/client-registration
  - https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization/security-considerations
- TypeScript SDK, https://github.com/modelcontextprotocol/typescript-sdk, các file:
  - `docs/serving/hono.md`, `docs/serving/http.md`, `docs/serving/legacy-clients.md`, `docs/serving/authorization.md`
  - `docs/protocol-versions.md`, `docs/servers/tools.md`, `docs/servers/elicitation.md`, `docs/testing.md`
- npm registry:
  - https://registry.npmjs.org/@modelcontextprotocol/sdk
  - https://registry.npmjs.org/@modelcontextprotocol/server
  - https://registry.npmjs.org/@modelcontextprotocol/hono
  - https://registry.npmjs.org/@modelcontextprotocol/node
  - https://registry.npmjs.org/@modelcontextprotocol/client
  - https://registry.npmjs.org/@hono/mcp
- `@hono/mcp` README: https://github.com/honojs/middleware/tree/main/packages/mcp
- Claude Code: https://code.claude.com/docs/en/mcp
- claude.ai:
  - https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp
  - https://support.claude.com/en/articles/11176164-use-connectors-to-extend-claude-s-capabilities
  - https://support.claude.com/en/articles/12489464-use-enterprise-search
- OpenAI:
  - https://developers.openai.com/apps-sdk/build/auth
  - https://developers.openai.com/apps-sdk/deploy/connect-chatgpt
- VS Code:
  - https://code.visualstudio.com/docs/copilot/customization/mcp-servers
  - https://code.visualstudio.com/docs/copilot/reference/mcp-configuration
- Microsoft:
  - https://learn.microsoft.com/en-us/entra/agent-id/client-id-metadata-documents
  - https://learn.microsoft.com/en-us/entra/agent-id/secure-mcp-server-with-entra-id
  - https://learn.microsoft.com/en-us/microsoft-365/copilot/extensibility/plugin-authentication-dynamic-client-registration

**Không mở được trang gốc:** `https://support.claude.com/en/articles/11503834-building-custom-connectors-via-remote-mcp-servers` trả 404. Em dùng các bài claude.ai ở trên thay thế.
