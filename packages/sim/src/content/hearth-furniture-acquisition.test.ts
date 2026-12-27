import { describe, expect, it } from 'vitest';
import { FORMER_BENCH_RECIPES, recipeWays, bootstrapContentRegistry, HEARTH_FURNITURE_SHAPES, runtimeRecipeDefinition, runtimeRecipeMatchesGrid,
  runtimeMatchingRecipeId, runtimeConsumeCraftingRecipe, runtimeRecipeIdsUnlockedByBook,
  runtimeRecipeBookSource, recipeKnowledgeRequirementText,
  fillCraftingRecipeFromInventory, itemContainerContentResolver, delveCompletionRecipe, type ContainerSnapshot } from '../index.js';
const registry = bootstrapContentRegistry();
/** Finished goods of the trades come from a bench, not from the shop: see trade-goods-at-home.test.ts. */
const isTradeGood = (id: string) => registry.items.get(`item:${id}`)!.tags.some((tag) => tag.startsWith('trade_good.'));
describe('furniture acquisition', () => {
  it('atomically fills the production grid using split stacks and the live recipe', () => {
    const id = 'furniture_rustic_bed', recipe = runtimeRecipeDefinition(registry, id)!;
    // The bed is shaped (owner crafting overhaul): a fiber mattress over a plank frame.
    const shaped: Record<string, ContainerSnapshot> = {
      hotbar: { id: 'hotbar', capacity: 3, slots: [{ itemKind: 'plank', quantity: 2 }, { itemKind: 'plank', quantity: 5 }, { itemKind: 'fiber', quantity: 4 }] },
      backpack: { id: 'backpack', capacity: 1, slots: [null] },
      crafting: { id: 'crafting', capacity: 9, slots: [{ itemKind: 'fiber', quantity: 1 }, ...Array(8).fill(null)] },
    };
    const shapedBefore = JSON.stringify(shaped), content = itemContainerContentResolver(registry);
    const placed = fillCraftingRecipeFromInventory(shaped, id, content, recipe);
    if (!placed.ok) throw new Error(placed.code);
    expect(placed.containers.crafting!.slots.slice(0, 6)).toEqual([
      { itemKind: 'fiber', quantity: 1 }, { itemKind: 'fiber', quantity: 1 }, { itemKind: 'fiber', quantity: 1 },
      { itemKind: 'plank', quantity: 1 }, { itemKind: 'plank', quantity: 1 }, { itemKind: 'plank', quantity: 1 },
    ]);
    expect(placed.movedQuantity).toBe(5);
    expect(runtimeRecipeMatchesGrid(registry, placed.containers.crafting!, id)).toBe(true);
    expect(JSON.stringify(shaped)).toBe(shapedBefore);
    const occupied = { ...shaped, crafting: { ...shaped.crafting!, slots: [{ itemKind: 'stone', quantity: 1 }, ...Array(8).fill(null)] } };
    // A cell the recipe doesn't want is returned to carried storage first (owner decision, 2026-09-25).
    const cleared = fillCraftingRecipeFromInventory(occupied, id, content, recipe);
    if (!cleared.ok) throw new Error(cleared.code);
    expect(cleared.containers.backpack!.slots[0]).toEqual({ itemKind: 'stone', quantity: 1 });
    expect(runtimeRecipeMatchesGrid(registry, cleared.containers.crafting!, id)).toBe(true);
    // Shapeless recipes (mixing and processing) still fill by count from split stacks.
    const containers: Record<string, ContainerSnapshot> = {
      hotbar: { id: 'hotbar', capacity: 3, slots: [{ itemKind: 'wood', quantity: 10 }, { itemKind: 'wood', quantity: 20 }, { itemKind: 'fiber', quantity: 40 }] },
      backpack: { id: 'backpack', capacity: 1, slots: [null] },
      crafting: { id: 'crafting', capacity: 9, slots: [{ itemKind: 'wood', quantity: 4 }, ...Array(8).fill(null)] },
    };
    const before = JSON.stringify(containers);
    // With nowhere to put the stray stone, nothing moves and the player is told.
    const blocked = { ...containers, backpack: { id: 'backpack', capacity: 1, slots: [{ itemKind: 'fiber', quantity: 99 }] },
      crafting: { ...containers.crafting!, slots: [{ itemKind: 'wood', quantity: 4 }, { itemKind: 'stone', quantity: 1 }, ...Array(7).fill(null)] } };
    const blockedBefore = JSON.stringify(blocked);
    expect(fillCraftingRecipeFromInventory(blocked, id, content, { ...recipe, kind: 'shapeless', inputs: { wood: 24, fiber: 40 } }))
      .toMatchObject({ ok: false, code: 'container_full' });
    expect(JSON.stringify(blocked)).toBe(blockedBefore);
    expect(JSON.stringify(containers)).toBe(before);
    const liveRecipe = { ...recipe, kind: 'shapeless' as const, inputs: { wood: 30, fiber: 35 } };
    const live = fillCraftingRecipeFromInventory(containers, id, content, liveRecipe);
    if (!live.ok) throw new Error(live.code);
    expect(live.containers.crafting!.slots.slice(0, 2)).toEqual([{ itemKind: 'wood', quantity: 30 }, { itemKind: 'fiber', quantity: 35 }]);
    const incompatible = { ...containers,
      hotbar: { id: 'hotbar', capacity: 1, slots: [{ itemKind: 'wood', quantity: 6, lit: true }] },
      crafting: { id: 'crafting', capacity: 9, slots: [{ itemKind: 'wood', quantity: 4, lit: false }, ...Array(8).fill(null)] },
    };
    const unchanged = fillCraftingRecipeFromInventory(incompatible, id, content,
      { ...recipe, kind: 'shapeless', inputs: { wood: 10 } });
    expect(unchanged).toMatchObject({ ok: true, movedQuantity: 0, containers: incompatible });
  });
  it.each([['tower', 75, /^tower_/u], ['old_house', 100, /^old_house_/u], ['camp', 11, /^tent_plans$/u], ['farm', 12, /^farm_kitchen_plans$/u], ['shore', 11, /^shore_hut_plans$/u], ['sunken_court', 18, /^sunken_court_plans$/u], ['wood_lodge', 30, /^wood_lodge_plans$/u], ['old_drains', 6, /^old_drains_plans$/u], ['inn', 13, /^inn_plans$/u], ['smithy', 9, /^smithy_plans$/u], ['store', 7, /^store_plans$/u], ['joiner', 6, /^joiner_plans$/u], ['loom', 6, /^loom_plans$/u], ['yard', 9, /^yard_plans$/u], ['bakery', 10, /^bakery_plans$/u], ['school', 15, /^school_plans$/u], ['home', 13, /^family_beds_plans$/u], ['cottage', 11, /^cottage_plans$/u], ['square', 9, /^square_house_plans$/u], ['river', 10, /^river_house_plans$/u], ['ropewalk', 11, /^rope_walk_plans$/u], ['tide', 9, /^tide_house_plans$/u]] as const)('teaches the pieces of the set %s from books of plans, and nobody can sell them on at a gain', (set, count, book) => {
    const pieces = Object.keys(HEARTH_FURNITURE_SHAPES).filter(id => id.startsWith(`furniture_${set}_`));
    expect(pieces).toHaveLength(count);
    const books = registry.shops.get('shop:willow_furnisher')!.offers.map(offer => (offer.item as string).slice(5)).filter(id => id.startsWith(`furniture_${set}_`) || book.test(id));
    const taught = books.flatMap(id => runtimeRecipeIdsUnlockedByBook(registry, id));
    expect([...taught].sort()).toEqual([...pieces].sort());
    for (const id of pieces) {
      const item = registry.items.get(`item:${id}`)!, recipe = registry.recipes.get(`recipe:${id}`)!;
      expect(recipe.output).toEqual({ item: item.id, count: 1 });
      expect(recipe.stationRequirement, id).toEqual({ objectTag: 'station.workbench' });
      // Laying the parts out by hand is not enough: every set with books of plans requires reading them first.
      expect(runtimeRecipeDefinition(registry, id)?.requiresKnowledge, id).toBe(true);
      const cells = recipe.recipeKind === 'shaped' ? recipe.pattern.flat() : recipe.inputs.flatMap(input => Array(input.count).fill(input.item) as string[]);
      expect(item.economy.sell, id).toBeLessThan(cells.reduce((sum, cell) => sum + (cell === null ? 0 : registry.items.get(cell as `item:${string}`)!.economy.sell), 0));
    }
  });
  it('connects all 101 shop pieces to finished purchases and learned recipes without resale arbitrage', () => {
    // Furniture is Ada's; plants, barrels and tableware are sold with the groceries.
    const offers = ['shop:willow_furnisher', 'shop:willow_storekeeper'].map(id => registry.shops.get(id)!.offers.map(offer => offer.item as string));
    const shopPieces = Object.values(HEARTH_FURNITURE_SHAPES).filter(shape => shape.id !== 'delver_memorial_planter' && shape.id !== 'weather_glass' && !isTradeGood(shape.id) && !/^furniture_(?:tower|old_house|camp|farm|shore|sunken_court|wood_lodge|old_drains|inn|smithy|store|joiner|loom|yard|trophy|delve|bakery|school|home|cottage|square|river|ropewalk|tide)_/u.test(shape.id));
    expect(shopPieces).toHaveLength(101);
    for (const shape of shopPieces) {
      const id = shape.id, item = registry.items.get(`item:${id}`)!, plan = registry.items.get(`item:${id}_plan`)!;
      const recipe = registry.recipes.get(`recipe:${id}`)!;
      expect(offers.filter(list => list.includes(item.id) && list.includes(plan.id)), id).toHaveLength(1);
      expect(recipe.output).toEqual({ item: item.id, count: 1 });
      expect(runtimeRecipeDefinition(registry, id)?.requiresKnowledge, id).toBe(true);
      expect(runtimeRecipeIdsUnlockedByBook(registry, `${id}_plan`)).toEqual([id]);
      expect(plan.onUse[0]!.effects).toContainEqual({ consumeSelected: 1 });
      expect(plan.economy.sell).toBe(0);
      expect(recipe.recipeKind).toBe('shaped');
      if (recipe.recipeKind !== 'shaped') throw new Error('expected shaped recipe');
      const materialSale = recipe.pattern.flat().reduce((sum, cell) => sum + (cell === null ? 0 : registry.items.get(cell)!.economy.sell), 0);
      expect(item.economy.sell).toBeLessThan(materialSale);
      expect(item.economy.sell).toBeLessThan(item.economy.buy!);
      expect(recipe.stationRequirement).toEqual({ objectTag: 'station.workbench' });
    }
  });
  it('lets jewellers make the lamps of the Delve from its finds, at no gain and without a plan', () => {
    const lamps = Object.keys(HEARTH_FURNITURE_SHAPES).filter(id => id.startsWith('furniture_delve_')); expect(lamps).toHaveLength(4);
    for (const id of lamps) {
      const item = registry.items.get(`item:${id}`)!, recipe = registry.recipes.get(`recipe:${id}`)!; if (recipe.recipeKind !== 'shaped') throw new Error('expected shaped recipe');
      expect(recipe.trade, id).toBe('jewels'); expect(['station.anvil', 'station.workbench'], id).toContain((recipe.stationRequirement as { objectTag: string }).objectTag); expect(item.economy.buy, id).toBeNull();
      expect(item.economy.sell, id).toBeLessThan(recipe.pattern.flat().reduce((sum, cell) => sum + (cell === null ? 0 : registry.items.get(cell)!.economy.sell), 0));
    }
  });
  it('teaches the weather glass by a plan of the furnisher, who does not sell it ready made', () => {
    const offers = registry.shops.get('shop:willow_furnisher')!.offers.map(offer => offer.item as string);
    expect(offers).toContain('item:weather_glass_plan');
    expect(offers).not.toContain('item:weather_glass');
    expect(runtimeRecipeIdsUnlockedByBook(registry, 'weather_glass_plan')).toEqual(['weather_glass']);
    expect(runtimeRecipeDefinition(registry, 'weather_glass')?.requiresKnowledge).toBe(true);
    const recipe = registry.recipes.get('recipe:weather_glass')!, item = registry.items.get('item:weather_glass')!;
    const goods = recipe.recipeKind === 'shaped' ? recipe.pattern.flat().reduce((sum, cell) => sum + (cell === null ? 0 : registry.items.get(cell)!.economy.sell), 0) : 0;
    expect(item.economy.sell).toBeLessThan(goods);
  });
  it('reserves the one earned keepsake for Delve recipe knowledge rather than a shop or plan', () => {
    const id = 'delver_memorial_planter';
    expect(Object.keys(HEARTH_FURNITURE_SHAPES)).toHaveLength(526);
    expect(HEARTH_FURNITURE_SHAPES[id]).toBeDefined();
    const reward = delveCompletionRecipe(registry)!;
    expect(reward.id).toBe(`recipe:${id}`);
    expect(reward.requiresKnowledge).toBe(true);
    expect(reward.output).toEqual({ item: `item:${id}`, count: 1 });
    expect(reward.stationRequirement).toEqual({ objectTag: 'station.workbench' });
    expect(registry.items.get(`item:${id}`)?.economy).toEqual({ buy: null, sell: 0 });
    expect(registry.items.has(`item:${id}_plan`)).toBe(false);
    expect(runtimeRecipeIdsUnlockedByBook(registry, `${id}_plan`)).toEqual([]);
    const allOffers = [...registry.shops.values()].flatMap(shop => shop.offers.map(offer => offer.item));
    expect(allOffers).not.toContain(`item:${id}`);
    expect(allOffers).not.toContain(`item:${id}_plan`);
  });
  it('keeps a selected table recipe across batches while rejecting insufficient or unrelated inputs', () => {
    const id = 'furniture_rustic_dining_table';
    // Shaped table (planks top and apron, stick legs); two of each cell makes two tables.
    const two = (itemKind: string) => ({ itemKind, quantity: 2 });
    const grid = { id: 'crafting', capacity: 9, slots: [
      two('plank'), two('plank'), two('plank'), two('plank'), two('plank'), two('plank'), two('stick'), null, two('stick'),
    ] };
    expect(runtimeMatchingRecipeId(registry, grid, 9, id)).toBe(id);
    expect(runtimeRecipeMatchesGrid(registry, grid, 'furniture_rustic_chest')).toBe(false);
    let current = grid;
    for (let i = 0; i < 2; i++) {
      expect(runtimeRecipeMatchesGrid(registry, current, id)).toBe(true);
      const consumed = runtimeConsumeCraftingRecipe(registry, current, id);
      if (!consumed.ok) throw new Error('consume failed');
      expect(consumed.crafted).toEqual({ itemKind: id, quantity: 1 });
      current = { ...grid, slots: [...consumed.container.slots] };
    }
    expect(current.slots.every((slot) => slot === null)).toBe(true);
    expect(runtimeRecipeMatchesGrid(registry, current, id)).toBe(false);
    expect(runtimeRecipeMatchesGrid(registry, current, 'missing')).toBe(false);
    const definition = registry.recipes.get(`recipe:${id}`)!;
    const retired = { ...registry, recipes: new Map([...registry.recipes, [definition.id, { ...definition, retired: true }]]) };
    expect(runtimeRecipeDefinition(retired, id)).toBeNull();
    expect(runtimeRecipeMatchesGrid(retired, grid, id)).toBe(false);
  });

  it('requires a live seller for closed recipes taught by a shop book and a source for earned patterns', () => {
    // Non-book progression rewards that are earned directly rather than taught by a purchased book:
    // the Delve keepsake, Village Order legendary gear milestones, and village meal unlocks.
    const earnedWithoutBook = new Set<string>([
      'recipe:delver_memorial_planter',
      'recipe:cellar_supper',
      'recipe:pantry_lunch',
      ...['body', 'bow', 'feet', 'hands', 'head', 'legs', 'shield', 'sword'].map((slot) => `recipe:hearth_legendary_${slot}`),
    ]);

    // Nobody sells these: their books lie in chests.
    const foundNotSold = new Set<string>(['recipe:lock_rake', 'recipe:whisper_pick']);

    const soldByShopkeeper = new Map<string, string[]>();
    for (const shop of registry.shops.values()) {
      if (shop.retired === true) continue;
      const sellers = [...registry.npcs.values()]
        .filter((npc) => npc.retired !== true && npc.shop === shop.id)
        .map((npc) => npc.displayName);
      if (sellers.length === 0) continue;
      for (const offer of shop.offers) {
        const list = soldByShopkeeper.get(offer.item) ?? [];
        for (const seller of sellers) if (!list.includes(seller)) list.push(seller);
        soldByShopkeeper.set(offer.item, list);
      }
    }

    const ways = recipeWays(registry);
    const closed = [...registry.recipes.values()].filter((recipe) => recipe.retired !== true && recipe.requiresKnowledge === true);
    expect(closed.length).toBeGreaterThanOrEqual(277);

    for (const recipe of closed) {
      if (earnedWithoutBook.has(recipe.id)) {
        expect(recipe.unlockHint, recipe.id).toBeUndefined();
        continue;
      }
      const bookId = recipe.unlockHint?.book;
      if (bookId === undefined && FORMER_BENCH_RECIPES.includes(recipe.id.slice(7))) {
        expect(ways.get(recipe.id)?.some(way => ['quest', 'drawing', 'place', 'theft', 'skill', 'discovery'].includes(way)), recipe.id).toBe(true);
        continue;
      }
      expect(bookId, `${recipe.id} must declare unlockHint.book`).toBeDefined();
      const book = registry.items.get(bookId!);
      expect(book && book.retired !== true, `${recipe.id} book ${bookId} must be live`).toBe(true);
      const shortId = recipe.id.slice('recipe:'.length);
      expect(runtimeRecipeIdsUnlockedByBook(registry, bookId!.slice('item:'.length)), `${bookId} must teach ${recipe.id}`)
        .toContain(shortId);
      const sellers = soldByShopkeeper.get(bookId!) ?? [];
      if (bookId === 'item:marlow_book') {
        expect([...registry.quests.values()].some(quest => !quest.retired && quest.endings.some(end =>
          end.outcome === 'success' && end.reward?.items.some(item => item.item === bookId))), recipe.id).toBe(true);
        continue;
      }
      if (foundNotSold.has(recipe.id)) {
        expect(sellers, recipe.id).toEqual([]);
        expect(JSON.stringify([...registry.loots.values()]), `${bookId} must lie somewhere`).toContain(`"${bookId}"`);
        continue;
      }
      expect(sellers.length, `${recipe.id} book ${bookId} must be sold by a live shopkeeper`).toBeGreaterThan(0);

      const source = runtimeRecipeBookSource(registry, shortId);
      expect(source, recipe.id).not.toBeNull();
      expect(source!.bookName, recipe.id).toBe(book!.displayName);
      expect(source!.sellers.length, recipe.id).toBeGreaterThan(0);
      const requirement = recipeKnowledgeRequirementText(registry, shortId);
      expect(requirement, recipe.id).toContain(book!.displayName);
      expect(requirement, recipe.id).toContain(source!.sellers[0]!);
    }

    // Spot-check representative sets and sellers.
    expect(recipeKnowledgeRequirementText(registry, 'furniture_tower_arch_desk'))
      .toBe('Read Plans: The Tower Study (sold by Ada)');
    expect(recipeKnowledgeRequirementText(registry, 'furniture_rustic_apple_barrel'))
      .toBe('Read Barrel of Apples Plan (sold by Tavi)');
    expect(recipeKnowledgeRequirementText(registry, 'furniture_townhouse_piano'))
      .toBe('Read Upright Piano Plan (sold by Ada)');
    expect(recipeKnowledgeRequirementText(registry, 'weather_glass'))
      .toBe('Read Weather Glass Plan (sold by Ada, Road Pedlar, Travelling Cartographer)');
    expect(recipeKnowledgeRequirementText(registry, 'delver_memorial_planter'))
      .toBe('Learn this recipe first');
  });
});
