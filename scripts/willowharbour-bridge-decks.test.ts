import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  activeSurvivalLandmarks, applyMapDocumentDelta, bootstrapContentRegistry, createLiveIslandMapDocument, createMapDocumentDelta, layBridge, mapDocumentSemanticHash, parseMapDocumentV3,
  resolvedMapBiomeAt, terrainPlacementRefusal, TILE_SIZE_FIXED, TOPSIDE_SPACE_ID, withBridge, type MapDocumentV3,
} from '../packages/sim/src/index.js';
import { createIslandWalker } from '../packages/engine/src/island-walker.js';
import { rowsUnderMapChange } from '../packages/engine/src/map-change-rows.js';
import { RELEASE_STEPS } from './release-map/steps.js';
import type { ArtEntry } from './small-place.js';
import { buildBridgeDeck } from './willowharbour-village/bridge-decks.js';
import { CROSSINGS } from './willowharbour-village/bridges.js';
import { CHANGES } from './willowharbour-village/publish.js';

const landmarks = activeSurvivalLandmarks(bootstrapContentRegistry(), TOPSIDE_SPACE_ID), parse = (json: string): MapDocumentV3 => parseMapDocumentV3(json, landmarks);
const art = JSON.parse(readFileSync(new URL('../packages/assets/generated/asset-registry.json', import.meta.url), 'utf8')) as { revision: string; assets: ArtEntry[] };
/** The brick bridge as it has stood since 0.108: its way took the place of the river, which is only drawn below it. */
const base = (() => {
  const map = parse(JSON.stringify(createLiveIslandMapDocument())), cells = { ...map.cells }, near = (x: number, y: number) => x >= 125 && x <= 155 && y >= 365 && y <= 395, plan = CROSSINGS[0]!;
  for (let y = 365; y <= 395; y += 1) for (let x = 125; x <= 155; x += 1) cells[`${x},${y}`] = x >= 137 && x <= 143 ? { elevation: 0, surface: 'water', biome: 'freshwater' }
    : y === 379 || y === 380 ? { elevation: 0, surface: 'stone', biome: 'paving', parts: [{ slot: 'surface', family: 'village_brick' }] } : { elevation: 0, surface: 'grass', biome: 'plains' };
  const free = parse(JSON.stringify({ ...map, cells, objects: map.objects.filter(({ tileX, tileY }) => !near(tileX, tileY)) }));
  const laid = layBridge(free, plan, name => ({ assetId: art.assets.find(entry => entry.name === name)!.assetId, revision: art.revision }), 'willow-1'); if (!laid.ok) throw new Error(laid.why);
  const stands = withBridge(free, laid.change), way = { ...stands.cells };
  for (const { layer, tileX, tileY } of laid.change.added) if (layer === 'ground' && tileX >= 137 && tileX <= 143) way[`${tileX},${tileY}`] = { elevation: 0, surface: 'stone', biome: 'paving', parts: [{ slot: 'water', family: 'freshwater' }] };
  return parse(JSON.stringify({ ...stands, cells: way, decks: undefined }));
})();
const build = (map = base): MapDocumentV3 => parse(JSON.stringify(buildBridgeDeck(map, 'brick')));
const walkOver = (map: MapDocumentV3): number => { const { walk } = createIslandWalker(map); let x = 134; while (x < 146 && walk(x, 380, 1, 0) && walk(x + 1, 380, -1, 0)) x += 1; return x; };
const water = (map: MapDocumentV3, x: number): number => { let y = 375; while (y < 385 && resolvedMapBiomeAt(map, x, y + 1) === 'freshwater') y += 1; return y; };

describe('the brick bridge of Willowharbour as a deck (BUG-218)', () => {
  it('lets the river and its boats through below, where they stopped on the back wall, and people over it as before', () => {
    const target = build();
    expect([137, 140, 143].map(x => [water(base, x), water(target, x)])).toEqual([[378, 385], [378, 385], [378, 385]]);
    expect([walkOver(base), walkOver(target)]).toEqual([146, 146]);
    const { walk } = createIslandWalker(target); expect([walk(140, 379, 0, -1), walk(140, 380, 0, 1)]).toEqual([false, false]);
  });

  it('looks as before: no piece of it comes, goes or moves', () => {
    const target = build(); expect(target.objects).toEqual(base.objects); expect(target.prefabs).toEqual(base.prefabs); expect(target.decks).toHaveLength(1);
  });

  it('may be published while people stand on it, and refuses what somebody has set down there', () => {
    const at = (x: number, y: number) => ({ x: (x + 0.5) * TILE_SIZE_FIXED, y: (y + 0.5) * TILE_SIZE_FIXED, spaceId: 0 }), box = { minX: 126, minY: 366, maxX: 154, maxY: 394 };
    const fates = (tables: Parameters<typeof rowsUnderMapChange>[2]) => rowsUnderMapChange(base, build(), tables, box, [134, 380]).rows.map(({ table, fate }) => [table, fate]);
    expect(fates({ player_position: [{ identity: 'a', ...at(140, 380) }], world_npc: [{ id: 1, kind: 'resident', ...at(141, 379) }], world_placeable: [{ id: 2, tileX: 139, tileY: 380, spaceId: 0 }] }))
      .toEqual([['world_placeable', 'blocked'], ['world_npc', 'stays'], ['player_position', 'stays']]);
  });

  it('can be taken back, and refuses a map without the bridge or with the deck already', () => {
    const target = build();
    expect([terrainPlacementRefusal(base, target), terrainPlacementRefusal(target, base)]).toEqual([null, null]);
    expect(mapDocumentSemanticHash(parse(applyMapDocumentDelta(target, createMapDocumentDelta(target, base))))).toBe(mapDocumentSemanticHash(base));
    expect(() => build(target)).toThrow('is not at 140,379, or it is a deck already'); expect(() => build(parse(JSON.stringify(createLiveIslandMapDocument())))).toThrow('is not at 140,379');
  });

  it('refuses a river that is shut below it', () => {
    const cells = { ...base.cells }; for (let x = 137; x <= 143; x += 1) cells[`${x},383`] = { elevation: 0, surface: 'grass', biome: 'plains' };
    expect(() => build(parse(JSON.stringify({ ...base, cells })))).toThrow('does not run through');
  });

  it('is a step of the release and needs no new picture', async () => { expect(RELEASE_STEPS).toContain('willow-brick-deck'); expect((await CHANGES['willow-brick-deck'].pieces()).size).toBe(0); });
});
