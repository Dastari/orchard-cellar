import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { bootstrapContentRegistry, createEmptyMapDocument, HEARTH_ISLANDS, isClockLampAsset, mapObjectCollisionObstacles, migrateMapDocumentV2, normalizeMapDocumentV3, objectBounds, surveyMapDocument, terrainPlacementRefusal, type MapDocumentV3, type MapPrefabDocumentV2 } from '../packages/sim/src/index.js';
import { chunkMapRecordsReach } from '../packages/engine/src/chunk-map-records.js';
import { buildHero, groundMark, heroNews, type HeroArt, type HeroFacts } from './willowharbour-village/heroes.js';
import { CHANGES, parseOptions, sameMap } from './willowharbour-village/publish.js';

const PLACES = ['green', 'harbour', 'works'] as const, facts = Object.fromEntries(PLACES.map(place => [place, JSON.parse(readFileSync(new URL(`./willowharbour-village/heroes/${place}.json`, import.meta.url), 'utf8')) as HeroFacts])) as Record<(typeof PLACES)[number], HeroFacts>;
const old = (name: string): MapPrefabDocumentV2 => ({
  schemaVersion: 2, kind: 'map_prefab', id: `old-${name.replaceAll('_', '-')}`, title: name, width: 1, height: 1, tileSize: 16, pivot: { tileX: 0, tileY: 0 }, revision: 1, assetRegistryRevision: 'art', tags: [], collection: { id: 'village', label: 'Village', color: '#d8b38a' }, behaviors: [{ kind: 'static' }], cells: [],
  placements: [{ id: 'visual', assetId: 1, assetName: name, visual: { kind: 'state', name: 'base', frameIndex: 0 }, tileX: 0, tileY: 0, elevation: 0, layer: 'object', quarterTurns: 0, flipX: false }],
});
/** Flat grass with every old piece where the facts expect it, and one bench on the ground that rises. */
function village(place: HeroFacts): MapDocumentV3 {
  const pieces = [...place.swaps, ...place.gone, ...place.moved], names = [...new Set([...pieces.map(({ was }) => was), 'prop_village_bench_north', ...place.swaps.map(({ art: name }) => name).filter(name => !name.includes('_willow_') || name.includes('_boundary_'))])];
  const empty = migrateMapDocumentV2(createEmptyMapDocument({ id: 'hero-test', title: 'Hero test', width: 480, height: 480 })), bench = place.heights[4] ?? null;
  const base = (place.heights[0]?.[3] ?? 1) - 1, ground = base === 0 ? {} : Object.fromEntries(Array.from({ length: 24 * 24 }, (_, i) => [`${200 + i % 24},${366 + Math.floor(i / 24)}`, { elevation: base, surface: 'grass' as const, biome: 'meadow' as const, cliffFamily: 'stone_1' as const }]));
  return normalizeMapDocumentV3({ ...empty, cells: ground, prefabs: names.map(old), objects: [...pieces.map(({ was, at: [tileX, tileY] }) => ({ was, tileX, tileY })), ...bench === null ? [] : [{ was: 'prop_village_bench_north', tileX: bench[1], tileY: bench[0] }]].map(({ was, tileX, tileY }, i) => ({ id: `thing-${i}`, prefabId: old(was).id, prefabRevision: 1, tileX, tileY, elevation: 0, layer: 'objects' as const, quarterTurns: 0 as const, flipX: false, enabled: true })) });
}
const art: HeroArt[] = [...new Set(PLACES.flatMap(place => [...facts[place].swaps, ...facts[place].things].map(({ art: name }) => name)))].map((name, i) => ({ assetId: i + 1, name, states: ['base'], animations: /_fountain$|_smoke/u.test(name) ? { base: [] } : {}, variants: {} }));

describe('the hero places of Willowharbour', () => {
  it('names only pieces that the content knows, with feet, and lamps that follow the clock', () => {
    const known = new Map([...bootstrapContentRegistry().objects.values()].map(object => [object.components.sprite?.asset, object]));
    for (const name of new Set(PLACES.flatMap(place => heroNews(facts[place])))) { expect(known.has(name), name).toBe(true); if (!/_black_boat$|_smoke/u.test(name)) expect(objectBounds(name)?.feet.length, name).toBeGreaterThan(0); expect(isClockLampAsset(name), name).toBe(known.get(name)!.components.light !== undefined); }
  });

  it.each(PLACES)('builds %s: swapped pieces keep their id, the ground rises and what stands on it goes along', place => {
    const drawn = facts[place], map = village(drawn), mark = groundMark(map, drawn), { document } = buildHero(map, { ...drawn, ground: mark }, art, 'art');
    const after = new Map(document.objects.map(object => [object.id, object])), names = new Map(document.prefabs.map(prefab => [prefab.id, prefab.placements[0]!.assetName]));
    drawn.swaps.forEach(({ at, to = at, art: name }, i) => expect(after.get(`thing-${i}`), name).toMatchObject({ tileX: to[0], tileY: to[1], prefabId: [...names].find(([, asset]) => asset === name)![0] }));
    drawn.gone.forEach((_, i) => expect(after.has(`thing-${drawn.swaps.length + i}`)).toBe(false));
    const bench = drawn.heights[4]; if (bench !== undefined) { const [y, x, , level] = bench; expect(document.cells[`${x},${y}`]).toMatchObject({ elevation: level }); expect(after.get(`thing-${drawn.swaps.length + drawn.gone.length + drawn.moved.length}`)!.elevation).toBe(level); }
    for (const object of document.objects) expect(object.elevation, object.id).toBe(rose(drawn, object.tileX, object.tileY) ?? object.elevation);
    // Every new piece blocks just its own feet.
    for (const object of document.objects.filter(({ prefabId }) => prefabId.startsWith('village-willow-'))) expect(mapObjectCollisionObstacles(document, object).length, object.prefabId).toBe(objectBounds(names.get(object.prefabId)!)?.feet.length ?? 0);
    // The widest prefab of the live map reaches 13 tiles, the painters 4 more: a light that is too high or too wide keeps the whole map from being published.
    const reach = chunkMapRecordsReach(document.prefabs, bootstrapContentRegistry(), 4); expect(reach.fits).toBe(true); expect(reach.prefabTiles).toBeLessThanOrEqual(13); expect(13 + reach.lightTiles + 4).toBeLessThanOrEqual(reach.marginTiles);
    expect(terrainPlacementRefusal(map, document)).toBeNull(); expect(terrainPlacementRefusal(document, map)).toBeNull();
    expect(surveyMapDocument(document).filter(({ kind }) => kind.startsWith('stair'))).toEqual([]);
    const { minX, minY, maxX, maxY } = HEARTH_ISLANDS.willowharbour, [left, top, right, bottom] = drawn.window; expect(left >= minX && top >= minY && right <= maxX && bottom <= maxY).toBe(true);
  });

  it('lays each kind of ground as a brush does, and moves no rail, no door and no person of the works', () => {
    const drawn = facts.works, map = village(drawn), { document } = buildHero(map, { ...drawn, ground: groundMark(map, drawn) }, art, 'art'), at = (x: number, y: number) => document.cells[`${x},${y}`];
    expect(at(178, 415)).toEqual({ surface: 'stone', biome: 'paving', parts: [{ slot: 'surface', family: 'village_setts' }] }); expect(at(166, 427)).toEqual({ surface: 'grass', biome: 'meadow', parts: [{ slot: 'surface', family: 'village_trail' }] });
    const named = [...drawn.swaps, ...drawn.gone, ...drawn.moved]; expect(named.filter(({ was }) => /_rail|minecart|kiln|boiler|steam|shaft|trip_hammer|sawbench|lathe|trough|boundary_stone/u.test(was))).toEqual([]);
    // Smoke drifts over the way and must cost nothing but its picture: a moving thing that blocks light or throws a shadow has every lamp in view solved again.
    const smoke = document.objects.filter(({ prefabId }) => prefabId.includes('smoke')); expect(smoke).toHaveLength(3); for (const puff of smoke) expect(mapObjectCollisionObstacles(document, puff)).toEqual([]);
    expect(smoke.every(({ prefabId }) => document.prefabs.find(({ id }) => id === prefabId)!.placements[0]!.visual.kind === 'animation')).toBe(true);
    for (const id of ['object:willow_smoke', 'object:willow_smoke_forge', 'object:willow_smoke_thin']) expect(bootstrapContentRegistry().objects.get(id)!.components).toMatchObject({ collision: { blocksMovement: false, occludesLight: false }, lighting: { castsShadow: 'none', occludesLight: false } });
    // A house changes its look and keeps its tile, and with it its door.
    expect(drawn.swaps.filter(({ was }) => was.startsWith('building_')).map(({ to }) => to)).toEqual([undefined, undefined, undefined]);
    // The world shuts no door, on the way there or back: neither the old nor the new wall reaches into the tile before it.
    for (const { was, art: name } of drawn.swaps.filter(piece => piece.was.startsWith('building_') && piece.was !== 'building_cf_shed')) for (const wall of [was, name]) for (const [left, , right, bottom] of objectBounds(wall)!.feet) if (left < 5 && right > -5) expect(bottom, wall).toBeLessThanOrEqual(3);
    const people = JSON.parse(readFileSync(new URL('./willowharbour-village/residents.json', import.meta.url), 'utf8')) as { x: number; y: number }[], taken = new Set([...drawn.things, ...drawn.moved.map(({ to }) => ({ at: to })), ...drawn.swaps.map(({ at: was, to = was }) => ({ at: to }))].map(({ at: tile }) => tile.join(',')));
    expect(people.length).toBeGreaterThan(5); for (const { x, y } of people) expect(taken.has(`${Math.floor(x)},${Math.floor(y)}`), `${x},${y}`).toBe(false);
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
