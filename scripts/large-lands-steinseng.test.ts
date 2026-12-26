import { existsSync, mkdirSync, mkdtempSync, readlinkSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { bootstrapContentDefinitions, bootstrapContentRegistry, createEmptyMapDocument, migrateMapDocumentV2, type MapDocumentV3CellOverride } from '@orchard/sim';
import { northObjects } from '@orchard/sim/north-prefabs';
import { parseNpcDefinition } from '../packages/sim/src/content/npc-definition.js';
import { lodestoneNetwork } from '../packages/sim/src/travel.js';
import { seaAhead, seaCrossing, seaJoins, seaShift } from '../packages/sim/src/sea-join.js';
import { northQuay, QUAY } from './large-lands/north-quay.js';
import { quayContent } from './large-lands/quay-content.js';
import { walkedWithThings } from './large-lands/stand.js';
import { shorePlaces, settlements, thresholds } from './large-lands/shore-places.js';
import { shorePeople } from './large-lands/shore-rounds.js';
import { selectLand } from './release-map/steinseng.js';

describe('Steinseng before the crossing', () => {
  it('keeps the island independent of the staged land and gives it no travel destinations', () => {
    const registry = bootstrapContentRegistry();
    // No destination space exists at all in the playable pack. This includes the
    // camp, memory stones, scene actions, portals, boats and swimming.
    expect([...registry.spaces.values()].some(space => space.spaceId === 1)).toBe(false);
    const northern = /"space:northern_lands"|"[a-z]*space(?:id)?":1(?=[,}])/iu;
    expect(bootstrapContentDefinitions().filter(row => northern.test(JSON.stringify(row))).map(row => row.id)).toEqual([]);
    expect(lodestoneNetwork(registry)?.spaceId).toBe(0);
    expect(seaShift(registry, 0, 1)).toBeNull();
    expect(quayContent()).not.toHaveProperty('seaJoin');
    expect(seaJoins(registry).filter(({ from, join }) => from === 1 || join[0] === 1)).toEqual([]);
    for (const y of [-256, 0, 256, 28 * 256]) {
      const edge = { spaceId: 0, x: 442 * 256, y };
      expect(seaCrossing(registry, edge)).toBeNull();
      expect(seaAhead(registry, edge, 64)).toBeNull();
    }
  });
  it('links both ends of the quay to the planned roads and each door to the street', () => {
    const cells: Record<string, MapDocumentV3CellOverride> = {
      '651,966': { surface: 'grass', parts: [{ slot: 'path:road', family: 'green' }] },
      '677,970': { surface: 'grass', parts: [{ slot: 'path:dirt', family: 'green' }] },
    };
    const pieces = northQuay(cells);
    // Use the game footprints, including the hitching rail beside the bend.
    const left = 628, top = 943;
    const local = Object.fromEntries(Object.entries(cells).map(([key, cell]) => {
      const [x, y] = key.split(',').map(Number);
      return [`${x! - left},${y! - top}`, cell];
    }));
    const empty = migrateMapDocumentV2(createEmptyMapDocument({ id: 'quay', title: 'North Quay', width: 64, height: 64, baseSurface: 'water' }));
    const art = northObjects(pieces.map(p => ({ ...p, tileX: p.tileX - left, tileY: p.tileY - top })), 0,
      new Map(), () => ({ assetId: 1, revision: 'test' }), 'quay');
    const { full } = walkedWithThings({ ...empty, ...art, cells: local }, bootstrapContentRegistry(), [32, 32]);
    const seen = new Set<string>();
    const visit = (x: number, y: number) => {
      const key = `${x},${y}`;
      if (seen.has(key) || !cells[key]?.parts?.some(part => part.slot.startsWith('path:'))) return;
      expect(full[(y - top) * 64 + x - left], key).toBe(1);
      seen.add(key);
      visit(x - 1, y);
      visit(x + 1, y);
      visit(x, y - 1);
      visit(x, y + 1);
    };
    visit(QUAY.tileX, QUAY.tileY);
    for (const key of ['651,966', '677,970', '651,973', '660,973', '670,973', '658,986', '667,986']) {
      expect(seen.has(key), key).toBe(true);
    }
  });
  it('puts residents on dry ground and leaves water on both sides of the piers', () => {
    const cells: Record<string, MapDocumentV3CellOverride> = {};
    const art = northQuay(cells), content = quayContent();
    // An animation reference to a named state gives an invisible solid building.
    for (const { asset, visual } of art) {
      expect(visual.kind, asset).toBe(asset.includes('rowboat') ? 'animation' : 'state');
    }
    expect(content.npcs.map(person => person.displayName)).toEqual(['Ginesa', 'Agustin', 'Damian']);
    for (const npc of content.npcs) {
      const { home } = parseNpcDefinition(npc);
      expect(cells[`${home.tileX},${home.tileY}`]?.surface).toBe('grass');
      expect(art.some(piece => piece.tileX === home.tileX && piece.tileY === home.tileY)).toBe(false);
    }
    for (const offset of [-3, 7]) for (let y = QUAY.tileY + 6; y <= QUAY.tileY + 11; y++) {
      const x = QUAY.tileX + offset;
      for (const i of [x, x + 1]) expect(cells[`${i},${y}`]?.parts?.at(-1)?.slot).toBe('path:boards');
      for (const i of [x - 1, x + 2]) expect(cells[`${i},${y}`]).toBeUndefined();
    }
  });
  it('can withdraw the first bundle and restore an earlier one without touching the island', () => {
    const dir = mkdtempSync(join(tmpdir(), 'steinseng-'));
    try {
      const selected = join(dir, 'steinseng');
      for (const name of ['first', 'next']) {
        const folder = join(dir, name);
        mkdirSync(join(folder, 'land'), { recursive: true });
        expect(() => selectLand(dir, folder)).toThrow('Incomplete');
        writeFileSync(join(folder, 'complete.json'), '{}');
        writeFileSync(join(folder, 'land/manifest.json'), '{}');
        selectLand(dir, folder);
        expect(readlinkSync(selected)).toBe(join(folder, 'land'));
        expect(() => selectLand(dir, folder)).toThrow();
        if (name === 'first') {
          rmSync(selected);
          writeFileSync(selected, 'unrelated');
          expect(() => selectLand(dir)).toThrow('symlink');
          rmSync(selected);
          symlinkSync(join(folder, 'land'), selected);
        }
        selectLand(dir);
        if (name === 'first') {
          expect(existsSync(selected)).toBe(false);
          symlinkSync(join(folder, 'land'), selected);
        } else expect(readlinkSync(selected)).toBe(join(dir, 'first/land'));
      }
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
});

it('fits the smaller shore yards around walkable thresholds, paths and rounds using the real footprints', () => {
  const cells: Record<string, MapDocumentV3CellOverride> = {};
  for (const [x, y] of Object.values(settlements)) {
    for (let i = -18; i <= 18; i++) for (let j = -18; j <= 18; j++) cells[`${x + i},${y + j}`] = { surface: 'grass', biome: 'meadow' };
  }
  const pieces = shorePlaces(cells);
  expect(shorePlaces({ ...cells })).toEqual(pieces);
  for (const [x, y] of Object.values(settlements)) {
    const local = (a: number, b: number) => Math.abs(a - x) < 20 && Math.abs(b - y) < 20;
    const at = (a: number, b: number) => (b - y + 32) * 64 + a - x + 32;
    const group = pieces.filter((p) => local(p.tileX, p.tileY));
    expect(group.some((p) => p.asset.includes('lamp'))).toBe(true);
    const art = northObjects(
      group.map((p) => ({ ...p, tileX: p.tileX - x + 32, tileY: p.tileY - y + 32 })),
      0,
      new Map(),
      () => ({ assetId: 1, revision: 'test' }),
      'shore',
    );
    const ground: Record<string, MapDocumentV3CellOverride> = {};
    const targets: number[] = [];
    for (const [point, cell] of Object.entries(cells)) {
      const [a, b] = point.split(',').map(Number) as [number, number];
      if (!local(a, b)) continue;
      ground[`${a - x + 32},${b - y + 32}`] = cell;
      if (cell.parts?.some((part) => part.slot.startsWith('path:'))) targets.push(at(a, b));
    }
    const empty = migrateMapDocumentV2(
      createEmptyMapDocument({ id: 'shore', title: 'Shore', width: 64, height: 64, baseSurface: 'grass' }),
    );
    const { full } = walkedWithThings({ ...empty, ...art, cells: ground }, bootstrapContentRegistry(), [32, 32]);
    for (const [a, b] of thresholds) if (local(a, b)) targets.push(at(a, b));
    for (const person of shorePeople)
      for (const { stops } of person.rounds) for (const { tileX: a, tileY: b } of stops) if (local(a, b)) targets.push(at(a, b));
    for (const index of targets) expect(full[index], `at ${x + (index % 64) - 32},${y + Math.floor(index / 64) - 32}`).toBe(1);
  }
});

it('joins the mill wheel to the river, leaves the beach bare and keeps a board only at the camp and quay', () => {
  const cells: Record<string, MapDocumentV3CellOverride> = {};
  for (const [x, y] of Object.values(settlements)) {
    for (let i = -18; i <= 18; i++) for (let j = -18; j <= 18; j++) cells[`${x + i},${y + j}`] = { surface: 'grass', biome: 'meadow' };
  }
  const pieces = [...shorePlaces(cells), ...northQuay(cells)];
  expect(pieces.filter(p => p.asset.endsWith('_notice_board')).map(p => p.tileX).sort()).toEqual([646,657]);
  const ferry = pieces.find(p => p.asset === 'prop_isle_ferry')!;
  for (let y = ferry.tileY + 1; y <= 875; y++) for (const x of [ferry.tileX, ferry.tileX + 1])
    expect(cells[x + ',' + y]!.parts?.at(-1)?.slot).toBe('path:boards');
  expect(cells['427,875']!.parts?.at(-1)?.slot).toBe('path:dirt');
  expect(pieces.some(p => p.tileX > 870 && p.asset.includes('flower'))).toBe(false);
  expect(cells['646,886']!.parts?.some(part => part.slot.startsWith('path:'))).toBe(false);
  const wheel = pieces.find(p => p.asset.endsWith('_waterwheel'))!;
  const water = new Set([wheel.tileX + ',' + wheel.tileY]);
  for (const point of water) {
    expect(cells[point]?.surface).toBe('water');
    const [x,y] = point.split(',').map(Number) as [number,number];
    for (const key of [`${x-1},${y}`,`${x+1},${y}`,`${x},${y-1}`,`${x},${y+1}`]) if (cells[key]?.surface === 'water') water.add(key);
  }
  expect(water.has('714,863') && water.has('764,862')).toBe(true);
  for (const key of ['744,867','744,868','744,869','744,870','747,870','747,871','751,871','751,869'])
    expect(cells[key]!.parts?.some(part => part.slot === 'path:dirt')).toBe(true);
  for (let x = 875; x <= 899; x++) {
    const beach = cells[x + ',986']!;
    expect(beach.surface).toBe('sand');
    expect(beach.parts?.some(part => part.slot.startsWith('path:'))).toBe(false);
  }
});
