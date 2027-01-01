import { cloneElement, useId, type ReactElement, type ReactNode } from 'react';

import { Field, FieldDescription, FieldError, FieldLabel } from '@/components/ui/field';
import { cn } from '@/lib/utils';

type ControlProps = { id?: string; 'aria-describedby'?: string; 'aria-invalid'?: boolean; 'aria-required'?: boolean };

export interface FormFieldProps {
  label: string;
  /** Dấu `*` đỏ sau nhãn, kèm `aria-required` trên control để trình đọc màn hình cũng báo. */
  required?: boolean;
  /** Gợi ý ngắn dưới ô nhập. */
  hint?: ReactNode;
  /** Bộ đếm ký tự hoặc phụ chú đặt cùng dòng với nhãn (VD `12/500`). */
  counter?: ReactNode;
  /** Lỗi kiểm tra hợp lệ: tự nối `aria-invalid` và `aria-describedby`. */
  error?: ReactNode;
  /** Đúng một control (`Input`, `Textarea`, `SelectTrigger`, ...). */
  children: ReactElement<ControlProps>;
  className?: string;
}

/** Wrapper chuẩn hóa nhãn + ô nhập + gợi ý + thông báo lỗi và liên kết ARIA tự động. */
export function FormField({ label, required = false, hint, counter, error, children, className }: FormFieldProps) {
  const generatedId = useId();
  const id = children.props.id ?? generatedId;
  const hasHint = hint !== undefined && hint !== null && hint !== false && hint !== '';
  const hasError = error !== undefined && error !== null && error !== false && error !== '';
  const describedBy = [children.props['aria-describedby'], hasHint ? `${id}-hint` : '', hasError ? `${id}-error` : '']
    .filter(Boolean)
    .join(' ');

  return (
    // Field của shadcn tô đỏ cả khối khi lỗi, kể cả giá trị trong ô; DESIGN.md chỉ đổi viền và thêm dòng lỗi.
    <Field className={cn('gap-1.5 data-[invalid=true]:text-inherit', className)} data-invalid={hasError || undefined}>
      <div className="flex items-center justify-between gap-2">
        <FieldLabel
          htmlFor={id}
          className={cn(
            // gap-0: dấu * (::after) là một phần tử flex, gap-2 của FieldLabel đẩy nó xa nhãn.
            'gap-0 text-sm font-medium text-foreground',
            required && "after:ml-0.5 after:text-destructive-soft-foreground after:content-['*']",
          )}
        >
          {label}
        </FieldLabel>
        {counter !== undefined && <span className="text-xs text-muted-foreground tabular-nums">{counter}</span>}
      </div>
      {cloneElement(children, {
        id,
        'aria-describedby': describedBy || undefined,
        'aria-invalid': hasError ? true : children.props['aria-invalid'],
        'aria-required': required || children.props['aria-required'],
      })}
      {hasHint && (
        <FieldDescription id={`${id}-hint`} className="text-xs text-muted-foreground">
          {hint}
        </FieldDescription>
      )}
      {hasError && (
        // Alarm Red đặc chỉ đạt 4.2:1 trên Raised Panel ở theme tối; chữ đỏ mềm đạt AA ở cả hai theme.
        <FieldError id={`${id}-error`} className="text-xs font-medium text-destructive-soft-foreground">
          {error}
        </FieldError>
      )}
    </Field>
  );
}

export interface ChoiceRowProps {
  label: ReactNode;
  description?: ReactNode;
  selected?: boolean;
  className?: string;
  children: ReactNode;
}

/**
 * Thẻ lựa chọn radio/checkbox chuẩn Enterprise: toàn bộ vùng thẻ có thể chạm/bấm (`min-h-11`),
 * hiển thị rõ trạng thái đang chọn bằng viền và nền mềm.
 */
export function ChoiceRow({ label, description, selected = false, className, children }: ChoiceRowProps) {
  return (
    <label
      className={cn(
        'flex min-h-11 cursor-pointer items-start gap-3 rounded-md border p-3.5 text-sm transition-colors hover:bg-accent/60 has-data-[state=checked]:border-primary-edge has-data-[state=checked]:bg-primary-soft/50 has-data-[state=checked]:ring-1 has-data-[state=checked]:ring-primary-edge/30 has-focus-visible:ring-2 has-focus-visible:ring-ring',
        selected && 'border-primary-edge bg-primary-soft/50 ring-1 ring-primary-edge/30',
        className,
      )}
    >
      <span className="mt-0.5 flex shrink-0">{children}</span>
      <span className="flex min-w-0 flex-col gap-0.5">
        <span className="font-medium leading-5 text-foreground">{label}</span>
        {description !== undefined && <span className="text-xs leading-relaxed text-muted-foreground">{description}</span>}
      </span>
    </label>
  );
}
