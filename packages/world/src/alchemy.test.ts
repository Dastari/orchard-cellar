import { describe, expect, it, vi } from 'vitest';
import { bootstrapContentRegistry, knownLore, parseAlchemyLore, type AlchemyTrack, type CarriedContainers, type ContentRegistry, type OwnAlchemy, type RecipeDefinition } from '@orchard/sim';

vi.mock('spacetimedb/server', async () => ({ ...await import('spacetimedb'), SenderError: Error }));
import { beginAtBench, fillVials, handAtBench, HEALING_HAND, knowsMixtures, studyAtBench, teachObservation, ownAlchemyRows, putAway, takeRepeated, teachMixtures, upsertAlchemyLore, type AlchemyBegin, type AlchemyDependencies } from './alchemy.js';
import type { WorldReducerContext } from './index.js';
import type { Identity } from 'spacetimedb';
import { alice, storageWorld } from './storage-world.fixture.js';

// Made-up lore: these plants do something else in the game.
const LORE = { traits: {
  'parsley:ground': { property: 'numbing', grain: { from: 200, to: 400 } }, 'parsley:heated': { property: 'warm', heat: { from: 150, to: 700 }, turns: 1 },
  'garlic:ground': { property: 'bright', grain: { from: 200, to: 400 } }, 'garlic:distilled': { property: 'cool', grain: { from: 200, to: 400 }, heart: { from: 300, to: 700 } },
}, mixtures: [
  { id: 'lab_one', pair: ['numbing', 'bright'], bases: ['water'], outputs: ['health_potion_minor', 'health_potion_standard', 'health_potion_greater'], fine: [{ itemKind: 'arcane_essence', quantity: 3 }], hand: 'healing', track: 'magic', experience: 8, first: true },
  { id: 'lab_two', pair: ['warm', 'cool'], bases: ['water'], outputs: ['compost'], hand: 'farmers', track: 'farming', experience: 6 },
], oilGoods: [], guilds: { farmers: 'guild:lab' } };
const registry = bootstrapContentRegistry();
const me = { toHexString: () => 'maker', isEqual: () => true } as unknown as Identity;
const FIRST: AlchemyBegin = { first: 'parsley', firstWay: 'ground', second: 'garlic', secondWay: 'ground', base: 'water', size: 0, again: false };

function bench(goods: readonly (readonly [string, number])[], lore: unknown = LORE) {
  const rows = { lore: null as { loreJson: string } | null, own: null as { deskJson: string; notesJson: string } | null }, credit = vi.fn<(ctx: WorldReducerContext, recipe: RecipeDefinition, quantity: number, track: AlchemyTrack) => void>();
  const world = { tick: 1_000n, near: true, level: 1, guild: false, bag: { hotbar: { id: 'hotbar', capacity: 1, slots: [null] }, backpack: { id: 'backpack', capacity: 12, slots: Array.from({ length: 12 }, (_, at) => goods[at] ? { itemKind: goods[at][0], quantity: goods[at][1] } : null) } } as CarriedContainers };
  const ctx = { sender: me, timestamp: { microsSinceUnixEpoch: 0n }, db: {
    blade_coating: { identity: { find: () => null } },
    alchemy_lore: { id: { find: () => rows.lore, update: (row: { loreJson: string }) => { rows.lore = row; } }, insert: (row: { loreJson: string }) => { rows.lore = row; } },
    player_alchemy: { identity: { find: () => rows.own, update: (row: typeof rows.own) => { rows.own = row; } }, insert: (row: typeof rows.own) => { rows.own = row; } },
    player_guild: { id: { find: () => world.guild ? { state: 'member' } : null } },
  } } as unknown as WorldReducerContext;
  const deps: AlchemyDependencies = { now: () => world.tick, registry: (): ContentRegistry => registry, benchNear: () => world.near, level: () => world.level, credit, carried: () => ({ carried: world.bag, keep: (left) => { world.bag = left; } }) };
  if (lore !== null) upsertAlchemyLore(ctx, registry, me, JSON.stringify(lore));
  const count = (itemKind: string) => [...world.bag.hotbar.slots, ...world.bag.backpack.slots].reduce((total, stack) => total + (stack?.itemKind === itemKind ? stack.quantity : 0), 0);
  const seen = () => JSON.parse(ownAlchemyRows(ctx.db, me)[0]!.alchemyJson) as OwnAlchemy;
  const does = (act: string, times = 1, at = 0) => { for (let k = 0; k < times; k++) { world.tick += 6n; handAtBench(deps, ctx, act, at); } };
  /** Both goods ground with so many strokes, settled and mixed. */
  const grindAll = (strokes: number) => { does('stroke', strokes); does('ground'); does('stroke', strokes); does('ground'); world.tick += 4_000n; does('draw'); does('pour', 6); fillVials(deps, ctx); };
  return { ctx, deps, world, rows, credit, count, seen, does, grindAll, begin: (more: Partial<AlchemyBegin> = {}) => beginAtBench(deps, ctx, { ...FIRST, ...more }) };
}
const RICH = [['parsley', 90], ['garlic', 90], ['water', 9], ['glass_tube', 30], ['arcane_essence', 4]] as const;

describe('the Alchemy Bench on the server', () => {
  it('keeps the grid and the bench separate for the same character and the same two goods', () => {
    const grid = storageWorld(), lab = bench([]);
    const ctx = { ...lab.ctx, sender: alice, senderAuth: { jwt: null }, db: { ...lab.ctx.db, ...grid.db } } as unknown as WorldReducerContext;
    const deps = { ...lab.deps, carried: grid.api['goodsForBench'] as AlchemyDependencies['carried'] };
    const notebook = () => ownAlchemyRows(ctx.db, ctx.sender)[0]!.alchemyJson;
    const attempt = () => grid.api['tryGoods']!(ctx);
    RICH.forEach(([itemKind, quantity], index) => grid.give(alice, 'hotbar', index, { itemKind, quantity }));
    grid.give(alice, 'crafting', 0, { itemKind: FIRST.first });
    grid.give(alice, 'crafting', 1, { itemKind: FIRST.second });

    // A known mixture is no answer to a grid try. The grid pause cannot block the bench.
    const before = notebook();
    attempt();
    expect(grid.db.untold_try.all()).toHaveLength(1);
    expect(grid.db.inventory_cursor.all()).toEqual([]);
    expect(notebook()).toBe(before);
    beginAtBench(deps, ctx, FIRST);
    const work = notebook();
    expect(work).not.toBe(before);
    expect(grid.db.player_known_recipe.all()).toEqual([]);

    // The same pair now also makes an invented grid item. The batch must survive the try.
    grid.bench.editor = true;
    grid.call(alice, 'setUntoldRecipes', { recipes: JSON.stringify([{ id: 'recipe:lab_grid', kind: 'recipe', schemaVersion: 1,
      recipeKind: 'shaped', pattern: [['item:parsley', 'item:garlic']], output: { item: 'item:torch', count: 1 } }]) });
    grid.bench.editor = false;
    grid.db.world_clock.id.update({ id: 0, authorityTick: grid.db.untold_try.all()[0]!['nextTick'] });
    attempt();
    expect(grid.db.inventory_cursor.all()).toMatchObject([{ itemKind: 'torch' }]);
    expect(grid.db.player_known_recipe.all()).toMatchObject([{ recipeId: 'lab_grid', sourceKind: 'try' }]);
    expect(notebook()).toBe(work);
    expect(lab.credit).not.toHaveBeenCalled();
    const act = (name: string) => { lab.world.tick += 6n; handAtBench(deps, ctx, name, 0); };
    for (let herb = 0; herb < 2; herb++) { act('stroke'); act('stroke'); act('stroke'); act('ground'); }
    lab.world.tick += 4_000n;
    act('draw');
    for (let pour = 0; pour < 6; pour++) act('pour');
    fillVials(deps, ctx);
    expect(grid.count()['health_potion_minor']).toBe(4);
    expect(grid.db.inventory_cursor.all()).toMatchObject([{ itemKind: 'torch' }]);
    expect(grid.db.player_known_recipe.all()).toMatchObject([{ recipeId: 'lab_grid', sourceKind: 'try' }]);
    expect(lab.credit).toHaveBeenCalledOnce();
  });
  it('distinguishes laying out goods from starting to grind them', () => {
    const { begin, deps, ctx, count, does } = bench(RICH);
    begin(); does('stroke'); putAway(deps, ctx);
    expect(count('water')).toBe(8);
    expect(count('parsley')).toBeLessThan(90);
  });
  it('takes the goods, fills the vials and counts for the skill the mixture is for', () => {
    const { begin, grindAll, count, credit, seen } = bench(RICH), before = count('parsley'); begin(); expect(count('parsley')).toBeLessThan(before); expect(count('water')).toBe(8); expect(count('glass_tube')).toBe(30);
    grindAll(3); expect([count('health_potion_minor'), count('glass_tube')]).toEqual([4, 26]);
    expect(credit).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ experience: 8, output: { itemKind: 'health_potion_minor', quantity: 4 } }), 4, 'magic');
    expect(seen().known.mixtures[0]).toMatchObject({ id: 'lab_one', clean: true }); expect(Object.keys(seen().known.traits).sort()).toEqual(['garlic:ground', 'parsley:ground']);
  });
  it('sends nobody what they have not found out', () => {
    const { seen, begin, ctx, rows } = bench(RICH); expect(seen().known).toMatchObject({ traits: {}, mixtures: [{ id: 'lab_one' }] }); begin();
    const sent = ownAlchemyRows(ctx.db, me)[0]!.alchemyJson; for (const secret of ['lab_two', 'numbing:', 'grain":{', 'guild:lab', 'farmers', 'compost']) expect(sent).not.toContain(secret);
    expect(rows.lore!.loreJson).toContain('lab_two'); expect(knownLore({ ...JSON.parse('{"mixtures":[],"clean":[],"barren":[],"stirs":[]}'), traits: [], healed: 0 }, parseAlchemyLore(LORE)).oilGoods).toEqual([]);
  });
  it('keeps a settling jar and discoveries private across a shared bench and a return visit', () => {
    const a = bench(RICH), b = bench(RICH);
    const guest = { toHexString: () => 'visitor' } as unknown as Identity;
    const records = new Map<Identity, { identity: Identity; deskJson: string; notesJson: string }>();
    const save = (row: NonNullable<ReturnType<typeof records.get>>) => records.set(row.identity, row);
    const db = { ...a.ctx.db, player_alchemy: { identity: { find: (identity: Identity) => records.get(identity) ?? null, update: save }, insert: save } };
    const first = { ...a.ctx, db } as unknown as WorldReducerContext;
    const other = { ...b.ctx, db, sender: guest } as unknown as WorldReducerContext;
    const inspect = (ctx: WorldReducerContext) => JSON.parse(ownAlchemyRows(ctx.db, ctx.sender)[0]!.alchemyJson) as OwnAlchemy;
    beginAtBench(a.deps, first, FIRST);
    beginAtBench(b.deps, other, { ...FIRST, secondWay: 'distilled' });
    for (const act of ['ground', 'ground']) handAtBench(a.deps, first, act, 0);
    expect(inspect(first).desk.jars).toHaveLength(1);
    expect(inspect(other).desk.jars).toHaveLength(0);
    expect(() => handAtBench(b.deps, other, 'draw', 0)).toThrow('nothing_at_the_bench');
    a.world.near = false;
    a.world.tick += 4_000n;
    expect(() => handAtBench(a.deps, first, 'draw', 0)).toThrow('station_required');
    a.world.near = true;
    const again = { ...first } as WorldReducerContext;
    handAtBench(a.deps, again, 'draw', 0); handAtBench(a.deps, again, 'pour', 0);
    fillVials(a.deps, again);
    expect(a.count('health_potion_minor')).toBe(3);
    expect(b.count('health_potion_minor')).toBe(0);
    expect(inspect(other).desk.work?.step).toBe('grind');
    expect(inspect(other).known.traits).toEqual({});
  });
  it('gives dregs for a pair that does nothing, and notes it', () => {
    const { begin, does, world, count, deps, ctx, credit, seen } = bench(RICH); begin({ secondWay: 'distilled' });
    does('stroke', 3); does('ground'); does('stroke', 3); does('ground'); does('light'); world.tick += 60n; does('tap'); world.tick += 60n; does('shut'); world.tick += 4_000n; does('draw'); does('pour', 6); fillVials(deps, ctx);
    expect([count('alchemy_dregs'), count('glass_tube')]).toEqual([1, 30]); expect(credit).not.toHaveBeenCalled(); expect(seen().known.barren).toHaveLength(1);
  });
  it('gives goods back that nothing was done with, and pours the rest away', () => {
    const { begin, deps, ctx, count, does } = bench(RICH); begin(); putAway(deps, ctx); expect([count('parsley'), count('garlic'), count('water')]).toEqual([90, 90, 9]);
    begin(); does('stroke', 3); does('ground'); does('stroke', 3); does('ground'); expect(() => { putAway(deps, ctx); }).toThrow('nothing_at_the_bench'); does('draw'); putAway(deps, ctx); expect(count('water')).toBe(8);
  });
  it('makes as last time only after a clean batch, and never the greatest', () => {
    const { begin, grindAll, world, deps, ctx, count, credit } = bench(RICH); expect(() => { begin({ again: true }); }).toThrow('alchemy_not_by_heart'); begin(); grindAll(3); credit.mockClear();
    world.level = 15; expect(() => { begin({ again: true, size: 2 }); }).toThrow('alchemy_only_by_hand'); begin({ again: true }); expect(count('glass_tube')).toBeLessThan(26);
    expect(() => { begin(); }).toThrow('hands_are_full'); expect(() => { takeRepeated(deps, ctx); }).toThrow('hands_are_busy'); world.tick += 300n; takeRepeated(deps, ctx); expect(count('health_potion_minor')).toBeGreaterThan(4); expect(credit).toHaveBeenCalledOnce();
  });
  it('asks for a level for the stronger ones and says nothing about pairs one does not know', () => {
    const { begin, world, count } = bench(RICH); expect(() => { begin({ size: 1 }); }).toThrow('skill_level_required'); world.level = 15; begin({ size: 2 }); expect(count('arcane_essence')).toBe(1);
    const other = bench(RICH); other.world.level = 15; const hidden = () => { other.begin({ size: 1, firstWay: 'heated', secondWay: 'distilled' }); }, nothing = () => { other.begin({ size: 1, secondWay: 'distilled' }); };
    expect(hidden).toThrow('alchemy_size_unknown'); expect(nothing).toThrow('alchemy_size_unknown');
  });
  it('forgives one slip to practised hands', () => {
    const { begin, grindAll, count, rows, seen } = bench(RICH), slip = () => { const before = count('health_potion_standard') + count('health_potion_minor'); begin(); grindAll(8); return count('health_potion_minor') - before; };
    const plain = slip(); rows.own = { ...rows.own!, notesJson: JSON.stringify({ ...JSON.parse(rows.own!.notesJson) as object, healed: HEALING_HAND }) }; expect(seen().forgiven).toEqual(['healing']); expect(slip()).toBeGreaterThanOrEqual(plain);
  });
  it('learns from a leaflet what it names and nothing more', () => {
    const { ctx, seen, begin } = bench(RICH), known = () => seen().known.mixtures.map(({ id }) => id); expect(known()).toEqual(['lab_one']); expect(knowsMixtures(ctx.db, me, ['mixture:lab_two'])).toBe(false);
    begin(); expect(teachMixtures(ctx, me, ['mixture:lab_two', 'mixture:lab_two'])).toBe(1); expect(known()).toEqual(['lab_one', 'lab_two']); expect(seen().desk.work).not.toBeNull(); expect(seen().known.traits).toEqual({});
    expect(teachMixtures(ctx, me, ['mixture:lab_two'])).toBe(0); expect(knowsMixtures(ctx.db, me, ['mixture:lab_two'])).toBe(true);
  });
  it('needs a bench, a lore and its glass', () => {
    const { begin, world, does, deps, ctx } = bench([['parsley', 90], ['garlic', 90], ['water', 9]]); world.near = false; expect(() => { begin(); }).toThrow('station_required'); world.near = true; begin();
    does('stroke', 3); does('ground'); does('stroke', 3); does('ground'); world.tick += 4_000n; does('draw'); does('pour', 6); expect(() => { fillVials(deps, ctx); }).toThrow('alchemy_glass_missing');
    const bare = bench(RICH, null); expect(() => { bare.begin(); }).toThrow('alchemy_not_ready'); expect(ownAlchemyRows(bare.ctx.db, me)).toEqual([]);
  });
  it('keeps tasting, reading, listening and taking apart in the same private notebook', () => {
    const { begin, ctx, deps, count, world, seen } = bench([...RICH, ['herbal', 1], ['compost', 2]]);
    begin();
    const study = (kind: string) => studyAtBench(deps, ctx, kind);
    const before = count('parsley');
    study('parsley');
    expect(count('parsley')).toBe(before - 1);
    expect(Object.keys(seen().known.traits)).toEqual(['parsley:ground']);
    expect(() => study('garlic')).toThrow('alchemy_numb');
    world.tick += 100n;
    expect(() => study('parsley')).toThrow('alchemy_already_studied');
    expect(count('parsley')).toBe(before - 1);
    teachObservation(ctx, me);
    expect(Object.keys(seen().known.traits)).toHaveLength(2);
    expect(seen().known.herbalComplete).toBeUndefined();
    study('herbal');
    expect(seen().known.herbalComplete).toBe(true);
    expect(count('herbal')).toBe(0);
    expect(Object.keys(seen().known.traits)).toHaveLength(4);
    study('compost');
    expect(seen().known.mixtures.map(({ id }) => id)).toEqual(['lab_one', 'lab_two']);
    expect(() => study('compost')).toThrow('mixture_known');
    expect(count('compost')).toBe(1);
    expect(seen().desk.work).not.toBeNull();
    world.near = false;
    expect(() => study('garlic')).toThrow('station_required');
  });
  it('refuses a lore with goods that do not exist', () => { expect(() => bench(RICH, { ...LORE, mixtures: [{ ...LORE.mixtures[1], outputs: ['no_such_thing'] }] })).toThrow('no such item: no_such_thing'); });
});
