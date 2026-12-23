import { describe, expect, it, vi } from 'vitest';
import type { LoadedAsset } from '@orchard/ui';
import { WorldItemIdentities, prepareWorldDepthItem } from './painter-depth.js';
import { openCoverRoundPlayer, openShare, spriteCover } from './player-cover.js';
import { compareWorldDepthItems, type WorldDepthItem } from './renderer.js';
import { registerWebGLWorldBackend, unregisterWebGLWorldBackend } from './webgl/hooks.js';
import type { WebGLWorldPassBackend } from './webgl/world-pass-webgl.js';

/** Alpha of the picture below, per test; null means every pixel. */
const alpha = vi.hoisted(() => ({ opaque: null as Uint8Array | null }));
vi.mock('./light-occlusion.js', () => ({ createFrameLightOccluder: () => (alpha.opaque === null ? null : { opaque: alpha.opaque }) }));

const WIDTH = 48, HEIGHT = 64;
const rows = (from: number, to: number): Uint8Array => new Uint8Array(WIDTH * HEIGHT).fill(1, WIDTH * from, WIDTH * to);
const picture = (): LoadedAsset => ({ name: 'tree', image: {}, atlasRevision: 1, anchor: [24, 63],
  metadata: { animations: { base: [{ x: 0, y: 0, width: WIDTH, height: HEIGHT }] } } }) as unknown as LoadedAsset;

function scene() {
  const identities = new WorldItemIdentities(), items: WorldDepthItem[] = [], drawn: string[] = [], context = {} as CanvasRenderingContext2D;
  const holes: { item: string; centre: readonly [number, number]; base: number; stipple: number }[] = [];
  const add = (tie: string, x: number, footY: number, cover?: WorldDepthItem['cover'], projection = 0): void => {
    const item: WorldDepthItem = { footY: footY - projection, tie, depthPhase: 'entity', cover, place: { x, projection }, draw: () => { drawn.push(tie); } };
    prepareWorldDepthItem(item, identities); items.push(item);
  };
  const run = (now = 0) => {
    identities.prepareOrder(); items.sort(compareWorldDepthItems);
    const report = openCoverRoundPlayer(items, { context, cameraX: 0, cameraY: 0, scale: 2, now, localTie: 'player:me' });
    registerWebGLWorldBackend(context, { withCutaway: (field: { centerX: number; centerY: number; baseAlpha: number; stippleAlpha: number }, draw: () => void) => {
      draw(); holes.push({ item: drawn.at(-1)!, centre: [field.centerX, field.centerY], base: field.baseAlpha, stipple: field.stippleAlpha }); } } as unknown as WebGLWorldPassBackend);
    try { for (const item of items) item.draw(); } finally { unregisterWebGLWorldBackend(context); }
    return report;
  };
  const tree = (tie: string, x: number, footY: number, projection = 0) => {
    const asset = picture(); add(tie, x, footY, () => spriteCover(asset, 'base', 0, x, footY), projection); };
  return { add, tree, run, drawn, holes };
}

describe('what covers the player opens round them', () => {
  it('begins when about half of them is gone and is open before the rest is', () => {
    expect(openShare(0.4)).toBe(0); expect(openShare(0.575)).toBeCloseTo(0.5); expect(openShare(0.75)).toBe(1);
  });

  it('opens only what is drawn over the player and reaches into the area', () => {
    alpha.opaque = null;
    const s = scene();
    s.tree('tree behind the player', 100, 148); s.add('player:me', 100, 150); s.tree('tree', 100, 170);
    s.tree('neighbour', 130, 172); s.tree('far tree', 190, 170);
    expect(s.run()).toEqual({ tests: 2, opened: 2 });
    expect(s.holes.map(({ item }) => item)).toEqual(['tree', 'neighbour']);
    expect(s.holes[0]!.centre).toEqual([100, 137]);
    expect(s.drawn).toHaveLength(5);
  });

  it('reads the pixels: beside a trunk and under the first leaves nothing opens', () => {
    alpha.opaque = rows(0, 40);
    const trunk = scene(), leaves = scene(), crown = scene();
    // The crown covers rows 107 to 146.
    for (const [s, foot] of [[trunk, 169], [leaves, 164], [crown, 146]] as const) { s.add('player:me', 100, foot); s.tree('tree', 100, 170); s.run(); }
    expect([trunk, leaves, crown].map(({ holes }) => holes.length)).toEqual([0, 0, 1]);
  });

  it('adds up small things that cover the player only together', () => {
    alpha.opaque = rows(0, 12);
    const one = scene(), both = scene();
    // Rows 127 to 138, and with the second 137 to 148, of a body in rows 128 to 149.
    for (const s of [one, both]) { s.add('player:me', 100, 150); s.tree('a', 100, 190); }
    both.tree('b', 100, 200); one.run(); both.run();
    expect(one.holes[0]!.stipple).toBeLessThan(0.2);
    expect(both.holes[0]!.stipple).toBeCloseTo(0.78);
  });

  it('stays as clear under many crowns as under one', () => {
    alpha.opaque = null;
    const s = scene();
    s.add('player:me', 100, 150); for (let n = 0; n < 6; n += 1) s.tree(`tree ${n}`, 100, 160 + n);
    s.run();
    const through = s.holes.reduce((left, { base }) => left * (1 - base), 1);
    expect(s.holes).toHaveLength(6); expect(through).toBeCloseTo(0.78);
  });

  it('measures on the raised ground where things are drawn', () => {
    alpha.opaque = null;
    const s = scene();
    s.add('player:me', 100, 198, undefined, 48); s.tree('tree on the hill', 100, 218, 48); s.tree('tree on the plain', 100, 260);
    s.run();
    expect(s.holes.map(({ item }) => item)).toEqual(['tree on the hill']);
  });

  it('eases open, so that a leafy edge does not flicker', () => {
    alpha.opaque = null;
    const s = scene();
    s.add('player:me', 100, 150); s.run(0); s.tree('tree', 100, 170); s.run(100);
    expect(s.holes[0]!.stipple).toBeCloseTo(0.39);
  });

  it('does nothing while the player is not drawn', () => {
    const s = scene(); s.tree('tree', 100, 170);
    expect(s.run()).toEqual({ tests: 0, opened: 0 });
  });
});
