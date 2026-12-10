import type { ReactNode } from 'react';

/**
 * Khung chung của một khối Overview: nhãn mục in hoa màu Label Blue (h2 đặt tên cho section), phần đọc thêm Muted bên
 * phải nếu có, rồi nội dung. Section là container để dải snapshot bên trong theo bề rộng khối.
 */
export function Block({ id, heading, aside, children }: { id: string; heading: string; aside?: string; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="@container flex flex-col gap-2">
      <div className="flex items-baseline justify-between gap-3">
        <h2 id={id} className="label-caps text-label">
          {heading}
        </h2>
        {aside !== undefined && <p className="label-caps text-muted-foreground">{aside}</p>}
      </div>
      {children}
    </section>
  );
}

/** Khối rỗng hoặc không có số: một dòng Muted trong khung viền đứt. */
export function EmptyLine({ children }: { children: ReactNode }) {
  return <p className="rounded-md border border-dashed px-3.5 py-2.5 text-sm text-muted-foreground">{children}</p>;
}
