import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { bootstrapContentRegistry, createLiveIslandMapDocument, createMapDocumentDelta, mapDocumentSemanticHash, mapObjectCollisionCells, parseMapDocumentV3, activeSurvivalLandmarks, generateSurvivalProceduralDecorations, SURVIVAL_WORLD_SEED, TOPSIDE_SPACE_ID, type MapDocumentV3 } from '../packages/sim/src/index.js';
import { CHUNK_MANIFEST_MAX_LENGTH } from '../packages/sim/src/chunk-runtime.js';
import { wayBackFrom } from './map-change-make.js';
import { moveCinderAnvil } from './release-map/cinder-anvil.js';
import { manifestRoom } from './release-map/manifest-room.js';
import { hideGrownMushrooms, takePlacedMushrooms } from './release-map/mushrooms.js';
import { hiddenTreesStay, mergeLanes, words } from './release-map/merge.js';
import { quietRows } from './release-map/quiet-rows.js';
import { LANES, leftOutSteps, RELEASE_STEPS } from './release-map/steps.js';
import { CHANGES, parseOptions } from './willowharbour-village/publish.js';

const landmarks = activeSurvivalLandmarks(bootstrapContentRegistry(), TOPSIDE_SPACE_ID), parse = (json: string) => parseMapDocumentV3(json, landmarks);
const base = parse(JSON.stringify(createLiveIslandMapDocument()));
const hill = (map: MapDocumentV3, at: string, elevation: number): MapDocumentV3 => parse(JSON.stringify({ ...map, cells: { ...map.cells, [at]: { ...map.cells[at], surface: 'grass', biome: 'meadow', elevation } } }));
const lane = (name: string, map: MapDocumentV3) => ({ name, delta: createMapDocumentDelta(base, map) });

describe('the map of a release', () => {
  it('puts what every lane made onto one map, as if one had followed the other', () => {
    const west = hill(base, '100,400', 1), east = hill(base, '700,100', 1), both = hill(west, '700,100', 1);
    expect(mapDocumentSemanticHash(mergeLanes(base, [lane('west', west), lane('east', east)], parse))).toBe(mapDocumentSemanticHash(both));
    expect([...words(lane('west', west).delta).keys()]).toEqual(['cells 100,400']);
    // Both may bring the same thing, never two things for one place.
    expect(mapDocumentSemanticHash(mergeLanes(base, [lane('west', west), lane('again', west)], parse))).toBe(mapDocumentSemanticHash(west));
    expect(() => mergeLanes(base, [lane('west', west), lane('east', hill(base, '100,400', 2))], parse)).toThrow('west and east both change cells 100,400');
  });

  it('leaves a tree where the world has it when the map hides it', () => {
    // An earlier map took this tree out of the way of a river. Without that place the world would put it back into the water.
    const tree = { id: '274145', originTileX: 100, originTileY: 400, tileX: 97, tileY: 400 }, placed = (...resourcePlacements: (typeof tree)[]): MapDocumentV3 => parse(JSON.stringify({ ...base, resourcePlacements }));
    const live = placed(tree), bare = placed(), moved = placed({ ...tree, tileX: 96 }), hides = (map: MapDocumentV3): MapDocumentV3 => ({ ...map, generatedSuppressions: [...map.generatedSuppressions, 'resource-274145'].sort() });
    for (const made of [hides(bare), hides(moved)]) { const kept = hiddenTreesStay(live, made); expect(kept.resourcePlacements).toEqual([tree]); expect(kept.generatedSuppressions).toEqual(made.generatedSuppressions); }
    // A tree that nobody moved before it was hidden has no place on the map, and one that shows keeps its new one.
    expect(hiddenTreesStay(bare, hides(live)).resourcePlacements).toBeUndefined();
    expect(hiddenTreesStay(live, moved).resourcePlacements).toEqual(moved.resourcePlacements);
  });

  it('is one change for the world, over every island it touches and with every piece it needs', async () => {
    const { place, also = [], pieces } = CHANGES['release-map'], needed = await pieces();
    expect([place, ...also]).toEqual(LANES.map(one => one.place));
    for (const step of RELEASE_STEPS) for (const piece of await CHANGES[step].pieces()) expect(needed.has(piece), `${step}: ${piece}`).toBe(true);
    expect(parseOptions(['dir', '--host', 'http://127.0.0.1:38461', '--database', 'orchard-test', '--token-file', '/t', '--change', 'release-map']).change).toBe('release-map');
  });

  it('can leave a step out, by its name', () => {
    expect([...leftOutSteps(RELEASE_STEPS.join())]).toEqual(RELEASE_STEPS); expect(leftOutSteps(undefined).size).toBe(0);
    expect(() => leftOutSteps('ramps')).toThrow('names no step of this release: ramps');
    // Everything up to 0.113 is live.
    expect(() => leftOutSteps('woods')).toThrow('woods'); expect(() => leftOutSteps('country-house')).toThrow('country-house'); expect(() => leftOutSteps('old-drains')).toThrow('old-drains'); expect(() => leftOutSteps('mill-bridge')).toThrow('mill-bridge'); expect(() => leftOutSteps('castle')).toThrow('castle');
  });

  it('takes the mushrooms that were only scenery off the map, and nothing else', () => {
    const registry = bootstrapContentRegistry(), grown = generateSurvivalProceduralDecorations(SURVIVAL_WORLD_SEED, registry), mushrooms = grown.filter(({ kind }) => kind === 'nature_mushroom').map(({ id }) => `decoration-${id}`);
    const hidden = hideGrownMushrooms({ ...base, generatedSuppressions: ['decoration-1'] }, registry);
    expect(mushrooms.length).toBeGreaterThan(1_000); expect(new Set(hidden.generatedSuppressions)).toEqual(new Set(['decoration-1', ...mushrooms])); expect(hideGrownMushrooms(hidden, registry)).toBe(hidden);
    // The pickable ones stand in their places.
    const places = new Set(grown.filter(({ kind }) => kind === 'nature_mushroom').map(({ tileX, tileY }) => `${tileX},${tileY}`)), scattered = [...registry.resources.values()].filter(({ tags }) => tags.includes('resource.scattered')).flatMap(({ wild }) => wild!.sites);
    expect(scattered.filter(([, x, y]) => places.has(`${x},${y}`)).length).toBe(665);
    const object = { ...base.objects[0]!, id: 'one', prefabId: 'village-nature-cf-mushroom-03-sway' }, other = { ...object, id: 'two', prefabId: 'village-nature-cf-flower-03-sway' };
    expect(takePlacedMushrooms({ ...base, objects: [object, other] }).objects).toEqual([other]); const clear = { ...base, objects: [other] }; expect(takePlacedMushrooms(clear)).toBe(clear);
  });

  it('is made again for whatever a step plans around, and not because somebody took a step', () => {
    const npc = { id: 7, kind: 'cow', x: 900, y: 900, homeX: 512, homeY: 768, chunkX: 1, chunkY: 1, spaceId: 0, facing: 'left', authorityTick: 5, residentAction: '' }, day = {
      world_npc: [npc, { ...npc, id: 8, kind: 'farmer_bob', residentAction: 'walking' }, { ...npc, id: 9, kind: 'horse' }, { ...npc, id: 10, kind: 'boat' }, { ...npc, id: 11, kind: 'horse', rider: [0, ['0xb']] }],
      world_resource: [{ id: 1, kind: 'tree_oak', tileX: 4, tileY: 5, spaceId: 0, growthStage: 3, health: 9 }], world_crop: [{ id: 2, tileX: 8, tileY: 8, growthTicks: 1 }], player_position: [{ identity: ['0xa'], x: 40, y: 50, facing: 'up', authorityTick: 1, spaceId: 0 }] };
    type Table = keyof typeof day;
    const same = JSON.stringify(quietRows(day)), changed = (table: Table, nth: number, change: object) => JSON.stringify(quietRows({ ...day, [table]: day[table].map((row, i) => i === nth ? { ...row, ...change } : row) })) !== same;
    for (const [table, nth, change] of [['world_npc', 0, { x: 1, y: 2, chunkX: 0, facing: 'up', authorityTick: 6 }], ['world_npc', 1, { x: 1, residentAction: 'talking' }], ['world_npc', 1, { x: 1, spaceId: 65526, residentAction: 'service' }], ['world_npc', 1, { x: 1, spaceId: 65526, residentAction: '' }], ['world_npc', 2, { x: 1, facing: 'up', authorityTick: 9 }], ['world_resource', 0, { health: 1 }], ['world_crop', 0, { growthTicks: 2 }], ['player_position', 0, { authorityTick: 2, facing: 'left' }]] as const) expect(changed(table, nth, change), `${table} ${JSON.stringify(change)}`).toBe(false);
    for (const [table, nth, change] of [['world_npc', 0, { homeX: 1 }], ['world_npc', 2, { homeX: 1 }], ['world_npc', 4, { x: 1 }], ['world_npc', 3, { x: 1 }], ['world_npc', 3, { facing: 'up' }], ['world_resource', 0, { tileX: 5 }], ['world_resource', 0, { growthStage: 2 }], ['world_crop', 0, { tileX: 9 }], ['player_position', 0, { x: 41 }]] as const) expect(changed(table, nth, change), `${table} ${JSON.stringify(change)}`).toBe(true);
    // The world names rows in any order; everybody is still there.
    expect(JSON.stringify(quietRows({ ...day, world_npc: [...day.world_npc].reverse() }))).toBe(same); expect(quietRows(day).world_npc).toHaveLength(5);
  });

  it('says before the release how full the chunk manifest is, warns early and refuses what the world refuses', () => {
    expect(manifestRoom('x'.repeat(74), 100)).toBe('the chunk manifest has 74 of 100 characters (74 %)');
    expect(manifestRoom('x'.repeat(75), 100)).toMatch(/^WARNING: .*75 of 100/u); expect(manifestRoom('x'.repeat(100), 100)).toMatch(/^WARNING/u);
    expect(() => manifestRoom('x'.repeat(101), 100)).toThrow('chunk_manifest_too_large');
    expect(() => manifestRoom(' '.repeat(CHUNK_MANIFEST_MAX_LENGTH + 1))).toThrow('chunk_manifest_too_large');
  });
});

// Run against the offline candidate after the release lanes have been combined.
const candidate = process.env['ORCHARD_RELEASE_MAP'];
describe.skipIf(!candidate)('Village and camp sites on the release candidate', () => {
  const map = candidate ? parse(readFileSync(candidate, 'utf8')) : base;
  it('moves just the anvil, refuses an occupied destination and can put it back (BUG-234)', () => {
    const anvil = map.objects.find(o => o.id === 'cinder-gate-anvil-727-115')!;
    const before = { ...map, objects: map.objects.map(o => o === anvil ? { ...o, tileY: 115 } : o) };
    expect(() => moveCinderAnvil(before, { world_resource: [{ id: 1, tileX: 727, tileY: 114, spaceId: 0 }] })).toThrow('not free');
    const moved = moveCinderAnvil(before, {});
    expect(moved.objects.find(o => o.id === anvil.id)).toEqual({ ...anvil, tileY: 114 });
    expect(moveCinderAnvil(moved, {})).toBe(moved);
    expect(mapDocumentSemanticHash(wayBackFrom(moved, before))).toBe(mapDocumentSemanticHash(before));
  }, 60_000);

  it('has a single object at the old hedge and no duplicate hedges (BUG-006)', () => {
    const objects = map.objects.filter(object => object.enabled);
    expect(objects.filter(({ tileX, tileY }) => tileX === 127 && tileY === 400)).toHaveLength(1);
    const hedges = objects.filter(({ prefabId }) => prefabId.includes('hedge'));
    expect(hedges.length).toBeGreaterThan(0);
    const sites = hedges.map(({ tileX, tileY, elevation }) => `${tileX},${tileY},${elevation}`);
    expect(new Set(sites).size).toEqual(sites.length);
  });
  it('keeps the streetlamp clear of the carpenter’s foundation (BUG-008)', () => {
    const solid = (id: string) => mapObjectCollisionCells(map, map.objects.find(object => object.id === id)!)
      .filter(cell => cell.collisionMask !== 0);
    const foundation = solid('hearth-village-carpenter'), lamp = solid('hearth-scenery-145-404');
    expect(foundation.length).toBeGreaterThan(0);
    expect(lamp.length).toBeGreaterThan(0);
    for (const a of foundation) for (const b of lamp) {
      if (a.tileX === b.tileX && a.tileY === b.tileY && a.elevation === b.elevation) {
        expect(a.collisionMask & b.collisionMask).toBe(0);
      }
    }
  });
});
