---
name: HR Portal
description: Site chấm công và vận hành nhân sự nội bộ của Tenomad, đọc như màn hình sự kiện của một detector.
colors:
  # Theme tối (bản chuẩn của thế giới, theme của ảnh tham chiếu)
  signal-amber: "#D7B340"
  signal-amber-hover: "#E4C35E"
  void-navy: "#010B14"
  instrument-panel: "#061624"
  raised-panel: "#0B2033"
  sidebar-navy: "#03101B"
  hairline: "#1D2D3C"
  instrument-edge: "#587390"
  readout-white: "#C8D2DA"
  secondary-gray: "#8D99A6"
  muted-gray: "#7A8794"
  steel-blue: "#3F72A3"
  label-blue: "#5B90BC"
  module-steel: "#28567C"
  track-cyan: "#06C0EA"
  nominal-green: "#2FBF80"
  alarm-red: "#E5484D"
  signal-orange: "#F0883E"
  # Theme sáng (mặc định của :root)
  bright-amber: "#F5C431"
  bright-amber-hover: "#E9B51C"
  amber-edge: "#A87C00"
  amber-ink: "#8A5A00"
  amber-pastel: "#FFF4D1"
  amber-deep: "#6B4600"
  sky-white: "#F5F9FC"
  panel-white: "#FFFFFF"
  sky-tint: "#E6F4FB"
  mist: "#EAF2F8"
  haze: "#EEF4F9"
  hairline-light: "#DCE5EE"
  instrument-edge-light: "#7A8EA2"
  ink: "#0A1C2E"
  secondary-gray-light: "#3F566E"
  muted-gray-light: "#56697D"
  steel-blue-light: "#1F63A8"
  module-steel-light: "#B4CADF"
  track-cyan-light: "#00788A"
  track-cyan-pastel: "#DFF5F8"
  track-cyan-deep: "#005F6E"
  nominal-green-light: "#0A7C4D"
  nominal-green-pastel: "#E2F6EC"
  nominal-green-deep: "#075C39"
  alarm-red-light: "#C8202B"
  alarm-red-pastel: "#FDECEC"
  alarm-red-deep: "#A3161F"
  signal-orange-light: "#C2410C"
  signal-orange-pastel: "#FFEDDF"
  signal-orange-deep: "#9A3412"
typography:
  headline:
    fontFamily: "Chakra Petch, ui-sans-serif, system-ui, sans-serif"
    fontSize: "1.5rem"
    fontWeight: 700
    letterSpacing: "-0.01em"
  title:
    fontFamily: "Chakra Petch, ui-sans-serif, system-ui, sans-serif"
    fontSize: "0.9375rem"
    fontWeight: 600
    lineHeight: 1.375
  nav:
    fontFamily: "Chakra Petch, ui-sans-serif, system-ui, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 500
  punch:
    fontFamily: "Chakra Petch, ui-sans-serif, system-ui, sans-serif"
    fontSize: "1.125rem"
    fontWeight: 600
    letterSpacing: "0.025em"
  body:
    fontFamily: "Be Vietnam Pro, ui-sans-serif, system-ui, -apple-system, Segoe UI, sans-serif"
    fontSize: "0.9375rem"
    fontWeight: 400
    lineHeight: 1.55
  label:
    fontFamily: "JetBrains Mono Variable, ui-monospace, SFMono-Regular, Menlo, monospace"
    fontSize: "0.6875rem"
    fontWeight: 500
    lineHeight: "1rem"
    letterSpacing: "0.12em"
  data:
    fontFamily: "JetBrains Mono Variable, ui-monospace, SFMono-Regular, Menlo, monospace"
    fontSize: "1rem"
    fontWeight: 700
    fontFeature: "tnum"
rounded:
  sm: "2px"
  md: "4px"
  lg: "6px"
spacing:
  half: "2px"
  unit: "4px"
  row-y: "10px"
  gap: "12px"
  panel-x: "14px"
  gap-sm: "16px"
  section: "24px"
  gap-lg: "32px"
components:
  button-primary:
    backgroundColor: "{colors.bright-amber}"
    textColor: "{colors.ink}"
    rounded: "{rounded.md}"
    padding: "8px 16px"
    height: "36px"
  button-primary-hover:
    backgroundColor: "{colors.bright-amber-hover}"
  button-punch:
    backgroundColor: "{colors.bright-amber}"
    textColor: "{colors.ink}"
    typography: "{typography.punch}"
    rounded: "{rounded.md}"
    padding: "0 24px"
    height: "64px"
    width: "100%"
  button-secondary:
    textColor: "{colors.steel-blue-light}"
    rounded: "{rounded.md}"
    padding: "8px 16px"
    height: "36px"
  button-outline:
    backgroundColor: "{colors.panel-white}"
    textColor: "{colors.ink}"
    rounded: "{rounded.md}"
    padding: "8px 16px"
    height: "36px"
  input:
    backgroundColor: "{colors.panel-white}"
    textColor: "{colors.ink}"
    rounded: "{rounded.md}"
    padding: "4px 12px"
    height: "44px"
  panel:
    backgroundColor: "{colors.panel-white}"
    textColor: "{colors.ink}"
    rounded: "{rounded.md}"
    padding: "10px 14px"
  panel-label:
    textColor: "{colors.steel-blue-light}"
    typography: "{typography.label}"
  badge-info:
    backgroundColor: "{colors.track-cyan-pastel}"
    textColor: "{colors.track-cyan-deep}"
    typography: "{typography.label}"
    rounded: "{rounded.sm}"
    padding: "2px 8px"
  badge-warning:
    backgroundColor: "{colors.signal-orange-pastel}"
    textColor: "{colors.signal-orange-deep}"
    typography: "{typography.label}"
    rounded: "{rounded.sm}"
    padding: "2px 8px"
  badge-destructive:
    backgroundColor: "{colors.alarm-red-pastel}"
    textColor: "{colors.alarm-red-deep}"
    typography: "{typography.label}"
    rounded: "{rounded.sm}"
    padding: "2px 8px"
  badge-success:
    backgroundColor: "{colors.nominal-green-pastel}"
    textColor: "{colors.nominal-green-deep}"
    typography: "{typography.label}"
    rounded: "{rounded.sm}"
    padding: "2px 8px"
  nav-item-active:
    textColor: "{colors.amber-ink}"
    typography: "{typography.nav}"
    height: "36px"
  table-head:
    textColor: "{colors.muted-gray-light}"
    typography: "{typography.label}"
    height: "40px"
---

# Design System: HR Portal

**Reference image:** `.impeccable/reference/scientific-notation-particle-detector-event-display-hero.webp` (tính từ gốc repo). Đây là hình duy nhất của thế giới này và là neo cho mọi lần build: màu, nhãn, khung panel và vòng detector lấy từ đây. Ảnh là một hero dashboard trên desktop; mọi thứ dưới đây là bản dịch của nó sang app thao tác hằng ngày, ưu tiên điện thoại.

Mọi đường dẫn code trong tài liệu này tính từ `apps/web/`. Tài liệu ghi theo code đã ship ở màn Hôm nay (`src/pages/Today.tsx`), hai màn duyệt đơn (`src/pages/Approvals.tsx`, `src/components/view-cards/ApprovalCard.tsx`), màn Báo cáo (`src/pages/Report.tsx`), màn Overview (`src/pages/overview/`), màn My month (`src/pages/my-month/`) và màn Export timesheet (`src/pages/AdminExport.tsx`). Token gốc nằm ở `src/styles/tokens.css`; component nền ở `src/components/ui/`. Khi tài liệu và code lệch nhau, sửa một trong hai trong cùng PR, đừng để lệch tiếp.

## Overview

**Creative North Star: "The Event Display"**

Mỗi lượt bấm mốc là một event được detector ghi nhận: có mã, có giờ, có trạng thái, và hiện lên đúng chỗ của nó trên vòng đo. App đọc như màn hình điều phối của phòng thí nghiệm: panel viền mảnh, nhãn in hoa giãn chữ kiểu thiết bị đo, số liệu căn cột. Ở theme tối là nền navy gần đen của ảnh; ở theme sáng (mặc định) là nền trắng ngả xanh trời. Không khí chính xác và yên tĩnh; màu chỉ bật lên khi có tín hiệu.

Mật độ ở mức công cụ: bảng và báo cáo dày thông tin như bảng event, còn trang Hôm nay của Member thoáng và chỉ có một việc. Brand không nằm ở trang trí mà ở chi tiết: nhãn mono in hoa, đường dẫn mảnh nối nhãn với dữ liệu, và vòng ngày.

**Chữ ký tái sử dụng: Vòng ngày (Day Ring).** Một mặt đồng hồ 12 giờ (12 giờ ở đỉnh, ca sáng là cung bên trái, ca chiều là cung bên phải), dựng như các lớp detector trong ảnh, từ trong ra: lõi đồng hồ (giờ server `HH:MM:SS` mono, và `GMT+7` ở bản lớn; bản gọn trên điện thoại không ghi vì chữ sẽ nhỏ dưới 8px); vòng thang giờ chia module 15 phút, phần từ đầu ngày làm việc tới giờ hiện tại sáng hơn; cung ca sáng và ca chiều bằng module Module Steel, module đã làm (từ giờ vào tới giờ ra hoặc tới giờ hiện tại) sáng Track Cyan; khối calorimeter ngoài cung; vỏ mảnh ngoài cùng. Kim là giờ hiện tại. Bốn mốc là bốn điểm track. Mốc đã ghi có track thẳng Track Cyan từ mép lõi ra điểm track, nối tiếp bằng đường dẫn mảnh ra callout hai dòng ở một góc cố định (kiểu "MUON CHAMBERS · 2 TRACKS" của ảnh: nhãn Label Blue, giá trị chữ chính, ví dụ `MORNING IN` / `08:04`); ca sáng ở hai góc trái, ca chiều ở hai góc phải. Mốc đang mở là Signal Amber, có quầng và nhịp pulse chậm. Khối calorimeter chỉ xuất hiện khi có dữ liệu: đi muộn là khối Signal Orange phủ từ đầu ca tới giờ vào, 1–3 lớp theo số phút (dưới 15, dưới 30, từ 30); mốc hết hạn là 3 lớp Alarm Red trên module của mốc, luôn kèm chữ. Mọi lớp của vòng phải mang dữ liệu hoặc thang giờ; không có quỹ đạo hạt cong, không vòng amber trang trí. Vòng ngày chỉ dùng nơi có dữ liệu một ngày của một người; không làm hình nền. Ngày không có ca dùng bản giãn của nó cho cả đợt nghỉ, vòng đợt nghỉ (mục Vòng ngày ở Components). Code: `src/components/DayRing.tsx`.

**Key Characteristics:**
- Theme sáng là mặc định và phải tươi tắn (yêu cầu của HR): nền trắng ngả xanh trời, panel trắng tinh, màu nhấn rực. Theme tối là bản chuẩn của thế giới: nền navy gần đen như ảnh.
- Panel phẳng, viền 1px, góc gần vuông; chiều sâu bằng lớp tông màu, không bóng đổ, không glow.
- Ba giọng chữ: display vuông vức cho tiêu đề và nav, chữ nội dung dễ đọc tên tiếng Việt, mono in hoa cho nhãn và mono tabular cho mọi con số giờ.
- Một màu hành động (Signal Amber); cyan, đỏ, cam, xanh lục chỉ mang trạng thái.
- Vòng ngày là chữ ký duy nhất mượn hình detector, và mượn đủ lớp: thang giờ, cung module, calorimeter, track. Dải điểm danh của Overview mượn lại module của nó, mỗi module là một người.

## Colors

Hạn chế (Restrained): neutral ngả navy cùng một màu hành động là amber; các màu trạng thái lấy từ màu track, calorimeter và đèn "NOMINAL" của ảnh. Màu lấy mẫu từ ảnh tham chiếu rồi chỉnh cho đạt tương phản.

Theme sáng là giá trị của `:root`. Theme tối bật khi hệ điều hành ở chế độ tối, hoặc khi người dùng chọn Dark trong menu tài khoản hoặc trang Settings (System / Light / Dark, lưu ở `localStorage`, áp qua `<meta name="color-scheme">`; xem `src/lib/theme.ts`). Theme sáng là bản dịch tươi tắn của theme tối: cùng vai trò màu, nhưng nền sáng và trong, màu nhấn đậm sắc hơn, trạng thái có nền pastel. Trong code luôn gọi màu qua token (`bg-primary`, `text-info`, `border-input`...), không viết hex.

### Primary
- **Signal Amber** (`--primary`; tối #D7B340, lấy mẫu từ nút "EXPLORE LIVE EVENT" của ảnh / sáng Bright Amber #F5C431; hover `--primary-hover` tối #E4C35E / sáng #E9B51C): nền nút hành động chính (gồm nút chấm công), checkbox đã chọn, vùng chọn chữ. Nút đặc amber dùng chữ navy ở cả hai theme (`--primary-foreground`: tối #010B14, 9.8:1 / sáng Ink #0A1C2E, 10.5:1).
- **Amber Edge** (`--primary-edge`; sáng #A87C00, tối trùng Signal Amber): viền 1px của nút đặc amber, viền panel của ca đang mở, viền lựa chọn đang chọn (3.58:1 trên nền sáng).
- **Amber Ink** (`--primary-ink`, `--ring`, `--sidebar-primary`; sáng #8A5A00, tối trùng Signal Amber): chữ và icon amber trên nền (mục nav đang chọn, link), chấm và điểm track của mốc đang mở, vòng focus, con trỏ nhập (5.6:1 trên nền sáng).
- **Amber mềm** (`--primary-soft` / `--primary-border` / `--primary-soft-foreground`; sáng #FFF4D1 / #A87C00 / #6B4600, tối #1F1906 / #5E4C17 / #ECD27F): nền amber nhạt cho badge `primary`. Chỉ dùng cho thứ đang mời bấm (xem The One Signal Rule).

### Secondary
- **Steel Blue** (`--steel`; tối #3F72A3 / sáng #1F63A8): viền nút phụ, chữ display cỡ lớn khi cần nhấn một chữ. Ở theme tối chỉ dùng cho chữ lớn và viền (khoảng 3.6:1 trên panel).
- **Label Blue** (`--label`; tối #5B90BC / sáng trùng Steel Blue #1F63A8): nhãn mục in hoa (`LATEST EVENT`, `RUN SNAPSHOT` trong ảnh; `MORNING SHIFT`, `SHIFT CLOCK` trong app), nhãn nhóm nav, nhãn callout của vòng ngày, module còn lại của vòng đợt nghỉ, chữ nút phụ (tối 5.4:1 trên panel, 4.9:1 trên Raised Panel).
- **Module Steel** (`--module`; tối #28567C / sáng #B4CADF): module chưa sáng của vòng ngày (cung ca, vòng thang giờ; phần thang giờ chưa tới vẽ ở độ mờ 45%) và module đã qua của vòng đợt nghỉ; người chưa check-in trên dải điểm danh của Overview. Chỉ dùng trong ba chỗ này, không dùng cho chữ.

### Tertiary (trạng thái)
- **Track Cyan** (`--info`; tối #06C0EA, lấy mẫu từ track muon của ảnh / sáng #00788A): mốc đã ghi, giờ vừa ghi, thông tin, dữ liệu đã nhận (tối 8.5:1 trên panel).
- **Nominal Green** (`--success`; tối #2FBF80 / sáng #0A7C4D): đã duyệt, đủ công.
- **Alarm Red** (`--destructive`; tối #E5484D / sáng #C8202B; hover `--destructive-hover` tối #EC6A6E / sáng #A91A24): hết hạn, thiếu mốc, từ chối, lỗi, thao tác phá hủy.
- **Signal Orange** (`--warning`; tối #F0883E / sáng #C2410C): cảnh báo (đi muộn, cần xử lý). Khác hẳn Signal Amber để "đi muộn" không trông giống nút hành động, và luôn đi kèm chữ.

Mỗi màu trạng thái có một họ "mềm" cho badge, Alert và các khối trạng thái: nền `--*-soft`, viền `--*-border`, chữ `--*-soft-foreground`. Nền đặc dùng chữ `--*-foreground` (sáng #FFFFFF, tối #010B14).

| Trạng thái | Token | Sáng: nền / viền / chữ | Tối: nền / viền / chữ |
|---|---|---|---|
| Track Cyan | `info-*` | #DFF5F8 / #9FDDE6 / #005F6E | #062228 / #0F5670 / #8FDCF2 |
| Nominal Green | `success-*` | #E2F6EC / #A6E3C5 / #075C39 | #06231A / #145C40 / #7EDDB2 |
| Signal Orange | `warning-*` | #FFEDDF / #FDC59B / #9A3412 | #2A1608 / #6E3B14 / #F6B07C |
| Alarm Red | `destructive-*` | #FDECEC / #F5B9BC / #A3161F | #24090D / #6B1E24 / #F59A9C |

### Neutral
- **Void Navy** (`--background`; tối #010B14 / sáng Sky White #F5F9FC): nền trang, nền thanh trên cùng.
- **Instrument Panel** (`--card`; tối #061624 / sáng #FFFFFF): panel, card, bảng, thanh nav đáy.
- **Sidebar Navy** (`--sidebar`; tối #03101B / sáng #FFFFFF): nền sidebar, tối hơn panel một chút để cột nav lùi lại như cột nav của ảnh.
- **Raised Panel** (`--popover`; tối #0B2033 / sáng #FFFFFF, tách khỏi panel bằng viền Hairline): popover, menu, select. Ở theme tối, `--secondary`, `--muted` và `--accent` cũng là #0B2033, nên mọi nền `bg-muted`, `bg-secondary` và hàng hover `bg-accent` đều là Raised Panel.
- **Sky Tint** (`--accent`, `--sidebar-accent`; sáng #E6F4FB / tối #0B2033): hàng và mục nav đang hover.
- **Mist / Haze** (`--secondary` sáng #EAF2F8, `--muted` sáng #EEF4F9; tối đều #0B2033): nền badge `secondary`, ô icon của trạng thái trống, khối phụ trong panel, nền skeleton.
- **Hairline** (`--border`; tối #1D2D3C / sáng #DCE5EE): đường chia, viền panel. Là màu viền mặc định của mọi phần tử (`src/styles/base.css`).
- **Instrument Edge** (`--input`; tối #587390 / sáng #7A8EA2): viền ô nhập, select, checkbox, nút viền (≥3.7:1 tối, ≥3.0:1 sáng).
- **Readout White** (`--foreground`; tối #C8D2DA / sáng Ink #0A1C2E): chữ chính.
- **Secondary Gray** (`--subtle-foreground`; tối #8D99A6 / sáng #3F566E): chữ phụ, giá trị trong bảng.
- **Muted Gray** (`--muted-foreground`; tối #7A8794 / sáng #56697D): chú thích, placeholder, nhãn cột, giờ ca trong nhãn panel (≥4.5:1 trên nền, panel và raised).
- **Scrim** (`--scrim`; sáng `rgb(10 28 46 / 0.45)` / tối `rgb(1 6 12 / 0.75)`): lớp phủ dưới dialog và sheet.
- **Scrollbar** (`--scrollbar-track` / `--scrollbar-thumb`; sáng #EEF4F9 / #A9B8C6, tối #061624 / #2A3F52).

### Named Rules
**The One Signal Rule.** Signal Amber là màu duy nhất mời bấm. Không dùng amber cho trạng thái, cảnh báo hay trang trí.

**The Hairline Is Not a Boundary Rule.** Hairline (khoảng 1.3:1) chỉ để chia vùng. Mọi control tương tác (ô nhập, select, checkbox, nút viền) phải có viền Instrument Edge trở lên.

**The Red Ground Rule.** Chữ Alarm Red chỉ đặt trên Void Navy hoặc Instrument Panel, không đặt trên Raised Panel (4.2:1, không đạt).

**The Light Fill Rule.** Ở theme sáng, nút đặc Bright Amber luôn có viền Amber Edge (nền amber chỉ 1.6:1 với nền trang). Chữ amber trên nền sáng luôn dùng Amber Ink, không dùng Bright Amber.

**The Fresh Light Rule.** Theme sáng phải trông tươi tắn: nền Sky White và panel trắng tinh, không dùng xám đục hay be; màu nhấn và trạng thái ở độ đậm sắc cao nhất còn đạt AA; badge và Alert trạng thái dùng nền pastel cùng sắc với chữ (chữ trên nền pastel ≥4.5:1). Không phủ mảng màu lớn: sự tươi đến từ nền trong và màu nhấn rực, không từ nhiều màu hơn.

## Typography

**Display Font:** Chakra Petch 500/600/700 (fallback `ui-sans-serif, system-ui, sans-serif`; token `font-display`)
**Body Font:** Be Vietnam Pro 400/500/600/700 (fallback `ui-sans-serif, system-ui, -apple-system, 'Segoe UI', sans-serif`; token `font-sans`)
**Label/Mono Font:** JetBrains Mono Variable (fallback `ui-monospace, 'SFMono-Regular', Menlo, Monaco, Consolas, monospace`; token `font-mono`)

Cả ba có glyph tiếng Việt và tự host qua fontsource (`src/styles/index.css`); tên nhân viên luôn có dấu.

**Character:** Chakra Petch vuông vức như chữ "SEE COLLISIONS" của ảnh, dành cho tiêu đề, nav và nút chấm công. Be Vietnam Pro đọc êm ở cỡ nhỏ trên điện thoại. JetBrains Mono là giọng của thiết bị đo: nhãn, mã, cột số, đồng hồ, và mọi con số giờ.

### Hierarchy
- **Headline** (Chakra Petch 700, 24px, 30px từ `lg`, letter-spacing -0.01em): tiêu đề trang (h1 của PageHeader), sentence case. Mọi h1–h4 mặc định là Chakra Petch 600 (`src/styles/base.css`).
- **Title** (Chakra Petch 600, 15px, line-height 1.375): tiêu đề mốc trong panel ca và tiêu đề card (h2), ví dụ "Morning Check-in". Tiêu đề trạng thái trống và lỗi dùng Chakra Petch 600, 18px.
- **Nav** (Chakra Petch 500, 14px, sentence case; mục đang chọn 600): mục điều hướng sidebar, viết như tiêu đề trang và breadcrumb của trang nó mở. Tên sản phẩm "HR PORTAL" là Chakra Petch 700, 14px, in hoa, letter-spacing 0.3em.
- **Punch** (Chakra Petch 600, 18px, letter-spacing 0.025em): chữ trên nút chấm công, sentence case.
- **Body** (Be Vietnam Pro 400, 15px, line-height 1.55, dòng tối đa khoảng 70ch): nội dung, mô tả, lý do đi muộn. Chữ phụ và dòng trong panel 14px; dòng giờ ca nhỏ 13px. Tên người là Be Vietnam Pro 500.
- **Label** (JetBrains Mono 500, 11px, line-height 16px, in hoa, letter-spacing 0.12em; utility `label-caps`): nhãn nhóm nav, nhãn mục và nhãn panel, tiêu đề cột bảng, chữ badge, mã trạng thái, callout vòng ngày.
- **Data** (JetBrains Mono, `tabular-nums`): mọi `<time>` tự nhận font này qua `src/styles/base.css`. Giờ trong dòng mốc 16px bold; giờ lớn trên thẻ chấm công đầy đủ 24px, 30px từ `sm`, bold; đồng hồ lõi vòng ngày 14px (điện thoại) / 30px (desktop) semibold; giá trị callout 13–14px semibold; số đếm trong sổ báo cáo 15px semibold. Ở báo cáo và Overview, số nằm trong câu giữ font của câu (`tabular-nums`), chỉ ô bảng toàn số mới là mono. Tỷ lệ ở khối đầu trang báo cáo là con số tĩnh cỡ display nên dùng Chakra Petch 600, 32px, 40px từ 48rem; số của Overview cũng vậy: 40px cho số đã check-in, 32px cho tỷ lệ, 24px cho số đếm.

### Named Rules
**The Selective Caps Rule.** In hoa giãn chữ chỉ dành cho tên sản phẩm và Label: nhãn nhóm nav, nhãn mục, tiêu đề cột, mã trạng thái. Mục điều hướng, nút, tiêu đề trang, nội dung và tên người luôn sentence case. Tên tiếng Việt không bao giờ in hoa.

**The Instrument Numerals Rule.** Giờ đang chạy và giờ trong bảng dùng JetBrains Mono để căn cột và không nhảy chữ khi đổi số. Chakra Petch chỉ cho con số tĩnh cỡ display.

## Layout

Điện thoại là chuẩn, như PRODUCT.md quy định (khung kiểm tra 390×844, desktop 1440×900). Một cột; thao tác chính (bấm mốc, duyệt) nằm trong tầm ngón cái, vùng chạm ≥44px. Trang Hôm nay của Member chỉ có một việc chính trên màn hình đầu tiên. Một DOM cho mọi breakpoint; bố cục đổi bằng CSS, không dựng hai bản. Ngoại lệ là các ngày của My month (`src/pages/my-month/Days.tsx`, qua `useWide`): từ `lg` là bảng có sẵn 4 mốc, hẹp hơn là danh sách nút mở từng ngày. Một bên là ô bảng, một bên là nút có phần mở ra, nên CSS không đổi bên này thành bên kia được; dựng cả hai rồi ẩn một thì trong trang có hai bản của cùng dữ liệu.

**Khung app** (`src/components/ui/app-shell.tsx`), đổi ở `md` (768px):
- Dưới 768px: thanh trên cùng cao 56px, dính khi cuộn (nút mở drawer nav rộng 18rem, breadcrumb, avatar mở menu tài khoản; icon mở drawer và mũi tên của avatar thẳng hai lề nội dung 16px); thanh nav đáy cố định, mỗi mục cao ≥56px gồm icon 20px và nhãn ngắn 11px, mục đang chọn có chữ Amber Ink và gạch Amber Ink dày 2px rộng 32px ở mép trên. Nội dung chừa đáy `5.5rem` cộng safe area cho thanh nav đáy. Settings không bao giờ nằm ở thanh nav đáy và không được đếm khi xét nút More; mở nó từ drawer.
- Từ 768px: sidebar trái rộng 16rem, thu về thanh icon 3rem, như cột nav của ảnh. Đầu sidebar cao 56px có BrandMark (logo Tenomad chữ M, vạch xám sáng lên ở theme tối) với "HR PORTAL" và nhãn `ATTENDANCE MANAGEMENT`. Nav chia nhóm (Personal, Management, HR Admin, Analytics), nhãn nhóm là Label in Label Blue, cách nhóm trên 24px và mục đầu của nó 4px; mục cao 36px, cách nhau 2px, để 14 mục của Admin vừa cửa sổ cao 770px (trong drawer điện thoại mục cao 44px, liền nhau). Logo, nhãn nhóm, icon và dòng đáy thẳng một cột cách mép trái 20px. Settings (icon bánh răng) là mục cuối của nhóm Personal, ai đăng nhập cũng có. Đáy sidebar cao 40px, một dòng 12px Muted Gray "All times are Vietnam time (GMT+7)", ẩn khi sidebar thu gọn; vai trò và Unit chỉ nằm ở menu tài khoản. Thanh trên cùng chỉ giữ breadcrumb và menu tài khoản (chọn theme, Sign out; mục Navigation).
- Vùng nội dung: rộng tối đa 72rem (`max-w-6xl`), căn giữa, lề ngang 16px, 32px từ `lg` (1024px); lề trên 24px, 28px từ `lg`.

**Bố cục trang** (mẫu: `src/pages/Today.tsx`): PageHeader, rồi lưới nội dung. Trang Hôm nay một cột trên điện thoại, vòng ngày đứng sau các panel ca để nút chấm công nằm trong màn hình đầu; từ `lg` chia hai cột: cột trái 24rem (28rem từ `xl`, 1280px) chứa vòng ngày dính khi cuộn (cách đỉnh 80px), cột phải co giãn. Cột phải là container: hai panel ca đứng cạnh nhau khi cột rộng từ 42rem (`@2xl`), theo bề rộng cột chứ không theo màn hình. Ngày không có ca giữ nguyên khung này: cột trái là vòng đợt nghỉ, cột phải là `DayOffPanel`, dòng Điểm cần xử lý, đơn chờ duyệt, rồi Ngày lễ sắp tới; không có đợt nghỉ để vẽ thì một cột rộng tối đa 48rem. Form và thẻ chấm công giới hạn bề rộng vừa đọc; bảng và báo cáo dùng hết bề rộng, có thể chia lưới panel như hàng "RUN SNAPSHOT" và "ACTIVE ALERTS" của ảnh. Trang chi tiết đơn (`/duyet/:id`) là container: từ 56rem (`@4xl`) chia cột trái co giãn (panel đơn, panel mốc) và cột phải 22rem (panel quyết định, dính khi cuộn cách đỉnh 80px), hai cột cách nhau 32px; hẹp hơn thì một cột, panel quyết định đứng sau phần cần đọc. Trang báo cáo (`src/pages/Report.tsx`) một cột, các khối cách nhau 24px: khối đầu trang, sổ, lưới và bảng, rồi dòng "Nothing to report" (mục Trang báo cáo ở Components).

**Nhịp khoảng cách:** bội số 4px, cho phép nửa bước 2px trong panel. Giá trị đang dùng: lề ngang panel 14px, dòng trong panel cao 10px trên dưới (14px cho mốc đang mở), khoảng cách giữa panel 12px trên điện thoại và 16px từ `sm`, giữa hai cột 32px, PageHeader cách nội dung 24px. Thiếu chỗ cho tiêu đề PageHeader thì cụm actions xuống hàng dưới và không rộng quá trang; tiêu đề dài hơn cả hàng thì tự xuống dòng. Nhãn mục đặt ngay trên panel nó gọi tên, hoặc làm dòng đầu của panel.

## Elevation & Depth

Phẳng. Chiều sâu bằng lớp tông: Void Navy, rồi Instrument Panel, rồi Raised Panel, mỗi lớp sáng hơn một bậc, cộng viền 1px. Không bóng đổ, không blur, không glow quanh viền hay điểm sáng. Ở theme sáng, nền Sky White và panel trắng tách nhau bằng viền Hairline. Panel cần nổi bật vì trạng thái (ca đang mở) đổi màu viền, không thêm bóng.

**The Flat Instrument Rule.** Một panel nổi lên bằng tông và viền, không bằng bóng. Overlay (dialog, sheet) dùng Raised Panel trên lớp phủ tối, không dùng bóng.

## Shapes

Góc gần vuông, ba bậc từ `--radius` (4px): `rounded-sm` 2px cho badge và checkbox; `rounded-md` 4px cho panel, nút, ô nhập, Alert, dòng chọn; `rounded-lg` 6px (`rounded-xl` cũng là 6px) cho card, trạng thái trống và lỗi, dialog. Panel của thế giới mới dùng 4px, như khung panel của ảnh. Hình tròn chỉ dành cho vòng ngày, điểm track, chấm trạng thái và avatar. Đường dẫn callout là nét thẳng mảnh 1px, gấp khúc vuông góc, kết thúc bằng một chấm nhỏ. Viền nhấn của mục đang chọn là một gạch ngang Amber Ink dưới nhãn (sidebar) hoặc trên icon (nav đáy), không phải pill. Panel ca nghỉ phép dùng viền đứt; trạng thái trống dùng viền đứt Instrument Edge.

## Components

Phần này là chuẩn cho các màn sắp redesign (Employees, Forbidden, NotFound). Mỗi mục có dòng **Mẫu:** trỏ tới file làm chuẩn; component nào còn lệch thế giới thì ghi ở dòng **Lệch đã biết**, và PR redesign màn dùng nó sửa luôn chỗ lệch đó.

### Page header
Tiêu đề trang Chakra Petch 700 (24px, 30px từ `lg`), một badge tùy chọn cạnh tiêu đề, dòng mô tả 14px Muted Gray bên dưới, nhóm nút căn phải từ `sm`. Viền Hairline dưới, cách nội dung 24px. Component tự đặt `<title>` của tab thành `<title> - HR`.
- **Mẫu:** `src/components/ui/page-header.tsx`. Bản gọn trên điện thoại là prop `compact`, dùng ở Today, Logwork và My month: dưới `sm` h1 chỉ còn cho trình đọc màn hình vì thanh trên đã ghi tên trang, bỏ viền dưới, cách nội dung 12px, để thao tác chính lên cao.
- Badge cạnh tiêu đề là badge trạng thái hoặc số đếm, theo mục Badge trạng thái bên dưới.

### Panel và nhãn mono in hoa
Khối dựng chính của thế giới: panel nền Instrument Panel, viền Hairline 1px, góc 4px, không bóng. Dòng đầu panel là nhãn Label (`label-caps`) màu Label Blue, có thể kèm giá trị phụ Muted Gray sau dấu ` · ` (ví dụ `MORNING SHIFT · 08:00–12:00`) và một mã trạng thái Label căn phải. Thân panel là các dòng ngăn bằng Hairline (`divide-y border-t`), lề ngang 14px. Dòng là link thì cao ≥48px, hover Sky Tint, có chevron. Panel đang chứa thao tác mời bấm thì viền Amber Edge. Panel ở trạng thái nghỉ (nghỉ phép) dùng viền đứt và nền `muted` mờ.
- **Mẫu:** `ShiftPanel`, `PendingApprovalsPanel`, `LeavePanel`, `DayOffPanel` và `UpcomingHolidaysPanel` trong `src/pages/Today.tsx`; panel đơn, panel mốc và panel quyết định trong `src/components/view-cards/ApprovalCard.tsx`; utility `label-caps` trong `src/styles/tokens.css`.
- Panel một đơn: dòng đầu là avatar chữ tắt nền `secondary` viền Hairline (không amber), tiêu đề h2 Chakra Petch 600 18px có ô màu loại đơn đứng trước và dòng người nộp Muted Gray bên dưới; bên phải là mã Label Muted Gray (tên loại ngắn ` · #mã`) cạnh badge trạng thái, xuống dòng dưới tên khi panel hẹp hơn 36rem. Không đặt nhãn phía trên tiêu đề (eyebrow). Sau Hairline là các dòng `dl` với nhãn Label bên trái.
- Ô đọc mốc: lưới 2×2 (4 cột khi panel rộng từ 28rem) ngăn bằng Hairline; mỗi ô có nhãn Label kèm chấm 8px (Track Cyan đã ghi, vòng rỗng Muted Gray khi thiếu) và giờ mono 18px Track Cyan, mốc thiếu ghi "—" Muted Gray. Chưa có dữ liệu chấm công thì một dòng chữ Muted Gray sau Hairline đứt.
- Nhãn mục đặt riêng phía trên một vùng (không khung): như dòng `SHIFT CLOCK` · `n/4 RECORDED` trên vòng ngày và `TIME OFF` · `3 DAYS` trên vòng đợt nghỉ ở desktop, nhãn trái Label Blue, số đọc phải Muted Gray, viền Hairline dưới. Tiêu đề section của báo cáo không dùng nhãn này mà dùng Title sentence case.
- Mã trạng thái màu theo nghĩa: Alarm Red cho hết hạn, Track Cyan cho xong, Muted Gray cho chưa tới, chữ chính cho đang mở; cảnh báo cần xử lý dùng Signal Orange kèm icon. Đơn chờ duyệt là hàng việc bình thường, không phải cảnh báo: nhãn Label Blue, tổng số Muted Gray (`6 REQUESTS`), không icon, không badge.
- **Lệch đã biết:** `src/components/ui/card.tsx` (Card) góc 6px, lề 20px; panel mới dùng khung của Today, không dùng Card.

### Trang Overview
Trang `/tong-quan` trả lời hai câu: ai chưa vào ca, và việc gì đang chờ quyết. Các khối gom thành bốn panel cách nhau 24px, theo đúng thứ tự: Right now; Awaiting decision và Operational health; 5-day trend và Unit comparison; Repeat violators và No logwork yet. Tiêu đề khối là h2 Title sentence case như trang báo cáo, không dùng Label in hoa. Dòng mô tả của PageHeader (bản `compact`) ghi phạm vi, ngày và giờ cập nhật. Dải điểm danh là chỗ duy nhất có mảng màu; phần còn lại trầm để nó nổi.
- **Dải điểm danh (`RollCall`):** mỗi người phải chấm công hôm nay là một module như trên cung ca của vòng ngày: cao 36px, rộng tối đa 16px, khe 4px, góc 2px, Module Steel khi chưa check-in, sáng Track Cyan khi đã có mốc In. Module chỉ đếm số người, không gắn với tên. Trên dải là số đã check-in (Chakra Petch 600, 40px) và "of 24 who must punch". Khi có người check-in, module đổi màu trong 300ms. Dải đếm người có mốc In ở ít nhất một ca trong ngày, nên khung In chiều nó vẫn gần đầy; người chưa vào ca chiều nằm ở danh sách bên cạnh.
- **Chưa vào ca:** từ 48rem đứng cạnh dải, hẹp hơn thì ngay dưới. Số 24px, giờ thành ca vắng ("Becomes an absent shift at 08:30"), link "See all", rồi tối đa 8 tên xếp hai cột, ca đứng sau tên Muted Gray. Ca vắng ở đây chỉ của hôm nay nên nhãn là "Undecided absent shifts today", khác "Absent shifts" của Awaiting decision (mọi ngày).
- **Số đếm (`Count`):** tên 13px Secondary Gray, dưới là số Chakra Petch 600, 24px, chi tiết 13px Muted Gray đứng ngay sau số trên cùng hàng, không ngoặc (số 3 rồi "1 graced shift"). Số 0 lùi về Muted Gray và không kèm chi tiết. Không tô màu trạng thái vì server không gửi `tone`.
- **Dòng sổ (`LedgerBlock`):** cùng khung `LedgerRow` của trang báo cáo. Link của khối ("Open Approvals") nằm dưới tiêu đề ở lề trái, khi hẹp thì cùng hàng với tiêu đề, căn phải. Khối không có gì để báo vẫn giữ chỗ bằng một dòng Muted Gray: trang tự tải lại nên khối không được đổi chỗ. Operational health có lỗi thì là Alert `warning`, tên mỗi nhóm là số lỗi của nhóm.
- **5-day trend:** hai tỷ lệ hôm nay (Chakra Petch 600, 32px), cạnh là biểu đồ đường 5 ngày chung một trục, dưới biểu đồ là bảng số từng ngày, cột của bảng thẳng với điểm của ngày đó. Xem "Chart báo cáo".
- **Unit comparison:** `table` Unit, Attendance, On-time; mỗi ô là thanh 8px `chart-neutral` rồi số mono căn phải, để con số dẫn mắt. Từ 56rem bảng đứng cạnh 5-day trend (tỷ lệ 2:3).
- **Mẫu:** `src/pages/overview/`; skeleton là biến thể `overview` của `LoadingState`.

### Trang báo cáo
Một trang đọc từ trên xuống: tình hình chung, rồi các mục cần xem, cuối cùng là những gì không có gì để báo. Không đóng hộp từng section. Bố cục suy từ kiểu section server gửi (`layoutOf`), không từ chữ. Tiêu đề section là h2 Title (Chakra Petch 600, 15px, sentence case như server gửi).
- **Khối đầu trang (`Lead`):** một panel gồm các section `metrics` có xu hướng và `breakdown` đầu tiên. Mỗi tỷ lệ là tên 14px, số Chakra Petch 32/40px kèm sparkline 72×28, dưới là tử/mẫu và kỳ trước 13px Muted Gray. Vùng rộng từ 48rem thì tỷ lệ ở cột trái 17rem, cơ cấu ca bên phải; cơ cấu chỉ một hàng thì từ 56rem hai tỷ lệ đứng cạnh nhau (31rem) để hai bên cao gần bằng nhau.
- **Sổ (`LedgerRow`):** các section số đếm, danh sách, ranking liền nhau chung một panel, mỗi section một dòng ngăn bằng Hairline, lề ngang và dọc 14px. Từ 48rem tiêu đề kèm số mục (mono 13px Muted Gray) đứng ở lề trái 13rem, nội dung bên phải; hẹp hơn thì tiêu đề nằm trên.
- **Bốn cột chung:** số đếm xếp 4 cột đều (2 cột khi nội dung hẹp dưới 42rem), số mono đứng trước tên; số 0 và "—" lùi về Muted Gray; giá trị là chữ hoặc có phần ngoặc thì tên nằm dưới giá trị. Từ 36rem, cột tên của danh sách và ranking rộng đúng một cột đó nên các dòng thẳng nhau.
- **Danh sách:** mục "Tên: nội dung" tách thành tên 500 và nội dung Secondary Gray. Dòng có đơn mang link chữ Label Blue "View request" ở cuối (dưới nội dung khi hẹp), vùng chạm mở rộng quanh chữ. Mục nào cũng ngắn (tối đa 32 ký tự) và không có link thì xếp 2/4 cột. Quá 10 mục thì gập còn 8, mở bằng nút chữ "Show all n" / "Show fewer".
- **Không có gì để báo:** `emptyText` của mọi `list`, `ranking`, `matrix` rỗng gom về một dòng sổ viền đứt "Nothing to report" ở cuối trang, không có khung trống riêng.
- **Mẫu:** `src/pages/Report.tsx`; skeleton cùng khung ở biến thể `report` của `LoadingState` (`src/components/ui/states.tsx`); trạng thái ở `report-states.html`.

### Chart báo cáo
Chart của báo cáo vẽ bằng HTML/SVG trong `src/components/charts.tsx`, không dùng thư viện, màu lấy thẳng từ token nên đổi theme không cần JS. Mark là khối màu đặc phẳng góc 2px, không viền, bóng, gradient hay animation. Màu theo `tone` server gửi: `good` Signal Green, `warning` cam cảnh báo, `critical` Alarm Red, `neutral` `chart-neutral`; không có tone thì là `chart-series` (Label Blue). Không có amber trong chart (The One Signal Rule). Phần trống, rãnh và ca đang mở là `chart-track` (Hairline); vạch so sánh là `chart-target` (màu chữ chính). Bốn token `chart-*` là bí danh của token sẵn có, không thêm màu mới; `chart-neutral` là Instrument Edge ở theme sáng và Muted Gray ở theme tối để đủ 3:1 trên panel. Màu luôn đi kèm chữ: legend có tên và số, ô lưới có mã chữ, mọi chart có câu `summary` trong `figcaption`.
- **Đường 5 ngày (Overview, `TrendChart` trong `src/pages/overview/Trend.tsx`):** cao 128px, đường 2px, chấm 10px viền 2px màu panel, ba vạch ngang Hairline với nhãn mono 11px. Trục tròn 10%, cao ít nhất 20 điểm phần trăm; điểm `null` làm đứt đường. On-time là `chart-series` nét liền, chấm đặc; Attendance là `chart-target` nét đứt (3 9, khe rộng hơn nét), vòng rỗng, vẽ đè lên trên: hai tỷ lệ hay bằng nhau, khi đó On-time vẫn lộ qua khe nét và trong lòng vòng. `chart-neutral` quá gần Label Blue ở theme tối nên không dùng cho đường thứ hai. Màu đi theo tỷ lệ, không theo thứ tự. Số của mọi điểm nằm trong `table` ngay dưới nên không có tooltip.
- **Sparkline:** 72×28 ở khối đầu trang báo cáo, đường 1.5px màu chuỗi, chấm 4.5px ở kỳ đang xem, điểm `null` làm đứt đường; thang theo dữ liệu với khoảng tối thiểu 10% giá trị lớn nhất. Hình `aria-hidden`, các điểm đọc bằng dòng "Trend: …" ẩn.
- **Breakdown (`breakdown`):** thanh xếp chồng, các phần ngăn bằng khe 2px màu panel, phần `open` là rãnh ở cuối. Một hàng thì thanh cao 28px, dưới là từng phần: ô màu 10px, tên 13px Secondary Gray, số Chakra Petch 24px. Nhiều hàng (theo ngày) thì thanh cao 12px chung một thang, từ 36rem số từng phần đứng thành cột cạnh thanh với tên phần ở đầu cột và tổng ở cuối; hẹp hơn thì mỗi ngày ghi các phần khác 0 dưới thanh. Số luôn hiện nên không có nút mở bảng.
- **Ranking (`ranking`):** `ol` trong sổ: tên | thanh 8px không rãnh (dài nhất 40% cột), giá trị 14px chữ chính ngay cuối thanh, rồi ghi chú 13px Muted Gray; giá trị 0 không có thanh. Dưới 36rem thì tên nằm trên thanh.
- **Lưới (`matrix`):** `table` thật, tên là tiêu đề dòng dính trái (rộng 14rem, 8rem dưới 36rem), các cột ca rộng đều nhau, đầu cột gom theo nhóm (ngày, 13px 500) rồi nhãn cột 11px Muted Gray (AM/PM), Hairline dọc giữa các nhóm. Ô là mã mono 11px cao 24px, tràn bề ngang ô: ô bình thường (`good`) chỉ có chữ Secondary Gray, `neutral` nền `muted`, `warning`/`critical` nền mềm cùng chữ mềm, nên vấn đề nổi lên giữa lưới; nghĩa đầy đủ của ô đọc cho trình đọc màn hình và hiện khi rê chuột. `summary` cùng hàng với tiêu đề, legend ở chân panel.
- Kind lạ bị bỏ qua.
- **Mẫu:** `src/components/charts.tsx`; `Breakdown`, `Ranking`, `MatrixSection` trong `src/pages/Report.tsx`.

### Tuần logwork và dòng logwork
Trang Logwork (`/logwork?week=YYYY-Www`) là một tuần ISO của một người, đúng tuần của Bản lưu ClickUp; không có `?week=` là tuần này. Thứ tự theo việc chính: PageHeader (bản `compact`), khu bản nháp chờ xác nhận, bộ chọn người (Head, Admin, CEO; nhãn dài cắt bằng dấu …; đang tải danh sách thì ô đứng sẵn chỗ, trống và khóa), rồi panel tuần và các ngày. Link tháng cũ `/logwork/YYYY-MM` (agent MCP, bookmark) mở tuần cuối tháng đó, giữ `#day-…` và `?person=`. Tuần vắt hai tháng tải cả hai tháng; ngày 1 trước 10:30 tải thêm tháng trước vì tháng đó chưa chốt. Từ `lg` chia hai cột: cột trái 20rem là panel tuần (dính khi cuộn, cách đỉnh 80px) và ngay dưới là panel Sync ClickUp (khi có); cột phải là các ngày. Hẹp hơn thì một cột: panel tuần, các ngày, panel ClickUp. Dòng mô tả của PageHeader ghi hạn sửa của tháng này, kèm tên tháng vì tuần đang xem có thể thuộc tháng khác, hoặc báo tháng đã chốt. Màu trạng thái chỉ có ở dải ngày của tuần và ở ngày thiếu logwork; phần còn lại của trang trầm để hai chỗ đó nổi.
- **Panel tuần:** panel nền `card`, các phần ngăn bằng Hairline: thanh chuyển tuần, dải ngày, ngày thiếu logwork ở tuần khác. Hiện ngay khi mở trang: đang tải hoặc tải lỗi thì các ô chỉ có thứ và số ngày, không màu, không link, nên vẫn chuyển tuần được và panel không đổi chỗ khi dữ liệu về. Mỗi tuần là một hàng: mã tuần (`W51`) mono 12px ở cột trái 28px, rồi lưới mỗi thứ một cột, khe 6px. Mọi hàng chung một lưới Thứ 2–Thứ 6, thêm cột Thứ 7, CN chỉ khi có ngày làm thay (có trong `days`), nên ngày nào cũng thẳng cột thứ của nó.
- **Thanh chuyển tuần:** nút viền tuần trước, nhãn `14/12 – 20/12` mono 14px 600, nút viền tuần sau khóa ở tuần này, rồi nút ghost "This week" chữ Label Blue thẳng lề phải khi đang xem tuần khác. Nút trước, sau 44×44 trên điện thoại, 36px từ `md`. Đổi tuần là đổi `?week=` nên Back của trình duyệt về lại tuần trước đó.
- **Dải ngày:** hàng của tuần đang xem, mã tuần đậm. Mỗi ô cao 48px (44px từ `md`), góc 2px, trong ô là tên thứ 11px in hoa và số ngày mono đậm. Ngày nhập logwork là link tới ngày đó (thay URL, không thêm lịch sử), nền mềm theo trạng thái: `info` đã có dòng, `warning` chưa có kèm chấm tròn 6px đè lên góc trên phải của viền (không phân biệt chỉ bằng màu; đặt ở đó thì không chạm tên thứ khi dải có 7 cột), viền đứt nền `muted` cho nghỉ phép; hôm nay gạch chân số ngày và có `aria-current="date"`. Ngày chưa tới chỉ có chữ Muted Gray, không phải link; ngày đã qua mà không nhập logwork (lễ, trước ngày vào làm) là link chữ Muted Gray không nền, tới ngày đó ("No logwork needed"). Tên đọc của ô gồm thứ, ngày/tháng và trạng thái ("Wed 9/12: no logwork").
- **Ngày thiếu logwork ở tuần khác** (chỉ các tháng còn sửa được): dòng chữ Signal Orange kèm icon ("2 days with no logwork in other weeks"), rồi mỗi tuần một hàng, tuần mới nhất trước, mã tuần Muted Gray. Mỗi ngày thiếu là một ô viền Instrument Edge chỉ ghi số ngày mono đậm, cao 36px trên điện thoại (vùng chạm 44px), 32px từ `md`; dẫn tới tuần của ngày đó và cuộn tới ngày, tên đọc đủ thứ và tháng ("Thu 10/12"). Ô không tô cam: dòng chữ đã nói trạng thái, người thiếu nhiều ngày không thấy cả cột màu cảnh báo. Ngày thiếu trong tuần đang xem đã có ô trên dải ngày nên không nhắc lại.
- **Các ngày của tuần:** mới nhất trước, mỗi ngày một panel nền `card`, cách nhau như mọi panel. Panel hôm nay viền Amber Edge khi thêm dòng được (chủ, tháng chưa chốt). Người ghi tự nguyện (ADR 0013) có một Alert `info` ngay trên ngày đầu. Dòng đầu của mỗi ngày cao từ 56px, không có nền riêng: ngày dạng dài không có năm, Chakra Petch sentence case (năm vẫn có cho trình đọc màn hình), badge "Today" ở hôm nay, dưới là mã trạng thái Label Muted Gray không icon (`n LINES`, `NO LINES YET` cho hôm nay chưa có dòng, `ON LEAVE`, `NO LOGWORK NEEDED`); riêng `NO LOGWORK` là Signal Orange kèm icon. Tháng đã chốt thêm icon khóa và `CLOSED`. Các dòng logwork gập lại được để trang ngắn: chỉ hôm nay mở sẵn, ngày khác còn dòng đầu với số dòng. Cả dòng đầu (trừ nút thêm dòng) là nút gập, mũi tên 16px Muted Gray sau tiêu đề ngày, xoay 180° khi mở; ngày chưa có dòng không có mũi tên. Thêm dòng vào ngày đang gập thì ngày đó mở ra; thông báo của lượt ghi nằm ngoài phần gập. Nút thêm dòng căn phải dòng đầu, độ nổi theo nhu cầu: hôm nay là nút amber "+ Add line" (khi có bản nháp thì secondary, để "Confirm all drafts" là nút amber duy nhất), ngày thiếu logwork là nút secondary có chữ, ngày còn lại là icon ghost "+" Muted Gray (nhãn và tooltip "Add line") thẳng cột với icon xóa của các dòng; cao 44px trên điện thoại, 32px từ `md`. Nút mở dialog form; thêm xong dialog vẫn mở, form trống, giữ dự án vừa chọn để ghi dòng tiếp, lỗi của server hiện ngay trong dialog. Đường dẫn có `#day-…` (ô ở panel tuần, link của agent) thì mở ngày đó, cuộn tới và đưa focus vào ngày. Tháng đã chốt thì không có nút thêm, sửa, xóa.
- **Dòng logwork:** lề ngang 14px như panel, cả dòng chỉ có hai lề trái: chữ không có icon và icon đầu dòng (rộng 14px) ở lề 14px, chữ sau icon (mọi hàng link, "Details") và ý của danh sách trong Chi tiết cách lề đó 20px. Dòng đầu là giờ thêm mono 12px Muted Gray (`HH:MM`, dòng ghi bù thêm ngày `dd/mm HH:MM`), dự án 12px đậm 500 Secondary Gray, rồi nút sửa, xóa căn phải cùng hàng: icon ghost Muted Gray, vùng bấm 44px trên điện thoại, 36px từ `md`, lề âm để hàng không cao thêm và icon cuối thẳng lề phải. Nội dung ở dưới là tiêu đề của dòng: 14px đậm 600 màu chữ chính, cùng cỡ và độ đậm với tiêu đề mục của Chi tiết (khác màu), dùng hết bề ngang; rồi các link 12px Track Cyan, cách nhau 16px, sau một icon link chung cho cả nhóm, mỗi link cao 24px trên điện thoại, chữ rút gọn (`PR #n` cho pull request GitHub, còn lại host và đường dẫn rút gọn), mở tab mới; nhãn dài xuống dòng sau dấu "/" cuối hoặc ở dấu gạch nối, không cắt giữa chữ. Dòng có Chi tiết thì dưới link là nút "Details" 12px Muted Gray, mũi tên sang phải xoay xuống khi mở (chữ thành màu chính), vùng bấm 44px trên điện thoại (lề âm để dòng không cao thêm), 28px từ `md`; Chi tiết mặc định thu gọn và mở ngay dưới nút, nên mở ra không đẩy link đi xa. Khi mở, nút có một Hairline ở dưới và dính ngay dưới header trang (nền đặc, cùng màu panel chứa dòng) tới hết Chi tiết, để đóng được từ giữa Chi tiết dài; đóng xong thì cuộn về đầu dòng nếu đầu dòng đã khuất. Chi tiết là chữ thuần, hiện theo cấu trúc người viết đã gõ (`parseDetail` trong `src/lib/logwork-detail.ts`): chữ 14px Secondary Gray dùng hết bề ngang, không rãnh, không vạch nối. Dòng mở bằng nhãn ngắn (`Kết quả:`, tối đa 4 từ) mở một mục: nhãn thành tiêu đề (`h3`) 14px đậm 600 Label Blue trên dòng riêng, bỏ dấu ":"; mọi dòng sau đó tới nhãn kế tiếp thuộc mục này. Gạch đầu dòng (`-`, `*`, `•`) và ý đánh số thành danh sách: chấm vuông 4px Instrument Edge thẳng tâm mũi tên của nút, hoặc số mono Muted Gray; chữ xuống dòng thẳng hàng chữ đầu ý, ý thụt lề lùi thêm 20px. Nhãn trong ý (`turnstile.tsx:`) giữ dấu ":", màu chữ chính đậm 500, nhẹ hơn tiêu đề mục một bậc. Các mục cách nhau 16px, các khối trong mục 6px, dòng trống thành 10px. Mã và đường dẫn có gạch nối (`AU-07`, `/quen-mat-khau`) xuống dòng nguyên cụm. Không phải markdown: Chi tiết không có chữ đậm, link hay HTML. Dòng không có trạng thái. Sửa dòng mở dialog như thêm; nút gửi trong dialog là nút amber khi gửi được, `outline` disabled khi còn khóa (mục Buttons). Form thêm, sửa có ô Links (mỗi link một dòng); link không phải `http(s)` hiện lỗi dưới ô và khóa nút gửi. Dòng này dùng chung với logwork của Check-out chiều trên Today.
- **Logwork trên Today:** một hàng ở cuối mốc Check-out chiều, ngăn bằng Hairline: nhãn `TODAY'S LOGWORK · n ITEMS` bấm để mở danh sách (mặc định thu gọn; panel hẹp dưới 25rem thì số dòng xuống dưới nhãn) và nút ghost "+ Add line" chữ Label Blue, thẳng mép phải, cao 44px trên điện thoại, 32px từ `md`. Người phải logwork chưa có dòng nào thì chỗ số dòng là `AT LEAST 1 LINE NEEDED` Signal Orange, không dùng khối Alert: hàng này phải nhẹ hơn nút Check-out. Form chỉ nằm trong dialog, để Today ngắn. Thêm xong dialog vẫn mở như trang Logwork. Đóng dialog khi còn chữ thì chữ được giữ (nút chân là "Close", không phải "Cancel"): dưới hàng hiện "Not added yet:" kèm nội dung cắt một dòng, và lượt Check-out gửi kèm dòng đó. Nút vẫn là "+ Add line", không đổi nhãn theo trạng thái; bấm thì mở lại form còn chữ. Mẫu: `LogworkEditorBlock` và `useAddLine` trong `src/components/view-cards/LogworkEditor.tsx`.
- **Khu bản nháp:** chỉ chủ thấy, chỉ khi có bản nháp. Bản nháp không thuộc ngày hay tuần nào nên khu này đứng trên panel tuần, giống nhau ở mọi tuần. Panel viền đứt Instrument Edge nền `muted` (chưa phải logwork), nhãn `AWAITING CONFIRMATION · n DRAFTS` (số Muted Gray: bản nháp là việc đang chờ, không phải cảnh báo), dòng mô tả, nút amber "Confirm all drafts" căn phải (khi có bản nháp đây là nút amber duy nhất của trang: xác nhận bản nháp là việc đang chờ); panel hẹp dưới 36rem thì nút xuống dưới chữ, tràn ngang cao 44px. Mỗi bản nháp hiện như một dòng logwork, nút icon xác nhận (chữ chính), sửa, bỏ (Muted Gray) cùng hàng giờ và dự án ở mọi cỡ màn.
- **Panel Sync ClickUp:** chỉ chủ thấy, theo tuần đang xem của trang. Hiện khi người đó đang bật Sync ClickUp hoặc tuần đã có kết quả sync; còn lại không có panel và không để ô trống. Đang tải thì không hiện gì, để panel không nháy ra rồi mất; tải lỗi thì là `ErrorState` kèm Retry trong panel. Dòng đầu là nhãn `SYNC TO CLICKUP` và link "Manage in Settings" căn phải, không có công tắc; rồi kết quả lần sync gần nhất của tuần ("Synced W51 on 18/12/2026 16:30.", mã tuần viết như ở panel tuần), cạnh đó là nút sync tay ghi mã tuần đang xem ("Sync W53"; chỉ khi server báo tuần sync được), và link các task. Nút và link "Manage in Settings" cao 44px trên điện thoại, 32px từ `md`.
- **Mẫu:** `src/pages/Logwork.tsx`; `LineForm`, `EntryRow` trong `src/components/view-cards/LogworkEditor.tsx`; skeleton các ngày là biến thể `logwork` của `LoadingState` (ba panel ngày đang gập; panel tuần hiện thật, không có skeleton); trạng thái ở `logwork-states.html`.

### My month
Trang My month (`/cong-cua-toi?month=YYYY-MM`) là công của chính người xem trong một tháng, chỉ xem; không có `?month=` là tháng này. Chỉ người phải chấm công có trang này. Mỗi khối của trang là một component riêng trong `src/pages/my-month/`.
- **Chuyển tháng:** ở `actions` của PageHeader (bản `compact`): nút viền trước, sau (44×44 trên điện thoại, 36px từ `md`), giữa là tên tháng rộng cố định để hai nút đứng yên. Hết chỗ đi (tháng đầu tiên, tháng này) thì nút khóa chứ không biến mất. Xem tháng khác thì có nút ghost "This month" chữ Label Blue, nằm ngoài hai nút đó. Đổi tháng là đổi `?month=` nên Back về lại tháng trước đó.
- **Tháng đã chốt:** mô tả của PageHeader đổi thành lúc chốt và "HR's timesheet is the final version.", không dùng Alert vì không có gì phải làm.
- **Tóm tắt tháng (`SummaryBlock`):** panel đầu tiên của trang, mọi số lấy từ bảng công. Dòng đầu là h2 Title "Month summary"; tháng chưa chốt có thêm badge `outline` "Provisional" và "Can change until …" Muted Gray. Dưới là các ô ngăn bằng Hairline: số công (Chakra Petch 600, 40px) với số ca chờ ngay cạnh và các mã khác 0 ở dưới (badge như ở danh sách ngày, kèm số); rồi "Minutes counted", "Days deducted" (24px, số 0 Muted Gray) và "Grace this week" ghi bằng chữ. Số không tô màu trạng thái. Từ 48rem các ô đứng một hàng; hẹp hơn thì số công và Ân hạn chiếm cả hàng, hai số ở giữa đứng cạnh nhau. Điều không còn nghĩa (số phút tới bậc sau khi tháng đã chốt, Ân hạn ở tháng khác) thì không có, không ghi "—".
- **Điểm cần xử lý:** đứng trên các ngày, chỉ khi tháng chưa chốt. Mỗi tháng một panel: nhãn `TO FIX BEFORE 10:30, 01/01` Signal Orange có icon tam giác, số điểm căn phải Muted Gray; tháng khác tháng đang xem (sáng ngày 1) thì nhãn mở đầu bằng tên tháng và panel đó đứng trước. Mỗi điểm một dòng: ngày và ca chữ 500, rồi chuyện gì và việc làm được ("Out is missing. Ask Admin to add it.") Secondary Gray, không tô màu từng dòng; hẹp hơn `sm` thì câu xuống dưới ngày. Chỉ ngày thiếu logwork có nút, secondary "Add logwork" (44px trên điện thoại, 32px từ `md`), vì các điểm khác phải nhờ Admin. Không có gì để sửa thì panel còn một dòng "Nothing to fix before 10:30, 01/01." với dấu check xanh, không có heading. Mẫu: `Issues.tsx`.
- **Điểm cần xử lý trên Today:** một dòng ngay dưới các panel ca (ngày nghỉ: dưới `DayOffPanel`), trên đơn chờ duyệt: panel cao 48px, cả dòng là link mở My month, icon tam giác Signal Orange, "2 items to fix before 10:30, 01/01" chữ chính 500, chevron Muted Gray. Chỉ icon có màu, và không có nút amber, để nút chấm công vẫn nổi nhất. Mẫu: `IssuesLink` trong `src/pages/Today.tsx`.
- **Các ngày:** một panel, mới nhất trước, nhóm theo tuần bằng dải nhãn `W50 · 07/12 – 13/12` nền `muted` chữ Label Blue (luôn cả tuần ISO, kể cả phần thuộc tháng khác). Từ `lg` là `table`: mỗi ngày một dòng với In, Out, Code của từng ca và cột Counted; phút muộn nằm dưới mốc In, phút về sớm dưới mốc Out; cuộn trang thì đầu bảng dính ngay dưới thanh trên cùng. Hẹp hơn thì mỗi ngày là một nút cao ít nhất 44px: ngày, mã từng ca với phút của ca đó, mũi tên; bấm hoặc dùng bàn phím để mở 4 mốc ngay dưới, trên nền `muted`.
- **Mã của ca:** đúng mã của bảng công. `X` là chữ Secondary Gray không viền để ngày bình thường lùi lại; `P`, `Ô`, `KL`, `L`, `Ro` dùng màu của `SHIFT_STATUS_BADGES`; ca chưa có mã là badge viền ghi chữ `PENDING`.
- **Phút:** "20 min late", "25 min early" 13px Signal Orange. Số phút bị tính là "min counted": cột Counted có số ở mọi ngày có phút muộn hoặc về sớm; trên điện thoại chỉ ghi dưới ngày, Muted Gray, khi khác tổng phút muộn và về sớm.
- **Mốc:** giờ mono 14px, chưa có là "—"; dưới giờ là "Recorded by Admin" Muted Gray khi được chấm hộ và ghi chú mốc của chính người đó sau icon ghi chú.
- **Điều Admin đã quyết:** mỗi điều một dòng: "Morning", "Afternoon" hoặc "Full day", rồi badge: `success` `GRACE APPROVED`; `destructive` `GRACE REJECTED`, `UNEXCUSED ABSENCE`, `TIME-RULE BREACH`, `MISSING LOGWORK` (kèm "Rejected by Admin"); `info` `LEAVE (P)`, `UNPAID LEAVE (KL)`; `outline` `WAITING FOR ADMIN` (kèm "Grace request"). Ghi chú từ chối đi sau chữ "Note from Admin:" Muted Gray, không dùng icon ghi chú vì icon đó là lời của chính người xem. Từ `lg` nằm ngay dưới 4 mốc trong cùng ô ngày; trên điện thoại nằm dưới 4 mốc khi mở ngày, và ngày chưa mở có icon bảng kẹp 14px Muted Gray cạnh ngày. Ngày không có gì được quyết thì không thêm gì.
- **Mẫu:** `src/pages/my-month/MyMonthPage.tsx`, `Days.tsx` và `Decisions.tsx` cùng thư mục; skeleton là biến thể `my-month` của `LoadingState`; trạng thái ở `my-month-states.html`.

### Màn chấm hộ
Trang Chấm hộ (`/admin/cham-ho`) để Admin thêm hoặc sửa một mốc sau khi khung đã đóng, cho một người hoặc cho mọi người còn thiếu mốc đó. Chế độ, người, ngày và mốc nằm trên URL (`mode=all`, `personnelId`, `workDate`, `slot`), nên link "Chấm hộ" của ca vắng ở Duyệt đơn mở đúng người, ngày và mốc. Không dùng toast: kết quả, lời từ chối và lỗi của server hiện trong panel quyết định, ngay chỗ nút gửi.
- **Thanh công cụ:** ngay dưới PageHeader, cùng khung `ReportToolbar`: bên trái nhóm hai `PeriodLink` "One person" / "Everyone" có icon (đổi chế độ giữ người và ngày); bên phải ô chọn nhân viên (chỉ ở One person) và ô ngày mono khóa các ngày sau hôm nay (`max` của `DatePicker`; ngày trên URL sai hoặc sau hôm nay thì lấy hôm nay). Container hẹp dưới 56rem thì thành hai dòng: nhóm chế độ chia đôi, dòng dưới là ô nhân viên co giãn cạnh ô ngày rộng 11rem; dưới 28rem mỗi ô một dòng. Cách phần dưới 24px.
- **Ô chọn nhân viên:** combobox mở Popover, ô tìm ở đầu lọc theo mã hoặc họ tên không phân biệt dấu. Mỗi dòng là họ tên 500, mã mono và Unit Muted Gray; người đang chọn có dấu check Amber Ink. Mũi tên lên xuống để trỏ, Enter để chọn; dòng đang trỏ nền Sky Tint, theme tối dùng Hairline vì `accent` trùng nền popover (như mục của `Select` và `DropdownMenu`).
- **Chưa chọn ai:** phần "Missing punches on Wed 09/12" tràn cả bề ngang, dựng từ bảng ngày đã tải: bảng những người còn thiếu mốc, cột gom theo ca như bảng Attendance detail, mốc đã ghi là giờ mono Secondary Gray, mốc thiếu là nút secondary "Record" mở thẳng form của đúng người và mốc đó; tên là link tới người đó. Không liệt kê ca nghỉ (P, Ô, KL, L; ô ghi mã ca) và ca hôm nay chưa có trạng thái (khung bấm còn mở). Hẹp dưới 42rem thì xếp chồng: tên, rồi lưới hai cột AM In / AM Out / PM In / PM Out, nút cao 44px. Không ai thiếu, Ngày lễ hoặc cuối tuần thì một khung viền đứt nói lý do và chỉ sang ô tìm kiếm.
- **Các ca của một người:** cột trái của lưới hai cột như `/duyet/:id`. Tiêu đề "Punches on Wed 09/12" (h2 Chakra Petch 600, 18px, không in hoa), dòng dưới gồm số mốc đã ghi và bước tiếp theo, link "Missing punches" về danh sách căn phải. Mỗi ca một panel như panel chi tiết của Attendance detail: tên ca (Title), badge trạng thái, thanh giờ (`src/components/ShiftBar.tsx`), rồi hai ô mốc In bên trái, Out bên phải, thẳng với hai đầu thanh giờ ở mọi bề rộng.
- **Ô mốc:** cả ô là một radio (không vẽ vòng tròn radio), viền Instrument Edge, thiếu mốc thì viền đứt. Dòng đầu là chấm 8px (Track Cyan đã ghi, vòng rỗng khi thiếu, Amber Ink đang điền), In / Out, và việc sẽ làm căn phải ("Record" Amber Ink, "Replace" Muted Gray); dưới là giờ mono 24px (thiếu là "—") và dòng nguồn 13px. Ô đang chọn nền amber mềm, viền Amber Edge 2px, dấu check, giờ mới, và "Not saved yet" hoặc "Replaces 08:47, not saved yet". Mốc vừa ghi nền Track Cyan mềm, dòng "Proxy punch by you, just now".
- **Xem trước trên thanh giờ:** điểm nhấn duy nhất của màn. Gõ giờ tới đâu thanh giờ đổi tới đó: kim Amber Ink cao 16px ở giờ mới, phần giờ sẽ đổi so với bản ghi là Signal Amber, phần không đổi vẫn Track Cyan. Amber ở đây là mốc đang điền, cùng nghĩa với mốc đang mở của vòng ngày, không phải trạng thái; đang sửa In thì bỏ phần Late vì server sẽ tính lại. Kim trượt 150ms, chỉ khi `motion-safe`.
- **Panel quyết định:** cột phải 22rem, dính khi cuộn; hẹp thì đứng sau các ca, chọn mốc xong trang cuộn tới form. Tiêu đề là việc sẽ làm ("Record Morning Out", "Replace Morning In"; Chakra Petch 600, 18px), mô tả "For {họ tên} on {ngày}". Chưa chọn mốc thì chỗ này là một khung viền đứt. Ô giờ cao 48px, chữ mono 20px. Giờ mặc định là giờ bắt đầu ca (In) hoặc giờ kết thúc ca (Out), gợi ý dưới ô nói vậy; giờ ngoài ca, hay sau giờ hiện tại khi ngày là hôm nay, chỉ hiện Alert `warning`, không chặn. Lý do bắt buộc, tối đa 500, có bộ đếm, giữ nguyên khi đổi người hay ngày. Ghi đè mốc tự bấm thì có Alert `destructive` báo bản ghi thiết bị sẽ bị xóa. Nút amber `lg` tràn ngang ghi đúng việc sẽ làm ("Record Morning Out at 12:00", "Replace Morning In with 08:00"). Ghi xong, Alert `success` nhận focus, panel bỏ viền Amber Edge, dưới là link về danh sách thiếu mốc và link sang Attendance detail; mốc của người và bảng ngày cùng tải lại. Nút "Remove {mốc}" (chỉ với mốc chấm hộ) theo mẫu Từ chối, tách khỏi nút chính bằng Hairline.
- **Everyone:** cùng khung hai ca, tên ca kèm giờ ca, không có thanh giờ. Mỗi ô mốc ghi số người thiếu (mono 24px), meter 6px Track Cyan của số đã ghi và "m of n recorded", không tính người có mã nghỉ P, Ô, KL, L; mốc không ai thiếu bị khóa, nền `muted` ("All n recorded"). Chọn mốc thì thêm panel "2 people get Morning In at 08:00" (họ tên, mã; giờ đổi theo ô Time) và "Already recorded, no change" (họ tên, giờ), hai cột từ 36rem, quá 10 thì gập, chân panel ghi "People on leave that day are skipped.". Nút gửi mở Dialog xác nhận nêu số người, mốc, giờ, ngày và lý do; kết quả là các dòng server trả. Ngày lễ hoặc cuối tuần: phần mốc chỉ còn khung viền đứt nói lý do, panel quyết định theo mẫu Bị khóa (Alert `warning`, nút viền "Record punch for everyone" kèm icon khóa).
- **Mẫu:** `src/pages/AdminProxy.tsx`; skeleton là biến thể `proxy` và `proxy-list` (chưa chọn ai) của `LoadingState`; trạng thái ở `proxy-states.html`.

### Export timesheet
Trang `/admin/xuat-cong`: xuất file bảng công một tháng, và Sync Bảng giờ. Form đứng trước để nút xuất và kết quả nằm trong màn hình đầu của điện thoại; từ 56rem (`@4xl`) chia cột trái 22rem (form) và cột phải co giãn (file gồm gì), cách nhau 32px.
- **Form:** panel viền Amber Edge: hai nút chọn nhanh This month / Last month (`aria-pressed`, đang chọn thì viền Amber Edge nền amber mềm; chữ 13px để hai nút đứng cạnh nhau, 44px trên điện thoại, 36px từ `md`), ô tháng `MM/YYYY` chữ mono, nút `lg` tràn ngang. Kết quả hiện ngay dưới nút, không có toast: "Generating…", khối `success` mềm kèm link mở file, hoặc Alert `destructive`. Mỗi lúc một nút amber: xuất xong thì nút xuất thành `outline`, link mở file là nút amber. Đổi tháng thì bỏ kết quả cũ.
- **File gồm gì:** panel có tên tháng (h2, 18px), trạng thái theo Chốt tháng căn phải (`NOT STARTED` Muted Gray, `IN PROGRESS` chữ chính, `CLOSED` Track Cyan) và một đoạn nói file phủ tới đâu, khi nào cần xuất lại. Cuối panel là ba sheet: tên mono đúng như trong file, bên cạnh là nội dung.
- **Dải tháng** (điểm nhấn duy nhất của màn): mỗi cột một ngày, hai hàng AM / PM như các cột của sheet `Monthly_Detail`; module cao 20px, khe 2px. Ngày có mã trong file là Track Cyan, Ngày lễ nền `info` mềm có viền, ngày chưa tới là `chart-track`, cuối tuần chỉ là vạch 2px nên các tuần tách nhau; Ngày làm thay tính như ngày thường. Hôm nay có gạch 2px chữ chính dưới cột (không amber). Panel hẹp dưới 36rem chỉ ghi số ngày đầu mỗi tuần. Hình `aria-hidden`; legend 13px có tên và số ngày của từng loại là bản đọc được. Đang tải lịch nghỉ hoặc chưa có tháng thì vẽ rãnh trống cùng cỡ; không tải được lịch thì thay bằng một dòng báo và nút Retry, không vẽ theo T2–T6.
- **Mẫu:** `FileContents`, `MonthStrip` trong `src/pages/AdminExport.tsx`; khối kết quả là view `exportReady` trong `src/components/ViewCard.tsx`.

### Settings
Trang `/cai-dat`: Cài đặt cá nhân của người xem, rồi trạng thái các Kết nối hệ thống. Một trang, các mục xếp dọc ngăn bằng Hairline, không có tab. Mục người xem không dùng được thì không hiện, không để khung khóa.
- **Khung một mục** (`SettingsSection`): tên mục (h2 Chakra Petch 600, 18px) và một đoạn mô tả 14px Muted Gray bên trái, nội dung bên phải; đệm trên dưới 24px. Container từ 48rem (`@3xl`) chia cột trái 16rem và cột phải co giãn, cách nhau 32px; hẹp hơn thì xếp chồng, cách nhau 12px.
- **Appearance** (mọi người): ba ô System / Light / Dark luôn nằm một hàng, System ghi kèm theme hệ điều hành đang dùng. Mỗi ô có trang Today thu nhỏ ở trên (cao 64px trên điện thoại, 96px từ `sm`), radio và tên ở dưới. Hình thu nhỏ dùng token thật của theme đó nhờ `data-theme-preview` trong `src/styles/tokens.css`, không chép mã màu; ô System chia đôi, trái sáng phải tối. Ô đang chọn chỉ có viền Amber Edge 2px, không có nền amber mềm như `ChoiceRow`, để màu trong hình giữ đúng. Chọn là áp dụng ngay, không có nút lưu; menu tài khoản luôn cùng giá trị.
- **AI agents** (người có hồ sơ nhân viên, khi server bật MCP): danh sách Token cá nhân nằm thẳng trong mục; tạo token và xác nhận thu hồi là dialog. Có token thì là một panel nền `card`: dòng đầu là nhãn `YOUR TOKENS · n` và nút amber "Create token" căn phải cùng hàng (44px trên điện thoại, 32px từ `md`), nút amber duy nhất của trang. Mỗi token là một dòng ba hàng chữ, cao như nhau ở mọi token:
  - Tên (h4, Title 15px), xuống dòng chứ không cắt, kèm badge `destructive` `EXPIRED` khi server báo hết hạn. Căn phải cùng hàng là nút ghost "Revoke" chữ Label Blue như "+ Add line" của Today (nhãn "Revoke {tên}"; 44px trên điện thoại, 32px từ `md`, lề âm để hàng không cao thêm; vòng quay khi đang thu hồi, các nút khác khóa). Màu đỏ chỉ có ở hộp xác nhận.
  - Quyền, chữ thường 14px, không dùng badge: "Logwork, messages, holidays, projects", không có quyền thêm thì "Logwork only". Chỉ ghi quyền đang có hiệu lực.
  - Dòng 12px Muted Gray: lần dùng gần nhất ("Last used today 17:02", ngày khác thì đủ ngày giờ, hoặc "Never used"), rồi hạn theo số ngày còn lại ("Expires in 69 days"). Còn 7 ngày trở xuống thì hạn đổi sang Signal Orange kèm icon `danger-triangle`, ngày cuối ghi giờ hết hạn. Panel từ 36rem thêm ngày hết hạn và ngày tạo. Ngày giờ nằm trong `<time>`.

  Dưới panel là một dòng Muted Gray nói token chỉ hiện một lần và khi nào cần tạo token mới. Chưa có token thì là `EmptyState` với nút amber. Dialog tạo token có chân dính đáy; các quyền thêm là nhóm "Also allow", câu "You cannot change these after the token is created." ghi một lần cho cả nhóm, chạm cả hàng là bật tắt. Secret đang hiện thì bấm ra ngoài hay Esc không đóng. Hộp xác nhận thu hồi theo mẫu Dialog: nút "Revoke" `destructive`, câu mô tả nói cách kết nối lại; thu hồi xong có toast "Revoked {tên}."
- **ClickUp** (người có hồ sơ nhân viên, khi server bật bản lưu ClickUp): một panel nền `card`, dòng đầu là "Sync to ClickUp" 14px 500 và công tắc kèm chữ On/Off căn phải (vùng chạm cao 44px trên điện thoại, 32px từ `md`). Không có Unit hay Unit chưa có Folder thì không có công tắc mà là icon khóa theo quy tắc ở Form field, cạnh chữ Off; lý do ở tooltip và luôn hiện là dòng 12px Muted Gray ngay dưới, vì điện thoại không có tooltip. Người đang bật vẫn có công tắc để tắt. Đổi công tắc là ghi ngay: đang ghi hiện "Saving…", bật xong thì dưới Hairline là kết quả lượt sync tuần này (lỗi chữ `destructive`, công tắc vẫn bật). Mở trang lúc khác không hiện kết quả cũ: kết quả và link task của từng tuần nằm ở panel trên trang Logwork. Ghi lỗi thì `Alert` trong panel và đọc lại trạng thái từ server, vì server có thể đã lưu trước khi lỗi; kết quả sync đọc lại không hiện như kết quả mới. Đọc lại cũng lỗi thì giữ trạng thái cũ.
- **Company** (Admin, CEO, owner): một panel chỉ đọc, mỗi kết nối một dòng ngăn bằng Hairline: tên (h3, 15px), badge `success` `ON` hoặc `outline` `OFF` căn phải, mô tả 14px Muted Gray, rồi link tới trang liên quan ("Manage in Units", "Export timesheet"; cao 44px trên điện thoại, 32px từ `md`) khi kết nối đang bật và người xem vào được trang đó. Kết nối đang tắt vẫn liệt kê. Không có công tắc vì chỉ người vận hành hệ thống bật tắt được, và mô tả của mục nói vậy; không hiện token, secret hay URL flow.
- **Mẫu:** `src/pages/Settings.tsx`; danh sách và dialog của token trong `src/pages/AgentTokens.tsx`; công tắc Sync ClickUp trong `src/pages/ClickUpSyncSwitch.tsx`.

### Trạng thái loading, error, empty
- **Loading:** `LoadingState` dựng skeleton theo đúng bố cục màn (`role="status"`, chữ "Loading" cho trình đọc màn hình), khối skeleton nền `accent` nhấp nháy. Skeleton phải có cùng khung với màn thật để trang không nhảy khi dữ liệu về.
- **Error:** `ErrorState` (`role="alert"`), nền `destructive-soft`, viền `destructive-border`, ô icon 44px, tiêu đề mặc định "Unable to load data", nút viền "Retry" khi có `onRetry`. Lỗi của một thao tác trong panel dùng `Alert variant="destructive"` ngay dưới dòng đó, không lặp ở toast (`inPanel` trong `src/components/ViewCard.tsx`); lỗi của mốc Check-out nằm ngay dưới nút, trước hàng logwork, hoặc trong dialog thêm dòng khi dialog đang mở. Dưới `md`, toast đứng trên nav đáy.
- **Empty:** `EmptyState`, panel viền đứt Instrument Edge, ô icon 44px nền `muted`, tiêu đề Chakra Petch 600 18px, một câu hướng dẫn, nút tiếp theo tùy chọn. Ngày không có ca ở trang Hôm nay (ngày lễ, cuối tuần, nghỉ phép) không dùng `EmptyState` mà dùng `DayOffPanel` trong `src/pages/Today.tsx`: panel nền `card` viền đứt Instrument Edge, dòng đầu `FULL DAY` · `BACK IN 3 DAYS`. Thân panel là dòng thời gian của đợt nghỉ, các chặng nối nhau bằng nét đứt: hôm nay (chấm chữ chính, lý do Chakra Petch 600 24px), mỗi đoạn nghỉ còn lại cùng lý do (vòng rỗng, chữ 14px 500), rồi ngày đi làm lại (chấm Label Blue, "Back on Monday" 18px, giờ mở Check-in, và thanh giờ trống `ShiftBar` của các ca phải chấm công). Nhãn trên mỗi chặng là ngày của chặng đó, không phải eyebrow. Dưới đó `UpcomingHolidaysPanel` liệt kê Ngày lễ trong một năm tới, mỗi dòng một khoảng ngày liền nhau cùng tên; chưa có thì ghi "None announced yet." và link "Add holidays" cho người nhập được Ngày lễ. Khối chỉ để báo việc cần làm (`PendingApprovalsPanel`, `IssuesLink`) thì không hiện khi không có việc.
- **Mẫu:** `src/components/ui/states.tsx`; cách dùng đủ ba trạng thái ở `PersonalToday` trong `src/pages/Today.tsx`.
- **Lệch đã biết:** ở `/duyet/:id`, Alert lỗi thao tác của `ViewCard` nằm dưới cả lưới hai cột, không ngay dưới panel quyết định (toast vẫn báo lỗi).

### Bảng dày kiểu bảng event
Đích của bảng là bảng event của ảnh (khối "LATEST EVENT"): panel phẳng nền `card` góc 4px, không bóng; tiêu đề cột Label (mono in hoa 11px, Muted Gray) trên nền `card`, cao 40px; ô lề ngang 14px, cao 10px trên dưới; dòng ngăn bằng Hairline, mọi số và giờ `tabular-nums` căn phải, hàng hover Sky Tint (`accent`), hàng đang mở chi tiết nền `muted`. Bảng là vùng cuộn được bằng bàn phím (`role="region"`, `tabIndex=0`), có caption ẩn; tiêu đề cột dính khi cuộn; ô đầu dòng có thể là tiêu đề dòng dính bên trái. Khi container hẹp dưới 36rem và bật `stack`, mỗi dòng thành một khối dọc trong cùng panel, các khối ngăn bằng Hairline; nhãn cột hiện bằng Label bên trái mỗi giá trị, cột thao tác xuống đáy khối. Bảng số (mỗi cột là một đại lượng cần so theo cột, như bảng báo cáo) bật `pinFirstColumn` thay cho `stack`: bảng cuộn ngang, cột đầu (vẫn là ô `td`) dính bên trái. Khi bảng tràn, cột đầu có Hairline dọc ngăn với phần cuộn, và mép phải đầu bảng hiện một ô chevron Muted Gray nền `card` viền Hairline cho tới khi cuộn tới cột cuối; tín hiệu cuộn là ô phẳng, không bóng, không gradient. Container hẹp dưới 36rem thì nội dung cột đầu rộng tối đa 8rem, chữ dài xuống dòng, để còn chỗ cho các cột số.
- **Mẫu:** `src/components/ui/data-table.tsx` cùng bố cục xếp chồng `.enterprise-table-stack` trong `src/styles/base.css`; `TableHead` trong `src/components/ui/table.tsx` dùng `label-caps`; ví dụ đang chạy: `ApprovalList` trong `src/pages/Approvals.tsx` (xếp chồng), `TableSection` trong `src/pages/Report.tsx` (cột đầu dính). Bảng tự dựng cần cột đầu dính thì dùng `useOverflowCue`, `OverflowCue` và `PINNED_COLUMN` từ cùng file (ví dụ `TablePanel` trong `src/pages/AttendanceDetail.tsx`).
- Ô bảng báo cáo: cột đầu chữ chính 500 (tên người, Unit); cột có quá nửa ô là số (`detectNumericColumns`) căn phải, ô chữ lẻ trong cột đó (`Not available`) lùi về Muted Gray; ô trống là "—" Muted Gray.
- Ô loại đơn: ô màu loại đơn rồi tên loại đơn sentence case, không dùng badge (badge in hoa dài tràn khối ở dạng xếp chồng).
- Ô ngày: cột số (`numericColumns`) nên căn phải cả tiêu đề cột; ngày mono trong `<time>`, bên dưới là dòng tuổi mono 12px Muted Gray ("Today", "1 day ago", "n days ago") tính từ ngày công tới hôm nay; ngày sau hôm nay thì không có dòng tuổi.
- Thao tác dòng: link ghost "View" kèm chevron Muted Gray; ở dạng xếp chồng thành nút viền tràn ngang cao 44px.
- Dạng xếp chồng gọn (`stack="compact"`): cho dòng ngắn đọc hiểu được mà không cần tên cột, như một Ngày lễ chỉ có tên và ngày. Bỏ nhãn cột; tên là tiêu đề Chakra Petch 600 16px, dữ liệu ngay dưới, thao tác là icon ghost Muted Gray 40×44px căn phải, đứng giữa hai hàng. Dòng không thao tác được thì chỗ đó là badge `outline` "Read-only" kèm icon khóa, lý do ghi một lần dưới bảng.
- Trang Logwork projects (`src/pages/AdminLogworkProjects.tsx`): mã ClickUp là chữ mono 13px như mã thiết bị, chưa có mã ghi "No code" Muted Gray vì agent AI không ghi logwork vào dự án đó được. Mô tả 13px Muted Gray dưới tên, một dòng trong bảng. Xếp chồng gọn hai hàng: tên (mô tả tối đa hai dòng ngay dưới) cùng công tắc, rồi mã, chữ "· Teams chat" khi có nhóm chat, và ba nút icon 44px, icon cuối thẳng mép phải với công tắc. Không còn tên cột nên công tắc đang tắt có chữ "Inactive" đi kèm.
- Trang Holidays (`src/pages/Holidays.tsx`, hai bảng Holidays và Swap workdays): ngày viết `Thu 04/02 – Wed 10/02` như trang Today, không ghi năm vì năm ở PageHeader. Dòng nhiều ngày thì cả hàng ngày là nút mở **lịch tuần** T2–CN của đợt nghỉ: mỗi ngày một ô cao 48px nền `info` mềm (màu Ngày lễ như dải tháng ở Export timesheet), số ngày mono trên icon. Ngày còn sửa được là nút xóa viền Instrument Edge, hover `destructive` mềm; ngày chỉ xem viền `info` mềm và icon khóa. Từ 36rem ô bám đỉnh dòng để tên và nút không trôi xuống giữa khi mở.
- Bảng chấm công (`DayTable`, `WeekTable` trong `src/pages/AttendanceDetail.tsx`): một `table`, mỗi Unit một `tbody` mở đầu bằng dòng tiêu đề nhóm (`th scope="rowgroup"`, Label Blue trên nền `muted`): tên Unit, số người, rồi số người Late, Ro, Leave của nhóm bằng Muted Gray (chỉ loại có người); nhóm theo tên Unit, "No Unit" cuối, Head chỉ có một Unit vẫn có dòng này. Cột đầu là tiêu đề dòng dính trái: mã nhân viên mono 12px Muted Gray rồi họ tên, không kèm Unit; nút tên focus bằng vành 2px `--ring` cách 2px. Week hẹp dưới 36rem xếp mã trên Tên ngắn (không có thì họ tên), rộng tối đa 8rem, và vẫn cuộn ngang. Day hẹp dưới 36rem xếp chồng trong cùng DOM: tiêu đề cột ẩn, mỗi người một khối, dòng đầu là mã và họ tên, rồi mỗi ca một dòng `AM 08:05 – 12:00  Late` (nhãn ca Label Muted Gray, dấu – chỉ khi đã có Out), dòng nhóm Unit dính sát đỉnh panel. Ngày lễ chưa có mã ca hiện L ở cả Day và Week. Day gom cột theo ca: tầng trên là tên ca Label Blue kèm giờ ca Muted Gray (`MORNING · 08:00–12:00`), tầng dưới In / Out / Status, Hairline dọc giữa hai ca. On time là badge `quiet` (chữ Secondary Gray, không nền, không lề ngang) để Late và mã ca nổi lên; mốc và ô trống là "—" Muted Gray. Ca hôm nay chưa có trạng thái chỉ ghi điều mốc cho biết, chữ 12px Muted Gray: "Open" (có In, chưa có Out), "No In yet" (chưa có In mà đã qua giờ bắt đầu ca); không bao giờ đoán Late. Week: mỗi ô hai dòng ca `in – out` kèm mã ca (kể cả khi ca đã có một mốc), ca không có gì là "—", ca Late nền cảnh báo mềm, cột hôm nay gạch chân 2px chữ chính (không amber); ngày chưa tới mà chưa có mốc hay mã ca là ô trống, không phải nút. Skeleton là biến thể `attendance` của `LoadingState`: thanh lọc rồi khung panel bảng. Từ `md` trang cao vừa màn hình và panel cuộn cả hai chiều bên trong: tiêu đề cột luôn thấy, dòng tiêu đề nhóm dính ngay dưới nó; ô chevron cao bằng phần đầu bảng và đứng bên trái thanh cuộn dọc khi thanh cuộn chiếm chỗ.
- Panel chi tiết một người một ngày (`DetailSheet` trong `src/pages/AttendanceDetail.tsx`): Sheet phải rộng tối đa 32rem. Phần đầu nền `popover` đứng yên: hàng nút icon viền sang người trước, người sau theo thứ tự đang hiện (bỏ người mà ngày đó thuộc Unit khác; tên người là nhãn và tooltip; 44px trên điện thoại, 32px từ `md`), vị trí `2 of 24`, nút đóng căn phải; dưới là tên (Chakra Petch 600, 20px) và mã · Unit · ngày. Phần dưới cuộn, nền `background`: mỗi ca một panel nền `card`. Đầu panel là tên ca (Title), trạng thái như trên bảng và **thanh giờ** (`src/components/ShiftBar.tsx`), bản duỗi thẳng của vòng ngày: rãnh 8px `chart-track` giữa giờ đầu và giờ cuối ca, khe 2px ở mỗi giờ tròn, Track Cyan từ In tới Out (ca đang mở: tới giờ hiện tại), Signal Orange từ đầu ca tới In chỉ khi ca Late; một mốc lẻ là một vạch, mốc ngoài giờ ca nằm ở mép. Thanh không ghi nhận xét ("về sớm"), chỉ vẽ giờ. Phần này lấy từ bảng nên hiện ngay, còn các dòng mốc chờ tải. Mỗi mốc một dòng: chấm 8px (Track Cyan đã ghi, vòng rỗng khi thiếu) cùng In / Out, giờ mono 18px, nguồn căn phải ("Self-punched" là chữ mờ, chỉ Proxy punch là badge `warning`), Ghi chú mốc trong khối `muted` kèm icon như trên bảng, rồi Thiết bị bấm, IP mono và User-Agent thô gập lại. Người không có bản ghi là `EmptyState`, không phải lỗi.
- Thanh lọc trên bảng: ô tìm kiếm rộng 20rem (tràn ngang trên điện thoại), dòng dưới là nhóm nút lọc bật/tắt (`aria-pressed`) có số đếm mono; nút đang chọn viền Amber Edge nền amber mềm như `ChoiceRow`. Trên điện thoại nhóm nút cuộn ngang tới mép màn. Nút lọc là `FilterChip` trong `src/components/ui/filter-chip.tsx`. Ở Attendance detail nhóm nút nằm cùng dòng với ô tìm kiếm khi đủ chỗ (All, Late, Ro, Leave gộp P/Ô/KL, Proxy là chấm hộ, Note là ghi chú mốc; số là số người, ẩn loại không có ai), tìm theo mã, họ tên hoặc Tên ngắn không phân biệt dấu, và bộ lọc giữ khi đổi ngày hay đổi Daily / Weekly.

### Form field
Nhãn ở trên ô (Be Vietnam Pro 500, 14px, sentence case), bộ đếm ký tự tùy chọn căn phải cùng dòng nhãn, gợi ý 12px Muted Gray dưới ô, lỗi 12px chữ đỏ mềm `destructive-soft-foreground` (`role="alert"`; Alarm Red đặc chỉ đạt 4.2:1 trên Raised Panel ở theme tối). Trường bắt buộc có dấu `*` cùng màu đỏ mềm sát sau nhãn. `FormField` tự nối `id`, `aria-describedby`, `aria-invalid` và `aria-required`; khi con trực tiếp là `Select` gốc (không render DOM), gắn các thuộc tính đó tay lên `SelectTrigger`. Lỗi chỉ đổi viền và thêm dòng lỗi, giá trị trong ô giữ màu chữ chính. Bấm lưu mà còn lỗi thì focus vào ô lỗi đầu tiên. Ô nhập, textarea và select trigger: nền `card`, viền Instrument Edge, góc 4px; ô nhập và select cao 44px trên điện thoại và 36px từ `md`, textarea tự giãn theo nội dung từ 64px; chữ 16px trên điện thoại (không zoom trên iOS) và 14px từ `md`; focus đổi viền sang `--ring` và thêm vành 3px `--ring` ở 30%; lỗi đổi viền sang Alarm Red. Lựa chọn radio/checkbox dạng thẻ (`ChoiceRow`) cao ≥44px, đang chọn thì viền Amber Edge và nền amber mềm. Checkbox bật sẵn trong form (`CheckRow` trong `src/pages/Employees.tsx`) là dòng ngăn bằng Hairline, không nền, để nút lưu là mảng amber duy nhất; tên nhóm là chữ thường 14px (`FieldLegend variant="label"`), không dùng `label-caps`. Placeholder là ví dụ ("E.g. TNM001"), không nhắc lại nhãn; ô mã nhân viên dùng chữ mono. Form nằm trong một khối nền `muted` nhạt khi nó là phần phụ của một panel.
- Công tắc (`Switch`) cho trạng thái bật/tắt ghi ngay, như Active của Unit: rãnh 36×20 góc 2px, viền Instrument Edge nền `card` khi tắt, nền Signal Amber viền Amber Edge khi bật, núm vuông 14px (Muted Gray khi tắt, navy khi bật). Bị khóa theo quy tắc thì không hiện công tắc: công tắc trên màn nghĩa là bấm được. Chỗ đó là icon khóa 16px Muted Gray, nhận focus bàn phím, `aria-label` ghi trạng thái; trạng thái và lý do ở tooltip khi hover hoặc focus, lý do ở dòng chữ 12px Muted Gray khi xếp chồng và ở `aria-describedby`. Công tắc `disabled` (nền `muted`, núm Muted Gray, không amber) chỉ dùng khi đang ghi. Ngoài bảng thì có chữ trạng thái cạnh công tắc; trong bảng tiêu đề cột đã gọi tên nên chỉ có công tắc, thẳng mép trái với icon khóa. Cả label là vùng chạm, cao 44px ở dạng xếp chồng.
- **Mẫu:** `FormField` và `ChoiceRow` trong `src/components/FormField.tsx`; `Switch` trong `src/components/ui/switch.tsx` (ví dụ: `UnitStatus` trong `src/pages/Units.tsx`); control ở `src/components/ui/input.tsx`, `src/components/ui/textarea.tsx`, `src/components/ui/select.tsx`, `src/components/ui/checkbox.tsx`; ví dụ đang chạy: `LateReasonForm` trong `src/components/view-cards/PunchCards.tsx`.

### Dialog
Raised Panel (`bg-popover`) viền Hairline, góc 6px, đệm 24px, không bóng, trên lớp phủ Scrim (`bg-scrim`). Tiêu đề Chakra Petch 600 18px và mô tả 14px Muted Gray căn trái ở mọi bề rộng, thẳng mép với ô nhập bên dưới; nhóm nút căn phải ở cuối; trên điện thoại nút xếp dọc, nút xác nhận ở trên. Nút đóng X có vùng chạm 44px. Dialog form dài cuộn cả khối, chân dính đáy (`sticky`, nền `popover`, viền Hairline trên) để nút lưu luôn thấy, không cố định phần đầu vì chữ phóng lớn sẽ ép thân form; nút chân cao 44px trên điện thoại và 36px từ `md`; form đã sửa thì bấm ra ngoài hay Esc không đóng, chỉ Cancel và X đóng; lỗi server hiện ở đầu thân form và nhận focus. Mỗi dialog một nút xác nhận: Signal Amber cho thao tác thường, `destructive` cho thao tác từ chối hoặc gỡ bỏ.
- **Mẫu:** `src/components/ui/dialog.tsx`; hộp xác nhận: `src/components/ui/alert-dialog.tsx`; `RejectDialog` và `ReopenDialog` trong `src/components/view-cards/ApprovalCard.tsx`; dialog form dài: `EmployeeDialog` trong `src/pages/Employees.tsx`.

### Badge trạng thái
Badge là mã trạng thái: chữ Label (mono in hoa 11px, 0.12em), góc 2px, viền 1px, đệm 2px × 8px, icon 12px tùy chọn. Biến thể theo nghĩa, dùng họ "mềm" của màu trạng thái: `info` (đã ghi, thông tin), `success` (đã duyệt, đủ), `warning` (đi muộn, cần xử lý), `destructive` (hết hạn, thiếu, từ chối), `secondary` và `outline` (trung tính, số đếm, mã nhân viên). `primary` (amber mềm) chỉ cho thứ đang mời bấm. Trạng thái luôn có chữ; màu chỉ làm rõ thêm.
- Danh sách quyền hay thuộc tính không phải trạng thái: viết thành một dòng chữ thường, vì nhiều badge in hoa cạnh nhau rớt hàng trên điện thoại và lấn át tên (dòng quyền của token trong `src/pages/AgentTokens.tsx`).
- Trong dòng mốc, trạng thái là một chấm 8px trước tiêu đề: Track Cyan đã ghi, Amber Ink đang mở, vòng rỗng Muted Gray chưa tới, Alarm Red hết hạn (`DOT`, `PunchHead` trong `src/components/view-cards/PunchCards.tsx`); chấm luôn đi cùng chữ hoặc giờ.
- Loại đơn là ô vuông 8px góc 2px đặt trước tên loại đơn (bảng Approvals, nhãn panel đơn), theo họ màu trạng thái: Signal Orange cho ân hạn đi muộn, Alarm Red cho thiếu mốc và ca vắng, Track Cyan cho thiếu logwork. Không dùng amber; ô màu luôn đi cùng chữ.
- **Mẫu:** `src/components/ui/badge.tsx`; badge Recorded / Expired trong `src/components/view-cards/PunchCards.tsx`; ô màu loại đơn `RequestTypeMark` trong `src/components/view-cards/shared.tsx`.
- **Lệch đã biết:** badge `primary` cạnh tiêu đề trang ở `src/pages/Employees.tsx` là trạng thái, trái The One Signal Rule. Badge "Open" của thẻ chấm công đầy đủ dùng `primary`; ở ranh giới vì nó đi cùng nút mời bấm, nhưng trong panel ca trạng thái đang mở đã được chấm Amber Ink và viền panel nói thay.

### Buttons
- **Shape:** góc 4px, chữ Be Vietnam Pro 500 14px, sentence case, icon 16px.
- **Primary** (`default`): nền Signal Amber, chữ navy, viền Amber Edge; hover `--primary-hover`. Cao 36px (`default`), 44px (`lg`), 48px (`xl`).
- **Punch** (`size="punch"`): nút chấm công, cao 64px, tràn ngang, Chakra Petch 600 18px, icon 24px. Chữ là động từ, một chạm là ghi: "Check in" kèm icon `stopwatch-play`, "Check out" kèm `stopwatch-pause`; không dùng icon login / logout vì đó là hình của Sign out. Chỉ dùng cho thao tác chấm công, mỗi màn tối đa một nút.
- **Secondary:** nền trong, viền Steel Blue, chữ Label Blue; hover Sky Tint.
- **Outline:** nền `card`, viền Instrument Edge, chữ chính; hover Sky Tint. Dùng cho thao tác phụ (Retry).
- **Ghost / Link:** ghost chỉ hover Sky Tint; link chữ Amber Ink, gạch chân khi hover.
- **Destructive:** nền Alarm Red, chữ `--destructive-foreground`.
- **Từ chối** (thao tác phụ có hậu quả): nút viền, chữ và icon Alarm Red, hover nền `destructive-soft`; nút đặc `destructive` chỉ ở bước xác nhận trong dialog.
- **Bị khóa:** khi thao tác chính bị chặn theo quy tắc (Accept lúc ân hạn tuần đã dùng, `WEEK_USED`), nút chuyển sang `outline` disabled kèm icon khóa, giữ nguyên chữ; Alert `warning` phía trên ghi lý do và panel bỏ viền Amber Edge. Không để nút amber mờ: amber chỉ cho thứ đang mời bấm. Nút gửi chờ ô bắt buộc (form về sớm, form logwork) cũng là `outline` disabled tới khi ô có chữ.
- **Hover / Focus / Active:** đổi màu 150ms ease-out; focus vành 2px `--ring` cách 2px; nhấn lún 1px; `loading` khóa nút và hiện vòng quay mà không đổi bề rộng; disabled mờ 50%.
- **Mẫu:** `src/components/ui/button.tsx`; nút punch trong `src/components/view-cards/PunchCards.tsx`; nhóm nút quyết định (Accept tràn ngang, Pending và Reject chia đôi dòng dưới) trong `src/components/view-cards/ApprovalCard.tsx`.
- **Lệch đã biết:** cỡ `default` (36px), `sm` (32px) và `xs` (28px) thấp hơn vùng chạm 44px của Layout; trên điện thoại dùng `lg` trở lên cho thao tác chính.

### Navigation
Sidebar desktop và nav đáy điện thoại như mô tả ở Layout. Mục sidebar: Chakra Petch 500 14px sentence case, icon 16px, cao 36px (44px trong drawer điện thoại), chữ `sidebar-foreground` (Secondary Gray); hover nền Sky Tint; đang chọn chữ Amber Ink 600 và gạch Amber Ink 1px dài bằng chữ ngay dưới nhãn (dưới icon khi sidebar thu gọn), không đổi nền. Nhãn nhóm là Label in Label Blue. Breadcrumb ở thanh trên: trang hiện tại chữ chính 500, cấp trên Muted Gray; cấp trên không phải link (tên nhóm "HR Admin") ẩn dưới `sm` để tên trang không bị cắt.
- **Menu tài khoản** (`UserProfileMenu` trong `src/components/ui/app-shell.tsx`): nút cao 44px gồm avatar chữ tắt 28px nền `secondary` viền Hairline (không amber), tên và vai trò từ `sm`, mũi tên. Menu rộng 18rem, mép phải thẳng lề nội dung của thanh trên, mép trên nằm dưới đường kẻ của thanh, không bóng. Trên cùng là họ tên, email, rồi một dòng chữ thường: vai trò và Unit bên trái, mã nhân viên mono Muted Gray bên phải; không dùng badge. Các dòng chọn theme và Sign out cao 44px, 36px từ `md`, icon 16px thẳng cột với tên; theme đang chọn có dấu check Amber Ink căn phải. Sign out nằm cuối, sau đường kẻ, để không chạm nhầm: đăng xuất là phải xin lại magic link.
- Thanh chọn kỳ của báo cáo (`ReportToolbar` trong `src/pages/Report.tsx`), ngay dưới PageHeader: bên trái nhóm hai link Daily / Weekly không icon (kỳ đang xem viền Amber Edge nền amber mềm, `aria-current`); bên phải nút viền kỳ trước, ô chọn ngày mono, nút viền kỳ sau, và nút secondary "Today" khi ngày đang xem khác hôm nay. Control cao 44px trên điện thoại, 36px từ `md`. Container hẹp dưới 48rem thì thành hai dòng: nhóm kỳ chia đôi, dòng dưới là cụm chuyển ngày với ô ngày co giãn; dưới 32rem nút trước/sau chỉ còn chevron 44×44, chữ giữ cho trình đọc màn hình. Link kỳ là `PeriodLink` trong `src/components/ui/period-link.tsx`; thanh công cụ Attendance detail dùng cùng khung (Daily / Weekly, nút "Today" khi khoảng đang xem không có hôm nay) nhưng nằm trong ô actions của PageHeader, cạnh tiêu đề, để bảng lên cao hơn; không đủ chỗ thì xuống dưới tiêu đề, nút trước/sau chỉ có chữ từ `2xl`. Ngày hoặc tuần đang xem ghi ở dòng mô tả của PageHeader.
- **Mẫu:** `SidebarNav` và `MobileBottomNav` trong `src/components/ui/app-shell.tsx`.

### Vòng ngày (signature)
Mô tả ở Overview. Hai cỡ: `compact` (356×166, trên điện thoại, trong một panel, thấp để nút chấm công vẫn trong tầm ngón cái) và `roomy` (448×448, từ `lg`, đứng trần trên nền không khung). Chữ trong vòng là JetBrains Mono in hoa; nhãn callout giãn 0.12em. Callout thẳng mép chữ của panel ở bản `compact`, thẳng mép cột ở bản `roomy`. Điểm track: Track Cyan đã ghi, Amber Ink đang mở (có quầng 40% và nhịp pulse), rỗng viền Muted Gray chưa tới, Alarm Red hết hạn. Callout của mốc hết hạn đỏ cả hai dòng và ghi `NOT RECORDED` như dòng mốc trong panel ca; mốc đi muộn thêm chữ ` late` màu Signal Orange. Vòng có `role="img"` và `aria-label` đọc đủ bốn mốc.
- **Chuyển động:** điểm đang mở pulse 2.4s lặp; mốc vừa ghi (trong 90 giây) lan một vòng Track Cyan 700ms; cả hai `cubic-bezier(0.16, 1, 0.3, 1)` và chỉ chạy khi `motion-safe`.
- **Vòng đợt nghỉ:** cùng mặt vòng và hai cỡ trên, giãn ra cho cả đợt nghỉ: chạy theo chiều kim đồng hồ từ 0 giờ ngày nghỉ đầu tiên tới giờ bắt đầu ca kế tiếp, đúng tỷ lệ thời gian, hở 12° mỗi bên đỉnh. Mỗi ngày nghỉ là một cung chia module chẵn giờ, cả vòng không quá 48 module (đợt quá 24 ngày thì mỗi ngày một module). Module còn lại sáng Label Blue, module đã qua là Module Steel, nên phần sáng khớp với thời gian còn lại ghi ở lõi (`2D 23H`, `LEFT`). Vòng thang giờ chia cùng cách, tối hơn một bậc (còn lại Module Steel, đã qua độ mờ 45%), và chạy tiếp từ 0 giờ ngày đi làm lại tới giờ vào ca. Bản `roomy` ghi ngày giữa cung và vỏ: tên thứ, đợt dài hơn 7 ngày thì số ngày; hôm nay chữ chính, ngày đã qua Muted Gray, ngày chưa tới Label Blue. Điểm Label Blue ở cuối vòng là ca kế tiếp, cùng màu với chấm ngày đi làm lại trong `DayOffPanel`; callout `NEXT SHIFT` ở góc trên bên trái. Không dùng màu trạng thái hay amber: ngày nghỉ không ghi nhận gì và không mời bấm gì.
- **Mẫu:** `src/components/DayRing.tsx`, `src/components/TimeOffRing.tsx`; keyframes `track-pulse`, `track-hit` trong `src/styles/tokens.css`.

## Do's and Don'ts

### Do:
- **Do** để nút chấm công là nút đặc Signal Amber, lớn, tràn ngang trên điện thoại, nằm trong tầm ngón cái. Nút viền in hoa của ảnh không dùng cho hành động chính.
- **Do** ghi trạng thái bằng chữ (badge, nhãn mono, callout); màu chỉ làm rõ thêm.
- **Do** vẽ vòng focus luôn thấy: Signal Amber ở theme tối, Amber Ink ở theme sáng.
- **Do** giữ tương phản ≥ AA ở cả hai theme; viền control ≥3:1.
- **Do** tắt mọi chuyển động (điểm mốc sáng lên, nhịp của mốc đang mở) khi `prefers-reduced-motion`; chuyển động chỉ để xác nhận thao tác.
- **Do** viết copy giao diện bằng tiếng Anh; tên người và dữ liệu giữ nguyên tiếng Việt.

### Don't:
- **Don't** dùng hình detector, quỹ đạo hạt hay vòng đồng tâm làm nền hoặc trang trí bên ngoài vòng ngày và vòng đợt nghỉ (module của dải điểm danh là dữ liệu, không phải trang trí). Bên trong hai vòng này, các lớp đồng tâm (thang giờ, cung ca, calorimeter, track) được dùng khi mỗi lớp mang dữ liệu hoặc thang giờ.
- **Don't** in hoa nút, tiêu đề trang, nội dung hay tên người.
- **Don't** dùng Signal Amber cho trạng thái hoặc cảnh báo.
- **Don't** dùng Hairline làm viền duy nhất của control, hay đặt chữ Alarm Red trên Raised Panel.
- **Don't** thêm bóng đổ, glow, gradient hay hiệu ứng neon.
- **Don't** mang tiêu đề hero khổng lồ ("SEE COLLISIONS. FIND ANSWERS.") vào app; ở đây không có trang marketing.
