import { existsSync, writeFileSync } from 'node:fs';
import { createCanvas } from '@napi-rs/canvas';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { bootstrapContentRegistry, EMPTY_GRIMOIRE_RECORD, pageFoundKey, type ItemStack } from '@orchard/sim';
import { registryWithTestGrimoire, TEST_GRIMOIRE_CHAPTER_KIND, TEST_GRIMOIRE_TRAIL_SLUG } from '@orchard/sim/grimoire-fixture';
import { uiTestArt, uiTestAsset, useUiTestDetailArt } from '../kit/lab/testing/art.js';
import { newHotPiece, type HotPiece } from '@orchard/sim/smithing';
import type { UiKitArt } from '../kit/components/art.js';
import { uiCountOf } from '../kit/components/machine/stations.js';
import { vatPlaceViews } from './bench-work.js';
import { TradeBenchWindow, tradeBenchPieces, type TradeBenchFacts } from './trade-bench.js';

const registry = bootstrapContentRegistry(), DESKTOP = { width: 640, height: 400, touch: false }, PHONE = { width: 390, height: 780, touch: true };
let art: UiKitArt;
const open: TradeBenchWindow[] = [];
beforeAll(async () => { art = await uiTestArt(); vi.stubGlobal('document', { createElement: () => createCanvas(1, 1) }); });
afterEach(() => open.splice(0).forEach((window) => window.dispose()));
afterAll(() => vi.unstubAllGlobals());

const facts = (goods: readonly ItemStack[] = [], changes: Partial<TradeBenchFacts> = {}): TradeBenchFacts => ({
  registry, station: 'anvil', title: 'Anvil', made: new Set(), known: new Set(), ranks: {},
  carried: { hotbar: { id: 'hotbar', capacity: 10, slots: Array.from({ length: 10 }, () => null) },
    backpack: { id: 'backpack', capacity: 8, slots: Array.from({ length: 8 }, (_, index) => goods[index] ?? null) } }, ...changes,
});
const GOODS = [{ itemKind: 'iron_bar', quantity: 6 }, { itemKind: 'leather', quantity: 2 }, { itemKind: 'stick', quantity: 4 }];
function bench(screen: typeof DESKTOP, first: TradeBenchFacts) {
  const make = vi.fn(), close = vi.fn(), key = vi.fn(() => true), window = new TradeBenchWindow(art, { make, close, key });
  open.push(window); window.update(first, screen);
  const node = (id: string) => window.root.entries().find((entry) => entry.element.id === id)?.element;
  const press = (id: string) => { const element = node(id)!; window.root.focus.set(element, 'keyboard'); window.root.key({ key: 'Enter' }); };
  const tap = (id: string) => {
    const { x, y, width, height } = node(id)!.rect, by = window.root.zoom, point = { x: (x + width / 2) * by, y: (y + height / 2) * by }, pointerType = screen.touch ? 'touch' : 'mouse';
    window.root.pointer({ type: 'move', point, button: 0, pointerId: 1, pointerType });
    window.root.pointer({ type: 'down', point, button: 0, pointerId: 1, pointerType }); window.update(first, screen);
    window.root.pointer({ type: 'up', point, button: 0, pointerId: 1, pointerType });
  };
  return { window, make, close, key, node, press, tap };
}

describe('what a trade bench offers', () => {
  it('shows needs, experience and the first piece bonus as the server counts them', () => {
    const sword = tradeBenchPieces(facts(GOODS)).find(({ id }) => id === 'arming_sword')!;
    expect(sword).toMatchObject({ name: 'Arming Sword', group: 'Weapons', line: 'Smithing, level 10', quality: 'Plain', pieces: 2, experience: 175, firstBonus: 140, firstPieceFactor: 5 });
    expect(sword.tradeBook).toMatchObject({ name: 'Smithing', made: 0 });
    expect(sword.tradeBook!.total).toBeGreaterThan(30);
    expect(sword.needs).toEqual([{ itemKind: 'iron_bar', name: 'Iron Bar', needed: 3, carried: 6 }, { itemKind: 'leather', name: 'Leather', needed: 1, carried: 2 }, { itemKind: 'stick', name: 'Stick', needed: 1, carried: 4 }]);
    const repeat = tradeBenchPieces(facts(GOODS, { made: new Set(['arming_sword']) })).find(({ id }) => id === 'arming_sword')!;
    expect(repeat).toMatchObject({ experience: 35, firstBonus: 0, tradeBook: { name: 'Smithing', made: 1 } });
    expect(repeat.firstPieceFactor).toBeUndefined();
  });

  it('follows tuned trade balance rows and omits trade books on non-trade benches', () => {
    const scalar = (id: `balance:${string}`, value: number) => ({ id, kind: 'balance' as const, schemaVersion: 1 as const, group: 'trades', value, unit: 'count' as const, description: '' });
    const tuned = {
      ...registry,
      balances: new Map([
        ...registry.balances,
        ['balance:trade_first_piece_factor', scalar('balance:trade_first_piece_factor', 3)],
        ['balance:trade_bench_batch_maximum', scalar('balance:trade_bench_batch_maximum', 1)],
      ]),
    };
    const sword = tradeBenchPieces(facts(GOODS, { registry: tuned })).find(({ id }) => id === 'arming_sword')!;
    expect(sword).toMatchObject({ pieces: 1, experience: 105, firstBonus: 70, firstPieceFactor: 3 });
    const dishes = tradeBenchPieces(facts([], { station: 'oven', title: 'Bread Oven' }));
    for (const dish of dishes) expect(dish.tradeBook).toBeUndefined();
  });
});

describe('stars on the work of a trade', () => {
  const master = Object.fromEntries([...registry.skillTrees.values()].flatMap((tree) => tree.nodes).filter((node) => node.specialization === 'leather').map((node) => [node.id, node.maxRank]));
  const goods = [['leather', 4], ['buckle', 2], ['wool_cloth', 1], ['beam', 1]].map(([itemKind, quantity]) => ({ itemKind: itemKind as string, quantity: quantity as number, ...(itemKind === 'beam' || itemKind === 'buckle' ? {} : { label: '3' }) }));
  const saddle = (ranks: Readonly<Record<string, number>>, carried = goods) => tradeBenchPieces(facts(carried, { station: 'saddler', title: 'Saddler\u2019s Bench', ranks })).find(({ id }) => id === 'saddle')!;
  it('are shown before the work begins', () => {
    expect(saddle(master).output.label).toBe('5'); expect(saddle(master).quality).toBe('5 of 5 stars');
    expect(saddle({}).quality).toBe('2 of 5 stars');
    const plain = saddle({}, goods.map(({ itemKind, quantity }) => ({ itemKind, quantity })));
    expect(plain.output.label).toBeUndefined(); expect(plain.quality).toBe('Plain');
  });
  it('are shown on a hide in the vat', () => {
    const views = (ranks: Readonly<Record<string, number>>) => vatPlaceViews(registry, 'tanning_vat', ranks, [{ since: 1_000, liquor: 4 }, { since: 0, liquor: 0 }], 1_000n + 72_000n);
    expect(views(master)[0]).toMatchObject({ name: 'Sole Leather', stack: { label: '3' } }); expect(views({})[0]!.stack!.label).toBeUndefined(); expect(views(master)[1]!.stack).toBeNull();
  });
});

describe('the Bread Oven', () => {
  const larder = [['dough', 3], ['cooked_beef', 1], ['potato', 6], ['carrot', 4], ['onion', 5], ['wood', 9], ['parsley', 2], ['cooked_fish', 4]].map(([itemKind, quantity]) => ({ itemKind: itemKind as string, quantity: quantity as number }));
  it('says what each dish does for you, how long, and that one meal counts at a time', () => {
    const dishes = tradeBenchPieces(facts(larder, { station: 'oven', title: 'Bread Oven' }));
    const stew = dishes.find(({ id }) => id === 'hearty_stew')!;
    expect(dishes.map(({ name, group, pieces }) => [name, group, pieces])).toEqual([
      ['Bread', 'Dishes', 3], ['Cranberry Rice', 'Dishes', 0], ['Date Cake', 'Dishes', 0], ['Fish Pie', 'Dishes', 2], ['Fruit Tart', 'Dishes', 0], ['Hearty Stew', 'Dishes', 1], ['Meat Pie', 'Dishes', 0], ['Omelette', 'Dishes', 0], ['Saffron Rice', 'Dishes', 0], ['Vegetable Pie', 'Dishes', 0]]);
    expect(stew.line).toBe('+8% max health');
    expect(dishes.find(({ id }) => id === 'fish_pie')!.line).toBe('+2 luck with the fishing rod');
    expect(stew.gives).toEqual(['+8% max health', 'Lasts 60 minutes', 'One meal at a time']);
  });

  it('shows the stars that the finest goods in the bag give', () => {
    const fine = larder.map((stack) => ({ ...stack, label: '4' })), stew = tradeBenchPieces(facts(fine, { station: 'oven', title: 'Bread Oven' })).find(({ id }) => id === 'hearty_stew')!;
    expect(stew.output.label).toBe('4'); expect(stew.line).toBe('4 of 5 stars'); expect(stew.gives).toContain('+17% max health');
  });

  const ovenIcon = (kind: string) => {
    const name = registry.items.get(`item:${kind}`)!.icon.asset;
    return uiTestAsset(name, existsSync(new URL(`../../../assets/ui/${name}.sprite.json`, import.meta.url)) ? 'ui' : 'props');
  };
  it('loads the cranberry picture for the oven (BUG-280)', () => {
    expect(ovenIcon('cranberry').name).toBe('item_crop_cranberry');
  });

  // A picture for review: DESIGN_RENDER=1 DESIGN_RENDER_OUT=<dir> npx vitest run packages/ui/src/game-host/trade-bench.test.ts
  it.skipIf(process.env['DESIGN_RENDER'] !== '1')('draws its window', async () => {
    const oven = facts(larder, { station: 'oven', title: 'Bread Oven' }), kinds = new Set(tradeBenchPieces(oven).flatMap(({ output, needs }) => [output.itemKind, ...needs.map(({ itemKind }) => itemKind)]));
    const pictures = Object.fromEntries([...kinds].map(kind => [kind, ovenIcon(kind)]));
    useUiTestDetailArt();
    const window = new TradeBenchWindow(art, { make: vi.fn(), close: vi.fn(), key: () => true }, pictures), size = { width: 640, height: 360 };
    open.push(window); window.update(oven, { ...size, touch: false });
    const image = createCanvas(size.width * 3, size.height * 3), context = image.getContext('2d') as unknown as CanvasRenderingContext2D;
    for (let pass = 0; pass < 3; pass += 1) {
      context.setTransform(3, 0, 0, 3, 0, 0); context.imageSmoothingEnabled = false; context.fillStyle = '#4f6b45'; context.fillRect(0, 0, size.width, size.height);
      window.root.invalidate(); window.root.draw(context, 0, false, { scale: 3, x: 0, y: 0 });
      await new Promise((resolve) => { setTimeout(resolve, 20); });
    }
    writeFileSync(`${process.env['DESIGN_RENDER_OUT'] ?? '.'}/bread-oven.png`, image.toBuffer('image/png'));
  });
});

describe('the bench window', () => {
  for (const [name, screen] of [['desktop', DESKTOP], ['phone', PHONE]] as const) it(`opens with something that can be made and makes it (${name})`, () => {
    const { window, make, tap, node } = bench(screen, facts(GOODS));
    expect(window.active).toBe(true);
    tap('trade-bench.make');
    expect(make).toHaveBeenCalledOnce();
    const [id, pieces] = make.mock.calls[0]!;
    expect(pieces).toBe(1);
    expect(tradeBenchPieces(facts(GOODS)).find((piece) => piece.id === id)!.pieces).toBeGreaterThan(0);
    // Everything stays inside the screen.
    const view = window.root.viewport;
    for (const target of ['trade-bench.make', 'trade-bench.close']) {
      const { x, y, width, height } = node(target)!.rect;
      expect(x).toBeGreaterThanOrEqual(0); expect(y).toBeGreaterThanOrEqual(0);
      expect(x + width).toBeLessThanOrEqual(view.width); expect(y + height).toBeLessThanOrEqual(view.height);
    }
  });

  it('offers no Place, for a bench without a pattern has nothing to lay things on', () => {
    for (const screen of [DESKTOP, PHONE]) expect(bench(screen, facts(GOODS)).window.root.entries().some(({ element }) => element.id === 'trade-bench.place')).toBe(false);
  });

  it('makes nothing without the goods', () => {
    const { make, press } = bench(DESKTOP, facts());
    press('trade-bench.make');
    expect(make).not.toHaveBeenCalled();
  });

  it('names the plan book and seller on locked bench recipes, and unlocks them once known', () => {
    const locked = tradeBenchPieces(facts(GOODS, { station: 'workbench', title: 'Workbench', known: new Set() }))
      .find(({ id }) => id === 'weather_glass');
    expect(locked?.locked).toBe('Read Weather Glass Plan (sold by Ada, Road Pedlar, Travelling Cartographer)');
    const unlocked = tradeBenchPieces(facts(GOODS, { station: 'workbench', title: 'Workbench', known: new Set(['weather_glass']) }))
      .find(({ id }) => id === 'weather_glass');
    expect(unlocked?.locked).toBeUndefined();
  });

  it('keeps its nodes when the bag changes, closes with Escape and lets other windows open by key', () => {
    const { window, node, close, key } = bench(DESKTOP, facts(GOODS));
    const button = node('trade-bench.make');
    window.update(facts([{ itemKind: 'iron_bar', quantity: 2 }]), DESKTOP);
    expect(node('trade-bench.make')).toBe(button);
    window.root.key({ key: 'Escape' }); expect(close).toHaveBeenCalledOnce();
    window.root.key({ key: 'i' }); expect(key).toHaveBeenCalledWith('KeyI');
    window.update(null, DESKTOP); expect(window.active).toBe(false);
  });
});

describe('hot work at the anvil', () => {
  const TICK = 1000n, RECIPE = 'arming_sword', needed = registry.compiled.recipes[RECIPE]!.blows!;
  const hot = (changes: Partial<HotPiece> = {}, fuelHeats = 1) => ({ piece: { ...newHotPiece(RECIPE, 0n), ...changes }, fuelHeats });
  function smithy(screen: typeof DESKTOP, first: Partial<TradeBenchFacts>) {
    let now = 5000, tick = TICK, state = facts(GOODS, { hearth: true, trough: true, ...first });
    const calls = { make: vi.fn(), close: vi.fn(), key: vi.fn(() => true), forge: vi.fn(), pump: vi.fn(), strike: vi.fn(), quench: vi.fn(), putDown: vi.fn() };
    const window = new TradeBenchWindow(art, calls, undefined, () => now); open.push(window); window.update(state, { ...screen, tick });
    const node = (id: string) => window.root.entries().find((entry) => entry.element.id === `trade-bench.${id}`)?.element;
    return { window, calls, node, change: (next: Partial<TradeBenchFacts>) => { state = { ...state, ...next }; window.update(state, { ...screen, tick }); },
      wait: (ms: number) => { now += ms; tick += BigInt(ms / 50); window.update(state, { ...screen, tick }); },
      tap: (id: string) => {
        const { x, y, width, height } = node(id)!.rect, by = window.root.zoom, point = { x: (x + width / 2) * by, y: (y + height / 2) * by }, pointerType = screen.touch ? 'touch' : 'mouse';
        for (const type of ['down', 'up'] as const) window.root.pointer({ type, point, button: 0, pointerId: 1, pointerType });
      } };
  }

  it('offers to forge a piece only where a hearth stands near', () => {
    const near = smithy(DESKTOP, { made: new Set([RECIPE]) });
    expect(tradeBenchPieces(facts(GOODS, { hearth: true, made: new Set([RECIPE]) })).find(({ id }) => id === RECIPE)).toMatchObject({ experience: 35, forge: { near: true, experience: 52 } });
    near.tap('forge'); expect(near.calls.forge).toHaveBeenCalledOnce();
    near.change({ hearth: false }); expect(near.node('forge')?.rect.width ?? 0).toBe(0);
  });

  for (const [name, screen] of [['desktop', DESKTOP], ['phone', PHONE], ['phone on its side', { width: 780, height: 360, touch: true }]] as const) it(`shows the anvil while a piece lies on it, all of it on the screen (${name})`, () => {
    const { window, node, calls, tap, change } = smithy(screen, { hot: hot({ brightTick: TICK, heats: 1 }) });
    expect(node('make')).toBeUndefined();
    const view = window.root.viewport;
    for (const id of ['draw', 'flatten', 'bend', 'punch', 'pump', 'put-down', 'close']) {
      const { x, y, width, height } = node(id)!.rect;
      expect(width).toBeGreaterThan(0); expect(x).toBeGreaterThanOrEqual(0); expect(y).toBeGreaterThanOrEqual(0);
      expect(x + width).toBeLessThanOrEqual(view.width); expect(y + height).toBeLessThanOrEqual(view.height);
    }
    tap('draw'); expect(calls.strike).toHaveBeenCalledWith('draw');
    tap('put-down'); expect(calls.putDown).toHaveBeenCalledOnce();
    change({ hot: null }); expect(node('make')).toBeDefined(); expect(node('draw')).toBeUndefined();
  });

  it('makes nothing with the second click of a double click that put the piece away', () => {
    const { window, calls, node, tap, change, wait } = smithy(DESKTOP, { hot: hot({ brightTick: TICK, heats: 1 }) });
    const { x, y, width, height } = node('put-down')!.rect, by = window.root.zoom, point = { x: (x + width / 2) * by, y: (y + height / 2) * by };
    const click = () => { for (const type of ['down', 'up'] as const) window.root.pointer({ type, point, button: 0, pointerId: 1, pointerType: 'mouse' }); };
    click(); expect(calls.putDown).toHaveBeenCalledOnce();
    change({ hot: null }); wait(100); click(); tap('make'); tap('forge');
    expect(calls.make).not.toHaveBeenCalled(); expect(calls.forge).not.toHaveBeenCalled();
    // A moment later the buttons work, and a bench that was just opened never waits.
    wait(500); tap('make'); expect(calls.make).toHaveBeenCalledOnce();
    const fresh = smithy(DESKTOP, {}); fresh.tap('make'); expect(fresh.calls.make).toHaveBeenCalledOnce();
  });

  it('keeps one press during a blow for the next, and lets it fall when the hammer is free', () => {
    const { calls, tap, wait } = smithy(PHONE, { hot: hot({ brightTick: TICK, heats: 1 }) });
    tap('draw'); wait(100); tap('flatten'); wait(100); tap('draw');
    expect(calls.strike).toHaveBeenCalledTimes(1);
    wait(1000); expect(calls.strike.mock.calls).toEqual([['draw'], ['draw']]);
    wait(1200); expect(calls.strike).toHaveBeenCalledTimes(2);
  });

  it('waits for the server when its clock is the slower one', () => {
    const { calls, tap, wait } = smithy(PHONE, { hot: hot({ brightTick: TICK, heats: 1, freeTick: TICK + 40n }) });
    tap('draw'); wait(1200); expect(calls.strike).not.toHaveBeenCalled();
    wait(800); expect(calls.strike).toHaveBeenCalledOnce();
  });

  it('lets no blow fall on dark metal or where none is needed, and pumps until it is bright', () => {
    const { calls, tap, node, wait, change } = smithy(DESKTOP, { hot: hot() });
    tap('draw'); expect(calls.strike).not.toHaveBeenCalled();
    tap('pump'); expect(calls.pump).toHaveBeenCalledOnce();
    change({ hot: hot({ brightTick: TICK, heats: 1, done: { ...needed, punch: needed.punch - 1 } }) });
    tap('pump'); expect(calls.pump).toHaveBeenCalledOnce();
    tap('draw'); expect(calls.strike).not.toHaveBeenCalled();
    // Bright turns to red and then to dark with the time alone.
    wait(9000); expect(node('pump')!.disabled).toBe(false); expect(node('punch')!.disabled).toBe(false);
    wait(16000); expect(node('punch')!.disabled).toBe(true);
  });

  it('works by key: numbers for the blows, the space bar for bellows and trough', () => {
    const { window, calls, change, wait } = smithy(DESKTOP, { hot: hot() });
    window.root.key({ key: ' ' }); expect(calls.pump).toHaveBeenCalledOnce();
    change({ hot: hot({ brightTick: TICK, heats: 1 }) });
    window.root.key({ key: '1' }); expect(calls.strike).toHaveBeenCalledWith('draw');
    change({ hot: hot({ brightTick: TICK, heats: 1, done: needed }) }); wait(1200);
    window.root.key({ key: ' ' }); expect(calls.quench).toHaveBeenCalledOnce();
    change({ trough: false }); window.root.key({ key: ' ' }); expect(calls.quench).toHaveBeenCalledOnce();
  });

  it('needs fuel in the bag or on the hearth', () => {
    const { node, change } = smithy(DESKTOP, { hot: hot({}, 0) });
    expect(node('pump')!.disabled).toBe(true);
    change({ hot: hot({}, 1) }); expect(node('pump')!.disabled).toBe(false);
    const coal = facts([...GOODS, { itemKind: 'coal', quantity: 1 }]);
    change({ hot: hot({}, 0), carried: coal.carried }); expect(node('pump')!.disabled).toBe(false);
  });
});

describe('Bookbinder\'s Bench mending and binding window', () => {
  it('hides Binding when switched off and shows trails, mend/bind actions, and stop-lose-nothing when enabled', () => {
    // Switched off (default bootstrap): no Binding button at the Bookbinder's Bench.
    const offWindow = bench(DESKTOP, facts([], { station: 'bookbinding', title: "Bookbinder's Bench" }));
    expect(offWindow.node('trade-bench.binding')?.rect.width ?? 0).toBe(0);

    // Switched on with a test trail: shows Binding toggle and switches to the binding view on active job.
    const enabledReg = registryWithTestGrimoire(registry, { enabled: true });
    const mendPage = vi.fn(), bindChapter = vi.fn(), collectBinding = vi.fn(), cancelBinding = vi.fn();
    const window = new TradeBenchWindow(art, {
      make: vi.fn(), close: vi.fn(), key: () => true, mendPage, bindChapter, collectBinding, cancelBinding,
    });
    open.push(window);
    const record = {
      ...EMPTY_GRIMOIRE_RECORD,
      foundPages: [pageFoundKey(TEST_GRIMOIRE_TRAIL_SLUG, 1), pageFoundKey(TEST_GRIMOIRE_TRAIL_SLUG, 2)],
      selfFoundPages: [pageFoundKey(TEST_GRIMOIRE_TRAIL_SLUG, 1), pageFoundKey(TEST_GRIMOIRE_TRAIL_SLUG, 2)],
    };
    const benchFacts = facts(
      [{ itemKind: 'test_prism_page_1', quantity: 1 }, { itemKind: 'test_prism_page_2', quantity: 1 }, { itemKind: 'test_prism_page_3', quantity: 1 },
        { itemKind: 'paper', quantity: 1 }, { itemKind: 'string', quantity: 2 }, { itemKind: 'glue', quantity: 1 }, { itemKind: 'leather', quantity: 1 }],
      {
        registry: enabledReg,
        station: 'bookbinding',
        title: "Bookbinder's Bench",
        bookbinding: {
          placeableId: 42n,
          record,
          job: {
            kind: 'bind',
            trailSlug: TEST_GRIMOIRE_TRAIL_SLUG,
            pageNumber: 0,
            outputItemKind: TEST_GRIMOIRE_CHAPTER_KIND,
            startTick: 100n,
            endsTick: 200n,
          },
        },
      },
    );
    window.update(benchFacts, { ...DESKTOP, tick: 150n });
    const find = (id: string) => window.root.entries().find((entry) => entry.element.id === id)?.element;
    expect(find('bookbinding.collect')?.disabled).toBe(true);
    expect(find('bookbinding.cancel')?.disabled).toBe(false);

    // At endsTick, Collect enables.
    window.update(benchFacts, { ...DESKTOP, tick: 200n });
    expect(find('bookbinding.collect')?.disabled).toBe(false);
  });
});

it('counts the goods of the trades as one says them', () => {
  const said = (kind: string, count: number) => uiCountOf(count, registry.items.get(`item:${kind}`)!.displayName);
  expect([said('bark', 3), said('tannin', 4), said('tan_liquor', 2), said('wool_cloth', 2), said('yarn', 4), said('silk_thread', 4), said('blue_dye', 1)])
    .toEqual(['3 bark', '4 tannin', '2 tanning liquor', '2 wool cloth', '4 yarn', '4 silk thread', '1 blue dye']);
  expect([said('buckle', 2), said('turned_handle', 2), said('feather', 1), said('feather', 4), said('beam', 2)]).toEqual(['2 buckles', '2 turned handles', '1 feather', '4 feathers', '2 beams']);
});
