import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  activeSurvivalLandmarks, applyMapDocumentDelta, bootstrapContentRegistry, createLiveIslandMapDocument, createMapDocumentDelta,
  mapDocumentSemanticHash, parseMapDocumentV3, terrainPlacementRefusal, TOPSIDE_SPACE_ID,
} from '../packages/sim/src/index.js';
import { createIslandWalker } from '../packages/engine/src/island-walker.js';
import type { ArtEntry } from './small-place.js';
import { BROOK_HATCH, buildDrainsHatches, inHatchesSite, SMITHY_HATCH } from './willowharbour-village/drains-hatches.js';
import { buildOldDrains, GREAT_BARREL, GREEN_HATCH, inDrainsSite, OLD_DRAINS_PIECES, OLD_DRAINS_THINGS, QUAY_HATCH } from './willowharbour-village/old-drains.js';

const registry = bootstrapContentRegistry(), landmarks = activeSurvivalLandmarks(registry, TOPSIDE_SPACE_ID);
const parse = (json: string) => parseMapDocumentV3(json, landmarks);
const art = JSON.parse(readFileSync(new URL('../packages/assets/generated/asset-registry.json', import.meta.url), 'utf8')) as { revision: string; assets: ArtEntry[] };
const artOf = (name: string) => art.assets.find(entry => entry.name === name)!;
/** Level paving round the three places, as the village has it. */
const near = (x: number, y: number) => OLD_DRAINS_THINGS.some(({ at: [a, b] }) => Math.abs(x - a) <= 4 && Math.abs(y - b) <= 4);
const base = (() => {
  const map = parse(JSON.stringify(createLiveIslandMapDocument())), cells = { ...map.cells };
  for (let y = 388; y <= 410; y += 1) for (let x = 155; x <= 214; x += 1) if (near(x, y)) cells[`${x},${y}`] = { elevation: 0, surface: 'stone', biome: 'paving' };
  return parse(JSON.stringify({ ...map, cells, objects: map.objects.filter(({ tileX, tileY }) => !near(tileX, tileY)) }));
})();
const build = (tables = {}, map = base) => buildOldDrains(map, tables, registry, artOf, art.revision);

describe('the old drains map step', () => {
  it('puts both hatches and the barrel down and can be undone', () => {
    const target = parse(JSON.stringify(build().document));
    expect([terrainPlacementRefusal(base, target), terrainPlacementRefusal(target, base)]).toEqual([null, null]);
    expect(target.cells).toEqual(base.cells);
    expect(target.objects.filter(({ id }) => id.startsWith('old-drains-'))).toHaveLength(3);
    const undo = createMapDocumentDelta(target, base);
    expect(mapDocumentSemanticHash(parse(applyMapDocumentDelta(target, undo)))).toBe(mapDocumentSemanticHash(base));
  });

  it('keeps every tile round them open', () => {
    const { walk } = createIslandWalker(parse(JSON.stringify(build().document)));
    for (const [x, y] of [QUAY_HATCH, GREEN_HATCH]) {
      expect(walk(x, y + 1, 0, -1), `down the hatch at ${x},${y}`).toBe(true);
      const start = [x, y + 1] as const, seen = new Set([start.join(',')]), queue: (readonly [number, number])[] = [start];
      for (const [a, b] of queue) for (const [dx, dy] of [[0, -1], [1, 0], [0, 1], [-1, 0]] as const) {
        const id = `${a + dx},${b + dy}`; if (seen.has(id) || Math.abs(a + dx - x) > 3 || Math.abs(b + dy - y) > 3 || !walk(a, b, dx, dy)) continue;
        seen.add(id); queue.push([a + dx, b + dy]);
      }
      for (let b = y - 3; b <= y + 3; b += 1) for (let a = x - 3; a <= x + 3; a += 1) if (!inDrainsSite(a, b)) expect(seen.has(`${a},${b}`), `${a},${b}`).toBe(true);
    }
    expect(walk(GREAT_BARREL[0], GREAT_BARREL[1] + 1, 0, -1)).toBe(false);
  });

  it('refuses when somebody has settled there, beside other things, off the paving and when it is built twice', () => {
    expect(() => build({ world_chest: [{ id: 1, spaceId: 0, tileX: 203, tileY: 401 }] })).toThrow('somebody has settled');
    const crate = build().document.objects.find(({ id }) => id.includes('great-barrel'))!;
    const crowded = build().document; expect(() => build({}, { ...base, prefabs: crowded.prefabs, objects: [...base.objects, { ...crate, id: 'cargo' }] })).toThrow('cargo stands on the ground');
    expect(() => build({}, { ...base, cells: { ...base.cells, '162,396': { elevation: 0, surface: 'grass', biome: 'meadow' } } } as typeof base)).toThrow('no level paving');
    expect(() => build({}, build().document)).toThrow('already built');
  });

  it('knows its pieces and leads down and up again', () => {
    const known = new Set([...registry.objects.values()].map(({ components }) => components.sprite?.asset as string));
    expect(OLD_DRAINS_PIECES.filter(name => !known.has(name))).toEqual([]);
    const { portals = [], ...space } = registry.spaces.get('space:old_drains_ways')!;
    expect([...registry.spaces.values()].filter(({ spaceId }) => spaceId === space.spaceId)).toHaveLength(1);
    for (const [x, y] of [QUAY_HATCH, GREEN_HATCH, BROOK_HATCH, SMITHY_HATCH]) {
      expect(portals.filter(({ fromTileX, fromTileY, toSpace }) => fromTileX === x && fromTileY === y && toSpace === space.id)).toHaveLength(1);
      expect(portals.filter(({ toTileX, toTileY, fromSpace }) => toTileX === x && toTileY === y + 1 && fromSpace === space.id)).toHaveLength(1);
    }
  });

  it('puts two more hatches down in the grass, by the brook and behind the smithy', () => {
    const cells = { ...base.cells }, beside = (x: number, y: number) => [BROOK_HATCH, SMITHY_HATCH].some(([a, b]) => Math.abs(x - a) <= 4 && Math.abs(y - b) <= 4);
    for (const [a, b] of [BROOK_HATCH, SMITHY_HATCH]) for (let y = b - 4; y <= b + 4; y += 1) for (let x = a - 4; x <= a + 4; x += 1) cells[`${x},${y}`] = { elevation: 0, surface: 'grass', biome: 'meadow' };
    const ground = parse(JSON.stringify({ ...base, cells, objects: base.objects.filter(({ tileX, tileY }) => !beside(tileX, tileY)) }));
    const make = (tables = {}, map = ground) => buildDrainsHatches(map, tables, registry, artOf, art.revision), target = parse(JSON.stringify(make().document));
    expect(target.objects.filter(({ id }) => id.startsWith('drains-hatches-')).map(({ tileX, tileY }) => [tileX, tileY])).toEqual([[...BROOK_HATCH], [...SMITHY_HATCH]]);
    expect(target.cells).toEqual(ground.cells);
    expect(mapDocumentSemanticHash(parse(applyMapDocumentDelta(target, createMapDocumentDelta(target, ground))))).toBe(mapDocumentSemanticHash(ground));
    const { walk } = createIslandWalker(target);
    for (const [x, y] of [BROOK_HATCH, SMITHY_HATCH]) { expect(walk(x, y + 1, 0, -1)).toBe(true); expect([inHatchesSite(x, y), inHatchesSite(x + 1, y), inHatchesSite(x, y + 1)]).toEqual([true, true, false]); }
    expect(() => make({ world_chest: [{ id: 1, spaceId: 0, tileX: 133, tileY: 376 }] })).toThrow('somebody has settled');
    expect(() => make({}, { ...ground, cells: { ...ground.cells, [`${SMITHY_HATCH[0]},${SMITHY_HATCH[1] + 1}`]: { elevation: 1, surface: 'grass', biome: 'meadow' } } } as typeof ground)).toThrow('no level ground');
  });
});
