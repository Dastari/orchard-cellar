import { describe, expect, it } from 'vitest';
import { drawTether, ropeCells, tetherFor, tetherOf } from './horse-tether.js';

const rail = { kind: 'hitching_rail', spaceId: 7, tileX: 10, tileY: 10 };
const horse = { x: 200, y: 200, spaceId: 7, facing: 'left' as const };

describe('the rope of a tied horse', () => {
  it('goes from its mouth to the nearer ring of a rail in reach', () => {
    expect(tetherOf(horse, [rail])).toMatchObject({ mouth: { x: 187, y: 183 }, ring: { x: 181, y: 165 } });
    expect(tetherOf({ ...horse, x: 150, facing: 'right' }, [rail])).toMatchObject({ mouth: { x: 163, y: 183 }, ring: { x: 171, y: 165 } });
    // In front of the horse and of the rail, whichever stands lower.
    expect(tetherOf(horse, [rail])!.footY).toBeGreaterThan(200);
    expect(tetherOf({ ...horse, y: 160 }, [rail])!.footY).toBeGreaterThan(176);
  });
  it('is not there without a rail, for a loose horse and for one that walks', () => {
    expect(tetherOf(horse, [])).toBeNull();
    expect(tetherOf(horse, [{ ...rail, spaceId: 8 }, { ...rail, kind: 'fence' }, { ...rail, carriedBy: 'somebody' }, { ...rail, tileX: 20 }])).toBeNull();
    const at = { x: 200, y: 200 }, npc = { wanderDirection: 'tied', moving: false, spaceId: 7 };
    expect(tetherFor(npc, at, 'left', [rail])).not.toBeNull();
    expect(tetherFor({ ...npc, wanderDirection: 'left' }, at, 'left', [rail])).toBeNull();
    expect(tetherFor({ ...npc, moving: true }, at, 'left', [rail])).toBeNull();
  });
  it('hangs in one piece from end to end and never into the ground', () => {
    for (const facing of ['left', 'right', 'up', 'down'] as const) for (const x of [140, 176, 215]) for (const y of [150, 176, 205]) {
      const tether = tetherOf({ ...horse, x, y, facing }, [rail])!, cells = ropeCells(tether);
      expect([cells[0], cells.at(-1)]).toEqual([{ x: tether.mouth.x * 2, y: tether.mouth.y * 2 }, { x: tether.ring.x * 2, y: tether.ring.y * 2 }]);
      cells.slice(1).forEach((cell, i) => expect(Math.max(Math.abs(cell.x - cells[i]!.x), Math.abs(cell.y - cells[i]!.y))).toBe(1));
      expect(Math.max(...cells.map((cell) => cell.y))).toBeLessThan(tether.footY * 2);
    }
  });
  it('moves with the camera, by whole pixels of the screen', () => {
    const marks = (cameraX: number) => { const list: number[][] = []; drawTether({ fillStyle: '', fillRect: (...at: number[]) => list.push(at) } as unknown as CanvasRenderingContext2D, tetherOf(horse, [rail])!, { cameraX, cameraY: 0, scale: 4 }); return list; };
    const still = marks(0), moved = marks(10);
    expect(moved).toEqual(still.map(([x, ...rest]) => [x! - 40, ...rest]));
    expect(still.flat().every(Number.isInteger)).toBe(true);
  });
});
