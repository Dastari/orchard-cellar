import { createCanvas, ImageData } from '@napi-rs/canvas';
import { appearanceLook, drawPlayerFigure } from '@orchard/engine/player-figure';
import { actorPose, lookSheets, wardrobeArt } from '@orchard/ui/wardrobe';
import { wardrobeFetch } from '@orchard/ui/wardrobe/testing';
import { FIXED_UNITS_PER_PIXEL as U } from '@orchard/sim';
import type { MagicCast } from '@orchard/world-bindings/types';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { magicScene } from './overworld-magic.js';

const stored = { hairKind: 'hair_4_ginger', shirtKind: 'farmer_red', shoesKind: 'brown', pantsKind: 'farmer_blue' };
beforeAll(async () => {
  vi.stubGlobal('fetch', await wardrobeFetch());
  vi.stubGlobal('ImageData', ImageData);
  vi.stubGlobal('document', { createElement: () => createCanvas(64, 64) });
  await wardrobeArt.load();
});
afterAll(() => vi.unstubAllGlobals());

const charge = {
  id: 1n,
  owner: { toHexString: () => 'peer' },
  spaceId: 1,
  x: 64 * U,
  y: 52 * U,
  aimX: 110 * U,
  aimY: 52 * U,
  spell: 'fire',
  focus: 'ash_staff',
  start: 10n,
  release: 0n,
  impact: 0n,
  expires: 0n,
  cells: 0,
} as MagicCast;

it.each(['ash_staff', 'ash_wand'])('starts a spell at the tip of the %s in the hand of the drawn player', async (focus) => {
  const ctx = createCanvas(128, 80).getContext('2d') as unknown as CanvasRenderingContext2D;
  const look = appearanceLook(stored, focus);
  await Promise.all(lookSheets(look, wardrobeArt.wardrobe!).map((sheet) => wardrobeArt.request(sheet)));
  for (const facing of ['right', 'left', 'up', 'down'] as const) {
    const pose = actorPose(look, { facing, moving: false, frame: 0 }, wardrobeArt.wardrobe);
    const drawn = drawPlayerFigure(ctx, look, pose, facing === 'left', { x: 64, y: 52, cameraX: 0, cameraY: 0, zoom: 1 })!;
    const anchors = new Map([['peer', { x: 64, y: 52, ...drawn }]]);
    const row = { ...charge, focus, aimX: (64 + (facing === 'left' ? -46 : 46)) * U };
    const [cast] = magicScene([row], 1, 13n, anchors, () => 0);
    expect(cast!.hand).toEqual(drawn.hand);
    expect(cast!.frame.head).toEqual(drawn.tip);
    expect(drawn.tip!.y).toBeLessThan(drawn.hand.y - 6);
    // The figure already holds it, so the spell does not draw a second one.
    expect(cast!.drawFocus).toBe(false);
    const [bare] = magicScene([row], 1, 13n, new Map([['peer', { x: 64, y: 52 }]]), () => 0);
    expect(bare!.drawFocus).toBe(true);
  }
});

it('projects an absent caster from the cast row without borrowing the viewer’s pose', () => {
  const viewer = { x: 18, y: 20, hand: { x: 20, y: 15 }, tip: { x: 25, y: 6 } };
  const anchors = new Map([['viewer', viewer]]);
  const [cast] = magicScene([charge], 1, 13n, anchors, () => 6);
  expect(cast!.hand).toEqual({ x: 69, y: 37.5 });
  expect(cast!.frame.origin).toEqual({ x: 74, y: 22.5 });
  expect(magicScene([{ ...charge, spell: 'wisp' }], 1, 13n, anchors, () => 6)).toEqual([]);
});
