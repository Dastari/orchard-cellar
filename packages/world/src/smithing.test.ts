import { describe, expect, it, vi } from 'vitest';
import { benchWorkTerms, blowTotal, BRIGHT_TICKS, bootstrapContentRegistry, type CarriedContainers, type RecipeDefinition } from '@orchard/sim';

vi.mock('spacetimedb/server', async () => ({ ...await import('spacetimedb'), SenderError: Error }));
import { pumpHotWork, putDownHotWork, quenchHotWork, startHotWork, strikeHotWork, takeHearthFuel, type HotWorkDependencies, type HotWorkRow } from './smithing.js';
import type { WorldReducerContext } from './index.js';

const registry = bootstrapContentRegistry(), HOT = Object.values(registry.compiled.recipes).filter((recipe) => recipe.blows !== undefined);
const bag = (...goods: readonly (readonly [string, number])[]): CarriedContainers => ({
  hotbar: { id: 'hotbar', capacity: 2, slots: [null, null] },
  backpack: { id: 'backpack', capacity: 4, slots: Array.from({ length: 4 }, (_, index) => goods[index] ? { itemKind: goods[index][0], quantity: goods[index][1] } : null) },
});

function smithy(carried = bag(['coal', 1])) {
  const rows = new Map<unknown, HotWorkRow>(), sender = { toHexString: () => 'smith' };
  const table = { insert: (row: HotWorkRow) => rows.set(row.identity, row), identity: { find: (id: unknown) => rows.get(id) ?? null, update: (row: HotWorkRow) => rows.set(row.identity, row) } };
  const ctx = { sender, db: { hot_work: table } } as unknown as WorldReducerContext;
  const world = { tick: 100n, near: new Set(['forge_hearth', 'quench_trough']), carried };
  const skills: { ranks: Readonly<Record<string, number>> } = { ranks: {} };
  const finish = vi.fn<(ctx: WorldReducerContext, recipe: RecipeDefinition) => void>(), requireGoods = vi.fn();
  const deps: HotWorkDependencies = {
    now: () => world.tick, stationNear: (_ctx, station) => world.near.has(station), requireGoods, finish,
    terms: (_ctx, recipe) => benchWorkTerms(registry, recipe, skills.ranks),
    recipe: (_ctx, id) => { const recipe = registry.compiled.recipes[id]; if (!recipe) throw new Error('recipe_not_found'); return recipe; },
    carry: (_ctx, change) => { world.carried = change(world.carried); },
  };
  const heat = () => { for (let pump = 0; pump < 3; pump++) pumpHotWork(deps, ctx); };
  return { ctx, deps, world, skills, finish, requireGoods, heat, row: () => rows.get(sender)! };
}

describe('hot work on the server', () => {
  it('gives every design of the anvil that has blows a handful of them, and never more than three heats of work', () => {
    expect(HOT.length).toBeGreaterThan(30);
    for (const recipe of HOT) { expect(recipe.station).toBe('anvil'); expect(blowTotal(recipe.blows!)).toBeGreaterThan(1); expect(blowTotal(recipe.blows!)).toBeLessThanOrEqual(24); }
  });

  it('lets a skilled smith finish with fewer blows, and strike bright metal when others find it red', () => {
    const { ctx, deps, world, skills, finish, heat, row } = smithy(), recipe = registry.compiled.recipes['arming_sword']!;
    skills.ranks = { smith_forgehand: 3, smith_alloying: 1, smith_weaponsmith: 3 };
    const { blows } = benchWorkTerms(registry, recipe, skills.ranks);
    startHotWork(deps, ctx, recipe.id); heat(); world.tick += BRIGHT_TICKS + 10n;
    strikeHotWork(deps, ctx, 'draw'); expect(row().draw).toBe(2);
    for (const blow of ['draw', 'flatten', 'bend', 'punch'] as const) while (row()[blow] < blows![blow]) { world.tick += 24n; strikeHotWork(deps, ctx, blow); }
    expect(blowTotal(row())).toBeLessThan(blowTotal(recipe.blows!));
    quenchHotWork(deps, ctx); expect(finish).toHaveBeenCalledOnce();
  });

  it('heats, shapes and quenches a piece; the goods leave the bag only at the end', () => {
    const { ctx, deps, world, finish, heat, row } = smithy(), recipe = registry.compiled.recipes['arming_sword']!;
    startHotWork(deps, ctx, recipe.id); heat();
    expect(row()).toMatchObject({ recipeId: recipe.id, heats: 1, pumps: 0, fuelHeats: 3 });
    expect(world.carried.backpack.slots[0]).toBeNull();
    for (const blow of ['draw', 'flatten', 'bend', 'punch'] as const) while (row()[blow] < recipe.blows![blow]) {
      world.tick += 24n;
      try { strikeHotWork(deps, ctx, blow); } catch (error) { expect((error as Error).message).toBe('metal_is_dark'); heat(); }
    }
    expect(finish).not.toHaveBeenCalled();
    const { heats } = row();
    quenchHotWork(deps, ctx);
    expect(finish).toHaveBeenCalledOnce();
    expect(finish.mock.calls[0]![1].experience).toBe(heats <= 2 ? Math.floor(recipe.experience! * 3 / 2) : recipe.experience);
    // The fuel on the hearth waits for the next piece.
    expect(row()).toMatchObject({ recipeId: '', heats: 0, fuelHeats: 4 - heats });
    expect(() => quenchHotWork(deps, ctx)).toThrow('nothing_on_the_anvil');
  });

  it('refuses work without a hearth, fuel, goods or a finished shape', () => {
    const { ctx, deps, world, requireGoods, heat, row } = smithy(bag());
    world.near.delete('forge_hearth');
    expect(() => startHotWork(deps, ctx, 'arming_sword')).toThrow('forge_hearth_required');
    world.near.add('forge_hearth');
    expect(() => startHotWork(deps, ctx, 'bolts')).toThrow('not_hot_work');
    requireGoods.mockImplementationOnce(() => { throw new Error('recipe_inputs_missing'); });
    expect(() => startHotWork(deps, ctx, 'arming_sword')).toThrow('recipe_inputs_missing');
    startHotWork(deps, ctx, 'arming_sword');
    expect(heat).toThrow('hearth_fuel_missing'); expect(row().heats).toBe(0);
    expect(() => strikeHotWork(deps, ctx, 'draw')).toThrow('metal_is_dark');
    expect(() => strikeHotWork(deps, ctx, 'kick')).toThrow('unknown_blow');
    expect(() => quenchHotWork(deps, ctx)).toThrow('piece_not_shaped');
  });

  it('cools in the air without a trough', () => {
    const { ctx, deps, world, finish, row } = smithy(); world.near.delete('quench_trough');
    startHotWork(deps, ctx, 'arming_sword');
    ctx.db.hot_work.identity.update({ ...row(), ...registry.compiled.recipes['arming_sword']!.blows!, heats: 1, brightTick: world.tick });
    expect(() => quenchHotWork(deps, ctx)).toThrow('metal_still_hot');
    world.tick += 480n; quenchHotWork(deps, ctx); expect(finish).toHaveBeenCalledOnce();
  });

  it('puts the work away without a loss, and burns the cheapest fuel first', () => {
    const { ctx, deps, world, heat, row } = smithy(bag(['coal', 2], ['plank', 1], ['wood', 1]));
    startHotWork(deps, ctx, 'arming_sword'); heat();
    expect(world.carried.backpack.slots).toEqual([{ itemKind: 'coal', quantity: 2 }, null, { itemKind: 'wood', quantity: 1 }, null]);
    putDownHotWork(ctx); expect(row()).toMatchObject({ recipeId: '', fuelHeats: 0 });
    expect(takeHearthFuel(bag())).toBeNull();
    expect(takeHearthFuel(bag(['coal', 2]))).toMatchObject({ heats: 4, carried: { backpack: { slots: [{ itemKind: 'coal', quantity: 1 }, null, null, null] } } });
  });
});
