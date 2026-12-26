import { describe, expect, it } from 'vitest';
import { bootstrapContentRows, buildContentRegistry, itemContainerContentResolver } from './index.js';
import type { ItemStack } from './item-containers.js';
import {
  BENCH_BATCH_MAXIMUM, benchNeeds, benchPieces, benchRecipes, firstPieceKey, madeItemKinds, makePiece, pieceResult,
  tradeBalance, tradeBooks, tradeBookSummary, type CarriedContainers,
} from './trades.js';

const registry = buildContentRegistry(bootstrapContentRows()).registry, content = itemContainerContentResolver(registry);
const recipe = (id: string) => registry.compiled.recipes[id]!;
const sword = recipe('arming_sword');
const carried = (backpack: readonly (ItemStack | null)[], hotbar: readonly (ItemStack | null)[] = []): CarriedContainers => ({
  hotbar: { id: 'hotbar', capacity: 10, slots: Array.from({ length: 10 }, (_, index) => hotbar[index] ?? null) },
  backpack: { id: 'backpack', capacity: 8, slots: Array.from({ length: 8 }, (_, index) => backpack[index] ?? null) },
});

describe('experience for making things', () => {
  it('counts the first piece of a kind five times', () => {
    const each = sword.experience!;
    expect(each).toBe(35);
    expect(pieceResult(sword, 1, new Set())).toMatchObject({ itemKind: 'arming_sword', quality: 'common', experience: each * 5, firstBonus: each * 4 });
    expect(pieceResult(sword, 3, new Set())).toMatchObject({ quantity: 3, experience: each * 7 });
    expect(pieceResult(sword, 3, new Set(['arming_sword']))).toMatchObject({ experience: each * 3, firstBonus: 0 });
  });

  it('keeps first pieces beside first machines without mixing them up', () => {
    expect([...madeItemKinds(['press', firstPieceKey('arming_sword')])]).toEqual(['arming_sword']);
  });

  it('follows one rule for worn pieces and weapons: twice the item level and three for each thing put in', () => {
    for (const { id, trade, experience, output } of Object.values(registry.compiled.recipes)) {
      const level = registry.items.get(`item:${output.itemKind}`)?.equip?.itemLevel;
      if (trade === undefined || experience === undefined || level === undefined) continue;
      const things = benchNeeds(recipe(id), carried([])).reduce((sum, { needed }) => sum + needed, 0);
      expect(experience, id).toBe(2 * level + 3 * things);
    }
  });

  it('never pays for a thing that gives its goods back when it is broken', () => {
    const salvaged = [...registry.objects.values()].flatMap(({ components: { damageable } }) => damageable?.salvageRecipe === undefined ? [] : [damageable.salvageRecipe.replace('recipe:', '')]);
    expect(salvaged.length).toBeGreaterThan(0);
    for (const id of salvaged) expect(recipe(id)?.experience, id).toBeUndefined();
  });

  it('reads first-piece factor and batch cap from authored balance rows, and turns the bonus off at 1', () => {
    expect(tradeBalance(registry)).toEqual({ firstPieceFactor: 5, benchBatchMaximum: 99 });
    const row = (value: number, retired = false) => ({ value, retired });
    const tuned = { balances: new Map([['balance:trade_first_piece_factor', row(3)], ['balance:trade_bench_batch_maximum', row(20)]]) } as unknown as Pick<typeof registry, 'balances'>;
    expect(tradeBalance(tuned)).toEqual({ firstPieceFactor: 3, benchBatchMaximum: 20 });
    expect(pieceResult(sword, 1, new Set(), tradeBalance(tuned).firstPieceFactor)).toMatchObject({ experience: sword.experience! * 3, firstBonus: sword.experience! * 2 });
    expect(benchPieces([{ itemKind: 'x', needed: 1, carried: 500 }], tradeBalance(tuned).benchBatchMaximum)).toBe(20);
    // Setting the factor to 1 turns off the bonus by content; retired rows fall back to defaults.
    const disabled = { balances: new Map([['balance:trade_first_piece_factor', row(1)], ['balance:trade_bench_batch_maximum', row(10, true)]]) } as unknown as Pick<typeof registry, 'balances'>;
    expect(tradeBalance(disabled)).toEqual({ firstPieceFactor: 1, benchBatchMaximum: BENCH_BATCH_MAXIMUM });
    expect(pieceResult(sword, 1, new Set(), tradeBalance(disabled).firstPieceFactor)).toMatchObject({ experience: sword.experience!, firstBonus: 0 });
  });

  it('gives the Sawbench beam woodwork part experience', () => {
    expect(recipe('beam')).toMatchObject({ trade: 'woodwork', experience: 3 });
  });

  it('tracks a trade book per trade from the shared first-piece record', () => {
    const empty = tradeBooks(registry, new Set());
    expect(empty.map(({ trade }) => trade)).toEqual(['smithing', 'leather', 'tailoring', 'woodwork', 'jewels']);
    for (const book of empty) {
      expect(book.made).toBe(0);
      expect(book.total).toBeGreaterThan(10);
    }
    const smithing = tradeBookSummary(registry, 'smithing', new Set(['arming_sword', 'dirk', 'bandana']));
    expect(smithing).toMatchObject({ trade: 'smithing', name: 'Smithing', made: 2, madeKinds: ['arming_sword', 'dirk'] });
    // Salvaged recipes without experience (like chest) are not part of the woodwork trade book total.
    const woodwork = tradeBookSummary(registry, 'woodwork', new Set(['chest', 'beam']));
    expect(woodwork).toMatchObject({ trade: 'woodwork', name: 'Woodwork', made: 1, madeKinds: ['beam'] });
  });
});

describe('a trade bench', () => {
  it('shows what is made at its station, and nothing else', () => {
    const recipes = benchRecipes(registry, 'anvil');
    expect(recipes.length).toBeGreaterThan(30);
    expect(new Set(recipes.map(({ station }) => station))).toEqual(new Set(['anvil']));
    expect(recipes.map(({ id }) => id)).toContain('arming_sword');
  });

  it('counts and takes what lies in the pouches, after everything loose', () => {
    const pouch = (id: string, ...slots: (ItemStack | null)[]) => ({ id, capacity: slots.length, slots });
    const goods: CarriedContainers = { ...carried([{ itemKind: 'iron_bar', quantity: 1 }, { itemKind: 'stick', quantity: 1 }]),
      pouches: [pouch('pouch:hotbar:3', null, { itemKind: 'iron_bar', quantity: 1 }), pouch('pouch:backpack:7', { itemKind: 'iron_bar', quantity: 5 }, { itemKind: 'leather', quantity: 1 })] };
    expect(benchNeeds(sword, goods).find(({ itemKind }) => itemKind === 'iron_bar')).toMatchObject({ needed: 3, carried: 7 });
    const made = makePiece(goods, sword, content);
    if (!made.ok) throw new Error(made.code);
    expect(made.containers.pouches!.map(({ id, slots }) => [id, slots])).toEqual([['pouch:hotbar:3', [null, null]], ['pouch:backpack:7', [{ itemKind: 'iron_bar', quantity: 4 }, null]]]);
    expect(made.containers.backpack.slots.filter((stack) => stack !== null).map(({ itemKind }) => itemKind)).toEqual(['arming_sword']);
    // Goods that are not touched stay the very same, and nothing is made without enough of everything.
    expect(makePiece({ ...goods, pouches: goods.pouches!.slice(0, 1) }, sword, content)).toEqual({ ok: false, code: 'recipe_inputs_missing' });
  });

  it('takes the goods from the bag before the hot bar and puts the piece there', () => {
    const made = makePiece(carried([{ itemKind: 'iron_bar', quantity: 1 }], [{ itemKind: 'iron_bar', quantity: 5 }, { itemKind: 'leather', quantity: 1 }, { itemKind: 'stick', quantity: 1 }]), sword, content);
    if (!made.ok) throw new Error(made.code);
    expect(made.containers.hotbar.slots[0]).toEqual({ itemKind: 'iron_bar', quantity: 3 });
    const all = [...made.containers.hotbar.slots, ...made.containers.backpack.slots];
    expect(all.filter((stack) => stack?.itemKind === 'arming_sword')).toHaveLength(1);
    expect(all.some((stack) => stack?.itemKind === 'leather')).toBe(false);
  });

  it('changes nothing when something is missing or there is no room', () => {
    const short = carried([{ itemKind: 'iron_bar', quantity: 1 }, { itemKind: 'leather', quantity: 1 }]);
    expect(makePiece(short, sword, content)).toEqual({ ok: false, code: 'recipe_inputs_missing' });
    const stone = { itemKind: 'stone', quantity: 1 }, full = carried(
      [{ itemKind: 'iron_bar', quantity: 4 }, { itemKind: 'leather', quantity: 2 }, { itemKind: 'stick', quantity: 2 }, ...Array.from({ length: 5 }, () => stone)], Array.from({ length: 10 }, () => stone));
    expect(makePiece(full, sword, content)).toEqual({ ok: false, code: 'recipe_output_blocked' });
  });

  it('leaves a copy with its own gear record alone', () => {
    const [need] = benchNeeds(sword, carried([]));
    const own = { itemKind: need!.itemKind, quantity: 1, gear: { quality: 'common' } } as unknown as ItemStack;
    expect(benchNeeds(sword, carried([own]))[0]).toMatchObject({ carried: 0 });
  });

  it('says how often the goods are enough', () => {
    const goods = carried([{ itemKind: 'iron_bar', quantity: 9 }, { itemKind: 'leather', quantity: 3 }, { itemKind: 'stick', quantity: 4 }]);
    expect(benchPieces(benchNeeds(sword, goods))).toBe(3);
    expect(benchPieces([{ itemKind: 'x', needed: 1, carried: 5000 }])).toBe(BENCH_BATCH_MAXIMUM);
    expect(benchPieces([])).toBe(0);
  });
});

describe('goods from animals and trees', () => {
  it('gives hide, bone and feather from farm animals and game, and bark from grown trees', () => {
    const from = (item: string) => [...registry.loots.values()].filter((loot) => JSON.stringify(loot).includes(`"item:${item}"`)).map(({ id }) => id);
    expect(from('raw_hide')).toEqual(expect.arrayContaining(['loot:wildlife_cow', 'loot:wildlife_pig', 'loot:wildlife_sheep']));
    expect(from('bone')).toEqual(expect.arrayContaining(['loot:wildlife_cow', 'loot:wildlife_chicken']));
    expect(from('feather')).toEqual(expect.arrayContaining(['loot:wildlife_chicken', 'loot:wildlife_duck', 'loot:wildlife_goose']));
    expect(from('bark')).toEqual(expect.arrayContaining(['loot:resource_tree_oak', 'loot:resource_tree_apple']));
    expect(registry.items.get('item:bark')?.tags).toContain('material.bark');
  });
});
