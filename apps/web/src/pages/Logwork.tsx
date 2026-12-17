import type {
  ClickUpSyncWeekDto,
  LogworkCategoryOptionDto,
  LogworkDayDto,
  LogworkDraftDto,
  LogworkMonthDto,
  LogworkPersonDto,
} from '@hr-portal/contract';
import AlertCircleIcon from '~icons/solar/danger-circle-linear';
import CheckCheckIcon from '~icons/solar/check-read-linear';
import CheckCircleIcon from '~icons/solar/check-circle-linear';
import CheckIcon from '~icons/solar/check-linear';
import ChevronLeftIcon from '~icons/solar/alt-arrow-left-linear';
import ChevronRightIcon from '~icons/solar/alt-arrow-right-linear';
import ClipboardListIcon from '~icons/solar/clipboard-list-linear';
import ClockIcon from '~icons/solar/clock-circle-linear';
import InfoIcon from '~icons/solar/info-circle-linear';
import LockIcon from '~icons/solar/lock-keyhole-minimalistic-linear';
import MinusCircleIcon from '~icons/solar/minus-circle-linear';
import PencilIcon from '~icons/solar/pen-linear';
import PlusIcon from '~icons/solar/add-linear';
import Trash2Icon from '~icons/solar/trash-bin-trash-linear';
import { type ReactNode, useCallback, useEffect, useId, useRef, useState } from 'react';
import { Link, Navigate, useLocation, useNavigate, useParams, useSearchParams } from 'react-router';
import { toast } from 'sonner';

import { api, ApiHttpError } from '@/api';
import { Alert, AlertDescription } from '@/components/ui/alert';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { PageHeader } from '@/components/ui/page-header';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { EmptyState, ErrorState, LoadingState } from '@/components/ui/states';
import { Switch } from '@/components/ui/switch';
import { EntryBody, EntryRow, entryKey, LineDialog, LineForm } from '@/components/view-cards/LogworkEditor';
import { busyProps, type Act } from '@/components/view-cards/shared';
import { formatDate, formatDateTime, formatLongDate, isoWeekOf, plural, todayVn } from '@/lib/format';
import { useAction } from '@/lib/use-action';
import { type ApiState, useApi } from '@/lib/use-api';
import { useLiveReload } from '@/lib/use-live-reload';
import { cn } from '@/lib/utils';
import { useMe } from '@/session';
import { Forbidden } from './Forbidden';
import { AgentButton } from './LogworkAgentPanel';
import { NotFoundPage } from './NotFound';

/** `YYYY-MM`, khớp `parseMonth` của API. */
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
/** `YYYY-Www`: tuần ISO, cùng tuần với Bản lưu ClickUp. */
const WEEK = /^\d{4}-W\d{2}$/;

const thisWeek = () => isoWeekOf(todayVn());

/** Phần `?person=` của đường dẫn khi xem logwork người khác (#60); `null` là của chính người xem. */
const personQuery = (person: string | null) => (person === null ? '' : `?person=${encodeURIComponent(person)}`);

/** Trang Logwork của tuần `week`; `person` `null` là của chính người xem. */
const logworkPath = (week: string, person: string | null, hash = '') =>
  `/logwork?week=${week}${person === null ? '' : `&person=${encodeURIComponent(person)}`}${hash}`;

const DAY_MS = 86_400_000;
const addDays = (date: string, n: number) => new Date(Date.parse(`${date}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);
const mondayOf = (date: string) => addDays(date, -((new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7));

/** Thứ 2 của tuần ISO `week`; `null` khi không có tuần đó (sai định dạng, W53 của năm chỉ có 52 tuần). */
function mondayOfWeek(week: string): string | null {
  if (!WEEK.test(week)) return null;
  const monday = addDays(mondayOf(`${week.slice(0, 4)}-01-04`), (Number(week.slice(6)) - 1) * 7);
  return isoWeekOf(monday) === week ? monday : null;
}

const dayMonth = (date: string) => `${date.slice(8)}/${date.slice(5, 7)}`;
const weekdayFormatter = new Intl.DateTimeFormat('en-US', { weekday: 'short', timeZone: 'UTC' });
const shortDay = (date: string) => `${weekdayFormatter.format(new Date(`${date}T00:00:00Z`))} ${dayMonth(date)}`;

type DayTone = 'logged' | 'missing' | 'pending' | 'none' | 'leave' | 'off';

/**
 * Ngày nghỉ phép có dòng thì tính là đã logwork. Người ghi tự nguyện (`required` false, ADR 0013): ngày chưa có dòng là
 * `none`, không phải thiếu logwork. Ngày thiếu logwork tính lúc cuối ngày (GLOSSARY): hôm nay chưa có dòng là `pending`.
 * Ngày không có trong `days` của tháng (ngày lễ, trước ngày vào làm) là `off`.
 */
function toneOf(d: LogworkDayDto | undefined, required: boolean): DayTone {
  if (d === undefined) return 'off';
  if (d.entries.length > 0) return 'logged';
  if (d.onLeave) return 'leave';
  if (!required) return 'none';
  return d.date === todayVn() ? 'pending' : 'missing';
}

/**
 * Trạng thái ngày bằng chữ và icon, màu chỉ đi kèm. Ở dòng đầu của ngày, mã trạng thái để màu trầm (chỉ thiếu logwork có
 * màu) cho nội dung dòng nổi hơn; ô của dải tuần tô nền mềm theo trạng thái (`cell`), chấm ở góc cho ngày thiếu.
 */
const TONE: Record<DayTone, { legend: string; status: string; Icon: typeof CheckCircleIcon; cell: string }> = {
  logged: {
    legend: 'Logged',
    status: 'text-muted-foreground',
    Icon: CheckCircleIcon,
    cell: 'border-info-border bg-info-soft text-info-soft-foreground',
  },
  missing: {
    legend: 'No logwork',
    status: 'text-warning',
    Icon: AlertCircleIcon,
    // Chấm ở góc ô: phân biệt với ô đã có dòng không chỉ bằng màu.
    cell: 'relative border-warning-border bg-warning-soft text-warning-soft-foreground after:absolute after:top-1 after:right-1 after:size-1.5 after:rounded-full after:bg-current',
  },
  pending: { legend: 'No lines yet', status: 'text-muted-foreground', Icon: ClockIcon, cell: 'border-input bg-card text-foreground' },
  none: { legend: 'No lines', status: 'text-muted-foreground', Icon: MinusCircleIcon, cell: 'border-input bg-card text-foreground' },
  leave: {
    legend: 'On leave',
    status: 'text-muted-foreground',
    Icon: MinusCircleIcon,
    cell: 'border-dashed border-input bg-muted/40 text-muted-foreground',
  },
  off: { legend: 'No logwork needed', status: 'text-muted-foreground', Icon: MinusCircleIcon, cell: 'border-transparent text-muted-foreground' },
};

function statusText(d: LogworkDayDto | undefined, tone: DayTone): string {
  const n = d?.entries.length ?? 0;
  return n > 0 ? `${n} ${n === 1 ? 'line' : 'lines'}` : TONE[tone].legend;
}

/** Người và ngày của các lượt ghi trong một panel ngày. */
type DayTarget = { personnelId: string; workDate: string };

/**
 * Ngày thiếu logwork ngoài tuần đang xem, của các tháng còn sửa được, mới nhất trước; mỗi ngày dẫn tới tuần của nó và cuộn
 * tới ngày đó. Ngày thiếu trong tuần đã có ô trên dải tuần nên không nhắc lại ở đây.
 */
function MissingDays({ dates, person }: { dates: string[]; person: string | null }) {
  const headingId = useId();
  if (dates.length === 0) return null;
  return (
    <nav aria-labelledby={headingId} className="flex flex-col gap-2 border-t px-3.5 py-2.5">
      <h2 id={headingId} className="flex items-center gap-1.5 text-sm font-medium text-warning">
        <AlertCircleIcon aria-hidden="true" className="size-4 shrink-0" />
        {plural(dates.length, 'day')} with no logwork in other weeks
      </h2>
      <ul className="flex flex-wrap gap-1.5">
        {dates.map((d) => (
          <li key={d}>
            <Link
              to={logworkPath(isoWeekOf(d), person, `#day-${d}`)}
              className="inline-flex h-11 items-center rounded-sm border border-warning-border bg-warning-soft px-2.5 font-mono text-sm text-warning-soft-foreground tabular-nums transition-colors hover:border-current md:h-8"
            >
              {shortDay(d)}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/** Khóa thông báo của khu bản nháp (bản nháp không thuộc ngày nào). */
const DRAFTS_NOTICE = 'drafts';

interface Notice {
  /** Ngày vừa ghi, hoặc `DRAFTS_NOTICE` cho lượt ghi bản nháp. */
  date: string;
  tone: 'info' | 'error';
  text: string;
}

/**
 * Lượt ghi logwork của trang: một lượt một lúc, mọi nút khóa chung tới khi xong. Server trả màn Check-out của ngày đó
 * nhưng trang không dùng: xong thì tải lại các tháng của tuần (kể cả khi lỗi, vì server có thể đã ghi). Thông báo hay lỗi hiện ở ngày vừa ghi.
 */
function useLogworkWrites(onChanged: () => void) {
  const action = useAction();
  const [notice, setNotice] = useState<Notice | null>(null);

  const actFor = (date: string): Act => ({
    busy: action.busy,
    run: (key, payload) => {
      const sent = action.run(key, payload);
      if (sent === null) return;
      setNotice(null);
      void sent.then((result) => {
        if (result.kind === 'message') {
          setNotice({ date, tone: 'info', text: result.text });
          toast.info(result.text);
        } else if (result.kind === 'error') {
          setNotice({ date, tone: 'error', text: result.text });
          toast.error(result.text);
        } else {
          toast.success('Logwork updated.');
        }
        onChanged();
      });
    },
  });

  return { actFor, notice };
}

/** Thông báo hay lỗi của lượt ghi vừa xong ở một ngày. */
function NoticeAlert({ notice, className }: { notice: Notice; className?: string }) {
  return (
    <Alert
      variant={notice.tone === 'error' ? 'destructive' : 'info'}
      role={notice.tone === 'error' ? 'alert' : 'status'}
      className={className}
    >
      {notice.tone === 'error' ? <AlertCircleIcon aria-hidden="true" /> : <InfoIcon aria-hidden="true" />}
      <AlertDescription>
        {/* Lời báo xác nhận cả ngày nêu mỗi bản nháp cần sửa một dòng. */}
        <p className="whitespace-pre-line">{notice.text}</p>
      </AlertDescription>
    </Alert>
  );
}

/**
 * Nút thêm dòng ở dòng đầu của ngày, mở dialog form. Dòng mới về thì form dựng lại rỗng nhưng dialog vẫn mở, giữ hạng mục
 * vừa chọn, để ghi tiếp dòng sau; server từ chối thì bản nháp còn nguyên và lỗi hiện ngay trong dialog.
 */
/**
 * Độ nổi của nút thêm dòng: `primary` (amber) cho hôm nay khi trang không có nút amber nào khác (One Signal Rule: có bản
 * nháp thì "Confirm all drafts" là nút amber); `secondary` cho ngày thiếu logwork; `quiet` (icon ghost) cho ngày còn lại.
 */
type AddEmphasis = 'primary' | 'secondary' | 'quiet';

function AddLine({
  day,
  required,
  categories,
  base,
  act,
  notice,
  emphasis,
}: {
  day: LogworkDayDto;
  required: boolean;
  categories: LogworkCategoryOptionDto[];
  base: DayTarget;
  act: Act;
  notice: Notice | null;
  emphasis: AddEmphasis;
}) {
  const quiet = emphasis === 'quiet';
  const [open, setOpen] = useState(false);
  const [category, setCategory] = useState('');
  const busyKey = `logwork-add-${day.date}`;

  return (
    <>
      <Button
        variant={quiet ? 'ghost' : emphasis === 'primary' ? 'default' : 'secondary'}
        size={quiet ? 'icon' : 'sm'}
        className={quiet ? 'size-11 md:size-8' : 'h-11 md:h-8'}
        aria-label={quiet ? 'Add line' : undefined}
        title={quiet ? 'Add line' : undefined}
        disabled={act.busy !== null}
        onClick={() => setOpen(true)}
      >
        <PlusIcon aria-hidden="true" />
        {!quiet && 'Add line'}
      </Button>
      <LineDialog
        open={open}
        onOpenChange={setOpen}
        title="Add logwork"
        description={`${formatLongDate(day.date)} · ${statusText(day, toneOf(day, required))}`}
      >
        <LineForm
          key={day.entries.map((e) => e.lineId).join(' ')}
          variant="dialog"
          name="Add logwork"
          categories={categories}
          initial={{ category, content: '', links: '', detail: '' }}
          submitLabel="Add line"
          busyKey={busyKey}
          act={act}
          onSubmit={(fields) => {
            setCategory(fields.category);
            act.run(busyKey, { verb: 'addLogwork', ...base, ...fields });
          }}
          onCancel={() => setOpen(false)}
        />
        {notice !== null && <NoticeAlert notice={notice} />}
      </LineDialog>
    </>
  );
}

/** Người của các lượt ghi bản nháp: bản nháp không thuộc ngày nào. */
type DraftTarget = { personnelId: string };

/**
 * Nút xác nhận một bản nháp logwork (ADR 0011): bản nháp thành dòng logwork của hôm nay, giờ nhập là lúc bấm. Server
 * từ chối thì lời báo hiện ở khu bản nháp.
 */
function ConfirmDraftButton({ draftId, base, act }: { draftId: string; base: DraftTarget; act: Act }) {
  const key = `draft-confirm-${draftId}`;
  return (
    <Button
      variant="ghost"
      size="icon"
      aria-label="Confirm draft"
      title="Confirm draft"
      {...busyProps(act, key)}
      onClick={() => act.run(key, { verb: 'confirmDraft', ...base, draftId })}
    >
      <CheckIcon aria-hidden="true" />
    </Button>
  );
}

/** Nút xác nhận mọi bản nháp (ADR 0011): cả hoặc không; server nêu bản nháp cần sửa khi có bản phạm luật. */
function ConfirmAllDrafts({ base, act }: { base: DraftTarget; act: Act }) {
  const key = 'drafts-confirm';
  return (
    <Button
      size="sm"
      className="h-11 w-full md:h-8 @xl:w-auto"
      {...busyProps(act, key)}
      onClick={() => act.run(key, { verb: 'confirmDrafts', ...base })}
    >
      <CheckCheckIcon aria-hidden="true" />
      Confirm all drafts
    </Button>
  );
}

/** Bản nháp dưới dạng dòng logwork để dùng chung phần hiển thị, khóa của dòng: giờ là lúc agent tạo. */
const asEntry = (d: LogworkDraftDto) => ({
  lineId: d.draftId,
  addedAt: d.createdAt,
  category: d.category,
  content: d.content,
  links: d.links,
  detail: d.detail,
});

/**
 * Một bản nháp logwork của chủ (ADR 0011): giờ là lúc agent tạo (kèm ngày khi không phải hôm nay). Xác nhận, sửa trong
 * dialog, bỏ sau khi xác nhận, tháng nào cũng được. Server từ chối lượt sửa thì lời báo hiện trong dialog, nội dung đang
 * sửa còn nguyên.
 */
function DraftRow({
  draft,
  categories,
  base,
  act,
  notice,
}: {
  draft: LogworkDraftDto;
  categories: LogworkCategoryOptionDto[];
  base: DraftTarget;
  act: Act;
  notice: Notice | null;
}) {
  const [editing, setEditing] = useState(false);
  const target = { ...base, draftId: draft.draftId };
  const editKey = `draft-edit-${draft.draftId}`;
  const discardKey = `draft-discard-${draft.draftId}`;

  return (
    <li className="flex flex-col gap-1 py-2 pr-1.5 pl-3 @xl:flex-row @xl:items-start @xl:gap-2">
      <EntryBody entry={asEntry(draft)} workDate={todayVn()} />
      {/* Panel hẹp dưới 36rem: ba nút 44px xuống dưới chữ, căn phải, để nội dung bản nháp dùng hết bề ngang. */}
      <div className="flex shrink-0 justify-end [&>button]:size-11 md:[&>button]:size-9">
        <ConfirmDraftButton draftId={draft.draftId} base={base} act={act} />
        <Button variant="ghost" size="icon" aria-label="Edit draft" onClick={() => setEditing(true)} disabled={act.busy !== null}>
          <PencilIcon aria-hidden="true" />
        </Button>
        <LineDialog open={editing} onOpenChange={setEditing} title="Edit draft" description={`Created ${formatDateTime(draft.createdAt)}`}>
          <LineForm
            variant="dialog"
            name="Edit draft"
            categories={categories}
            initial={{ category: draft.category, content: draft.content, links: draft.links.join('\n'), detail: draft.detail ?? '' }}
            submitLabel="Save"
            busyKey={editKey}
            act={act}
            onSubmit={(fields) => act.run(editKey, { verb: 'editDraft', ...target, ...fields })}
            onCancel={() => setEditing(false)}
          />
          {notice !== null && <NoticeAlert notice={notice} />}
        </LineDialog>
        <AlertDialog>
          <AlertDialogTrigger asChild>
            <Button variant="ghost" size="icon" aria-label="Discard draft" {...busyProps(act, discardKey)}>
              <Trash2Icon aria-hidden="true" />
            </Button>
          </AlertDialogTrigger>
          <AlertDialogContent className="bg-popover shadow-none">
            <AlertDialogHeader>
              <AlertDialogTitle className="font-display">Discard this draft?</AlertDialogTitle>
              <AlertDialogDescription className="break-words">
                {draft.category}: {draft.content}
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction variant="destructive" onClick={() => act.run(discardKey, { verb: 'discardDraft', ...target })}>
                Discard
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>
    </li>
  );
}

/**
 * Khu "chờ xác nhận" trên trang Logwork của chủ (ADR 0011): mọi bản nháp agent ghi ngoài ca, không thuộc ngày nào, theo
 * giờ tạo. Xác nhận thì thành dòng của hôm nay; tháng đã chốt không chặn. Không thuộc tuần nào nên đứng trên thanh chuyển
 * tuần, kèm số bản nháp cạnh nhãn.
 */
function DraftsPanel({
  drafts,
  categories,
  base,
  act,
  notice,
}: {
  drafts: LogworkDraftDto[];
  categories: LogworkCategoryOptionDto[];
  base: DraftTarget;
  act: Act;
  notice: Notice | null;
}) {
  const headingId = useId();
  return (
    <section aria-labelledby={headingId} className="@container mb-6 rounded-md border border-dashed bg-muted/30">
      {/* Panel hẹp dưới 36rem: nút xuống dưới chữ, tràn ngang (như `ListSection`), để mô tả không bị ép thành cột hẹp. */}
      <div className="flex flex-col gap-2.5 px-3.5 py-2 @xl:flex-row @xl:items-center @xl:justify-between @xl:gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h2 id={headingId} className="label-caps text-label">
              Awaiting confirmation
            </h2>
            <Badge variant="warning">{drafts.length}</Badge>
          </div>
          <p className="mt-1 text-xs text-muted-foreground">
            Drafts from your AI agent, written outside your shift. Not logwork yet: confirming adds them to today.
          </p>
        </div>
        <ConfirmAllDrafts base={base} act={act} />
      </div>
      <ul aria-label="Drafts" className="divide-y border-t">
        {/* Khóa theo cả nội dung: sửa thành công thì bản nháp dựng lại và đóng dialog sửa. */}
        {drafts.map((d) => (
          <DraftRow key={entryKey(asEntry(d))} draft={d} categories={categories} base={base} act={act} notice={notice} />
        ))}
      </ul>
      {notice !== null && <NoticeAlert notice={notice} className="mx-3.5 my-3 w-auto" />}
    </section>
  );
}

/**
 * Một ngày của tuần: tiêu đề ngày (năm chỉ cho trình đọc màn hình), mã trạng thái, nút thêm dòng và các dòng logwork luôn
 * mở. Không có khung riêng: các ngày nằm chung một panel, ngăn bằng Hairline; dòng đầu của ngày nền `muted` để tách ngày
 * này với ngày kia.
 */
function DaySection({
  date,
  day,
  closed,
  required,
  categories,
  readOnly,
  base,
  act,
  notice,
  addEmphasis,
}: {
  date: string;
  /** `undefined`: không phải ngày nhập logwork (lễ, trước ngày vào làm). */
  day: LogworkDayDto | undefined;
  closed: boolean;
  required: boolean;
  categories: LogworkCategoryOptionDto[];
  readOnly: boolean;
  base: DayTarget;
  act: Act;
  notice: Notice | null;
  addEmphasis: AddEmphasis;
}) {
  const headingId = useId();
  const tone = toneOf(day, required);
  const { Icon } = TONE[tone];
  const today = date === todayVn();
  const long = formatLongDate(date);

  return (
    <section
      id={`day-${date}`}
      aria-labelledby={headingId}
      aria-current={today ? 'date' : undefined}
      tabIndex={-1}
      className="scroll-mt-20 outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
    >
      <div className="flex min-h-14 items-center gap-3 bg-muted/60 px-3.5 py-2">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
            {/* Thanh chuyển tuần đã nêu năm: bỏ năm cho tiêu đề gọn, trình đọc màn hình vẫn đọc đủ. */}
            <h2 id={headingId} className="text-[0.9375rem] leading-snug">
              {/* `time` mặc định là mono (base.css): tiêu đề ngày giữ chữ display như tiêu đề panel. */}
              <time dateTime={date} className="font-display">
                {long.slice(0, -5)}
                <span className="sr-only">{long.slice(-5)}</span>
              </time>
            </h2>
            {today && <Badge variant="secondary">Today</Badge>}
          </div>
          <p className={cn('label-caps mt-0.5 flex flex-wrap items-center gap-x-2.5', TONE[tone].status)}>
            <span className="inline-flex items-center gap-1">
              <Icon aria-hidden="true" className="size-3.5 shrink-0" />
              {statusText(day, tone)}
            </span>
            {closed && (
              <span className="inline-flex items-center gap-1 text-muted-foreground">
                <LockIcon aria-hidden="true" className="size-3.5" />
                Closed
              </span>
            )}
          </p>
        </div>
        {!readOnly && day !== undefined && (
          <AddLine
            day={day}
            required={required}
            categories={categories}
            base={base}
            act={act}
            notice={notice}
            emphasis={addEmphasis}
          />
        )}
      </div>
      {day !== undefined && day.entries.length > 0 && (
        <ul aria-label={`Logwork on ${formatDate(date)}`} className="divide-y border-t">
          {/* Khóa theo cả nội dung: sửa thành công thì dòng dựng lại và đóng form sửa. */}
          {day.entries.map((e) => (
            <EntryRow key={entryKey(e)} entry={e} categories={categories} base={base} act={act} readOnly={readOnly} />
          ))}
        </ul>
      )}
      {notice !== null && <NoticeAlert notice={notice} className="mx-3.5 my-3 w-auto" />}
    </section>
  );
}

/**
 * Các ngày của tuần cần hiện, mới nhất trước: Thứ 2 tới Thứ 6 đã tới, Thứ 7 và CN chỉ khi là ngày làm thay (có trong
 * `days`, ADR 0015). Mỗi ngày kèm tháng của nó: tuần vắt hai tháng lấy ngày từ cả hai.
 */
function daysOfWeek(monday: string, months: LogworkMonthDto[]) {
  const today = todayVn();
  const byMonth = new Map(months.map((m) => [m.month, m]));
  const byDate = new Map(months.flatMap((m) => m.days.map((d) => [d.date, d] as const)));
  return Array.from({ length: 7 }, (_, i) => addDays(monday, i))
    .filter((date, i) => date <= today && (i < 5 || byDate.has(date)))
    .reverse()
    .map((date) => ({ date, day: byDate.get(date), month: byMonth.get(date.slice(0, 7)) }));
}

/** Ngày thiếu logwork của các tháng còn sửa được đã tải, mới nhất trước; hôm nay chưa tính (GLOSSARY). */
const missingDates = (months: LogworkMonthDto[]) =>
  months
    .filter((m) => m.required && !m.closed)
    .flatMap((m) => m.days.filter((d) => toneOf(d, true) === 'missing').map((d) => d.date))
    .sort()
    .reverse();

/**
 * Dải tuần: mỗi ô một ngày Thứ 2 tới Thứ 6 (Thứ 7, CN khi là ngày làm thay, có trong `days`), tô theo trạng thái và dẫn tới
 * ngày đó trong danh sách; ngày chưa tới chỉ có số. Dưới dải là các ngày thiếu logwork ở tuần khác.
 */
function WeekStrip({
  week,
  monday,
  months,
  person,
  missing,
}: {
  week: string;
  monday: string;
  months: LogworkMonthDto[];
  person: string | null;
  /** Mọi ngày thiếu logwork đã tải, cả trong lẫn ngoài tuần. */
  missing: string[];
}) {
  const today = todayVn();
  const { required } = months[0]!;
  const byDate = new Map(months.flatMap((m) => m.days.map((d) => [d.date, d] as const)));
  const dates = Array.from({ length: 7 }, (_, i) => addDays(monday, i)).filter((date, i) => i < 5 || byDate.has(date));
  // Tên thứ nằm trong ô (không phải một hàng riêng phía trên) để dải tuần thấp hơn trên điện thoại.
  const cell = 'flex h-12 flex-col items-center justify-center rounded-sm border font-mono text-sm leading-tight tabular-nums md:h-11';

  return (
    <div className="rounded-md border bg-card">
      <nav aria-label={`Days of ${week.slice(5)}`}>
        <ol className="grid gap-1.5 px-3.5 py-3" style={{ gridTemplateColumns: `repeat(${dates.length}, minmax(0, 1fr))` }}>
          {dates.map((date) => {
            const day = byDate.get(date);
            const tone = toneOf(day, required);
            const name = weekdayFormatter.format(new Date(`${date}T00:00:00Z`));
            // Tên đọc cho trình đọc màn hình chứa đúng chữ hiện trên ô (thứ, số ngày), thêm tháng và trạng thái.
            const label = (status: string) => (
              <>
                <span className="text-[0.625rem] font-normal tracking-wider uppercase">{name}</span>{' '}
                <span className={cn(date === today && 'underline decoration-2 underline-offset-4')}>{Number(date.slice(8))}</span>
                <span className="sr-only">
                  /{date.slice(5, 7)}: {status}
                </span>
              </>
            );
            return (
              <li key={date} className="min-w-0">
                {date > today ? (
                  <span className={cn(cell, 'border-transparent text-muted-foreground')}>{label('upcoming')}</span>
                ) : (
                  <Link
                    to={logworkPath(week, person, `#day-${date}`)}
                    replace
                    aria-current={date === today ? 'date' : undefined}
                    className={cn(
                      cell,
                      'font-semibold transition-colors hover:border-current',
                      TONE[tone].cell,
                    )}
                  >
                    {label(statusText(day, tone).toLowerCase())}
                  </Link>
                )}
              </li>
            );
          })}
        </ol>
      </nav>
      <MissingDays dates={missing.filter((d) => !dates.includes(d))} person={person} />
    </div>
  );
}

/**
 * Tuần đang xem: dải tuần (kèm ngày thiếu logwork ở tuần khác), các ngày của tuần mới nhất trước và `aside` (panel ClickUp
 * của tuần này). Hôm nay đứng riêng một panel, viền Amber Edge khi thêm dòng được; các ngày còn lại chung một panel. Điện
 * thoại xếp một cột: dải tuần, các ngày, panel ClickUp; từ `lg` dải tuần dính ở cột trái 20rem, panel ClickUp ngay dưới.
 * Đường dẫn có `#day-…` thì cuộn tới ngày đó.
 */
function WeekDays({
  week,
  monday,
  months,
  own,
  person,
  writes,
  aside,
}: {
  week: string;
  monday: string;
  /** Tháng này trước, rồi tháng cũ hơn. */
  months: LogworkMonthDto[];
  own: boolean;
  person: string | null;
  writes: ReturnType<typeof useLogworkWrites>;
  aside: ReactNode;
}) {
  const { hash, key } = useLocation();
  // Đi tới ngày (dải tuần, ngày thiếu ở tuần khác, link cũ): cuộn tới và đưa focus vào ngày đó, để bàn phím và trình đọc
  // màn hình đi tiếp từ đây. Theo cả `key`: bấm lại ô của ngày đang có trên URL vẫn cuộn tới.
  useEffect(() => {
    const target = hash.startsWith('#day-') ? document.getElementById(hash.slice(1)) : null;
    target?.scrollIntoView?.({ block: 'start' });
    target?.focus({ preventScroll: true });
  }, [hash, key]);
  const current = months[0]!;
  const today = todayVn();
  const days = daysOfWeek(monday, months);
  const icon = <ClipboardListIcon className="size-5" aria-hidden="true" />;
  // Người ghi tự nguyện (ADR 0013): trang như người phải logwork, kèm một dòng báo logwork không bắt buộc.
  const optional = !current.required && (
    <Alert variant="info" role="note" className="mb-3 sm:mb-4">
      <InfoIcon aria-hidden="true" />
      <AlertDescription>
        <p>
          {own
            ? 'Logwork is optional for you. Days without logwork are not counted as missing.'
            : `Logwork is optional for ${current.person.fullName}.`}
        </p>
      </AlertDescription>
    </Alert>
  );
  const section = ({ date, day, month }: ReturnType<typeof daysOfWeek>[number]) => {
    const missing = toneOf(day, current.required) === 'missing';
    return (
      <DaySection
        key={date}
        date={date}
        day={day}
        closed={month?.closed === true && day !== undefined}
        required={current.required}
        categories={current.categories}
        readOnly={!own || month === undefined || month.closed}
        base={{ personnelId: current.person.personnelId, workDate: date }}
        act={writes.actFor(date)}
        notice={writes.notice?.date === date ? writes.notice : null}
        addEmphasis={date === today ? (current.drafts.length > 0 ? 'secondary' : 'primary') : missing ? 'secondary' : 'quiet'}
      />
    );
  };
  const todays = days.filter((d) => d.date === today);
  const rest = days.filter((d) => d.date !== today);
  const todayEditable = own && todays.some((d) => d.day !== undefined && d.month !== undefined && !d.month.closed);

  return (
    <>
      {optional}
      <div className="grid gap-3 sm:gap-4 lg:grid-cols-[20rem_minmax(0,1fr)] lg:grid-rows-[auto_1fr] lg:items-start lg:gap-x-8">
        {/* Từ `lg` dải tuần dính khi cuộn: nhìn tổng quan và nhảy sang ngày khác không phải cuộn ngược lên. */}
        <div className="lg:sticky lg:top-20 lg:z-10 lg:col-start-1 lg:row-start-1">
          <WeekStrip week={week} monday={monday} months={months} person={person} missing={missingDates(months)} />
        </div>
        <div className="flex flex-col gap-3 sm:gap-4 lg:col-start-2 lg:row-span-2 lg:row-start-1">
          {days.every((d) => d.day === undefined) ? (
            <EmptyState title="No working days to log" icon={icon}>
              This week has no working days to log yet.
            </EmptyState>
          ) : (
            <>
              {todays.length > 0 && (
                <div className={cn('overflow-hidden rounded-md border bg-card', todayEditable && 'border-primary-edge')}>
                  {todays.map(section)}
                </div>
              )}
              {rest.length > 0 && <div className="divide-y overflow-hidden rounded-md border bg-card">{rest.map(section)}</div>}
            </>
          )}
        </div>
        {aside !== null && <div className="lg:col-start-1 lg:row-start-2">{aside}</div>}
      </div>
    </>
  );
}

/** Tuần trước, tuần sau (tới tuần này) và nút về tuần này; nhãn là mã tuần ISO và ngày Thứ 2 tới CN. */
function WeekToolbar({ week, monday, person }: { week: string; monday: string; person: string | null }) {
  const current = thisWeek();
  const pager = 'size-11 px-0 md:size-9';
  const nextIcon = <ChevronRightIcon className="size-4" aria-hidden="true" />;

  return (
    <div className="flex min-w-64 flex-1 items-center gap-1.5">
      <Button asChild variant="outline" className={pager}>
        <Link to={logworkPath(isoWeekOf(addDays(monday, -7)), person)} aria-label="Previous week">
          <ChevronLeftIcon className="size-4" aria-hidden="true" />
        </Link>
      </Button>
      <p className="min-w-0 flex-1 text-center font-display text-sm font-semibold whitespace-nowrap sm:flex-none sm:px-2 sm:text-base">
        <span className="font-mono tabular-nums">{week.slice(5)}</span> · {dayMonth(monday)} – {dayMonth(addDays(monday, 6))}
      </p>
      {week < current ? (
        <Button asChild variant="outline" className={pager}>
          <Link to={logworkPath(isoWeekOf(addDays(monday, 7)), person)} aria-label="Next week">
            {nextIcon}
          </Link>
        </Button>
      ) : (
        <Button variant="outline" className={pager} disabled aria-label="Next week">
          {nextIcon}
        </Button>
      )}
      {week !== current && (
        <Button asChild variant="secondary" className="h-11 md:h-9">
          <Link to={logworkPath(current, person)}>This week</Link>
        </Button>
      )}
    </div>
  );
}

const ABOUT = 'Your working days and the work you logged on each.';

/** Kết quả lần Sync ClickUp gần nhất của tuần, một câu. */
function lastSyncText(s: ClickUpSyncWeekDto): string {
  const last = s.lastSync;
  if (last === null) return 'Never synced.';
  const at = formatDateTime(last.at);
  switch (last.outcome) {
    case 'synced':
      return `Synced ${s.week} on ${at}.`;
    case 'failed':
      return `Sync failed on ${at}.`;
    case 'noFolder':
      return `Not synced on ${at}: your Unit has no ClickUp Folder.`;
  }
}

/**
 * Sync ClickUp của người xem (ADR 0005) cho tuần đang xem của trang: công tắc bật, tắt (khóa kèm lý do khi không có Unit
 * hay Folder), kết quả lần sync gần nhất của tuần, link các task và nút sync tay tuần đó. Bật thì server sync luôn tuần hiện tại; sync lỗi công tắc vẫn bật. Đang tải thì hiện skeleton trong khung
 * panel, tải lỗi thì báo lỗi kèm nút Retry trong panel; trang Logwork vẫn dùng được.
 */
function ClickUpSyncPanel({ week }: { week: string }) {
  const { state, retry } = useApi<ClickUpSyncWeekDto>(`/api/clickup-sync/${week}`);
  // Kết quả lượt ghi gần nhất của tuần (trang dựng lại panel khi đổi tuần).
  const [saved, setSaved] = useState<ClickUpSyncWeekDto | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const headingId = useId();
  const reasonId = useId();
  const data = saved ?? (state.status === 'ready' ? state.data : null);
  // Panel nằm trong cột 20rem từ `lg`: dòng đầu chỉ có nhãn và công tắc, mô tả xuống dưới tràn ngang.
  const header = (control: ReactNode, reason?: ReactNode) => (
    <div className="px-3.5 py-2">
      <div className="flex items-center justify-between gap-3">
        <h2 id={headingId} className="label-caps text-label">
          Sync to ClickUp
        </h2>
        {control}
      </div>
      <p className="mt-1 text-sm text-muted-foreground">
        Copies your logwork to your Unit&apos;s ClickUp Folder, one task per category each week.
      </p>
      {reason}
    </div>
  );
  if (data === null) {
    return (
      <section aria-labelledby={headingId} className="rounded-md border bg-card">
        {header(state.status !== 'error' && <Skeleton aria-hidden="true" className="my-1.5 h-5 w-16 shrink-0 md:my-0" />)}
        {state.status === 'error' ? (
          <div className="border-t p-3.5">
            <ErrorState title="Unable to load ClickUp sync" onRetry={retry}>
              {state.error.message}
            </ErrorState>
          </div>
        ) : (
          <LoadingState variant="clickup-sync" />
        )}
      </section>
    );
  }
  const viewed = data.week === week ? data : null;

  /** Bật, tắt trả bản của tuần hiện tại: đang xem tuần khác thì tải lại tuần đang xem. */
  const write = (request: Promise<ClickUpSyncWeekDto>) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    request
      .then((next) => (next.week === week ? next : api.get<ClickUpSyncWeekDto>(`/api/clickup-sync/${week}`)))
      .then(
        (next) => {
          setBusy(false);
          setSaved(next);
        },
        (e: unknown) => {
          setBusy(false);
          setError(e instanceof Error ? e.message : String(e));
        },
      );
  };
  const toggle = (enabled: boolean) => write(api.put<ClickUpSyncWeekDto>('/api/clickup-sync', { enabled }));
  const sync = () => write(api.post<ClickUpSyncWeekDto>(`/api/clickup-sync/${week}`, {}));
  const blocked = data.blockedReason !== null;
  // Bị chặn (không có Unit hay Folder) chỉ cấm bật; người đang bật vẫn tắt được.
  const locked = blocked && !data.enabled;

  return (
    <section aria-labelledby={headingId} className="rounded-md border bg-card">
      {header(
        // Công tắc disabled không nhận hover; title đặt ở label bọc ngoài để chuột vẫn thấy lý do (như `UnitStatus`).
        <label
          className={cn('-my-1.5 inline-flex min-h-11 shrink-0 items-center gap-2.5 md:min-h-8', !locked && 'cursor-pointer')}
          title={locked ? (data.blockedReason ?? undefined) : undefined}
        >
          <Switch
            checked={data.enabled}
            disabled={locked}
            aria-label="Sync to ClickUp"
            aria-describedby={blocked ? reasonId : undefined}
            onCheckedChange={toggle}
          />
          <span aria-hidden="true" className={cn('text-sm', data.enabled ? 'text-foreground' : 'text-muted-foreground')}>
            {data.enabled ? 'On' : 'Off'}
          </span>
          {locked && <LockIcon aria-hidden="true" className="size-3.5 text-muted-foreground" />}
        </label>,
        blocked && (
          <p id={reasonId} className="mt-1 text-xs text-muted-foreground">
            {data.blockedReason}
          </p>
        ),
      )}
      {viewed === null && (
        <div className="border-t px-3.5 py-2.5">
          <LoadingState variant="text" lines={1} />
        </div>
      )}
      {viewed !== null && (viewed.enabled || viewed.lastSync !== null) && (
        <div className="flex flex-col gap-1.5 border-t px-3.5 py-2.5 text-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className={viewed.lastSync?.outcome === 'failed' ? 'text-destructive' : 'text-subtle-foreground'}>
              {lastSyncText(viewed)}
            </p>
            {viewed.canSync && (
              <Button size="sm" variant="outline" className="h-11 md:h-8" disabled={busy} onClick={sync}>
                {busy ? 'Syncing…' : 'Sync to ClickUp'}
              </Button>
            )}
          </div>
          {viewed.lastSync?.error != null && <p className="text-destructive">{viewed.lastSync.error}</p>}
          {viewed.tasks.length > 0 && (
            <ul aria-label={`ClickUp tasks of ${viewed.week}`} className="flex flex-wrap gap-x-4 gap-y-1">
              {viewed.tasks.map((t) => (
                <li key={t.category}>
                  <a href={t.url} target="_blank" rel="noreferrer" className="text-info underline-offset-4 hover:underline">
                    {t.category}
                  </a>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      {error !== null && (
        <Alert variant="destructive" role="alert" className="mx-3.5 mb-3 w-auto">
          <AlertCircleIcon aria-hidden="true" />
          <AlertDescription>
            <p>{error}</p>
          </AlertDescription>
        </Alert>
      )}
    </section>
  );
}

/** Hạn sửa của tháng này; tháng không có ngày nào thì giữ câu giới thiệu. */
function description(data: LogworkMonthDto, own: boolean): string {
  if (!own) return `${data.person.fullName}'s logwork. You can view it but not change it.`;
  if (data.days.length === 0) return ABOUT;
  const at = formatDateTime(data.closesAt);
  return data.closed
    ? `This month closed on ${at}. Logwork can no longer be changed.`
    : `You can add or fix logwork for any day of this month until ${at}.`;
}

/**
 * Bộ chọn người của Head, Admin, CEO (#60): người xem và những người người xem đọc được. Chọn chính mình thì bỏ `?person=`;
 * đổi người giữ tuần đang xem.
 */
function PersonSwitcher({ week, people, value }: { week: string; people: LogworkPersonDto[]; value: string }) {
  const me = useMe();
  const navigate = useNavigate();
  const id = useId();

  return (
    <div className="flex w-full items-center gap-3 sm:w-auto">
      <label htmlFor={id} className="shrink-0 text-sm font-medium">
        Person
      </label>
      <Select value={value} onValueChange={(p) => void navigate(logworkPath(week, p === me.employee?.personnelId ? null : p))}>
        {/* Nhãn dài (mã, tên, Unit) không đẩy ô tràn màn hình: ô co được, chữ cắt bằng dấu … thay vì cụt. */}
        <SelectTrigger
          id={id}
          className="w-full min-w-0 sm:w-80 *:data-[slot=select-value]:block *:data-[slot=select-value]:min-w-0 *:data-[slot=select-value]:truncate"
        >
          <SelectValue placeholder="Select a person" />
        </SelectTrigger>
        <SelectContent>
          {people.map((p) => (
            <SelectItem key={p.personnelId} value={p.personnelId}>
              {p.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

/**
 * Các tháng cần tải cho tuần bắt đầu `monday`: tháng của từng ngày trong tuần (tới tháng này) và tháng này (ngày thiếu
 * logwork ngoài tuần), mới nhất trước. Ngày 1 thêm tháng trước: tháng đó còn sửa được tới 10:30 ngày 1, ngày thiếu của nó
 * phải có trong dải. Tuần vắt hai tháng tải cả hai; contract vẫn theo tháng.
 */
function monthsOf(monday: string): string[] {
  const today = todayVn();
  const current = today.slice(0, 7);
  const months = new Set([current]);
  if (today.endsWith('-01')) months.add(addDays(today, -1).slice(0, 7));
  for (let i = 0; i < 7; i++) {
    const m = addDays(monday, i).slice(0, 7);
    if (m <= current) months.add(m);
  }
  return [...months].sort().reverse();
}

/**
 * Như `useApi` cho nhiều đường dẫn một lúc: sẵn sàng khi mọi bản đã về, lỗi khi một bản lỗi. `refresh` tải lại ngầm, lỗi
 * thì giữ bản cũ.
 */
function useAll<T>(paths: string[]): { state: ApiState<T[]>; retry: () => void; refresh: () => void } {
  const [state, setState] = useState<ApiState<T[]>>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  // Chỉ lượt tải mới nhất được ghi vào state (tránh bản cũ về trễ đè bản mới).
  const latest = useRef(0);
  const key = paths.join(' ');

  const load = useCallback(
    (quiet: boolean) => {
      const id = ++latest.current;
      Promise.all(key.split(' ').map((p) => api.get<T>(p))).then(
        (data) => {
          if (id === latest.current) setState({ status: 'ready', data });
        },
        (e: unknown) => {
          if (id === latest.current && !quiet) setState({ status: 'error', error: e instanceof Error ? e : new Error(String(e)) });
        },
      );
    },
    [key],
  );
  useEffect(() => load(false), [load, attempt]);
  const retry = useCallback(() => {
    setState({ status: 'loading' });
    setAttempt((n) => n + 1);
  }, []);
  const refresh = useCallback(() => load(true), [load]);

  return { state, retry, refresh };
}

function LogworkLoader({
  week,
  monday,
  person,
  people,
}: {
  week: string;
  monday: string;
  person: string | null;
  people: LogworkPersonDto[] | null;
}) {
  const me = useMe();
  const { state, retry, refresh } = useAll<LogworkMonthDto>(monthsOf(monday).map((m) => `/api/logwork/${m}${personQuery(person)}`));
  // Agent của chủ vừa ghi dòng hay bản nháp (ADR 0011): server báo `today` cho chủ, trang tải lại ngầm.
  useLiveReload(['today'], refresh);
  const writes = useLogworkWrites(refresh);

  if (state.status === 'error' && state.error instanceof ApiHttpError) {
    if (state.error.status === 404) return <NotFoundPage />;
    if (state.error.status === 403) return <Forbidden message={state.error.message} />;
  }

  const myId = me.employee?.personnelId ?? '';
  // Tháng này đứng đầu: người, hạng mục, bản nháp và hạn sửa lấy từ đây.
  const current = state.status === 'ready' ? state.data[0]! : null;
  const own = current !== null && current.person.personnelId === myId;
  // Link thẳng tới người không có trong bộ chọn (đã nghỉ): thêm người đó để ô chọn không trống.
  const shown = current?.person ?? null;
  const options =
    people !== null && shown !== null && !people.some((p) => p.personnelId === shown.personnelId)
      ? [...people, { personnelId: shown.personnelId, label: `${shown.personnelId} - ${shown.fullName}` }]
      : people;
  // Thứ tự theo việc chính: bản nháp chờ xác nhận (không thuộc tuần nào) đứng trên hàng chọn người và tuần; panel ClickUp
  // đi theo tuần đang xem; kết nối agent là cài đặt làm một lần nên mở bằng nút trên header.
  return (
    <section>
      <PageHeader
        title="Logwork"
        description={current !== null ? description(current, own) : ABOUT}
        actions={me.logworkMcpEnabled === true && own ? <AgentButton /> : undefined}
      />
      {own && current.drafts.length > 0 && (
        <DraftsPanel
          drafts={current.drafts}
          categories={current.categories}
          base={{ personnelId: current.person.personnelId }}
          act={writes.actFor(DRAFTS_NOTICE)}
          notice={writes.notice?.date === DRAFTS_NOTICE ? writes.notice : null}
        />
      )}
      {/* Bộ chọn người và thanh chuyển tuần chung một hàng; màn hẹp thì thanh tuần xuống dòng. */}
      <div className="mb-4 flex flex-wrap items-center gap-x-6 gap-y-3 md:mb-6">
        {options !== null && <PersonSwitcher week={week} people={options} value={person ?? myId} />}
        <WeekToolbar week={week} monday={monday} person={person} />
      </div>
      {state.status === 'loading' && <LoadingState variant="logwork" />}
      {state.status === 'error' && <ErrorState onRetry={retry}>{state.error.message}</ErrorState>}
      {state.status === 'ready' && (
        <WeekDays
          week={week}
          monday={monday}
          months={state.data}
          own={own}
          person={person}
          writes={writes}
          aside={me.clickUpArchiveEnabled === true && own ? <ClickUpSyncPanel key={week} week={week} /> : null}
        />
      )}
    </section>
  );
}

/** Tải bộ chọn người một lần cho cả trang; đổi tuần hay người không tải lại. Lỗi thì trang vẫn hiện, không có bộ chọn. */
function LogworkWithPeople({ week, monday, person }: { week: string; monday: string; person: string | null }) {
  const { state } = useApi<LogworkPersonDto[]>('/api/logwork-people');
  const people = state.status === 'ready' ? state.data : null;
  return <LogworkLoader key={`${week}${personQuery(person)}`} week={week} monday={monday} person={person} people={people} />;
}

/**
 * `/logwork?week=YYYY-Www`: logwork của người xem theo tuần ISO, mặc định tuần này (#59); `?person=` xem logwork người
 * khác, chỉ xem (#60). Người xem được chấm công của người khác (`seeAttendanceDetail`) có bộ chọn người; còn lại thì không.
 * Đổi tuần hay người thì bắt đầu lại từ trạng thái đang tải.
 */
export function LogworkPage() {
  const [params] = useSearchParams();
  const me = useMe();
  const week = params.get('week') ?? thisWeek();
  const monday = mondayOfWeek(week);
  if (monday === null) return <NotFoundPage />;
  const person = params.get('person');
  if (me.can.seeAttendanceDetail) return <LogworkWithPeople week={week} monday={monday} person={person} />;
  return <LogworkLoader key={`${week}${personQuery(person)}`} week={week} monday={monday} person={person} people={null} />;
}

/**
 * `/logwork/:month` cũ (link agent MCP, bookmark, `#day-…`): chuyển sang tuần của ngày ở `#day-…`; không có thì tuần
 * này với tháng này, tuần cuối với tháng khác. Giữ `?person=`.
 */
export function LogworkMonthRedirect() {
  const { month = '' } = useParams();
  const { search, hash } = useLocation();
  if (!MONTH.test(month)) return <NotFoundPage />;
  const linked = /^#day-(\d{4}-\d{2}-\d{2})$/.exec(hash)?.[1];
  const [y, m] = month.split('-').map(Number) as [number, number];
  const lastDay = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
  const today = todayVn();
  const day = linked ?? (lastDay < today ? lastDay : today);
  const person = new URLSearchParams(search).get('person');
  return <Navigate to={logworkPath(isoWeekOf(day), person, linked === undefined ? '' : hash)} replace />;
}
