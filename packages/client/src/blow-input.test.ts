import { describe, expect, it } from 'vitest';
import type { WeaponBlow } from '@orchard/sim/blows';
import type { SeenMove } from '@orchard/sim/weapon-kinds';
import { TOUCH_ACTION_KEY_CODES } from '@orchard/ui';
import { readFileSync } from 'node:fs';
import { BlowInput, WEAPON_ART_KEY, type BlowBook } from './blow-input.js';
import { LOW_WALK_KEY } from './low-walk.js';

const blow = (windup: number, more: Partial<WeaponBlow> = {}): WeaponBlow => ({ pose: 'slash', shape: { form: 'arc', reach: 384, degrees: 100 }, windup, strike: 2, recovery: 4, damage: 100, cost: 100, ...more });
const blows: Readonly<Record<SeenMove, WeaponBlow | null>> = { light: blow(3), second: blow(2), heavy: blow(10), special: blow(4, { strikes: 3 }), push: blow(2) };
function hand(next: 'light' | 'second' = 'light', allowed = true) {
  const told: string[] = [], book: () => BlowBook = () => ({ next, blow: move => blows[move] });
  const input = new BlowInput({ begin: (move, shown) => { told.push(`begin ${move} ${shown}`); return allowed; }, grow: () => { told.push('grow'); }, fire: (shown, again) => { told.push(`fire ${shown} ${again}`); }, cancel: () => { told.push('cancel'); } });
  const run = (from: number, to: number): void => { for (let at = from; at <= to; at += 10) input.step(at); };
  return { told, book, input, run };
}
describe('the hand at a weapon', () => {
  it('strikes the light blow at the end of its wind-up, however short the press was', () => {
    const { told, book, input, run } = hand(); input.press('light', book, 0); input.release(20); run(20, 140); expect(told).toEqual(['begin light light']);
    run(150, 200); expect(told).toEqual(['begin light light', 'fire light 0']); expect(input.busy).toBe(false);
  });
  it('grows into the heavy blow while the key is held, and waits for the hand', () => {
    const { told, book, input, run } = hand(); input.press('light', book, 0); run(0, 900); expect(told).toEqual(['begin light light', 'grow']);
    input.release(910); expect(told.at(-1)).toBe('fire heavy 0');
  });
  it('makes the light blow of a heavy one that was let go too early', () => {
    const { told, book, input, run } = hand('second'); input.press('light', book, 0); run(0, 300); input.release(310); expect(told).toEqual(['begin light second', 'grow', 'fire light 0']);
  });
  it('hits as often as the special blow has hits', () => {
    const { told, book, input, run } = hand(); input.press('special', book, 0); run(0, 600); expect(told).toEqual(['begin special special', 'fire special 0', 'fire special 1', 'fire special 2']);
  });
  it('keeps a press that comes shortly before the arm is free, and drops one that comes long before', () => {
    const { told, book, input, run } = hand(); input.press('light', book, 0); input.release(10); run(0, 160); // free at 150 + 100 + 200
    input.press('light', book, 165); input.release(170); run(170, 700); expect(told).toHaveLength(2); // 285 ms too early; a press is kept for 280
    input.press('light', book, 800); input.release(810); run(810, 960); const before = told.length; input.press('light', book, 1_100); input.release(1_110); run(1_110, 1_500); expect(told.length).toBe(before + 2);
  });
  it('tells the world when a wind-up comes to nothing, and begins nothing that is refused', () => {
    const first = hand(); first.input.press('light', first.book, 0); first.input.drop(); expect(first.told).toEqual(['begin light light', 'cancel']);
    const second = hand('light', false); second.input.press('light', second.book, 0); second.run(0, 400); expect(second.told).toEqual(['begin light light']);
  });
  it('has a key of its own for the art of a weapon, which nothing before it takes', () => {
    expect([...Object.values(TOUCH_ACTION_KEY_CODES), LOW_WALK_KEY]).not.toContain(WEAPON_ART_KEY);
    expect(readFileSync(new URL('./overworld-main.ts', import.meta.url), 'utf8')).not.toContain(`'${WEAPON_ART_KEY}'`);
  });
});
it('strikes with a hidden interface too: only a window, a talk or a building plan takes the hands away', () => {
  const source = readFileSync(new URL('./overworld-main.ts', import.meta.url), 'utf8'), body = (name: string): string => source.slice(source.indexOf(`function ${name}(`), source.indexOf('\n}\n', source.indexOf(`function ${name}(`)));
  expect(body('updateBlow')).toContain('!blowInputAvailable()'); expect(body('blowInputAvailable')).toContain('worldTouchActionAvailable()'); expect(body('blowInputAvailable')).not.toContain('interfaceHidden');
});
