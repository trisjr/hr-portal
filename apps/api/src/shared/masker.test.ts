import { describe, expect, test } from 'vitest';
import { masker } from './masker.js';

const URL_ = 'https://prod.example.com/workflows/late/run?api-version=2016-06-01&sig=aB3%2Bx-Yz_9';
const SECRET = 'late "s3cr3t"';
const mask = masker([URL_, SECRET]);

describe('masker', () => {
  test('bản chép nguyên của URL và secret', () => {
    expect(mask(`bad ${SECRET} at ${URL_}.`)).toBe('bad *** at ***.');
  });

  test.each([
    ['escape dấu /', 'https:\\/\\/prod.example.com\\/workflows\\/late\\/run?api-version=2016-06-01&sig=aB3%2Bx-Yz_9'],
    ['escape dấu & thành mã unicode', 'https://prod.example.com/workflows/late/run?api-version=2016-06-01\\u0026sig=aB3%2Bx-Yz_9'],
    ['escape cả hai, mã unicode chữ hoa', 'https:\\u002F\\u002Fprod.example.com\\/workflows\\/late\\/run?api-version=2016-06-01\\u0026sig=aB3%2Bx-Yz_9'],
  ])('URL trong JSON: %s', (_name, escaped) => {
    expect(mask(`{"url":"${escaped}"}`)).toBe('{"url":"***"}');
  });

  test('secret trong JSON', () => {
    expect(mask('{"secret":"late \\"s3cr3t\\""}')).toBe('{"secret":"***"}');
  });

  test('chữ ký `sig` đứng riêng, cả bản trong URL lẫn bản đã giải mã', () => {
    expect(mask('invalid sig aB3%2Bx-Yz_9 (aB3+x-Yz_9)')).toBe('invalid sig *** (***)');
  });

  test('chữ khác giữ nguyên, secret rỗng không che gì', () => {
    expect(masker([''])('Flow trả 502')).toBe('Flow trả 502');
    expect(mask('https://prod.example.com/khác?sig=')).toBe('https://prod.example.com/khác?sig=');
  });
});
