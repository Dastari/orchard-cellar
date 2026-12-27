import { describe, expect, it } from 'vitest';
import {
  besideLoan, bootstrapContentRegistry, campAccess, outdoorSeats, pitchOnPlayer, pitchPieces, placedObjectObstacles,
  placeableWorkedAt, planOutdoorSeating, positionCollides, PUBLIC_TOOLS, publicToolId, publicToolSpace, roomPlanCollisionForSpace, runtimeObjectFootprintTiles,
  FIXED_UNITS_PER_PIXEL as pixel, movementPositionAllowed, PLAYER_HITBOX_FOOT_OFFSET, TILE_SIZE_FIXED as T, type CollisionMap, type Direction,
} from './index.js';
import type { FarmGround } from './farm-land-chunks.js';

const registry = bootstrapContentRegistry(), centre = { tileX: 12, tileY: 12 };
const kit = pitchPieces(centre), boxes = placedObjectObstacles(registry, kit);
const meadow: FarmGround = { level: () => 0, kind: () => 'meadow', tree: () => null, stairs: [], places: [] };
const map: CollisionMap = { width: 28, height: 28, blocked: new Uint8Array(28 ** 2), obstacles: boxes.flat() };
const stand = (x: number, y: number) => ({ x: (x + .5) * T, y: (y + .875) * T });
const directions: readonly [number, number, Direction][] = [[1, 0, 'left'], [-1, 0, 'right'], [0, -1, 'down'], [0, 1, 'up']];

describe('working around solid loans', () => {
  it('keeps the tent feet in the outline, the bedroll and beds open, and nobody inside a new piece', () => {
    for (const [i, row] of kit.entries()) {
      const solid = row.kind !== 'camp_bedroll';
      expect(boxes[i]!.length > 0).toBe(solid);
      for (const box of boxes[i]!) {
        expect(Math.min(box.left, box.top)).toBeGreaterThanOrEqual(10 * T);
        expect(Math.max(box.right, box.bottom)).toBeLessThan(15 * T);
        expect(pitchOnPlayer(registry, centre, { x: (box.left + box.right) / 2, y: box.bottom + 1 })).toBe(true);
      }
      expect(pitchOnPlayer(registry, centre, stand(row.tileX, row.tileY))).toBe(solid);
    }
    for (const at of [stand(12, 12), stand(11, 14), stand(12, 14), stand(13, 14)]) {
      expect(positionCollides(at, map)).toBe(false);
      expect(pitchOnPlayer(registry, centre, at)).toBe(false);
    }
  });
  it('lets a returning player walk out of a new tent or public bench without walking deeper into it', () => {
    const bench = { ...centre, id: publicToolId(1), kind: 'workbench', definitionId: 'object:workbench', open: false };
    const benchFeet = placedObjectObstacles(registry, [bench]).flat();
    const tent = boxes[kit.findIndex(row => row.kind === 'camp_tent')]!;
    for (const [feet, floor] of [[tent, map], [benchFeet, { ...map, obstacles: benchFeet }]] as const) {
      const box = feet[0]!;
      // The saved feet now overlap the north edge by four pixels.
      let at = { x: Math.floor((box.left + box.right) / 2), y: box.top + PLAYER_HITBOX_FOOT_OFFSET + 4 * pixel };
      for (let i = 0; i < 4; i++) {
        expect(positionCollides(at, floor)).toBe(true);
        expect(movementPositionAllowed(at, { ...at, y: at.y + pixel }, floor)).toBe(false);
        const next = { ...at, y: at.y - pixel };
        expect(movementPositionAllowed(at, next, floor)).toBe(true);
        at = next;
      }
      expect(positionCollides(at, floor)).toBe(false);
      expect(movementPositionAllowed(at, { ...at, y: at.y + pixel }, floor)).toBe(false);
    }
  });
  it('checks clicks and facing from every clear side, including both ends of a bench', () => {
    const tools = PUBLIC_TOOLS.map(([slot, , kind]) => ({ ...centre, kind, id: publicToolId(slot), open: false, definitionId: 'object:' + kind }));
    for (const row of [...kit, ...tools]) {
      if (row.kind === 'camp_tent') continue;
      const rows = kit.some(item => item.id === row.id) ? kit : [row];
      const floor = { ...map, obstacles: placedObjectObstacles(registry, rows).flat() };
      let sides = 0;
      for (const tile of runtimeObjectFootprintTiles(registry, row)) for (const [dx, dy, facing] of directions) {
        const actor = { ...stand(tile.tileX + dx, tile.tileY + dy), facing };
        if (positionCollides(actor, floor)) continue;
        expect(besideLoan(registry, row, actor), row.kind).toBe(true);
        expect(placeableWorkedAt(registry, rows, actor)?.id, row.kind).toBe(row.id);
        sides++;
      }
      expect(sides, row.kind).toBeGreaterThan(0);
      expect(besideLoan(registry, row, stand(1, 1))).toBe(false);
    }
  });
  it('can walk from each public entrance to the tools and face them', () => {
    for (const name of new Set(PUBLIC_TOOLS.map(tool => tool[1]))) {
      const room = registry.spaces.get(publicToolSpace(name))!;
      const rows = PUBLIC_TOOLS.filter(tool => tool[1] === name && tool[5] !== 'outside')
        .map(([slot, , kind, tileX, tileY]) => ({ tileX, tileY, kind, definitionId: 'object:' + kind, id: publicToolId(slot), open: false }));
      const base = roomPlanCollisionForSpace(registry, room.spaceId)!;
      const floor = { ...base, obstacles: [...base.obstacles ?? [], ...placedObjectObstacles(registry, rows).flat()] };
      // Same two-pixel walk as the room tests, carrying the whole player hitbox.
      const [x, y] = room.roomPlan!.arrival, stride = floor.width * 8;
      const offset = (x: number, y: number) => (y * 8 + 7) * stride + x * 8 + 4;
      const queue = [offset(x, y)], visited = new Set(queue);
      for (let at = queue.pop(); at !== undefined; at = queue.pop()) {
        for (const next of [at - 1, at + 1, at - stride, at + stride]) {
          if (visited.has(next) || positionCollides({ x: next % stride * T / 8, y: Math.floor(next / stride) * T / 8 }, floor)) continue;
          visited.add(next);
          queue.push(next);
        }
      }
      for (const row of rows) {
        const approaches = runtimeObjectFootprintTiles(registry, row).some(tile => directions.some(([dx, dy, facing]) => {
          const x = tile.tileX + dx, y = tile.tileY + dy, actor = { ...stand(x, y), facing };
          return visited.has(offset(x, y)) && besideLoan(registry, row, actor) && placeableWorkedAt(registry, rows, actor)?.id === row.id;
        }));
        expect(approaches, row.kind).toBe(true);
      }
    }
  });
  it('leaves the visitor a real place to stand even with another player at the fire', () => {
    const i = kit.findIndex(row => row.kind === 'camp_stump_seat'), stool = kit[i]!;
    const input = { seats: outdoorSeats(registry.objects.get('object:camp_stump_seat'), stool.tileX, stool.tileY),
      taken: new Set<number>(), bench: boxes[i]!, collision: { ...map, obstacles: boxes.filter((_, j) => j !== i).flat() },
      occupants: [stand(11, 13)] };
    for (const actor of [stand(14, 13), stand(13, 14)]) {
      const sitting = planOutdoorSeating({ ...input, actor });
      expect(sitting.failure).toBeNull();
      if (sitting.failure === null) {
        const rising = planOutdoorSeating({ ...input, actor: sitting.seated });
        expect(rising.failure).toBeNull();
        if (rising.failure === null) expect(positionCollides(rising.stand, map)).toBe(false);
      }
    }
  });
  it('tests a whole pitch against water, cliffs and the next pitch, without requiring every side to be open', () => {
    const inside = (x: number, y: number) => Math.max(Math.abs(x - 12), Math.abs(y - 12)) <= 2;
    const other = pitchPieces({ tileX: 17, tileY: 12 });
    expect(campAccess(registry, centre, meadow, other)).toBeNull();
    expect(campAccess(registry, centre, { ...meadow, level: x => x < 10 ? 1 : 0 }, other)).toBeNull();
    expect(campAccess(registry, centre, { ...meadow, level: (x, y) => inside(x, y) ? 0 : 1 }, [])).toBe('camp_exit');
    expect(campAccess(registry, centre, { ...meadow, kind: (x, y) => inside(x, y) ? 'meadow' : 'water' }, [])).toBe('camp_exit');
  });
});
