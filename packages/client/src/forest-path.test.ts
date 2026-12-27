import { expect, it, vi } from 'vitest';
import { createCanvas } from '@napi-rs/canvas';
import { canvasRevision } from '@orchard/engine/webgl/hooks';
import { TILE_SIZE_FIXED, TOPSIDE_SPACE_ID } from '@orchard/sim';
import type { TerrainArray } from '@orchard/engine/terrain-sampling';
import { WorldItemKind } from '@orchard/engine/renderer';
import { FOREST, ForestOpening, ForestPaths, forestAllows, forestLayers, forestMarker, mappedWood } from './forest-path.js';
import { Exploration, SightProjection } from './exploration.js';
import { companyGroups } from './company.js';
import { KeyedStore } from './net/keyed-store.js';
import type { OverworldView } from './net/overworld-connection.js';
import type { TopsideMapRecords } from './topside-map-records.js';

const terrain = {
  width: 32, height: 32, spaceId: TOPSIDE_SPACE_ID, biomes: new Uint8Array(1024),
  cellParts: new Map(Array.from({ length: 12 }, (_, i) => [32 * 8 + 6 + i, [{ slot: 'forest', family: 'covered' }]])),
} as unknown as TerrainArray;
const id = (name: string) => ({ toHexString: () => name });
function scene() {
  const players = new KeyedStore(), actors = new KeyedStore(), speech = new KeyedStore(), things = new KeyedStore();
  for (const x of [5, 7, 14]) {
    const identity = id(String(x)), row = { id: BigInt(x), identity, spaceId: TOPSIDE_SPACE_ID, x: (x + .5) * TILE_SIZE_FIXED, y: 8.5 * TILE_SIZE_FIXED };
    players.set(String(x), row); actors.set(row.id, row); speech.set(row.id, { ...row, speaker: identity });
    things.set(row.id, { ...row, tileX: x, tileY: 8 });
  }
  return { identityHex: 'me', players, npcs: actors, combatTargets: actors, projectiles: actors, worldItems: actors, worldSpeech: speech,
    resources: things, chests: things, surfaces: things, placeables: things, ownShown: [] } as unknown as OverworldView;
}

it.each([[5, 5], [6, 7], [13, 14]])('at column %i only the visible player can supply a figure, name, lamp, shadow or speech', (x, seen) => {
  const forest = new ForestPaths().update(terrain, 'me', x, 8, undefined, false);
  const view = new SightProjection().project(scene(), { x, y: 8, forest });
  expect([...view.players].map(p => p.identity.toHexString())).toEqual([String(seen)]);
  for (const rows of [view.worldSpeech, view.npcs, view.worldItems, view.projectiles, view.chests, view.resources, view.combatTargets, view.placeables])
    expect([...rows].map(row => row.id)).toEqual([BigInt(seen)]);
  expect(forestAllows(forest, 7, 8)).toBe(seen === 7);
});

it('never marks covered ore, people, animals or entrances, and hides outside markers while inside', () => {
  const paths = new ForestPaths(), outside = paths.update(terrain, 'me', 5, 8, undefined, false);
  const inside = paths.update(terrain, 'me', 8, 8, undefined, false);
  expect(forestMarker(outside, 5, 8)).toBe(true);
  expect(forestMarker(outside, 8, 8)).toBe(false);
  expect(forestMarker(inside, 8, 8)).toBe(false);
  expect(forestMarker(inside, 5, 8)).toBe(false);
});

it('uses forest on the small map and field chart and stores no trace of the route', () => {
  const paths = new ForestPaths(), memory = new Exploration(32, 32);
  const records = { objects: [], landmarks: [], prefabs: [] } as unknown as TopsideMapRecords;
  const observe = (x: number) => memory.observe({ x, y: 8, forest: paths.update(terrain, 'me', x, 8, undefined, false) }, terrain, records, new KeyedStore());
  observe(5);
  expect(mappedWood(terrain, 6, 8)).toBe(true);
  expect(memory.cells[8 * 32 + 6]).toBe(1 + FOREST);
  const before = memory.page(0);
  observe(9);
  expect(memory.page(0)).toEqual(before);
  const restored = new Exploration(32, 32);
  restored.restore(0, before);
  expect(restored.cells[8 * 32 + 6]).toBe(1 + FOREST);
});

it('reuses a stationary opening across acknowledgements and puts people above the closed picture', () => {
  const paths = new ForestPaths(), first = paths.update(terrain, 'me', 6, 8, { steps: 3, squares: [] }, false);
  const ack = { steps: 3, squares: [{ square: 0, bits: new Uint8Array(32).fill(255) }] };
  expect(paths.update(terrain, 'me', 6, 8, ack, false)).toBe(first);
  expect(paths.update(terrain, 'me', 7, 8, ack, false)?.open.size).toBe(7);
  const tree = { tie: 'wood', footY: 80, draw() {} }, actor = { ...tree, kind: WorldItemKind.Player };
  expect(forestLayers([actor, tree])).toEqual({ under: [tree], over: [actor] });
});

it('indexes remembered ground once per snapshot and keeps the previous sight intact', () => {
  const paths = new ForestPaths();
  const read = vi.fn(() => 0);
  const memory = { steps: 3, squares: [{ get square() { return read(); }, bits: new Uint8Array(32).fill(255) }] };
  const first = paths.update(terrain, 'me', 6, 8, memory, false)!;
  const second = paths.update(terrain, 'me', 7, 8, memory, true)!;
  expect(second.open).toEqual(new ForestPaths().update(terrain, 'me', 7, 8,
    { steps: 3, squares: [{ square: 0, bits: memory.squares[0]!.bits }] }, true)!.open);
  expect(read).toHaveBeenCalledTimes(1);
  const fresh = { steps: 3, squares: [] };
  expect(paths.update(terrain, 'me', 7, 8, fresh, true)).toBe(second);
  expect(paths.update(terrain, 'me', 8, 8, fresh, true)!.known(8, 8)).toBe(false);
  expect(first.known(8, 8)).toBe(true);
});

it('tells the party only that a member is in the forest', () => {
  const party = [{ identity: id('friend'), name: 'Friend', online: true, leads: true, inForest: true }];
  const groups = companyGroups({ me: 'me', nowTick: 0n, party, players: [], invites: [], friends: [], mostInParty: 5 });
  expect(groups.find(group => group.id === 'party')?.rows[0]?.caption).toBe('in the forest');
});

it('changes the opening for a lamp or new sight, keeping the extra remembered steps private', () => {
  const paths = new ForestPaths(), known = { steps: 3, squares: [{ square: 0, bits: new Uint8Array(32).fill(255) }] };
  const fresh = { steps: 3, squares: [] };
  const sight = (who: string, memory: typeof fresh | typeof known, dark: boolean) => paths.update(terrain, who, 6, 8, memory, dark)!;
  expect(sight('one', known, true).open.size).toBe(6);
  expect(sight('two', fresh, true).open.size).toBe(3);
  expect(sight('two', fresh, false).open.size).toBe(4);
  expect(sight('two', { ...fresh, steps: 9 }, false).open.size).toBe(10);
  expect(sight('two', { ...fresh, steps: 9 }, true).open.size).toBe(7);
});

it('judges a speaker at the feet even when the anchor crossed the next row', () => {
  const snapshot = scene(), forest = new ForestPaths().update(terrain, 'me', 5, 8, undefined, false);
  for (const rows of [snapshot.players, snapshot.worldSpeech]) {
    for (const row of rows) Object.assign(row, { y: 9 * TILE_SIZE_FIXED });
  }
  const shown = new SightProjection().project(snapshot, { x: 5, y: 8, forest });
  expect([...shown.worldSpeech].map(row => row.speaker.toHexString())).toEqual(['5']);
});

it('keeps a stable texture revision and repaints only the canvas no longer fading', () => {
  vi.stubGlobal('document', { createElement: () => createCanvas(1, 1) });
  try {
    const ground = { ...terrain, elevations: new Int16Array(32 * 32) };
    const paths = new ForestPaths(), opening = new ForestOpening();
    const draws: HTMLCanvasElement[] = [];
    const ctx = {
      save() {}, restore() {}, fillRect() {},
      drawImage(canvas: HTMLCanvasElement) { draws.push(canvas); },
    } as unknown as CanvasRenderingContext2D;
    const draw = (x: number, time: number, renderer = opening) => {
      const sight = paths.update(ground, 'me', x, 8, undefined, false);
      draws.length = 0;
      renderer.draw(ctx, ground, sight, 0, 0, 1, 512, 512, time);
      return draws.at(-1)!;
    };
    const first = draw(6, 0), revision = canvasRevision(first);
    expect(Number.isFinite(revision)).toBe(true);
    expect(draw(6, 50)).toBe(first);
    expect(canvasRevision(first)).toBe(revision);
    const second = draw(7, 100), nextRevision = canvasRevision(second);
    expect(second).not.toBe(first);
    expect(draws[0]).toBe(first);
    expect(canvasRevision(first)).toBe(revision);
    expect(draw(8, 200)).toBe(first);
    expect(draws[0]).toBe(second);
    expect(canvasRevision(first)).not.toBe(revision);
    expect(canvasRevision(second)).toBe(nextRevision);
    expect(draw(8, 450)).toBe(first);
    expect(draws).toHaveLength(1);

    // The same-size canvas was painted before. Its pixels must match a fresh one.
    draw(9, 500);
    draw(10, 600);
    const reused = draw(11, 700);
    expect(reused).toBe(second);
    expect(reused.toDataURL()).toBe(draw(11, 700, new ForestOpening()).toDataURL());
  } finally { vi.unstubAllGlobals(); }
});

it('reuses both mask images across equal openings and resets the pixels when the light or size changes', () => {
  const images = new Set<unknown>();
  vi.stubGlobal('document', { createElement: () => {
    const canvas = createCanvas(1, 1), painter = canvas.getContext('2d');
    const put = painter.putImageData.bind(painter);
    painter.putImageData = (image, x, y) => { images.add(image); put(image, x, y); };
    return canvas;
  } });
  try {
    const ground = { ...terrain, elevations: new Int16Array(32 * 32) };
    const paths = new ForestPaths(), opening = new ForestOpening();
    const draw = (x: number, dark: boolean, renderer = opening) => {
      let current!: HTMLCanvasElement;
      const ctx = {
        save() {}, restore() {}, fillRect() {},
        drawImage(canvas: HTMLCanvasElement) { current = canvas; },
      } as unknown as CanvasRenderingContext2D;
      // Keep the same bounds for three steps but move the lit centre and remove the trail.
      const sight = paths.update(ground, 'me', x, 8, undefined, dark)!;
      const frame = x === 9 ? { ...sight, known: () => true } : sight;
      renderer.draw(ctx, ground, frame, 0, 0, 1, 512, 512, x * 50);
      return current.toDataURL();
    };
    draw(9, false);
    draw(10, false);
    const reused = draw(11, false);
    expect(images.size).toBe(2);
    expect(reused).toBe(draw(11, false, new ForestOpening()));
    expect(draw(12, true)).toBe(draw(12, true, new ForestOpening()));
    expect(draw(13, false)).toBe(draw(13, false, new ForestOpening()));
  } finally { vi.unstubAllGlobals(); }
});

it('reuses the masks of a translated opening but redraws the trail and responds to new light and branches', () => {
  vi.stubGlobal('document', { createElement: () => createCanvas(1, 1) });
  try {
    const ground = { ...terrain, elevations: new Int16Array(32 * 32) };
    const paths = new ForestPaths(), opening = new ForestOpening();
    const memory = { steps: 3, squares: [0, 1].map(square => ({ square, bits: new Uint8Array(32).fill(255) })) };
    const draw = (x: number, dark: boolean, covered: boolean, renderer = opening) => {
      const sight = paths.update(ground, 'me', x, 8, memory, dark)!;
      const frame = { ...sight, covered: () => covered };
      const canvas = createCanvas(512, 256);
      const ctx = canvas.getContext('2d') as unknown as CanvasRenderingContext2D;
      const paint = (now: number) => renderer.draw(ctx, ground, frame, (x - 8) * 16, 0, 1, 512, 256, now);
      paint(0);
      ctx.clearRect(0, 0, 512, 256);
      paint(300);
      return canvas.toDataURL();
    };
    // Both positions open eleven tiles. Only the speckles on the trail move.
    const first = draw(11, false, false);
    const fill = vi.spyOn(Uint8Array.prototype, 'fill');
    const moved = draw(12, false, false);
    expect(fill).not.toHaveBeenCalledWith(32);
    fill.mockRestore();
    expect(moved).not.toEqual(first);
    expect(moved).toEqual(draw(12, false, false, new ForestOpening()));
    expect(draw(12, true, false)).toEqual(draw(12, true, false, new ForestOpening()));
    expect(draw(12, true, true)).toEqual(draw(12, true, true, new ForestOpening()));
  } finally { vi.restoreAllMocks(); vi.unstubAllGlobals(); }
});

it('keeps fixed woodland rows between steps while moving figures still follow the sight rim', () => {
  const paths = new ForestPaths(), project = new SightProjection(), view = scene();
  const outside = paths.update(terrain, 'me', 5, 8, undefined, false);
  const first = project.project(view, { x: 5, y: 8.5, radius: .4, forest: outside });
  const moved = project.project(view, { x: 5.5, y: 8.5, radius: .4, forest: outside });
  expect(first.npcs.size).toBe(0);
  expect([...moved.npcs].map(row => row.id)).toEqual([5n]);
  const fixed = ['placeables', 'chests', 'resources', 'surfaces'] as const;
  for (const key of fixed) {
    expect(moved[key]).toBe(first[key]);
    expect([...moved[key]].map(row => row.id)).toEqual([5n]);
  }
  const glass = project.project(view, { x: 14, y: 8.5, radius: 33, forest: outside });
  expect(glass.resources).toBe(first.resources);
  const other = project.project(view, { x: 14, y: 8.5, spaceId: TOPSIDE_SPACE_ID + 1, forest: outside });
  expect([...other.resources]).toEqual([...view.resources]);
  const inside = paths.update(terrain, 'me', 6, 8, undefined, false);
  const sight = { x: 6, y: 8.5, forest: inside };
  const entered = project.project(view, sight);
  for (const key of fixed) expect([...entered[key]].map(row => row.id)).toEqual([7n]);
  // This fixture shares the same store across all four kinds of fixed things.
  (view.resources as KeyedStore<bigint, unknown>).delete(7n);
  const changed = project.project(view, { ...sight, x: 6.25 });
  for (const key of fixed) expect(changed[key].size).toBe(0);
});
