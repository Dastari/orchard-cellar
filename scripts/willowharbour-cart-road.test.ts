import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { MapDocumentV3 } from '../packages/sim/src/index.js';
import { cartRoadFaults, cartTiles } from './willowharbour-village/cart-road.js';
import { buildHero, type HeroArt, type HeroFacts } from './willowharbour-village/heroes.js';
import { keptIsland as island } from './willowharbour-village/kept-island.js';

/** The hero places in the order in which they go live. A new place belongs here. */
const PLACES = ['green', 'harbour', 'basin', 'cart', 'works'] as const;
const factsOf = (place: string) => JSON.parse(readFileSync(new URL(`./willowharbour-village/heroes/${place}.json`, import.meta.url), 'utf8')) as HeroFacts;
const art: HeroArt[] = [...new Set(PLACES.flatMap(place => { const { swaps, things } = factsOf(place); return [...swaps, ...things].map(({ art: name }) => name); }))].map((name, i) => ({ assetId: 90_000 + i, name, states: ['base'], animations: /_fountain$|_smoke/u.test(name) ? { base: [] } : {}, variants: {} }));

describe('the road of the freight cart in Willowharbour', () => {
  it('is driven from the stable over the packing yard to the quay and back', () => {
    const tiles = new Set(cartTiles().map(tile => tile.join(',')));
    for (const tile of ['110,444', '113,440', '149,430', '153,446', '155,415', '197,407', '201,407']) expect(tiles.has(tile), tile).toBe(true);
  });

  it('is free on the island with all its hero places, whatever feet its things have by now (BUG-190)', () => {
    let map = island(); expect(cartRoadFaults(map)).toEqual(['113,440: willow-industry-building-cf-shed-115-443 at 115,443 stands in it']);
    for (const place of PLACES) { const before = cartRoadFaults(map); map = buildHero(map, factsOf(place), art, 'art').document; expect(cartRoadFaults(map).filter(line => !before.includes(line)), place).toEqual([]); }
    expect(cartRoadFaults(map)).toEqual([]);
  });

  it('names what stops the cart: a thing, other ground, a step in the ground', () => {
    const map = island(), on = (tile: string, cell: Partial<MapDocumentV3['cells'][string]>) => cartRoadFaults({ ...map, cells: { ...map.cells, [tile]: { ...map.cells[tile]!, ...cell } } });
    expect(on('170,415', { surface: 'grass', biome: 'meadow' })).toContain('170,415: meadow instead of paving');
    expect(on('170,415', { elevation: 1, cliffFamily: 'stone_1' })).toContain('170,415: not level');
  });
});
