import { expect, it } from 'vitest';
import { createCanvas } from '@napi-rs/canvas';
import { FIXED_UNITS_PER_PIXEL as U } from '@orchard/sim';
import type { MagicCast } from '@orchard/world-bindings/types';
import { drawMagic, magicScene, wispLights } from './overworld-magic.js';
const caster = { toHexString: () => 'caster' };
const cast = {
  id: 1n,
  owner: caster,
  spaceId: 1,
  x: 24 * U,
  y: 48 * U,
  aimX: 104 * U,
  aimY: 48 * U,
  spell: 'fire',
  focus: 'ash_staff',
  start: 10n,
  release: 16n,
  impact: 23n,
  expires: 55n,
  cells: 0,
} as MagicCast;
const anchors = new Map([['caster', { x: 24, y: 48, hand: { x: 31, y: 40 }, tip: { x: 36, y: 22 } }]]);
const scene = (rows: MagicCast[], tick: bigint) => magicScene(rows, 1, tick, anchors, () => 0);
it('anchors to the named caster through windup and detaches after release', () => {
  const charge = scene([{ ...cast, release: 0n, impact: 0n, expires: 0n }], 14n);
  expect(charge[0]?.frame.head).toEqual({ x: 36, y: 22 });
  const flight = scene([cast], 19n);
  expect(flight[0]!.frame.head.x).toBeGreaterThan(36);
  expect(magicScene([cast], 1, 19n, new Map(), () => 0)).toEqual(flight);
});
it('reconstructs identical native pixels for a remote viewer and a reconnect, then cleans up', () => {
  const render = (rows: MagicCast[]) => {
    const canvas = createCanvas(144, 80);
    drawMagic(
      canvas.getContext('2d') as unknown as CanvasRenderingContext2D,
      scene(rows, 25n),
      25n,
      0,
      0,
      1,
    );
    return canvas.data();
  };
  const pixels = render([cast]);
  expect(pixels.some(Boolean)).toBe(true);
  expect(pixels.equals(render([{ ...cast }]))).toBe(true);
  expect(scene([cast], 55n)).toHaveLength(0);
  expect(scene([{ ...cast, spaceId: 2 }], 25n)).toHaveLength(0);
  expect(scene(Array(100).fill(cast), 25n)).toHaveLength(24);
});
it('replays only confirmed rain cells and follows each wisp owner independently', () => {
  const rain = { ...cast, spell: 'rain', cells: 257 };
  expect(scene([rain], 25n)[0]?.frame.cells).toEqual([
    { x: 88, y: 32 },
    { x: 120, y: 64 },
  ]);
  const wisp = { ...cast, spell: 'wisp', impact: 16n };
  const other = {
    ...wisp,
    id: 2n,
    owner: { toHexString: () => 'other' },
  } as MagicCast;
  const players = new Map([
    ['caster', { x: 24, y: 48 }],
    ['other', { x: 94, y: 38 }],
  ]);
  expect(wispLights([wisp, other], 1, 25n, players)).toEqual(
    magicScene([wisp, other], 1, 25n, players, () => 0).map(c => c.light),
  );
  expect(wispLights([{ ...wisp, release: 0n }], 1, 14n, players)).toEqual([]);
  expect(wispLights([wisp, other], 1, 55n, players)).toEqual([]);
  expect(wispLights([...Array(24).fill(cast), wisp], 1, 25n, players)).toEqual([]);
  expect(magicScene([wisp, other], 1, 25n, players, () => 0).map((c) => c.light)).toEqual([
    { x: 10, y: 23 },
    { x: 80, y: 13 },
  ]);
});

it.each([
  ['ash_staff', 15],
  ['ash_wand', 8],
] as const)('keeps %s on the remote hand while Firebolt travels independently', (focus, rise) => {
  const row = {
    ...cast,
    focus,
    x: 64 * U,
    y: 52 * U,
    aimX: 110 * U,
    aimY: 52 * U,
    impact: 20n,
  };
  const hand = { x: 59, y: 40 };
  const players = new Map([['caster', { x: 64, y: 52, hand }]]);
  const render = (tick: bigint) => magicScene([row], 1, tick, players, () => 0)[0]!;
  for (const tick of [16n, 17n, 18n]) {
    const stationary = render(tick);
    expect(stationary.hand).toEqual(hand);
    expect(stationary.tip).toEqual({ x: 66, y: 40 - rise });
    const moved = {
      x: 115,
      y: 67,
      hand: { x: 110, y: 55 },
      tip: { x: 117, y: 55 - rise },
    };
    const following = magicScene([row], 1, tick, new Map([['caster', moved]]), () => 0)[0]!;
    expect(following.hand).toEqual(moved.hand);
    expect(following.tip).toEqual(moved.tip);
    const absent = magicScene([row], 1, tick, new Map(), () => 0)[0]!;
    expect(absent.hand).toEqual({ x: 69, y: 42 });
    expect(stationary.frame).toEqual(absent.frame);
    expect(following.frame).toEqual(absent.frame);
    const ctx = createCanvas(144, 80).getContext('2d');
    drawMagic(ctx as unknown as CanvasRenderingContext2D, [following], tick, 0, 0, 1);
    expect(ctx.getImageData(moved.tip.x, moved.tip.y, 1, 1).data[3]).toBe(255);
  }
  const mirrored = { ...row, aimX: 18 * U };
  expect(magicScene([mirrored], 1, 16n, players, () => 0)[0]!.tip).toEqual({ x: 52, y: 40 - rise });
  expect(render(20n).frame.head).toEqual({ x: 110, y: 45 });
});

it('reconstructs both outer corners of a mastered rain cast from its full mask', () => {
  const rain = { ...cast, spell: 'rain', cells: 1 << 15, power: (1 << 24) | 1 };
  expect(scene([rain], 25n)[0]?.frame.cells).toEqual([{ x: 72, y: 16 }, { x: 136, y: 80 }]);
});
