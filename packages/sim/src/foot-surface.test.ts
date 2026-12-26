import { expect, it } from 'vitest';
import { footSurface, roomSurface, surfaceGround } from './foot-surface.js';
import type { RoomPlan } from './room-plan.js';

it('hears the top layer of paths, boards and yards (BUG-266)', () => {
  expect(surfaceGround(footSurface('paving', [{ slot: 'surface', family: 'village_yard' }]))).toBe('soft');
  expect(surfaceGround(footSurface('water', [{ slot: 'path:boards' }]))).toBe('boards');
  expect(surfaceGround(footSurface('grass', [{ slot: 'path:dirt' }, { slot: 'path:court' }]))).toBe('hard');
  expect([surfaceGround('oak_bridge'), surfaceGround('stone_bridge')]).toEqual(['boards', 'hard']);
});

it('hears rugs above stone and timber floors (BUG-266)', () => {
  const roomPlan = { doors: [], rooms: [{ shapes: [[0, 0, 48, 16]], floor: 'boards',
    patches: [{ shapes: [[16, 0, 48, 16]], floor: 'flagstones' }],
    inlays: [{ shape: [32, 0, 48, 16], look: 'old_carpet' }] }] } as unknown as RoomPlan;
  expect([0, 1, 2].map(x => surfaceGround(roomSurface({ roomPlan }, x, 0)))).toEqual(['boards', 'hard', 'carpet']);
});
