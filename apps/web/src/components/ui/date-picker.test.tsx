import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, expect, test, vi } from 'vitest';

import { DatePicker } from './date-picker';

afterEach(() => vi.useRealTimers());

function Controlled({
  initial = '',
  clearable = false,
  captionLayout = 'label',
}: {
  initial?: string;
  clearable?: boolean;
  captionLayout?: 'label' | 'dropdown';
}) {
  const [value, setValue] = useState(initial);
  return (
    <div>
      <label htmlFor="dp">Date</label>
      <DatePicker
        id="dp"
        value={value}
        onChange={setValue}
        placeholder="Select a date"
        clearable={clearable}
        captionLayout={captionLayout}
      />
      <output data-testid="value">{value}</output>
    </div>
  );
}

test('hiện placeholder khi rỗng và format DD/MM/YYYY khi có ngày', () => {
  const { rerender } = render(<DatePicker aria-label="Date" value="" onChange={() => undefined} placeholder="Select a date" />);
  expect(screen.getByRole('button', { name: 'Date' })).toHaveTextContent('Select a date');
  rerender(<DatePicker aria-label="Date" value="2026-12-07" onChange={() => undefined} placeholder="Select a date" />);
  expect(screen.getByRole('button', { name: 'Date' })).toHaveTextContent('07/12/2026');
});

test('chọn ngày trong lịch gọi onChange với YYYY-MM-DD và đóng popover', () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-06T05:00:00.000Z'));
  const onChange = vi.fn();
  render(<DatePicker aria-label="Date" value="" onChange={onChange} />);

  fireEvent.click(screen.getByRole('button', { name: 'Date' }));
  fireEvent.click(screen.getByRole('button', { name: /December 15th, 2026/ }));

  expect(onChange).toHaveBeenCalledWith('2026-12-15');
  expect(screen.queryByRole('grid')).not.toBeInTheDocument();
});

test('max khóa các ngày sau max và không lật sang tháng của ngày bị khóa', () => {
  render(<DatePicker aria-label="Date" value="2026-12-07" max="2026-12-08" onChange={() => undefined} />);
  fireEvent.click(screen.getByRole('button', { name: 'Date' }));
  expect(screen.getByRole('button', { name: /December 9th, 2026/ })).toBeDisabled();
  expect(screen.getByRole('button', { name: /December 8th, 2026/ })).toBeEnabled();
  expect(screen.getByRole('button', { name: /next month/i })).toHaveAttribute('aria-disabled', 'true');
});

test('clearable xóa giá trị về rỗng và đóng popover', () => {
  render(<Controlled initial="2026-12-07" clearable />);
  fireEvent.click(screen.getByLabelText('Date'));
  fireEvent.click(screen.getByRole('button', { name: 'Clear date' }));
  expect(screen.getByTestId('value')).toHaveTextContent('');
  expect(screen.getByLabelText('Date')).toHaveTextContent('Select a date');
  expect(screen.queryByRole('grid')).not.toBeInTheDocument();
});

test('captionLayout="dropdown" dùng shadcn Select thay vì thẻ <select> mặc định', () => {
  render(<Controlled initial="2026-12-07" captionLayout="dropdown" />);
  fireEvent.click(screen.getByLabelText('Date'));
  expect(document.querySelectorAll('select')).toHaveLength(0);
  expect(screen.getByRole('combobox', { name: /Month/i })).toBeInTheDocument();
  expect(screen.getByRole('combobox', { name: /Year/i })).toBeInTheDocument();
});
