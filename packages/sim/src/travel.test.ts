import { describe, expect, it } from 'vitest';
import { bootstrapContentRegistry } from './content/bootstrap-registry.js';
import { BOOTSTRAP_ITEM_CONTAINER_CONTENT } from './item-containers.js';
import { FIXED_UNITS_PER_PIXEL, TILE_SIZE_FIXED as T, type CollisionMap } from './state.js';
import { positionCollides } from './movement.js';
import { anchorTile, blinkTarget, essencePayment, journeyEssence, lodestoneArrival, lodestoneNetwork, lodestoneObstacles, refuseFreight, refusePortalPlace, tileAnchor, travelLanding, TRAVEL } from './travel.js';

/** '#' is solid ground, '.' is free. */
const map = (...rows: string[]): CollisionMap => ({ width: rows[0]!.length, height: rows.length, blocked: Uint8Array.from(rows.join(''), cell => cell === '#' ? 1 : 0) });
const open = (size: number): CollisionMap => ({ width: size, height: size, blocked: new Uint8Array(size * size) });
const network = lodestoneNetwork(bootstrapContentRegistry())!;

describe('lodestones', () => {
  it('stand in five places, the first at home', () => {
    expect(network.stones.map(({ id, land }) => [id, land])).toEqual([['middle', 'orchard'], ['half_buried', 'orchard'], ['moss', 'orchard'], ['falls', 'willowharbour'], ['ash', 'cinderwake']]);
    expect(network.spaceId).toBe(0);
  });
  it('cost 1 essence within a land, 2 to or from home, 3 between the outer lands', () => {
    expect(journeyEssence(network, 'orchard', 'orchard')).toBe(1);
    expect(journeyEssence(network, 'orchard', 'cinderwake')).toBe(2);
    expect(journeyEssence(network, 'willowharbour', 'orchard')).toBe(2);
    expect(journeyEssence(network, 'willowharbour', 'cinderwake')).toBe(3);
  });
  it('are solid, and leave the ground before them free', () => {
    const stone = { ...network.stones[0]!, tileX: 10, tileY: 10 }, world = { ...open(24), obstacles: lodestoneObstacles({ ...network, stones: [stone] }) };
    expect(positionCollides(tileAnchor(10, 10), world)).toBe(true); expect(positionCollides(tileAnchor(11, 10), world)).toBe(true); expect(positionCollides(tileAnchor(8, 10), world)).toBe(false);
    expect(travelLanding(lodestoneArrival(stone), world)).toEqual({ tileX: 10, tileY: 12 });
  });
});

describe('the load of a traveller', () => {
  const content = BOOTSTRAP_ITEM_CONTAINER_CONTENT;
  it('may hold two full stacks of heavy goods, however they are split', () => {
    expect(refuseFreight([{ itemKind: 'stone', quantity: 99 }, { itemKind: 'iron_ore', quantity: 50 }, { itemKind: 'wood', quantity: 49 }, { itemKind: 'apple', quantity: 999 }], content)).toBeNull();
    expect(refuseFreight([{ itemKind: 'stone', quantity: 120 }, { itemKind: 'iron_ore', quantity: 99 }], content)).toEqual({ reason: 'bulk', itemKind: 'stone', leave: 21 });
  });
  it('may not hold barrels, boats or machines, but a worn pack is no box', () => {
    expect(refuseFreight([{ itemKind: 'barrel', quantity: 1 }], content)).toEqual({ reason: 'cargo', itemKind: 'barrel' });
    expect(refuseFreight([{ itemKind: 'boat', quantity: 1 }], content)?.reason).toBe('cargo');
    expect(refuseFreight([{ itemKind: 'backpack', quantity: 1 }], content)).toBeNull();
  });
  it('pays with arcane essence first and never in part', () => {
    expect(essencePayment(3, { arcane_essence: 2, ember_essence: 5 })).toEqual([{ itemKind: 'arcane_essence', quantity: 2 }, { itemKind: 'ember_essence', quantity: 1 }]);
    expect(essencePayment(3, { arcane_essence: 2 })).toBeNull();
  });
});

describe('landing', () => {
  it('knows the tile of an anchor', () => { expect(anchorTile(tileAnchor(7, 9))).toEqual({ tileX: 7, tileY: 9 }); });
  it('takes the nearest free tile, spreads a group, and skips a closed yard', () => {
    const yard = map('############', '#..........#', '#..###.....#', '#..#.#.....#', '#..###.....#', '#..........#', '#..........#', '############');
    const first = travelLanding({ tileX: 4, tileY: 3 }, yard)!; expect(first).not.toEqual({ tileX: 4, tileY: 3 }); expect(positionCollides(tileAnchor(first.tileX, first.tileY), yard)).toBe(false);
    const eight = Array.from({ length: 8 }, (_, turn) => JSON.stringify(travelLanding({ tileX: 7, tileY: 5 }, yard, { turn }))); expect(new Set(eight).size).toBe(8);
  });
  it('is refused where nothing is free', () => { expect(travelLanding({ tileX: 3, tileY: 3 }, map('#######', '#######', '###.###', '#######', '#######'))).toBeNull(); });
  it('keeps to the ground that is allowed', () => { expect(travelLanding({ tileX: 8, tileY: 8 }, open(20), { allowed: x => x > 10 })).toEqual({ tileX: 11, tileY: 8 }); });
});

describe('blink', () => {
  const start = tileAnchor(2, 2);
  it('goes three tiles, or four with the rank, and no further than aimed', () => {
    expect(blinkTarget(start, tileAnchor(15, 2), open(20))).toEqual({ x: start.x + 3 * T, y: start.y });
    expect(blinkTarget(start, tileAnchor(15, 2), open(20), TRAVEL.blink.farTiles)?.x).toBe(start.x + 4 * T);
    expect(blinkTarget(start, tileAnchor(4, 2), open(20))?.x).toBe(start.x + 2 * T);
  });
  it('stops before a wall, even a thin one with free ground behind it', () => {
    const wall = map('........', '........', '....#...', '........', '........'), end = blinkTarget(start, tileAnchor(7, 2), wall)!; expect(end.x).toBeLessThan(4 * T);
    const fence = { ...open(12), obstacles: [{ left: 4 * T, right: 4 * T + 2 * FIXED_UNITS_PER_PIXEL, top: 0, bottom: 8 * T }] }; expect(blinkTarget(start, tileAnchor(7, 2), fence)!.x).toBeLessThan(4 * T);
    expect(blinkTarget(tileAnchor(3, 2), tileAnchor(7, 2), wall)).toBeNull();
  });
  it('does not climb an edge', () => {
    const elevations = new Int16Array(100); for (let i = 0; i < 100; i += 1) if (i % 10 > 4) elevations[i] = 1;
    expect(blinkTarget(start, tileAnchor(8, 2), { ...open(10), elevations, terrainTransitions: [] })!.x).toBeLessThan(5 * T);
  });
});

describe('the place of a portal', () => {
  const caster = tileAnchor(5, 5);
  it('is near, free, on the same ground and clear of doors', () => {
    expect(refusePortalPlace(caster, { tileX: 7, tileY: 5 }, open(20), [])).toBeNull();
    expect(refusePortalPlace(caster, { tileX: 12, tileY: 5 }, open(20), [])).toBe('too_far');
    expect(refusePortalPlace(caster, { tileX: 7, tileY: 5 }, open(20), [{ tileX: 9, tileY: 6 }])).toBe('too_near');
    const wall = map(...Array.from({ length: 12 }, () => '......#.....')); expect(refusePortalPlace(caster, { tileX: 6, tileY: 5 }, wall, [])).toBe('blocked'); expect(refusePortalPlace(caster, { tileX: 7, tileY: 5 }, wall, [])).toBe('blocked');
  });
});
