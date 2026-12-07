import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach } from 'vitest';
import { FakeEventSource } from './test-event-source';

afterEach(() => {
  cleanup();
  FakeEventSource.instances.length = 0;
});

// jsdom không có EventSource; gán thẳng (không `vi.stubGlobal`) để `vi.unstubAllGlobals()` của test không gỡ mất.
globalThis.EventSource = FakeEventSource as unknown as typeof EventSource;

// jsdom không có ResizeObserver; Radix (RadioGroup, Select, Sidebar...) cần tới nó.
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

// jsdom không có matchMedia; shadcn useIsMobile và useColorScheme dùng tới nó.
if (typeof window !== 'undefined' && typeof window.matchMedia !== 'function') {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    value: (query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: () => undefined,
      removeListener: () => undefined,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
      dispatchEvent: () => false,
    }),
  });
}

// Radix Select/Popover gọi scrollIntoView / hasPointerCapture trong jsdom.
if (typeof Element !== 'undefined') {
  if (!('scrollIntoView' in Element.prototype)) {
    Object.defineProperty(Element.prototype, 'scrollIntoView', { value: () => undefined, writable: true });
  }
  if (!('hasPointerCapture' in Element.prototype)) {
    Object.defineProperty(Element.prototype, 'hasPointerCapture', { value: () => false, writable: true });
  }
  if (!('releasePointerCapture' in Element.prototype)) {
    Object.defineProperty(Element.prototype, 'releasePointerCapture', { value: () => undefined, writable: true });
  }
}
