import { describe, expect, it } from 'vitest';
import { wallSquare } from './cliffs/square.mjs';
import { paintWallSquare, WALL_KINDS, wallSquareKey, type WallSquareInput } from './index.js';

const square = { x0: 0, y0: 0 };
/** A pit two steps deep, 8 x 7 tiles, with stairs down to its floor. */
const pit = (x: number, y: number): number => x > 3 && x < 12 && y > 3 && y < 11 ? -2 : 0;

describe('walls below level 0', () => {
  it('builds walls round a hollow and says where one can stand', () => {
    const { cells, solid } = wallSquare({ ...square, level: pit, kind: () => 'layers' });
    const far = cells.filter(cell => cell.layer === 'face');
    expect(far.length).toBeGreaterThan(10);
    // The far wall hangs from the edge of map row 3 and is two tiles high; nothing is drawn as if it were a hill.
    expect([...new Set(far.map(cell => cell.level))].sort()).toEqual([-1, 0]);
    expect(cells.filter(cell => cell.layer === 'cap').every(cell => cell.level >= -1 && cell.level <= 0)).toBe(true);
    // The near edge has a rim to stand at.
    expect(solid.some(tile => tile.y === 11 && tile.x > 4 && tile.x < 11)).toBe(true);
  });

  it('hangs a stair on the levels of the hollow', () => {
    const stairs = [{ level: 0, x: 7, y: 4 }, { level: -1, x: 7, y: 4 }];
    const down = wallSquare({ ...square, level: pit, kind: () => 'layers', stairs });
    expect([...new Set(down.cells.filter(cell => cell.layer === 'stair').map(cell => cell.level))].sort()).toEqual([-1, 0]);
  });

  // Near a hollow the painter lifts the whole map. Nothing beside it may look any other way for that.
  it.each([0, 1, 2, 3])('changes nothing about the hills beside a hollow, %i', turn => {
    const rock = WALL_KINDS[(turn * 5 + 1) % WALL_KINDS.length]!, other = WALL_KINDS[(turn * 3 + 4) % WALL_KINDS.length]!;
    const hill = (x: number, y: number): number => x < -9 || y < -9 ? 0 : Math.max(0, Math.round(2 * Math.sin(x / 3 + turn) + 2 * Math.cos(y / 4 + turn * 2)));
    const kind: WallSquareInput['kind'] = turn % 2 || rock === other ? () => rock : () => [{ land: rock, share: 0.6 }, { land: other, share: 0.4 }];
    const plain = wallSquare({ ...square, level: hill, kind }), beside = wallSquare({ ...square, level: (x, y) => x === -8 && y === -20 ? -2 : hill(x, y), kind });
    expect(beside.cells).toEqual(plain.cells);
    expect(beside.solid).toEqual(plain.solid);
    expect(Buffer.compare(Buffer.from(beside.data), Buffer.from(plain.data))).toBe(0);
  });

  // The edge of raised ground is not quite straight and bulges over the tile beside it, which lies lower.
  it('keeps the rock of the ground above on its side walls, whatever land the floor is', () => {
    const land = (floor: string): WallSquareInput['kind'] => (x, y) => [{ land: pit(x, y) < 0 ? floor : 'layers', share: 0.9 }, { land: 'crag', share: 0.1 }];
    const sides = (floor: string): string[] => {
      const { cells, data } = wallSquare({ ...square, level: pit, kind: land(floor) });
      return cells.filter(cell => (cell.layer === 'cap' || cell.layer === 'face') && cell.level === 0 && cell.y > 7 && cell.y < 11).map(cell => {
        const rows: string[] = [];
        for (let j = 0; j < 32; j++) { const at = (((cell.at >> 4) * 32 + j) * 512 + cell.at % 16 * 32) * 4; rows.push(Buffer.from(data.subarray(at, at + 128)).toString('hex')); }
        return `${cell.x},${cell.y},${cell.layer},${rows.join('')}`;
      });
    };
    expect(sides('layers').length).toBeGreaterThan(5);
    expect(sides('snow')).toEqual(sides('layers'));
  });

  it('gives a hollow another name than the same shape higher up', () => {
    const low = { ...square, level: pit, kind: () => 'layers' };
    const high = { ...square, level: (x: number, y: number) => pit(x, y - 3) + 3, kind: () => 'layers' };
    expect(paintWallSquare(low)!.pieces.some(piece => piece.level < 0)).toBe(true);
    expect(wallSquareKey(low)).not.toBe(wallSquareKey(high));
  });
});
