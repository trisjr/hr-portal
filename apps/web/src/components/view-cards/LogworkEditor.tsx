import type { CheckOutViewDto, LogworkCategoryOptionDto, LogworkEditorDto, LogworkEntryDto } from '@hr-portal/contract';
import AlertTriangleIcon from '~icons/solar/danger-triangle-linear';
import ChevronDownIcon from '~icons/solar/alt-arrow-down-linear';
import ClipboardListIcon from '~icons/solar/clipboard-list-linear';
import LinkIcon from '~icons/solar/link-linear';
import PencilIcon from '~icons/solar/pen-linear';
import Trash2Icon from '~icons/solar/trash-bin-trash-linear';
import { useEffect, useId, useState, type FormEvent, type ReactNode } from 'react';

import { FormField } from '@/components/FormField';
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
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { formatLogworkStamp, formatLongDate, linkLabel } from '@/lib/format';
import { parseDetail } from '@/lib/logwork-detail';
import { cn } from '@/lib/utils';
import { busyProps, type Act } from './shared';

/** Các ô của form một dòng. `links`: mỗi link một dòng, như lượt ghi gửi lên. `detail`: Chi tiết dòng logwork, `""` khi không có. */
export type LineFields = { category: string; content: string; links: string; detail: string };

/** Độ dài tối đa của Chi tiết sau khi cắt khoảng trắng, như server; lời báo giống lời báo của server. */
const DETAIL_MAX = 5000;
const DETAIL_TOO_LONG = `Details must be 0 to ${DETAIL_MAX} characters.`;

/** Các dòng không trống của ô Links, đã cắt khoảng trắng. */
const linesOf = (s: string) =>
  s
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l !== '');

function isHttpLink(s: string): boolean {
  try {
    const { protocol } = new URL(s);
    return protocol === 'http:' || protocol === 'https:';
  } catch {
    return false;
  }
}

/**
 * Form một dòng logwork. Nút gửi khóa khi thiếu hạng mục, nội dung rỗng sau khi cắt khoảng trắng, có link không phải
 * `http(s)`, Chi tiết quá 5.000 ký tự sau khi cắt khoảng trắng (báo lỗi dưới ô, không cắt bớt chữ đã dán), hoặc chưa đổi
 * gì so với `initial`. Gửi nội dung đã cắt khoảng trắng và các link không trống, mỗi link một dòng.
 * Luôn gửi `detail` đã cắt khoảng trắng, kể cả `""` khi xóa hết: server chỉ giữ Chi tiết cũ khi thiếu khóa.
 * `variant`: `panel` là khung viền nằm trong panel (màn Check-out), `dialog` là thân của `LineDialog`, nút gửi amber ở chân.
 * `onDraftChange`: nhận các ô đã cắt khoảng trắng khi nội dung, link hoặc Chi tiết có chữ, `null` khi không (cả lúc form dựng lại rỗng).
 */
export function LineForm({
  name,
  categories,
  initial,
  submitLabel,
  busyKey,
  act,
  onSubmit,
  onCancel,
  onDraftChange,
  variant = 'panel',
}: {
  name: string;
  categories: LogworkCategoryOptionDto[];
  initial: LineFields;
  submitLabel: string;
  busyKey: string;
  act: Act;
  onSubmit: (fields: LineFields) => void;
  onCancel?: () => void;
  onDraftChange?: (fields: LineFields | null) => void;
  variant?: 'panel' | 'dialog';
}) {
  const [category, setCategory] = useState(initial.category);
  const [content, setContent] = useState(initial.content);
  const [links, setLinks] = useState(initial.links);
  const [detail, setDetail] = useState(initial.detail);
  const linkList = linesOf(links);
  const badLink = linkList.some((l) => !isHttpLink(l));
  const fields: LineFields = {
    category,
    content: content.trim(),
    links: linkList.join('\n'),
    detail: detail.trim(),
  };
  const unchanged =
    fields.category === initial.category &&
    fields.content === initial.content &&
    fields.links === initial.links &&
    fields.detail === initial.detail;
  const detailTooLong = fields.detail.length > DETAIL_MAX;
  const ready = category !== '' && fields.content !== '' && !badLink && !detailTooLong && !unchanged;
  const busy = busyProps(act, busyKey);
  // FormField gắn id cho con trực tiếp (Select gốc không dựng phần tử), nên trigger nhận cùng id để nhãn trỏ tới nó.
  const categoryId = useId();
  // Dòng đang sửa giữ hạng mục hiện tại dù đã ngừng dùng hay đổi tên (#67); hạng mục đó không có mô tả.
  const names = categories.map((c) => c.name);
  const options = initial.category !== '' && !names.includes(initial.category) ? [initial.category, ...names] : names;
  const description = categories.find((c) => c.name === category)?.description ?? undefined;

  const hasDraft = fields.content !== '' || fields.links !== '' || fields.detail !== '';
  useEffect(() => {
    onDraftChange?.(hasDraft ? { category, content: fields.content, links: fields.links, detail: fields.detail } : null);
  }, [onDraftChange, hasDraft, category, fields.content, fields.links, fields.detail]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (ready) onSubmit(fields);
  };

  return (
    <form
      aria-label={name}
      onSubmit={submit}
      className={cn('flex flex-col gap-3', variant === 'panel' && 'rounded-md border bg-muted/30 p-3')}
    >
      <FormField
        label="Category"
        hint={options.length === 0 ? 'No logwork categories yet. Ask Admin to add one.' : description}
      >
        <Select value={category} onValueChange={setCategory} disabled={options.length === 0} {...{ id: categoryId }}>
          <SelectTrigger id={categoryId} className="w-full">
            <SelectValue placeholder="Choose a category" />
          </SelectTrigger>
          <SelectContent>
            {options.map((c) => (
              <SelectItem key={c} value={c}>
                {c}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </FormField>
      <FormField label="Content" counter={`${content.length}/500`}>
        <Textarea
          name="content"
          maxLength={500}
          rows={2}
          placeholder="What did you finish?"
          // Dialog đã có hạng mục (sửa dòng, hay thêm dòng tiếp theo): vào thẳng ô nội dung.
          autoFocus={variant === 'dialog' && initial.category !== ''}
          value={content}
          onChange={(e) => setContent(e.target.value)}
        />
      </FormField>
      {/* Không đặt maxLength: dán quá dài thì vẫn thấy hết chữ kèm lỗi, không bị cắt mất mà không biết. */}
      <FormField
        label="Details"
        counter={`${fields.detail.length}/${DETAIL_MAX}`}
        hint={detailTooLong ? undefined : 'Optional. Stays on HR Portal, not copied to ClickUp.'}
        error={detailTooLong ? DETAIL_TOO_LONG : undefined}
      >
        <Textarea
          name="detail"
          rows={3}
          placeholder="How you did it, blockers, results, next steps"
          value={detail}
          onChange={(e) => setDetail(e.target.value)}
        />
      </FormField>
      <FormField
        label="Links"
        hint={badLink ? undefined : 'Optional. PR, doc or ticket, one per line.'}
        error={badLink ? 'Only http(s) links are accepted.' : undefined}
      >
        <Textarea
          name="links"
          rows={1}
          placeholder="https://"
          value={links}
          onChange={(e) => setLinks(e.target.value)}
        />
      </FormField>
      {variant === 'dialog' ? (
        <DialogFooter>
          {onCancel !== undefined && (
            <Button variant="ghost" size="lg" onClick={onCancel} disabled={busy.disabled}>
              Cancel
            </Button>
          )}
          <Button type="submit" size="lg" loading={busy.loading} disabled={busy.disabled || !ready}>
            {submitLabel}
          </Button>
        </DialogFooter>
      ) : (
        <div className="flex gap-2">
          {/* Nút viền: amber trong panel này chỉ dành cho nút Check-out. */}
          <Button type="submit" variant="outline" size="lg" loading={busy.loading} disabled={busy.disabled || !ready}>
            {submitLabel}
          </Button>
          {onCancel !== undefined && (
            <Button variant="ghost" size="lg" onClick={onCancel} disabled={busy.disabled}>
              Cancel
            </Button>
          )}
        </div>
      )}
    </form>
  );
}

/** Dialog chứa một `LineForm` (`variant="dialog"`): thêm hay sửa một dòng logwork mà không phải cuộn tới form. */
export function LineDialog({
  open,
  onOpenChange,
  title,
  description,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  children: ReactNode;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        {children}
      </DialogContent>
    </Dialog>
  );
}

/** Khóa React của một dòng theo cả nội dung: sửa thành công thì dòng dựng lại và đóng form sửa. */
export const entryKey = (e: LogworkEntryDto) => [e.lineId, e.category, e.content, e.detail ?? '', ...e.links].join('|');

/** Nhãn link được xuống dòng ngay sau dấu "/" cuối, không cắt giữa chữ như `break-all`. */
function LinkText({ label }: { label: string }) {
  const i = label.lastIndexOf('/') + 1;
  return (
    <span className="min-w-0">
      {label.slice(0, i)}
      {i > 0 && <wbr />}
      {label.slice(i)}
    </span>
  );
}

/** Nhãn đầu dòng của Chi tiết đậm màu chữ chính, phần sau giữ màu chữ phụ. */
function LeadText({ lead, text }: { lead: string | null; text: string }) {
  if (lead === null) return text;
  return (
    <>
      <span className="font-semibold text-foreground">{lead}</span>
      {text !== '' && ` ${text}`}
    </>
  );
}

/** Vạch ngang 1px từ rãnh tới chữ của một mục, đặt trên tâm dòng đầu của mục. */
const ITEM_TICK = 'before:absolute before:top-[calc(0.5lh-0.5px)] before:-left-3 before:h-px before:bg-input/60';
/** Mỗi bậc thụt (ý con của nhãn, mục thụt lề) đẩy chữ vào 16px và vạch ngang dài thêm 16px. */
const INDENT = ['before:w-2', 'pl-4 before:w-6', 'pl-8 before:w-10'] as const;

/**
 * Chi tiết khi mở (`parseDetail`): một rãnh dọc 1px thẳng mũi tên của nút Details, chữ cách rãnh 20px. Dòng mở bằng nhãn
 * (`Kết quả:`) là một mục, có ô vuông Label Blue trên rãnh; gạch đầu dòng và mục đánh số là danh sách, mỗi mục nối vào rãnh
 * bằng một vạch ngang, chữ xuống dòng thẳng hàng với chữ đầu mục; danh sách ngay sau dòng có nhãn là ý con nên
 * thụt thêm một bậc. Các khối cách nhau 4px, dòng trống thành 10px. Rộng tối
 * đa 60ch (khoảng 80 ký tự).
 */
function DetailText({ id, detail }: { id: string; detail: string }) {
  return (
    <div
      id={id}
      className="relative flex max-w-[60ch] flex-col gap-1 pl-5 text-sm leading-relaxed break-words whitespace-pre-wrap text-subtle-foreground before:absolute before:inset-y-1 before:left-[7px] before:w-px before:bg-input/60 motion-safe:animate-in motion-safe:fade-in-0 motion-safe:slide-in-from-top-1 motion-safe:duration-200"
    >
      {parseDetail(detail).map((b, i) =>
        b.kind === 'line' ? (
          <p
            key={i}
            className={cn(
              'relative',
              b.lead !== null &&
                'before:absolute before:top-[calc(0.5lh-3.5px)] before:-left-4 before:size-[7px] before:rounded-[1px] before:bg-label',
              b.gapBefore && 'mt-1.5',
            )}
          >
            <LeadText lead={b.lead} text={b.text} />
          </p>
        ) : (
          <List key={i} ordered={b.ordered} className={cn('flex flex-col gap-1', b.gapBefore && 'mt-1.5')}>
            {b.items.map((it, j) => (
              <li key={j} className={cn('relative flex items-baseline gap-1.5', ITEM_TICK, INDENT[(b.underLead ? 1 : 0) + (it.nested ? 1 : 0)])}>
                {it.marker !== null && (
                  <span className="shrink-0 font-mono text-[0.93em] text-muted-foreground tabular-nums">{it.marker}</span>
                )}
                <span className="min-w-0">
                  <LeadText lead={it.lead} text={it.text} />
                </span>
              </li>
            ))}
          </List>
        ),
      )}
    </div>
  );
}

function List({ ordered, className, children }: { ordered: boolean; className?: string; children: ReactNode }) {
  return ordered ? <ol className={className}>{children}</ol> : <ul className={className}>{children}</ul>;
}

/**
 * Phần chữ của một dòng logwork: giờ thêm (kèm ngày khi ghi bù), hạng mục, nội dung, link rút gọn, rồi nút "Details" và Chi
 * tiết (`DetailText`). Link đứng ngay dưới nội dung nên mở Chi tiết không đẩy link đi xa; nút nằm sát trên Chi tiết nó mở.
 * Chi tiết mặc định thu gọn (có thể rất dài); dòng không có Chi tiết thì không có nút.
 */
export function EntryBody({ entry, workDate, actions }: { entry: LogworkEntryDto; workDate: string; actions?: ReactNode }) {
  const [showDetail, setShowDetail] = useState(false);
  const detailId = useId();
  return (
    <div className="flex min-w-0 flex-1 flex-col gap-1 pt-1">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <time dateTime={entry.addedAt} className="font-mono text-xs text-muted-foreground tabular-nums">
          {formatLogworkStamp(workDate, entry.addedAt)}
        </time>
        <span className="text-xs font-semibold text-foreground">{entry.category}</span>
        {/* Nút nằm cùng hàng giờ và hạng mục để nội dung dùng hết bề ngang; lề âm giữ vùng bấm 44px mà hàng không cao thêm. */}
        {actions !== undefined && <div className="-my-2 ml-auto flex shrink-0">{actions}</div>}
      </div>
      <p className="text-sm break-words whitespace-pre-wrap text-foreground">{entry.content}</p>
      {entry.links.length > 0 && (
        <div className="flex flex-wrap gap-x-3 gap-y-1">
          {entry.links.map((url, i) => (
            <a
              key={`${i}|${url}`}
              href={url}
              target="_blank"
              rel="noopener noreferrer"
              title={url}
              className="inline-flex min-w-0 items-center gap-1 text-xs break-words text-info underline-offset-2 hover:underline"
            >
              <LinkIcon className="size-3 shrink-0" aria-hidden="true" />
              <LinkText label={linkLabel(url)} />
            </a>
          ))}
        </div>
      )}
      {/* Lề dưới âm trên điện thoại: vùng bấm vẫn 44px mà Chi tiết không cách nút xa hơn ở desktop. */}
      {entry.detail !== null && (
        <button
          type="button"
          aria-expanded={showDetail}
          aria-controls={showDetail ? detailId : undefined}
          onClick={() => setShowDetail((s) => !s)}
          className="-mx-1.5 -mb-2 flex min-h-11 items-center gap-1 self-start rounded-md px-1.5 text-xs font-medium text-muted-foreground transition-colors duration-150 ease-out hover:bg-accent hover:text-foreground aria-expanded:text-foreground md:mb-0 md:min-h-7"
        >
          <ChevronDownIcon
            aria-hidden="true"
            className={cn('size-3.5 transition-transform duration-150 ease-out motion-reduce:transition-none', !showDetail && '-rotate-90')}
          />
          Details
        </button>
      )}
      {entry.detail !== null && showDetail && <DetailText id={detailId} detail={entry.detail} />}
    </div>
  );
}

/** Một dòng logwork (`EntryBody`): sửa trong dialog, xóa sau khi xác nhận, nút ở hàng giờ và hạng mục. `readOnly`: không có nút. */
export function EntryRow({
  entry,
  categories,
  base,
  act,
  readOnly = false,
}: {
  entry: LogworkEntryDto;
  categories: LogworkCategoryOptionDto[];
  base: { personnelId: string; workDate: string };
  act: Act;
  readOnly?: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const target = { ...base, lineId: entry.lineId };
  const editKey = `logwork-edit-${entry.lineId}`;
  const deleteKey = `logwork-delete-${entry.lineId}`;

  const actions = readOnly ? undefined : (
    <>
      <Button
        variant="ghost"
        size="icon"
        className="size-11 md:size-9"
        aria-label="Edit line"
        onClick={() => setEditing(true)}
        disabled={act.busy !== null}
      >
        <PencilIcon aria-hidden="true" />
      </Button>
      {/* Sửa thành công thì khóa của dòng đổi, dòng dựng lại và dialog đóng; server từ chối thì bản nháp còn nguyên. */}
      <LineDialog open={editing} onOpenChange={setEditing} title="Edit logwork line" description={formatLongDate(base.workDate)}>
        <LineForm
          variant="dialog"
          name="Edit logwork line"
          categories={categories}
          initial={{ category: entry.category, content: entry.content, links: entry.links.join('\n'), detail: entry.detail ?? '' }}
          submitLabel="Save"
          busyKey={editKey}
          act={act}
          onSubmit={(fields) => act.run(editKey, { verb: 'editLogwork', ...target, ...fields })}
          onCancel={() => setEditing(false)}
        />
      </LineDialog>
      <AlertDialog>
        <AlertDialogTrigger asChild>
          <Button variant="ghost" size="icon" className="size-11 md:size-9" aria-label="Delete line" {...busyProps(act, deleteKey)}>
            <Trash2Icon aria-hidden="true" />
          </Button>
        </AlertDialogTrigger>
        <AlertDialogContent className="bg-popover shadow-none">
          <AlertDialogHeader>
            <AlertDialogTitle className="font-display">Delete this logwork line?</AlertDialogTitle>
            <AlertDialogDescription className="break-words">
              {entry.category}: {entry.content}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => act.run(deleteKey, { verb: 'deleteLogwork', ...target })}
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );

  return (
    <li className={cn('flex py-2 pl-3', readOnly ? 'pr-3' : 'pr-1.5')}>
      <EntryBody entry={entry} workDate={base.workDate} actions={actions} />
    </li>
  );
}

/**
 * Logwork hôm nay nhập ngay trên màn Check-out chiều: các dòng đã nhập, cảnh báo khi người phải logwork chưa có dòng nào
 * (người ghi tự nguyện không có cảnh báo, ADR 0013), và form thêm dòng.
 * Danh sách dòng mặc định thu gọn (cuối ngày có thể rất dài), bấm tiêu đề để mở. Không chặn Check-out.
 */
export function LogworkEditorBlock({
  v,
  editor,
  act,
  onDraftChange,
}: {
  v: CheckOutViewDto;
  editor: LogworkEditorDto;
  act: Act;
  /** Dòng đang gõ ở form thêm dòng, để nút Check-out gửi kèm (`LineForm`). */
  onDraftChange?: (fields: LineFields | null) => void;
}) {
  const { required, categories, entries } = editor;
  const base = { personnelId: v.personnelId, workDate: v.workDate };
  const count = entries.length;
  const [open, setOpen] = useState(false);
  const listId = useId();
  const title = (
    <span className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
      <ClipboardListIcon className="size-3.5 text-info" aria-hidden="true" />
      Today's logwork
    </span>
  );
  const badge = (
    <Badge variant="outline" className="text-[11px] tabular-nums">
      {count} {count === 1 ? 'item' : 'items'}
    </Badge>
  );

  return (
    <div className="flex flex-col gap-2.5">
      {count === 0 ? (
        <div className="flex items-center justify-between gap-2">
          {title}
          {badge}
        </div>
      ) : (
        <button
          type="button"
          aria-expanded={open}
          aria-controls={listId}
          onClick={() => setOpen((o) => !o)}
          className="-mx-1.5 flex min-h-11 items-center justify-between gap-2 rounded-md px-1.5 transition-colors duration-150 ease-out hover:bg-accent md:min-h-8"
        >
          {title}
          <span className="flex items-center gap-1.5">
            {badge}
            <ChevronDownIcon
              aria-hidden="true"
              className={cn('size-4 text-muted-foreground transition-transform duration-150 ease-out motion-reduce:transition-none', open && 'rotate-180')}
            />
          </span>
        </button>
      )}
      {count === 0 ? (
        required && (
          <Alert variant="warning" role="status">
            <AlertTriangleIcon aria-hidden="true" />
            <AlertDescription>
              <p>No logwork for today yet. Add at least one line.</p>
            </AlertDescription>
          </Alert>
        )
      ) : (
        open && (
        <ul id={listId} aria-label="Today's logwork" className="flex flex-col divide-y rounded-md border">
          {/* Khóa theo cả nội dung: sửa thành công thì dòng dựng lại và đóng form sửa. */}
          {entries.map((e) => (
            <EntryRow
              key={entryKey(e)}
              entry={e}
              categories={categories}
              base={base}
              act={act}
            />
          ))}
        </ul>
        )
      )}
      {/* Dòng mới về thì danh sách lineId đổi, form dựng lại rỗng; server từ chối thì bản nháp còn nguyên. */}
      <LineForm
        key={entries.map((e) => e.lineId).join(' ')}
        name="Add logwork"
        categories={categories}
        initial={{ category: '', content: '', links: '', detail: '' }}
        submitLabel="Add line"
        busyKey="logwork-add"
        act={act}
        onSubmit={(fields) => act.run('logwork-add', { verb: 'addLogwork', ...base, ...fields })}
        onDraftChange={onDraftChange}
      />
    </div>
  );
}
