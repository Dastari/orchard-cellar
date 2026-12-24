import { describe, expect, it } from 'vitest';
import { createEmptyMapDocument, migrateMapDocumentV2, TerrainStroke, type MapDocumentV3, type TerrainPaint } from '@orchard/sim';
import { paintedSquares } from '../../world-chunks/painted-parts.js';
import { changedSquares, LiveLook } from './live-look.js';
import { buildMapEditorTerrain } from './editor-terrain-build.js';

const map = (): MapDocumentV3 => migrateMapDocumentV2(createEmptyMapDocument({ width: 96, height: 96, id: 'field', title: 'Field' }));
const names = (places: readonly { squareX: number; squareY: number }[]) => places.map(({ squareX, squareY }) => `${squareX},${squareY}`).sort();
const WATER: TerrainPaint = { kind: 'water', biome: 'freshwater' }, SNOW: TerrainPaint = { kind: 'land', land: 'snow', biome: 'meadow', surface: 'grass', parts: { ground: 'own' }, belt: 6, usual: { green: { water: 'brook', rock: 'layers', belt: 6 }, snow: { water: 'cold', rock: 'snow', belt: 6 } } };
const after = (before: MapDocumentV3, paint: TerrainPaint, tileX: number, tileY: number): MapDocumentV3 => { const stroke = new TerrainStroke(before, paint); stroke.add([{ tileX, tileY }]); return stroke.finish(); };

describe('what of the edited map is shown painted', () => {
  it('finds the squares that a change may show differently, cliffs further north by their height', () => {
    const plain = map(), hill = { ...plain, cells: { '40,40': { elevation: 7 } } } as unknown as MapDocumentV3;
    expect(names(changedSquares(plain, plain).ground)).toEqual([]);
    const { ground, wall, sea } = changedSquares(plain, hill); expect(names(ground)).toEqual(['2,2']); expect(names(sea)).toEqual(['2,2']); expect(names(wall)).toEqual(['2,1', '2,2']);
    // The same cells read from the world a second time are no change, and neither is a height that was there already.
    expect(names(changedSquares(hill, structuredClone(hill)).wall)).toEqual([]);
    expect(names(changedSquares(plain, { ...plain, cells: { '40,40': { biome: 'beach' } } } as unknown as MapDocumentV3, () => 15).wall)).toEqual(['2,1', '2,2']);
  });

  it('keeps an island of tiles as tiles, lets painted ground grow, and always paints a painted land', () => {
    const look = new LiveLook(), plain = map(), rule = (document: MapDocumentV3) => look.rule(document, plain, buildMapEditorTerrain(document)), pond = after(plain, WATER, 20, 20), snow = after(plain, SNOW, 20, 20);
    expect(rule(pond)({ layer: 'ground', squareX: 1, squareY: 1 })).toBe(false); expect(rule(snow)({ layer: 'ground', squareX: 1, squareY: 1 })).toBe(true);
    const live = paintedSquares([{ squareX: 0, squareY: 1, painter: 'ground' }]); expect(look.set(live)).toBe(true); expect(look.set(live)).toBe(false);
    expect(rule(plain)({ layer: 'ground', squareX: 0, squareY: 1 })).toBe(true); expect(rule(plain)({ layer: 'ground', squareX: 1, squareY: 1 })).toBe(false);
    expect(rule(pond)({ layer: 'ground', squareX: 1, squareY: 1 })).toBe(true); expect(rule(pond)({ layer: 'ground', squareX: 4, squareY: 4 })).toBe(false);
  });

  it('hands out the same rule while nothing changed, so that the painters are left in peace', () => {
    const look = new LiveLook(), plain = map(), terrain = buildMapEditorTerrain(plain); look.set(paintedSquares([{ squareX: 0, squareY: 0, painter: 'ground' }]));
    const rule = look.rule(plain, plain, terrain); expect(look.rule(plain, plain, terrain)).toBe(rule); expect(look.rule({ ...plain, landmarks: [...plain.landmarks] }, plain, terrain)).toBe(rule);
  });
});
