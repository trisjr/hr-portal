import type { OverviewPersonDto } from '@hr-portal/contract';

import { EmptyLine, LedgerBlock } from './Block';

const HEADING = 'No logwork yet';

/**
 * Khối "No logwork yet" (chỉ Head, server gửi từ 15:00): thành viên phải logwork mà chưa có dòng nào hôm nay, để Head
 * nhắc trước khi thành ngày thiếu logwork. Danh sách rỗng là một dòng chữ. Chỉ đọc.
 */
export function NoLogworkBlock({ people }: { people: OverviewPersonDto[] }) {
  return (
    <LedgerBlock id="overview-no-logwork" heading={HEADING}>
      {people.length === 0 ? (
        <EmptyLine>Everyone has logged work today</EmptyLine>
      ) : (
        <ul aria-label={HEADING} className="grid gap-x-4 gap-y-1.5 text-sm leading-normal @lg:grid-cols-2 @3xl:grid-cols-3">
          {people.map((p) => (
            <li key={p.personnelId} className="min-w-0">
              {p.fullName}
            </li>
          ))}
        </ul>
      )}
    </LedgerBlock>
  );
}
