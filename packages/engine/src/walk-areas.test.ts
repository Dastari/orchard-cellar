import { describe, expect, it } from 'vitest';
import { footObstacles, type CollisionMap, type FootBox } from '@orchard/sim';
import type { TerrainArray } from './terrain-array.js';
import { terrainContactWorldYForPlayer, terrainLaidMapY, terrainStandingMapY } from './terrain-sampling.js';
import { WALK_AREAS, WALK_SOLES, WalkCover, layWalkAreas, walkAreas, walkDrawnBefore, type WalkArea } from './walk-areas.js';

const W = 160, H = 160, open = (obstacles: CollisionMap['obstacles']): CollisionMap => ({ width: 10, height: 10, blocked: new Uint8Array(100), obstacles: [...obstacles ?? []] });
/** One thing on the tile (5, 8) of a flat field: its foot line is y 144, its middle x 88. */
function field(feet: readonly FootBox[], picture: FootBox, over: readonly FootBox[] = []): (x: number, y: number) => WalkArea {
  const cover = new WalkCover(0, 0, W, H), put = ([l, t, r, b]: FootBox) => ({ left: 88 + l, top: 144 + t, right: 88 + r, bottom: 144 + b });
  cover.add(0, 'thing', put(picture), () => 255); for (const box of over) cover.add(0, 'over', put(box), () => 255);
  const drawn = [{ footY: 144, tie: 'object' }];
  const areas = walkAreas({ left: 0, top: 0, width: W, height: H }, cover, { collision: open(footObstacles(feet, 5, 8)), plane: () => 0, lift: () => 0, tileLift: () => 0, highest: 0, before: (_x, footY) => walkDrawnBefore(drawn, { footY, tie: 'player:' }) }, 1);
  return (x, y) => WALK_AREAS[areas[(144 + y) * W + 88 + x]!]!;
}

describe('where one can walk', () => {
  it('lets the footprint block and the height only cover: behind a pine one walks up to its trunk', () => {
    // A trunk 8 wide and 8 deep under a crown 60 wide and 120 tall.
    const at = field([[-4, -10, 4, -2]], [-30, -120, 30, 0]);
    expect(at(0, -6)).toBe('blocked'); expect(at(0, -2)).not.toBe('blocked');
    // Right behind the trunk nothing is left to see, and it is still free ground. So it is for seven tiles.
    expect(at(0, -11)).toBe('hidden'); expect(at(0, -90)).toBe('hidden');
    // The crown at the sides covers and does not block.
    expect(at(20, -30)).toBe('hidden'); expect(at(31, -30)).toBe('behind'); expect(at(50, -30)).toBe('free');
    // Beyond the top of the crown one stands free, in front of it as well.
    expect(at(0, -124)).toBe('free'); expect(at(0, 8)).toBe('free');
  });
  it('colours only ground where the foot box fits', () => {
    // Between the posts there are 7 pixels, then 10: only the wider gap lets somebody in, and there the picture covers their legs.
    expect(field([[-20, -10, -4, 0], [3, -10, 20, 0]], [-20, -20, 20, 0])(0, -4)).toBe('free'); expect(field([[-20, -10, -5, 0], [5, -10, 20, 0]], [-20, -20, 20, 0])(0, -7)).toBe('behind');
  });
  it('shows the way through an arch as under it, and its posts as blocked', () => {
    const at = field([[-20, -10, -12, 0], [12, -10, 20, 0]], [-20, -50, 20, 0], [[-20, -50, 20, -14]]);
    expect(at(0, -20)).toBe('under'); expect(at(-16, -5)).toBe('blocked'); expect(at(0, 12)).toBe('free');
  });
  it('asks the order of the drawings, so that an equal foot line leaves the person in front', () => {
    // The cliff stands on row 200 of the map and is drawn one step higher, on 184.
    const drawn = [{ footY: 100, tie: 'a' }, { footY: 144, tie: 'object' }, { footY: 144, tie: 'zz' }, { footY: 184, elevationLayer: 1, tie: 'cliff' }];
    expect(walkDrawnBefore(drawn, { footY: 143, tie: 'player:' })).toBe(1); expect(walkDrawnBefore(drawn, { footY: 144, tie: 'player:' })).toBe(2);
    expect(walkDrawnBefore(drawn, { footY: 199, tie: 'player:' })).toBe(3); expect(walkDrawnBefore(drawn, { footY: 185, elevationLayer: 1, tie: 'player:' })).toBe(4);
  });
  it('covers the free ground behind a raised step by its height', () => {
    // The hill lies on y 96 to 143 and is drawn one step, 16 pixels, higher.
    const cover = new WalkCover(0, 0, W, H), high = (y: number) => y >= 96 && y < 144; cover.add(0, 'thing', { left: 0, top: 80, right: W, bottom: 144 }, () => 255);
    const elevations = new Int16Array(100); for (let tile = 60; tile < 90; tile++) elevations[tile] = 1;
    const terrain = { spaceId: 1, seed: 1, version: 1, width: 10, height: 10, baseDatum: 0, elevations, dirtCliffRoles: new Uint8Array(100) } as unknown as TerrainArray;
    const areas = walkAreas({ left: 0, top: 0, width: W, height: H }, cover, { collision: { ...open([]), elevations }, plane: (_x, tileY) => elevations[tileY * 10] ?? 0, lift: (_x, footY) => high(footY - WALK_SOLES - 1) ? 16 : 0, tileLift: (_x, tileY) => high(tileY * 16) ? 16 : 0, highest: 16,
      before: (x, footY) => walkDrawnBefore([{ footY: 128, mapY: terrainLaidMapY(terrain, 5, 8, 1), elevationLayer: 1, depthPhase: 'surface', tie: 'hill' }],
        { footY, mapY: terrainStandingMapY(terrain, x, footY, terrainContactWorldYForPlayer(footY)), elevationLayer: high(footY - WALK_SOLES - 1) ? 1 : 0, tie: 'player:' }) }, 1);
    const area = (y: number) => WALK_AREAS[areas[y * W + 80]!]!;
    // The lowest step of the ground behind is covered at the legs, farther north one stands free.
    expect(area(95)).toBe('behind'); expect(area(70)).toBe('free'); expect(area(120)).toBe('free');
    // Nobody can stand on the front of the step; right below it the lower ground is free again.
    expect(area(127)).toBe('free'); expect(area(128)).toBe('blocked'); expect(area(143)).toBe('blocked'); expect(area(144)).toBe('free');
  });
  it('ends the ground of a hill where the game stops people', () => {
    const elevations = new Int16Array(100); for (let tile = 60; tile < 90; tile++) elevations[tile] = 1;
    const lift = (y: number) => y >= 96 && y < 144 ? 16 : 0, collision: CollisionMap = { ...open([]), elevations, terrainTransitions: [] };
    const areas = walkAreas({ left: 0, top: 0, width: W, height: H }, new WalkCover(0, 0, W, H), { collision, plane: (_x, tileY) => elevations[tileY * 10] ?? 0, lift: (_x, footY) => lift(footY - WALK_SOLES - 1), tileLift: (_x, tileY) => lift(tileY * 16), highest: 16, before: () => 0 }, 1);
    const area = (y: number) => WALK_AREAS[areas[y * W + 80]!]!;
    expect(area(119)).toBe('free'); expect(area(121)).toBe('blocked'); expect(area(143)).toBe('blocked'); expect(area(144)).toBe('free');
  });
  it('leaves stairs open where the ground sinks step by step', () => {
    const slope = (y: number) => y < 96 ? 16 : y >= 128 ? 0 : (128 - y) / 2;
    const areas = walkAreas({ left: 0, top: 0, width: W, height: H }, new WalkCover(0, 0, W, H), { collision: open([]), plane: () => 0, lift: (_x, footY) => slope(footY - WALK_SOLES), tileLift: (_x, tileY) => tileY < 7 ? 16 : 0, highest: 16, before: () => 0 });
    expect(areas.includes(WALK_AREAS.indexOf('blocked'))).toBe(false);
  });
  it('shows the deck where its floor is drawn, and the free ground that one sees below it', () => {
    // The floor lies on y 96 to 143, two steps up: it is drawn on 64 to 111. A pond lies behind it, on 64 to 79.
    const part = { left: 0, top: 0, width: W, height: H }, cover = new WalkCover(0, 0, W, H), pond = open([]), elevations = new Int16Array(100), deck = (tileY: number) => tileY >= 6 && tileY < 9;
    pond.blocked.fill(1, 40, 50); for (let tile = 60; tile < 90; tile++) elevations[tile] = 2;
    const below = walkAreas(part, cover, { collision: pond, plane: () => 0, lift: () => 0, tileLift: () => 0, highest: 0, before: () => 0 }, 1);
    const lift = (y: number) => y >= 96 && y < 144 ? 32 : 0, up = { collision: { ...pond, elevations }, plane: (_x: number, tileY: number) => elevations[tileY * 10] ?? 0, lift: (_x: number, footY: number) => lift(footY - WALK_SOLES - 1), tileLift: (_x: number, tileY: number) => lift(tileY * 16), highest: 32, before: () => 0 };
    const tiles = [6, 7, 8].flatMap(tileY => Array.from({ length: 10 }, (_, tileX) => ({ tileX, tileY, lift: 32 })));
    const seen = (above: Uint8Array) => { const areas = layWalkAreas(part, below, above, tiles); return (y: number) => WALK_AREAS[areas[y * W + 80]!]!; };
    const at = seen(walkAreas(part, cover, { ...up, counts: (_x, tileY) => deck(tileY) }, 1));
    expect(at(70)).toBe('free'); expect(at(100)).toBe('free');
    // The front of a hill would be blocked here. Below a deck it is ground.
    expect(at(115)).toBe('free'); expect(at(140)).toBe('free');
    // Without asking the deck alone, the pond behind it would lie on its floor.
    expect(seen(walkAreas(part, cover, up, 1))(70)).toBe('blocked');
  });
});
