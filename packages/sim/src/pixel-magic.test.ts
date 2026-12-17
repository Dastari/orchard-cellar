import { expect, it } from 'vitest';
import { MagicEncounter } from './pixel-magic.js';

function fixture() {
  const target = { x: 110, y: 8, hp: 100, radius: 4 };
  const s = new MagicEncounter(
    { x: 8, y: 24, facing: 1 },
    Array.from({ length: 25 }, (_, i) => ({
      x: 8 + (i % 5) * 16,
      y: 8 + Math.floor(i / 5) * 16,
      eligible: true,
      wet: false,
    })),
    [target],
  );
  function advance(n: number) {
    for (let i = 0; i < n; i++) s.step();
  }
  return { s, target, advance };
}
it('commits once, from the current weapon tip, then hits once and burns for three pulses', () => {
  const { s, target, advance } = fixture();
  s.begin('fire', target);
  advance(5);
  expect(s.mana).toBe(6000);
  s.caster.tip = { x: 24, y: 8 };
  advance(1);
  expect(s.casts[0]?.origin).toEqual(s.caster.tip);
  expect(s.mana).toBe(4800);
  expect(s.begin('fire', target)).toBe(false);
  advance(7);
  expect(target.hp).toBe(76);
  advance(40);
  expect(target.hp).toBe(67);
  expect(s.casts).toHaveLength(0);
});
it('stops at a thin obstacle and misses off-axis targets', () => {
  const { s, target, advance } = fixture();
  s.bodies.push({ x: 32, y: 8, radius: 1 });
  s.begin('fire', target);
  advance(30);
  expect(s.casts[0]?.head.x).toBe(31);
  advance(4);
  s.begin('fire', { x: 90, y: 70 });
  advance(30);
  expect(s.message).toBe('Miss');
  expect(target.hp).toBe(100);
});
it('rejects invalid aim, cancellation and out-of-range release without charging', () => {
  const { s, target, advance } = fixture();
  expect(s.begin('fire', { x: NaN, y: 0 })).toBe(false);
  expect(s.begin('rain', { x: 160, y: 8 })).toBe(false);
  s.begin('fire', target);
  s.cancel();
  advance(6);
  s.begin('fire', target);
  s.caster.x = 400;
  advance(6);
  expect(s.ready.fire).toBe(0);
  expect(s.mana).toBe(6000);
  expect(s.casts).toHaveLength(0);
});
it('waters only the nine centered cells, respecting eligibility at impact', () => {
  const { s, advance } = fixture();
  const aim = { x: 40, y: 40 };
  expect(s.footprint(aim)).toHaveLength(9);
  s.begin('rain', aim);
  advance(6);
  expect(s.plots.some((p) => p.wet)).toBe(false);
  s.plots[12]!.eligible = false;
  advance(6);
  expect(s.plots.filter((p) => p.wet)).toEqual(s.footprint(aim));
  expect(s.casts[0]?.cells).toHaveLength(8);
});
it('follows facing, refreshes a single light and expires', () => {
  const { s, advance } = fixture();
  s.begin('wisp', s.caster);
  advance(46);
  s.caster.x = 80;
  s.caster.facing = -1;
  expect(s.light?.x).toBe(94);
  s.begin('wisp', s.caster);
  advance(6);
  expect(s.casts).toHaveLength(1);
  advance(199);
  expect(s.light).toBeDefined();
  advance(1);
  expect(s.light).toBeUndefined();
});
it('rejects a third rain cast when mana runs low', () => {
  const { s, advance } = fixture();
  for (let i = 0; i < 2; i++) {
    expect(s.begin('rain', s.caster)).toBe(true);
    advance(66);
  }
  expect(s.begin('rain', s.caster)).toBe(false);
  expect(s.message).toBe('Low mana');
});
