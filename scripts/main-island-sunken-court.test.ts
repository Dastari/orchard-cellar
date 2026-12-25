import { chunkMapRecordsReach } from '@orchard/engine/chunk-map-records';
import { mapRecordsExtent } from '@orchard/engine/map-records-extent';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  activeSurvivalLandmarks, applyMapDocumentDelta, bootstrapContentRegistry, createLiveIslandMapDocument, createMapDocumentDelta, isClockLampAsset,
  mapDocumentSemanticHash, parseMapDocumentV3, surveyMapDocument, terrainPlacementRefusal, TOPSIDE_SPACE_ID,
} from '../packages/sim/src/index.js';
import { highFires } from '../packages/engine/src/high-fires.js';
import { createIslandWalker } from '../packages/engine/src/island-walker.js';
import { buildSunkenCourt, isCourtTrail, SUNKEN_COURT_DOOR, SUNKEN_COURT_DOORSTEP, SUNKEN_COURT_FRAME, SUNKEN_COURT_GOALS, SUNKEN_COURT_PIECES, SUNKEN_COURT_THINGS } from './main-island/sunken-court.js';
import { RELEASE_STEPS } from './release-map/steps.js';
import type { ArtEntry } from './small-place.js';

const registry = bootstrapContentRegistry(), landmarks = activeSurvivalLandmarks(registry, TOPSIDE_SPACE_ID);
const parse = (json: string) => parseMapDocumentV3(json, landmarks);
const art = JSON.parse(readFileSync(new URL('../packages/assets/generated/asset-registry.json', import.meta.url), 'utf8')) as { revision: string; assets: ArtEntry[] };
const artOf = (name: string) => art.assets.find(entry => entry.name === name)!;
/** Level desert, as the live island has it there. */
const base = (() => {
  const map = parse(JSON.stringify(createLiveIslandMapDocument())), cells = { ...map.cells }, { minX, minY, maxX, maxY } = SUNKEN_COURT_FRAME;
  for (let y = minY; y <= maxY; y += 1) for (let x = minX; x <= maxX; x += 1) cells[`${x},${y}`] = { elevation: 0, surface: 'sand', biome: 'desert' };
  return parse(JSON.stringify({ ...map, cells, objects: map.objects.filter(({ tileX, tileY }) => tileX < minX || tileX > maxX || tileY < minY || tileY > maxY) }));
})();
const build = (tables = {}, map = base) => buildSunkenCourt(map, tables, registry, artOf, art.revision);
const tree = (id: number, tileX: number, tileY: number, kind = 'tree_oak') => ({ id, kind, tileX, tileY, spaceId: 0, growthStage: 3 });

describe('the sunken court map step', () => {
  it('lays the court and its trail, takes the wild trees on it away and can be undone', () => {
    const built = build({ world_resource: [tree(1, 303, 444), tree(2, 292, 462)] }), target = parse(JSON.stringify(built.document));
    expect([terrainPlacementRefusal(base, target), terrainPlacementRefusal(target, base)]).toEqual([null, null]);
    const box = { minX: SUNKEN_COURT_FRAME.minX - 4, minY: SUNKEN_COURT_FRAME.minY - 4, maxX: SUNKEN_COURT_FRAME.maxX + 4, maxY: SUNKEN_COURT_FRAME.maxY + 4 };
    expect(surveyMapDocument(target, box)).toEqual(surveyMapDocument(base, box));
    expect(target.objects.filter(({ id }) => id.startsWith('sunken-court-'))).toHaveLength(SUNKEN_COURT_THINGS.length);
    expect([target.generatedSuppressions.includes('resource-1'), target.generatedSuppressions.includes('resource-2')]).toEqual([true, false]);
    expect(built.trail).toBeGreaterThan(20);
    expect(target.cells['303,455']?.parts).toEqual(expect.arrayContaining([{ slot: 'path:trodden', family: 'any' }]));
    const undo = createMapDocumentDelta(target, base);
    expect(mapDocumentSemanticHash(parse(applyMapDocumentDelta(target, undo)))).toBe(mapDocumentSemanticHash(base));
  });

  it('lets people walk down the stair to the door, and nowhere else over the rim', () => {
    const { walk } = createIslandWalker(parse(JSON.stringify(build().document))), start = [293, 456] as const, { minX, minY, maxX, maxY } = SUNKEN_COURT_FRAME;
    const reach = (shut: (x: number, y: number) => boolean) => {
      const seen = new Set([start.join(',')]), queue: (readonly [number, number])[] = [start];
      for (const [x, y] of queue) for (const [dx, dy] of [[0, -1], [1, 0], [0, 1], [-1, 0]] as const) {
        const nx = x + dx, ny = y + dy, id = `${nx},${ny}`;
        if (seen.has(id) || nx < minX || nx > maxX || ny < minY || ny > maxY || shut(nx, ny) || !walk(x, y, dx, dy) || !walk(nx, ny, -dx, -dy)) continue;
        seen.add(id); queue.push([nx, ny]);
      }
      return seen;
    };
    const open = reach(() => false);
    expect(SUNKEN_COURT_GOALS.filter(({ at }) => !open.has(at.join(','))).map(({ what }) => what)).toEqual([]);
    expect(reach((x, y) => y === 451 && x >= 301 && x <= 305).has(SUNKEN_COURT_DOOR.join(','))).toBe(false);
    expect(isCourtTrail(303, 455)).toBe(true);
  });

  it('reaches no further with its pictures and lights than a window of chunks sees', () => {
    const document = parse(JSON.stringify(build().document));
    expect(chunkMapRecordsReach(document.prefabs, registry, 6, mapRecordsExtent(document)).fits).toBe(true);
  });

  it('refuses when somebody has settled there, for a fruit tree, on other ground and when it is built twice', () => {
    expect(() => build({ world_chest: [{ id: 1, spaceId: 0, tileX: 303, tileY: 448 }] })).toThrow('somebody has settled');
    expect(() => build({ world_resource: [tree(3, 303, 448, 'tree_apple')] })).toThrow('needs another place first');
    expect(() => build({}, { ...base, cells: { ...base.cells, '303,448': { elevation: 1, surface: 'sand', biome: 'desert' } } } as typeof base)).toThrow('not level and dry');
    expect(() => build({}, build().document)).toThrow('already built');
  });

  it('knows all its pieces, burns its lights at night and has its door where the ground is open', () => {
    const known = new Set([...registry.objects.values()].map(({ components }) => components.sprite?.asset as string));
    expect(SUNKEN_COURT_PIECES.filter(name => !known.has(name))).toEqual([]);
    expect([isClockLampAsset('building_sunken_court'), highFires('building_sunken_court').length > 0, isClockLampAsset('prop_sunken_court_lamp'), isClockLampAsset('prop_sunken_court_candles')]).toEqual([true, true, true, true]);
    const space = registry.spaces.get('space:sunken_court')!, portal = (kind: string) => space.portals?.find(({ portalKind }) => portalKind === kind);
    expect([...registry.spaces.values()].filter(({ spaceId }) => spaceId === space.spaceId)).toHaveLength(1);
    expect([portal('sunken_court_enter')?.fromTileX, portal('sunken_court_enter')?.fromTileY]).toEqual(SUNKEN_COURT_DOOR);
    expect([portal('sunken_court_exit')?.toTileX, portal('sunken_court_exit')?.toTileY]).toEqual(SUNKEN_COURT_DOORSTEP);
    expect(RELEASE_STEPS).toContain('sunken-court');
  });
});
