import type { OverviewHealthDto } from '@hr-portal/contract';
import TriangleAlertIcon from '~icons/solar/danger-triangle-linear';

import { Alert, AlertDescription } from '@/components/ui/alert';
import { plural } from '@/lib/format';
import { BlockLink, EmptyLine, LedgerBlock } from './Block';

/** Một nhóm lỗi: số lỗi là tên nhóm, rồi từng lỗi. */
function Group({ id, label, items }: { id: string; label: string; items: string[] }) {
  return (
    <div className="flex flex-col gap-1">
      <p id={id} className="font-semibold">
        {label}
      </p>
      <ul aria-labelledby={id} className="flex flex-col gap-0.5">
        {items.map((text, i) => (
          <li key={i} className="text-sm leading-normal wrap-anywhere">
            {text}
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * Khối "Operational health": thông báo hôm nay gửi lỗi và lỗi dữ liệu. Cả hai rỗng là một dòng OK; có lỗi thì khối
 * cảnh báo kèm link sang báo cáo ngày hôm nay. Không có tín hiệu riêng: thông báo lỗi chỉ hiện ở lần tải lại sau.
 */
export function HealthBlock({ block, date }: { block: OverviewHealthDto; date: string }) {
  const failures = block.notificationFailures;
  const errors = block.dataErrors;
  return (
    <LedgerBlock id="overview-health" heading="Operational health">
      {failures.length === 0 && errors.length === 0 ? (
        <EmptyLine>Notifications and data OK</EmptyLine>
      ) : (
        <Alert variant="warning">
          <TriangleAlertIcon aria-hidden="true" />
          <AlertDescription className="gap-3">
            {failures.length > 0 && (
              <Group
                id="overview-health-notifications"
                label={plural(failures.length, 'failed notification')}
                items={failures.map((f) => `${f.recipient} · ${f.type} · ${f.error ?? 'Not sent after 15 minutes'}`)}
              />
            )}
            {errors.length > 0 && <Group id="overview-health-data" label={plural(errors.length, 'data error')} items={errors} />}
            <BlockLink to={`/bao-cao/ngay/${date}`} className="text-current">
              Daily report
            </BlockLink>
          </AlertDescription>
        </Alert>
      )}
    </LedgerBlock>
  );
}
