const HEADING = 'No logwork yet';

/**
 * Khối "No logwork yet" (chỉ Head, server gửi từ 15:00): thành viên phải logwork mà chưa có dòng nào hôm nay, để Head
 * nhắc trước khi thành ngày thiếu logwork. Danh sách rỗng là một dòng chữ. Chỉ đọc.
 */
export function NoLogworkBlock({ people }: { people: { personnelId: string; fullName: string }[] }) {
  return (
    <section aria-labelledby="overview-no-logwork" className="flex flex-col gap-2">
      <h2 id="overview-no-logwork" className="label-caps text-label">
        {HEADING}
      </h2>
      {people.length === 0 ? (
        <p className="rounded-md border border-dashed px-3.5 py-2.5 text-sm text-muted-foreground">Everyone has logged work today</p>
      ) : (
        <ul aria-label={HEADING} className="@container grid gap-x-6 rounded-md border bg-card px-3.5 py-2 @xl:grid-cols-2 @3xl:grid-cols-4">
          {people.map((p) => (
            <li key={p.personnelId} className="min-w-0 py-1 text-sm leading-normal text-foreground">
              {p.fullName}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
