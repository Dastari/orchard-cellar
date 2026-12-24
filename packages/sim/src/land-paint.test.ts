import { describe, expect, it } from 'vitest';
import { landIsWritten, landOfCell, type LandPaint, type LandPart, type LandUsual } from './land-paint.js';
import type { CellPart } from './map-cell-parts.js';
import { migrateMapDocumentV2, parseMapDocumentV3, serializeMapDocumentV3, type MapDocumentV3 } from './map-document-v3.js';
import type { MapPoint } from './map-editing.js';
import { pavingFamilyOf } from './paving-ground.js';
import { createEmptyMapDocument } from './terrain-lab.js';
import { terrainBrush, TerrainStroke, type TerrainPaint } from './terrain-paint.js';

const SIZE = 32;
const USUAL: Readonly<Record<string, LandUsual>> = {
  green: { water: 'fresh', rock: 'layers', belt: 6, wood: 'mixed' }, snow: { water: 'cold', rock: 'snow', belt: 6, wood: 'snowpine' },
  desert: { water: 'oasis', rock: 'desert', belt: 6 }, volcanic: { water: 'hot', rock: 'basalt', belt: 6, wood: 'charred' }, moon: { water: 'still', rock: 'glass', belt: 8, paths: 'snow' },
};
const ALL: Readonly<Record<LandPart, string>> = { ground: 'own', path: 'own', water: 'own', rock: 'own', wood: 'own' };
const land = (name: string, parts: LandPaint['parts'] = ALL, belt = 6): LandPaint => ({ kind: 'land', land: name, parts, belt, usual: USUAL, ...(name === 'desert' ? { biome: 'desert', surface: 'sand' } as const : name === 'volcanic' ? { biome: 'volcanic_ash', surface: 'stone' } as const : { biome: 'meadow', surface: 'grass' } as const) });
const field = (): MapDocumentV3 => migrateMapDocumentV2(createEmptyMapDocument({ width: SIZE, height: SIZE, id: 'land', title: 'Land' }));
const box = (x: number, y: number, w: number, h: number): MapPoint[] => Array.from({ length: w * h }, (_, i) => ({ tileX: x + i % w, tileY: y + Math.floor(i / w) }));
const stroke = (document: MapDocumentV3, paint: TerrainPaint, tiles: readonly MapPoint[]) => { const made = new TerrainStroke(document, paint); made.add(tiles); return made; };
const lay = (document: MapDocumentV3, ...strokes: readonly (readonly [TerrainPaint, readonly MapPoint[]])[]) => strokes.reduce((map, [paint, tiles]) => stroke(map, paint, tiles).finish(), document);
const RIVER: TerrainPaint = { kind: 'water', biome: 'freshwater' }, SEA: TerrainPaint = { kind: 'water', biome: 'water' }, HILL: TerrainPaint = { kind: 'height', change: 2 };
const path = (family: string): TerrainPaint => ({ kind: 'path', family });
/** The parts of a tile as `slot=family`. */
const at = (made: TerrainStroke, x: number, y: number): readonly string[] => (made.cellAt(x, y).parts ?? []).map(({ slot, family }) => `${slot}=${family}`).sort();
const withParts = (document: MapDocumentV3, tiles: readonly MapPoint[], parts: readonly CellPart[]): MapDocumentV3 => ({ ...document, cells: { ...document.cells, ...Object.fromEntries(tiles.map(({ tileX, tileY }) => [`${tileX},${tileY}`, { ...document.cells[`${tileX},${tileY}`], parts }])) } });
/** A place with a river, a hill, a street, a field edge and the sea. */
const place = () => lay(field(), [RIVER, box(6, 0, 3, SIZE)], [HILL, box(14, 6, 8, 6)], [path('village_setts'), box(12, 20, 12, 2)], [SEA, box(28, 0, 4, SIZE)]);

describe('painting a land', () => {
  it('says which land a tile is, and leaves the mix of its grounds to the painter', () => {
    const snow = stroke(field(), land('snow'), box(8, 8, 6, 6));
    expect(at(snow, 10, 10)).toEqual(['land=snow']);
    expect(snow.cellAt(10, 10)).toMatchObject({ biome: 'meadow', surface: 'grass', elevation: 0 });
    expect(at(stroke(field(), land('snow', { ground: 'ice' }), box(8, 8, 2, 2)), 8, 8)).toEqual(['ground=ice', 'land=snow']);
    // Desert and ash are ground of their own for animals, plants and feet.
    expect(stroke(field(), land('desert'), box(8, 8, 6, 6)).cellAt(10, 10)).toMatchObject({ biome: 'desert', surface: 'sand' });
    expect(landOfCell({ biome: 'oasis', parts: undefined })).toBe('desert');
    expect(landOfCell({ biome: 'desert', parts: [{ slot: 'land', family: 'snow' }] })).toBe('snow');
  });

  it('gives river, cliff, street and wood the look of the new land and keeps their shape', () => {
    const before = withParts(place(), box(2, 2, 2, 2), [{ slot: 'forest', family: 'oak' }]), made = stroke(before, land('snow'), box(0, 0, 26, 28));
    expect(at(made, 7, 10)).toEqual(['land=snow']);
    expect(at(made, 16, 8)).toEqual(['land=snow']);
    expect(at(made, 14, 20)).toEqual(['land=snow', 'path:cobble=snow']);
    expect(at(made, 2, 2)).toEqual(['forest=snowpine', 'land=snow']);
    expect(made.cellAt(14, 20)).toMatchObject({ biome: 'paving', surface: 'stone' });
    expect(made.cellAt(7, 10)).toMatchObject({ biome: 'freshwater', surface: 'water' });
    expect(made.cellAt(16, 8).elevation).toBe(2);
    // A land without paths of its own lays those of another; one without woods leaves the wood alone.
    expect(at(stroke(before, land('moon'), box(12, 18, 6, 6)), 14, 20)).toContain('path:cobble=snow');
    expect(at(stroke(before, land('desert'), box(0, 0, 6, 6)), 2, 2)).toContain('forest=oak');
  });

  it('turns a way of basalt and ash into a path of the new land, and keeps it in a volcanic one', () => {
    const start = lay(field(), [path('oldroad'), box(8, 8, 4, 1)]), look = (name: string) => at(stroke(start, land(name), box(4, 4, 12, 12)), 9, 8);
    expect(look('snow').filter(part => part.startsWith('path:'))).toEqual(['path:cobble=snow']); expect(look('volcanic').filter(part => part.startsWith('path:'))).toEqual(['path:oldroad=volcanic']);
  });

  it('writes down the old look of every part that is not painted along', () => {
    const made = stroke(place(), land('snow', { ground: 'own' }), box(0, 0, 26, 28));
    expect(at(made, 7, 10)).toEqual(['kind_of_water=fresh', 'land=snow']);
    expect(at(made, 16, 8)).toEqual(['land=snow', 'rock=layers']);
    expect(pavingFamilyOf(made.cellAt(14, 20).parts)?.id).toBe('village_setts');
    // The same again, now with water and rock: nothing of the green land is left.
    const all = stroke(made.finish(), land('snow'), box(0, 0, 26, 28));
    expect([at(all, 7, 10), at(all, 16, 8)]).toEqual([['land=snow'], ['land=snow']]);
  });

  it('paints one part alone, without touching the land', () => {
    const only = (parts: LandPaint['parts'], x: number, y: number) => at(stroke(place(), land('snow', parts), box(0, 0, 26, 28)), x, y);
    expect(only({ water: 'own' }, 7, 10)).toEqual(['kind_of_water=cold']);
    expect(only({ water: 'hole' }, 7, 10)).toEqual(['kind_of_water=hole']);
    expect(only({ rock: 'own' }, 16, 8)).toEqual(['rock=snow']);
    expect(only({ path: 'brick' }, 14, 20)).toEqual(['path:brick=snow']);
    for (const parts of [{ water: 'own' }, { rock: 'own' }, { path: 'own' }]) expect(only(parts, 11, 14)).toEqual([]);
  });

  it('leaves quays, mown grass and trodden trails, which were laid for their place', () => {
    const map = withParts(lay(field(), [path('village_worn'), box(4, 4, 3, 3)], [path('village_mown'), box(10, 4, 3, 3)]), box(16, 4, 2, 2), [{ slot: 'path:trodden', family: 'any' }]);
    const made = stroke(map, land('snow'), box(0, 0, 24, 12));
    expect([at(made, 5, 5), at(made, 11, 5), at(made, 16, 4)]).toEqual([['land=snow', 'surface=village_worn'], ['land=snow', 'surface=village_mown'], ['land=snow', 'path:trodden=any']]);
  });

  it('writes the width of the meeting on both sides of the border, and nothing where it is the usual one', () => {
    const wide = stroke(field(), land('snow', ALL, 3), box(10, 10, 8, 8));
    expect(at(wide, 12, 12)).toEqual(['belt=3', 'land=snow']);
    // Four tiles beside the stroke see across the widest belt, the fifth does not.
    expect([9, 6, 5].map(x => at(wide, x, 13))).toEqual([['belt=3'], ['belt=3'], []]);
    expect(at(stroke(field(), land('snow', ALL, 6), box(10, 10, 8, 8)), 9, 13)).toEqual([]);
    // A hard edge that is painted over with the usual width is gone on both sides.
    const hard = stroke(field(), land('snow', ALL, 0), box(10, 10, 8, 8)), again = stroke(hard.finish(), land('snow'), box(10, 10, 8, 8));
    expect([at(hard, 9, 13), at(hard, 10, 13)]).toEqual([['belt=0'], ['belt=0', 'land=snow']]);
    expect([at(again, 9, 13), at(again, 10, 13)]).toEqual([[], ['land=snow']]);
    // More snow beside snow is no border.
    expect(at(stroke(hard.finish(), land('snow', ALL, 2), box(18, 10, 4, 8)), 15, 13)).toEqual(['belt=0', 'land=snow']);
  });

  it('never touches the sea, and keeps the sand beside it', () => {
    const made = stroke(place(), land('snow', ALL, 0), box(20, 0, 12, SIZE));
    expect([at(made, 29, 5), at(made, 28, 5)]).toEqual([[], []]);
    expect(made.cellAt(27, 5)).toMatchObject({ biome: 'beach', surface: 'sand' });
  });

  it('sees the map go on past its edge, not begin again on the other side', () => {
    const map = lay(field(), [SEA, box(28, 0, 4, SIZE)]), made = stroke(map, land('snow'), box(0, 0, 3, SIZE));
    expect([made.cellAt(-1, 10), made.cellAt(31, 9), made.cellAt(32, 9)].map(({ surface }) => surface)).toEqual(['grass', 'water', 'water']);
  });

  it('finds no fault in a strip or a dot of land, because each ground has an edge of its own', () => {
    for (const name of ['snow', 'desert', 'volcanic']) for (const tiles of [box(8, 8, 1, 1), box(8, 8, 9, 1), box(8, 8, 1, 9)]) expect(stroke(field(), land(name), tiles).faults()).toEqual([]);
  });

  it('gives the same map in any order, changes nothing but looks, and survives being saved', () => {
    let state = 7; const roll = (below: number) => { state = Math.imul(state, 1103515245) + 12345 >>> 0; return (state >>> 8) % below; };
    const names = ['green', 'snow', 'desert', 'volcanic', 'moon'];
    let map = withParts(place(), box(2, 2, 3, 3), [{ slot: 'forest', family: 'oak' }, { slot: 'solid', family: 'ffff' }]);
    map = { ...map, cells: { ...map.cells, '3,3': { ...map.cells['3,3'], collision: 'force_block', collisionReason: 'forest' } } };
    for (let turn = 0; turn < 24; turn += 1) {
      const parts = Object.fromEntries(Object.entries(ALL).filter((_, index) => index === 0 ? roll(4) > 0 : roll(3) > 0)) as LandPaint['parts'], paint = land(names[roll(names.length)]!, parts, roll(9));
      const tiles: MapPoint[] = []; let x = roll(SIZE), y = roll(SIZE);
      for (let step = 0; step < 14; step += 1) { tiles.push(...terrainBrush({ tileX: x, tileY: y }, 1 + turn % 5)); x += roll(3) - 1; y += roll(3) - 1; }
      const before = serializeMapDocumentV3(map), made = stroke(map, paint, tiles), backwards = new TerrainStroke(map, paint); for (const tile of [...tiles].reverse()) backwards.add([tile]);
      const next = made.finish();
      expect(next.cells).toEqual(backwards.finish().cells);
      // Taking it back is dropping it: the map it began on is untouched.
      expect(serializeMapDocumentV3(map)).toBe(before);
      const none = new TerrainStroke(map, paint);
      for (let index = 0; index < SIZE * SIZE; index += 1) {
        const tx = index % SIZE, ty = Math.floor(index / SIZE), old = none.cellAt(tx, ty), now = made.cellAt(tx, ty), key = `${tx},${ty}`;
        expect([now.elevation, now.feature, now.surface === 'water', now.biome === 'paving', next.cells[key]?.collision]).toEqual([old.elevation, old.feature, old.surface === 'water', old.biome === 'paving', map.cells[key]?.collision]);
      }
      map = parseMapDocumentV3(serializeMapDocumentV3(next))!;
      // The file leaves out what is usual, so the saved forms are compared.
      expect(serializeMapDocumentV3(map)).toBe(serializeMapDocumentV3(next));
    }
    expect(Object.values(map.cells).some(({ parts }) => landIsWritten(parts))).toBe(true);
  });
});
