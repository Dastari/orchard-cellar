import { describe, expect, it } from 'vitest';
import { bootstrapContentRegistry } from './content/bootstrap-registry.js';
import { recipeIngredientStacks } from './recipes.js';
import { movementPositionAllowed, positionCollides } from './movement.js';
import { objectBounds, placedObjectObstacles } from './object-bounds.js';
import { FIXED_UNITS_PER_PIXEL as U, type CollisionMap, type Vec2Fixed } from './state.js';
import { benchRecipes } from './trades.js';

const registry = bootstrapContentRegistry();
/** Every station worked by hand, and what is made there. Its powered machine runs on the same tag. */
const STATIONS: Readonly<Record<string, readonly string[]>> = {
  saw: ['beam', 'cut_stone'],
};
const worth = (itemKind: string) => registry.items.get(`item:${itemKind}`)!.economy!;

describe('stations worked by hand', () => {
  it.each(Object.entries(STATIONS))('offers everything that is made at station.%s', (station, goods) => {
    expect(benchRecipes(registry, station).map(({ output }) => output.itemKind).sort()).toEqual([...goods].sort());
    const object = [...registry.objects.values()].find(({ components }) => components.identity?.tags.includes(`station.${station}`));
    expect(object?.components.frame?.ref).toBe('frame:bench');
    expect(registry.compiled.recipes[object!.id.slice('object:'.length)]?.station).toBe('workbench');
  });

  it('never sells for more than its goods, so no shop turns a station into money', () => {
    for (const station of Object.keys(STATIONS)) for (const recipe of benchRecipes(registry, station)) {
      const goods = recipeIngredientStacks(recipe).reduce((sum, { itemKind, quantity }) => {
        const { buy, sell } = worth(itemKind);
        return sum + (buy ?? sell ?? 0) * quantity;
      }, 0);
      expect((worth(recipe.output.itemKind).sell ?? 0) * recipe.output.quantity, recipe.id).toBeLessThanOrEqual(goods);
    }
  });

  it.each(Object.keys(STATIONS))('lets a player walk all round station.%s and stand where it is used', (station) => {
    const object = [...registry.objects.values()].find(({ components }) => components.identity?.tags.includes(`station.${station}`))!;
    const { line, feet, use } = objectBounds(object.components.sprite!.asset)!;
    const kind = object.id.slice('object:'.length), blocked = new Uint8Array(16 * 16);
    const map: CollisionMap = { width: 16, height: 16, blocked, obstacles: placedObjectObstacles(registry, [{ kind, definitionId: object.id, tileX: 7, tileY: 7, open: false, stateJson: '{}' }]).flat() };
    const at = (x: number, y: number): Vec2Fixed => ({ x: (7 * 16 + 8 + x) * U, y: (8 * 16 + y) * U });
    const [left, top, right, bottom] = feet[0]!;
    // One step outside each edge; a player's box is 8 wide and lies 12 to 6 above their own foot line.
    const ring = { south: at((left + right) >> 1, bottom + 12), west: at(left - 4, line), north: at((left + right) >> 1, top + 6), east: at(right + 4, line) };
    for (const [side, place] of Object.entries(ring)) expect(positionCollides(place, map), side).toBe(false);
    for (const [side, [dx, dy]] of Object.entries({ south: [0, -1], west: [1, 0], north: [0, 1], east: [-1, 0] } as const)) {
      const from = ring[side as keyof typeof ring];
      expect(movementPositionAllowed(from, { x: from.x + dx * U, y: from.y + dy * U }, map), `into it from the ${side}`).toBe(false);
    }
    const [side, from, to] = use![0]!;
    expect(side).toBe('south');
    for (let x = from; x <= to; x += 1) expect(positionCollides(at(x, bottom + 12), map), `at ${x}`).toBe(false);
    // In front below the line, behind it above.
    expect(bottom + 12).toBeGreaterThanOrEqual(line);
    expect(top + 6).toBeLessThan(line);
  });
});
