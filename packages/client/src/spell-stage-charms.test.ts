import { createCanvas, ImageData } from '@napi-rs/canvas';
import type { SpellView } from '@orchard/engine/spell-effects';
import { bootstrapContentRegistry, FIXED_UNITS_PER_PIXEL as U, spellBook } from '@orchard/sim';
import type { MagicCast, SpellState } from '@orchard/world-bindings/types';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { SpellStage, type MagicAnchor, type SpellSceneInput } from './spell-stage.js';

beforeAll(() => { vi.stubGlobal('ImageData', ImageData); vi.stubGlobal('document', { createElement: () => createCanvas(1, 1) }); });
afterAll(() => vi.unstubAllGlobals());
const owner = (name: string) => ({ toHexString: () => name });
const row = (spell: string, more: Partial<MagicCast> = {}): MagicCast => ({ id: 1n, owner: owner('caster'), spaceId: 1, x: 24 * U, y: 48 * U, aimX: 60 * U, aimY: 48 * U, spell, focus: 'ash_staff',
  start: 10n, release: 16n, impact: 20n, expires: 900n, cells: 0, power: 0, target: 0n, subject: '', ...more }) as MagicCast;
const stands = (x: number, y: number): MagicAnchor => ({ x, y, hand: { x, y }, tip: { x, y }, holding: true });
const show = (stage: SpellStage, rows: MagicCast[], tick: number, more: Partial<SpellSceneInput> = {}): SpellView[] => {
  stage.update({ rows, book: spellBook(bootstrapContentRegistry()), space: 1, tick, anchors: new Map([['caster', stands(24, 48)]]), project: () => 0, own: 'caster', centreX: 60, centreY: 48, calm: false, ...more }); return [...stage.views()];
};

it('joins friends where they are drawn now, and leaves out who went away', () => {
  const stage = new SpellStage(), cast = row('chain_of_light', { subject: 'ann,ben,cid' }), anchors = new Map([['caster', stands(24, 48)], ['ann', stands(60, 50)], ['ben', stands(80, 70)]]);
  const [view] = show(stage, [cast], 21, { anchors }); expect(view!.cellCount).toBe(1); expect(view!.cells[0]).toBe(80);
  anchors.set('cid', stands(100, 60)); const [next] = show(stage, [cast], 22, { anchors }); expect([next!.cellCount, next!.cells[2]]).toEqual([2, 100]);
});

it('lets a spirit walk to where the server says, look that way and bite when a bite is counted', () => {
  const stage = new SpellStage(), at = (x: number, cells = 0, target = 0n) => row('spirit_friend', { aimX: x * U, cells, target });
  let view = show(stage, [at(60)], 30)[0]!; expect([view.walking, view.places.ground.x]).toEqual([false, 60]);
  view = show(stage, [at(90)], 31)[0]!; expect(view.walking).toBe(true); expect(view.heading).toBe(1);
  expect(view.places.ground.x).toBeGreaterThan(60); expect(view.places.ground.x).toBeLessThan(90);
  for (let tick = 32; tick < 60; tick += 1) view = show(stage, [at(90)], tick)[0]!; expect([view.walking, Math.round(view.places.ground.x)]).toEqual([false, 90]);
  view = show(stage, [at(70)], 60)[0]!; expect(view.heading).toBe(-1);
  expect(view.hit).toBe(-1); view = show(stage, [at(70, 1)], 61)[0]!; expect(view.hit).toBe(61);
  // Too far for a step, as after a door: it is simply there.
  view = show(stage, [at(400, 1)], 62)[0]!; expect(view.places.ground.x).toBe(400);
});

it('lets every tile of a burning field burn in its own place and time', () => {
  const stage = new SpellStage(), fire = (x: number): SpellState => ({ id: `grass:1:${x}:5|burning`, spaceId: 1, subject: `grass:1:${x}:5`, kind: 'burning', amount: 0, since: 10n, until: 90n, owner: owner('caster') }) as SpellState;
  const views = show(stage, [], 40, { states: [3, 4, 5, 6].map(fire) }); expect(views).toHaveLength(4);
  const asides = views.map((view, k) => view.places.caster.x - (3 + k) * 16 - 8); expect(new Set(asides).size).toBe(4);
  for (const aside of asides) expect(Math.abs(aside)).toBeLessThan(5);
  expect(new Set(views.map(view => view.id)).size).toBe(4);
});
