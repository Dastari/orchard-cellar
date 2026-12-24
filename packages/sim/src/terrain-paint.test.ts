import { describe, expect, it } from 'vitest';
import { createEmptyMapDocument } from './terrain-lab.js';
import { migrateMapDocumentV2, parseMapDocumentV3, serializeMapDocumentV3, type MapDocumentV3 } from './map-document-v3.js';
import type { MapPoint } from './map-editing.js';
import type { TerrainTransition } from './terrain-elevation.js';
import { terrainPlacementRefusal } from './terrain-placement.js';
import { stairSupportTiles, terrainBrush, terrainPaintFaultMessage, terrainPaintFaultsOf, TerrainStroke, type TerrainPaint } from './terrain-paint.js';

const SIZE = 28;
const field = (size = SIZE): MapDocumentV3 => migrateMapDocumentV2(createEmptyMapDocument({ width: size, height: size, id: 'paint', title: 'Paint' }));
const RIVER: TerrainPaint = { kind: 'water', biome: 'freshwater' }, SEA: TerrainPaint = { kind: 'water', biome: 'water' };
const GRASS: TerrainPaint = { kind: 'ground', biome: 'meadow', surface: 'grass' }, SAND: TerrainPaint = { kind: 'ground', biome: 'beach', surface: 'sand' };
const RAISE: TerrainPaint = { kind: 'height', change: 1 }, LOWER: TerrainPaint = { kind: 'height', change: -1 }, SETTS: TerrainPaint = { kind: 'path', family: 'village_setts' };
const resolved = (document: MapDocumentV3, x: number, y: number) => new TerrainStroke(document, RAISE).cellAt(x, y);
const p = (tileX: number, tileY: number): MapPoint => ({ tileX, tileY });
const box = (x: number, y: number, w: number, h: number): MapPoint[] => Array.from({ length: w * h }, (_, i) => p(x + i % w, y + Math.floor(i / w)));
const stroke = (document: MapDocumentV3, paint: TerrainPaint, points: readonly MapPoint[]) => { const made = new TerrainStroke(document, paint); made.add(points); return made; };
const painted = (document: MapDocumentV3, paint: TerrainPaint, points: readonly MapPoint[]) => stroke(document, paint, points).finish();
const faults = (made: TerrainStroke) => [...new Set(made.faults().filter(({ before }) => !before).map(({ kind }) => kind))];
const SIGNS: Readonly<Record<string, string>> = { freshwater: '~', waterfall: 'F', water: 'w', beach: 's', paving: 'p' };
/** One sign per tile; a bank is `b`, grass is its level. */
const picture = (made: TerrainStroke, x: number, y: number, w: number, h: number) => Array.from({ length: h }, (_, j) => Array.from({ length: w }, (_, i) => {
  const cell = made.cellAt(x + i, y + j); return cell.surface === 'grass' && cell.biome === 'freshwater' ? 'b' : SIGNS[cell.biome] ?? String(cell.elevation);
}).join(''));
/** Small and repeatable. */
function dice(seed: number): (below: number) => number { let state = seed >>> 0 || 1; return below => { state ^= state << 13; state >>>= 0; state ^= state >>> 17; state ^= state << 5; state >>>= 0; return state % below; }; }
function wander(roll: (below: number) => number, size: number, steps: number, inside = SIZE): MapPoint[] {
  const points: MapPoint[] = []; let x = 8 + roll(inside - 16), y = 8 + roll(inside - 16);
  for (let k = 0; k < steps; k += 1) { points.push(...terrainBrush(p(x, y), size)); x = Math.max(4, Math.min(inside - 5, x + roll(3) - 1)); y = Math.max(4, Math.min(inside - 5, y + roll(3) - 1)); }
  return points;
}

describe('painting terrain', () => {
  it('gives a river of one tile its banks on the grass beside it, and widens nothing', () => {
    const made = stroke(field(), RIVER, box(10, 6, 1, 6));
    expect(picture(made, 8, 5, 5, 4)).toEqual(['0bbb0', '0b~b0', '0b~b0', '0b~b0']);
    expect(faults(made)).toEqual([]);
    const cells = made.finish().cells;
    expect(Object.values(cells).filter(({ surface }) => surface === 'water')).toHaveLength(6);
    expect(cells['9,8']).toMatchObject({ surface: 'grass', biome: 'freshwater' });
  });

  it('draws every river shape on open grass: crosses, corners, slants and dots', () => {
    const shapes = [[...box(6, 10, 9, 1), ...box(10, 6, 1, 9)], Array.from({ length: 9 }, (_, i) => p(6 + i, 6 + i)), [p(10, 10)], [...box(6, 6, 1, 8), ...box(6, 13, 8, 1)]];
    for (const shape of shapes) expect(faults(stroke(field(), RIVER, shape))).toEqual([]);
  });

  it('says where two waters leave too little grass between them', () => {
    const made = stroke(field(), RIVER, [...box(6, 8, 6, 1), ...box(6, 10, 6, 1)]);
    expect(faults(made)).toEqual(['bank_without_ground']);
    expect(terrainPaintFaultMessage(made.faults()[0]!)).toMatch(/three tiles/u);
    expect(faults(stroke(field(), RIVER, [...box(6, 8, 6, 1), ...box(6, 12, 6, 1)]))).toEqual([]);
  });

  it('says what is missing where a ground has no drawing beside water, and paints it all the same', () => {
    const made = stroke(painted(field(), SAND, box(4, 4, 12, 12)), RIVER, box(9, 6, 1, 6));
    expect(picture(made, 8, 7, 3, 1)).toEqual(['s~s']);
    expect(faults(made)).toEqual(['ground_border_missing', 'water_closed_by_banks']);
  });

  it('turns a river that leaves high ground into a waterfall as wide as its water', () => {
    const made = stroke(painted(field(), RAISE, box(4, 4, 16, 8)), RIVER, box(10, 6, 2, 14));
    expect(picture(made, 8, 10, 6, 7)).toEqual(['1b~~b1', '1FFFF1', '0FFFF0', '0FFFF0', '0b~~b0', '0b~~b0', '0b~~b0']);
    expect(faults(made)).toEqual([]);
    // Taking the hill away gives the river back.
    expect(picture(stroke(made.finish(), LOWER, box(4, 4, 16, 8)), 8, 10, 6, 4)).toEqual(['0b~~b0', '0b~~b0', '0b~~b0', '0b~~b0']);
  });

  it.each([3, 5, 8])('lets a river fall over a sheer wall of %i steps, as wide as its water', (steps) => {
    const hill = painted(field(40), { kind: 'level', elevation: steps }, box(4, 4, 16, 8)), made = stroke(hill, RIVER, box(10, 6, 2, 32));
    const rows = picture(made, 8, 11, 6, 2 * steps + 3);
    expect(rows.slice(0, 1)).toEqual([`${steps}FFFF${steps}`]);
    expect(rows.slice(1, 1 + 2 * steps)).toEqual(Array.from({ length: 2 * steps }, () => '0FFFF0'));
    expect(rows.slice(1 + 2 * steps)).toEqual(['0b~~b0', '0b~~b0']);
    expect(faults(made)).toEqual([]);
  });

  it.each([4, 8])('clears what grew on the rocks below a new wall of %i steps, down to its foot', (steps) => {
    const { closed } = stroke(field(40), { kind: 'level', elevation: steps }, box(10, 6, 6, 6)).closed(), rows = closed.filter(({ tileX }) => tileX === 12).map(({ tileY }) => tileY);
    expect(Math.max(...rows)).toBe(11 + 2 * steps);
  });

  it('names a river that runs over the side or the back of a hill, where no waterfall is drawn', () => {
    const hill = painted(field(), RAISE, box(8, 8, 8, 8));
    expect(faults(stroke(hill, RIVER, box(4, 11, 8, 2)))).toContain('water_drop_without_fall');
  });

  it('puts sand between grass and a new sea, and sand around new land in the sea', () => {
    expect(picture(stroke(field(), SEA, box(8, 8, 4, 4)), 5, 9, 10, 1)).toEqual(['0sswwwwss0']);
    const sea = painted(field(), SEA, box(0, 0, SIZE, SIZE)), land = stroke(sea, GRASS, box(8, 8, 8, 8));
    expect(picture(land, 7, 11, 10, 1)).toEqual(['wss0000ssw']);
    expect(faults(land)).toEqual([]);
  });

  it('raises a tile once in a stroke, however often the brush goes over it', () => {
    const made = new TerrainStroke(field(), RAISE);
    made.add(box(8, 8, 4, 4)); expect(made.add(box(8, 8, 4, 4)).changed).toEqual([]);
    expect(made.cellAt(9, 9).elevation).toBe(1);
    expect(stroke(painted(field(), RAISE, box(8, 8, 4, 4)), RAISE, box(9, 9, 2, 2)).cellAt(9, 9).elevation).toBe(2);
  });

  it('names a ledge of one tile', () => { expect(faults(stroke(field(), RAISE, box(8, 8, 1, 6)))).toEqual(['cliff_too_thin']); });

  it('keeps the tiles that carry stairs and says which, so the map can still be published', () => {
    const stairs = [10, 11].map((x): TerrainTransition => ({ kind: 'stairs', direction: 'up', contourLevel: 1, lowerTileX: x, lowerTileY: 12, upperTileX: x, upperTileY: 11 }));
    const hill = { ...painted(field(), RAISE, box(4, 4, 16, 8)), transitions: stairs };
    expect(stairSupportTiles(hill).size).toBe(18);
    const made = stroke(hill, RAISE, box(4, 9, 16, 6));
    expect(made.held()).toHaveLength(18);
    expect(made.cellAt(10, 12).elevation).toBe(0); expect(made.cellAt(5, 9).elevation).toBe(2);
    expect(terrainPlacementRefusal(hill, made.finish())).toBeNull();
    // Paving may run up to the steps and over them.
    expect(stroke(hill, SETTS, box(10, 9, 2, 6)).held()).toEqual([]);
  });

  it('lifts what stands on the ground, and names what is left standing uneven', () => {
    const anchors = [{ id: 'sign', kind: 'poi' as const, tileX: 9, tileY: 9, elevation: 0 }];
    const made = stroke({ ...field(), anchors }, RAISE, box(8, 8, 4, 4));
    expect(made.finish().anchors[0]).toMatchObject({ elevation: 1 });
    expect(stroke({ ...field(), anchors }, RAISE, box(2, 2, 4, 4)).finish().anchors).toBe(anchors);
    expect(made.unsettled()).toEqual([]);
  });

  it('gives a path its family, opens ground that was closed by hand, and leaves a hand-made block under a lift', () => {
    const closed = { ...field(), cells: { '9,9': { collision: 'force_block' as const, collisionReason: 'fallen tree' } } };
    expect(painted(closed, SETTS, box(9, 9, 1, 1)).cells['9,9']).toEqual({ elevation: 0, surface: 'stone', biome: 'paving', parts: [{ slot: 'surface', family: 'village_setts' }] });
    expect(painted(closed, RAISE, box(9, 9, 2, 2)).cells['9,9']).toMatchObject({ elevation: 1, collision: 'force_block', collisionReason: 'fallen tree' });
  });

  it('lays a way of basalt and ash on the ground that is there: lava makes room for a bridge, water does not', () => {
    const way = (family: string): TerrainPaint => ({ kind: 'path', family }), start = field(), fire = { surface: 'dirt', biome: 'lava', elevation: 0 } as const;
    const lava = { ...start, cells: { ...start.cells, ...Object.fromEntries(box(12, 0, 3, SIZE).map(({ tileX, tileY }) => [`${tileX},${tileY}`, { ...start.cells[`${tileX},${tileY}`]!, ...fire }])) } };
    const made = stroke(lava, way('court'), box(8, 10, 10, 2)), was = resolved(lava, 8, 10);
    expect(made.cellAt(8, 10)).toMatchObject({ surface: was.surface, biome: was.biome, elevation: was.elevation, parts: [{ slot: 'path:court', family: 'volcanic' }] });
    expect(made.cellAt(13, 10)).toMatchObject({ biome: 'volcanic_ash', parts: [{ slot: 'path:court', family: 'volcanic' }] }); expect(made.cellAt(13, 9).biome).toBe('lava');
    // One path at a time, whichever comes last.
    const again = stroke(made.finish(), way('ashway'), box(8, 10, 2, 1)); expect(again.cellAt(8, 10).parts).toEqual([{ slot: 'path:ashway', family: 'volcanic' }]);
    const setts = stroke(again.finish(), SETTS, box(8, 10, 1, 1)); expect((setts.cellAt(8, 10).parts ?? []).some(({ slot }) => slot === 'path:ashway')).toBe(false);
    const sea = painted(field(), SEA, box(6, 6, 10, 10)); expect(stroke(sea, way('oldroad'), box(9, 9, 3, 3)).cellAt(10, 10)).toEqual(resolved(sea, 10, 10));
    expect(() => parseMapDocumentV3(serializeMapDocumentV3(setts.finish()))).not.toThrow();
  });

  it('gives the same map in any order, step by step or at once, and the document stays valid', () => {
    const kinds = [RIVER, SEA, GRASS, SAND, RAISE, LOWER, SETTS];
    for (let seed = 1; seed <= 24; seed += 1) {
      const roll = dice(seed * 7919); let map = field();
      for (let turn = 0; turn < 5; turn += 1) {
        const paint = kinds[roll(kinds.length)]!, points = wander(roll, 1 + roll(4), 10 + roll(14));
        const whole = stroke(map, paint, points), steps = new TerrainStroke(map, paint), mixed = [...points].sort((a, b) => (a.tileX * 31 + a.tileY * 17) % 23 - (b.tileX * 31 + b.tileY * 17) % 23);
        for (let at = 0; at < mixed.length; at += 3) steps.add(mixed.slice(at, at + 3));
        const label = `seed ${seed}, turn ${turn}, ${JSON.stringify(paint)}`, next = whole.finish();
        expect(steps.finish().cells, label).toEqual(next.cells);
        // What a stroke says about its own ground is what a look at the finished map says.
        for (const fault of whole.faults()) expect(terrainPaintFaultsOf(next, { minX: 0, minY: 0, maxX: SIZE - 1, maxY: SIZE - 1 }).some(({ tileX, tileY }) => tileX === fault.tileX && tileY === fault.tileY), `${label} ${JSON.stringify(fault)}`).toBe(true);
        map = next;
      }
      expect(serializeMapDocumentV3(parseMapDocumentV3(serializeMapDocumentV3(map)))).toBe(serializeMapDocumentV3(map));
    }
  });

  it('changes exactly the painted tiles into water: no gap, nothing wider, and never the map it began on', () => {
    for (let seed = 1; seed <= 30; seed += 1) {
      const map = field(), before = JSON.stringify(map), points = wander(dice(seed * 104729), 1 + seed % 5, 24), made = stroke(map, RIVER, points), wet = new Set(points.map(({ tileX, tileY }) => `${tileX},${tileY}`));
      for (let y = 0; y < SIZE; y += 1) for (let x = 0; x < SIZE; x += 1) expect(made.cellAt(x, y).surface === 'water', `${seed}: ${x},${y}`).toBe(wet.has(`${x},${y}`));
      // On open grass the only thing a river cannot do is run beside itself with too little grass between.
      expect(faults(made).filter(kind => kind !== 'bank_without_ground')).toEqual([]);
      expect(JSON.stringify(map)).toBe(before);
    }
  });

  it('reports the tiles each step changed, so a picture that follows the steps ends as the map does', () => {
    const made = new TerrainStroke(painted(field(), RAISE, box(6, 6, 12, 6)), RIVER), seen = new Map<string, unknown>();
    for (let y = 8; y < 20; y += 1) for (const { tileX, tileY } of made.add(terrainBrush(p(11, y), 2)).changed) seen.set(`${tileX},${tileY}`, made.override(tileX, tileY));
    expect([...seen].filter(([key, cell]) => JSON.stringify(cell) !== JSON.stringify(made.document.cells[key])).length).toBe(made.cells().size);
    for (const [key, cell] of made.cells()) expect(seen.get(key)).toEqual(cell);
  });

  it('keeps brushes the size they say', () => {
    expect([1, 2, 3].map(size => terrainBrush(p(5, 5), size).length)).toEqual([1, 4, 9]);
    expect(terrainBrush(p(5, 5), 5)).toHaveLength(21); expect(terrainBrush(p(5, 5), 5, 'square')).toHaveLength(25);
  });
});
