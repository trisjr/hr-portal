import type {
  ClickUpSyncWeekDto,
  LogworkProjectOptionDto,
  LogworkDayDto,
  LogworkDraftDto,
  LogworkMonthDto,
  LogworkPersonDto,
} from '@hr-portal/contract';
import AlertCircleIcon from '~icons/solar/danger-circle-linear';
import CheckCheckIcon from '~icons/solar/check-read-linear';
import CheckIcon from '~icons/solar/check-linear';
import ChevronDownIcon from '~icons/solar/alt-arrow-down-linear';
import ChevronLeftIcon from '~icons/solar/alt-arrow-left-linear';
import ChevronRightIcon from '~icons/solar/alt-arrow-right-linear';
import ClipboardListIcon from '~icons/solar/clipboard-list-linear';
import InfoIcon from '~icons/solar/info-circle-linear';
import LockIcon from '~icons/solar/lock-keyhole-minimalistic-linear';
import PencilIcon from '~icons/solar/pen-linear';
import PlusIcon from '~icons/solar/add-linear';
import Trash2Icon from '~icons/solar/trash-bin-trash-linear';
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { Link, Navigate, useLocation, useNavigate, useParams, useSearchParams } from 'react-router';
import { toast } from 'sonner';

import { api, ApiHttpError } from '@/api';
import { ClickUpSyncResult } from '@/components/ClickUpSyncResult';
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
import { EmptyState, ErrorState, LoadingState } from '@/components/ui/states';
import { EntryBody, EntryRow, entryKey, LineDialog, LineForm, ROW_ACTION } from '@/components/view-cards/LogworkEditor';
import { busyProps, type Act } from '@/components/view-cards/shared';
import { formatDate, formatDateTime, formatLongDate, formatWeekday, isoWeekOf, plural, todayVn } from '@/lib/format';
import { useAction } from '@/lib/use-action';
import { type ApiState, useApi } from '@/lib/use-api';
import { useLiveReload } from '@/lib/use-live-reload';
import { cn } from '@/lib/utils';
import { useMe } from '@/session';
import { Forbidden } from './Forbidden';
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
/** Thứ của ngày `date`, tính từ 0 là Thứ 2. */
const weekdayIndex = (date: string) => (new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7;
const mondayOf = (date: string) => addDays(date, -weekdayIndex(date));

/** Thứ 2 của tuần ISO `week`; `null` khi không có tuần đó (sai định dạng, W53 của năm chỉ có 52 tuần). */
function mondayOfWeek(week: string): string | null {
  if (!WEEK.test(week)) return null;
  const monday = addDays(mondayOf(`${week.slice(0, 4)}-01-04`), (Number(week.slice(6)) - 1) * 7);
  return isoWeekOf(monday) === week ? monday : null;
}

const dayMonth = (date: string) => `${date.slice(8)}/${date.slice(5, 7)}`;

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

/** Trạng thái ngày bằng chữ (`legend`), màu chỉ đi kèm: ô của dải tuần tô nền mềm theo trạng thái (`cell`), chấm ở góc cho ngày thiếu. */
const TONE: Record<DayTone, { legend: string; cell: string }> = {
  logged: { legend: 'Logged', cell: 'border-info-border bg-info-soft text-info-soft-foreground' },
  missing: {
    legend: 'No logwork',
    // Chấm đè lên góc viền: phân biệt với ô đã có dòng không chỉ bằng màu, và không chạm tên thứ khi dải có 7 cột.
    cell: 'relative border-warning-border bg-warning-soft text-warning-soft-foreground after:absolute after:-top-1 after:-right-1 after:size-1.5 after:rounded-full after:bg-current',
  },
  pending: { legend: 'No lines yet', cell: 'border-input bg-card text-foreground' },
  none: { legend: 'No lines', cell: 'border-input bg-card text-foreground' },
  leave: { legend: 'On leave', cell: 'border-dashed border-input bg-muted/40 text-muted-foreground' },
  off: { legend: 'No logwork needed', cell: 'border-transparent text-muted-foreground' },
};

function statusText(d: LogworkDayDto | undefined, tone: DayTone): string {
  const n = d?.entries.length ?? 0;
  return n > 0 ? `${n} ${n === 1 ? 'line' : 'lines'}` : TONE[tone].legend;
}

/** Người và ngày của các lượt ghi trong một panel ngày. */
type DayTarget = { personnelId: string; workDate: string };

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
 * Nút thêm dòng ở dòng đầu của ngày, mở dialog form. Dòng mới về thì form dựng lại rỗng nhưng dialog vẫn mở, giữ dự án
 * vừa chọn, để ghi tiếp dòng sau; server từ chối thì bản nháp còn nguyên và lỗi hiện ngay trong dialog.
 */
/**
 * Độ nổi của nút thêm dòng: `primary` (amber) cho hôm nay khi trang không có nút amber nào khác (One Signal Rule: có bản
 * nháp thì "Confirm all drafts" là nút amber); `secondary` cho ngày thiếu logwork; `quiet` (icon ghost, lề phải âm để dấu
 * "+" thẳng cột với icon xóa của các dòng) cho ngày còn lại.
 */
type AddEmphasis = 'primary' | 'secondary' | 'quiet';

function AddLine({
  day,
  required,
  projects,
  base,
  act,
  notice,
  emphasis,
  onAdd,
}: {
  day: LogworkDayDto;
  required: boolean;
  projects: LogworkProjectOptionDto[];
  base: DayTarget;
  act: Act;
  notice: Notice | null;
  emphasis: AddEmphasis;
  /** Vừa gửi một dòng mới: mở ngày đang gập để thấy dòng đó. */
  onAdd: () => void;
}) {
  const quiet = emphasis === 'quiet';
  const [open, setOpen] = useState(false);
  const [project, setProject] = useState('');
  const busyKey = `logwork-add-${day.date}`;

  return (
    <>
      <Button
        variant={quiet ? 'ghost' : emphasis === 'primary' ? 'default' : 'secondary'}
        size={quiet ? 'icon' : 'sm'}
        className={quiet ? '-mr-3.5 size-11 text-muted-foreground md:-mr-2 md:size-8' : 'h-11 md:h-8'}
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
          name="Add logwork"
          projects={projects}
          initial={{ project, content: '', links: '', detail: '' }}
          submitLabel="Add line"
          busyKey={busyKey}
          act={act}
          onSubmit={(fields) => {
            setProject(fields.project);
            act.run(busyKey, { verb: 'addLogwork', ...base, ...fields });
            onAdd();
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
      className="size-11 md:size-9"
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
  project: d.project,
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
  projects,
  base,
  act,
  notice,
}: {
  draft: LogworkDraftDto;
  projects: LogworkProjectOptionDto[];
  base: DraftTarget;
  act: Act;
  notice: Notice | null;
}) {
  const [editing, setEditing] = useState(false);
  const target = { ...base, draftId: draft.draftId };
  const editKey = `draft-edit-${draft.draftId}`;
  const discardKey = `draft-discard-${draft.draftId}`;

  const actions = (
    <>
      <ConfirmDraftButton draftId={draft.draftId} base={base} act={act} />
      <Button
        variant="ghost"
        size="icon"
        className={ROW_ACTION}
        aria-label="Edit draft"
        onClick={() => setEditing(true)}
        disabled={act.busy !== null}
      >
        <PencilIcon aria-hidden="true" />
      </Button>
      <LineDialog open={editing} onOpenChange={setEditing} title="Edit draft" description={`Created ${formatDateTime(draft.createdAt)}`}>
        <LineForm
          name="Edit draft"
          projects={projects}
          initial={{ project: draft.project, content: draft.content, links: draft.links.join('\n'), detail: draft.detail ?? '' }}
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
          <Button variant="ghost" size="icon" className={ROW_ACTION} aria-label="Discard draft" {...busyProps(act, discardKey)}>
            <Trash2Icon aria-hidden="true" />
          </Button>
        </AlertDialogTrigger>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Discard this draft?</AlertDialogTitle>
            <AlertDialogDescription className="break-words">
              {draft.project}: {draft.content}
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
    </>
  );

  return (
    <li className="flex px-3.5 py-2">
      <EntryBody entry={asEntry(draft)} workDate={todayVn()} actions={actions} />
    </li>
  );
}

/**
 * Khu "chờ xác nhận" trên trang Logwork của chủ (ADR 0011): mọi bản nháp agent ghi ngoài ca, không thuộc ngày nào, theo
 * giờ tạo. Xác nhận thì thành dòng của hôm nay; tháng đã chốt không chặn. Không thuộc tuần nào nên đứng trên panel tuần,
 * kèm số bản nháp cạnh nhãn: bản nháp là việc đang chờ, không phải cảnh báo, nên số để Muted Gray.
 */
function DraftsPanel({
  drafts,
  projects,
  base,
  act,
  notice,
}: {
  drafts: LogworkDraftDto[];
  projects: LogworkProjectOptionDto[];
  base: DraftTarget;
  act: Act;
  notice: Notice | null;
}) {
  const headingId = useId();
  return (
    <section aria-labelledby={headingId} className="@container mb-3 rounded-md border border-dashed border-input bg-(--row-bg) [--row-bg:color-mix(in_srgb,var(--muted)_30%,var(--background))] sm:mb-6">
      {/* Panel hẹp dưới 36rem: nút xuống dưới chữ, tràn ngang (như `ListSection`), để mô tả không bị ép thành cột hẹp. */}
      <div className="flex flex-col gap-2.5 px-3.5 py-2 @xl:flex-row @xl:items-center @xl:justify-between @xl:gap-3">
        <div className="min-w-0">
          <div className="label-caps text-muted-foreground">
            <h2 id={headingId} className="label-caps inline text-label">
              Awaiting confirmation
            </h2>{' '}
            · {plural(drafts.length, 'draft')}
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
          <DraftRow key={entryKey(asEntry(d))} draft={d} projects={projects} base={base} act={act} notice={notice} />
        ))}
      </ul>
      {notice !== null && <NoticeAlert notice={notice} className="mx-3.5 my-3 w-auto" />}
    </section>
  );
}

/**
 * Panel một ngày của tuần: tiêu đề ngày (năm chỉ cho trình đọc màn hình), mã trạng thái, nút thêm dòng và các dòng logwork
 * gập lại được: bấm tiêu đề ngày để mở hay đóng. Thông báo của lượt ghi nằm ngoài phần gập nên ngày đóng vẫn thấy. Chỉ
 * ngày thiếu logwork có icon và màu ở mã trạng thái, để nó nổi giữa các ngày bình thường. Hôm nay viền Amber Edge khi thêm
 * dòng được.
 */
function DaySection({
  date,
  day,
  closed,
  required,
  projects,
  readOnly,
  base,
  act,
  notice,
  addEmphasis,
  open,
  onOpenChange,
}: {
  date: string;
  /** `undefined`: không phải ngày nhập logwork (lễ, trước ngày vào làm). */
  day: LogworkDayDto | undefined;
  closed: boolean;
  required: boolean;
  projects: LogworkProjectOptionDto[];
  readOnly: boolean;
  base: DayTarget;
  act: Act;
  notice: Notice | null;
  addEmphasis: AddEmphasis;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const headingId = useId();
  const listId = useId();
  const tone = toneOf(day, required);
  const today = date === todayVn();
  const long = formatLongDate(date);
  const canAdd = !readOnly && day !== undefined;
  // Ngày chưa có dòng không có gì để gập.
  const hasLines = day !== undefined && day.entries.length > 0;
  const title = (
    // `time` mặc định là mono (base.css): tiêu đề ngày giữ chữ display như tiêu đề panel.
    <time dateTime={date} className="font-display">
      {long.slice(0, -5)}
      <span className="sr-only">{long.slice(-5)}</span>
    </time>
  );

  return (
    <section
      id={`day-${date}`}
      aria-labelledby={headingId}
      aria-current={today ? 'date' : undefined}
      tabIndex={-1}
      className={cn(
        'scroll-mt-20 rounded-md border bg-card outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset',
        today && canAdd && 'border-primary-edge',
      )}
    >
      <div className="flex min-h-14 items-center gap-3 px-3.5 py-2">
        <div className="relative min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
            {/* Bỏ năm cho tiêu đề gọn, trình đọc màn hình vẫn đọc đủ. */}
            <h2 id={headingId} className="text-[0.9375rem] leading-snug">
              {hasLines ? (
                // Vùng bấm phủ cả dòng đầu của ngày, tới nút thêm dòng.
                <button
                  type="button"
                  aria-expanded={open}
                  aria-controls={open ? listId : undefined}
                  onClick={() => onOpenChange(!open)}
                  className="group/toggle flex cursor-pointer items-center gap-1.5 rounded-sm text-left after:absolute after:-inset-y-2 after:right-0 after:-left-3.5"
                >
                  {title}
                  <ChevronDownIcon
                    aria-hidden="true"
                    className={cn(
                      'size-4 shrink-0 text-muted-foreground transition-[color,rotate] duration-150 ease-out group-hover/toggle:text-foreground motion-reduce:transition-none',
                      open && 'rotate-180',
                    )}
                  />
                </button>
              ) : (
                title
              )}
            </h2>
            {today && <Badge variant="secondary">Today</Badge>}
          </div>
          <p className="label-caps mt-0.5 flex flex-wrap items-center gap-x-2.5 text-muted-foreground">
            <span className={cn('inline-flex items-center gap-1.5', tone === 'missing' && 'text-warning')}>
              {tone === 'missing' && <AlertCircleIcon aria-hidden="true" className="size-3.5 shrink-0" />}
              {statusText(day, tone)}
            </span>
            {closed && (
              <span className="inline-flex items-center gap-1.5">
                <LockIcon aria-hidden="true" className="size-3.5" />
                Closed
              </span>
            )}
          </p>
        </div>
        {canAdd && (
          <AddLine
            day={day}
            required={required}
            projects={projects}
            base={base}
            act={act}
            notice={notice}
            emphasis={addEmphasis}
            onAdd={() => onOpenChange(true)}
          />
        )}
      </div>
      {hasLines && open && (
        <ul id={listId} aria-label={`Logwork on ${formatDate(date)}`} className="divide-y border-t">
          {/* Khóa theo cả nội dung: sửa thành công thì dòng dựng lại và đóng form sửa. */}
          {day.entries.map((e) => (
            <EntryRow key={entryKey(e)} entry={e} projects={projects} base={base} act={act} readOnly={readOnly} />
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
 * Dòng đầu của panel tuần: tuần trước, Thứ 2 tới CN của tuần đang xem, tuần sau (tới tuần này) và nút về tuần này. Mã tuần
 * đứng ở đầu hàng của nó ngay bên dưới.
 */
function WeekPager({ week, monday, person }: { week: string; monday: string; person: string | null }) {
  const current = thisWeek();
  const pager = 'size-11 md:size-9';

  return (
    <div className="flex min-h-14 flex-wrap items-center gap-1 px-3.5 py-1.5">
      <Button asChild variant="outline" size="icon" className={pager}>
        <Link to={logworkPath(isoWeekOf(addDays(monday, -7)), person)} aria-label="Previous week">
          <ChevronLeftIcon aria-hidden="true" />
        </Link>
      </Button>
      <p className="px-1.5 font-mono text-sm font-semibold whitespace-nowrap tabular-nums">
        {dayMonth(monday)} – {dayMonth(addDays(monday, 6))}
      </p>
      {week < current ? (
        <Button asChild variant="outline" size="icon" className={pager}>
          <Link to={logworkPath(isoWeekOf(addDays(monday, 7)), person)} aria-label="Next week">
            <ChevronRightIcon aria-hidden="true" />
          </Link>
        </Button>
      ) : (
        <Button variant="outline" size="icon" className={pager} disabled aria-label="Next week">
          <ChevronRightIcon aria-hidden="true" />
        </Button>
      )}
      {/* Nút không viền, chữ thẳng lề phải: không tranh với hai nút chuyển tuần, và vừa cột 20rem. */}
      {week !== current && (
        <Button asChild variant="ghost" size="sm" className="-mr-3 ml-auto h-11 text-label md:h-8">
          <Link to={logworkPath(current, person)}>This week</Link>
        </Button>
      )}
    </div>
  );
}

/** Một tuần là một hàng của panel tuần: mã tuần ở cột trái, rồi lưới mỗi thứ một cột. Mọi hàng chung lưới nên ngày thẳng cột thứ. */
const WEEK_ROW = 'flex items-center gap-1.5';
const WEEK_CODE = 'w-7 shrink-0 font-mono text-xs tabular-nums';
const WEEK_GRID = 'grid min-w-0 flex-1 gap-1.5';

/**
 * Panel tuần: thanh chuyển tuần, dải ngày của tuần đang xem, rồi các ngày thiếu logwork ở tuần khác (của các tháng còn sửa
 * được), mỗi tuần một hàng, tuần mới nhất trước. Ô của dải ngày tô theo trạng thái và dẫn tới ngày đó trong danh sách; ngày
 * thiếu ở tuần khác dẫn tới tuần của nó. Ngày thiếu trong tuần đang xem đã có ô trên dải nên không nhắc lại. Có cột Thứ 7,
 * CN chỉ khi là ngày làm thay (có trong `days`). Hiện cả lúc đang tải hay tải lỗi để vẫn chuyển tuần được: khi đó các ô
 * chỉ có thứ và số ngày.
 */
function WeekPanel({
  week,
  monday,
  person,
  months,
}: {
  week: string;
  monday: string;
  person: string | null;
  /** Tháng này trước, rồi tháng cũ hơn; `null` khi chưa có dữ liệu. */
  months: LogworkMonthDto[] | null;
}) {
  const headingId = useId();
  const today = todayVn();
  const required = months?.[0]?.required ?? true;
  const byDate = new Map((months ?? []).flatMap((m) => m.days.map((d) => [d.date, d] as const)));
  const missing = missingDates(months ?? []).filter((d) => isoWeekOf(d) !== week);
  const weekdays = [0, 1, 2, 3, 4, 5, 6].filter((i) => i < 5 || byDate.has(addDays(monday, i)) || missing.some((d) => weekdayIndex(d) === i));
  const grid = { gridTemplateColumns: `repeat(${weekdays.length}, minmax(0, 1fr))` };
  // Tên thứ nằm trong ô (không phải một hàng riêng phía trên) để dải tuần thấp hơn trên điện thoại.
  const cell = 'flex h-12 flex-col items-center justify-center rounded-sm border font-mono text-sm leading-tight tabular-nums md:h-11';

  return (
    <div className="rounded-md border bg-card">
      <WeekPager week={week} monday={monday} person={person} />
      <nav aria-label={`Days of ${week.slice(5)}`} className={cn(WEEK_ROW, 'border-t px-3.5 py-3')}>
        <span className={cn(WEEK_CODE, 'font-semibold')}>{week.slice(5)}</span>
        <ol className={WEEK_GRID} style={grid}>
          {weekdays.map((i) => {
            const date = addDays(monday, i);
            const day = byDate.get(date);
            const tone = toneOf(day, required);
            const linked = months !== null && date <= today && (i < 5 || day !== undefined);
            // Tên đọc cho trình đọc màn hình chứa đúng chữ hiện trên ô (thứ, số ngày), thêm tháng và trạng thái.
            const label = (
              <>
                <span className="text-[0.6875rem] font-normal tracking-wider uppercase">{formatWeekday(date)}</span>{' '}
                <span className={cn(date === today && 'underline decoration-2 underline-offset-4')}>{Number(date.slice(8))}</span>
                <span className="sr-only">
                  /{date.slice(5, 7)}
                  {months !== null && `: ${date > today ? 'upcoming' : statusText(day, tone).toLowerCase()}`}
                </span>
              </>
            );
            return (
              <li key={date} className="min-w-0">
                {linked ? (
                  <Link
                    to={logworkPath(week, person, `#day-${date}`)}
                    replace
                    aria-current={date === today ? 'date' : undefined}
                    className={cn(cell, 'font-semibold transition-colors hover:border-current', TONE[tone].cell)}
                  >
                    {label}
                  </Link>
                ) : (
                  <span className={cn(cell, 'border-transparent text-muted-foreground')}>{label}</span>
                )}
              </li>
            );
          })}
        </ol>
      </nav>
      {missing.length > 0 && (
        <nav aria-labelledby={headingId} className="flex flex-col gap-2 border-t px-3.5 pt-2.5 pb-3">
          <h2 id={headingId} className={cn(WEEK_ROW, 'text-sm font-medium text-warning')}>
            <span className={WEEK_CODE}>
              <AlertCircleIcon aria-hidden="true" className="size-4" />
            </span>
            {plural(missing.length, 'day')} with no logwork in other weeks
          </h2>
          {/* Điện thoại: ô cao 36px cho panel thấp, vùng chạm nới tới giữa hai hàng nên vẫn đủ 44px. */}
          <ul className="flex flex-col gap-2 md:gap-1.5">
            {[...new Set(missing.map(isoWeekOf))].map((w) => (
              <li key={w} className={WEEK_ROW}>
                <span className={cn(WEEK_CODE, 'text-muted-foreground')}>{w.slice(5)}</span>
                <ol className={WEEK_GRID} style={grid}>
                  {missing
                    .filter((d) => isoWeekOf(d) === w)
                    .reverse()
                    .map((d) => (
                      <li key={d} className="min-w-0" style={{ gridColumnStart: weekdays.indexOf(weekdayIndex(d)) + 1 }}>
                        <Link
                          to={logworkPath(w, person, `#day-${d}`)}
                          className="relative flex h-9 items-center justify-center rounded-sm border border-input bg-card font-mono text-sm font-semibold tabular-nums transition-colors after:absolute after:inset-x-0 after:-inset-y-[5px] hover:border-current md:h-8 md:after:content-none"
                        >
                          <span className="sr-only">{formatWeekday(d)}</span> {Number(d.slice(8))}
                          <span className="sr-only">/{d.slice(5, 7)}</span>
                        </Link>
                      </li>
                    ))}
                </ol>
              </li>
            ))}
          </ul>
        </nav>
      )}
    </div>
  );
}

/**
 * Các ngày của tuần đang xem, mới nhất trước, mỗi ngày một panel. Chỉ hôm nay mở sẵn, ngày khác gập các dòng để trang ngắn.
 * Đường dẫn có `#day-…` thì mở và cuộn tới ngày đó.
 */
function WeekDays({
  monday,
  months,
  own,
  writes,
}: {
  monday: string;
  /** Tháng này trước, rồi tháng cũ hơn. */
  months: LogworkMonthDto[];
  own: boolean;
  writes: ReturnType<typeof useLogworkWrites>;
}) {
  const { hash, key } = useLocation();
  // Ngày người xem đã mở hay đóng; ngày chưa đụng tới theo mặc định. Theo cả `key` như lượt cuộn bên dưới.
  const [toggled, setToggled] = useState<Record<string, boolean>>({});
  const [seenKey, setSeenKey] = useState<string | null>(null);
  if (key !== seenKey) {
    setSeenKey(key);
    if (hash.startsWith('#day-')) setToggled({ ...toggled, [hash.slice(5)]: true });
  }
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
    <Alert variant="info" role="note">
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
        projects={current.projects}
        readOnly={!own || month === undefined || month.closed}
        base={{ personnelId: current.person.personnelId, workDate: date }}
        act={writes.actFor(date)}
        notice={writes.notice?.date === date ? writes.notice : null}
        addEmphasis={date === today ? (current.drafts.length > 0 ? 'secondary' : 'primary') : missing ? 'secondary' : 'quiet'}
        open={toggled[date] ?? date === today}
        onOpenChange={(open) => setToggled((t) => ({ ...t, [date]: open }))}
      />
    );
  };

  return (
    <div className="flex flex-col gap-3 sm:gap-4">
      {optional}
      {days.every((d) => d.day === undefined) ? (
        <EmptyState title="No working days to log" icon={icon}>
          Logwork covers working days from the start date up to today, except holidays.
        </EmptyState>
      ) : (
        days.map(section)
      )}
    </div>
  );
}

const ABOUT = 'Your working days and the work you logged on each';

/**
 * Sync ClickUp của người xem (ADR 0005) cho tuần đang xem của trang: kết quả lần sync gần nhất, link các task, nút sync tay
 * tuần đó và link tới công tắc ở Settings. Đang tắt mà tuần chưa từng sync thì không hiện; đang tải cũng không hiện gì, để
 * panel không nháy ra với người đang tắt. Tự đặt mình vào ô dưới panel tuần của lưới trang, nên không hiện thì không để
 * lại ô trống. Tải lỗi thì báo lỗi kèm nút Retry trong panel; trang Logwork vẫn dùng được.
 */
function ClickUpSyncPanel({ week }: { week: string }) {
  const { state, retry } = useApi<ClickUpSyncWeekDto>(`/api/clickup-sync/${week}`);
  // Kết quả lượt sync tay gần nhất của tuần (trang dựng lại panel khi đổi tuần).
  const [saved, setSaved] = useState<ClickUpSyncWeekDto | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const headingId = useId();
  const data = saved ?? (state.status === 'ready' ? state.data : null);
  if (state.status === 'loading' || (data !== null && !data.enabled && data.lastSync === null)) return null;

  const sync = () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    api.post<ClickUpSyncWeekDto>(`/api/clickup-sync/${week}`, {}).then(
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

  return (
    <section aria-labelledby={headingId} className="rounded-md border bg-card lg:col-start-1 lg:row-start-2">
      <div className="flex flex-wrap items-center justify-between gap-x-3 px-3.5 md:py-1">
        <h2 id={headingId} className="label-caps text-label">
          Sync to ClickUp
        </h2>
        <Button asChild variant="link" size="sm" className="h-11 px-0 md:h-8">
          <Link to="/cai-dat">Manage in Settings</Link>
        </Button>
      </div>
      {state.status === 'error' && (
        <div className="border-t p-3.5">
          <ErrorState title="Unable to load ClickUp sync" onRetry={retry}>
            {state.error.message}
          </ErrorState>
        </div>
      )}
      {data !== null && (
        <div className="flex flex-col gap-1.5 border-t px-3.5 py-2.5 text-sm">
          <ClickUpSyncResult
            sync={data}
            action={
              data.canSync && (
                <Button size="sm" variant="outline" className="h-11 md:h-8" disabled={busy} onClick={sync}>
                  {busy ? 'Syncing…' : `Sync ${week.slice(5)}`}
                </Button>
              )
            }
          />
          {data.tasks.length > 0 && (
            <ul aria-label={`ClickUp tasks of ${data.week}`} className="flex flex-wrap gap-x-4 gap-y-1">
              {data.tasks.map((t) => (
                <li key={t.project}>
                  <a href={t.url} target="_blank" rel="noreferrer" className="text-info underline-offset-4 hover:underline">
                    {t.project}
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

const monthName = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'long' });

/** Hạn sửa của tháng này, kèm tên tháng vì tuần đang xem có thể thuộc tháng khác; tháng không có ngày nào thì giữ câu giới thiệu. */
function description(data: LogworkMonthDto, own: boolean): string {
  if (!own) return `${data.person.fullName}'s logwork. You can view it but not change it.`;
  if (data.days.length === 0) return ABOUT;
  const month = monthName.format(new Date(`${data.month}-01T00:00:00Z`));
  const at = formatDateTime(data.closesAt);
  return data.closed ? `${month} logwork closed on ${at} and can no longer be changed` : `Add or fix ${month} logwork until ${at}`;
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
      <Select
        value={value}
        onValueChange={(p) => void navigate(logworkPath(week, p === me.employee?.personnelId ? null : p))}
        disabled={people.length === 0}
      >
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
  const months = state.status === 'ready' ? state.data : null;
  // Tháng này đứng đầu: người, dự án, bản nháp và hạn sửa lấy từ đây.
  const current = months?.[0] ?? null;
  const own = current !== null && current.person.personnelId === myId;
  // Link thẳng tới người không có trong bộ chọn (đã nghỉ): thêm người đó để ô chọn không trống.
  const shown = current?.person ?? null;
  const options =
    people !== null && shown !== null && !people.some((p) => p.personnelId === shown.personnelId)
      ? [...people, { personnelId: shown.personnelId, label: `${shown.personnelId} - ${shown.fullName}` }]
      : people;
  // Thứ tự theo việc chính: bản nháp chờ xác nhận (không thuộc tuần nào) đứng trên bộ chọn người và lưới của tuần. Lưới: điện
  // thoại một cột gồm panel tuần, các ngày, panel ClickUp; từ `lg` panel tuần ở cột trái 20rem, panel ClickUp ngay dưới.
  return (
    <section>
      <PageHeader compact title="Logwork" description={current !== null ? description(current, own) : ABOUT} />
      {own && current.drafts.length > 0 && (
        <DraftsPanel
          drafts={current.drafts}
          projects={current.projects}
          base={{ personnelId: current.person.personnelId }}
          act={writes.actFor(DRAFTS_NOTICE)}
          notice={writes.notice?.date === DRAFTS_NOTICE ? writes.notice : null}
        />
      )}
      {options !== null && (
        <div className="mb-4 md:mb-6">
          <PersonSwitcher week={week} people={options} value={person ?? myId} />
        </div>
      )}
      <div className="grid grid-cols-[minmax(0,1fr)] gap-3 sm:gap-4 lg:grid-cols-[20rem_minmax(0,1fr)] lg:grid-rows-[auto_1fr] lg:items-start lg:gap-x-8">
        {/* Từ `lg` panel tuần dính khi cuộn: nhìn tổng quan, sang ngày hay tuần khác không phải cuộn ngược lên. */}
        <div className="lg:sticky lg:top-20 lg:z-10 lg:col-start-1 lg:row-start-1">
          <WeekPanel week={week} monday={monday} person={person} months={months} />
        </div>
        <div className="lg:col-start-2 lg:row-span-2 lg:row-start-1">
          {state.status === 'loading' && <LoadingState variant="logwork" />}
          {state.status === 'error' && <ErrorState onRetry={retry}>{state.error.message}</ErrorState>}
          {months !== null && <WeekDays monday={monday} months={months} own={own} writes={writes} />}
        </div>
        {me.clickUpArchiveEnabled === true && own && <ClickUpSyncPanel key={week} week={week} />}
      </div>
    </section>
  );
}

/**
 * Tải bộ chọn người một lần cho cả trang; đổi tuần hay người không tải lại. Đang tải thì ô chọn đứng sẵn chỗ, trống và khóa,
 * để panel tuần không nhảy khi danh sách về. Lỗi thì trang vẫn hiện, không có bộ chọn.
 */
function LogworkWithPeople({ week, monday, person }: { week: string; monday: string; person: string | null }) {
  const { state } = useApi<LogworkPersonDto[]>('/api/logwork-people');
  const people = state.status === 'ready' ? state.data : state.status === 'loading' ? [] : null;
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
