import { describe, expect, it } from 'vitest';
import { bootstrapContentRegistry, serializeMapDocumentV3 } from '@orchard/sim';
import { assembleChunkLiveIslandRuntime } from '../packages/world/src/content/chunk-authority-runtime.js';
import { isLandResourceId } from '../packages/world/src/content/lands.js';
import { drawnPictures, withPieces, type Piece } from '../packages/studio/src/world-chunks/drawn-pictures.fixture.js';
import { decodeWorldChunk } from '@orchard/sim/world-chunk';
import { checkDraft } from './large-lands/check.js';
import { draftLand } from './large-lands/draft.js';
import { landPublication, landTerrain, placedInLand } from './large-lands/land-chunks.js';
import type { Corner, LandPlan, PlanZone, ZoneGround } from './large-lands/plan.js';
import { thingsOnLand } from './large-lands/things.js';

/** Two lands on a small island: meadows by the sea, and a high land behind them that one reaches by one stair. */
const zone = (id: string, elevation: number, area: readonly Corner[]): PlanZone => ({ id, name: id, biome: 'green', elevation, levels: [1, 5], areas: [area], lakes: [], closedWoods: [] });
const PLAN: LandPlan = {
  width: 192, height: 192, rivers: [], ridges: [],
  zones: [zone('zone:low', 0, [[24, 84], [168, 84], [168, 150], [24, 150]]), zone('zone:high', 3, [[24, 24], [168, 24], [168, 84], [24, 84]])],
  borders: [{ id: 'b', kind: 'cliff', look: 'cliff', between: ['zone:low', 'zone:high'], half: 4, line: [[24, 84], [168, 84]] }],
  crossings: [{ id: 'stair', kind: 'stair', border: 'b', between: ['zone:low', 'zone:high'], at: [96, 84], width: 3 }],
  landings: [{ id: 'l', zone: 'zone:low', at: [60, 138] }],
  places: [{ id: 'harbour', kind: 'port', zone: 'zone:low', at: [60, 138] }, { id: 'camp', kind: 'camp', zone: 'zone:low', at: [140, 110] }],
};
const GROUND: ZoneGround = { bends: [], ramps: [], ways: [{ name: 'road', kind: 'road', line: [[60, 138], [80, 110], [96, 90]] }, { name: 'path', kind: 'path', line: [[80, 110], [140, 110]] }] };
const draft = draftLand(PLAN, new Map([['zone:low', GROUND]])), hard = (plan: LandPlan, of = draft) => checkDraft(plan, ['zone:low'], of).faults.filter(({ kind }) => kind !== 'drawing');

describe('the draft of the ground of a zone', () => {
  it('gives the same map for the same plan, and one that keeps what the plan promises', () => {
    expect(serializeMapDocumentV3(draftLand(PLAN, new Map([['zone:low', GROUND]])).document)).toBe(serializeMapDocumentV3(draft.document));
    expect(draft.document.transitions.length).toBeGreaterThan(0);
    expect(hard(PLAN)).toEqual([]);
  });
  it('lets a river fall down the cliff in one piece, with a crest and two rows at its foot, and run on under the boards to the sea', () => {
    const plan: LandPlan = { ...PLAN, rivers: [{ id: 'r', width: 4, line: [[130, 40], [130, 70], [130, 86], [136, 100], [136, 156]] }] }, zoneIds = ['zone:low', 'zone:high'];
    const river = draftLand(plan, new Map([['zone:low', GROUND], ['zone:high', { bends: [], ramps: [], ways: [] }]])), { document: { cells }, box } = river;
    const broken = (of: typeof river) => checkDraft(plan, zoneIds, of).faults.filter(({ kind, what }) => kind === 'broken' || what.startsWith('water comes down'));
    expect(broken(river)).toEqual([]);
    const dry = Object.fromEntries(Object.entries(cells).map(([key, cell]) => [key, Number(key.split(',')[1]) + box.top === 120 && cell.surface === 'water' ? { ...cell, surface: 'grass' as const, biome: 'meadow' as const } : cell]));
    expect(broken({ ...river, document: { ...river.document, cells: dry } }).map(({ what }) => what)).toContain('r breaks off');
    const wet = (y: number): string[] => Array.from({ length: 24 }, (_, n) => cells[`${122 + n - box.left},${y - box.top}`]).flatMap((cell) => cell?.surface === 'water' || cell?.parts?.some(({ slot }) => slot === 'water') === true ? [cell.biome!] : []);
    const rows = Array.from({ length: 80 }, (_, n) => 50 + n), falling = rows.filter((y) => wet(y).includes('waterfall'));
    expect(rows.filter((y) => wet(y).length < 2)).toEqual([]);
    expect(falling.map((y) => y - falling[0]!)).toEqual([0, 1, 2]);
    const heights = falling.map((y) => Math.max(...Array.from({ length: 24 }, (_, n) => cells[`${122 + n - box.left},${y - box.top}`]).flatMap((cell) => cell?.biome === 'waterfall' ? [cell.elevation ?? 0] : [])));
    expect(heights).toEqual([3, 0, 0]);
  });
  it.each([[92, 168], [110, 150], [150, 110], [130, 130]])('leads a river that comes to its fall from %i and goes on to %i at a slant over to the fall', (from, to) => {
    const plan: LandPlan = { ...PLAN, rivers: [{ id: 'r', width: 4, line: [[from, 60], [130, 86], [to, 112], [to, 156]] }] };
    const river = draftLand(plan, new Map([['zone:low', GROUND], ['zone:high', { bends: [], ramps: [], ways: [] }]]));
    expect(Object.values(river.document.cells).filter(({ biome }) => biome === 'waterfall').length).toBe(12);
    expect(checkDraft(plan, ['zone:low', 'zone:high'], river).faults.filter(({ kind, what }) => kind === 'broken' || what.startsWith('water comes down'))).toEqual([]);
  });
  it('leaves no hole down to the sea in a high river that runs close along a ragged coast', () => {
    const coast = Array.from({ length: 8 }, (_, n): Corner[] => [[36 + n * 12, 40], [36 + n * 12, 44], [38 + n * 12, 44], [38 + n * 12, 40]]).flat();
    const plan: LandPlan = { ...PLAN, width: 160, height: 112, borders: [], crossings: [], places: [], landings: [{ id: 'l', zone: 'zone:high', at: [60, 80] }], zones: [zone('zone:high', 3, [[24, 40], ...coast, [136, 40], [136, 90], [24, 90]])], rivers: [{ id: 'r', width: 6, line: [[30, 60], [44, 46], [110, 46], [126, 60]] }] };
    const water = Object.values(draftLand(plan, new Map([['zone:high', { bends: [], ramps: [], ways: [] }]])).document.cells).filter(({ surface }) => surface === 'water');
    expect(water.length).toBeGreaterThan(300);
    expect(water.filter(({ elevation = 0 }) => elevation !== 3)).toEqual([]);
  });
  it('is told when a way leads into the next land that the plan does not know', () => {
    // The stair is there on the ground, and nobody has named it a crossing.
    expect(hard(PLAN, { ...draft, crossings: new Map() }).map(({ kind, what }) => `${kind} ${what}`)).toEqual(expect.arrayContaining(['not_reached stair was not laid', 'hole from zone:low into zone:high']));
  });
  it('is told when nobody gets to a place, or up a stair', () => {
    expect(hard({ ...PLAN, places: [...PLAN.places, { id: 'rock', kind: 'sight', zone: 'zone:low', at: [100, 175] }] })).toMatchObject([{ kind: 'not_reached', what: 'rock' }]);
    const flat = { ...draft, document: { ...draft.document, transitions: [] } };
    expect(hard(PLAN, flat).map(({ what }) => what)).toContain('zone:high from stair');
  });
});

describe('the ground of a land as a publication of its own', () => {
  const registry = bootstrapContentRegistry(), keep = [{ tileX: 60, tileY: 138, radius: 10 }];
  const land = { id: 'land-1', title: 'Land', width: 192, height: 192 };
  const document = { ...placedInLand([{ document: draft.document, left: draft.box.left, top: draft.box.top }], land),
    combatRegions: [{ id: 'wilds', spaceId: 1, policy: 'hostile' as const, minX: 0, minY: 0, maxX: 191, maxY: 191 }] };
  const { compiled } = landTerrain(document, 1, registry), open = (x: number, y: number) => x >= 0 && y >= 0 && x < 192 && y < 192 && !compiled.blocked[y * 192 + x], things = thingsOnLand(document, 1, open, keep);
  it('turns the same plan into identical publication bytes on a second run', () => {
    const again = draftLand(PLAN, new Map([['zone:low', GROUND]]));
    const second = { ...placedInLand([{ document: again.document, left: again.box.left, top: again.box.top }], land), combatRegions: document.combatRegions };
    const a = landPublication({ document, spaceId: 1, registry, things });
    const b = landPublication({ document: second, spaceId: 1, registry, things: thingsOnLand(second, 1, open, keep) });
    expect(JSON.stringify(a.manifest)).toBe(JSON.stringify(b.manifest));
    expect(a.blobs.map((blob, i) => Buffer.compare(blob, b.blobs[i]!))).toEqual(a.blobs.map(() => 0));
  });
  it('is put together by the world from its chunks alone, with its things, its regions and its sea', () => {
    const { manifest, blobs } = landPublication({ document, spaceId: 1, registry, things }), byHash = new Map(manifest.chunks.map(({ contentHash }, index) => [contentHash, blobs[index]!]));
    const runtime = assembleChunkLiveIslandRuntime(manifest, (hash) => byHash.get(hash), registry);
    expect([manifest.spaceId, manifest.chunks.length, runtime.complete, runtime.issues]).toEqual([1, 9, true, []]);
    expect([60, 138, 5, 5].map((_, n, at) => n % 2 === 0 ? runtime.ground.blocked[at[n + 1]! * 192 + at[n]!] : runtime.water.blocked[at[n]! * 192 + at[n - 1]!]).map(Boolean)).toEqual([false, true, true, false]);
    expect(runtime.combatPolicy.regionAt({ spaceId: 1, tileX: 100, tileY: 100 })?.id).toBe('wilds');
  });
  it('names the walls of a castle, a garden and an old house in the squares they stand in, on both sides of an edge, and nowhere else', () => {
    const walls = (['prop_fortress_wall', 'prop_palace_high_wall', 'prop_garden_wall', 'prop_old_stone_wall'] as const).flatMap((asset, row): Piece[] => [[asset, 63, 100 + row * 3], [asset, 64, 100 + row * 3]]);
    const land = withPieces(document, [...walls, ['prop_palace_wall', 140, 100, true]]), drawn = drawnPictures(land);
    const named = new Map(landPublication({ document: land, spaceId: 1, registry, things }).blobs.map((bytes) => decodeWorldChunk(bytes)).map(({ cx, cy, assetIds }) => [`${cx}:${cy}`, assetIds]));
    expect(drawn.get('0:1')).toContain('prop_old_stone_wall');
    for (const [square, pictures] of drawn) expect(named.get(square), square).toEqual(expect.arrayContaining([...pictures]));
    expect([...named].filter(([, pictures]) => pictures.some((id) => /^prop_(?:fortress|palace|garden|old_stone)_/u.test(id))).map(([square]) => square).sort()).toEqual(['0:1', '1:1', '2:1']);
  });
  it('refuses the regions of another space', () => {
    expect(() => landPublication({ document: { ...document, combatRegions: document.combatRegions.map((region) => ({ ...region, spaceId: 0 })) }, spaceId: 1, registry })).toThrow('another space');
  });
  it('sets its trees on free ground away from hubs and ways, with ids of its own that stay when another part changes', () => {
    expect(things.length).toBeGreaterThan(20);
    for (const { id, tileX, tileY } of things) { expect(isLandResourceId(1, BigInt(id)) && open(tileX, tileY)).toBe(true); expect(Math.hypot(tileX - 60, tileY - 138)).toBeGreaterThanOrEqual(10); expect(document.cells[`${tileX},${tileY}`]?.parts?.some(({ slot }) => slot.startsWith('path:')) ?? false).toBe(false); }
    expect(new Set(things.map(({ id }) => id)).size).toBe(things.length);
    const west = thingsOnLand(document, 1, (x, y) => x < 100 && open(x, y), keep).filter(({ tileX }) => tileX < 90);
    expect(west).toEqual(things.filter(({ tileX }) => tileX < 90));
  });
});
