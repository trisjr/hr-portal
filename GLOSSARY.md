# HR Portal

Chấm công 2 ca mỗi ngày qua Teams, kiểm tra logwork, báo cáo và bảng công tháng cho Tenomad. Mỗi thuật ngữ ghi tên tiếng Việt dùng trong tài liệu, kèm tên tiếng Anh dùng trong code. Tên trong backtick ở dòng _Avoid_ là tên code bị `pnpm lint` chặn.

## Con người

**Admin** (`Admin`):
Role duyệt mọi đơn và xử lý mọi ca vắng, ngày thiếu logwork trong Nhóm Admin; chấm hộ và nhận báo cáo vận hành. Admin không xử lý việc của chính mình. Người làm HR mang role này.
_Avoid_: HR (khi nói về role), quản trị viên

**CEO** (`CEO`):
Role giám đốc. Có toàn bộ quyền thao tác của Admin (ADR 0012), nhận thông báo của Admin, và xem, nhận báo cáo theo vai Admin. Như Admin, CEO không xử lý việc của chính mình.
_Avoid_: giám đốc (khi nói về role)

**HR**:
Chức năng nhập và sửa dữ liệu nhân sự, nghỉ phép, ngày lễ, do Admin, CEO và owner thực hiện. Không phải một role.
_Avoid_: dùng "HR" để chỉ người duyệt đơn

**Head** (`Head`):
Role trưởng một Unit. Không duyệt đơn; nhận cảnh báo và báo cáo của Unit mình. Mỗi Unit có Member hoặc Head đang hoạt động phải có đúng 1 Head đang hoạt động; Unit chỉ có Admin hoặc CEO thì không cần Head.
_Avoid_: leader, trưởng nhóm

**Người phải chấm công** (`AttendanceRequired`):
Người có 4 mốc mỗi ngày làm việc và được tính công, bất kể role: Head và Admin cũng có thể là người phải chấm công. Người còn lại không có ca, không bị trừ công và không có dòng trên bảng công.
_Avoid_: nhân viên bình thường, Member (đó là một role)

**Unit**:
Một đơn vị của công ty (ví dụ Mountain, Ocean, Pixel, Moon Nomad), nằm trong danh mục Unit do Admin, CEO và owner quản lý. Head bắt buộc thuộc 1 Unit trong danh mục; Member, Admin và CEO có thể không thuộc Unit nào; Admin và CEO thuộc một Unit chỉ để xếp nhóm, không có thêm quyền gì. Member không thuộc Unit nào chỉ do Admin và CEO theo dõi, không Head nào nhận cảnh báo hay báo cáo về người đó. Head của Unit là người có role Head thuộc Unit đó, không phải thuộc tính của Unit. Đổi tên Unit là sửa tên của cùng Unit đó, áp dụng cả cho các ngày đã qua. Unit có thể có một nơi lưu ClickUp (một Folder trên ClickUp) chứa các bản lưu ClickUp của người thuộc Unit; không có thì người thuộc Unit không bật được Sync ClickUp.
_Avoid_: team, phòng ban

**Tên ngắn** (`ShortName`):
Tên gọi ngắn, không bắt buộc, của một nhân viên (ví dụ TrisJr), không trùng giữa các nhân viên. Dùng thay họ tên ở những chỗ cần tên gọn; không có thì dùng họ tên.
_Avoid_: nickname, mã nhân viên

**Unit ngừng dùng** (`inactive Unit`):
Unit không còn nhân viên đang hoạt động nào và đã được Admin, CEO hoặc owner ngừng dùng. Không gán được cho nhân viên nữa nhưng vẫn hiện trong báo cáo các ngày cũ; có thể dùng lại.
_Avoid_: Unit đã xóa (chỉ Unit chưa từng dùng mới xóa được)

## Thao tác trên site

**Thao tác** (`Action`):
Một việc người dùng làm trên site để thay đổi dữ liệu, như tự bấm mốc, ghi logwork, duyệt đơn hay chấm hộ. Mỗi thao tác có một verb nói nó là việc gì.
_Avoid_: lượt bấm (dễ lẫn với Mốc), action card

## Cài đặt

**Cài đặt cá nhân** (`PersonalSettings`):
Những lựa chọn một người tự chỉnh cho riêng mình và giữ nguyên tới khi đổi lại: giao diện sáng tối, Token cá nhân, bật tắt Sync ClickUp. Không ai chỉnh hộ người khác.
_Avoid_: cài đặt hệ thống, hồ sơ nhân viên (dữ liệu do HR nhập)

**Kết nối hệ thống** (`SystemIntegration`):
Một kết nối giữa HR Portal và bên ngoài, bật hay tắt chung cho cả công ty: bản lưu ClickUp, agent AI, Bảng giờ trên SharePoint. Admin, CEO và owner xem được trạng thái; chỉ người vận hành hệ thống bật tắt được, không làm trên site. Kết nối đang tắt thì không ai dùng được phần cài đặt cá nhân gắn với nó.
_Avoid_: cài đặt cá nhân (đó là lựa chọn của từng người), plugin

## Chấm công

**Ca** (`Shift`):
Một nửa ngày làm việc (sáng hoặc chiều). Mỗi ca hợp lệ được 0.5 công.
_Avoid_: buổi, session

**Mốc** (`Punch`):
Một thời điểm In hoặc Out của một ca. Mỗi ngày có 4 mốc: In sáng, Out sáng, In chiều, Out chiều.
_Avoid_: lượt bấm, timestamp, check

**Khung bấm** (`PunchWindow`):
Khoảng giờ nhân viên tự bấm được một mốc. Khung In mở trước giờ bắt đầu ca 15 phút và đóng lúc hết ca; bấm In trong 15 phút đó vẫn chỉ là đúng giờ, không được cộng phút nào. Khung Out mở từ giờ hết ca; trước giờ đó, ca đã có In thì nhân viên vẫn tự bấm Out được (về sớm) nhưng bắt buộc kèm ghi chú mốc. Ngoài khung bấm, mốc chỉ ghi được bằng chấm hộ.
_Avoid_: check-in sớm, vào sớm (dễ lẫn với về sớm)

**Thẻ chấm công** (`PunchCard`):
Phần trên trang Hôm nay ứng với một mốc In hoặc Out của một ca, nơi nhân viên tự bấm mốc đó: thẻ Check-in và thẻ Check-out. Mốc đã ghi thì thẻ hiện mốc đó, kể cả khi khung bấm đã đóng.
_Avoid_: khối chấm công, card

**Ca đang mở** (`OpenShift`):
Ca mà khung giờ bấm mốc chưa đóng và chưa đủ mốc. Ca đang mở chưa có trạng thái. Đếm theo ca.
_Avoid_: thiếu dữ liệu (đó là ca đã đóng mà vẫn thiếu mốc), chưa check-out (đó là đếm theo người)

**Ca thiếu mốc** (`missingEntries`):
Ca mà khung bấm đã đóng vẫn thiếu mốc In hoặc Out, và không có ca vắng phủ. Tự ghi Ro, không phải vi phạm; chỉ chấm hộ mới sửa được. Đếm theo ca.
_Avoid_: thiếu dữ liệu, vắng không phép (đó là ca vắng Admin quyết Ro)

**Chưa check-in** (`notCheckedIn`):
Người có ít nhất một ca mà khung In đã mở, chưa có mốc In và chưa tới giờ thành ca vắng (08:30 sáng, 14:00 chiều). Đếm theo người.
_Avoid_: vắng, ca vắng (ca vắng chỉ có từ 08:30 hoặc 14:00)

**Chưa check-out** (`checkOut.notYet`):
Người có ít nhất một ca đang mở đã có mốc In mà chưa có mốc Out. Đếm theo người; người đó có thể vẫn đang làm hoặc làm bù.
_Avoid_: ca đang mở (đó là đếm theo ca), thiếu mốc Out (đó là ca đã đóng)

**Nguồn mốc** (`SourceAudit`):
Cách một mốc được ghi: tự bấm hoặc chấm hộ. Một bản ghi chấm công mang tập các nguồn đã ghi mốc vào nó.
_Avoid_: audit, `PunchSource`

**Chấm hộ** (`ProxyPunch`):
Mốc do Admin hoặc CEO ghi thay cho nhân viên, bắt buộc có lý do. Là cách duy nhất để bổ sung mốc bị thiếu sau khi khung bấm đã đóng. Chấm hộ sai giờ thì chấm hộ lại đè lên; chấm hộ nhầm slot, nhầm người hoặc nhầm ngày thì gỡ bằng xóa mốc. Không làm được với tháng đã chốt.
_Avoid_: ADMIN_PROXY (đó là giá trị lưu, không phải tên khái niệm)

**Xóa mốc** (`RemovePunch`):
Admin hoặc CEO gỡ một mốc do chấm hộ ghi, bắt buộc có lý do, để slot đó trống lại. Không khôi phục mốc trước khi chấm hộ, kể cả mốc tự bấm đã bị chấm hộ đè. Không xóa được mốc tự bấm, không làm được với tháng đã chốt. Gỡ mốc In sau giờ thành ca vắng thì ca đó lại là ca vắng chờ Admin xác nhận.
_Avoid_: hủy chấm hộ, undo (dễ hiểu là khôi phục trạng thái trước khi chấm hộ)

**Ghi chú mốc** (`PunchNote`):
Lời nhân viên tự ghi kèm một mốc mình tự bấm (In muộn hoặc Out sớm), chỉ để Admin đọc. Không ai duyệt, không đổi cách tính công. Mỗi mốc có tối đa một ghi chú; bấm Out trước giờ hết ca thì bắt buộc có. Chấm hộ đè giờ mốc thì ghi chú giữ nguyên; mốc bị xóa thì ghi chú mất theo.
_Avoid_: giải trình, đơn, lý do (khi không rõ là lý do của chấm hộ hay của đơn ân hạn)

**Thiết bị bấm** (`PunchDevice`):
IP và thiết bị (hệ điều hành, trình duyệt) mà nhân viên dùng để tự bấm một mốc. Để cấp trên tra cứu khi có tranh chấp và để nhắc chính người vừa check-in bằng điện thoại (ADR 0007), không ảnh hưởng cách tính công. Mốc chấm hộ không có thiết bị bấm; chấm hộ đè lên mốc tự bấm thì thiết bị bấm của mốc đó mất theo. Chỉ giữ 3 tháng.
_Avoid_: device tracking, vân tay thiết bị

**Ngày lễ** (`Holiday`):
Một ngày cả công ty nghỉ: mọi ca của mọi nhân viên mang mã L. Gồm ngày lễ theo luật, ngày nghỉ bù và ngày công ty tự cho nghỉ; thắng cả cuối tuần lẫn nghỉ phép.
_Avoid_: ngày nghỉ công ty, ngày lễ theo Unit

**Ngày làm thay** (`SwapWorkday`):
Một ngày Thứ 7 hoặc Chủ nhật mà cả công ty đi làm như một ngày thường, thường để đổi lấy một Ngày lễ dài hơn. Đứng riêng, không bắt buộc gắn với Ngày lễ nào; công ty tự chọn có làm hay không theo từng đợt thông báo.
_Avoid_: ngày làm bù (Làm bù là bù phút muộn cuối ngày), Thứ 7 làm việc

**Đợt nghỉ** (`TimeOff`):
Các ngày liền nhau mà một người thuộc lịch chấm công không có ca nào: Ngày lễ, cuối tuần và nghỉ phép cả ngày nối nhau, tới ngay trước ca đầu tiên người đó phải chấm công. Ngày làm thay cắt ngang đợt nghỉ; ngày chỉ nghỉ một ca không thuộc đợt nghỉ. Chỉ để xem, không ảnh hưởng cách tính công.
_Avoid_: kỳ nghỉ lễ (đợt nghỉ gồm cả cuối tuần và nghỉ phép liền kề)

**Giờ làm** (`WorkedHours`):
Tổng thời gian từ In đến Out của các ca trong một ngày, cả ngày tính tối đa 8 giờ. In sớm hơn đầu ca thì tính từ đầu ca; Out theo giờ mốc thật, nên ở lại muộn ca này bù được giờ thiếu ca kia. Ca thiếu In hoặc Out tính 0 giờ. Chỉ để xem, không ảnh hưởng cách tính công.
_Avoid_: giờ công, công (công tính theo ca, không theo giờ)

**Bảng giờ** (`Timesheet`):
Bản chép trên SharePoint giờ 4 mốc và giờ làm của từng người, mỗi người mỗi ngày làm việc phải chấm công một dòng; ngày nghỉ phép, ngày lễ, ca vắng vẫn có dòng với ô giờ trống. Chỉ để HR xem: nội dung luôn chép từ HR Portal, sửa trên SharePoint sẽ bị ghi đè.
_Avoid_: bảng công (đó là file mã ca theo tháng), nguồn chấm công

**Chốt tháng** (`MonthClose`):
Lúc 10:30 ngày 1 tháng sau, bảng công của tháng được xuất và gửi Admin; từ đó logwork, chấm hộ và xóa mốc của tháng chỉ còn xem. Riêng Ngày lễ và Ngày làm thay vẫn sửa được: công ngày đó được tính lại và bảng công phải xuất lại bằng tay. Sai sót mốc phát hiện sau khi chốt được HR sửa trên bảng công đã xuất, không sửa trong HR Portal.
_Avoid_: khóa sổ, đóng tháng

**Công của tôi** (`MyMonth`):
Trang mỗi người phải chấm công xem công của chính mình theo tháng: số công, phút thiếu hụt lũy kế, công bị trừ, các điểm cần xử lý và từng ngày. Không ai mở được trang này của người khác. Chỉ để xem; với tháng đã chốt, bảng công HR giữ mới là bản cuối.
_Avoid_: tổng quan (đó là trang tình hình công ty hoặc Unit), bảng công, chi tiết chấm công

**Điểm cần xử lý** (`AttendanceIssue`):
Một ca hoặc một ngày của một người mà kết quả còn sửa được trước khi chốt tháng: ca thiếu mốc, ca vắng Admin chưa quyết, ngày thiếu logwork Admin chưa quyết (kể cả Pending). Đi muộn, về sớm và việc Admin đã quyết không phải điểm cần xử lý.
_Avoid_: vi phạm (ca thiếu mốc không phải vi phạm), đơn chờ duyệt (đó là việc của Admin)

## Vi phạm và trừ công

**Phút thiếu hụt** (`Shortfall`):
Số phút đi muộn và về sớm của một ngày bị tính vào lũy kế, sau khi đã trừ phần được ân hạn và làm bù.
_Avoid_: phút phạt, penalty

**Phút thiếu hụt lũy kế** (`MonthlyShortfall`):
Tổng phút thiếu hụt của mọi ngày trong tháng. Đây là con số tính ra, không phải một bộ đếm riêng.
_Avoid_: bộ đếm lũy kế, counter

**Công bị trừ** (`MonthlyDeduction`):
Số công trừ vào cuối tháng theo bậc của phút thiếu hụt lũy kế: đủ 60 phút trừ 0.25 công, rồi cứ thêm 120 phút trừ thêm 0.25 công. Tháng chưa chốt thì chỉ là tạm tính, có thể tăng hoặc giảm. Không gồm công mất vì ca Ro.
_Avoid_: tiền phạt, KL (đó là nghỉ không lương)

**Nghỉ phép** (`Leave`):
Ca người đó được nghỉ với mã P, Ô hoặc KL. Có hai nguồn: dòng nghỉ phép HR nhập, và ca vắng Admin quyết P hoặc KL. Người nghỉ ca nào thì không phải chấm công ca đó.
_Avoid_: vắng (đó là ca vắng hoặc vắng không phép)

**Vi phạm** (`Violation`):
Một lần không tuân thủ được ghi nhận: đi muộn không được ân hạn, về sớm, thiếu logwork bị Admin từ chối, vắng không phép, hoặc vi phạm nội quy về thời gian do Admin đánh dấu. Ca thiếu mốc không phải vi phạm.
_Avoid_: lỗi, lần phạt

**Vắng không phép** (`AbsentUnexcused`):
Ca vắng Admin quyết Ro. Là một vi phạm; ca vắng quyết "Full day" chỉ tính một vi phạm.
_Avoid_: nghỉ không phép (đó là KL, nghỉ không lương)

**Vi phạm nội quy thời gian** (`TimeRuleBreach`):
Vi phạm Admin đánh dấu thêm khi quyết một ca vắng, bất kể mã P, KL hay Ro.
_Avoid_: vi phạm khác

**Người vi phạm lặp lại** (`RepeatViolator`):
Người có từ 2 vi phạm trở lên trong một tuần.
_Avoid_: người vi phạm nhiều

**Mail nhắc đi muộn** (`LateReminder`):
Mail HR gửi riêng cho từng người có ít nhất một ca đi muộn trên 15 phút trong một tháng, liệt kê mọi lần người đó In sau giờ bắt đầu ca trong tháng, kể cả lần từ 15 phút trở xuống và lần được ân hạn. Head của Unit hiện tại được CC. Chỉ để nhắc, không đổi cách tính công.
_Avoid_: báo cáo tháng, cảnh báo

**Tin nhắc đi muộn** (`WeeklyLateReminder`):
Tin Teams HR Portal tự gửi riêng cho từng người có ít nhất một ca đi muộn trên 15 phút trong tuần, vào ngày làm việc cuối tuần, liệt kê các lần đi muộn trong tuần theo cùng quy tắc với Mail nhắc đi muộn. Không gửi kèm cho Head của người đó. Chỉ để nhắc, không đổi cách tính công.
_Avoid_: báo cáo tuần (đó là báo cáo cho Admin và Head), báo trước đi muộn

**Ân hạn** (`Grace`):
Quyền được làm bù cuối ngày cho một lần đi muộn dưới 30 phút, khi Admin duyệt. Mỗi tuần tối đa 1 lần; đơn bị từ chối không tính là đã dùng.
_Avoid_: miễn trừ, tha muộn

**Làm bù** (`Compensation`):
Ở lại sau giờ kết thúc ca cuối để bù phút muộn đã được ân hạn; chỉ tính phút làm sau giờ đó (design mục 7).
_Avoid_: bù giờ, OT (làm bù không phải OT)

## Xử lý của Admin

**Nhóm Admin** (`AdminChat`):
Group Chat trên Teams gồm các Admin và bot, nơi bot gửi mọi việc cần Admin quyết: đơn ân hạn, ca vắng, ngày thiếu logwork. Một Admin hoặc CEO xử lý là xong.
_Avoid_: group HR, kênh duyệt

**Ca vắng** (`AbsentShift`):
Ca mà đến 08:30 (sáng) hoặc 14:00 (chiều) người đó chưa có mốc In, chờ Admin xác nhận. Ca thôi là ca vắng ngay khi người đó có mốc In (tự bấm hoặc chấm hộ); mốc In đó bị xóa mốc thì ca lại là ca vắng chờ Admin xác nhận, quyết định cũ không giữ.
_Avoid_: nghỉ (đó là mã P hoặc KL), absent

**Quyết định ca vắng** (`AbsenceDecision`):
Admin chọn cho một ca vắng: mã P, KL hoặc Ro; với ca sáng, chỉ ca sáng hay cả ngày ("Full day"); và có vi phạm nội quy thời gian hay không. Admin cũng có thể để Pending. Mốc In đến sau vẫn hủy ca vắng.
_Avoid_: duyệt ca vắng

## Logwork

**Logwork** (`Logwork`):
Các dòng công việc nhân viên tự khai cho một ngày làm việc, mỗi dòng nhập khi xong một việc. Mỗi dòng có giờ nhập, dự án, nội dung, có thể có chi tiết và có thể kèm một hoặc nhiều link (PR, tài liệu, ticket). Dòng không có trạng thái. Mọi người Active đều ghi được logwork; chỉ người phải logwork mới bị xét ngày thiếu logwork, người còn lại ghi tự nguyện. Dòng do agent AI của chính người đó ghi bằng token cá nhân vẫn là tự khai; agent chỉ ghi thẳng được khi người đó đang trong ca, ngoài ra thành bản nháp logwork. Không ai ghi logwork cho người khác.
_Avoid_: hoạt động ClickUp, task report, báo cáo ngày

**Chi tiết dòng logwork** (`detail`):
Phần mô tả dài, không bắt buộc, của một dòng logwork, viết thêm cho nội dung (câu tóm tắt ngắn, bắt buộc). Ai xem được dòng thì xem được chi tiết. Chi tiết chỉ nằm trên HR Portal: không chép vào bản lưu ClickUp, không có trong báo cáo hay bảng công, và không ảnh hưởng việc xét ngày thiếu logwork. Bản nháp logwork cũng có chi tiết, và chi tiết đi theo khi xác nhận.
_Avoid_: ghi chú (dễ lẫn với ghi chú về sớm), mô tả, nội dung dài

**Dự án logwork** (`LogworkProject`):
Dự án, sản phẩm hoặc mảng việc thường xuyên (ví dụ Internal, Marketing) mà một dòng logwork thuộc về, chọn từ danh sách do Admin và CEO quản lý. Mỗi dự án có tên, có thể có mô tả giúp người ghi (và agent AI của họ) chọn đúng dự án, và có thể có mã ClickUp. Dòng giữ tên dự án lúc ghi: đổi tên hay ngừng dùng dự án không đổi các dòng đã có.
_Avoid_: hạng mục, category (tên cũ), `LogworkCategory`, loại việc, loại task, nhóm việc

**Mã ClickUp của dự án** (`code`):
Chữ ngắn của dự án, ví dụ `GLA` cho "GLA Talent Platform". Thay cho tên dự án trong tên bản lưu ClickUp, và là thứ agent AI gửi để chọn dự án qua MCP. Không bắt buộc; dự án không có mã thì bản lưu dùng tên dự án, còn agent AI không chọn được dự án đó để ghi logwork; chỉ token quản lý được dự án vẫn thấy nó trong danh sách quản lý. Không hai dự án nào trùng mã (không phân biệt hoa thường). Dòng logwork vẫn giữ tên dự án, không giữ mã; mã không đổi việc gom dòng vào bản lưu. Không phải mã enum lưu trữ.
_Avoid_: mã hạng mục, category code, mã dự án (thiếu chữ ClickUp)

**Nhóm dự án** (`ProjectChat`):
Group Chat trên Teams của một dự án logwork, nơi nhận Tin agent về dự án đó. Mỗi dự án có tối đa một Nhóm dự án, do Admin và CEO gắn; nhiều dự án dùng chung một nhóm được. HR Portal không biết ai ở trong nhóm.
_Avoid_: nhóm team, group dự án, kênh dự án (channel của Teams là thứ khác), Nhóm Admin

**Ngày nhập logwork** (`LogworkDay`):
Ngày một người Active ghi được logwork: ngày làm việc, không phải ngày lễ, từ ngày go-live và ngày vào làm tới hôm nay, chưa quá ngày nghỉ việc. Như nhau cho người phải logwork và người ghi tự nguyện, có chấm công hay không; nghỉ phép cả ngày vẫn là ngày nhập logwork.
_Avoid_: ngày phải logwork

**Ngày thiếu logwork** (`MissingLogwork`):
Ngày làm việc mà người phải logwork (có `LogworkRequired` và có chấm công) vẫn chưa có dòng logwork nào lúc cuối ngày. Admin Accept hoặc Reject trong Nhóm Admin; chỉ Reject mới là vi phạm. Người đó thêm dòng trước khi Admin quyết thì việc xong là "đã có logwork" (`Has logwork`), không cần quyết; xóa hết dòng thì việc mở lại.
_Avoid_: giải trình (không còn đơn giải trình), thiếu task

**Token cá nhân** (`PersonalAccessToken`):
Mã do một người Active tự tạo trên HR Portal để agent AI của mình đọc và ghi logwork của chính mình. Token chỉ gửi được Tin agent khi chủ bật quyền gửi lúc tạo. Token của Admin, CEO hoặc owner còn quản lý được Ngày lễ và Ngày làm thay khi chủ bật quyền đó lúc tạo. Token của Admin hoặc CEO còn quản lý được Dự án logwork, trừ Nhóm dự án và thứ tự, khi chủ bật quyền đó lúc tạo. Chủ thôi giữ vai được phép thì token mất quyền tương ứng ngay. Có tên, có hạn, chủ token tự thu hồi; hết tác dụng khi người đó không còn Active.
_Avoid_: API key, PAT, token MCP

**Tin agent** (`AgentMessage`):
Tin Teams một người Active nhờ agent AI của mình soạn và gửi qua HR Portal, vào một Nhóm dự án hoặc chat 1-1 với một người Active. Luôn ghi tên người gửi, và người đó chịu trách nhiệm về nội dung. Không sửa hay thu hồi được sau khi gửi.
_Avoid_: thông báo (đó là tin HR Portal tự gửi), báo cáo (đó là báo cáo ngày, báo cáo tuần), report

**Bản nháp logwork** (`LogworkDraft`):
Dòng công việc agent AI của một người ghi bằng token cá nhân lúc người đó không đang trong ca (không có ca nào đã có mốc In, chưa có mốc Out mà khung Out còn mở), chờ chính người đó xác nhận trên HR Portal. Chỉ chủ bản nháp thấy bản nháp. Bản nháp chưa phải logwork: không tính cho ngày thiếu logwork, không vào báo cáo, không Sync ClickUp. Agent không xác nhận được; Head và Admin không xác nhận hộ. Trước khi xác nhận, chủ bản nháp sửa được hoặc bỏ. Bản nháp không mang ngày: xác nhận biến nó thành một dòng logwork của ngày xác nhận, giờ nhập là lúc xác nhận; ngày xác nhận không phải ngày nhập logwork hoặc người đó nghỉ phép cả ngày thì chưa xác nhận được. Bản nháp không tự hết hạn.
_Avoid_: dòng chờ duyệt, logwork chưa duyệt

**Bản lưu ClickUp** (`ClickUpArchive`):
Task ClickUp chứa logwork một tuần của một người cho một dự án, nằm trong nơi lưu ClickUp của Unit. Chỉ để lưu trữ: nội dung luôn chép lại từ logwork trên HR Portal (không gồm chi tiết dòng logwork), sửa trên ClickUp sẽ bị ghi đè; xóa hết dòng thì bản lưu còn lại với nội dung rỗng. Bản lưu được gán cho chính người đó khi email của họ khớp một member của Workspace ClickUp. Khi tuần đã qua, HR Portal đóng bản lưu một lần; sync sau đó vẫn cập nhật nội dung mà không mở lại. Mỗi người tự bật cho mình, mặc định tắt.
_Avoid_: task report, báo cáo tuần, nguồn logwork

**Tài khoản ClickUp đã khớp** (`ClickUpUserLink`):
User ID ClickUp của một người, tìm được khi email của họ khớp một member của Workspace, lưu kèm email đã dùng để khớp; chỉ dùng lại khi email đó vẫn trùng email hiện tại của người đó, và bị bỏ khi ClickUp không nhận ID.
_Avoid_: ClickUpUserId trên hồ sơ nhân viên, nhập ID tay

**Sync ClickUp** (`ClickUpSync`):
Lượt ghi các bản lưu ClickUp của một người cho một tuần từ logwork trên HR Portal, một chiều. Tự động cuối mỗi ngày cho tuần hiện tại; tuần đã qua chỉ sync khi có người chủ động kích hoạt.
_Avoid_: đồng bộ hai chiều, đọc ClickUp
