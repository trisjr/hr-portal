import type { ReactNode } from 'react';

/** Nút lọc dạng bật/tắt (`aria-pressed`): đang chọn thì viền Amber Edge, nền amber mềm như `ChoiceRow`. */
export function FilterChip({ pressed, onClick, children }: { pressed: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      onClick={onClick}
      className="inline-flex h-10 shrink-0 cursor-pointer items-center gap-2 rounded-md border border-input bg-card px-3 text-sm font-medium whitespace-nowrap text-foreground transition-colors duration-150 ease-out not-aria-pressed:hover:bg-accent aria-pressed:border-primary-edge aria-pressed:bg-primary-soft aria-pressed:text-primary-soft-foreground md:h-8 md:px-2.5 md:text-[13px]"
    >
      {children}
    </button>
  );
}

/** Số đếm mono trong nút lọc: `(3)`. */
export const chipCount = (n: number) => <span className="font-mono text-xs tabular-nums">({n})</span>;
