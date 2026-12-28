import type { CSSProperties } from 'react';
import CircleCheckIcon from '~icons/solar/check-circle-linear';
import InfoIcon from '~icons/solar/info-circle-linear';
import Loader2Icon from '~icons/solar/loader-linear';
import OctagonXIcon from '~icons/solar/close-circle-linear';
import TriangleAlertIcon from '~icons/solar/danger-triangle-linear';
import { Toaster as Sonner, type ToasterProps } from 'sonner';

import { useColorScheme } from '@/lib/theme';

const Toaster = ({ ...props }: ToasterProps) => {
  const { resolved } = useColorScheme();

  return (
    <Sonner
      theme={resolved}
      position="bottom-right"
      // Dưới md có nav đáy: toast đứng trên nav, không che nó.
      className="toaster group max-md:bottom-[calc(4.5rem+env(safe-area-inset-bottom))]!"
      icons={{
        success: <CircleCheckIcon className="size-4 text-success" />,
        info: <InfoIcon className="size-4 text-info" />,
        warning: <TriangleAlertIcon className="size-4 text-warning" />,
        error: <OctagonXIcon className="size-4 text-destructive" />,
        loading: <Loader2Icon className="size-4 animate-spin text-muted-foreground" />,
      }}
      style={
        {
          '--normal-bg': 'var(--popover)',
          '--normal-text': 'var(--popover-foreground)',
          '--normal-border': 'var(--border)',
          '--border-radius': 'var(--radius)',
        } as CSSProperties
      }
      {...props}
    />
  );
};

export { Toaster };
