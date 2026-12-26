import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  activeSurvivalLandmarks, applyMapDocumentDelta, bootstrapContentRegistry, createLiveIslandMapDocument, createMapDocumentDelta,
  mapDocumentSemanticHash, parseMapDocumentV3, roomPlanCollisionForSpace, terrainPlacementRefusal, TILE_SIZE_FIXED, TOPSIDE_SPACE_ID, positionCollides,
} from '../packages/sim/src/index.js';
import { homeFaults } from '../packages/sim/src/living/harbour.js';
import { createIslandWalker } from '../packages/engine/src/island-walker.js';
import { RELEASE_STEPS } from './release-map/steps.js';
import { buildSmallPlace, type ArtEntry } from './small-place.js';
import { BAKERY_DOOR, buildHomes, HOMES, HOMES_GOALS, HOMES_PIECES, HOMES_THINGS, inHomesSite, isWorn, LAMP, LOG, SCHOOL_DOOR } from './willowharbour-village/homes-two.js';

const registry = bootstrapContentRegistry(), landmarks = activeSurvivalLandmarks(registry, TOPSIDE_SPACE_ID);
const parse = (json: string) => parseMapDocumentV3(json, landmarks);
const art = JSON.parse(readFileSync(new URL('../packages/assets/generated/asset-registry.json', import.meta.url), 'utf8')) as { revision: string; assets: ArtEntry[] };
const artOf = (name: string) => art.assets.find(entry => entry.name === name)!;
/** Level grass from the river to the archive with the big log and a lamp in the yard, and round the end of the landing stage, as the village has it. */
const village = (x: number, y: number) => x >= 138 && x <= 176 && y >= 364 && y <= 400, near = (x: number, y: number) => village(x, y) || (x >= 210 && x <= 222 && y >= 396 && y <= 404);
const base = (() => {
  const map = parse(JSON.stringify(createLiveIslandMapDocument())), cells = { ...map.cells };
  for (let y = 364; y <= 404; y += 1) for (let x = 138; x <= 222; x += 1) if (near(x, y)) cells[`${x},${y}`] = { elevation: 0, surface: 'grass', biome: 'meadow' };
  const bare = parse(JSON.stringify({ ...map, cells, objects: map.objects.filter(({ tileX, tileY }) => !near(tileX, tileY)) }));
  const { document } = buildSmallPlace(bare, bare.cells, {}, registry, artOf, art.revision, { ...HOMES, mark: 'log-', things: [{ art: 'prop_garden_bench', at: [147, 389] }, { art: 'prop_garden_bench', at: [149, 396] }], site: () => true });
  return parse(JSON.stringify({ ...document, objects: document.objects.map(thing => !thing.id.startsWith('log-') ? thing : { ...thing, id: thing.tileX === 147 ? LOG.id : LAMP.id }) }));
})();
const build = (tables = {}, map = base) => buildHomes(map, tables, registry, artOf, art.revision);

describe('the new homes of Willowharbour', () => {
  it('puts both houses and their things down, moves the log and a lamp and can be undone', () => {
    const target = parse(JSON.stringify(build().document));
    expect([terrainPlacementRefusal(base, target), terrainPlacementRefusal(target, base)]).toEqual([null, null]);
    expect(target.objects.filter(({ id }) => id.startsWith('village-homes-'))).toHaveLength(HOMES_THINGS.length);
    for (const { id, to } of [LOG, LAMP]) expect(target.objects.find(thing => thing.id === id)).toMatchObject({ tileX: to[0], tileY: to[1] });
    expect(Object.keys(target.cells).filter(at => JSON.stringify(target.cells[at]) !== JSON.stringify(base.cells[at])).every(at => { const [x, y] = at.split(',').map(Number) as [number, number]; return isWorn(x, y) && near(x, y); })).toBe(true);
    const undo = createMapDocumentDelta(target, base);
    expect(mapDocumentSemanticHash(parse(applyMapDocumentDelta(target, undo)))).toBe(mapDocumentSemanticHash(base));
  });

  it('leaves a way to both doors and to everything that stands round them', () => {
    const { walk } = createIslandWalker(parse(JSON.stringify(build().document))), starts = [[154, 380], [212, 400]] as const, seen = new Set(starts.map(start => start.join(','))), queue: (readonly [number, number])[] = [...starts];
    for (const [x, y] of queue) for (const [a, b] of [[0, -1], [1, 0], [0, 1], [-1, 0]] as const) {
      const id = `${x + a},${y + b}`; if (seen.has(id) || !near(x + a, y + b) || !walk(x, y, a, b)) continue;
      seen.add(id); queue.push([x + a, y + b]);
    }
    for (const tile of HOMES_GOALS) expect(seen.has(tile.join(',')), tile.join(',')).toBe(true);
    // Two people, or a horse with a cart, pass between the yard of the bakery and the log.
    for (let y = 392; y <= 393; y += 1) for (let x = 144; x <= 151; x += 1) expect(seen.has(`${x},${y}`), `${x},${y}`).toBe(true);
  });

  it('can be made again after an undo, which leaves the trodden way at an open door', () => {
    const target = parse(JSON.stringify(build().document)), [x, y] = SCHOOL_DOOR, left = [`${x},${y}`, `${x},${y + 1}`];
    for (const at of left) expect(target.cells[at]?.parts?.[0]?.family, at).toBe('village_worn');
    const after = parse(JSON.stringify({ ...base, cells: { ...base.cells, ...Object.fromEntries(left.map(at => [at, target.cells[at]])) } }));
    expect(mapDocumentSemanticHash(parse(JSON.stringify(build({}, after).document)))).toBe(mapDocumentSemanticHash(target));
    // Other ground than this way still stops it, and so does a slope with the way on it.
    for (const cell of [{ elevation: 0, surface: 'stone', parts: [{ slot: 'surface', family: 'village_setts' }], biome: 'paving' }, { ...target.cells[left[0]!], elevation: 1 }])
      expect(() => build({}, { ...base, cells: { ...base.cells, [left[0]!]: cell } } as typeof base)).toThrow('no level grass');
  });

  it('refuses when somebody has settled there, on a slope and when it is built twice', () => {
    expect(() => build({ world_chest: [{ id: 1, spaceId: 0, tileX: 160, tileY: 377 }] })).toThrow('somebody has settled');
    expect(() => build({}, { ...base, cells: { ...base.cells, '163,379': { elevation: 1, surface: 'grass', biome: 'meadow' } } } as typeof base)).toThrow('no level grass');
    expect(() => build({}, { ...base, objects: base.objects.filter(({ id }) => id !== LOG.id) })).toThrow('not where this step knows it');
    expect(() => build({}, build().document)).toThrow('already built');
  });

  it('knows its pieces, and both doors lead in and out', () => {
    const known = new Set([...registry.objects.values()].map(({ components }) => components.sprite?.asset as string));
    expect(HOMES_PIECES.filter(name => !known.has(name))).toEqual([]);
    for (const [id, [x, y]] of [['space:willow_bakery', BAKERY_DOOR], ['space:willow_school', SCHOOL_DOOR]] as const) {
      const { portals = [] } = registry.spaces.get(id)!;
      expect(portals.filter(({ fromTileX, fromTileY, toSpace }) => fromTileX === x && fromTileY === y && toSpace === id)).toHaveLength(1);
      expect(portals.filter(({ toTileX, toTileY, fromSpace }) => toTileX === x && toTileY === y + 1 && fromSpace === id)).toHaveLength(1);
      expect(inHomesSite(x, y)).toBe(true);
    }
    expect(RELEASE_STEPS).not.toContain('village-homes');
  });

  it('gives everybody who lives there a bed, and a free tile to work on', () => {
    const people = [...registry.npcs.values()].filter(({ id }) => /^npc:(?:bakery|school)_/u.test(id)), centre = (tile: number) => tile * TILE_SIZE_FIXED + TILE_SIZE_FIXED / 2;
    expect(people).toHaveLength(5);
    expect(homeFaults(registry).filter(({ person }) => people.some(({ id }) => id === person))).toEqual([]);
    for (const { id, home } of people) if (home.spaceId !== TOPSIDE_SPACE_ID) expect(positionCollides({ x: centre(home.tileX), y: centre(home.tileY) }, roomPlanCollisionForSpace(registry, home.spaceId)!), id).toBe(false);
  });
});
