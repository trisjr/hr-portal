import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { Slot } from 'radix-ui';

import { cn } from '@/lib/utils';

const badgeVariants = cva(
  'label-caps inline-flex w-fit shrink-0 items-center justify-center gap-1 overflow-hidden rounded-sm border px-2 py-0.5 whitespace-nowrap tabular-nums transition-colors focus-visible:ring-2 focus-visible:ring-ring [&>svg]:pointer-events-none [&>svg]:size-3',
  {
    variants: {
      variant: {
        default: 'border-transparent bg-primary text-primary-foreground',
        primary: 'border-primary-border bg-primary-soft text-primary-soft-foreground',
        secondary: 'border-transparent bg-secondary text-secondary-foreground',
        outline: 'border-border bg-card text-foreground',
        success: 'border-success-border bg-success-soft text-success-soft-foreground',
        warning: 'border-warning-border bg-warning-soft text-warning-soft-foreground',
        info: 'border-info-border bg-info-soft text-info-soft-foreground',
        destructive: 'border-destructive-border bg-destructive-soft text-destructive-soft-foreground',
        'destructive-solid': 'border-transparent bg-destructive text-destructive-foreground',
        // Trạng thái bình thường trong bảng dày (On time): chữ Secondary Gray, không nền; giữ chiều cao badge, bỏ lề ngang để
        // chữ thẳng mép với tiêu đề cột và mép các badge khác.
        quiet: 'border-transparent px-0 text-subtle-foreground',
      },
    },
    defaultVariants: {
      variant: 'secondary',
    },
  },
);

function Badge({
  className,
  variant = 'secondary',
  asChild = false,
  ...props
}: React.ComponentProps<'span'> & VariantProps<typeof badgeVariants> & { asChild?: boolean }) {
  const Comp = asChild ? Slot.Root : 'span';

  return <Comp data-slot="badge" data-variant={variant} className={cn(badgeVariants({ variant }), className)} {...props} />;
}

export { Badge, badgeVariants };
