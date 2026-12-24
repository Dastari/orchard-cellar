import { describe, expect, it } from 'vitest';
import {
  fitHouseWallPart, HOUSE_LAYERS, HOUSE_LOOKS, HOUSE_PARTS, HOUSE_PITCHES, housePartSheet, housePartShines, housePieces, houseRoofPictures, houseSheets,
  type HouseEdge, type HouseLook, type HousePiece, type HousePitch, type HouseRoofSheet, type HouseTile,
} from './house-set.js';

interface Patch { look?: HouseLook; storeys?: number; pitch?: HousePitch; edge?: HouseEdge; x?: number; y?: number }
/** `#` a tile, `G` a tile whose outer edge is a gable. */
const house = (plan: readonly string[], { look = 'old', storeys = 2, pitch = 'normal', edge = 'eaves', x = 0, y = 0 }: Patch = {}): HouseTile[] => plan.flatMap((row, dy) =>
  [...row].flatMap((sign, dx) => (sign === '.' ? [] : [{ tileX: x + dx, tileY: y + dy, look, storeys, pitch, edge: sign === 'G' ? 'gable' as const : edge }])));
const roofs = (pieces: readonly HousePiece[]) => pieces.filter(piece => piece.layer === HOUSE_LAYERS.roof);
/** The roof picture on a tile, and how high it is lifted. */
function roofAt(tiles: readonly HouseTile[], x: number, y: number) {
  const { up, sheet, frame } = roofs(housePieces(tiles)).findLast(piece => piece.tileX === x && piece.tileY === y)!;
  const [, slates, pitch, kind] = /^prop_house_([a-z]+)_roof_([a-z]+)_(.+)$/.exec(sheet)! as unknown as [string, 'pale' | 'old', HousePitch, HouseRoofSheet];
  return { up, pitch, kind, ...houseRoofPictures(slates, pitch, kind)[frame]! };
}
function randomNumbers(seed: number) { let state = seed; return () => { state = (Math.imul(state, 1664525) + 1013904223) >>> 0; return state / 2 ** 32; }; }

const SHEETS = houseSheets();

describe('houses from tiles', () => {
  it('closes the roof over any patch of tiles', () => {
    const random = randomNumbers(20261224), pick = <T,>(list: readonly T[]) => list[Math.floor(random() * list.length)]!;
    for (let round = 0; round < 300; round += 1) {
      const wide = 2 + Math.floor(random() * 9), deep = 2 + Math.floor(random() * 6), tiles = new Map<string, HouseTile>();
      for (let part = 0; part < 1 + round % 3; part += 1) {
        const plan = Array.from({ length: deep }, () => Array.from({ length: wide }, () => (random() < 0.85 ? random() < 0.1 ? 'G' : '#' : '.')).join(''));
        for (const tile of house(plan, { look: pick(HOUSE_LOOKS), storeys: 1 + Math.floor(random() * 4), pitch: pick(HOUSE_PITCHES), edge: pick(['eaves', 'eaves', 'wing', 'tower'] as const), x: part * 3 - 5, y: part * 2 - 4 })) tiles.set(`${tile.tileX},${tile.tileY}`, tile);
      }
      const all = [...tiles.values()], pieces = housePieces(all), covered = new Set(roofs(pieces).map(piece => `${piece.tileX},${piece.tileY}`));
      for (const key of tiles.keys()) expect(covered.has(key), `round ${round}: roof at ${key}`).toBe(true);
      for (const tile of all) {
        const south = tiles.get(`${tile.tileX},${tile.tileY + 1}`), walls = pieces.filter(piece => piece.tileX === tile.tileX && piece.tileY === tile.tileY && piece.sheet.endsWith('_wall'));
        if (south === undefined) expect(walls.map(piece => piece.up), `round ${round}: wall`).toEqual(Array.from({ length: tile.storeys }, (_, floor) => floor * 32));
      }
      for (const piece of pieces) expect(piece.frame, piece.sheet).toBeLessThan(SHEETS.get(piece.sheet)?.base ?? 0);
      // The order of the tiles does not matter.
      if (round % 10 === 0) expect(housePieces([...all].reverse())).toEqual(pieces);
    }
  });

  it('makes hips at the corners, a ridge in the middle and a valley in the corner of an L', () => {
    const box = house(['######', '######', '######', '######']);
    expect(roofAt(box, 0, 3)).toMatchObject({ mask: 4 | 8, low: true, up: 64 });
    expect(roofAt(box, 2, 3)).toMatchObject({ mask: 4, low: true });
    expect(roofAt(box, 2, 2)).toMatchObject({ mask: 4, crest: 'N', up: 64 + 40 });
    // An odd depth puts the ridge in the middle of a tile.
    expect(roofAt(house(['#####', '#####', '#####']), 2, 1)).toMatchObject({ mask: 1 | 4 });
    const bend = house(['######', '######', '######', '######', '##....', '##....', '##....', '##....'].map(row => row.replace('##....', '####..')));
    expect(roofAt(bend, 3, 3).mask).toBe(32);
  });

  it('runs a gable on to the edge and closes the wall under it', () => {
    const pieces = housePieces(house(['####', '####', '####', 'GGGG'])), points = pieces.filter(piece => piece.sheet === 'prop_house_old_gable_normal');
    expect(new Set(points.map(piece => piece.tileY))).toEqual(new Set([3]));
    expect(points.filter(piece => piece.tileX === 0).map(piece => piece.up)).toEqual([64]);
    expect(points.filter(piece => piece.tileX === 1).map(piece => piece.up)).toEqual([64, 104]);
    expect(roofAt(house(['####', '####', '####', 'GGGG']), 1, 3)).toMatchObject({ verge: 'S', low: false });
    expect(roofAt(house(['G###G', 'G###G', 'G###G']), 0, 2)).toMatchObject({ verge: 'W', low: true, mask: 4 });
  });

  it('lets a wing run into the roof behind it and never look over it', () => {
    const main = house(['########', '########', '########', '########']), small = [...main, ...house(['###'], { edge: 'wing', x: 2, y: 4 })];
    const behind = roofs(housePieces(small)).filter(piece => piece.sheet.includes('_cut') && piece.tileY < 4);
    expect(behind.length).toBeGreaterThan(0);
    for (const piece of behind) expect(piece.tileX).toBeGreaterThanOrEqual(2);
    // Six tiles wide and steep, its ridge would stand above the house: it takes a lower pitch.
    const wide = [...main, ...house(['######'], { edge: 'wing', pitch: 'steep', x: 1, y: 4 })];
    expect(roofAt(wide, 3, 4).pitch).toBe('low');
    // Behind a house of two tiles nothing is low enough: it goes through to the back and ends there in a gable.
    const through = [...house(['########', '########']), ...house(['####'], { edge: 'wing', x: 2, y: 2 })];
    expect(roofAt(through, 3, 0)).toMatchObject({ verge: 'N' });
    // Another height is another house: no joining.
    expect(roofs(housePieces([...main, ...house(['###'], { edge: 'wing', storeys: 3, x: 2, y: 4 })])).some(piece => piece.sheet.includes('_cut'))).toBe(false);
  });

  it('puts a low wall round the head of a tower and the roof inside it', () => {
    const pieces = housePieces(house(['###', '###', '###'], { edge: 'tower', storeys: 4 })), heads = pieces.filter(piece => piece.sheet === 'prop_house_old_parapet');
    expect(heads.map(piece => `${piece.tileX},${piece.tileY}`).sort()).toEqual(['0,0', '0,1', '0,2', '1,2', '2,0', '2,1', '2,2']);
    for (const head of heads) expect(head.up).toBe(128);
    for (const piece of roofs(pieces)) expect(piece.sheet).toMatch(/_inner$/);
  });

  it('lays patches of slates that do not depend on the rest of the house', () => {
    const large = Array.from({ length: 8 }, () => '#'.repeat(24)), patches = (tiles: readonly HouseTile[]) => housePieces(tiles).filter(piece => piece.layer === HOUSE_LAYERS.patch);
    const found = patches(house(large));
    expect(found.length).toBeGreaterThan(20);
    for (const { tileY } of found) expect(tileY).toBeGreaterThan(3);
    // A wing in front of the house hides nothing and moves nothing.
    expect(patches([...house(large), ...house(['###'], { edge: 'wing', x: 9, y: 8 })])).toEqual(found);
  });

  it('draws the lower house first and the wing over the roof it leans on', () => {
    const pieces = housePieces([...house(['####', '####', '####'], { storeys: 3, x: 4 }), ...house(['####', '####', '####'], { storeys: 1 }), ...house(['###'], { storeys: 3, edge: 'wing', x: 4, y: 3 })]);
    const row = pieces.filter(piece => piece.tileY === 2);
    expect(row.map(piece => piece.storeys)).toEqual(row.map(piece => piece.storeys).sort());
    const high = row.filter(piece => piece.storeys === 3), wing = high.findIndex(piece => piece.sheet.includes('_cut'));
    expect(wing).toBeGreaterThan(high.findIndex(piece => piece.sheet.includes('_edge')));
    expect(new Set(high.slice(wing).map(piece => piece.body)).size).toBe(1);
  });

  it('keeps windows whole: moves them beside a wing and leaves them out where there is no room', () => {
    const { half, high } = HOUSE_PARTS.window, tiles = [...house(['########', '########', '########']), ...house(['###', '###'], { edge: 'wing', x: 5, y: 3 })];
    const fit = (x: number, up = 0) => fitHouseWallPart(tiles, x, 2, up, half, high[0]);
    expect(fit(40)).toBe(40);
    // Half a window at the corner of the house, and half a window behind the wing.
    expect(fit(4)).toBeCloseTo(4 + half); expect(fit(79)! + half).toBeLessThanOrEqual(80);
    expect(fit(100)).toBeNull();
    // Above the eaves there is no wall.
    expect(fit(40, 48)).toBeNull();
    // Two wings with one tile between them.
    const narrow = [...house(['#######', '#######', '#######']), ...house(['###'], { edge: 'wing', y: 3 }), ...house(['###'], { edge: 'wing', x: 4, y: 3 })];
    expect(fitHouseWallPart(narrow, 56, 2, 0, HOUSE_PARTS.wide.half, HOUSE_PARTS.wide.high[0])).toBeNull();
  });

  it('gives the old house every light and the pale one only dark and lit', () => {
    expect(housePartShines('window', 'pale')).toEqual(['base', 'on']); expect(housePartShines('window', 'old')).toEqual(['base', 'on', 'dim', 'bright']);
    expect(housePartShines('door', 'old')).toEqual(['base']); expect(housePartShines('lamp', 'old')).toEqual(['base', 'on']);
    expect(housePartSheet('window', 'later', 'low')).toBe('prop_house_old_window'); expect(housePartSheet('dormer', 'later', 'low')).toBe('prop_house_later_dormer_low');
  });
});
