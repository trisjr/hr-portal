// Client HTTP của flow `HR Portal - Timesheet` (issue #151, ADR 0008), gọi bằng `fetch` giả.
import { describe, expect, test } from 'vitest';
import type { TimesheetRow } from '../shared/ports/timesheet.js';
import { parseLocalDate } from '../shared/time.js';
import { createTimesheetFlowClient } from './flow-client.js';

const URL_ = 'https://prod.example.com/workflows/ts/triggers/manual/run?sig=SIGSECRET';
const SECRET = 'timesheet-s3cr3t';

const ROWS: TimesheetRow[] = [
  {
    key: 'ATT-20261208-TNM001',
    date: parseLocalDate('2026-12-08'),
    employeeId: 'TNM001',
    employeeName: 'Nguyễn Văn A',
    morningIn: '08:10',
    morningOut: '12:00',
    afternoonIn: '13:25',
    afternoonOut: '18:00',
    workedHours: 8.42,
    notes: 'Out chiều 18:00: đón con',
  },
  {
    key: 'ATT-20261208-TNM002',
    date: parseLocalDate('2026-12-08'),
    employeeId: 'TNM002',
    employeeName: 'Trần Thị B',
    morningIn: null,
    morningOut: null,
    afternoonIn: null,
    afternoonOut: null,
    workedHours: 0,
    notes: null,
  },
];

function client(res: () => Response | Promise<Response>) {
  const calls: { url: string; init: RequestInit }[] = [];
  const fetch = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return res();
  }) as unknown as typeof globalThis.fetch;
  return { c: createTimesheetFlowClient({ url: URL_, secret: SECRET, fetch }), calls };
}

async function errorOf(res: () => Response | Promise<Response>): Promise<string> {
  const r = await client(res).c.writeRows(ROWS);
  if (r.ok) throw new Error('phải lỗi');
  return r.error;
}

describe('createTimesheetFlowClient', () => {
  test('POST JSON { rows } có X-HR-Secret; 200 là mọi dòng đã ghi', async () => {
    const { c, calls } = client(() => new Response('', { status: 200 }));
    expect(await c.writeRows(ROWS)).toEqual({ ok: true });
    expect(calls).toHaveLength(1);
    const [call] = calls;
    expect(call!.url).toBe(URL_);
    expect(call!.init.method).toBe('POST');
    const headers = new Headers(call!.init.headers);
    expect(headers.get('X-HR-Secret')).toBe(SECRET);
    expect(headers.get('Content-Type')).toBe('application/json');
    expect(JSON.parse(call!.init.body as string)).toEqual({
      rows: [
        {
          key: 'ATT-20261208-TNM001',
          date: '2026-12-08',
          employeeId: 'TNM001',
          employeeName: 'Nguyễn Văn A',
          morningIn: '08:10',
          morningOut: '12:00',
          afternoonIn: '13:25',
          afternoonOut: '18:00',
          workedHours: 8.42,
          notes: 'Out chiều 18:00: đón con',
        },
        {
          key: 'ATT-20261208-TNM002',
          date: '2026-12-08',
          employeeId: 'TNM002',
          employeeName: 'Trần Thị B',
          morningIn: null,
          morningOut: null,
          afternoonIn: null,
          afternoonOut: null,
          workedHours: 0,
          notes: null,
        },
      ],
    });
  });

  test('401 (sai secret) là cả lô lỗi', async () => {
    expect(await errorOf(() => new Response('', { status: 401 }))).toContain('401');
  });

  test.each([202, 400, 500, 502])('%i là cả lô lỗi, kèm mã và nội dung trả về', async (status) => {
    const error = await errorOf(() => new Response('{"error":"SharePoint"}', { status }));
    expect(error).toContain(String(status));
    expect(error).toContain('SharePoint');
  });

  test('body lỗi dài chỉ giữ 200 ký tự đầu', async () => {
    const error = await errorOf(() => new Response('x'.repeat(1000), { status: 502 }));
    expect(error).toContain('x'.repeat(200));
    expect(error).not.toContain('x'.repeat(201));
  });

  test('flow không trả lời kịp (TimeoutError) là cả lô lỗi', async () => {
    const error = await errorOf(() => {
      throw new DOMException('The operation timed out', 'TimeoutError');
    });
    expect(error).toContain('không trả lời');
  });

  test('lỗi mạng là cả lô lỗi', async () => {
    const error = await errorOf(() => {
      throw new TypeError('fetch failed');
    });
    expect(error).toContain('fetch failed');
  });

  test('lỗi không chứa URL và secret, kể cả khi flow trả lại chúng', async () => {
    const error = await errorOf(() => new Response(`bad ${SECRET} at ${URL_}`, { status: 400 }));
    expect(error).not.toContain(SECRET);
    expect(error).not.toContain(URL_);
    expect(error).toContain('***');
  });

  test('lỗi mạng có URL và secret trong message cũng bị che', async () => {
    const error = await errorOf(() => {
      throw new TypeError(`fetch failed: ${URL_} secret=${SECRET}`);
    });
    expect(error).not.toContain(SECRET);
    expect(error).not.toContain(URL_);
  });
});
