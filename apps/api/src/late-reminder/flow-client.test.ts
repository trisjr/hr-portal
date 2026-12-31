// Client HTTP của flow `HR Portal - Late reminder` (issue #337, ADR 0019).
import { createServer, type RequestListener, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, test } from 'vitest';
import type { LateReminderMessage } from '../shared/ports/late-reminder-mail.js';
import { createLateReminderFlowClient } from './flow-client.js';

const URL_ = 'https://prod.example.com/workflows/late/triggers/manual/run?sig=SIGSECRET';
const SECRET = 'late-s3cr3t';

const MAIL: LateReminderMessage = {
  to: 'a@example.com',
  cc: ['head@example.com', 'head2@example.com'],
  subject: 'TỔNG HỢP THỜI GIAN CHECK-IN MUỘN THÁNG 12/2026',
  html: '<p>Thân gửi Nguyễn Văn A,</p>',
};

function client(res: () => Response | Promise<Response>) {
  const calls: { url: string; init: RequestInit }[] = [];
  const fetch = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return res();
  }) as unknown as typeof globalThis.fetch;
  return { c: createLateReminderFlowClient({ url: URL_, secret: SECRET, fetch }), calls };
}

const sendWith = (res: () => Response | Promise<Response>) => client(res).c.send(MAIL);

/** Kết quả không phải `SENT`, kèm câu lỗi. */
async function failureOf(res: () => Response | Promise<Response>) {
  const r = await sendWith(res);
  if (r.result === 'SENT') throw new Error('phải lỗi');
  return r;
}

describe('với fetch giả', () => {
  test('POST đúng { to, cc, subject, html } có X-HR-Secret; 200 là đã gửi', async () => {
    const { c, calls } = client(() => new Response('{"ok":true}', { status: 200 }));
    expect(await c.send(MAIL)).toEqual({ result: 'SENT' });
    expect(calls).toHaveLength(1);
    const [call] = calls;
    expect(call!.url).toBe(URL_);
    expect(call!.init.method).toBe('POST');
    const headers = new Headers(call!.init.headers);
    expect(headers.get('X-HR-Secret')).toBe(SECRET);
    expect(headers.get('Content-Type')).toBe('application/json');
    expect(JSON.parse(call!.init.body as string)).toEqual({
      to: 'a@example.com',
      cc: ['head@example.com', 'head2@example.com'],
      subject: 'TỔNG HỢP THỜI GIAN CHECK-IN MUỘN THÁNG 12/2026',
      html: '<p>Thân gửi Nguyễn Văn A,</p>',
    });
  });

  test('không có CC thì cc là danh sách rỗng', async () => {
    const { c, calls } = client(() => new Response('', { status: 200 }));
    await c.send({ ...MAIL, cc: [] });
    expect(JSON.parse(calls[0]!.init.body as string)).toMatchObject({ cc: [] });
  });

  test.each([201, 202, 302, 400, 401, 429, 500, 502, 504])('%i là gửi lỗi, không gọi lại', async (status) => {
    const { c, calls } = client(() => new Response('{"error":"send failed"}', { status }));
    const r = await c.send(MAIL);
    expect(r).toMatchObject({ result: 'FAILED', error: expect.stringContaining(String(status)) as unknown });
    expect(r).toMatchObject({ error: expect.stringContaining('send failed') as unknown });
    expect(calls).toHaveLength(1);
  });

  test('quá hạn là không rõ kết quả', async () => {
    const r = await failureOf(() => {
      throw new DOMException('The operation timed out', 'TimeoutError');
    });
    expect(r.result).toBe('UNKNOWN');
    expect(r.error).toContain('không trả lời');
  });

  test('lỗi mạng là không rõ kết quả', async () => {
    const r = await failureOf(() => {
      throw new TypeError('fetch failed');
    });
    expect(r).toMatchObject({ result: 'UNKNOWN', error: expect.stringContaining('fetch failed') as unknown });
  });

  test('câu lỗi không chứa URL và secret, kể cả khi flow hay lỗi mạng chép lại chúng', async () => {
    const answers = [
      () => new Response(`bad ${SECRET} at ${URL_}`, { status: 400 }),
      // Power Automate trả lỗi dạng JSON, có thể escape dấu / hoặc chỉ nhắc tới chữ ký.
      () => new Response(JSON.stringify({ uri: URL_ }).replaceAll('/', '\\/'), { status: 401 }),
      () => new Response('{"error":"invalid signature SIGSECRET"}', { status: 401 }),
      () => {
        throw new TypeError(`fetch failed: ${URL_} secret=${SECRET}`);
      },
    ];
    for (const answer of answers) {
      const { error } = await failureOf(answer);
      expect(error).not.toContain(SECRET);
      expect(error).not.toContain('prod.example.com');
      expect(error).not.toContain('SIGSECRET');
      expect(error).toContain('***');
    }
  });
});

describe('với server HTTP thật', () => {
  const servers: Server[] = [];
  afterEach(() => {
    for (const s of servers.splice(0)) {
      s.closeAllConnections();
      s.close();
    }
  });

  async function serve(listener: RequestListener): Promise<string> {
    const server = createServer(listener);
    servers.push(server);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  }

  test('flow không trả lời kịp: không rõ kết quả', async () => {
    const url = await serve(() => undefined);
    const c = createLateReminderFlowClient({ url, secret: SECRET, timeoutMs: 50 });
    expect(await c.send(MAIL)).toMatchObject({ result: 'UNKNOWN', error: expect.stringContaining('không trả lời') as unknown });
  });

  test('đứt kết nối sau khi flow đã nhận mail: không rõ kết quả', async () => {
    const url = await serve((req) => {
      req.resume().on('end', () => req.socket.destroy());
    });
    expect(await createLateReminderFlowClient({ url, secret: SECRET }).send(MAIL)).toMatchObject({ result: 'UNKNOWN' });
  });

  test('chuyển hướng tới trang trả 200 không phải là đã gửi, và không đưa mail sang địa chỉ khác', async () => {
    let followed = 0;
    const other = await serve((_req, res) => {
      followed++;
      res.end('ok');
    });
    const url = await serve((_req, res) => res.writeHead(307, { Location: other }).end());
    expect(await createLateReminderFlowClient({ url, secret: SECRET }).send(MAIL)).toMatchObject({ result: 'FAILED' });
    expect(followed).toBe(0);
  });
});
