import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  activeSurvivalLandmarks, applyMapDocumentDelta, bootstrapContentRegistry, createLiveIslandMapDocument, createMapDocumentDelta, layBridge, mapDocumentSemanticHash, parseMapDocumentV3,
  resolvedMapBiomeAt, terrainPlacementRefusal, TILE_SIZE_FIXED, TOPSIDE_SPACE_ID, withBridge, type MapDocumentV3,
} from '../packages/sim/src/index.js';
import { createIslandWalker } from '../packages/engine/src/island-walker.js';
import { rowsUnderMapChange } from '../packages/engine/src/map-change-rows.js';
import { deckWalks } from './deck-walks.js';
import { RELEASE_STEPS } from './release-map/steps.js';
import type { ArtEntry } from './small-place.js';
import { buildBridgeDeck, RIVER_BRIDGES } from './willowharbour-village/bridge-decks.js';
import { CROSSINGS } from './willowharbour-village/bridges.js';
import { cartRoadFaults, cartTiles } from './willowharbour-village/cart-road.js';
import { CHANGES } from './willowharbour-village/publish.js';

const landmarks = activeSurvivalLandmarks(bootstrapContentRegistry(), TOPSIDE_SPACE_ID), parse = (json: string): MapDocumentV3 => parseMapDocumentV3(json, landmarks);
const art = JSON.parse(readFileSync(new URL('../packages/assets/generated/asset-registry.json', import.meta.url), 'utf8')) as { revision: string; assets: ArtEntry[] };
/** A bridge as it has stood since 0.108: its way took the place of the river, which is only drawn below it. */
function stands(crossing: number): MapDocumentV3 {
  const map = parse(JSON.stringify(createLiveIslandMapDocument())), cells = { ...map.cells }, plan = CROSSINGS[crossing]!, { tileX: left, tileY: way, span } = plan, right = left + span - 1;
  const near = (x: number, y: number) => x >= left - 12 && x <= right + 12 && y >= way - 12 && y <= way + 12;
  for (let y = way - 12; y <= way + 12; y += 1) for (let x = left - 12; x <= right + 12; x += 1) cells[`${x},${y}`] = x >= left && x <= right ? { elevation: 0, surface: 'water', biome: 'freshwater' }
    : y === way || y === way + 1 ? { elevation: 0, surface: 'stone', biome: 'paving', parts: [{ slot: 'surface', family: 'village_brick' }] } : { elevation: 0, surface: 'grass', biome: 'plains' };
  const free = parse(JSON.stringify({ ...map, cells, objects: map.objects.filter(({ tileX, tileY }) => !near(tileX, tileY)) }));
  const laid = layBridge(free, plan, name => ({ assetId: art.assets.find(entry => entry.name === name)!.assetId, revision: art.revision }), `willow-${crossing + 1}`); if (!laid.ok) throw new Error(laid.why);
  const built = withBridge(free, laid.change), under = { ...built.cells };
  for (const { layer, tileX, tileY } of laid.change.added) if (layer === 'ground' && tileX >= left && tileX <= right) under[`${tileX},${tileY}`] = { elevation: 0, surface: 'stone', biome: 'paving', parts: [{ slot: 'water', family: 'freshwater' }] };
  return parse(JSON.stringify({ ...built, cells: under, decks: undefined }));
}
const walkOver = (map: MapDocumentV3, from: number, to: number, y: number): number => { const { walk } = createIslandWalker(map); let x = from; while (x < to && walk(x, y, 1, 0) && walk(x + 1, y, -1, 0)) x += 1; return x; };
const water = (map: MapDocumentV3, x: number, from: number, to: number): number => { let y = from; while (y < to && resolvedMapBiomeAt(map, x, y + 1) === 'freshwater') y += 1; return y; };

describe.each([['brick', 0], ['setts', 1], ['greenhouse', 3], ['field', 2]] as const)('the %s bridge of Willowharbour as a deck (BUG-218)', (which, crossing) => {
  const base = stands(crossing), build = (map = base): MapDocumentV3 => parse(JSON.stringify(buildBridgeDeck(map, which))), { at: [middle, way] } = RIVER_BRIDGES[which], { tileX: left, span } = CROSSINGS[crossing]!, right = left + span - 1;
  it('lets the river and its boats through below, where they stopped on the back wall, and people over it as before', () => {
    const target = build(), stops = (map: MapDocumentV3) => [left, middle, right].map(x => water(map, x, way - 4, way + 6));
    expect([stops(base), stops(target)]).toEqual([[way - 1, way - 1, way - 1], [way + 6, way + 6, way + 6]]);
    expect([base, target].map(map => walkOver(map, left - 3, right + 3, way + 1))).toEqual([right + 3, right + 3]);
    const { walk } = createIslandWalker(target); expect([walk(middle, way, 0, -1), walk(middle, way + 1, 0, 1)]).toEqual([false, false]);
  });

  it('is gone over at each of its ends, in and out, on foot, on a horse and with a cart', () => {
    const walks = deckWalks(build()); expect(walks.filter(({ ok }) => !ok)).toEqual([]); expect(['foot', 'horse', 'cart'].map(who => walks.filter(({ by }) => by === who).length)).toEqual([8, 8, 4]);
  });

  it('looks as before: no piece of it comes, goes or moves', () => {
    const target = build(); expect(target.objects).toEqual(base.objects); expect(target.prefabs).toEqual(base.prefabs); expect(target.decks).toHaveLength(1);
  });

  it('may be published while people stand on it, and refuses what somebody has set down there', () => {
    const at = (x: number, y: number) => ({ x: (x + 0.5) * TILE_SIZE_FIXED, y: (y + 0.5) * TILE_SIZE_FIXED, spaceId: 0 }), box = { minX: left - 11, minY: way - 11, maxX: right + 11, maxY: way + 11 };
    const fates = (tables: Parameters<typeof rowsUnderMapChange>[2]) => rowsUnderMapChange(base, build(), tables, box, [left - 3, way + 1]).rows.map(({ table, fate }) => [table, fate]);
    expect(fates({ player_position: [{ identity: 'a', ...at(middle, way + 1) }], world_npc: [{ id: 1, kind: 'resident', ...at(middle + 1, way) }], world_placeable: [{ id: 2, tileX: middle - 1, tileY: way + 1, spaceId: 0 }] }))
      .toEqual([['world_placeable', 'blocked'], ['world_npc', 'stays'], ['player_position', 'stays']]);
  });

  it('can be taken back, and refuses a map without the bridge or with the deck already', () => {
    const target = build(), wrong = `is not at ${middle},${way}, or it is a deck already`;
    expect([terrainPlacementRefusal(base, target), terrainPlacementRefusal(target, base)]).toEqual([null, null]);
    expect(mapDocumentSemanticHash(parse(applyMapDocumentDelta(target, createMapDocumentDelta(target, base))))).toBe(mapDocumentSemanticHash(base));
    expect(() => build(target)).toThrow(wrong); expect(() => build(parse(JSON.stringify(createLiveIslandMapDocument())))).toThrow(wrong);
  });

  it('refuses a river that is shut below it', () => {
    const cells = { ...base.cells }; for (let x = left; x <= right; x += 1) cells[`${x},${way + 4}`] = { elevation: 0, surface: 'grass', biome: 'plains' };
    expect(() => build(parse(JSON.stringify({ ...base, cells })))).toThrow('does not run through');
  });

  it('is a step of the next release only until it is live, and needs no new picture', async () => { expect(RELEASE_STEPS.includes(`willow-${which}-deck` as never)).toBe(which === 'field'); expect((await CHANGES[`willow-${which}-deck`].pieces()).size).toBe(0); });
});

describe('the freight cart on the bridge to the field', () => {
  const base = stands(2), target = buildBridgeDeck(base, 'field'), onBridge = (map: MapDocumentV3) => cartRoadFaults(map).filter(fault => /^12[4-9],|^130,/u.test(fault));
  it('has its road over the deck from bank to bank, though the river runs below it', () => {
    const tiles = cartTiles().filter(([x, y]) => x >= 124 && x <= 130 && y > 425 && y < 435); expect(tiles.length).toBeGreaterThanOrEqual(14);
    for (const [x, y] of tiles) expect(resolvedMapBiomeAt(target, x, y)).toBe('freshwater');
    expect([onBridge(base), onBridge(target)]).toEqual([[], []]);
    expect(onBridge({ ...target, decks: [] })[0]).toContain('freshwater instead of paving');
  });

  it('is stopped by a deck that does not carry it, or lies higher than its road', () => {
    const [deck] = target.decks!;
    for (const other of [{ ...deck!, bears: 'horse' as const }, { ...deck!, height: 2 }]) expect(onBridge({ ...target, decks: [other] })[0]).toContain('a deck that does not carry the cart');
  });
});
