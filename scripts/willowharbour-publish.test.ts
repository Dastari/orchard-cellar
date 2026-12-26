import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { runtimeChunkFixture } from '../packages/sim/src/chunk-runtime.fixture.js';
import { createLiveIslandMapDocument, bootstrapContentRegistry, HEARTH_ISLANDS, TILE_SIZE_FIXED } from '../packages/sim/src/index.js';
import { savePublishedChunks } from './ground-pictures/published.js';
import { leadAll, leadAside, leftOut, outOfReachAgain, restingInTheWay, expectWorld, parseOptions, thingsKey, walkersOn, withoutGoneTrees } from './willowharbour-village/publish.js';

const words = ['out/dir', '--host', 'http://127.0.0.1:38461', '--database', 'orchard-test', '--token-file', '/private/token'];
const registry = bootstrapContentRegistry(), target = { host: 'http://127.0.0.1:38461', database: 'orchard-test' };
const world = (change: { revision?: number; map?: number; asset?: string; content?: string } = {}) => ({
  mapRow: { mapId: 'live-island', revision: change.revision ?? 15, contentHash: 'aaaa1111', documentJson: '{}' }, contentRows: null, contentHead: null,
  published: { heads: [], shadow: { revision: 3, mapId: 'live-island', contentHash: change.content ?? registry.contentHash,
    manifestJson: JSON.stringify({ sourceRevision: change.map ?? change.revision ?? 15, sourceHash: 'aaaa1111', assetRevision: change.asset ?? 'art' }) } },
});
const wants = { ours: registry, theirs: registry, pieces: new Set(['prop_village_lamp_quay']), assetRevision: 'art', revision: undefined, content: undefined, before: null };

describe('publishing the village', () => {
  it('reads its words, and names the live world only at its own address', () => {
    expect(parseOptions(words)).toMatchObject({ mode: 'publish', host: 'http://127.0.0.1:38461', database: 'orchard-test', tries: 8 });
    expect(parseOptions([...words, '--dry-run']).mode).toBe('dry-run');
    expect(parseOptions([...words, '--change', 'marlow']).change).toBe('marlow'); expect(parseOptions([...words, '--change', 'bob-farm']).change).toBe('bob-farm'); expect(parseOptions([...words, '--change', 'fin-dock']).change).toBe('fin-dock'); expect(parseOptions([...words, '--change', 'place-woods']).change).toBe('place-woods'); expect(parseOptions([...words, '--change', 'plants']).change).toBe('plants'); expect(parseOptions([...words, '--change', 'regions']).change).toBe('regions'); expect(parseOptions([...words, '--change', 'willow-shores']).change).toBe('willow-shores'); expect(parseOptions([...words, '--change', 'willow-ramps']).change).toBe('willow-ramps'); expect(parseOptions([...words, '--change', 'ramps']).change).toBe('ramps'); expect(parseOptions([...words, '--change', 'quarry-wall']).change).toBe('quarry-wall'); expect(parseOptions([...words, '--change', 'moor-wall']).change).toBe('moor-wall'); expect(parseOptions([...words, '--change', 'red-wall']).change).toBe('red-wall'); expect(() => parseOptions([...words, '--change', 'moon'])).toThrow('unknown change'); expect(parseOptions([...words, '--change', 'woods']).change).toBe('woods');
    expect(() => parseOptions([...words, '--dry-run', '--undo'])).toThrow('do not go together');
    expect(() => parseOptions([...words, '--force'])).toThrow('unknown option');
    expect(() => parseOptions(words.slice(0, 5))).toThrow('--token-file is missing');
    expect(() => parseOptions(['out', '--host', 'http://127.0.0.1:3999', '--database', 'orchard-cellar-world', '--token-file', '/t'])).toThrow('only published at');
  });

  it('refuses another map, other chunks, other art and other content than it expects', () => {
    const seen = expectWorld(world(), target, wants);
    expect(seen).toEqual({ ...target, revision: 15, contentHash: 'aaaa1111', registryHash: registry.contentHash });
    expect(() => expectWorld(world({ revision: 16 }), target, { ...wants, before: seen })).toThrow('saw revision 15, now it is 16');
    expect(() => expectWorld(world(), target, { ...wants, revision: 14 })).toThrow('at revision 15, not 14');
    expect(() => expectWorld(world({ map: 14 }), target, wants)).toThrow('the chunks belong to map revision 14');
    expect(() => expectWorld(world({ content: 'other' }), target, wants)).toThrow('the chunks belong to content other');
    expect(() => expectWorld(world({ asset: 'old' }), target, wants)).toThrow('other art');
    const name = [...registry.objects.values()].find(object => object.components.sprite?.asset === 'prop_village_lamp_quay')!.id;
    const theirs = { ...registry, contentHash: 'cccc3333', objects: new Map([...registry.objects].filter(([id]) => id !== name)) };
    expect(() => expectWorld(world({ content: 'cccc3333' }), target, { ...wants, theirs })).toThrow('not the content of this checkout');
    expect(expectWorld(world({ content: 'cccc3333' }), target, { ...wants, theirs, content: 'cccc3333' }).registryHash).toBe('cccc3333');
    expect(() => expectWorld(world(), target, { ...wants, content: 'cccc3333' })).toThrow('not cccc3333');
  });

  it('lets an undo put a pool out of reach again, and nothing of a player', () => {
    // A branch that the new map hides does not lie in the way of anything; a chest can never be hidden.
    const hidden = new Set(['resource-9']); expect([leftOut({ table: 'world_resource', key: '9' }, hidden), leftOut({ table: 'world_resource', key: '8' }, hidden), leftOut({ table: 'world_chest', key: '9' }, hidden)]).toEqual([true, false, false]);
    expect(outOfReachAgain({ table: 'world_resource', fate: 'cut-off' })).toBe(true);
    for (const row of [{ table: 'world_resource', fate: 'blocked' }, { table: 'world_chest', fate: 'cut-off' }] as const) expect(outOfReachAgain(row)).toBe(false);
  });

  it('lets an undo leave out the trees that are gone since', () => {
    const map = createLiveIslandMapDocument(), tree = (id: string) => ({ id, originTileX: 300, originTileY: 300 + Number(id), tileX: 302, tileY: 300 + Number(id) }), live = { ...map, resourcePlacements: [tree('1'), tree('2')] };
    expect(withoutGoneTrees(live, map, { world_resource: [{ id: 1 }, { id: 2 }] })).toBe(map);
    expect(withoutGoneTrees(live, map, { world_resource: [{ id: 1 }] }).resourcePlacements).toEqual([tree('2')]);
    // Somebody who is away stands where the first tree would go back to, or put a chest there: it stays where it is.
    const both = [{ id: 1, kind: 'tree_oak', tileX: 302, tileY: 301 }, { id: 2, kind: 'tree_oak', tileX: 302, tileY: 302 }], ground = { ...map, cells: { ...map.cells, ...Object.fromEntries(['300,301', '300,302', '302,301', '302,302'].map(at => [at, { elevation: 0, surface: 'grass' as const, biome: 'meadow' as const }])) }, objects: [] };
    for (const rows of [{ player_position: [{ x: 300 * TILE_SIZE_FIXED + 20, y: 301 * TILE_SIZE_FIXED + 128, spaceId: 0 }] }, { world_chest: [{ id: 9, tileX: 300, tileY: 301, spaceId: 0 }] }])
      expect(withoutGoneTrees(live, ground, { world_resource: both, ...rows }).resourcePlacements).toEqual([tree('1')]);
    // The old ground is shut where the first tree had grown: the world would refuse it there.
    const shut = { ...ground, cells: { ...ground.cells, '300,301': { ...ground.cells['300,301'], collision: 'force_block' as const } } };
    expect(withoutGoneTrees(live, shut, { world_resource: both }).resourcePlacements).toEqual([tree('1')]);
    expect(withoutGoneTrees(live, ground, { world_resource: both, player_position: [{ x: 300 * TILE_SIZE_FIXED, y: 310 * TILE_SIZE_FIXED, spaceId: 0 }] })).toBe(ground);
  });

  it('waits for walkers and notices when something is put down', () => {
    const { minX, minY } = HEARTH_ISLANDS.willowharbour, half = TILE_SIZE_FIXED / 2, feet = (x: number, y: number, spaceId = 0) => ({ x: x * TILE_SIZE_FIXED + half, y: y * TILE_SIZE_FIXED + half, spaceId });
    const solid = new Set([`${minX + 5},${minY + 5}`]);
    const tables = { player_position: [feet(minX + 5, minY + 5), feet(minX + 6, minY + 5), feet(minX + 5, minY + 5, 9)], world_npc: [feet(minX + 5, minY + 5)], world_placeable: [{ id: 1, tileX: minX, tileY: minY, spaceId: 0 }] };
    expect(walkersOn(tables, solid)).toEqual([`a player at ${minX + 5},${minY + 5}`, `a person or animal at ${minX + 5},${minY + 5}`]);
    // A duck is at home on the water that comes back under it.
    expect(walkersOn({ world_npc: [{ ...feet(minX + 5, minY + 5), kind: 'duck' }] }, solid)).toEqual([]);
    expect(walkersOn({ world_npc: [{ ...feet(minX + 5, minY + 5), kind: 'butterfly' }] }, solid)).toEqual([]);
    // Nor does a boat walk away from water: what it needs is asked in map-change-room.ts.
    expect(walkersOn({ world_npc: [{ ...feet(minX + 5, minY + 5), kind: 'orchard_sloop' }] }, solid)).toEqual([]);
    // Water becomes land below somebody who stands on a pier: firm ground, nothing to wait for. A player there may sit in a boat.
    expect(walkersOn(tables, solid, solid, solid)).toEqual([`a player at ${minX + 5},${minY + 5}`]);
    const key = thingsKey(tables);
    expect(thingsKey({ ...tables, player_position: [] })).toBe(key);
    expect(thingsKey({ ...tables, world_chest: [{ id: 2, tileX: minX - 1, tileY: minY, spaceId: 0 }] })).toBe(key);
    expect(thingsKey({ ...tables, world_chest: [{ id: 2, tileX: minX + 9, tileY: minY, spaceId: 0 }] })).not.toBe(key);
  });

  it('leads a resting horse aside, and an animal that a wood closes in', () => {
    const at = (id: number, kind: string, x: number, y: number, rider: unknown = [1, []]) => ({ id, kind, x: x * TILE_SIZE_FIXED + 5, y: y * TILE_SIZE_FIXED + 5, spaceId: 0, rider });
    const solid = { shut: new Set(['300,300', '301,300']), deep: new Set(['301,300']) }, open = (x: number, y: number) => y >= 300 && x !== 300;
    // North is closed today, and right beside the new wall it would stand in the way of the next step: two tiles to the west.
    expect(leadAside({ world_npc: [at(1, 'horse', 300, 300)] }, solid, open)).toEqual([{ id: '1', kind: 'horse', from: [300, 300], to: [298, 300] }]);
    // Somebody stands there already, and two of them do not go to one tile.
    const two = leadAside({ player_position: [{ ...at(0, '', 298, 300), kind: undefined }], world_npc: [at(1, 'horse', 300, 300), at(2, 'camel', 301, 300)] }, solid, open).map(({ to }) => to.join());
    expect(new Set([...two, '298,300']).size).toBe(3);
    // One with a rider, one on open ground, a pig at the edge, one in a room; and one that has nowhere to go.
    expect(leadAside({ world_npc: [at(1, 'horse', 300, 300, [0, ['x']]), at(2, 'horse', 310, 310), at(3, 'pig', 300, 300), { ...at(4, 'horse', 300, 300), spaceId: 9 }] }, solid, open)).toEqual([]);
    expect(leadAside({ world_npc: [at(1, 'horse', 300, 300)] }, solid, () => false)).toEqual([]);
    // A pig walks out at the edge by itself, but not from the middle. A duck is at home on whatever comes.
    expect(leadAside({ world_npc: [at(3, 'pig', 301, 300), at(5, 'duck', 301, 300)] }, solid, open)).toEqual([{ id: '3', kind: 'pig', from: [301, 300], to: [303, 300] }]);
  });
  it('leads no animal onto a tree or a chest, and takes the next tile when the world refuses one', async () => {
    const horse = (id: number) => ({ id, kind: 'horse', x: 300 * TILE_SIZE_FIXED + 5, y: 300 * TILE_SIZE_FIXED + 5, spaceId: 0, rider: [1, []] }), solid = { shut: new Set(['300,300']), deep: new Set<string>() }, open = (_: number, y: number) => y === 300;
    const tables = { world_npc: [horse(1)], world_resource: [{ id: 5, tileX: 298, tileY: 300, spaceId: 0 }], world_chest: [{ id: 6, tileX: 302, tileY: 300, spaceId: 0 }, { id: 7, tileX: 297, tileY: 300, spaceId: 9 }] };
    expect(leadAside(tables, solid, open)[0]?.to).toEqual([297, 300]);
    const asked: string[] = [], led = new Set<string>(), whom = (barred: ReadonlySet<string>) => leadAside({ ...tables, world_npc: [horse(1), horse(2)] }, solid, open, barred);
    // The first tile is refused, the second taken; the other horse does not go to either. Both had their turn.
    expect(await leadAll(whom, led, animal => { asked.push(`${animal.id} ${animal.to[0]}`); return Promise.resolve(asked.length !== 1); })).toBe(2);
    expect(asked[0]).toBe('1 297'); expect(asked[1]).toMatch(/^1 /u); expect(asked[2]).toMatch(/^2 /u); expect(new Set(asked.map(line => line.split(' ')[1])).size).toBe(3); expect([...led]).toEqual(['1', '2']);
    // Where the world refuses everything, the release does not ask for ever.
    let times = 0; expect(await leadAll(whom, new Set(['2']), () => { times++; return Promise.resolve(false); })).toBe(1); expect(times).toBe(12);
  });
  it('leads them aside on the way back too', async () => {
    const at = (id: number, kind: string, x: number) => ({ id, kind, x: x * TILE_SIZE_FIXED + 5, y: 300 * TILE_SIZE_FIXED + 5, spaceId: 0, rider: [1, []] }), solid = { shut: new Set(['300,300', '301,300']), deep: new Set(['301,300']), land: new Set<string>() };
    expect(restingInTheWay({ world_npc: [at(7, 'capybara', 301)] }, solid, new Set())).toBe(true);
    expect(restingInTheWay({ world_npc: [at(7, 'capybara', 301)] }, solid, new Set(['7']))).toBe(false);
    expect(restingInTheWay({ world_npc: [at(7, 'capybara', 300), at(8, 'farmer_bob', 301)], player_position: [at(9, '', 301)] }, solid, new Set())).toBe(false);
    // Nobody is near at night, so nothing would ever move there: an undo that only waits never ends.
    const source = await readFile(new URL('./willowharbour-village/publish.ts', import.meta.url), 'utf8');
    expect(source).toMatch(/^ {6}if \(restingInTheWay\(tables, solid, led\)\) \{$/mu);
  });
});

describe('the painted ground of the world', () => {
  const { blobs, manifest } = runtimeChunkFixture([[-1, 0], [0, 0]]);
  const saved = async (serve: (index: number) => Uint8Array): Promise<Record<string, Uint8Array>> => {
    const directory = await mkdtemp(join(tmpdir(), 'published-chunks-')), folder = join(directory, 'published-chunks');
    try {
      await mkdir(folder); await writeFile(join(folder, 'of-an-earlier-try.bin'), 'old');
      const readWorldChunkBlob = async ({ cx, cy }: { cx: number; cy: number }) => serve(manifest.chunks.findIndex(head => head.cx === cx && head.cy === cy));
      expect(await savePublishedChunks({ connection: { procedures: { readWorldChunkBlob } } } as never, JSON.stringify(manifest), directory)).toBe(2);
      return Object.fromEntries(await Promise.all((await readdir(folder)).map(async name => [name, new Uint8Array(await readFile(join(folder, name)))] as const)));
    } finally { await rm(directory, { recursive: true, force: true }); }
  };

  it('is saved whole for the next publication, without files of an earlier try', async () => {
    expect(await saved(index => blobs[index]!)).toEqual(Object.fromEntries(manifest.chunks.map((head, index) => [`${head.contentHash}.bin`, new Uint8Array(blobs[index]!)])));
  });
  it('stops the publication when the world hands out another chunk', async () => {
    await expect(saved(() => blobs[0]!)).rejects.toThrow();
  });
});
