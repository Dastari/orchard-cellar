import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseContentDefinition, SPACE_SIGHTS, type ContentRegistry, type SpaceContentDefinition } from './index.js';
import { roomPlanForSpace } from './room-plan-space.js';
import { roomPlanCollision, type RoomPlan } from './room-plan.js';
import { lookAround, sightGround, sightOf, sightWall, SIGHT_REACH } from './sight-field.js';
import { sightLines } from './sight-lines.js';
import { FIXED_UNITS_PER_PIXEL as U, type CollisionMap } from './state.js';

/** Two rooms side by side, and a doorway between them. */
const plan: RoomPlan = { arrival: [4, 8], exit: [4, 8], rooms: [
  { id: 'left', shapes: [[32, 64, 160, 192]], height: 48, wall: 'old_oak', floor: 'old_boards' },
  { id: 'right', shapes: [[192, 64, 320, 192]], solid: [[240, 112, 256, 128]], height: 48, wall: 'old_oak', floor: 'old_boards' },
], doors: [{ bounds: [160, 112, 192, 144], floor: 'old_boards' }] };
const walls = roomPlanCollision(plan, 24), ground = sightGround(walls);
const spaces = (JSON.parse(readFileSync(new URL('../../assets/content/spaces.json', import.meta.url), 'utf8')) as { definitions?: unknown[] });

describe('what the eye reaches', () => {
  it('sees its own room and, through the doorway, only a part of the next', () => {
    const fan = lookAround(ground, [], 100, 128);
    expect(sightOf(fan, 40, 70)).toBe(1);
    expect(sightOf(fan, 220, 128)).toBe(1);
    expect(sightOf(fan, 220, 80)).toBe(0);
    expect(sightOf(fan, 300, 180)).toBe(0);
  });
  it('sees nobody behind a pillar', () => {
    const fan = lookAround(ground, [], 100, 121);
    expect(sightOf(fan, 232, 120)).toBe(1);
    expect(sightOf(fan, 266, 120)).toBe(0);
  });
  it('looks over water and other low things', () => {
    const low = { left: 90 * U, top: 64 * U, right: 110 * U, bottom: 192 * U };
    const over = (more: object): number => sightOf(lookAround(sightGround({ ...walls, obstacles: [...walls.obstacles!, { ...low, ...more }] }), [], 60, 128), 140, 128);
    expect(over({ low: true })).toBe(1);
    expect(over({})).toBe(0);
  });
  it('is stopped by a door only while it is shut', () => {
    const door = [168, 112, 176, 144] as const, at = (doors: readonly (typeof door)[]) => sightOf(lookAround(ground, doors, 100, 128), 220, 128);
    expect(at([door])).toBe(0);
    expect(at([])).toBe(1);
    // Half open, one sees what is behind the open half.
    expect(at([[168, 112, 176, 120] as unknown as typeof door])).toBe(1);
  });
  it('lets somebody out of sight little by little, as they walk round the corner', () => {
    const fan = lookAround(ground, [], 100, 128), steps = Array.from({ length: 60 }, (_, index) => sightOf(fan, 220, 128 - index));
    expect(steps[0]).toBe(1); expect(steps.at(-1)).toBe(0);
    steps.slice(1).forEach((step, index) => { expect(step).toBeLessThanOrEqual(steps[index]! + 1e-6); expect(steps[index]! - step).toBeLessThan(.35); });
    expect(steps.filter(step => step > 0 && step < 1).length).toBeGreaterThan(2);
  });
  it('moves the edge of a shadow by little when one walks a little', () => {
    const edge = (y: number) => { const fan = lookAround(ground, [], 100, y); let x = 300; while (x > 190 && sightOf(fan, x, 84, 1) < .5) x--; return x; };
    for (let y = 150; y < 180; y++) expect(Math.abs(edge(y + 1) - edge(y))).toBeLessThan(9);
  });
  it('reaches no further than the dark', () => {
    const open: CollisionMap = { width: 64, height: 64, blocked: new Uint8Array(64 * 64), elevations: new Int16Array(64 * 64) }, fan = lookAround(sightGround(open), [], 512, 512);
    expect(sightOf(fan, 512 + SIGHT_REACH + 1, 512)).toBe(0);
    expect(sightOf(fan, 512 + SIGHT_REACH - 48, 512)).toBeCloseTo(.5);
    expect(sightOf(fan, 700, 512)).toBe(1);
  });
});

describe('the setting of a place', () => {
  const space = (part: object) => parseContentDefinition('space', { id: 'space:test', kind: 'space', schemaVersion: 1, spaceId: 64_999, name: 'Test', sizeTiles: 24, generator: 'room_plan', environment: 'indoor',
    ambient: { r: 1, g: 1, b: 1 }, weather: false, audioBed: 'homestead', portals: [], roomPlan: plan, ...part }) as SpaceContentDefinition;
  const seen = (part: object) => roomPlanForSpace({ spaces: new Map([['space:test', space(part)]]) } as unknown as ContentRegistry, 64_999)?.sight;
  it('is off unless somebody chooses another, and nothing else is taken for one', () => {
    expect(space({})).not.toHaveProperty('sight'); expect(seen({})).toBe('off');
    for (const sight of SPACE_SIGHTS) expect(seen({ sight })).toBe(sight);
    expect(() => space({ sight: 'half' })).toThrow('expected one of off, soft, full');
  });
});

/** A small repeatable dice. */
const dice = (seed: number) => () => { seed = Math.imul(seed ^ seed >>> 15, seed | 1); seed ^= seed + Math.imul(seed ^ seed >>> 7, seed | 61); return ((seed ^ seed >>> 14) >>> 0) / 2 ** 32; };
describe('guards and the picture', () => {
  const list = (Array.isArray(spaces) ? spaces : spaces.definitions ?? []) as { id: string; sizeTiles: number; roomPlan?: RoomPlan }[];
  const places = [['two rooms', plan, 24] as const, ...list.filter(({ roomPlan }) => roomPlan !== undefined).map(({ id, roomPlan, sizeTiles }) => [id, roomPlan!, sizeTiles] as const)];
  it('never leaves somebody unseen who sees you, in any house of the game', () => {
    expect(places.length).toBeGreaterThan(20);
    for (const [name, rooms, size] of places) {
      const map = roomPlanCollision(rooms, size), lines = sightLines(map), here = sightGround(map), roll = dice(size * 7919 + name.length);
      const spots: { x: number; y: number }[] = [];
      while (spots.length < 24) { const x = roll() * size * 16, y = roll() * size * 16; if (!sightWall(here, x, y)) spots.push({ x, y }); }
      const contact = 7, anchor = ({ x, y }: { x: number; y: number }) => ({ x: Math.round(x * U), y: Math.round((y + contact) * U) });
      for (const you of spots.slice(0, 8)) {
        const fan = lookAround(here, [], you.x, you.y);
        for (const guard of spots) if (Math.hypot(guard.x - you.x, guard.y - you.y) < SIGHT_REACH - 4 && !lines.blocked(anchor(guard), anchor(you)))
          expect(sightOf(fan, guard.x, guard.y), `${name}: ${JSON.stringify([you, guard])}`).toBeGreaterThan(0);
      }
    }
  });
});
