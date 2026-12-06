import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { useColorScheme } from './theme';

const media = (scheme: string) =>
  document.querySelector<HTMLMetaElement>(`meta[name="theme-color"][data-scheme="${scheme}"]`)?.media;

describe('useColorScheme', () => {
  beforeEach(() => {
    document.head.innerHTML = `
      <meta name="theme-color" content="#f5f9fc" media="(prefers-color-scheme: light)" data-scheme="light" />
      <meta name="theme-color" content="#010b14" media="(prefers-color-scheme: dark)" data-scheme="dark" />`;
    window.localStorage.clear();
  });
  afterEach(() => {
    document.head.innerHTML = '';
    window.localStorage.clear();
  });

  it('chọn tay Dark/Light thì ép thẻ theme-color tương ứng, System thì trả về media query', () => {
    const { result } = renderHook(() => useColorScheme());

    act(() => result.current.setPreference('dark'));
    expect(media('dark')).toBe('all');
    expect(media('light')).toBe('not all');

    act(() => result.current.setPreference('light'));
    expect(media('light')).toBe('all');
    expect(media('dark')).toBe('not all');

    act(() => result.current.setPreference('system'));
    expect(media('light')).toBe('(prefers-color-scheme: light)');
    expect(media('dark')).toBe('(prefers-color-scheme: dark)');
  });

  it('lựa chọn đã lưu được áp lên theme-color ngay khi mount', () => {
    window.localStorage.setItem('color-scheme', 'dark');
    renderHook(() => useColorScheme());
    expect(media('dark')).toBe('all');
    expect(media('light')).toBe('not all');
  });
});
