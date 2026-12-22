import { crc32, deflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { decodePng, encodePng } from './png.js';

function chunk(type: string, data: Buffer): Buffer {
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]), length = Buffer.alloc(4), sum = Buffer.alloc(4);
  length.writeUInt32BE(data.length); sum.writeUInt32BE(crc32(body)); return Buffer.concat([length, body, sum]);
}
function indexed(width: number, height: number, bits: number, rows: readonly number[], colours: readonly number[], alpha: readonly number[] = []): Buffer {
  const head = Buffer.alloc(13); head.writeUInt32BE(width, 0); head.writeUInt32BE(height, 4); head[8] = bits; head[9] = 3;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('PLTE', Buffer.from(colours)),
    ...(alpha.length ? [chunk('tRNS', Buffer.from(alpha))] : []), chunk('IDAT', deflateSync(Buffer.from(rows))), chunk('IEND', Buffer.alloc(0))]);
}

describe('decodePng', () => {
  it('reads back what encodePng wrote', () => {
    const rgba = Uint8Array.from({ length: 5 * 3 * 4 }, (_, index) => index * 37 & 255);
    expect(decodePng(Buffer.from(encodePng(5, 3, rgba)))).toEqual({ width: 5, height: 3, rgba });
  });
  it('reads indexed pictures, with their see-through colours and packed bits', () => {
    const colours = [0, 0, 0, 10, 20, 30, 200, 100, 50];
    // Three pixels a row at two bits each; the second row uses the "above" filter.
    const png = indexed(3, 2, 2, [0, 0b00_01_10_00, 2, 0b00_00_00_00], colours, [0]);
    const row = [0, 0, 0, 0, 10, 20, 30, 255, 200, 100, 50, 255];
    expect([...decodePng(png).rgba]).toEqual([...row, ...row]);
    expect([...decodePng(indexed(2, 1, 8, [1, 1, 1], colours)).rgba]).toEqual([10, 20, 30, 255, 200, 100, 50, 255]);
  });
  it('refuses an index that has no colour', () => {
    expect(() => decodePng(indexed(1, 1, 8, [0, 9], [1, 2, 3]))).toThrow('outside its palette');
  });
});
