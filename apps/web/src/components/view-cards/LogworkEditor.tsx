import type { CheckOutViewDto, LogworkEditorDto, LogworkEntryDto, LogworkProjectOptionDto } from '@hr-portal/contract';
import ChevronDownIcon from '~icons/solar/alt-arrow-down-linear';
import LinkIcon from '~icons/solar/link-linear';
import PencilIcon from '~icons/solar/pen-linear';
import PlusIcon from '~icons/solar/add-linear';
import Trash2Icon from '~icons/solar/trash-bin-trash-linear';
import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { flushSync } from 'react-dom';

import { FormField } from '@/components/FormField';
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
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { formatLogworkStamp, formatLongDate, linkLabel } from '@/lib/format';
import { parseDetail } from '@/lib/logwork-detail';
import { cn } from '@/lib/utils';
import { busyProps, type Act } from './shared';

/** Các ô của form một dòng. `links`: mỗi link một dòng, như lượt ghi gửi lên. `detail`: Chi tiết dòng logwork, `""` khi không có. */
export type LineFields = { project: string; content: string; links: string; detail: string };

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
 * Form một dòng logwork. Nút gửi khóa khi thiếu dự án, nội dung rỗng sau khi cắt khoảng trắng, có link không phải
 * `http(s)`, Chi tiết quá 5.000 ký tự sau khi cắt khoảng trắng (báo lỗi dưới ô, không cắt bớt chữ đã dán), hoặc chưa đổi
 * gì so với `initial`. Gửi nội dung đã cắt khoảng trắng và các link không trống, mỗi link một dòng.
 * Luôn gửi `detail` đã cắt khoảng trắng, kể cả `""` khi xóa hết: server chỉ giữ Chi tiết cũ khi thiếu khóa.
 * Là thân của `LineDialog`, nút gửi ở chân: amber khi gửi được, nút viền khi còn khóa (amber chỉ cho thứ đang mời bấm).
 * `draft`: chữ gõ dở lần mở trước, điền sẵn vào các ô; vẫn so với `initial` để biết đã đổi gì chưa.
 * `onDraftChange`: nhận các ô đã cắt khoảng trắng khi nội dung, link hoặc Chi tiết có chữ, `null` khi không (cả lúc form dựng lại rỗng).
 */
export function LineForm({
  name,
  projects,
  initial,
  draft = null,
  submitLabel,
  cancelLabel = 'Cancel',
  busyKey,
  act,
  onSubmit,
  onCancel,
  onDraftChange,
}: {
  name: string;
  projects: LogworkProjectOptionDto[];
  initial: LineFields;
  draft?: LineFields | null;
  submitLabel: string;
  cancelLabel?: string;
  busyKey: string;
  act: Act;
  onSubmit: (fields: LineFields) => void;
  onCancel: () => void;
  onDraftChange?: (fields: LineFields | null) => void;
}) {
  const start = draft ?? initial;
  const [project, setProject] = useState(start.project);
  const [content, setContent] = useState(start.content);
  const [links, setLinks] = useState(start.links);
  const [detail, setDetail] = useState(start.detail);
  const linkList = linesOf(links);
  const badLink = linkList.some((l) => !isHttpLink(l));
  const fields: LineFields = {
    project,
    content: content.trim(),
    links: linkList.join('\n'),
    detail: detail.trim(),
  };
  const unchanged =
    fields.project === initial.project &&
    fields.content === initial.content &&
    fields.links === initial.links &&
    fields.detail === initial.detail;
  const detailTooLong = fields.detail.length > DETAIL_MAX;
  const ready = project !== '' && fields.content !== '' && !badLink && !detailTooLong && !unchanged;
  const busy = busyProps(act, busyKey);
  // FormField gắn id cho con trực tiếp (Select gốc không dựng phần tử), nên trigger nhận cùng id để nhãn trỏ tới nó.
  const projectId = useId();
  // Dòng đang sửa giữ dự án hiện tại dù đã ngừng dùng hay đổi tên (#67); dự án đó không có mô tả.
  const names = projects.map((p) => p.name);
  const options = initial.project !== '' && !names.includes(initial.project) ? [initial.project, ...names] : names;
  const description = projects.find((p) => p.name === project)?.description ?? undefined;

  const hasDraft = fields.content !== '' || fields.links !== '' || fields.detail !== '';
  useEffect(() => {
    onDraftChange?.(hasDraft ? { project, content: fields.content, links: fields.links, detail: fields.detail } : null);
  }, [onDraftChange, hasDraft, project, fields.content, fields.links, fields.detail]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (ready) onSubmit(fields);
  };

  return (
    <form aria-label={name} onSubmit={submit} className="flex flex-col gap-3">
      <FormField
        label="Project"
        hint={options.length === 0 ? 'No logwork projects yet. Ask Admin to add one.' : description}
      >
        <Select value={project} onValueChange={setProject} disabled={options.length === 0} {...{ id: projectId }}>
          <SelectTrigger id={projectId} className="w-full">
            <SelectValue placeholder="Choose a project" />
          </SelectTrigger>
          <SelectContent>
            {options.map((p) => (
              <SelectItem key={p} value={p}>
                {p}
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
          // Đã có dự án (sửa dòng, thêm dòng tiếp theo, gõ tiếp dòng dở): vào thẳng ô nội dung.
          autoFocus={start.project !== ''}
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
      <DialogFooter>
        <Button variant="ghost" size="lg" onClick={onCancel} disabled={busy.disabled}>
          {cancelLabel}
        </Button>
        <Button type="submit" variant={ready ? 'default' : 'outline'} size="lg" loading={busy.loading} disabled={busy.disabled || !ready}>
          {submitLabel}
        </Button>
      </DialogFooter>
    </form>
  );
}

/**
 * Dialog chứa một `LineForm`: thêm hay sửa một dòng logwork mà không phải cuộn tới form. `trigger`: nút mở dialog, nhận
 * lại focus khi đóng.
 */
export function LineDialog({
  open,
  onOpenChange,
  trigger,
  title,
  description,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  trigger?: ReactNode;
  title: string;
  description: string;
  children: ReactNode;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {trigger !== undefined && <DialogTrigger asChild>{trigger}</DialogTrigger>}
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
export const entryKey = (e: LogworkEntryDto) => [e.lineId, e.project, e.content, e.detail ?? '', ...e.links].join('|');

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

/** Từ có gạch nối kèm số, "/" hoặc đuôi file (`AU-07`, `/quen-mat-khau`, `ui-tracking.md`), cả dấu câu dính liền. */
const CODE_WORD = /((?=\S*-)(?=\S*(?:[\d/]|\.\w))\S+)/u;

/** Chữ của nội dung và Chi tiết: mã và đường dẫn có gạch nối xuống dòng nguyên cụm, chỉ cắt khi dài hơn cả dòng. */
function Words({ text }: { text: string }) {
  return text.split(CODE_WORD).map((part, i) =>
    i % 2 === 0 ? (
      part
    ) : (
      <span key={i} className="inline-block">
        {part}
      </span>
    ),
  );
}

/** Chấm vuông 4px của một gạch đầu dòng, tâm thẳng tâm mũi tên của nút Details. */
const BULLET = 'relative pl-5 before:absolute before:top-[calc(0.5lh-2px)] before:left-[5px] before:size-1 before:rounded-[1px] before:bg-input';

/**
 * Chi tiết khi mở (`parseDetail`): mỗi nhãn (`Kết quả:`) là tiêu đề Label Blue của một mục, chữ của mục ở ngay dưới. Chữ và
 * tiêu đề ở lề trái của dòng logwork; ý của danh sách lùi 20px, thẳng chữ "Details", nhãn đầu ý màu chữ chính nhưng nhạt
 * hơn tiêu đề một bậc. Các mục cách nhau 16px, các khối trong mục 6px, dòng trống thành 10px.
 */
function DetailText({ id, detail }: { id: string; detail: string }) {
  return (
    <div
      id={id}
      className="flex flex-col gap-4 pt-1 pb-1.5 text-sm leading-relaxed break-words whitespace-pre-wrap text-subtle-foreground motion-safe:animate-in motion-safe:fade-in-0 motion-safe:slide-in-from-top-1 motion-safe:duration-200"
    >
      {parseDetail(detail).map((s, i) => (
        <div key={i} className="flex flex-col gap-1.5">
          {s.label !== null && <h3 className="-mb-1 font-sans tracking-normal text-label">{s.label}</h3>}
          {s.blocks.map((b, j) =>
            b.kind === 'line' ? (
              <p key={j} className={cn(b.gapBefore && 'mt-1')}>
                <Words text={b.text} />
              </p>
            ) : (
              <List key={j} ordered={b.ordered} className={cn('flex flex-col gap-1.5', b.gapBefore && 'mt-1')}>
                {b.items.map((it, k) => (
                  <li key={k} className={cn(it.marker === null ? BULLET : 'flex items-baseline', it.nested && 'ml-5')}>
                    {it.marker !== null && (
                      <span className="min-w-5 shrink-0 pr-1 font-mono text-[0.93em] text-muted-foreground tabular-nums">{it.marker}</span>
                    )}
                    <span className="min-w-0">
                      {it.lead !== null && (
                        <span className="font-medium text-foreground">
                          <Words text={it.lead} />
                        </span>
                      )}
                      {it.lead !== null && it.text !== '' && ' '}
                      <Words text={it.text} />
                    </span>
                  </li>
                ))}
              </List>
            ),
          )}
        </div>
      ))}
    </div>
  );
}

function List({ ordered, className, children }: { ordered: boolean; className?: string; children: ReactNode }) {
  return ordered ? <ol className={className}>{children}</ol> : <ul className={className}>{children}</ul>;
}

/**
 * Phần chữ của một dòng logwork: giờ thêm (kèm ngày khi ghi bù) và dự án là thông tin phụ, nội dung đậm là tiêu đề của dòng,
 * các link rút gọn sau một icon chung, rồi nút "Details" và Chi tiết (`DetailText`). Link đứng ngay dưới nội dung nên mở Chi tiết không đẩy link đi xa; nút nằm sát trên Chi tiết nó mở.
 * Chi tiết mặc định thu gọn (có thể rất dài); dòng không có Chi tiết thì không có nút. Khi mở, nút dính dưới header trang
 * để đóng được từ giữa Chi tiết dài; đóng xong thì đầu dòng vẫn trong màn hình. Icon đầu dòng rộng 14px, chữ sau icon cách
 * mép trái 20px như ý của danh sách trong Chi tiết: cả dòng chỉ có hai lề trái.
 * `actions`: các nút icon của dòng, đứng trong dòng lề ngang 14px (`px-3.5`); lề phải âm để icon cuối thẳng lề đó.
 */
export function EntryBody({ entry, workDate, actions }: { entry: LogworkEntryDto; workDate: string; actions?: ReactNode }) {
  const [showDetail, setShowDetail] = useState(false);
  const detailId = useId();
  const rowRef = useRef<HTMLDivElement>(null);
  const toggleDetail = () => {
    flushSync(() => setShowDetail(!showDetail));
    if (showDetail) rowRef.current?.scrollIntoView({ block: 'nearest' });
  };
  return (
    <div ref={rowRef} className="flex min-w-0 flex-1 scroll-mt-20 flex-col gap-1 pt-1">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <time dateTime={entry.addedAt} className="font-mono text-xs text-muted-foreground tabular-nums">
          {formatLogworkStamp(workDate, entry.addedAt)}
        </time>
        <span className="text-xs font-medium text-subtle-foreground">{entry.project}</span>
        {/* Nút nằm cùng hàng giờ và dự án để nội dung dùng hết bề ngang; lề âm giữ vùng bấm 44px mà hàng không cao thêm. */}
        {actions !== undefined && <div className="-my-2 -mr-3.5 ml-auto flex shrink-0 md:-mr-2.5">{actions}</div>}
      </div>
      <p className="text-sm leading-relaxed font-semibold break-words whitespace-pre-wrap text-foreground">
        <Words text={entry.content} />
      </p>
      {entry.links.length > 0 && (
        <div className="flex gap-1.5 text-xs text-info">
          {/* Một icon cho cả nhóm, cao bằng hàng link đầu. Trên điện thoại mỗi link cao 24px để bấm không trúng link kề. */}
          <LinkIcon className="h-6 w-3.5 shrink-0 md:h-5" aria-hidden="true" />
          <div className="flex min-w-0 flex-wrap gap-x-4">
            {entry.links.map((url, i) => (
              <a
                key={`${i}|${url}`}
                href={url}
                target="_blank"
                rel="noopener noreferrer"
                title={url}
                className="min-w-0 py-1 break-words underline-offset-2 hover:underline md:py-0.5"
              >
                <LinkText label={linkLabel(url)} />
              </a>
            ))}
          </div>
        </div>
      )}
      {/* Lề âm trên điện thoại (dưới: chỉ khi đóng): vùng bấm vẫn 44px mà dòng không cao thêm. Khi dính, nền đặc che chữ trôi bên dưới;
          panel không phải nền card đặt `--row-bg`. Viền focus nằm trong nút vì header trang che mép trên. */}
      {entry.detail !== null && (
        <div className={cn('-mt-1 md:mt-0', showDetail ? 'sticky top-14 z-[1] bg-(--row-bg,var(--card))' : '-mb-2 md:mb-0')}>
          <button
            type="button"
            aria-expanded={showDetail}
            aria-controls={showDetail ? detailId : undefined}
            onClick={toggleDetail}
            className="-mx-1.5 flex min-h-11 items-center gap-1.5 rounded-md px-1.5 text-xs font-medium text-muted-foreground transition-colors duration-150 ease-out hover:bg-accent hover:text-foreground focus-visible:-outline-offset-2 aria-expanded:text-foreground md:min-h-7"
          >
            <ChevronDownIcon
              aria-hidden="true"
              className={cn('size-3.5 transition-transform duration-150 ease-out motion-reduce:transition-none', !showDetail && '-rotate-90')}
            />
            Details
          </button>
          {showDetail && <div aria-hidden="true" className="h-px bg-border" />}
        </div>
      )}
      {entry.detail !== null && showDetail && <DetailText id={detailId} detail={entry.detail} />}
    </div>
  );
}

/** Nút icon phụ của một dòng (sửa, xóa): Muted Gray để nội dung nổi hơn, 44px trên điện thoại. */
export const ROW_ACTION = 'size-11 text-muted-foreground md:size-9';

/** Một dòng logwork (`EntryBody`): sửa trong dialog, xóa sau khi xác nhận, nút ở hàng giờ và dự án. `readOnly`: không có nút. */
export function EntryRow({
  entry,
  projects,
  base,
  act,
  readOnly = false,
}: {
  entry: LogworkEntryDto;
  projects: LogworkProjectOptionDto[];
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
        className={ROW_ACTION}
        aria-label="Edit line"
        onClick={() => setEditing(true)}
        disabled={act.busy !== null}
      >
        <PencilIcon aria-hidden="true" />
      </Button>
      {/* Sửa thành công thì khóa của dòng đổi, dòng dựng lại và dialog đóng; server từ chối thì bản nháp còn nguyên. */}
      <LineDialog open={editing} onOpenChange={setEditing} title="Edit logwork line" description={formatLongDate(base.workDate)}>
        <LineForm
          name="Edit logwork line"
          projects={projects}
          initial={{ project: entry.project, content: entry.content, links: entry.links.join('\n'), detail: entry.detail ?? '' }}
          submitLabel="Save"
          busyKey={editKey}
          act={act}
          onSubmit={(fields) => act.run(editKey, { verb: 'editLogwork', ...target, ...fields })}
          onCancel={() => setEditing(false)}
        />
      </LineDialog>
      <AlertDialog>
        <AlertDialogTrigger asChild>
          <Button variant="ghost" size="icon" className={ROW_ACTION} aria-label="Delete line" {...busyProps(act, deleteKey)}>
            <Trash2Icon aria-hidden="true" />
          </Button>
        </AlertDialogTrigger>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this logwork line?</AlertDialogTitle>
            <AlertDialogDescription className="break-words">
              {entry.project}: {entry.content}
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
    <li className="flex px-3.5 py-2">
      <EntryBody entry={entry} workDate={base.workDate} actions={actions} />
    </li>
  );
}

/**
 * Lượt thêm dòng ở màn Check-out chiều: dialog đang mở hay không, và dòng gõ dở (`draft`). Dòng gõ dở còn nguyên khi đóng
 * dialog, để gõ tiếp hoặc gửi kèm lượt Check-out; chỉ mất khi chính dòng đó đã thành một dòng logwork (thêm ở dialog hoặc
 * lưu kèm Check-out), không mất vì dòng khác vừa về (agent AI, thiết bị khác). `added` tăng mỗi lần như vậy, làm khóa để
 * form dựng lại rỗng, còn giữ `project` của dòng vừa thêm; dòng bị từ chối thì không nhớ dự án của nó. `entries` phải giữ nguyên tham chiếu giữa các lượt render khi dữ liệu không đổi.
 */
export function useAddLine(entries: LogworkEntryDto[]) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<LineFields | null>(null);
  const [project, setProject] = useState('');
  const [added, setAdded] = useState(0);
  const [seen, setSeen] = useState(entries);
  if (entries !== seen) {
    setSeen(entries);
    const isDraft = (e: LogworkEntryDto) =>
      e.project === draft?.project && e.content === draft.content && !seen.some((s) => s.lineId === e.lineId);
    const own = entries.find(isDraft);
    if (own !== undefined) {
      setDraft(null);
      setProject(own.project);
      setAdded((n) => n + 1);
    }
  }
  return { open, setOpen, draft, setDraft, project, added };
}

/**
 * Logwork hôm nay trên màn Check-out chiều: một hàng gồm số dòng đã ghi và nút mở dialog thêm dòng, rồi dòng gõ dở chưa
 * thêm. Người phải logwork chưa có dòng nào thì chỗ số dòng là lời nhắc màu cam (người ghi tự nguyện không có, ADR 0013).
 * Danh sách dòng mặc định thu gọn (cuối ngày có thể rất dài), bấm tiêu đề để mở. Không chặn Check-out.
 * Thêm xong dialog vẫn mở, giữ dự án vừa chọn, để ghi tiếp dòng sau; `feedback` (server từ chối) hiện ngay trong dialog.
 */
export function LogworkEditorBlock({
  v,
  editor,
  act,
  line,
  sentWithCheckOut,
  feedback,
}: {
  v: CheckOutViewDto;
  editor: LogworkEditorDto;
  act: Act;
  line: ReturnType<typeof useAddLine>;
  /** Còn bấm Check-out được, nên dòng gõ dở sẽ được gửi kèm. */
  sentWithCheckOut: boolean;
  feedback: ReactNode;
}) {
  const { required, projects, entries } = editor;
  // Đang gõ trong dialog thì trang phía sau đứng yên; đóng lại mới báo có dòng gõ dở.
  const leftover = line.open ? null : line.draft;
  const base = { personnelId: v.personnelId, workDate: v.workDate };
  const count = entries.length;
  const total = `${count} ${count === 1 ? 'item' : 'items'}`;
  const [open, setOpen] = useState(false);
  const listId = useId();
  const missing = required && count === 0;
  // Panel hẹp thì số dòng xuống dưới nhãn, như giờ ca ở đầu panel, để nút vẫn cùng hàng.
  const title = (
    <span className="label-caps min-w-0 text-left text-label">
      Today's logwork
      <span className="hidden text-muted-foreground @min-[25rem]:inline"> · </span>
      <span className={cn('block tabular-nums @min-[25rem]:inline', missing ? 'text-warning' : 'text-muted-foreground')}>
        {missing ? 'At least 1 line needed' : total}
      </span>
    </span>
  );

  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex items-center justify-between gap-3">
        {count === 0 ? (
          title
        ) : (
          <button
            type="button"
            aria-expanded={open}
            aria-controls={listId}
            onClick={() => setOpen((o) => !o)}
            className="-ml-1.5 flex min-h-11 min-w-0 items-center gap-1.5 rounded-md px-1.5 transition-colors duration-150 ease-out hover:bg-accent md:min-h-8"
          >
            {title}
            <ChevronDownIcon
              aria-hidden="true"
              className={cn('size-4 shrink-0 text-muted-foreground transition-transform duration-150 ease-out motion-reduce:transition-none', open && 'rotate-180')}
            />
          </button>
        )}
        <LineDialog
          open={line.open}
          onOpenChange={line.setOpen}
          title="Add logwork"
          description={`${formatLongDate(v.workDate)} · ${total}`}
          // Nút không viền, chữ thẳng mép phải với giờ ở trên: nút nổi trong panel này chỉ có Check-out.
          trigger={
            <Button variant="ghost" size="sm" className="-mr-2.5 h-11 text-label md:h-8" disabled={act.busy !== null}>
              <PlusIcon aria-hidden="true" />
              Add line
            </Button>
          }
        >
          <LineForm
            key={line.added}
            name="Add logwork"
            projects={projects}
            initial={{ project: line.project, content: '', links: '', detail: '' }}
            draft={line.draft}
            submitLabel="Add line"
            // "Close", không phải "Cancel": đóng dialog vẫn giữ dòng gõ dở.
            cancelLabel="Close"
            busyKey="logwork-add"
            act={act}
            onSubmit={(fields) => act.run('logwork-add', { verb: 'addLogwork', ...base, ...fields })}
            onCancel={() => line.setOpen(false)}
            onDraftChange={line.setDraft}
          />
          {feedback}
        </LineDialog>
      </div>
      {leftover !== null && (
        <div className="text-sm text-muted-foreground">
          <p className="truncate">
            <span className="font-medium text-foreground">Not added yet:</span> {leftover.content || leftover.detail || leftover.links}
          </p>
          {sentWithCheckOut && <p>Checking out adds this line too.</p>}
        </div>
      )}
      {count > 0 && open && (
        <ul id={listId} aria-label="Today's logwork" className="flex flex-col divide-y rounded-md border">
          {/* Khóa theo cả nội dung: sửa thành công thì dòng dựng lại và đóng form sửa. */}
          {entries.map((e) => (
            <EntryRow key={entryKey(e)} entry={e} projects={projects} base={base} act={act} />
          ))}
        </ul>
      )}
    </div>
  );
}
