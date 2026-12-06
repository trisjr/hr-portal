import * as React from 'react';
import { Switch as SwitchPrimitive } from 'radix-ui';

import { cn } from '@/lib/utils';

/**
 * Công tắc bật/tắt, cùng ngôn ngữ với Checkbox: góc gần vuông, viền Instrument Edge khi tắt, nền Signal Amber viền
 * Amber Edge khi bật (DESIGN.md "Form field"). Bị khóa thì không còn amber (amber chỉ cho thứ mời bấm): nền
 * Raised Panel, núm Muted Gray, vẫn giữ vị trí bật/tắt để đọc được trạng thái.
 */
function Switch({ className, ...props }: React.ComponentProps<typeof SwitchPrimitive.Root>) {
  return (
    <SwitchPrimitive.Root
      data-slot="switch"
      className={cn(
        'peer inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-sm border border-input bg-card p-0.5 transition-colors duration-150 ease-out outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:cursor-not-allowed data-[state=checked]:border-primary-edge data-[state=checked]:bg-primary data-disabled:border-input data-disabled:bg-muted data-disabled:data-[state=checked]:border-input data-disabled:data-[state=checked]:bg-muted',
        className,
      )}
      {...props}
    >
      <SwitchPrimitive.Thumb
        data-slot="switch-thumb"
        className="pointer-events-none block size-3.5 rounded-[2px] bg-muted-foreground transition-transform duration-150 ease-out data-[state=checked]:translate-x-4 data-[state=checked]:bg-primary-foreground data-disabled:data-[state=checked]:bg-muted-foreground"
      />
    </SwitchPrimitive.Root>
  );
}

export { Switch };
