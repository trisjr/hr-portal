import type {
  ActionResultDto,
  ClickUpSyncWeekDto,
  LogworkCategoryOptionDto,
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
import { type ReactNode, useId, useState } from 'react';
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
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { PageHeader } from '@/components/ui/page-header';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { EmptyState, ErrorState, LoadingState } from '@/components/ui/states';
import { Switch } from '@/components/ui/switch';
import { EntryBody, EntryRow, entryKey, LineDialog, LineForm } from '@/components/view-cards/LogworkEditor';
import { busyProps, type Act } from '@/components/view-cards/shared';
import { formatDate, formatDateTime, formatLongDate, isoWeekOf, todayVn } from '@/lib/format';
import { useApi } from '@/lib/use-api';
import { useLiveReload } from '@/lib/use-live-reload';
import { cn } from '@/lib/utils';
import { useMe } from '@/session';
import { Forbidden } from './Forbidden';
import { AgentButton } from './LogworkAgentPanel';
import { NotFoundPage } from './NotFound';

/** `YYYY-MM`, khớp `parseMonth` của API. */
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

const thisMonth = () => todayVn().slice(0, 7);

/** Phần `?person=` của đường dẫn khi xem logwork người khác (#60); `null` là của chính người xem. */
const personQuery = (person: string | null) => (person === null ? '' : `?person=${encodeURIComponent(person)}`);

/** Tháng cách `month` `n` tháng. */
function shiftMonth(month: string, n: number): string {
  const [y, m] = month.split('-').map(Number) as [number, number];
  return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7);
}

const monthFormatter = new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const monthName = (month: string) => monthFormatter.format(new Date(`${month}-01T00:00:00Z`));

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'];

/** Các tuần có ngày của tháng, Thứ 2 tới Thứ 6; ô ngoài tháng là `null`. */
function weeksOf(month: string): (string | null)[][] {
  const [y, m] = month.split('-').map(Number) as [number, number];
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const offset = (new Date(Date.UTC(y, m - 1, 1)).getUTCDay() + 6) % 7;
  const weeks: (string | null)[][] = [];
  for (let start = 1 - offset; start <= lastDay; start += 7) {
    const week = WEEKDAYS.map((_, i) => {
      const day = start + i;
      return day >= 1 && day <= lastDay ? `${month}-${String(day).padStart(2, '0')}` : null;
    });
    if (week.some((d) => d !== null)) weeks.push(week);
  }
  return weeks;
}

type DayTone = 'logged' | 'missing' | 'none' | 'leave';

/**
 * Ngày nghỉ phép có dòng thì tính là đã logwork. Người ghi tự nguyện (`required` false, ADR 0013): ngày chưa có dòng là
 * `none`, không phải thiếu logwork.
 */
const toneOf = (d: LogworkDayDto, required: boolean): DayTone =>
  d.entries.length > 0 ? 'logged' : d.onLeave ? 'leave' : required ? 'missing' : 'none';

const TONE: Record<DayTone, { legend: string; status: string; cell: string; swatch: string }> = {
  logged: {
    legend: 'Logged',
    status: 'text-info',
    cell: 'border-info-border bg-info-soft text-info-soft-foreground',
    swatch: 'bg-info',
  },
  missing: {
    legend: 'No logwork',
    status: 'text-warning',
    // Chấm ở góc ô (legend cũng là chấm tròn): phân biệt với ô đã có dòng không chỉ bằng màu.
    cell: 'relative border-warning-border bg-warning-soft text-warning-soft-foreground after:absolute after:top-1 after:right-1 after:size-1.5 after:rounded-full after:bg-current',
    swatch: 'rounded-full bg-warning',
  },
  none: {
    legend: 'No lines',
    status: 'text-muted-foreground',
    cell: 'border-input bg-card text-foreground',
    swatch: 'border border-input',
  },
  leave: {
    legend: 'On leave',
    status: 'text-muted-foreground',
    cell: 'border-dashed border-input bg-muted/40 text-muted-foreground',
    swatch: 'border border-dashed border-input',
  },
};

function statusText(d: LogworkDayDto, required: boolean): string {
  const n = d.entries.length;
  return n > 0 ? `${n} ${n === 1 ? 'line' : 'lines'}` : TONE[toneOf(d, required)].legend;
}

/** Người và ngày của các lượt ghi trong một panel ngày. */
type DayTarget = { personnelId: string; workDate: string };

/**
 * Bảng tháng: các tuần làm việc, mỗi ô một ngày nhập logwork tô theo trạng thái và dẫn tới panel của ngày đó. Ngày
 * không nhập logwork (lễ, chưa tới) chỉ có số mờ. Bấm ô thì mở panel của ngày đó (`onPick`) rồi cuộn tới.
 */
function MonthIndex({ data, onPick }: { data: LogworkMonthDto; onPick: (date: string) => void }) {
  const byDate = new Map(data.days.map((d) => [d.date, d]));
  const today = todayVn();
  const { required } = data;
  // Ngày thiếu logwork tính lúc cuối ngày (GLOSSARY): hôm nay chưa có dòng vẫn tô "No logwork" nhưng chưa đếm là thiếu.
  const missing = data.days.filter((d) => d.date !== today && toneOf(d, required) === 'missing').length;

  return (
    <nav aria-label={`Days of ${monthName(data.month)}`} className="rounded-md border bg-card">
      <div className="flex items-center justify-between gap-3 px-3.5 py-2">
        <p className="label-caps text-label">Working days</p>
        {required && (
          <p className={cn('label-caps', missing > 0 ? 'text-warning' : 'text-info')}>
            {missing > 0 ? `${missing} missing` : 'All logged'}
          </p>
        )}
      </div>
      <div className="grid grid-cols-5 gap-1.5 border-t px-3.5 py-3">
        {WEEKDAYS.map((w) => (
          <span key={w} aria-hidden="true" className="label-caps text-center text-muted-foreground">
            {w}
          </span>
        ))}
        {weeksOf(data.month)
          .flat()
          .map((date, i) => {
            if (date === null) return <span key={i} aria-hidden="true" />;
            const day = byDate.get(date);
            const n = Number(date.slice(8));
            if (day === undefined) {
              return (
                <span
                  key={date}
                  aria-hidden="true"
                  className="flex h-11 items-center justify-center font-mono text-sm text-muted-foreground/70 tabular-nums md:h-9"
                >
                  {n}
                </span>
              );
            }
            return (
              <a
                key={date}
                href={`#day-${date}`}
                aria-label={`${formatLongDate(date)}: ${statusText(day, required).toLowerCase()}`}
                aria-current={date === today ? 'date' : undefined}
                onClick={() => onPick(date)}
                className={cn(
                  'flex h-11 items-center justify-center rounded-sm border font-mono text-sm font-semibold tabular-nums no-underline transition-colors hover:border-current md:h-9',
                  TONE[toneOf(day, required)].cell,
                  date === today && 'underline decoration-2 underline-offset-4',
                )}
              >
                {n}
              </a>
            );
          })}
      </div>
      <ul aria-hidden="true" className="flex flex-wrap gap-x-4 gap-y-1 border-t px-3.5 py-2.5 text-[13px] text-subtle-foreground">
        {(['logged', required ? 'missing' : 'none', 'leave'] as const).map((t) => (
          <li key={t} className="flex items-center gap-1.5">
            <span className={cn('size-2.5 rounded-sm', TONE[t].swatch)} />
            {TONE[t].legend}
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
 * nhưng trang không dùng: xong thì tải lại cả tháng (kể cả khi lỗi, vì server có thể đã ghi). Thông báo hay lỗi hiện ở ngày vừa ghi.
 */
function useLogworkWrites(onChanged: () => void) {
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);

  const actFor = (date: string): Act => ({
    busy,
    run: (key, fields) => {
      if (busy !== null) return;
      setBusy(key);
      setNotice(null);
      api.post<ActionResultDto>('/api/actions', fields).then(
        (result) => {
          setBusy(null);
          if (result.kind === 'message') {
            setNotice({ date, tone: 'info', text: result.text });
            toast.info(result.text);
          } else {
            toast.success('Logwork updated.');
          }
          onChanged();
        },
        (e: unknown) => {
          const text = e instanceof Error ? e.message : String(e);
          setBusy(null);
          setNotice({ date, tone: 'error', text });
          toast.error(text);
          onChanged();
        },
      );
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
 * Nút thêm dòng ở đầu panel ngày, mở dialog form. Dòng mới về thì form dựng lại rỗng nhưng dialog vẫn mở, giữ hạng mục vừa
 * chọn, để ghi tiếp dòng sau; server từ chối thì bản nháp còn nguyên và lỗi hiện ngay trong dialog. Gửi dòng thì mở ngày
 * đang gập (`onAdd`) để thấy dòng mới.
 */
function AddLine({
  day,
  required,
  categories,
  base,
  act,
  notice,
  onAdd,
}: {
  day: LogworkDayDto;
  required: boolean;
  categories: LogworkCategoryOptionDto[];
  base: DayTarget;
  act: Act;
  notice: Notice | null;
  onAdd: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [category, setCategory] = useState('');
  const busyKey = `logwork-add-${day.date}`;

  return (
    <>
      <Button
        variant="ghost"
        size="sm"
        className="-my-1.5 h-11 md:h-8"
        disabled={act.busy !== null}
        onClick={() => setOpen(true)}
      >
        <PlusIcon aria-hidden="true" />
        Add line
      </Button>
      <LineDialog
        open={open}
        onOpenChange={setOpen}
        title="Add logwork"
        description={`${formatLongDate(day.date)} · ${statusText(day, required)}`}
      >
        <LineForm
          key={day.entries.map((e) => e.lineId).join(' ')}
          variant="dialog"
          name="Add logwork"
          categories={categories}
          initial={{ category, content: '', links: '' }}
          submitLabel="Add line"
          busyKey={busyKey}
          act={act}
          onSubmit={(fields) => {
            setCategory(fields.category);
            onAdd();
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
const asEntry = (d: LogworkDraftDto) => ({ lineId: d.draftId, addedAt: d.createdAt, category: d.category, content: d.content, links: d.links });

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
            initial={{ category: draft.category, content: draft.content, links: draft.links.join('\n') }}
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
 * giờ tạo. Xác nhận thì thành dòng của hôm nay; tháng đã chốt không chặn. Không thuộc tháng nào nên đứng trên thanh chuyển
 * tháng, kèm số bản nháp cạnh nhãn.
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
 * Một ngày nhập logwork: ngày, trạng thái và nút thêm dòng khi sửa được (tháng chưa chốt, logwork của mình), rồi các dòng.
 * Các dòng gập lại được, bấm tiêu đề ngày để mở hay đóng; thông báo của lượt ghi nằm ngoài phần gập nên ngày đóng vẫn thấy.
 */
function DayPanel({
  day,
  required,
  categories,
  readOnly,
  base,
  act,
  notice,
  open,
  onOpenChange,
}: {
  day: LogworkDayDto;
  required: boolean;
  categories: LogworkCategoryOptionDto[];
  readOnly: boolean;
  base: DayTarget;
  act: Act;
  notice: Notice | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const headingId = useId();
  const tone = toneOf(day, required);
  const entries = day.entries.length > 0;
  // Thanh chuyển tháng đã nêu năm: bỏ năm cho tiêu đề vừa một dòng trên điện thoại, trình đọc màn hình vẫn đọc đủ.
  const date = (
    <time dateTime={day.date}>
      {formatLongDate(day.date).slice(0, -5)}
      <span className="sr-only">{formatLongDate(day.date).slice(-5)}</span>
    </time>
  );

  return (
    <Collapsible asChild open={open} onOpenChange={onOpenChange}>
      <section
        id={`day-${day.date}`}
        aria-labelledby={headingId}
        className={cn('scroll-mt-20 rounded-md border bg-card', tone === 'leave' && 'border-dashed bg-muted/40')}
      >
        <div className="flex items-center justify-between gap-3 px-3.5 py-2">
          <h2 id={headingId} className="label-caps min-w-0 flex-1 text-label">
            {entries ? (
              // Cả phần tiêu đề là nút gập, ô bấm cao như nút Add line bên cạnh.
              <CollapsibleTrigger className="group -my-1.5 flex min-h-11 w-full items-center gap-1.5 rounded-sm text-left uppercase outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background md:min-h-8">
                <ChevronDownIcon
                  aria-hidden="true"
                  className="size-4 shrink-0 -rotate-90 transition-transform group-data-[state=open]:rotate-0"
                />
                {date}
              </CollapsibleTrigger>
            ) : (
              // Ngày chưa có dòng không có gì để gập: chừa chỗ mũi tên cho ngày thẳng cột với các ngày khác.
              <span className="flex items-center gap-1.5">
                <span aria-hidden="true" className="size-4 shrink-0" />
                {date}
              </span>
            )}
          </h2>
          <div className="flex shrink-0 items-center gap-1.5">
            <p className={cn('label-caps', TONE[tone].status)}>{statusText(day, required)}</p>
            {!readOnly && (
              <AddLine
                day={day}
                required={required}
                categories={categories}
                base={base}
                act={act}
                notice={notice}
                onAdd={() => onOpenChange(true)}
              />
            )}
          </div>
        </div>
        {entries && (
          <CollapsibleContent asChild>
            <ul aria-label={`Logwork on ${formatDate(day.date)}`} className="divide-y border-t">
              {/* Khóa theo cả nội dung: sửa thành công thì dòng dựng lại và đóng form sửa. */}
              {day.entries.map((e) => (
                <EntryRow
                  key={entryKey(e)}
                  entry={e}
                  categories={categories}
                  base={base}
                  act={act}
                  readOnly={readOnly}
                />
              ))}
            </ul>
          </CollapsibleContent>
        )}
        {notice !== null && <NoticeAlert notice={notice} className="mx-3.5 my-3 w-auto" />}
      </section>
    </Collapsible>
  );
}

/**
 * Các ngày của tháng: bảng tháng và panel từng ngày, hoặc lời báo khi không có ngày nào. `aside` (panel ClickUp) nằm ngay
 * dưới bảng tháng. Từ `lg` cả cột trái dính khi cuộn; màn thấp không chứa hết thì cột tự cuộn, không bị cắt đáy. Chỉ hôm
 * nay và ngày ở `#day-…` của đường dẫn mở sẵn, các ngày khác gập cho trang không quá dài; bấm ô ở bảng tháng hay thêm
 * dòng thì mở ngày đó.
 */
function MonthDays({
  data,
  own,
  writes,
  aside,
}: {
  data: LogworkMonthDto;
  own: boolean;
  writes: ReturnType<typeof useLogworkWrites>;
  aside: ReactNode;
}) {
  const { hash } = useLocation();
  const [open, setOpen] = useState<ReadonlySet<string>>(() => {
    const linked = /^#day-(\d{4}-\d{2}-\d{2})$/.exec(hash)?.[1];
    return new Set(linked === undefined ? [todayVn()] : [todayVn(), linked]);
  });
  const toggle = (date: string, on: boolean) =>
    setOpen((prev) => {
      const next = new Set(prev);
      if (on) next.add(date);
      else next.delete(date);
      return next;
    });
  const icon = <ClipboardListIcon className="size-5" aria-hidden="true" />;
  // Người ghi tự nguyện (ADR 0013): trang như người phải logwork, kèm một dòng báo logwork không bắt buộc.
  const optional = !data.required && (
    <Alert variant="info" role="note" className="mb-3 sm:mb-4">
      <InfoIcon aria-hidden="true" />
      <AlertDescription>
        <p>
          {own
            ? 'Logwork is optional for you. Days without logwork are not counted as missing.'
            : `Logwork is optional for ${data.person.fullName}.`}
        </p>
      </AlertDescription>
    </Alert>
  );

  if (data.days.length === 0) {
    return (
      <div className="flex flex-col gap-6">
        {optional}
        <EmptyState title="No working days to log" icon={icon}>
          This month has no working days to log yet.
        </EmptyState>
        {aside}
      </div>
    );
  }

  return (
    <>
      {optional}
      <div className="grid gap-3 sm:gap-4 lg:grid-cols-[20rem_minmax(0,1fr)] lg:items-start lg:gap-8">
        <div className="flex flex-col gap-3 sm:gap-4 lg:sticky lg:top-20 lg:max-h-[calc(100svh-6rem)] lg:overflow-y-auto">
          <MonthIndex data={data} onPick={(date) => toggle(date, true)} />
          {aside}
        </div>
        <div className="flex flex-col gap-3 sm:gap-4">
          {data.days.map((day) => (
            <DayPanel
              key={day.date}
              day={day}
              required={data.required}
              categories={data.categories}
              readOnly={data.closed || !own}
              base={{ personnelId: data.person.personnelId, workDate: day.date }}
              act={writes.actFor(day.date)}
              notice={writes.notice?.date === day.date ? writes.notice : null}
              open={open.has(day.date)}
              onOpenChange={(on) => toggle(day.date, on)}
            />
          ))}
        </div>
      </div>
    </>
  );
}

/** Tháng trước, tháng sau (tới tháng hiện tại) và nút về tháng này, cùng khung với thanh chọn kỳ của báo cáo. */
function MonthToolbar({ month, person }: { month: string; person: string | null }) {
  const current = thisMonth();
  const q = personQuery(person);
  const pager = 'h-11 w-11 px-0 md:h-9 @md:w-auto @md:px-3';
  const next = (
    <>
      <span className="sr-only @md:not-sr-only">Next month</span>
      <ChevronRightIcon className="size-4" aria-hidden="true" />
    </>
  );

  return (
    <div className="@container min-w-64 flex-1">
      <div className="flex items-center gap-1.5">
        <Button asChild variant="outline" className={pager}>
          <Link to={`/logwork/${shiftMonth(month, -1)}${q}`}>
            <ChevronLeftIcon className="size-4" aria-hidden="true" />
            <span className="sr-only @md:not-sr-only">Previous month</span>
          </Link>
        </Button>
        <p className="min-w-0 flex-1 text-center font-display text-base font-semibold @2xl:w-44 @2xl:flex-none">
          {monthName(month)}
        </p>
        {month < current ? (
          <Button asChild variant="outline" className={pager}>
            <Link to={`/logwork/${shiftMonth(month, 1)}${q}`}>{next}</Link>
          </Button>
        ) : (
          <Button variant="outline" className={pager} disabled>
            {next}
          </Button>
        )}
        {month !== current && (
          <Button asChild variant="secondary" className="h-11 md:h-9">
            <Link to={`/logwork/${current}${q}`}>This month</Link>
          </Button>
        )}
      </div>
    </div>
  );
}

const ABOUT = 'Your working days and the work you logged on each.';

/**
 * Các tuần ISO của bảng tháng (Thứ 2 có thể thuộc tháng trước), bỏ tuần chưa tới; tháng chưa có tuần nào đã bắt đầu thì
 * giữ tuần đầu.
 */
function syncWeeksOf(month: string): string[] {
  const today = todayVn();
  const mondays = weeksOf(month).map((week) => {
    const i = week.findIndex((d) => d !== null);
    return new Date(Date.parse(`${week[i]!}T00:00:00Z`) - i * 86_400_000).toISOString().slice(0, 10);
  });
  const started = mondays.filter((m) => m <= today);
  return (started.length > 0 ? started : mondays.slice(0, 1)).map(isoWeekOf);
}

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
 * Sync ClickUp của người xem (ADR 0005): công tắc bật, tắt (khóa kèm lý do khi không có Unit hay Folder), chọn tuần
 * trong tháng (mặc định tuần mới nhất đã bắt đầu), kết quả lần sync gần nhất của tuần đó, link các task và nút sync tay
 * tuần đó. Bật thì server sync luôn tuần hiện tại; sync lỗi công tắc vẫn bật. Đang tải thì hiện skeleton trong khung
 * panel, tải lỗi thì báo lỗi kèm nút Retry trong panel; trang Logwork vẫn dùng được.
 */
function ClickUpSyncPanel({ month }: { month: string }) {
  const weeks = syncWeeksOf(month);
  const [week, setWeek] = useState(weeks.at(-1)!);
  const { state, retry } = useApi<ClickUpSyncWeekDto>(`/api/clickup-sync/${week}`);
  // Kết quả lượt ghi gần nhất của tuần đang xem; đổi tuần thì bỏ.
  const [saved, setSaved] = useState<ClickUpSyncWeekDto | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const headingId = useId();
  const reasonId = useId();
  const weeksId = useId();
  // Đổi tuần mà bản mới chưa về: công tắc vẫn theo bản cũ (cờ bật là của người, không theo tuần).
  const data = saved ?? (state.status === 'ready' ? state.data : null);
  // Panel nằm trong cột 20rem dưới bảng tháng: dòng đầu chỉ có nhãn và công tắc, mô tả xuống dưới tràn ngang.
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
  const selectWeek = (w: string) => {
    setSaved(null);
    setError(null);
    setWeek(w);
  };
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
      <div className="flex flex-wrap items-center gap-2 border-t px-3.5 py-2.5">
        <span id={weeksId} className="text-sm font-medium">
          Week
        </span>
        <div role="group" aria-labelledby={weeksId} className="flex flex-wrap gap-1">
          {weeks.map((w) => (
            <Button
              key={w}
              size="sm"
              variant="outline"
              aria-pressed={w === week}
              disabled={busy}
              className="h-11 font-mono tabular-nums md:h-8 aria-pressed:border-primary-edge aria-pressed:bg-primary-soft aria-pressed:text-primary-soft-foreground"
              onClick={() => selectWeek(w)}
            >
              {w.slice(5)}
            </Button>
          ))}
        </div>
      </div>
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

/** Hạn sửa của tháng; tháng không có ngày nào thì giữ câu giới thiệu. */
function description(data: LogworkMonthDto, own: boolean): string {
  if (!own) return `${data.person.fullName}'s logwork. You can view it but not change it.`;
  if (data.days.length === 0) return ABOUT;
  const at = formatDateTime(data.closesAt);
  return data.closed
    ? `This month closed on ${at}. Logwork can no longer be changed.`
    : `You can add or fix logwork for any day of this month until ${at}.`;
}

/**
 * Bộ chọn người của Head, Admin, CEO (#60): người xem và những người người xem đọc được. Chọn chính mình thì bỏ `?person=`.
 */
function PersonSwitcher({ month, people, value }: { month: string; people: LogworkPersonDto[]; value: string }) {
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
        onValueChange={(p) => void navigate(`/logwork/${month}${personQuery(p === me.employee?.personnelId ? null : p)}`)}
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

function LogworkLoader({ month, person, people }: { month: string; person: string | null; people: LogworkPersonDto[] | null }) {
  const me = useMe();
  const { state, retry, refresh } = useApi<LogworkMonthDto>(`/api/logwork/${month}${personQuery(person)}`);
  // Agent của chủ vừa ghi dòng hay bản nháp (ADR 0011): server báo `today` cho chủ, trang tải lại ngầm.
  useLiveReload(['today'], refresh);
  const writes = useLogworkWrites(refresh);

  if (state.status === 'error' && state.error instanceof ApiHttpError) {
    if (state.error.status === 404) return <NotFoundPage />;
    if (state.error.status === 403) return <Forbidden message={state.error.message} />;
  }

  const myId = me.employee?.personnelId ?? '';
  const own = state.status === 'ready' && state.data.person.personnelId === myId;
  // Link thẳng tới người không có trong bộ chọn (đã nghỉ): thêm người đó để ô chọn không trống.
  const shown = state.status === 'ready' ? state.data.person : null;
  const options =
    people !== null && shown !== null && !people.some((p) => p.personnelId === shown.personnelId)
      ? [...people, { personnelId: shown.personnelId, label: `${shown.personnelId} - ${shown.fullName}` }]
      : people;
  // Thứ tự theo việc chính: bản nháp chờ xác nhận (không thuộc tháng nào) đứng trên hàng chọn người và tháng; panel ClickUp
  // đi theo tuần của tháng đang xem nên nằm dưới bảng tháng; kết nối agent là cài đặt làm một lần nên mở bằng nút trên header.
  return (
    <section>
      <PageHeader
        title="Logwork"
        description={state.status === 'ready' ? description(state.data, own) : ABOUT}
        actions={me.logworkMcpEnabled === true && own ? <AgentButton /> : undefined}
      />
      {own && state.data.drafts.length > 0 && (
        <DraftsPanel
          drafts={state.data.drafts}
          categories={state.data.categories}
          base={{ personnelId: state.data.person.personnelId }}
          act={writes.actFor(DRAFTS_NOTICE)}
          notice={writes.notice?.date === DRAFTS_NOTICE ? writes.notice : null}
        />
      )}
      {/* Bộ chọn người và thanh chuyển tháng chung một hàng; màn hẹp thì thanh tháng xuống dòng. */}
      <div className="mb-6 flex flex-wrap items-center gap-x-6 gap-y-3">
        {options !== null && <PersonSwitcher month={month} people={options} value={person ?? myId} />}
        <MonthToolbar month={month} person={person} />
      </div>
      {state.status === 'loading' && <LoadingState variant="logwork" />}
      {state.status === 'error' && <ErrorState onRetry={retry}>{state.error.message}</ErrorState>}
      {state.status === 'ready' && (
        <MonthDays
          data={state.data}
          own={own}
          writes={writes}
          aside={me.clickUpArchiveEnabled === true && own ? <ClickUpSyncPanel month={month} /> : null}
        />
      )}
    </section>
  );
}

/** Tải bộ chọn người một lần cho cả trang; đổi tháng hay người không tải lại. Lỗi thì trang vẫn hiện, không có bộ chọn. */
function LogworkWithPeople({ month, person }: { month: string; person: string | null }) {
  const { state } = useApi<LogworkPersonDto[]>('/api/logwork-people');
  const people = state.status === 'ready' ? state.data : null;
  return <LogworkLoader key={`${month}${personQuery(person)}`} month={month} person={person} people={people} />;
}

/**
 * `/logwork/:month`: logwork của người xem theo tháng (#59); `?person=` xem logwork người khác, chỉ xem (#60). Head,
 * Admin, CEO có bộ chọn người; Member không có. Đổi tháng hay người thì bắt đầu lại từ trạng thái đang tải.
 */
export function LogworkPage() {
  const { month = '' } = useParams();
  const [params] = useSearchParams();
  const me = useMe();
  if (!MONTH.test(month)) return <NotFoundPage />;
  const person = params.get('person');
  const role = me.employee?.role;
  if (role !== undefined && role !== 'Member') return <LogworkWithPeople month={month} person={person} />;
  return <LogworkLoader key={`${month}${personQuery(person)}`} month={month} person={person} people={null} />;
}

/** `/logwork`: tháng hiện tại theo giờ VN. */
export const LogworkRedirect = () => <Navigate to={`/logwork/${thisMonth()}`} replace />;
