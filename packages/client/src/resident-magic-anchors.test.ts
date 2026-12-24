import { createCanvas, ImageData } from '@napi-rs/canvas';
import { appearanceLook, drawPlayerFigure } from '@orchard/engine/player-figure';
import { actorPose, lookSheets, wardrobeArt } from '@orchard/ui/wardrobe';
import { wardrobeFetch } from '@orchard/ui/wardrobe/testing';
import { bootstrapContentRegistry, FIXED_UNITS_PER_PIXEL as U, spellBook } from '@orchard/sim';
import type { MagicCast } from '@orchard/world-bindings/types';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { SpellStage, type MagicAnchor } from './spell-stage.js';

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
    const pose = actorPose(look, { facing, moving: false, frame: 0, cast: { gesture: 'thrust', released: false } }, wardrobeArt.wardrobe);
    const drawn = drawPlayerFigure(ctx, look, pose, facing === 'left', { x: 64, y: 52, cameraX: 0, cameraY: 0, zoom: 1 })!;
    const anchors = new Map([['peer', { x: 64, y: 52, ...drawn }]]);
    const row = { ...charge, focus, aimX: (64 + (facing === 'left' ? -46 : 46)) * U };
    const stage = new SpellStage(); stage.update({ rows: [row], book: spellBook(bootstrapContentRegistry()), space: 1, tick: 13, anchors: anchors as ReadonlyMap<string, MagicAnchor>, project: () => 0, centreX: 64, centreY: 40, calm: false });
    expect([...stage.views()][0]!.places.tip).toEqual(drawn.tip);
    expect(drawn.tip!.y).toBeLessThan(drawn.hand.y - 6);
    // The figure already holds it, so the spell does not draw a second one.
    expect(drawn.holding).toBe(true);
  }
});
