import { useCallback, useEffect, useState } from 'react';

export type ColorSchemePreference = 'system' | 'light' | 'dark';
export type ResolvedColorScheme = 'light' | 'dark';

/** Ba lựa chọn theme, dùng chung cho menu tài khoản và trang Settings; System ghi kèm theme hệ điều hành đang dùng. */
export function colorSchemeOptions(systemScheme: ResolvedColorScheme): { value: ColorSchemePreference; label: string }[] {
  return [
    { value: 'system', label: `System (${systemScheme === 'dark' ? 'Dark' : 'Light'})` },
    { value: 'light', label: 'Light' },
    { value: 'dark', label: 'Dark' },
  ];
}

const STORAGE_KEY = 'color-scheme';
const CHANGE_EVENT = 'hr-color-scheme-change';

function readStoredPreference(): ColorSchemePreference {
  try {
    const value = window.localStorage.getItem(STORAGE_KEY);
    if (value === 'light' || value === 'dark') return value;
  } catch {
    // Ignore storage access failures (e.g. restricted privacy mode).
  }
  return 'system';
}

function getSystemScheme(): ResolvedColorScheme {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return 'light';
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function applyMetaColorScheme(pref: ColorSchemePreference): void {
  if (typeof document === 'undefined') return;
  let meta = document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]');
  if (meta === null) {
    meta = document.createElement('meta');
    meta.name = 'color-scheme';
    document.head.append(meta);
  }
  meta.content = pref === 'system' ? 'light dark' : pref;
  // Màu thanh trình duyệt: chọn tay Light/Dark thì ép đúng thẻ theme-color, System thì trả về media query.
  for (const theme of document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"][data-scheme]')) {
    const scheme = theme.dataset.scheme;
    theme.media = pref === 'system' ? `(prefers-color-scheme: ${scheme})` : pref === scheme ? 'all' : 'not all';
  }
}

export function useColorScheme(): {
  preference: ColorSchemePreference;
  resolved: ResolvedColorScheme;
  systemScheme: ResolvedColorScheme;
  setPreference: (next: ColorSchemePreference) => void;
} {
  const [preference, setPreferenceState] = useState<ColorSchemePreference>(() => readStoredPreference());
  const [systemScheme, setSystemScheme] = useState<ResolvedColorScheme>(() => getSystemScheme());

  useEffect(() => {
    applyMetaColorScheme(preference);
  }, [preference]);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mql = window.matchMedia('(prefers-color-scheme: dark)');
    const onSystemChange = (e: MediaQueryListEvent) => setSystemScheme(e.matches ? 'dark' : 'light');
    mql.addEventListener('change', onSystemChange);
    return () => mql.removeEventListener('change', onSystemChange);
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const sync = () => {
      const next = readStoredPreference();
      setPreferenceState(next);
      applyMetaColorScheme(next);
    };
    const onStorage = (e: StorageEvent) => {
      if (e.key === null || e.key === STORAGE_KEY) sync();
    };
    window.addEventListener('storage', onStorage);
    window.addEventListener(CHANGE_EVENT, sync);
    return () => {
      window.removeEventListener('storage', onStorage);
      window.removeEventListener(CHANGE_EVENT, sync);
    };
  }, []);

  const setPreference = useCallback((next: ColorSchemePreference) => {
    setPreferenceState(next);
    applyMetaColorScheme(next);
    try {
      if (next === 'system') window.localStorage.removeItem(STORAGE_KEY);
      else window.localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // Theme still applies to current session even if storage is unavailable.
    }
    window.dispatchEvent(new Event(CHANGE_EVENT));
  }, []);

  const resolved: ResolvedColorScheme = preference === 'system' ? systemScheme : preference;
  return { preference, resolved, systemScheme, setPreference };
}
