import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { bootstrapContentRegistry, createEmptyMapDocument, HEARTH_ISLANDS, isClockLampAsset, mapObjectCollisionObstacles, migrateMapDocumentV2, normalizeMapDocumentV3, objectBounds, surveyMapDocument, terrainPlacementRefusal, type MapDocumentV3, type MapPrefabDocumentV2 } from '../packages/sim/src/index.js';
import { chunkMapRecordsReach } from '../packages/engine/src/chunk-map-records.js';
import { buildHero, groundMark, heroPieces, type HeroArt, type HeroFacts } from './willowharbour-village/heroes.js';
import { CHANGES, parseOptions, sameMap } from './willowharbour-village/publish.js';

const PLACES = ['green', 'harbour'] as const, facts = Object.fromEntries(PLACES.map(place => [place, JSON.parse(readFileSync(new URL(`./willowharbour-village/heroes/${place}.json`, import.meta.url), 'utf8')) as HeroFacts])) as Record<(typeof PLACES)[number], HeroFacts>;
const old = (name: string): MapPrefabDocumentV2 => ({
  schemaVersion: 2, kind: 'map_prefab', id: `old-${name.replaceAll('_', '-')}`, title: name, width: 1, height: 1, tileSize: 16, pivot: { tileX: 0, tileY: 0 }, revision: 1, assetRegistryRevision: 'art', tags: [], collection: { id: 'village', label: 'Village', color: '#d8b38a' }, behaviors: [{ kind: 'static' }], cells: [],
  placements: [{ id: 'visual', assetId: 1, assetName: name, visual: { kind: 'state', name: 'base', frameIndex: 0 }, tileX: 0, tileY: 0, elevation: 0, layer: 'object', quarterTurns: 0, flipX: false }],
});
/** Flat grass with every old piece where the facts expect it, and one bench on the ground that rises. */
function village(place: HeroFacts): MapDocumentV3 {
  const pieces = [...place.swaps, ...place.gone, ...place.moved], names = [...new Set([...pieces.map(({ was }) => was), 'prop_village_bench_north'])];
  const empty = migrateMapDocumentV2(createEmptyMapDocument({ id: 'hero-test', title: 'Hero test', width: 480, height: 480 })), [y, x] = place.heights[4]!;
  const base = place.heights[0]![3] - 1, ground = base === 0 ? {} : Object.fromEntries(Array.from({ length: 24 * 24 }, (_, i) => [`${200 + i % 24},${366 + Math.floor(i / 24)}`, { elevation: base, surface: 'grass' as const, biome: 'meadow' as const, cliffFamily: 'stone_1' as const }]));
  return normalizeMapDocumentV3({ ...empty, cells: ground, prefabs: names.map(old), objects: [...pieces.map(({ was, at: [tileX, tileY] }) => ({ was, tileX, tileY })), { was: 'prop_village_bench_north', tileX: x, tileY: y }].map(({ was, tileX, tileY }, i) => ({ id: `thing-${i}`, prefabId: old(was).id, prefabRevision: 1, tileX, tileY, elevation: 0, layer: 'objects' as const, quarterTurns: 0 as const, flipX: false, enabled: true })) });
}
const art: HeroArt[] = [...new Set(PLACES.flatMap(place => heroPieces(facts[place])))].map((name, i) => ({ assetId: i + 1, name, states: ['base'], animations: name === 'prop_willow_fountain' ? { base: [] } : {}, variants: {} }));

describe('the hero places of Willowharbour', () => {
  it('names only pieces that the content knows, with feet, and lamps that follow the clock', () => {
    const known = new Map([...bootstrapContentRegistry().objects.values()].map(object => [object.components.sprite?.asset, object]));
    for (const { name } of art) { expect(known.has(name), name).toBe(true); if (name !== 'prop_willow_black_boat') expect(objectBounds(name)?.feet.length, name).toBeGreaterThan(0); if (name.includes('_willow_')) expect(isClockLampAsset(name), name).toBe(known.get(name)!.components.light !== undefined); }
  });

  it.each(PLACES)('builds %s: swapped pieces keep their id, the ground rises and what stands on it goes along', place => {
    const drawn = facts[place], map = village(drawn), mark = groundMark(map, drawn), { document } = buildHero(map, { ...drawn, ground: mark }, art, 'art');
    const after = new Map(document.objects.map(object => [object.id, object])), names = new Map(document.prefabs.map(prefab => [prefab.id, prefab.placements[0]!.assetName]));
    drawn.swaps.forEach(({ at, to = at, art: name }, i) => expect(after.get(`thing-${i}`), name).toMatchObject({ tileX: to[0], tileY: to[1], prefabId: [...names].find(([, asset]) => asset === name)![0] }));
    drawn.gone.forEach((_, i) => expect(after.has(`thing-${drawn.swaps.length + i}`)).toBe(false));
    const [y, x, , level] = drawn.heights[4]!; expect(document.cells[`${x},${y}`]).toMatchObject({ elevation: level }); expect(after.get(`thing-${drawn.swaps.length + drawn.gone.length + drawn.moved.length}`)!.elevation).toBe(level);
    for (const object of document.objects) expect(object.elevation, object.id).toBe(rose(drawn, object.tileX, object.tileY) ?? object.elevation);
    // Every new piece blocks just its own feet.
    for (const object of document.objects.filter(({ prefabId }) => prefabId.startsWith('village-willow-'))) expect(mapObjectCollisionObstacles(document, object).length, object.prefabId).toBe(objectBounds(names.get(object.prefabId)!)?.feet.length ?? 0);
    // The widest prefab of the live map reaches 13 tiles, the painters 4 more: a light that is too high or too wide keeps the whole map from being published.
    const reach = chunkMapRecordsReach(document.prefabs, bootstrapContentRegistry(), 4); expect(reach.fits).toBe(true); expect(reach.prefabTiles).toBeLessThanOrEqual(13); expect(13 + reach.lightTiles + 4).toBeLessThanOrEqual(reach.marginTiles);
    expect(terrainPlacementRefusal(map, document)).toBeNull(); expect(terrainPlacementRefusal(document, map)).toBeNull();
    expect(surveyMapDocument(document).filter(({ kind }) => kind.startsWith('stair'))).toEqual([]);
    const { minX, minY, maxX, maxY } = HEARTH_ISLANDS.willowharbour, [left, top, right, bottom] = drawn.window; expect(left >= minX && top >= minY && right <= maxX && bottom <= maxY).toBe(true);
  });

  it('opens the basins: planks become sea, what stood on them is named, and the piles follow the new edge', () => {
    const drawn = JSON.parse(readFileSync(new URL('./willowharbour-village/heroes/basin.json', import.meta.url), 'utf8')) as HeroFacts, pieces = [...drawn.gone, ...drawn.moved], empty = village(facts.harbour);
    const plank = { surface: 'stone', biome: 'paving' } as const, sea = { surface: 'water', biome: 'water' } as const, cells = { ...empty.cells }; for (let y = 390; y < 402; y += 1) for (let x = 212; x < 224; x += 1) cells[`${x},${y}`] = x < 221 && y < 399 ? plank : sea;
    const laid = [...new Set((drawn.laid ?? []).map(({ prefab }) => prefab))], names = [...new Set(pieces.map(({ was }) => was))];
    const map = normalizeMapDocumentV3({ ...empty, cells, prefabs: [...names.map(old), ...laid.map(id => ({ ...old('tile_village_quay_cap'), id }))],
      objects: pieces.map(({ was, at: [tileX, tileY] }, i) => ({ id: `thing-${i}`, prefabId: `old-${was.replaceAll('_', '-')}`, prefabRevision: 1, tileX, tileY, elevation: 0, layer: 'objects', quarterTurns: 0, flipX: false, enabled: true })) });
    const ready = { ...drawn, ground: groundMark(map, drawn) }, { document, cells: changed } = buildHero(map, ready, art, 'art'); expect(changed).toBe(6);
    for (const [y, from, to] of drawn.water ?? []) for (let x = from; x <= to; x += 1) { expect(document.cells[`${x},${y}`]).toEqual(sea); expect(document.objects.filter(({ tileX, tileY }) => tileX === x && tileY === y).every(({ prefabId }) => prefabId.includes('quay-front'))).toBe(true); }
    for (const { prefab, at: [tileX, tileY] } of drawn.laid ?? []) expect(document.objects.find(object => object.prefabId === prefab && object.tileX === tileX && object.tileY === tileY)).toMatchObject({ layer: 'ground', elevation: 0 });
    expect(terrainPlacementRefusal(map, document)).toBeNull(); expect(terrainPlacementRefusal(document, map)).toBeNull(); expect(() => buildHero(document, ready, art, 'art')).toThrow('is not the one it was drawn on');
    expect(() => buildHero(map, { ...ready, gone: drawn.gone.slice(1) }, art, 'art')).toThrow('tile_village_quay_cap at 219,396 would stand in the sea');
  });

  it('refuses ground that somebody changed, a piece that is missing, and a second time', () => {
    const drawn = facts.green, map = village(drawn), ready = { ...drawn, ground: groundMark(map, drawn) };
    expect(() => buildHero({ ...map, cells: { ...map.cells, '180,384': { surface: 'sand', biome: 'beach' } } }, ready, art, 'art')).toThrow('is not the one it was drawn on');
    expect(() => buildHero({ ...map, objects: map.objects.filter(({ id }) => id !== 'thing-0') }, ready, art, 'art')).toThrow('0 pieces building_cf_hearth_inn stand at 165,389');
    expect(() => buildHero(buildHero(map, ready, art, 'art').document, ready, art, 'art')).toThrow('is already built');
  });

  it('is undone after the undo of a later place, which gives its map a higher number, and not after any other change', () => {
    const map = village(facts.green), registry = bootstrapContentRegistry(), text = (document: MapDocumentV3) => JSON.stringify(document);
    expect(sameMap(text({ ...map, revision: map.revision + 2 }), text(map), registry)).toBe(true);
    expect(sameMap(text({ ...map, objects: map.objects.slice(1) }), text(map), registry)).toBe(false);
  });

  it('is published like every other change', async () => {
    const words = ['out/dir', '--host', 'http://127.0.0.1:38461', '--database', 'orchard-test', '--token-file', '/private/token', '--change'];
    for (const place of PLACES) { const { change } = parseOptions([...words, `willow-${place}`]); expect(CHANGES[change].make).toEqual(['scripts/willowharbour-village/hero.ts', '--place', place]); expect((await CHANGES[change].pieces()).has(facts[place].swaps[0]!.art)).toBe(true); }
    expect(CHANGES[parseOptions([...words, 'willow-basin']).change]).toMatchObject({ make: ['scripts/willowharbour-village/hero.ts', '--place', 'basin'], mutation: 'willow-basin' });
  });
});
function rose({ heights }: HeroFacts, x: number, y: number): number | undefined { return heights.find(([row, from, to]) => row === y && x >= from && x <= to)?.[3]; }
