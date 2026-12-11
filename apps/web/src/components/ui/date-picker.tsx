import CalendarIcon from '~icons/solar/calendar-linear';
import XIcon from '~icons/solar/close-linear';
import { useState } from 'react';

import { Button } from '@/components/ui/button';
import { Calendar } from '@/components/ui/calendar';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { formatDate, todayVn } from '@/lib/format';
import { cn } from '@/lib/utils';

export interface DatePickerProps {
  id?: string;
  name?: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  clearable?: boolean;
  disabled?: boolean;
  className?: string;
  align?: 'start' | 'center' | 'end';
  captionLayout?: 'label' | 'dropdown';
  'aria-label'?: string;
  'aria-describedby'?: string;
  'aria-invalid'?: boolean;
  /** Ngày muộn nhất chọn được (`YYYY-MM-DD`): các ngày sau đó bị khóa và lịch không lật qua tháng của nó. */
  max?: string;
}

/** Chuyển `YYYY-MM-DD` thành `Date` theo lịch cục bộ để không bị lệch múi giờ. */
function parseIsoDate(value: string): Date | undefined {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (m === null) return undefined;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const date = new Date(year, month - 1, day);
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) return undefined;
  return date;
}

/** Định dạng `Date` cục bộ thành `YYYY-MM-DD` (tránh `toISOString` vì lệch ngày ở UTC+7). */
function formatIsoDate(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function DatePicker({
  id,
  name,
  value,
  onChange,
  placeholder = 'Pick a date',
  clearable = false,
  disabled = false,
  className,
  align = 'start',
  captionLayout = 'label',
  'aria-label': ariaLabel,
  'aria-describedby': ariaDescribedBy,
  'aria-invalid': ariaInvalid,
  max,
}: DatePickerProps) {
  const selected = parseIsoDate(value);
  const maxDate = max !== undefined ? parseIsoDate(max) : undefined;
  const [open, setOpen] = useState(false);
  const [month, setMonth] = useState<Date>(() => selected ?? parseIsoDate(todayVn()) ?? new Date());

  const currentYear = new Date().getFullYear();
  const minYear = selected !== undefined ? Math.min(2015, selected.getFullYear()) : 2015;
  const maxYear = selected !== undefined ? Math.max(currentYear + 5, selected.getFullYear()) : currentYear + 5;

  return (
    <>
      {name !== undefined && <input type="hidden" name={name} value={value} />}
      <Popover
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          if (next) {
            setMonth(selected ?? parseIsoDate(todayVn()) ?? new Date());
          }
        }}
      >
        <PopoverTrigger asChild>
          <button
            id={id}
            type="button"
            disabled={disabled}
            aria-label={ariaLabel}
            aria-describedby={ariaDescribedBy}
            aria-invalid={ariaInvalid}
            data-slot="date-picker-trigger"
            className={cn(
              'flex h-11 w-full cursor-pointer items-center justify-start gap-2 rounded-md border border-input bg-card px-3 py-2 text-left text-base whitespace-nowrap transition-[color,box-shadow] outline-none hover:bg-accent focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/30 disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-destructive/20 md:h-9 md:text-sm dark:aria-invalid:ring-destructive/40',
              className,
            )}
          >
            <CalendarIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            {selected !== undefined ? (
              <span className="truncate font-mono text-foreground tabular-nums">{formatDate(value)}</span>
            ) : (
              <span className="truncate text-muted-foreground">{placeholder}</span>
            )}
          </button>
        </PopoverTrigger>
        <PopoverContent align={align} className="w-auto p-0 shadow-none">
          <Calendar
            mode="single"
            selected={selected}
            month={month}
            onMonthChange={setMonth}
            captionLayout={captionLayout}
            startMonth={captionLayout === 'dropdown' ? new Date(minYear, 0) : undefined}
            endMonth={maxDate ?? (captionLayout === 'dropdown' ? new Date(maxYear, 11) : undefined)}
            disabled={maxDate !== undefined ? { after: maxDate } : undefined}
            onSelect={(next) => {
              if (next !== undefined) {
                onChange(formatIsoDate(next));
                setOpen(false);
              }
            }}
          />
          {clearable && value !== '' && (
            <div className="border-t p-1.5">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="w-full text-muted-foreground hover:text-foreground"
                onClick={() => {
                  onChange('');
                  setOpen(false);
                }}
              >
                <XIcon className="size-3.5" aria-hidden="true" />
                Clear date
              </Button>
            </div>
          )}
        </PopoverContent>
      </Popover>
    </>
  );
}
