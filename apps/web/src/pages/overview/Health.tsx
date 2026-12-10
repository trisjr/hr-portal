import type { OverviewHealthDto } from '@hr-portal/contract';
import { ArrowRightIcon, TriangleAlertIcon } from 'lucide-react';
import { Link } from 'react-router';

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';

const HEADING = 'Operational health';

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** Một nhóm lỗi có tên, đọc được như một danh sách có nhãn. */
function Group({ id, label, items }: { id: string; label: string; items: string[] }) {
  return (
    <div className="flex flex-col gap-1">
      <p id={id} className="label-caps">
        {label}
      </p>
      <ul aria-labelledby={id} className="flex flex-col gap-0.5">
        {items.map((text, i) => (
          <li key={i} className="text-sm leading-normal">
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
  const healthy = failures.length === 0 && errors.length === 0;
  return (
    <section aria-labelledby="overview-health" className="flex flex-col gap-2">
      <h2 id="overview-health" className="label-caps text-label">
        {HEADING}
      </h2>
      {healthy ? (
        <p className="rounded-md border border-dashed px-3.5 py-2.5 text-sm text-muted-foreground">Notifications and data OK</p>
      ) : (
        <Alert variant="warning">
          <TriangleAlertIcon aria-hidden="true" />
          <AlertTitle>
            {[
              failures.length > 0 && plural(failures.length, 'failed notification'),
              errors.length > 0 && plural(errors.length, 'data error'),
            ]
              .filter(Boolean)
              .join(' · ')}
          </AlertTitle>
          <AlertDescription className="gap-3">
            {failures.length > 0 && (
              <Group
                id="overview-health-notifications"
                label="Failed notifications"
                items={failures.map((f) => `${f.recipient} · ${f.type} · ${f.error ?? 'Not sent after 15 minutes'}`)}
              />
            )}
            {errors.length > 0 && <Group id="overview-health-data" label="Data errors" items={errors} />}
            <Link to={`/bao-cao/ngay/${date}`} className="inline-flex items-center gap-1.5 text-sm font-medium">
              Daily report
              <ArrowRightIcon className="size-3.5" aria-hidden="true" />
            </Link>
          </AlertDescription>
        </Alert>
      )}
    </section>
  );
}
