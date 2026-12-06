import { fireEvent, render, screen } from '@testing-library/react';
import { expect, test } from 'vitest';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Input } from '@/components/ui/input';
import { ChoiceRow, FormField } from './FormField';

test('FormField gắn nhãn, gợi ý và lỗi vào ô nhập', () => {
  render(
    <FormField label="Lý do" hint="Tối đa 500 ký tự" error="Bắt buộc">
      <Input />
    </FormField>,
  );
  const input = screen.getByLabelText('Lý do');
  expect(input).toHaveAttribute('aria-invalid', 'true');
  expect(input).toHaveAccessibleDescription('Tối đa 500 ký tự Bắt buộc');
  expect(screen.getByRole('alert')).toHaveTextContent('Bắt buộc');
});

test('FormField required: dấu * trên nhãn và aria-required trên ô nhập', () => {
  render(
    <FormField label="Mã" required>
      <Input />
    </FormField>,
  );
  expect(screen.getByLabelText('Mã')).toHaveAttribute('aria-required', 'true');
});

test('FormField không lỗi thì không đánh dấu invalid và không có alert', () => {
  render(
    <FormField label="Tháng">
      <Input />
    </FormField>,
  );
  expect(screen.getByLabelText('Tháng')).not.toHaveAttribute('aria-invalid');
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
});

test('FormField giữ id và aria-describedby do ô nhập tự đặt', () => {
  render(
    <>
      <p id="extra">Ghi chú ngoài</p>
      <FormField label="Mã" hint="Gợi ý">
        <Input id="ma" aria-describedby="extra" />
      </FormField>
    </>,
  );
  const input = screen.getByLabelText('Mã');
  expect(input).toHaveAttribute('id', 'ma');
  expect(input).toHaveAccessibleDescription('Ghi chú ngoài Gợi ý');
});

test('ChoiceRow: bấm nhãn chọn radio', () => {
  render(
    <RadioGroup aria-label="Phạm vi" defaultValue="one">
      <ChoiceRow label="1 nhân viên">
        <RadioGroupItem value="one" />
      </ChoiceRow>
      <ChoiceRow label="Toàn công ty">
        <RadioGroupItem value="all" />
      </ChoiceRow>
    </RadioGroup>,
  );
  expect(screen.getByRole('radio', { name: '1 nhân viên' })).toBeChecked();
  fireEvent.click(screen.getByText('Toàn công ty'));
  expect(screen.getByRole('radio', { name: 'Toàn công ty' })).toBeChecked();
});
