import { describe, expect, it } from 'vitest';
import { bootstrapContentDefinitions } from './content/bootstrap-registry.js';
import { HUB_LAYOUTS, HUB_NAMES, HUB_THINGS, hubFeet, hubTileFree, placeHub, type HubLayout, type HubThing } from './hub-layouts.js';
import { JOIN_BOUNDS, objectBounds } from './object-bounds.js';

// This package does without the types of Node, so its file reader is named here.
const node: string = 'node:fs', { readdirSync, readFileSync } = await import(node) as { readdirSync(folder: URL, options: { recursive: true }): string[]; readFileSync(file: URL, encoding: 'utf8'): string };
const ASSETS = new URL('../../assets/props/', import.meta.url), files = new Map(readdirSync(ASSETS, { recursive: true }).filter((file) => file.endsWith('.sprite.json')).map((file) => [file.split('/').at(-1)!.slice(0, -12), file]));
const frames = (asset: string) => { const file = files.get(asset); expect(file, asset).toBeDefined(); return (JSON.parse(readFileSync(new URL(file!, ASSETS), 'utf8')) as { frames: Record<string, readonly unknown[]> }).frames; };
const objects = new Map(bootstrapContentDefinitions().flatMap((entry) => (entry.kind === 'object' ? [[entry.id as string, entry] as const] : [])));
const HALF = 20, SIDE = HALF * 2 * 16;

/** Which pixels a player can stand on, by their foot point, who comes along the first way. */
function walk(hub: typeof HUB_NAMES[number]) {
  const layout: HubLayout = HUB_LAYOUTS[hub], { pieces } = placeHub(hub, { tileX: HALF, tileY: HALF }), seen = new Uint8Array(SIDE * SIDE);
  const shut = (l: number, t: number, r: number, b: number) => { for (let y = Math.max(0, t + 7); y < Math.min(SIDE, b + 12); y += 1) for (let x = Math.max(0, l - 3); x < Math.min(SIDE, r + 4); x += 1) seen[y * SIDE + x] = 2; };
  for (const box of pieces.flatMap(hubFeet)) shut(...box);
  for (const [left, top, right, bottom] of layout.water ?? []) shut((left + HALF) * 16, (top + HALF) * 16, (right + HALF + 1) * 16, (bottom + HALF + 1) * 16);
  if (layout.edge) shut(0, (layout.edge.north + HALF) * 16, SIDE, (layout.edge.north + HALF + 1) * 16);
  const foot = (x: number, y: number) => ((y + HALF + 1) * 16 - 1) * SIDE + (x + HALF) * 16 + 8, queue = layout.ways.map((way) => foot(...way.at(-1)!)); for (const start of queue) { expect(seen[start], 'a way begins on free ground').not.toBe(2); seen[start] = 1; }
  for (let at = queue.pop(); at !== undefined; at = queue.pop()) for (const next of [at % SIDE > 0 ? at - 1 : at, at % SIDE < SIDE - 1 ? at + 1 : at, at - SIDE, at + SIDE]) if (next >= 0 && next < seen.length && seen[next] === 0) { seen[next] = 1; queue.push(next); }
  return ({ tileX, tileY }: { tileX: number; tileY: number }) => seen[((tileY + HALF + 1) * 16 - 1) * SIDE + (tileX + HALF) * 16 + 8] === 1;
}

it('every thing of a hub is an object of the game with a picture, in each of its looks', () => {
  for (const [name, { object, asset, touch, coloured }] of Object.entries(HUB_THINGS) as [string, HubThing][]) for (const id of [object, ...(touch?.looks ?? []), ...(coloured ? [`${object}_blue`] : [])]) {
    const sprite = objects.get(id)?.components.sprite; expect(sprite?.asset, `${name} ${id}`).toBe(asset);
    if (!asset.startsWith('building_')) expect(frames(asset)[sprite!.animationByState!.default!], id).toBeDefined();
  }
});

it('two charcoal piles can be lit and the third stays cold; every lamp in the river has a light', () => {
  const piles = placeHub('charcoal_piles'), at = (name: string) => piles.touches.filter(({ id }) => id.startsWith(name)).length;
  expect([at('pile_'), at('cold_pile'), piles.pieces.filter(({ name }) => name === 'cold_pile').length]).toEqual([2, 0, 1]);
  const lamps = placeHub('weir').pieces.filter(({ name }) => name === 'river_lamp'); expect(lamps).toHaveLength(3);
  for (const { object } of lamps) expect(objects.get(object!)?.components.light).toBeDefined();
});

describe.each(HUB_NAMES)('the hub %s', (hub) => {
  const layout: HubLayout = HUB_LAYOUTS[hub], placed = placeHub(hub), feet = placed.pieces.flatMap(hubFeet), reached = walk(hub);
  it('has pictures for every wild piece, and knows the ground of everything that stops people', () => {
    for (const { object, asset, look, open, family } of placed.pieces) {
      if (object === null) { const shown = frames(asset); expect(typeof look === 'number' ? Object.values(shown)[0]![look] : shown[look!], `${asset} ${look}`).toBeDefined(); }
      if (!open && family === undefined) expect(objectBounds(asset), asset).not.toBeNull();
    }
  });
  it('has no two things on one piece of ground, and nothing in the water but what belongs there', () => {
    const boxes = placed.pieces.map((piece) => ({ piece, boxes: hubFeet(piece) }));
    boxes.forEach((one, at) => boxes.slice(at + 1).forEach((other) => {
      // The pieces of a fence and its gate, and two gates that share a post, stand close together on purpose.
      if (['rails rails_gate', 'wall', 'gate_of_weir'].some((close) => close.split(' ').includes(one.piece.name) && close.split(' ').includes(other.piece.name))) return;
      for (const [l, t, r, b] of one.boxes) for (const [L, T, R, B] of other.boxes) expect(r <= L || R <= l || b <= T || B <= t, `${one.piece.name} ${one.piece.tileX},${one.piece.tileY} and ${other.piece.name} ${other.piece.tileX},${other.piece.tileY}`).toBe(true);
    }));
    for (const [left, top, right, bottom] of layout.water ?? []) for (const { piece, boxes: own } of boxes) if (!/weir$|river_lamp|boat_?(red|blue)|ferry_boat|eel_pole/u.test(piece.name)) for (const [l, t, r, b] of own) expect(r <= left * 16 || l >= (right + 1) * 16 || b <= top * 16 || t >= (bottom + 1) * 16, `${piece.name} stands dry`).toBe(true);
  });
  it('can be walked: everybody and every thing for a quest is reached along its ways', () => {
    for (const spot of [...placed.people, ...placed.touches.map(({ stand }) => stand)]) { expect(hubTileFree(feet, spot), `${spot.tileX},${spot.tileY} is free`).toBe(true); expect(reached(spot), `${spot.tileX},${spot.tileY} is reached`).toBe(true); }
    for (const spot of placed.beasts) expect(hubTileFree(feet, spot), `${spot.kind} ${spot.tileX},${spot.tileY}`).toBe(true);
    for (const [tileX, tileY] of layout.keep ?? []) expect(hubTileFree(feet, { tileX, tileY }), `${tileX},${tileY} stays free`).toBe(true);
  });
  it('shows everybody: nobody stands behind something tall, or on the place of somebody else', () => {
    expect(new Set(placed.people.map(({ tileX, tileY }) => `${tileX},${tileY}`)).size).toBe(placed.people.length);
    for (const piece of placed.pieces) {
      const tall = piece.family === undefined ? objectBounds(piece.asset)?.height : JOIN_BOUNDS[piece.family]!.height; if (tall === undefined) continue;
      hubFeet(piece).forEach(([left, top, right], at) => { const height = typeof tall === 'number' ? tall : tall[at] ?? 0; for (const { tileX, tileY, job } of placed.people) { const x = tileX * 16 + 8, y = (tileY + 1) * 16 - 9; expect(x > left && x < right && y < top && y > top - height + 12, `${job} ${tileX},${tileY} behind ${piece.name}`).toBe(false); } });
    }
  });
  it('gives a quest something to touch, each with a name of its own, and stands anywhere', () => {
    expect(placed.touches.length).toBeGreaterThan(['crooked_house', 'stone_counter', 'ferry_house'].includes(hub) ? -1 : 0); expect(new Set(placed.touches.map(({ id }) => id)).size).toBe(placed.touches.length);
    const there = placeHub(hub, { tileX: 704, tileY: 96 }, 'blue'); expect(there.pieces.map(({ tileX, tileY, asset, look, mask }) => [tileX - 704, tileY - 96, asset, look, mask])).toEqual(placed.pieces.map(({ tileX, tileY, asset, look, mask }) => [tileX, tileY, asset, look, mask]));
    for (const { object } of there.pieces) if (object !== null) expect(objects.has(object), object).toBe(true);
  });
});
