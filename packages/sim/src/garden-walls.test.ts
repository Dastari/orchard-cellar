import { describe, expect, it } from 'vitest';
import { connectedObjectIsTall, mapObjectConnectionMasks } from './connected-objects.js';
import { createEmptyMapDocument, playerHitboxBounds } from './index.js';
import { migrateMapDocumentV2, type MapDocumentV3 } from './map-document-v3.js';
import { createMapPrefabDocument } from './map-prefab.js';
import { mapObjectCollisionObstacles } from './object-bounds.js';
import { FIXED_UNITS_PER_PIXEL } from './state.js';

const SIGNS: Readonly<Record<string, string>> = {
  '#': 'prop_garden_wall', i: 'prop_garden_wall_ivy', P: 'prop_garden_wall_pier', L: 'prop_garden_wall_pier_lamp', G: 'prop_garden_wall_gate_pier',
  o: 'prop_garden_gate_open', s: 'prop_garden_gate_shut', S: 'prop_garden_gate_side_shut', l: 'prop_garden_gate_side_leaf',
  H: 'building_country_house', p: 'prop_garden_pavilion', b: 'prop_garden_pavilion_back', a: 'prop_garden_rose_arch_red',
};
/** A map from a drawing, one sign a tile. */
function garden(rows: readonly string[]): MapDocumentV3 {
  const signs = [...new Set(rows.join('').replaceAll('.', ''))], width = Math.max(8, rows[0]!.length), height = Math.max(8, rows.length);
  return {
    ...migrateMapDocumentV2(createEmptyMapDocument({ id: 'garden', title: 'Garden', width, height })),
    prefabs: signs.map(sign => ({
      ...createMapPrefabDocument({ id: SIGNS[sign]!.replaceAll('_', '-'), title: SIGNS[sign]! }),
      placements: [{ id: 'visual', assetId: 1, elevation: 0, assetName: SIGNS[sign]!, tileX: 0, tileY: 0, layer: 'object' as const, quarterTurns: 0 as const, flipX: false, visual: { kind: 'state' as const, name: 'base', frameIndex: 0 } }],
      cells: [{ id: 'cell-0', tileX: 0, tileY: 0, elevation: 0, collisionMask: 65_535 }],
    })),
    objects: rows.flatMap((row, tileY) => [...row].flatMap((sign, tileX) => (sign === '.' ? [] : [{
      id: `${tileX}-${tileY}`, prefabId: SIGNS[sign]!.replaceAll('_', '-'), prefabRevision: 0, tileX, tileY, elevation: 0, layer: 'objects' as const, quarterTurns: 0 as const, flipX: false, enabled: true,
    }]))),
  };
}
/** Every place, in pixels, that a player can walk to: one number for each separate piece of ground. */
function ground(document: MapDocumentV3) {
  const width = document.width * 16, height = document.height * 16, free = new Uint8Array(width * height).fill(1), region = new Int32Array(width * height), feet = playerHitboxBounds({ x: 0, y: 0 });
  const px = (value: number) => value / FIXED_UNITS_PER_PIXEL;
  for (const object of document.objects) for (const box of mapObjectCollisionObstacles(document, object)) {
    const left = Math.floor(px(box.left - feet.right)) + 1, right = Math.ceil(px(box.right + 1 - feet.left)) - 1, top = Math.floor(px(box.top - feet.bottom)) + 1, bottom = Math.ceil(px(box.bottom + 1 - feet.top)) - 1;
    for (let y = Math.max(0, top); y <= Math.min(height - 1, bottom); y += 1) for (let x = Math.max(0, left); x <= Math.min(width - 1, right); x += 1) free[y * width + x] = 0;
  }
  let regions = 0;
  for (let start = 0; start < free.length; start += 1) {
    if (!free[start] || region[start]) continue;
    const queue = [start]; region[start] = regions += 1;
    while (queue.length > 0) {
      const at = queue.pop()!, x = at % width;
      for (const next of [x > 0 ? at - 1 : -1, x < width - 1 ? at + 1 : -1, at - width, at + width]) if (next >= 0 && next < free.length && free[next] && !region[next]) { region[next] = regions; queue.push(next); }
    }
  }
  return { regions, at: (tileX: number, tileY: number, foot = 14) => region[(tileY * 16 + foot) * width + tileX * 16 + 8]! };
}
/** Not a rectangle: corners that point in, corners that point out, a wall that ends free inside and one that ends on another. */
const outline = (gate: string) => [
  '................',
  '..L###L####L....',
  '..#...#....#....',
  '..i...#....P##L.',
  '..#...........#.',
  '..L##P...###..i.',
  '.....#........#.',
  '.....LiG.' + gate + '.G#L.',
  '................',
  '................'];

describe('garden walls', () => {
  it('walls, ivy and every pier join each other, and a gate joins nothing', () => {
    const masks = mapObjectConnectionMasks(garden(outline('o')));
    expect(masks.get('2-1')).toEqual({ family: 'garden_wall_pier_lamp', mask: 2 | 4 });
    expect(masks.get('6-1')?.mask).toBe(2 | 4 | 8);
    expect(masks.get('2-3')).toEqual({ family: 'garden_wall_ivy', mask: 1 | 4 });
    expect(masks.get('6-3')?.mask).toBe(1);
    expect(masks.get('11-3')).toEqual({ family: 'garden_wall_pier', mask: 1 | 2 });
    expect(masks.get('7-7')).toEqual({ family: 'garden_wall_gate_pier', mask: 8 });
    expect(masks.has('9-7')).toBe(false);
  });
  it('a closed wall lets nobody through, the open gate does, and nobody gets stuck anywhere along it', () => {
    const shut = ground(garden(outline('s'))), open = ground(garden(outline('o')));
    expect(shut.at(8, 4)).toBeGreaterThan(0);
    expect(shut.at(8, 4)).not.toBe(shut.at(0, 0));
    expect(shut.regions).toBe(2);
    expect(open.at(8, 4)).toBe(open.at(0, 0));
    expect(open.regions).toBe(1);
  });
  it('the gate in a side wall closes it, and its two open leaves let people walk between them', () => {
    const side = (...middle: string[]) => ['............', '..L###L.....', '..#...#.....', '..#...G.....', ...middle, '..#...G.....', '..L###L.....', '............', '............'];
    const shut = ground(garden(side('..#.........', '..#...S.....', '..#.........'))), open = ground(garden(side('..#...l.....', '..#.........', '..#...l.....')));
    expect(shut.at(4, 5)).not.toBe(shut.at(0, 0));
    expect(shut.regions).toBe(2);
    expect(open.at(4, 5)).toBe(open.at(0, 0));
    expect(open.regions).toBe(1);
  });
  it('one walks to the door of the country house, into the pavilion and under the arch', () => {
    const empty = '.'.repeat(24), at = (row: string, column: number, sign: string) => `${row.slice(0, column)}${sign}${row.slice(column + 1)}`;
    const house = ground(garden([...Array.from({ length: 6 }, () => empty), at(empty, 11, 'H'), empty, empty, empty]));
    // Between the two columns, with the toes at the door.
    expect(house.at(11, 8, 3)).toBe(house.at(0, 0));
    expect(house.regions).toBe(1);
    const pavilion = ground(garden(['........', '........', '...b....', '........', '...p....', '........', '........', '........']));
    expect(pavilion.at(3, 3)).toBe(pavilion.at(0, 0));
    expect(pavilion.at(3, 3)).toBeGreaterThan(0);
    const arch = ground(garden(['..#.....', '..#.....', '..#.....', '..#a#...', '....#...', '....#...', '....#...', '....#...']));
    expect(arch.at(3, 0)).toBe(arch.at(3, 7));
  });
  it('are taller than a person, unlike a fence', () => {
    for (const family of ['garden_wall', 'garden_wall_ivy', 'garden_wall_pier', 'garden_wall_pier_lamp', 'garden_wall_gate_pier']) expect(connectedObjectIsTall(family)).toBe(true);
    for (const family of ['hedge', 'stone_large_fence']) expect(connectedObjectIsTall(family)).toBe(false);
  });
});
