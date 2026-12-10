import { fireEvent, render, screen, within } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import { DataTable } from './data-table';
import { EmptyState, ErrorState, LoadingState } from './states';

test('ErrorState là alert và Thử lại gọi onRetry', () => {
  const onRetry = vi.fn();
  render(<ErrorState onRetry={onRetry}>Máy chủ không trả lời.</ErrorState>);
  const alert = screen.getByRole('alert');
  expect(alert).toHaveTextContent('Unable to load data');
  expect(alert).toHaveTextContent('Máy chủ không trả lời.');
  fireEvent.click(within(alert).getByRole('button', { name: 'Retry' }));
  expect(onRetry).toHaveBeenCalledTimes(1);
});

test('ErrorState không có onRetry thì không có nút', () => {
  render(<ErrorState title="Không có quyền">Liên hệ HR.</ErrorState>);
  expect(screen.queryByRole('button')).not.toBeInTheDocument();
});

test('EmptyState hiện tiêu đề, mô tả và hành động', () => {
  render(
    <EmptyState title="Không có đơn chờ bạn duyệt" action={<a href="/">Về trang Hôm nay</a>}>
      Đơn mới sẽ hiện ở đây.
    </EmptyState>,
  );
  expect(screen.getByText('Không có đơn chờ bạn duyệt')).toBeInTheDocument();
  expect(screen.getByText('Đơn mới sẽ hiện ở đây.')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Về trang Hôm nay' })).toBeInTheDocument();
});

test('LoadingState là status đọc "Loading"', () => {
  render(<LoadingState variant="text" />);
  expect(screen.getByRole('status')).toHaveTextContent('Loading');
});

test('DataTable: vùng cuộn có tên, tiêu đề cột và ô có nhãn cột', () => {
  render(
    <DataTable
      caption="Đơn chờ duyệt"
      stack
      columns={['Người nộp', 'Ca', '']}
      rows={[['Nguyễn Văn A', 'MORNING', <a href="/duyet/1">Xem</a>]]}
    />,
  );
  expect(screen.getByRole('region', { name: 'Đơn chờ duyệt' })).toHaveAttribute('tabindex', '0');
  expect(screen.getByRole('columnheader', { name: 'Người nộp' })).toBeInTheDocument();
  expect(screen.getByRole('columnheader', { name: 'Actions' })).toBeInTheDocument();
  expect(screen.getByRole('cell', { name: 'MORNING' })).toHaveAttribute('data-label', 'Ca');
  expect(screen.getByRole('link', { name: 'Xem' })).toHaveAttribute('href', '/duyet/1');
});

test('DataTable rowHeader: ô đầu là tiêu đề dòng', () => {
  render(<DataTable caption="Chỉ số" rowHeader columns={['Chỉ số', 'Giá trị']} rows={[['Attendance', '96,4%']]} />);
  expect(screen.getByRole('rowheader', { name: 'Attendance' })).toBeInTheDocument();
  expect(screen.getByRole('cell', { name: '96,4%' })).toBeInTheDocument();
});
