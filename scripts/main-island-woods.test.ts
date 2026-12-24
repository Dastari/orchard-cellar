import { beforeAll, describe, expect, it } from 'vitest';
import { bootstrapContentRows, buildContentRegistry, createLiveIslandMapDocument, TILE_SIZE_FIXED, type MapDocumentV3 } from '../packages/sim/src/index.js';
import { WOOD_KINDS } from '@orchard/terrain-painter/wood';
import { GroundPlan, key } from './main-island/ground.js';
import { bent, GLADES, LEFT_OUT, plantWoods, planWoods, takeTreesUnderTrunks, WAYS, WOODS, withWoods, type WoodPlan } from './main-island/woods.js';

/** The island as it began. A tent stands in the middle of the eastern wood, and a chest beside its western edge. */
const TENT = [512, 418] as const, CHEST = [360, 446] as const;
let map: MapDocumentV3, plan: WoodPlan, ground: GroundPlan;
const tiles = () => [...plan.cells].map(([at, kind]) => { const [x, y] = at.split(',').map(Number) as [number, number]; return { x, y, kind }; }), trees = () => tiles().filter(({ kind }) => kind !== 'under');
const is = (x: number, y: number) => plan.cells.get(key(x, y));
beforeAll(() => {
  map = createLiveIslandMapDocument(); ground = new GroundPlan(map);
  plan = planWoods(map, { homestead: [{ spaceId: 9, overworldTileX: TENT[0], overworldTileY: TENT[1] }], world_chest: [{ id: 1, tileX: CHEST[0], tileY: CHEST[1], spaceId: 0 }] });
}, 240_000);

describe('the first woods of the main island', () => {
  it('knows its kinds of trees, and plants all of its woods', () => {
    for (const { kinds } of WOODS) for (const kind of kinds) expect(WOOD_KINDS).toContain(kind);
    expect(new Set(trees().map(({ kind }) => kind))).toEqual(new Set(WOODS.flatMap(({ kinds }) => kinds)));
    expect(trees().length).toBeGreaterThan(2500);
  });

  it('stands on level green ground, not at the water and not at a wall', () => {
    for (const { x, y } of trees()) {
      expect(['grass', 'dry_grass']).toContain(ground.ground(x, y));
      for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1], [0, -2]] as const) expect(ground.level(x + a, y + b), `${x},${y}`).toBe(ground.level(x, y));
    }
  });

  it('keeps away from tents and from what players put down, and out of the areas of other plans', () => {
    for (const { x, y } of trees()) {
      expect(Math.hypot(x - TENT[0], y - TENT[1])).toBeGreaterThan(8); expect(Math.hypot(x - CHEST[0], y - CHEST[1])).toBeGreaterThan(3);
      expect(LEFT_OUT.some(({ minX, minY, maxX, maxY }) => x >= minX && x <= maxX && y >= minY && y <= maxY)).toBe(false);
    }
  });

  it('leaves its glades and every way through it open, the thin ones below the crowns', () => {
    for (const [x, y] of GLADES) expect(is(x, y)).toBeUndefined();
    for (const { line, room } of WAYS) for (const [x, y] of bent(line)) { const kind = is(Math.floor(x + .5), Math.floor(y + .5)); if (kind !== undefined) { expect(kind).toBe('under'); expect(room).toBe('thin'); } }
    expect(tiles().filter(({ kind }) => kind === 'under').length).toBeGreaterThan(40);
  });

  it('has no gap of one tile that looks like a way, and closes only the ground of its trees', () => {
    const tree = (x: number, y: number) => is(x, y) !== undefined && is(x, y) !== 'under';
    // One pocket of a single tile counts as such a gap too.
    const holes = trees().filter(({ x, y }) => is(x + 1, y) === undefined && tree(x + 2, y) && tree(x + 1, y - 1) && tree(x + 1, y + 1)); expect(holes).toEqual([]);
    const { cells } = withWoods(map, plan.cells);
    for (const { x, y, kind } of tiles()) expect(cells[key(x, y)]?.collision).toBe(kind === 'under' ? map.cells[key(x, y)]?.collision : 'force_block');
  });

  it('leaves the open ways of the south-east at least three tiles wide', () => {
    for (const { line, room } of WAYS) if (room === 'open') for (const [x, y] of bent(line)) for (const b of [-1, 0, 1]) for (const a of [-1, 0, 1]) expect(is(Math.floor(x + .5) + a, Math.floor(y + .5) + b), `${x},${y}`).toBeUndefined();
  });

  it('puts lower trees where somebody walks close behind the old ones, and leaves no hole in the closed wood', () => {
    const lower = new Map(WOODS.flatMap(wood => 'lower' in wood ? wood.kinds.map(kind => [kind, wood.lower] as const) : []));
    for (const { x, y, kind } of trees()) if (lower.has(kind)) for (let b = 1; b <= 8; b += 1) expect(is(x, y - b), `${x},${y}`).toBeDefined();
    // The coast of the island as it began runs closer to it than today's.
    for (let y = 484; y <= 498; y += 1) for (let x = 512; x <= 528; x += 1) expect(is(x, y), `${x},${y}`).toBeDefined();
  });

  it('leaves herds their clearing, and nobody without a way out', () => {
    const feet = (at: number) => at * TILE_SIZE_FIXED + TILE_SIZE_FIXED / 2, npc = (kind: string, x: number, y: number, home = [x, y] as const) => ({ kind, x: feet(x), y: feet(y), homeX: feet(home[0]), homeY: feet(home[1]), spaceId: 0 });
    const lived = planWoods(map, { world_npc: [npc('pig', 437, 403), npc('cow', 521, 426, [531, 437]), npc('snail', 520, 492), npc('butterfly', 340, 439)] }), at = (x: number, y: number) => lived.cells.get(key(x, y));
    for (const [a, b] of [[0, 0], [3, 0], [-3, 0], [0, 3], [0, -3]] as const) expect(at(437 + a, 403 + b)).toBeUndefined();
    expect(is(521, 426)).toBe('pine'); expect([undefined, 'under']).toContain(at(521, 426));
    // Nothing opens the closed wood, and what flutters needs no ground.
    expect(is(520, 492)).toBeDefined(); expect(at(520, 492)).toBe(is(520, 492)); expect(at(340, 439)).toBe(is(340, 439));
  }, 240_000);

  it('moves wild trees off the open ways and takes those off that a wood closes', () => {
    const { registry } = buildContentRegistry([...bootstrapContentRows()]), row = (id: string, kind: string, tileX: number, tileY: number) => ({ id, kind, tileX, tileY, spaceId: 0 });
    const earlier = { ...map, resourcePlacements: [{ id: '77006', originTileX: 500, originTileY: 490, tileX: 520, tileY: 492 }] };
    const { document, room } = plantWoods(earlier, { world_resource: [row('77001', 'tree_oak', 516, 471), row('77002', 'tree_oak', 520, 492), row('77003', 'tree_apple', 519, 471), row('77004', 'rock_large', 530, 491), row('77005', 'tree_oak', 493, 488), row('77006', 'tree_oak', 500, 490)] }, registry);
    const moved = document.resourcePlacements!.find(({ id }) => id === '77001')!;
    expect(moved).toMatchObject({ originTileX: 516, originTileY: 471 }); expect(Math.hypot(moved.tileX - 516, moved.tileY - 471)).toBeGreaterThan(2);
    expect(document.cells[key(moved.tileX, moved.tileY)]?.collisionReason).toBeUndefined();
    expect(document.generatedSuppressions).toEqual(expect.arrayContaining(['resource-77002', 'resource-77004', 'resource-77006']));
    expect(document.resourcePlacements!.some(({ id }) => id === '77006')).toBe(false);
    expect(document.generatedSuppressions).not.toContain('resource-77003'); expect(document.resourcePlacements!.some(({ id }) => id === '77003')).toBe(false);
    // Trees in areas left out for other plans stay where they are.
    expect(document.resourcePlacements!.some(({ id }) => id === '77005')).toBe(false); expect(document.generatedSuppressions).not.toContain('resource-77005'); expect(room.left).toEqual([]);
  }, 240_000);

  it('takes a wild tree off a tile that a painted trunk closes past the edge of the plan, and nothing else', () => {
    const [x, y] = [460, 470], row = (id: string, kind: string, tileX: number, tileY: number) => ({ id, kind, tileX, tileY, spaceId: 0 });
    const closed = { collision: 'force_block' as const, collisionReason: 'forest' };
    const painted: MapDocumentV3 = { ...map, cells: { ...map.cells, [key(x, y)]: closed, [key(x + 2, y)]: closed, [key(x + 4, y)]: { ...closed, collisionReason: 'wall' },
      // Closed in part: a trunk fills all of its middle but one corner of the tile.
      [key(x + 6, y)]: { parts: [{ slot: 'solid', family: '7fff' }] } }, resourcePlacements: [{ id: '77001', originTileX: x - 9, originTileY: y, tileX: x, tileY: y }] };
    const { document, gone } = takeTreesUnderTrunks(map, painted, { world_resource: [row('77001', 'tree_birch', x, y), row('77002', 'tree_apple', x + 2, y), row('77003', 'tree_oak', x + 4, y), row('77004', 'tree_oak', x, y + 3), row('77005', 'tree_birch', x + 6, y)] });
    expect(gone.map(({ id }) => id).sort()).toEqual(['77001', '77005']);
    expect(document.generatedSuppressions).toContain('resource-77001'); expect(document.resourcePlacements).toEqual([]);
    for (const id of ['77002', '77003', '77004']) expect(document.generatedSuppressions).not.toContain(`resource-${id}`);
  }, 240_000);
});
