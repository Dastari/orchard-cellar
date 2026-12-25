import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { createCanvas } from '@napi-rs/canvas';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { bootstrapContentRegistry } from '@orchard/sim';
import type { UiKitArt } from '../kit/components/art.js';
import { uiTestArt, uiTestAsset, useUiTestDetailArt } from '../kit/lab/testing/art.js';
import { GameMarketStall, type GameMarketGood, type GameMarketModel } from './market-stall.js';

const registry = bootstrapContentRegistry();
const good = (id: string, itemKind: string, quantity: number, priceBronze: number, label?: string): GameMarketGood => ({ id, itemKind, itemName: registry.items.get(`item:${itemKind}`)!.displayName, quantity, durability: 0, priceBronze: BigInt(priceBronze), ...(label === undefined ? {} : { label }) });
const GOODS = [good('1', 'tomato', 24, 38, '3'), good('2', 'saffron', 6, 240), good('3', 'fruit_tart', 1, 1_450, '5'), good('4', 'cheese', 8, 310)];
const theirs: GameMarketModel = { key: 'orchard', title: 'Ann’s stall', lines: ['Ann sells here for 5 days more.'], own: false, goods: GOODS, waiting: [], rent: [], bag: null, full: false, mostPriceBronze: 1_000_000n, purseBronze: 900n };
const mine: GameMarketModel = { ...theirs, title: 'Your stall', lines: ['Yours for 5 days more. Sold so far: 12 silver 40 bronze'], own: true, goods: GOODS.slice(0, 2), waiting: [], rent: [{ days: 1, bronze: 200n }, { days: 7, bronze: 1_400n }], bag: [good('hotbar:0', 'tomato', 30, 33, '2'), good('backpack:3', 'egg', 12, 24), good('backpack:4', 'valerian', 9, 11)] };
const free: GameMarketModel = { ...theirs, title: 'Orchard Stall', lines: ['This stall is free.'], goods: [], waiting: GOODS.slice(3), rent: [{ days: 1, bronze: 200n }, { days: 7, bronze: 1_400n }, { days: 14, bronze: 2_800n }] };
let art: UiKitArt;
const open: GameMarketStall[] = [];
beforeAll(async () => { art = await uiTestArt(); vi.stubGlobal('document', { createElement: () => createCanvas(1, 1) }); });
afterEach(() => open.splice(0).forEach((stall) => stall.dispose()));
afterAll(() => vi.unstubAllGlobals());

function stall(model: GameMarketModel, screen = { width: 640, height: 360 }) {
  const did = { onRent: vi.fn(() => Promise.resolve()), onLayOut: vi.fn(() => Promise.resolve()), onTakeBack: vi.fn(() => Promise.resolve()), onBuy: vi.fn(() => Promise.resolve()), onClose: vi.fn() };
  const kinds = [...model.goods, ...model.waiting, ...model.bag ?? []].map(({ itemKind }) => itemKind);
  const artwork = Object.fromEntries(kinds.map((kind) => { const { asset } = registry.items.get(`item:${kind}`)!.icon; return [kind, uiTestAsset(asset, ['ui', 'props', 'crops', 'icons'].find((folder) => existsSync(new URL(`../../../assets/${folder}/${asset}.sprite.json`, import.meta.url))))]; }));
  const made = new GameMarketStall(art, { artwork, contentRegistry: () => registry, ...did }); open.push(made); made.update(model, screen);
  const node = (id: string) => made.root.entries().find((entry) => entry.element.id === `market:${id}`)?.element;
  const press = (id: string) => { made.root.focus.set(node(id)!, 'keyboard'); made.root.key({ key: 'Enter' }); };
  return { made, did, node, press, screen };
}
const settled = async () => { for (let step = 0; step < 4; step += 1) await Promise.resolve(); };

describe('the window of a market stall', () => {
  it('sells one piece or all of them, as far as the purse reaches', async () => {
    const { node, press, did } = stall(theirs);
    expect([node('buy:1:1')?.disabled, node('buy:1:24')?.disabled, node('buy:3:1')?.disabled]).toEqual([false, true, true]); // 24 tomatoes cost 912
    expect([node('take:1'), node('lay'), node('rent:1')]).toEqual([undefined, undefined, undefined]);
    press('buy:1:1'); expect(did.onBuy).toHaveBeenCalledWith(GOODS[0], 1);
    // Nothing else until the world has answered.
    press('buy:2:1'); expect(did.onBuy).toHaveBeenCalledTimes(1); await settled(); press('buy:2:1'); expect(did.onBuy).toHaveBeenLastCalledWith(GOODS[1], 1);
  });
  it('lays out a stack at a price that begins with what a shop pays and moves in steps, never below one', () => {
    const { node, press, did } = stall(mine); expect(node('lay')).toBeUndefined();
    press('stack:hotbar:0'); press('price:10'); press('price:-1'); press('lay'); expect(did.onLayOut).toHaveBeenCalledWith(mine.bag![0], 42n);
    const other = stall(mine); other.press('stack:backpack:4'); other.press('price:-10'); expect(other.node('price:-1')!.disabled).toBe(true); other.press('lay'); expect(other.did.onLayOut).toHaveBeenCalledWith(mine.bag![2], 1n);
  });
  it('gives back what is one’s own, on the stall or waiting without one', () => {
    const own = stall(mine); expect(own.node('buy:1:1')).toBeUndefined(); own.press('take:2'); expect(own.did.onTakeBack).toHaveBeenCalledWith(GOODS[1]);
    const left = stall(free); left.press('take:4'); expect(left.did.onTakeBack).toHaveBeenCalledWith(GOODS[3]);
  });
  it('rents for the days that can be paid', () => {
    const { node, press, did } = stall(free); expect([node('rent:1')?.disabled, node('rent:7')?.disabled]).toEqual([false, true]); press('rent:1'); expect(did.onRent).toHaveBeenCalledWith(1);
  });
  it('takes no more when the stall is full', () => { const { node } = stall({ ...mine, full: true }); expect(node('stack:hotbar:0')).toBeUndefined(); });
  it('keeps every button inside a small phone screen', () => {
    const { made } = stall(mine, { width: 360, height: 240 }), window = made.root.entries().find(({ element }) => element.id === 'market')!.element.rect;
    expect(window.x).toBeGreaterThanOrEqual(0); expect(window.x + window.width).toBeLessThanOrEqual(360); expect(window.height).toBeLessThanOrEqual(240);
    for (const { element } of made.root.entries()) if (element.id?.startsWith('market:price')) expect(element.rect.width).toBeGreaterThan(24);
  });
  it.runIf(process.env['MARKET_PICTURE'])('draws a picture for people', async () => {
    useUiTestDetailArt(); mkdirSync(process.env['MARKET_PICTURE']!, { recursive: true });
    for (const [name, model, width, height] of [['theirs', theirs, 420, 260], ['mine', mine, 420, 330], ['mine-phone', mine, 360, 300], ['free', free, 420, 230]] as const) {
      const { made, press } = stall(model, { width, height }); if (model.bag !== null) press('stack:hotbar:0');
      const canvas = createCanvas(width * 2, height * 2), context = canvas.getContext('2d');
      for (let turn = 0; turn < 3; turn += 1) {
        context.setTransform(2, 0, 0, 2, 0, 0); context.imageSmoothingEnabled = false; context.fillStyle = '#3f7550'; context.fillRect(0, 0, width, height);
        made.draw(context as unknown as CanvasRenderingContext2D); await new Promise((resolve) => setTimeout(resolve, 150));
      }
      writeFileSync(`${process.env['MARKET_PICTURE']!}/${name}.png`, canvas.toBuffer('image/png'));
    }
  });
});
