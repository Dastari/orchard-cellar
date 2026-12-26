import { describe, expect, it } from 'vitest';
import { chatOverlayLayout } from '../../chat-overlay.js';
import { boonCorner, placeSigns, type DelveDoorView, type DelveRoom } from './run.js';
type Box = DelveRoom['bars'];
const box = (x: number, y: number, w: number, h: number): Box => ({ x, y, w, h }), meet = (a: Box, b: Box): boolean => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const DESK: DelveRoom = { ribbonRight: 306, ribbonBottom: 66, mapLeft: 1020, mapBottom: 232, bars: box(344, 586, 136, 50), taken: [box(342, 650, 594, 54)] };
const PHONE: DelveRoom = { ribbonRight: 156, ribbonBottom: 38, mapLeft: 259, mapBottom: 96, bars: box(122, 742, 72, 28), taken: [box(122, 774, 147, 60), box(4, 806, 90, 30), box(6, 620, 100, 110), box(296, 640, 90, 100)] };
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

describe('the boons one carries in a wide window', () => {
  // A window of the game, its map and the frames over the hotbar, in design pixels (two to a unit of the interface).
  it.each([[1280, 720], [1600, 900], [1920, 1080], [2560, 1440]] as const)('eleven of them lie on nothing at %d by %d: not on the target, the plate, a guardian, the chat or the map', (width, height) => {
    const side = 260, clear: DelveRoom = { ribbonRight: side, ribbonBottom: 0, mapLeft: width - side, mapBottom: 232, bars: box(width / 2 - 296, height - 182, 290, 86), taken: [] };
    const plate = (clear.ribbonRight + clear.mapLeft - 440) / 2, chat = chatOverlayLayout({ width: width / 2, height: height / 2 }, [8, 8, 8, 8]);
    const around = [box(width / 2 + 6, height - 182, 290, 86), clear.bars, box(plate, 8, 440, 58), box(plate - 40, 82, 520, 66), box(clear.mapLeft, 0, side, clear.mapBottom),
      ...[chat.history, chat.toggle, chat.input].map(at => box(at.x * 2, at.y * 2, at.width * 2, at.height * 2))];
    const boons = boonCorner(clear, 11); expect(boons).toHaveLength(11);
    for (const [n, boon] of boons.entries()) {
      expect(boon.x).toBeGreaterThanOrEqual(0); expect(boon.y).toBeGreaterThanOrEqual(0);
      for (const other of around) expect(meet(boon, other), JSON.stringify([n, boon, other])).toBe(false);
      for (const other of boons.slice(n + 1)) expect(meet(boon, other)).toBe(false);
    }
  });
  it('stand still when one more comes, and lie under the effects of a tablet', () => {
    const clear: DelveRoom = { ribbonRight: 306, ribbonBottom: 66, mapLeft: 1020, mapBottom: 232, bars: DESK.bars, taken: [] };
    expect(boonCorner(clear, 5)).toEqual(boonCorner(clear, 11).slice(0, 5)); expect(boonCorner(clear, 1)[0]!.y).toBeGreaterThan(66); expect(boonCorner(clear, 0)).toEqual([]);
  });
});
