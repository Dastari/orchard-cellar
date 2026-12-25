import { createCanvas, ImageData } from '@napi-rs/canvas';
import { FOCUS_SIGNS } from '@orchard/engine/spell-effects-focus';
import type { WorldDepthItem } from '@orchard/engine/renderer';
import { bootstrapContentRegistry, FIXED_UNITS_PER_PIXEL as U, spellBook } from '@orchard/sim';
import { focuses } from '@orchard/sim/pixel-magic';
import type { MagicCast } from '@orchard/world-bindings/types';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { SpellStage, type MagicAnchor } from './spell-stage.js';

beforeAll(() => { vi.stubGlobal('ImageData', ImageData); vi.stubGlobal('document', { createElement: () => createCanvas(1, 1) }); });
afterAll(() => vi.unstubAllGlobals());
/** The picture of a gathering spell in the hand, as text. */
function picture(focus: string, tick: number, released = false): string {
  const stage = new SpellStage(), canvas = createCanvas(240, 160), context = canvas.getContext('2d') as unknown as CanvasRenderingContext2D;
  const cast = { id: 1n, owner: { toHexString: () => 'caster' }, spaceId: 1, x: 40 * U, y: 56 * U, aimX: 90 * U, aimY: 56 * U, spell: 'mend', focus, start: 10n, release: released ? 20n : 0n, impact: released ? 24n : 0n, expires: released ? 60n : 0n, cells: 0, power: 0, target: 0n, subject: '' } as unknown as MagicCast;
  const anchors = new Map<string, MagicAnchor>([['caster', { x: 40, y: 56, hand: { x: 44, y: 44 }, tip: { x: 46, y: 34 }, holding: true }]]);
  const items: WorldDepthItem[] = [];
  for (let now = 10; now <= tick; now += 1) stage.update({ rows: [cast], book: spellBook(bootstrapContentRegistry()), space: 1, tick: now, anchors, project: () => 0, own: 'caster', centreX: 60, centreY: 40, calm: false });
  stage.enqueue(items, context, 0, 0, 2, 9999); for (const item of items) item.draw();
  return Buffer.from(canvas.getContext('2d').getImageData(0, 0, 240, 160).data.buffer).toString('base64');
}

it('shows the sign of each higher staff and wand while it gathers, and none for the plain ones', () => {
  for (const focus of FOCUS_SIGNS.keys()) expect(Object.hasOwn(focuses, focus), focus).toBe(true);
  const plain = picture('ash_staff', 17);
  expect(picture('staff_crook', 17)).toBe(plain);
  const signs = [...FOCUS_SIGNS.keys()].map(focus => picture(focus, 17)); expect(new Set([plain, ...signs]).size).toBe(FOCUS_SIGNS.size + 1);
});
it('lets the sign go soon after the spell has left', () => {
  expect(picture('staff_star', 22, true)).not.toBe(picture('ash_staff', 22, true));
  expect(picture('staff_star', 50, true)).toBe(picture('ash_staff', 50, true));
});
