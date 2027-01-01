import type { OverviewUnitComparisonDto, OverviewUnitRateDto } from '@hr-portal/contract';

import { RankBar } from '@/components/charts';
import { Block } from './Block';

/** Một tỷ lệ: thanh 0..1 và chữ server đã định dạng (`—` khi Unit không có ca để tính, không phải 0%). */
function Rate({ rate }: { rate: OverviewUnitRateDto }) {
  return (
    <td className="py-2.5 pl-4">
      <div className="flex items-center gap-2.5">
        <RankBar value={rate.value ?? 0} max={1} tone="neutral" className="flex-1" />
        <span className="w-13 shrink-0 text-right font-mono tabular-nums">{rate.display}</span>
      </div>
    </td>
  );
}

/**
 * Khối "Unit comparison" (Admin, CEO, owner): Attendance và On-time từng Unit từ Thứ 2 tới hôm nay, theo thứ tự xếp
 * hạng server gửi. Không tô tốt/xấu vì chưa có mục tiêu; thanh màu trung tính để con số dẫn mắt.
 */
export function UnitComparisonBlock({ block }: { block: OverviewUnitComparisonDto }) {
  return (
    <Block id="overview-unit-comparison" heading="Unit comparison" aside="This week so far">
      <table className="w-full table-fixed text-sm">
        <thead>
          <tr className="border-b text-left text-[13px] text-subtle-foreground">
            <th scope="col" className="w-24 pb-2 font-normal @lg:w-[28%]">
              Unit
            </th>
            <th scope="col" className="pb-2 pl-4 font-normal">
              Attendance
            </th>
            <th scope="col" className="pb-2 pl-4 font-normal">
              On-time
            </th>
          </tr>
        </thead>
        <tbody className="divide-y">
          {block.units.map((u) => (
            <tr key={u.unit}>
              <th scope="row" className="py-2.5 text-left font-medium wrap-anywhere">
                {u.unit}
              </th>
              <Rate rate={u.attendance} />
              <Rate rate={u.onTime} />
            </tr>
          ))}
        </tbody>
      </table>
    </Block>
  );
}
