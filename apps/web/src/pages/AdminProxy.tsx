import type { ActionResultDto, AdminEmployeeOptionDto } from '@hr-portal/contract';
import {
  AlertTriangleIcon,
  Building2Icon,
  ShieldCheckIcon,
  UserCheckIcon,
  UsersIcon,
} from 'lucide-react';
import { useId, useRef, useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router';
import { toast } from 'sonner';

import { api, ApiHttpError } from '@/api';
import { ChoiceRow, FormField } from '@/components/FormField';
import { ViewCard } from '@/components/ViewCard';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { DatePicker } from '@/components/ui/date-picker';
import { FieldLegend, FieldSet } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { PageHeader } from '@/components/ui/page-header';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Separator } from '@/components/ui/separator';
import { ErrorState, LoadingState } from '@/components/ui/states';
import { Textarea } from '@/components/ui/textarea';
import { formatDate, formatTime, todayVn } from '@/lib/format';
import { SLOT_LABELS } from '@/lib/labels';
import { useApi } from '@/lib/use-api';
import { Forbidden } from './Forbidden';

type Mode = 'one' | 'all';
type SlotKey = keyof typeof SLOT_LABELS;
type Errors = { personnelId?: string; reason?: string };

const SLOT_HINTS: Record<SlotKey, string> = {
  inMorning: 'Morning shift start',
  outMorning: 'Morning shift end',
  inAfternoon: 'Afternoon shift start',
  outAfternoon: 'Afternoon shift end',
};

const noop = () => undefined;

/** Mốc hợp lệ từ query `slot` (nút Chấm hộ của ca vắng mở trang này kèm người, ngày và mốc). */
const isSlot = (s: string | null): s is SlotKey => s !== null && s in SLOT_LABELS;

function ProxyForm({ people }: { people: AdminEmployeeOptionDto[] }) {
  const [params] = useSearchParams();
  const [mode, setMode] = useState<Mode>('one');
  const [personnelId, setPersonnelId] = useState(() => params.get('personnelId') ?? '');
  const [slot, setSlot] = useState<SlotKey>(() => {
    const s = params.get('slot');
    return isSlot(s) ? s : 'inMorning';
  });
  const [workDate, setWorkDate] = useState(() => params.get('workDate') ?? todayVn());
  const [time, setTime] = useState(() => formatTime(new Date().toISOString()));
  const [reason, setReason] = useState('');
  const [errors, setErrors] = useState<Errors>({});
  const [busy, setBusy] = useState(false);
  const [confirmBulkOpen, setConfirmBulkOpen] = useState(false);
  const [outcome, setOutcome] = useState<
    { round: number; result: ActionResultDto } | { round: number; error: string } | null
  >(null);
  const [round, setRound] = useState(0);
  const employeeFieldId = useId();

  const employeeTriggerRef = useRef<HTMLButtonElement>(null);
  const reasonRef = useRef<HTMLTextAreaElement>(null);

  const selectedPerson = people.find((p) => p.personnelId === personnelId) ?? null;

  const executeSubmit = () => {
    if (busy) return;
    const next = round + 1;
    setRound(next);
    setOutcome(null);
    setBusy(true);
    api
      .post<ActionResultDto>('/api/actions', {
        verb: 'proxy',
        mode,
        personnelId: mode === 'one' ? personnelId : '',
        slot,
        workDate,
        time,
        reason,
      })
      .then(
        (result) => {
          setOutcome({ round: next, result });
          if (result.kind === 'view') toast.success('Proxy punch recorded.');
          else toast.error(result.text);
        },
        (err: unknown) => {
          const msg = err instanceof Error ? err.message : String(err);
          setOutcome({ round: next, error: msg });
          toast.error(msg);
        },
      )
      .finally(() => setBusy(false));
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    const found: Errors = {};
    if (mode === 'one' && personnelId === '') found.personnelId = 'Select an employee.';
    if (reason.trim() === '') found.reason = 'Reason is required.';
    setErrors(found);
    if (found.personnelId !== undefined) {
      employeeTriggerRef.current?.focus();
      return;
    }
    if (found.reason !== undefined) {
      reasonRef.current?.focus();
      return;
    }
    if (mode === 'all') {
      setConfirmBulkOpen(true);
      return;
    }
    executeSubmit();
  };

  return (
    <div className="grid gap-6 lg:grid-cols-12">
      <Card className="gap-5 py-5 shadow-2xs lg:col-span-7">
        <CardHeader className="px-5">
          <CardTitle className="text-base">Proxy punch details</CardTitle>
          <CardDescription className="text-xs">
            Every proxy punch is logged in the audit trail with its reason and actor account.
          </CardDescription>
        </CardHeader>
        <CardContent className="px-5">
          <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-5">
            <FieldSet>
              <FieldLegend variant="label" className="mb-2 text-sm font-medium text-foreground">
                Scope
              </FieldLegend>
              <RadioGroup
                value={mode}
                onValueChange={(v) => {
                  setMode(v as Mode);
                  setErrors((prev) => ({ ...prev, personnelId: undefined }));
                }}
                aria-label="Scope"
                className="grid gap-2.5 sm:grid-cols-2"
              >
                <ChoiceRow
                  label="1 employee (overwrites existing)"
                  description="Record directly for a specific employee."
                  selected={mode === 'one'}
                >
                  <RadioGroupItem value="one" />
                </ChoiceRow>
                <ChoiceRow
                  label="Company-wide (fills empty only)"
                  description="Bulk fill during widespread incidents."
                  selected={mode === 'all'}
                >
                  <RadioGroupItem value="all" />
                </ChoiceRow>
              </RadioGroup>
            </FieldSet>

            {mode === 'all' && (
              <Alert variant="warning" role="status">
                <AlertTriangleIcon aria-hidden="true" />
                <AlertTitle>Company-wide operation</AlertTitle>
                <AlertDescription>
                  <p>
                    The system will only fill <strong>{SLOT_LABELS[slot]}</strong> on{' '}
                    <span className="tabular-nums">{formatDate(workDate)}</span> for employees who do not have it yet.
                    Existing punches will remain unchanged.
                  </p>
                </AlertDescription>
              </Alert>
            )}

            <FormField label="Employee" required={mode === 'one'} error={errors.personnelId}>
              <Select
                value={mode === 'one' ? personnelId : ''}
                onValueChange={(id) => {
                  setPersonnelId(id);
                  setErrors((prev) => ({ ...prev, personnelId: undefined }));
                }}
                disabled={mode === 'all'}
                {...{ id: employeeFieldId }}
              >
                <SelectTrigger
                  ref={employeeTriggerRef}
                  id={employeeFieldId}
                  aria-invalid={errors.personnelId !== undefined || undefined}
                  aria-describedby={errors.personnelId !== undefined ? `${employeeFieldId}-error` : undefined}
                  className="w-full"
                >
                  <SelectValue
                    placeholder={mode === 'all' ? 'Leave blank for company-wide mode' : 'Select an employee...'}
                  />
                </SelectTrigger>
                <SelectContent>
                  {people.map((person) => (
                    <SelectItem key={person.personnelId} value={person.personnelId}>
                      {person.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </FormField>

            <FieldSet>
              <FieldLegend variant="label" className="mb-2 text-sm font-medium text-foreground">
                Punch slot
              </FieldLegend>
              <RadioGroup
                value={slot}
                onValueChange={(v) => setSlot(v as SlotKey)}
                aria-label="Punch slot"
                className="grid grid-cols-2 gap-2.5"
              >
                {(Object.entries(SLOT_LABELS) as [SlotKey, string][]).map(([value, title]) => (
                  <ChoiceRow
                    key={value}
                    label={title}
                    description={SLOT_HINTS[value]}
                    selected={slot === value}
                    className="p-3"
                  >
                    <RadioGroupItem value={value} />
                  </ChoiceRow>
                ))}
              </RadioGroup>
            </FieldSet>

            <div className="grid gap-4 sm:grid-cols-2">
              <FormField label="Date" required>
                <DatePicker
                  name="workDate"
                  value={workDate}
                  onChange={setWorkDate}
                  placeholder="Select a date"
                />
              </FormField>
              <FormField label="Time" required>
                <Input
                  type="time"
                  name="time"
                  required
                  value={time}
                  onChange={(e) => setTime(e.target.value)}
                  className="tabular-nums"
                />
              </FormField>
            </div>

            <FormField
              label="Reason (required)"
              required
              counter={`${reason.length}/500`}
              error={errors.reason}
            >
              <Textarea
                ref={reasonRef}
                name="reason"
                maxLength={500}
                rows={3}
                placeholder="E.g. Office network outage, power failure..."
                value={reason}
                onChange={(e) => {
                  setReason(e.target.value);
                  setErrors((prev) => ({ ...prev, reason: undefined }));
                }}
              />
            </FormField>

            <div className="flex justify-end pt-1">
              <Button type="submit" size="lg" loading={busy} className="w-full sm:w-auto">
                <UserCheckIcon aria-hidden="true" />
                Record proxy punch
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      <div className="flex flex-col gap-4 lg:col-span-5">
        <Card className="gap-4 py-5 shadow-2xs lg:sticky lg:top-20">
          <CardHeader className="px-5">
            <div className="flex items-center justify-between gap-2">
              <CardTitle className="flex items-center gap-2 text-sm font-semibold">
                <ShieldCheckIcon className="size-4 text-primary-ink" aria-hidden="true" />
                Action summary
              </CardTitle>
              <Badge variant={mode === 'all' ? 'warning' : 'primary'}>
                {mode === 'all' ? 'Company-wide' : 'Individual'}
              </Badge>
            </div>
            <CardDescription className="text-xs">Review before writing to the timesheet</CardDescription>
          </CardHeader>
          <Separator />
          <CardContent className="px-5">
            <dl className="flex flex-col gap-3 text-sm">
              <div className="flex items-start justify-between gap-3">
                <dt className="flex items-center gap-1.5 text-muted-foreground">
                  {mode === 'all' ? (
                    <Building2Icon className="size-3.5 shrink-0" aria-hidden="true" />
                  ) : (
                    <UsersIcon className="size-3.5 shrink-0" aria-hidden="true" />
                  )}
                  Target
                </dt>
                <dd className="text-right font-medium text-foreground">
                  {mode === 'all' ? `All (${people.length} employees)` : selectedPerson?.label ?? 'Not selected'}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-3">
                <dt className="text-muted-foreground">Punch slot</dt>
                <dd>
                  <Badge variant="outline">{SLOT_LABELS[slot]}</Badge>
                </dd>
              </div>
              <div className="flex items-center justify-between gap-3">
                <dt className="text-muted-foreground">Timestamp</dt>
                <dd className="font-semibold text-foreground tabular-nums">
                  {time || '—'} · {formatDate(workDate)}
                </dd>
              </div>
              <div className="flex items-start justify-between gap-3">
                <dt className="text-muted-foreground">Write rule</dt>
                <dd className="text-right text-xs font-medium text-muted-foreground">
                  {mode === 'all' ? 'Fills empty punches only' : 'Overwrites existing punch'}
                </dd>
              </div>
            </dl>
          </CardContent>
        </Card>

        {outcome !== null && 'error' in outcome && (
          <Alert variant="destructive">
            <AlertTriangleIcon aria-hidden="true" />
            <AlertDescription>
              <p>{outcome.error}</p>
            </AlertDescription>
          </Alert>
        )}
        {outcome !== null && 'result' in outcome && outcome.result.kind === 'message' && (
          <Alert variant="destructive">
            <AlertTriangleIcon aria-hidden="true" />
            <AlertDescription>
              <p>{outcome.result.text}</p>
            </AlertDescription>
          </Alert>
        )}
        {outcome !== null && 'result' in outcome && outcome.result.kind === 'view' && (
          <ViewCard key={outcome.round} view={outcome.result.view} returnTo="/admin/cham-ho" onResult={noop} />
        )}
      </div>

      <AlertDialog open={confirmBulkOpen} onOpenChange={setConfirmBulkOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Confirm company-wide proxy punch?</AlertDialogTitle>
            <AlertDialogDescription>
              The system will record <strong>{SLOT_LABELS[slot]}</strong> at{' '}
              <strong className="tabular-nums">{time}</strong> on{' '}
              <strong className="tabular-nums">{formatDate(workDate)}</strong> for all employees missing this punch.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                setConfirmBulkOpen(false);
                executeSubmit();
              }}
            >
              Confirm proxy punch
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

/** `/admin/cham-ho`: chỉ Admin; server trả 403 cho người khác. Kết quả hiện ngay trên trang, không tải lại. */
export function AdminProxyPage() {
  const { state, retry } = useApi<AdminEmployeeOptionDto[]>('/api/admin/employees');
  if (state.status === 'error' && state.error instanceof ApiHttpError && state.error.status === 403) {
    return <Forbidden message={state.error.message} />;
  }
  return (
    <section>
      <PageHeader
        title="Proxy punch"
        badge={<Badge variant="primary">HR Admin</Badge>}
        description="Record or backfill attendance punches on behalf of an employee or the entire company"
      />
      {state.status === 'loading' && <LoadingState variant="form" />}
      {state.status === 'error' && <ErrorState onRetry={retry}>{state.error.message}</ErrorState>}
      {state.status === 'ready' && <ProxyForm people={state.data} />}
    </section>
  );
}
