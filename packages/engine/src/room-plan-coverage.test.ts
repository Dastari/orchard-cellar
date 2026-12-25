import { describe, expect, it } from 'vitest';
import { ART_STYLES } from '@orchard/sim/art-styles';
import { ROOM_FLOORS, ROOM_WALLS, roomHolds, roomPlanProblems, type RoomPlan, type RoomPlanRoom, type RoomShape } from '@orchard/sim/room-plan';
import { artStyleMap } from './art-styles.js';
import { paintRoomPlan } from './room-plan-painter.js';
import { houseBrass } from './room-plan-house-patterns.js';
import { ashguardTrim } from './room-plan-ashguard-patterns.js';
import { homeTrim } from './home-room-patterns.js';
import { courtTrim } from './court-room-patterns.js';
import { lodgeTrim } from './lodge-room-patterns.js';
import { drainTrim } from './drain-room-patterns.js';
import { villageTrim } from './room-plan-village-patterns.js';
import { unionBrass } from './room-plan-union-patterns.js';
import { hash, ROOM_FLOOR_PATTERNS, ROOM_WALL_PATTERNS } from './room-plan-patterns.js';
import { tone } from './room-plan-tones.js';

const OUTSIDE = 0x13101a, TILES = 18, SIZE = TILES * 32, RIM = 10;
/** A room as a player or an author might paint it: rectangles from one tile up, round parts, pillars, another floor. */
function randomRoom(seed: number): RoomPlanRoom {
  let step = 0;
  const pick = (count: number) => Math.floor(hash(step++, seed, 77) * count), of = <T>(list: readonly T[]): T => list[pick(list.length)]!;
  const box = (): readonly [number, number, number, number] => {
    const x = 2 + pick(11), y = 5 + pick(8), w = 1 + pick(5), h = 1 + pick(5);
    return [x * 16, y * 16, Math.min(17, x + w) * 16, Math.min(17, y + h) * 16];
  };
  const part = (): RoomShape => pick(4) === 0 ? [(6 + pick(5)) * 16, (9 + pick(4)) * 16, of([32, 40, 56])] : box();
  return { id: 'room', shapes: Array.from({ length: 1 + pick(6) }, part), solid: Array.from({ length: pick(4) }, () => { const [x, y] = box(); return [x, y, x + 16, y + 16] as const; }),
    height: of([24, 48, 60]), wall: of(ROOM_WALLS), floor: of(ROOM_FLOORS), style: of(ART_STYLES), patches: pick(2) === 0 ? [] : [{ floor: of(ROOM_FLOORS), shapes: [part(), part()] }],
    ...(pick(2) === 0 ? {} : { worn: { seed, dust: 600, cracks: [{ points: [[90, 100], [140, 130], [150, 190]] as const, width: 8, seed }], roots: [{ at: [150, 150] as const, radius: 70, arms: 4, from: 0, to: 360, seed }] } }) };
}
const planOf = (...rooms: readonly RoomPlanRoom[]): RoomPlan => ({ arrival: [0, 0], exit: [0, 0], rooms, doors: [] });

describe('the set of walls and floors is complete', () => {
  // Sixty rooms, ten at a time.
  it.each([0, 10, 20, 30, 40, 50])('leaves no gap in ten rooms of random shape, from %i', first => {
    const faults: string[] = [];
    for (let seed = first; seed < first + 10; seed++) {
      const room = randomRoom(seed), { pixels } = paintRoomPlan(planOf(room), 0, 0, SIZE, SIZE);
      const floor = Uint8Array.from({ length: SIZE * SIZE }, (_, at) => roomHolds(room, (at % SIZE + .5) / 2, (Math.floor(at / SIZE) + .5) / 2) ? 1 : 0);
      const fault = (what: string, at: number) => { if (faults.length < 20) faults.push(`room ${seed}: ${what} at ${at % SIZE / 2},${Math.floor(at / SIZE) / 2}`); };
      for (let y = 1; y < SIZE - 1; y++) for (let x = 1; x < SIZE - 1; x++) {
        const at = y * SIZE + x;
        if (pixels[at] === 0) fault('no colour', at);
        if (floor[at] === 0) continue;
        for (const next of [at, at + 1, at - 1, at + SIZE, at - SIZE, at + SIZE + 1, at + SIZE - 1, at - SIZE + 1, at - SIZE - 1]) if (pixels[next] === OUTSIDE) fault('the dark shows', next);
        // The far wall stands in its full height, or as high as the floor behind it lets it.
        if (floor[at - SIZE] === 0) for (let up = 1; up <= room.height * 2 + RIM && y - up >= 0 && floor[at - up * SIZE] === 0; up++) if (pixels[at - up * SIZE] === OUTSIDE) { fault('the wall is too low', at - up * SIZE); break; }
      }
    }
    expect(faults).toEqual([]);
  });

  it('paints random rooms the same in pieces as in one', () => {
    for (let seed = 0; seed < 8; seed++) {
      const plan = planOf(randomRoom(seed)), whole = paintRoomPlan(plan, 0, 0, SIZE, SIZE), half = SIZE / 2;
      let different = 0;
      for (const [dx, dy] of [[0, 0], [half, 0], [0, half], [half, half]] as const) paintRoomPlan(plan, dx, dy, half, half).pixels
        .forEach((colour, index) => { if (colour !== whole.pixels[(dy + Math.floor(index / half)) * SIZE + dx + index % half]) different += 1; });
      expect(different, `room ${seed}`).toBe(0);
    }
  });

  it('has a colour for every point of every wall and floor', () => {
    for (const wall of ROOM_WALLS) for (let k = 0; k < 4_000; k++) {
      const colour = ROOM_WALL_PATTERNS[wall]({ u: hash(k, 1) * 800 - 400, v: hash(k, 2) * 96, n: hash(k, 3) * 2 - 1, height: 16 + Math.floor(hash(k, 4) * 80) });
      expect(Number.isInteger(colour) && colour > 0, wall).toBe(true);
    }
    for (const floor of ROOM_FLOORS) for (const shape of [[200, 200, 88], [100, 100, 300, 300]] as const) {
      const paint = ROOM_FLOOR_PATTERNS[floor]([shape]);
      for (let k = 0; k < 4_000; k++) { const colour = paint(hash(k, 5) * 400, hash(k, 6) * 400, hash(k, 7) * 9); expect(Number.isInteger(colour) && colour > 0, floor).toBe(true); }
    }
  });

  it('joins any two floors with a brass strip, and draws none along a wall', () => {
    for (const floor of ROOM_FLOORS) for (const other of ROOM_FLOORS) if (floor !== other) for (const shape of [[80, 112, 24], [64, 96, 128, 144]] as const) {
      const strip = houseBrass(other) ?? unionBrass(other) ?? ashguardTrim(other) ?? homeTrim(other) ?? courtTrim(other) ?? lodgeTrim(other) ?? drainTrim(other) ?? villageTrim(other), brass = strip === undefined ? 0xd49c36 : tone(strip, .62);
      const room: RoomPlanRoom = { id: 'room', shapes: [[32, 80, 128, 144]], height: 24, wall: 'stone', floor, patches: [{ floor: other, shapes: [shape] }] };
      const { pixels } = paintRoomPlan(planOf(room), 96, 200, 48, 48), join = pixels.filter(colour => colour === brass).length;
      expect(join, `${floor} to ${other}`).toBeGreaterThan(shape.length === 3 ? 20 : 0);
      if (shape.length === 4) expect(paintRoomPlan(planOf(room), 250, 230, 6, 20).pixels.every(colour => colour !== brass)).toBe(true);
    }
  });

  it('gives a thin wall inside a room its face and its top', () => {
    const room: RoomPlanRoom = { id: 'room', shapes: [[32, 80, 160, 208]], solid: [[64, 128, 128, 144]], height: 48, wall: 'stone', floor: 'slate' };
    const { pixels, width } = paintRoomPlan(planOf(room), 0, 0, 384, 448), column = (y: number) => pixels[y * 2 * width + 96 * 2];
    expect([column(127), column(129), column(143)].includes(OUTSIDE)).toBe(false);
    // A pillar of one tile is solid from side to side, and a longer narrow wall has no dark slot in its top.
    const pillars = paintRoomPlan(planOf({ ...room, solid: [[64, 128, 80, 144], [112, 96, 128, 192]] }), 0, 0, 384, 448).pixels;
    for (let x = 64 * 2; x < 80 * 2; x++) expect(pillars[140 * 2 * 384 + x]).not.toBe(OUTSIDE);
    for (let x = 112 * 2; x < 128 * 2; x++) expect(pillars[110 * 2 * 384 + x]).not.toBe(OUTSIDE);
    const stones = new Set(Array.from({ length: 5 }, (_, k) => column(129 + k)));
    expect(stones.size).toBeGreaterThan(1);
    expect(roomPlanProblems({ ...planOf(room), arrival: [5, 11], exit: [5, 11] }, 20)).toEqual([]);
  });

  it('lets rooms of different styles stand side by side without covering each other', () => {
    const left: RoomPlanRoom = { id: 'left', shapes: [[32, 80, 96, 176]], height: 48, wall: 'panelled', floor: 'flagstones', style: 'grave' };
    const right: RoomPlanRoom = { ...left, id: 'right', shapes: [[112, 80, 176, 176]], style: 'frost' }, above: RoomPlanRoom = { ...left, id: 'above', shapes: [[32, 32, 176, 64]], height: 16, style: 'tower' };
    const alone = [left, right, above].map(room => paintRoomPlan(planOf(room), 0, 0, 416, 416).pixels), all = paintRoomPlan(planOf(left, right, above), 0, 0, 416, 416).pixels;
    [left, right, above].forEach((room, index) => { let covered = 0; all.forEach((colour, at) => { if (roomHolds(room, (at % 416 + .5) / 2, (Math.floor(at / 416) + .5) / 2) && colour !== alone[index]![at]) covered += 1; }); expect(covered, room.id).toBe(0); });
  });
});

describe('styles', () => {
  it('leaves the set as drawn in its own style and recolours every other one', () => {
    const plan = (style: typeof ART_STYLES[number]) => planOf({ id: 'room', shapes: [[80, 112, 40]], height: 48, wall: 'violet_cloth', floor: 'boards', style });
    const [tower, grave, frost] = ART_STYLES.map(style => paintRoomPlan(plan(style), 0, 0, 320, 320).pixels) as [Uint32Array, Uint32Array, Uint32Array];
    expect(tower).toEqual(paintRoomPlan(planOf({ id: 'room', shapes: [[80, 112, 40]], height: 48, wall: 'violet_cloth', floor: 'boards' }), 0, 0, 320, 320).pixels);
    let painted = 0;
    tower.forEach((colour, at) => { if (colour === OUTSIDE) return; painted += 1; expect(grave[at]).toBe(artStyleMap('grave')(colour)); expect(frost[at]).toBe(artStyleMap('frost')(colour)); });
    expect(painted).toBeGreaterThan(20_000);
  });
  it('turns warm light green or blue, keeps bone, and gives every colour an answer', () => {
    const flame = 0xffa214, bone = 0xe6cda4, green = artStyleMap('grave')(flame), blue = artStyleMap('frost')(flame);
    expect(green >> 8 & 255).toBeGreaterThan(green >> 16); expect(blue & 255).toBeGreaterThan(blue >> 16);
    for (const style of ART_STYLES) {
      expect(artStyleMap(style)(bone)).toBe(bone);
      for (let k = 0; k < 500; k++) { const colour = artStyleMap(style)(Math.floor(hash(k, 9) * 0xffffff)); expect(colour >= 0 && colour <= 0xffffff).toBe(true); }
    }
  });
});
