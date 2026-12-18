import { createCanvas } from '@napi-rs/canvas';
import { FIXED_UNITS_PER_PIXEL as U } from '@orchard/sim';
import type { MagicCast } from '@orchard/world-bindings/types';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { drawWorldResident, playerLook, warmResidentSheets } from './gameplay-residents.js';
import { magicScene } from './overworld-magic.js';

const snapshot = {
  identityHex: 'viewer',
  appearances: new Map([
    [
      'peer',
      { hairKind: 'hair_4_ginger', shirtKind: 'farmer_red', shoesKind: 'brown', pantsKind: 'farmer_blue' },
    ],
  ]),
} as unknown as Parameters<typeof playerLook>[0];

beforeAll(async () => {
  await warmResidentSheets();
  vi.stubGlobal('document', { createElement: () => createCanvas(64, 64) });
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

it.each([
  ['ash_staff', 15],
  ['ash_wand', 8],
] as const)('attaches %s to the remote player through mirrored poses', (focus, rise) => {
  const ctx = createCanvas(128, 80).getContext('2d') as unknown as CanvasRenderingContext2D;
  const look = playerLook(snapshot, 'peer', focus);
  for (const facing of ['right', 'left', 'up', 'down'] as const) {
    const side = facing === 'left' ? -1 : 1;
    const pose = drawWorldResident(ctx, look, 64, 52, facing, false, 0, 0, 0, 1)!;
    const anchors = new Map([['peer', { x: 64, y: 52, ...pose }]]);
    const row = { ...charge, focus, aimX: (64 + side * 46) * U };
    const [cast] = magicScene([row], 1, 13n, anchors, () => 0);
    expect(cast!.hand).toEqual(pose.hand);
    if (facing === 'down') expect(pose.hand).toEqual({ x: 59, y: 40 });
    expect(cast!.frame.head).toEqual({ x: pose.hand.x + side * 5, y: pose.hand.y - rise });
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
