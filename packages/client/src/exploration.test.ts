import { createCanvas } from '@napi-rs/canvas';
import type { TerrainArray } from '@orchard/engine/terrain-sampling';
import { TILE_SIZE_FIXED, TOPSIDE_SPACE_ID } from '@orchard/sim';
import { afterEach, expect, it, vi } from 'vitest';
import { Exploration, SightProjection, within, SIGHT_TILES } from './exploration.js';
import { ExplorationJournal } from './exploration-storage.js';
import { KeyedStore } from './net/keyed-store.js';
import type { OverworldView } from './net/overworld-connection.js';
import type { TopsideMapRecords } from './topside-map-records.js';

const origin = { x: 32.5, y: 32.5 };
const homes: OverworldView['homesteads'] = new KeyedStore();
const land = (biome = 0, width = 96, originX = 0) =>
  ({ width, height: 64, originX, biomes: new Uint8Array(width * 64).fill(biome) }) as unknown as TerrainArray;
const map = (house = false) =>
  ({
    prefabs: [
      {
        id: 'inn',
        width: 4,
        height: 5,
        tags: [],
        placements: [{ assetName: 'building_inn' }],
        pivot: { tileX: 0, tileY: 0 },
      },
    ],
    objects: house ? [{ prefabId: 'inn', enabled: true, tileX: 8, tileY: 32, quarterTurns: 0 }] : [],
    landmarks: [],
  }) as unknown as TopsideMapRecords;
afterEach(() => vi.unstubAllGlobals());

it('uses circular sight and includes the exact boundary', () => {
  expect(within(origin, origin.x + SIGHT_TILES, origin.y)).toBe(true);
  expect(within(origin, origin.x + SIGHT_TILES, origin.y + 0.1)).toBe(false);
  expect(within(origin, origin.x + 18, origin.y + 18)).toBe(false);
});

it('drops actors, items, combat cues and even lingering speech immediately without touching authority rows', () => {
  const id = (name: string) => ({ toHexString: () => name });
  const pos = (x: number) => ({
    spaceId: TOPSIDE_SPACE_ID,
    x: x * TILE_SIZE_FIXED,
    y: 32.5 * TILE_SIZE_FIXED,
  });
  const actors = new KeyedStore<bigint, ReturnType<typeof pos> & { id: bigint }>();
  actors.set(1n, { id: 1n, ...pos(32) });
  actors.set(2n, { id: 2n, ...pos(57) });
  actors.set(3n, { id: 3n, ...pos(32), spaceId: TOPSIDE_SPACE_ID + 1 });
  const players = new KeyedStore();
  for (const [name, x] of [
    ['me', 60],
    ['near', 32],
    ['far', 58],
  ] as const)
    players.set(name, { identity: id(name), ...pos(x) });
  const speech = new KeyedStore();
  speech.set(1n, { id: 1n, ...pos(32), speakerNpcId: 1n });
  speech.set(2n, { id: 2n, ...pos(32), speaker: id('far') });
  const raw = {
    identityHex: 'me',
    players,
    npcs: actors,
    combatTargets: actors,
    worldItems: actors,
    projectiles: actors,
    worldSpeech: speech,
  } as unknown as OverworldView;
  const projection = new SightProjection();
  const visible = projection.project(raw, origin);
  for (const store of [
    visible.npcs,
    visible.combatTargets,
    visible.worldItems,
    visible.projectiles,
    visible.worldSpeech,
  ]) {
    expect(store.size).toBe(1);
    expect(store.get(1n)).toBeDefined();
  }
  expect(visible.players.get('me')).toBeDefined();
  expect(visible.players.get('near')).toBeDefined();
  expect(visible.players.get('far')).toBeUndefined();
  expect(projection.project(raw, origin).npcs).toBe(visible.npcs);
  actors.set(1n, { id: 1n, ...pos(80) });
  expect(projection.project(raw, origin).worldSpeech.size).toBe(0);
  expect(projection.project(raw, { x: 78, y: 32.5 }).npcs.size).toBe(2);
  expect(actors.size).toBe(3);
  expect(speech.size).toBe(2);
});

it('keeps old terrain and buildings while away, refreshes on return and never explores missing chunks', () => {
  const memory = new Exploration(96, 64);
  const unknown = memory.color(8, 32);
  const initial = land(),
    records = map(true);
  memory.observe(origin, initial, records, homes);
  const roof = memory.color(8, 32),
    shore = memory.color(12, 32);
  expect(roof).not.toBe(shore);
  expect(shore).not.toBe(unknown);
  expect(memory.color(7, 32)).toBe(unknown);
  expect(memory.revision).toBe(1);
  memory.observe(origin, initial, records, homes);
  expect(memory.revision).toBe(1);
  memory.observe({ x: 75, y: 32 }, land(5, 10, 70), map(), homes);
  expect(memory.color(81, 32)).toBe(unknown);
  expect(memory.color(8, 32)).toBe(roof);
  expect(memory.color(12, 32)).toBe(shore);
  memory.observe(origin, land(5), map(), homes);
  expect(memory.color(8, 32)).not.toBe(roof);
  expect(memory.color(12, 32)).not.toBe(shore);
});

it('round-trips sparse partial pages and preserves newer observations during late restores', () => {
  const old = new Exploration(59, 37);
  old.observe(origin, land(), map(true), homes);
  const restored = new Exploration(59, 37);
  for (const id of old.dirty) restored.restore(id, old.page(id));
  expect(restored.cells).toEqual(old.cells);
  expect(restored.dirty.size).toBe(0);
  restored.observe(origin, land(4), map(), homes);
  for (const id of old.dirty) restored.restore(id, old.page(id));
  expect(restored.color(8, 32)).not.toBe(old.color(8, 32));
  restored.restore(0, new Uint8Array(1));
  expect(restored.color(0, 0)).toBe('#0d1421');
});

it('keeps separate character journals when browser storage is unavailable', () => {
  const journal = new ExplorationJournal();
  journal.open('a', 96, 64).observe(origin, land(), map(), homes);
  journal.schedule();
  journal.flush();
  expect(journal.open('a', 96, 64).revision).toBe(1);
  expect(journal.open('b', 96, 64).revision).toBe(0);
});

it('skips a fully visible viewport, masks live pixels outside sight and scrolls the cached map without seams', () => {
  const createElement = vi.fn(() => createCanvas(1, 1));
  vi.stubGlobal('document', { createElement });
  const ctx = createCanvas(1024, 1024).getContext('2d');
  const memory = new Exploration(96, 64);
  memory.observe({ x: 9, y: 32 }, land(), map(true), homes);
  const draw = (camera: number, size = 1024) => {
    ctx.fillStyle = '#ff00ff';
    ctx.fillRect(0, 0, 1024, 1024);
    memory.draw(ctx as unknown as CanvasRenderingContext2D, camera, camera, size, size, 1, 640, 640);
  };
  const pixel = (x: number, y: number) => Array.from(ctx.getImageData(x, y, 1, 1).data);
  draw(500, 240);
  expect(createElement).not.toHaveBeenCalled();
  draw(0);
  expect(pixel(640, 640)).toEqual([255, 0, 255, 255]);
  expect(pixel(136, 520)).toEqual([152, 105, 78, 255]);
  expect(pixel(1010, 20)).toEqual([13, 20, 33, 255]);
  for (const offset of [1, 63, 64, 65]) {
    draw(offset);
    expect(pixel(136 - offset, 520 - offset)).toEqual([152, 105, 78, 255]);
    expect(pixel(1023, 0)).toEqual([13, 20, 33, 255]);
  }
  expect(createElement).toHaveBeenCalledTimes(2);
});

it('remembers player construction until the site is visited, excluding furniture and interior objects', () => {
  const memory = new Exploration(96, 64);
  const placed = new KeyedStore();
  const structures = {
    placeables: placed,
    content: {
      registry: {
        objects: new Map([
          [
            'object:barn',
            {
              components: {
                sprite: { asset: 'building_cf_barn' },
                placement: {
                  footprint: [
                    [15, 15],
                    [15, 15],
                  ],
                },
              },
            },
          ],
          ['object:chair', { components: { sprite: { asset: 'prop_chair' } } }],
        ]),
      },
    },
  } as unknown as OverworldView;
  const terrain = land(),
    records = map();
  const barn = { spaceId: TOPSIDE_SPACE_ID, tileX: 18, tileY: 32, definitionId: 'object:barn' };
  placed.set(1n, barn);
  placed.set(2n, { ...barn, tileX: 20, definitionId: 'object:chair' });
  placed.set(3n, { ...barn, tileX: 21, spaceId: TOPSIDE_SPACE_ID + 1 });
  memory.observe(origin, terrain, records, homes, structures);
  expect(memory.color(19, 31)).toBe('#98694e');
  expect(memory.color(18, 32)).toBe('#c6a37b');
  expect(memory.color(20, 32)).toBe(memory.color(21, 32));
  placed.delete(1n);
  memory.observe({ x: 72, y: 32 }, terrain, records, homes, structures);
  expect(memory.color(18, 32)).toBe('#c6a37b');
  memory.observe(origin, terrain, records, homes, structures);
  expect(memory.color(18, 32)).toBe(memory.color(20, 32));
});

it('honours a flush before IndexedDB finishes opening and restores only the requested world and character', async () => {
  const { IDBFactory, IDBKeyRange } = await import('fake-indexeddb');
  vi.stubGlobal('indexedDB', new IDBFactory());
  vi.stubGlobal('IDBKeyRange', IDBKeyRange);
  const journal = new ExplorationJournal();
  const first = journal.open('island:a', 96, 64);
  first.observe(origin, land(), map(true), homes);
  journal.flush();
  await vi.waitFor(() => expect(first.dirty.size).toBe(0));
  const other = journal.open('island:b', 96, 64);
  other.observe({ x: 72, y: 32 }, land(5), map(), homes);
  journal.flush();
  await vi.waitFor(() => expect(other.dirty.size).toBe(0));
  const reload = new ExplorationJournal().open('island:a', 96, 64);
  await vi.waitFor(() => expect(reload.cells).toEqual(first.cells));
  expect(reload.color(72, 32)).toBe('#0d1421');
  expect(other.color(8, 32)).toBe('#0d1421');
});

it('never replaces a remembered shore with the empty channels of an uninstalled chunk', () => {
  const memory = new Exploration(96, 64);
  const border = { x: 64, y: 32 },
    terrain = land(4),
    records = map();
  memory.observe(border, terrain, records, homes);
  const shore = memory.color(66, 32);
  const next = land(0);
  memory.observe(border, next, records, homes, undefined, new Set(['0:0']));
  expect(memory.color(62, 32)).not.toEqual(shore);
  expect(memory.color(66, 32)).toEqual(shore);
  memory.observe(border, next, records, homes);
  expect(memory.color(66, 32)).toEqual(memory.color(62, 32));
});
