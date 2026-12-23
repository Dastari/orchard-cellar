import { describe, expect, it } from 'vitest';
import { placeSigns, type DelveDoorView, type DelveRoom } from './run.js';
type Box = DelveRoom['bars'];
const box = (x: number, y: number, w: number, h: number): Box => ({ x, y, w, h }), meet = (a: Box, b: Box): boolean => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const DESK: DelveRoom = { ribbonRight: 306, ribbonBottom: 66, mapLeft: 1020, mapBottom: 232, bars: box(344, 586, 136, 50), chipsRight: 780, taken: [box(342, 650, 594, 54)] };
const PHONE: DelveRoom = { ribbonRight: 156, ribbonBottom: 38, mapLeft: 259, mapBottom: 96, bars: box(122, 742, 72, 28), chipsRight: 200, taken: [box(122, 774, 147, 60), box(4, 806, 90, 30), box(6, 620, 100, 110), box(296, 640, 90, 100)] };
const door = (slot: number, side: DelveDoorView['side'], x: number, y: number): DelveDoorView => ({ slot, kind: 'combat', side, x, y, near: false });

describe('the signs of the doors', () => {
  it.each([['desktop', 1280, 720, DESK, 214, 86], ['phone', 390, 844, PHONE, 166, 62]] as const)('lie wholly on the %s, on nothing of the HUD and not on each other, wherever the doors are', (_name, width, height, clear, w, h) => {
    for (let turn = 0; turn < 60; turn += 1) {
      const at = (n: number): number => (turn * 137 + n * 311) % 1700 - 400;
      const signs = placeSigns(width, height, [door(0, 'west', at(1), at(2)), door(1, 'north', at(3), at(4)), door(2, 'east', at(5), at(6))], clear, [...clear.taken, clear.bars], w, h);
      expect(signs).toHaveLength(3);
      const hud = [box(0, 0, clear.ribbonRight, clear.ribbonBottom), box(clear.mapLeft, 0, width - clear.mapLeft, clear.mapBottom), clear.bars, ...clear.taken];
      for (const sign of signs) {
        expect(sign.x).toBeGreaterThanOrEqual(0); expect(sign.y).toBeGreaterThanOrEqual(0); expect(sign.x + sign.w).toBeLessThanOrEqual(width); expect(sign.y + sign.h).toBeLessThanOrEqual(height);
        for (const part of hud) expect(meet(sign, part), JSON.stringify([turn, sign, part])).toBe(false);
        for (const other of signs) if (other !== sign) expect(meet(sign, other)).toBe(false);
      }
    }
  });
});
