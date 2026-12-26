import { mkdirSync, writeFileSync } from 'node:fs';
import { createCanvas } from '@napi-rs/canvas';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { bootstrapContentRegistry, itemDefinition } from '@orchard/sim';
import type { ShopSaleState } from '@orchard/sim/shop-appetite';
import { planShopSale } from '@orchard/sim/shop-appetite';
import type { LoadedAsset } from './assets.js';
import { courseNote, goodsNote } from './equipment-description.js';
import type { UiKitArt } from './kit/components/art.js';
import { uiTestArt, uiTestAsset, useUiTestDetailArt } from './kit/lab/testing/art.js';
import { NpcInteractionUi, type NpcInteractionModel } from './npc-interaction-ui.js';
import type { OverworldUiItemArt } from './overworld-ui.js';
import { shopFullness } from './shop-fullness.js';

const registry = bootstrapContentRegistry(), HOUR = 3_600_000_000n;
const now = 1_000n * HOUR;
const fresh: ShopSaleState = { meters: [], spared: {}, vintageRank: 0, nowMicros: now };
let art: UiKitArt;
const itemArt: Record<string, LoadedAsset> = {};
const carried = [['select_cherry_wine', 10], ['fine_grape_wine', 24], ['peach_wine', 12], ['bottles', 6], ['apple', 60], ['wood', 40]] as const;
const larder = [['hearty_stew', 5], ['fine_cherry_wine', 3], ['fish_pie', 4], ['fruit_tart', 2], ['vegetable_pie', 3], ['bottles', 6]] as const;
const rows = (goods: readonly (readonly [string, number])[]) => goods.map(([itemKind, quantity], index) => ({ container: 'backpack' as const, index, itemKind, quantity }));
const inventory = carried.map(([itemKind, quantity], index) => ({ container: 'backpack' as const, index, itemKind, quantity }));

beforeAll(async () => {
  art = await uiTestArt();
  for (const [kind] of [...carried, ...larder, ['axe', 1] as const, ['cherry_wine', 1] as const, ['apple_wine', 1] as const, ['meat_pie', 1] as const]) {
    const name = registry.items.get(`item:${kind}`)?.icon.asset ?? itemDefinition(kind)!.iconKey;
    itemArt[kind] = uiTestAsset(name, name.startsWith('item_') || name.startsWith('prop_') ? 'props' : 'ui');
  }
  useUiTestDetailArt(); vi.stubGlobal('document', { createElement: () => createCanvas(1, 1) });
});
afterAll(() => vi.unstubAllGlobals());

function sellWindow(overrides: Partial<NpcInteractionModel> = {}) {
  const sell = vi.fn().mockResolvedValue(undefined);
  const model: NpcInteractionModel = { interactionSessionKey: 'player:1:true', width: 480, height: 270, npcId: 2n, dialogueId: 'tool_merchant',
    shopId: 'general_tools', nodeId: 'shop', balanceBronze: 100_000n, inventory, contentRegistry: registry, backpackSlotCapacity: 20, shopSale: fresh, ...overrides };
  const ui = new NpcInteractionUi(art, itemArt as OverworldUiItemArt, { chooseDialogueOption: vi.fn(), closeDialogue: vi.fn(), buy: vi.fn(), sell });
  ui.update(model); ui.focus();
  const press = (id: string) => {
    ui.root.arrange(); const element = ui.root.entries().find(entry => entry.element.id === id)?.element;
    expect(element, id).toBeDefined(); ui.root.focus.set(element!, 'keyboard'); ui.root.key({ key: 'Enter' }); ui.root.arrange();
  };
  press('merchant.sell');
  return { ui, model, press, pick: (index: number) => press(`merchant.backpack.slot.${index}`) };
}
/** Mara's Sell window at ten in the morning of a day on which she asks for Hearty Stew. */
const mara = { npcId: 4294966930n, dialogueId: 'willow_innkeeper', shopId: 'willow_innkeeper', inventory: rows(larder), shopSale: { ...fresh, nowMicros: 20_002n * 24n * HOUR + 10n * HOUR } };
const says = (ui: NpcInteractionUi, words: string) => ui.root.entries().some(({ element }) => element.style.display !== 'none'
  && (element.label.includes(words) || String(element.props['text'] ?? '').includes(words)));

describe('the Sell window when shops get full', () => {
  it('shows the total the world will pay and which goods pay less', () => {
    const { ui, pick } = sellWindow();
    for (const index of [0, 1]) pick(index);
    const prices = Object.fromEntries(['select_cherry_wine', 'fine_grape_wine'].map(kind => [kind, registry.items.get(`item:${kind}`)!.economy.sell]));
    const plan = planShopSale(registry, [['select_cherry_wine', 10], ['fine_grape_wine', 24]].map(([itemKind, quantity]) => (
      { itemKind: itemKind as string, quantity: quantity as number, unitPriceBronze: prices[itemKind as string]! })), fresh);
    expect(ui.shopState.totalBronze).toBe(plan.totalBronze);
    expect(ui.shopState.totalBronze).toBe(10n * 7_500n + 14n * 6_250n + 10n * 3_125n);
    expect(says(ui, 'Shops get full: 24 at full price, 10 at 50%. Hungry again in 20 hours.')).toBe(true);
    ui.dispose();
  });

  it('pays the full price for goods from before, however full the shops are', () => {
    const full = [{ group: 'shop_appetite_wine', sold: 500n, sinceMicros: now - 5n * HOUR }];
    const { ui, pick, model } = sellWindow({ shopSale: { ...fresh, meters: full, spared: { bottles: 6 } } });
    pick(3);
    const price = BigInt(registry.items.get('item:bottles')!.economy.sell);
    expect(ui.shopState.totalBronze).toBe(6n * price);
    ui.update({ ...model, shopSale: { ...fresh, meters: full } });
    expect(ui.shopState.totalBronze).toBe(6n * BigInt(Math.floor(Number(price) / 10)));
    expect(says(ui, 'Hungry again in 15 hours')).toBe(true);
    ui.dispose();
  });

  it('says how many more still sell at the full price before the shops get full', () => {
    const goods = [{ itemKind: 'peach_wine', name: 'Peach Wine', unitPrice: 5_500, maximumQuantity: 40 }];
    const note = (quantity: number) => shopFullness(registry, planShopSale(registry, [{ itemKind: 'peach_wine', quantity, unitPriceBronze: 5_500 }], fresh), fresh, goods).text;
    expect(note(4)).toBe('20 more Peach Wine would still sell at the full price.');
    expect(note(24)).toBe('More Peach Wine would sell for less today.');
    expect(shopFullness(registry, planShopSale(registry, [{ itemKind: 'peach_wine', quantity: 4, unitPriceBronze: 5_500 }], fresh), fresh,
      [{ ...goods[0]!, maximumQuantity: 12 }]).text).toBe('');
  });

  it('shows at least four goods on a screen of 1280 by 720', () => {
    const { ui, pick } = sellWindow({ width: 640, height: 360 });
    for (const index of [0, 1, 2, 3, 4]) pick(index);
    const at = (id: string) => ui.root.entries().find(entry => entry.element.id === id)!.element.rect;
    const list = at('merchant.stock'), window = at('game.merchant'), rows = ui.root.entries().filter(({ element }) => element.kind === 'shop-row');
    expect(rows).toHaveLength(5);
    expect(rows.filter(({ element }) => element.rect.y >= list.y && element.rect.y + element.rect.height <= list.y + list.height).length).toBeGreaterThanOrEqual(4);
    expect(window.y).toBeGreaterThanOrEqual(0); expect(window.y + window.height).toBeLessThanOrEqual(360);
    ui.dispose();
  });

  it('puts the bag under the goods on an upright phone, with nothing past the edge', () => {
    for (const [width, height] of [[390, 844], [360, 640], [430, 932]] as const) {
      const { ui, pick } = sellWindow({ width, height }); pick(0);
      const at = (id: string) => ui.root.entries().find(entry => entry.element.id === id)!.element.rect;
      const list = at('merchant.stock'), first = at('merchant.backpack.slot.0');
      expect(first.y, `${width}`).toBeGreaterThanOrEqual(list.y + list.height);
      for (const id of ['game.merchant', 'merchant.stock', 'merchant.backpack.slot.0', 'merchant.backpack.slot.4']) {
        const rect = at(id);
        expect(rect.x, `${id} ${width}`).toBeGreaterThanOrEqual(0); expect(rect.x + rect.width, `${id} ${width}`).toBeLessThanOrEqual(width);
        expect(rect.y, `${id} ${width}`).toBeGreaterThanOrEqual(0); expect(rect.y + rect.height, `${id} ${width}`).toBeLessThanOrEqual(height);
      }
      ui.dispose();
    }
    const { ui } = sellWindow(), at = (id: string) => ui.root.entries().find(entry => entry.element.id === id)!.element.rect;
    expect(at('merchant.backpack.slot.0').x).toBeGreaterThan(at('merchant.stock').x + at('merchant.stock').width); ui.dispose();
  });

  it('keeps the old prices when the world says nothing about full shops', () => {
    const { ui, pick } = sellWindow({ shopSale: undefined } as Partial<NpcInteractionModel>);
    pick(1);
    expect(ui.shopState.totalBronze).toBe(24n * 6_250n); ui.dispose();
  });

  it('counts the stars, and the plainest goods first, as the world takes them', () => {
    const { ui, pick } = sellWindow({ inventory: rows([['fruit_tart', 1], ['fruit_tart', 2]]).map((row, index) => index === 0 ? { ...row, label: '5' } : row) });
    pick(1); expect(ui.shopState.totalBronze).toBe(2n * 900n);
    pick(0); expect(ui.shopState.totalBronze).toBe(2n * 900n + 9_000n);
    ui.dispose();
  });

  it('shows what Mara pays extra for, and counts it in the total', () => {
    const { ui, pick } = sellWindow(mara);
    expect(says(ui, 'Wants 2 hearty stews')).toBe(true); expect(says(ui, 'Pays 25% more for 14 hours')).toBe(true);
    expect(says(ui, 'Wants 2 bottles of wine')).toBe(true); expect(says(ui, 'Pays 10% more for 14 hours')).toBe(true);
    pick(0);
    expect(ui.shopState.totalBronze).toBe(2n * 1_125n + 3n * 900n);
    expect(says(ui, 'Wanted here: 2 at 125% of the price.')).toBe(true); expect(says(ui, 'Pays 25% more')).toBe(false);
    ui.dispose();
  });

  it('shows nothing of that at a merchant who wants nothing special', () => {
    const { ui } = sellWindow(); expect(says(ui, 'Pays')).toBe(false); expect(says(ui, 'Pick items from your bag to sell.')).toBe(true); ui.dispose();
  });

  it('tells what a glass of wine does', () => {
    expect(courseNote(registry, 'fine_cherry_wine')).toBe('2 of 5 stars\n+5% melee power\n+5% ranged power\nLasts 120 minutes\nOne drink at a time');
    expect(courseNote(registry, 'select_apple_wine')).toContain('running speed');
    expect(courseNote(registry, 'vegetable_pie')).toBe('-20% hunger from effort\nLasts 60 minutes\nOne meal at a time');
    expect(courseNote(registry, 'apple')).toBeNull();
    // What stands on the bottle counts: good fruit, the year, and who filled it.
    expect(goodsNote(registry, 'fine_cherry_wine', '4|3|Ada')).toBe('3 of 5 stars\n+8% melee power\n+8% ranged power\nLasts 150 minutes\nOne drink at a time\nMade by Ada, year 3');
    expect(goodsNote(registry, 'apple', '2')).toBe('2 of 5 stars'); expect(goodsNote(registry, 'apple')).toBeNull();
    // A drawing says what it teaches.
    expect(goodsNote(registry, 'drawing_uncommon', 'recipe:travellers_pack')).toBe(`Teaches: ${registry.items.get('item:travellers_pack')!.displayName}`);
  });
  it('says what a potion does: at once, little by little, or for a while', () => {
    expect(goodsNote(registry, 'health_potion_standard')).toBe('30 health at once\nOne potion every 20 seconds');
    expect(goodsNote(registry, 'mending_potion_minor')).toBe('12 health over a minute\nOne potion every 20 seconds');
    expect(goodsNote(registry, 'long_cooling_potion_greater')).toBe('+35% heat resistance\nLasts 6 minutes\nOne potion every 20 seconds');
  });

  // Pictures for review: DESIGN_RENDER=1 DESIGN_RENDER_OUT=<dir> npx vitest run packages/ui/src/shop-fullness.test.ts
  it.skipIf(process.env['DESIGN_RENDER'] !== '1')('draws the window', async () => {
    const out = process.env['DESIGN_RENDER_OUT'] ?? new URL('../../../output/ui-design/renders', import.meta.url).pathname;
    mkdirSync(out, { recursive: true });
    for (const [name, width, height, picks, state] of [['sell-warm', 480, 270, [0], fresh], ['sell-full', 480, 270, [0, 1, 2], fresh], ['sell-720p', 640, 360, [0, 1, 2, 3, 4], fresh], ['sell-room', 480, 270, [0], { ...fresh, meters: [{ group: 'shop_appetite_wine', sold: 13n, sinceMicros: now - 6n * HOUR }] }],
      ['sell-spared', 480, 270, [3, 1], { ...fresh, spared: { bottles: 6 }, meters: [{ group: 'shop_appetite_wine', sold: 24n, sinceMicros: now - 6n * HOUR }] }],
      ['wish-empty', 640, 360, [], mara], ['wish-low', 480, 270, [], mara], ['wish-picked', 640, 360, [0, 1, 2, 3], mara],
      ['sell-upright', 390, 844, [0, 1], fresh], ['sell-upright-low', 360, 640, [0, 1], fresh]] as const) {
      const { ui, pick } = sellWindow({ width, height, ...('npcId' in state ? state : { shopSale: state }) });
      for (const index of picks) pick(index);
      const image = createCanvas(width * 3, height * 3), context = image.getContext('2d') as unknown as CanvasRenderingContext2D;
      for (let pass = 0; pass < 3; pass += 1) {
        context.setTransform(3, 0, 0, 3, 0, 0); context.imageSmoothingEnabled = false; context.fillStyle = '#4f6b45'; context.fillRect(0, 0, width, height);
        ui.root.invalidate(); ui.root.draw(context, 0, false, { scale: 3, x: 0, y: 0 });
        await new Promise(resolve => { setTimeout(resolve, 20); });
      }
      writeFileSync(`${out}/${name}.png`, image.toBuffer('image/png')); ui.dispose();
    }
  });
});
