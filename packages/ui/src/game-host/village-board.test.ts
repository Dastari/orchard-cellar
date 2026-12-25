import { mkdirSync, writeFileSync } from 'node:fs';
import { createCanvas } from '@napi-rs/canvas';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { bootstrapContentRegistry } from '@orchard/sim';
import { uiTestArt, uiTestAsset, useUiTestDetailArt } from '../kit/lab/testing/art.js';
import type { UiKitArt } from '../kit/components/art.js';
import { GameVillageBoard, type GameBoardModel, type GameBoardRow } from './village-board.js';
import { giftButtonId, type GameBoardGifts } from './village-gifts.js';
import type { GameBoardParcels, GameParcelStack } from './village-parcels.js';

const registry = bootstrapContentRegistry();
const row = (id: string, itemKind: string, quantity: number, carried: number, from: string, reason: string, totalBronze: number, done = false): GameBoardRow => ({
  id, itemKind, itemName: registry.items.get(`item:${itemKind}`)!.displayName, quantity, carried, from, reason, totalBronze: BigInt(totalBronze), done });
const model: GameBoardModel = { title: 'Notice board', groups: [
  { title: 'Today', left: '7 hours left', rows: [
    row('a', 'beetroot', 24, 30, 'Tavi', 'The vegetable stalls are half empty.', 1_524), row('b', 'corn', 24, 5, 'Tavi', 'The vegetable stalls are half empty.', 1_250),
    row('c', 'preserved_cabbage', 12, 0, 'Nell', 'The kitchen wants jars on its shelves.', 2_394), row('d', 'raw_fish', 10, 10, 'Mara', 'More guests than supper at the inn.', 1_590, true),
    row('e', 'copper_bar', 6, 2, 'Bram', 'The forge has more work than metal.', 2_520), row('f', 'rope', 8, 0, 'Rowan', 'Roofs and fences wait for these.', 1_350)] },
  { title: 'This week', left: '3 days left', rows: [
    row('g', 'pumpkin', 48, 12, 'Mara', 'A long table is laid at the end of the week.', 11_736), row('h', 'brick', 192, 0, 'Rowan', 'The village mends its walls this week.', 10_614)] },
] };
let art: UiKitArt;
const open: GameVillageBoard[] = [];
beforeAll(async () => { art = await uiTestArt(); vi.stubGlobal('document', { createElement: () => createCanvas(1, 1) }); });
afterEach(() => open.splice(0).forEach((board) => board.dispose()));
afterAll(() => vi.unstubAllGlobals());

function board(bring = vi.fn(() => Promise.resolve()), screen = { width: 640, height: 360 }) {
  const close = vi.fn(), kinds = model.groups.flatMap(({ rows }) => rows.map(({ itemKind }) => itemKind));
  const artwork = Object.fromEntries(kinds.map((kind) => {
    const { asset } = registry.items.get(`item:${kind}`)!.icon;
    return [kind, uiTestAsset(asset, asset.startsWith('icon_') ? 'ui' : 'props')];
  }));
  const made = new GameVillageBoard(art, { artwork, contentRegistry: () => registry, onBring: bring, onClose: close });
  open.push(made); made.update(model, screen);
  const node = (id: string) => made.root.entries().find((entry) => entry.element.id === `village-board:bring:${id}`)?.element;
  const press = (id: string) => { made.root.focus.set(node(id)!, 'keyboard'); made.root.key({ key: 'Enter' }); };
  return { made, bring, close, node, press, screen };
}

describe('the window of the notice board', () => {
  it('offers the button only for goods somebody carries, and none for an order that was brought', () => {
    const { node, press, bring } = board();
    expect([node('a')?.disabled, node('b')?.disabled, node('d')]).toEqual([false, true, undefined]);
    expect(node('b')?.props['label']).toBe('5 of 24');
    press('a'); expect(bring).toHaveBeenCalledWith(model.groups[0]!.rows[0]);
  });

  it('hands over once and waits for the answer, also when it is no', async () => {
    let answer!: (error: Error) => void;
    const { made, node, press, bring } = board(vi.fn(() => new Promise<void>((_resolve, reject) => { answer = reject; })));
    press('a'); expect(node('a')!.disabled).toBe(true);
    press('a'); expect(bring).toHaveBeenCalledTimes(1);
    answer(new Error('no')); await Promise.resolve(); await Promise.resolve();
    expect(node('a')!.disabled).toBe(false);
    // The keys are on the button again that was pressed.
    expect(made.root.focus.current?.id).toBe('village-board:bring:a');
  });

  it('keeps the keyboard in the window when the button of a row is gone', () => {
    const { made, press, screen } = board(); press('a');
    made.update({ ...model, groups: [{ ...model.groups[0]!, rows: [{ ...model.groups[0]!.rows[0]!, done: true }] }] }, screen);
    expect(made.root.focus.current?.id).toBe('village-board');
  });

  it('says at its foot what the game says, because it lies over the place for that, and nothing moves', () => {
    const { made, screen } = board(), at = (id: string) => made.root.entries().find(({ element }) => element.id === id)?.element, before = { ...at('village-board')!.rect };
    expect(at('village-board:said:text')).toBeUndefined();
    made.update(model, screen, 'You do not have enough'); expect(at('village-board:said:text')?.props['text']).toBe('You do not have enough');
    expect({ ...at('village-board')!.rect }).toEqual(before);
    made.update(model, screen, null); expect(at('village-board:said:text')).toBeUndefined();
  });
  it('closes with Escape and with its cross, and fits a phone', () => {
    const { made, close } = board(undefined, { width: 320, height: 240 });
    const window = made.root.entries().find(({ element }) => element.id === 'village-board')!.element.rect;
    expect(window.x).toBeGreaterThanOrEqual(0); expect(window.y).toBeGreaterThanOrEqual(0);
    expect([window.x + window.width <= 320, window.y + window.height <= 240]).toEqual([true, true]);
    made.root.key({ key: 'Escape' }); expect(close).toHaveBeenCalledTimes(1);
    made.update(null, { width: 320, height: 240 }); expect(made.open).toBe(false);
  });

  it.runIf(process.env['BOARD_PICTURE'])('draws a picture for people', async () => {
    useUiTestDetailArt();
    const folder = process.env['BOARD_PICTURE']!; mkdirSync(folder, { recursive: true });
    for (const [name, screen, scale] of [['notice-board', { width: 640, height: 360 }, 2], ['notice-board-phone', { width: 390, height: 420 }, 2]] as const) {
      const { made } = board(undefined, screen), canvas = createCanvas(screen.width * scale, screen.height * scale), context = canvas.getContext('2d');
      for (let turn = 0; turn < 3; turn += 1) {
        context.setTransform(scale, 0, 0, scale, 0, 0); context.imageSmoothingEnabled = false; context.fillStyle = '#3f7550'; context.fillRect(0, 0, screen.width, screen.height);
        made.draw(context as unknown as CanvasRenderingContext2D); await new Promise((resolve) => setTimeout(resolve, 150));
      }
      writeFileSync(`${folder}/${name}.png`, canvas.toBuffer('image/png'));
    }
  });
});

describe('the page with gifts to the village', () => {
  const gifts: GameBoardGifts = { wish: { name: 'A Birdbath', reason: 'The small birds have nowhere to bathe.', givenBronze: 163_500n, costBronze: 400_000n }, purseBronze: 250_000n,
    amounts: [{ bronze: 1_000n, label: '10 silver' }, { bronze: 10_000n, label: '1 gold' }, { bronze: 100_000n, label: '10 gold' }, { bronze: 1_000_000n, label: '100 gold' }],
    you: { totalBronze: 61_000n, title: 'Friend of the Village', next: { title: 'Good Neighbour', givenBronze: 250_000n } }, done: ['Roses by the Steps'],
    thanks: [{ name: 'Clementine', title: 'Patron of the Village' }, { name: 'Barnaby', title: 'Good Neighbour' }, { name: 'Juniper', title: 'Friend of the Village' }] };
  const page = (give = vi.fn(() => Promise.resolve()), change: Partial<GameBoardGifts> = {}, screen = { width: 640, height: 360 }) => {
    const made = new GameVillageBoard(art, { artwork: {}, contentRegistry: () => registry, onBring: () => Promise.resolve(), onGive: give, onClose: () => undefined }); open.push(made);
    const shown = { title: 'Notice board', groups: [], gifts: { ...gifts, ...change } }; made.update(shown, screen);
    const node = (id: string) => made.root.entries().find(({ element }) => element.id === id)?.element, press = (id: string) => { made.root.focus.set(node(id)!, 'keyboard'); made.root.key({ key: 'Enter' }); };
    return { made, give, node, press, shown, screen };
  };
  it('is beside the orders, and only for a village that wishes for something', () => {
    const { made, node, press, screen } = page(); expect(node(giftButtonId(1_000n))).toBeUndefined();
    press('village-board:page:gifts'); expect(node(giftButtonId(1_000n))).toBeDefined();
    expect(made.root.focus.current?.id).toBe('village-board:page:gifts');
    // Side by side over the whole width, for a finger as well as for the keys.
    for (const id of ['village-board:page:orders', 'village-board:page:gifts', giftButtonId(1_000n)]) expect(node(id)!.rect.width).toBeGreaterThan(48);
    // It opens with the orders again.
    made.update(null, screen); made.update({ title: 'Notice board', groups: [], gifts }, screen); expect(node(giftButtonId(1_000n))).toBeUndefined();
    made.update({ title: 'Notice board', groups: [] }, screen); expect(node('village-board:page:gifts')).toBeUndefined();
  });
  it('asks once more before coins go, gives once, and offers only what somebody has', async () => {
    const { give, node, press } = page(); press('village-board:page:gifts');
    expect(node(giftButtonId(1_000_000n))!.disabled).toBe(true);
    press(giftButtonId(10_000n)); expect(give).not.toHaveBeenCalled(); expect(node(giftButtonId(10_000n))!.props['label']).toBe('Sure?');
    press(giftButtonId(1_000n)); expect(give).not.toHaveBeenCalled(); expect(node(giftButtonId(10_000n))!.props['label']).toBe('1 gold');
    press(giftButtonId(1_000n)); press(giftButtonId(1_000n)); expect(give).toHaveBeenCalledExactlyOnceWith(1_000n);
    await Promise.resolve(); await Promise.resolve(); expect(node(giftButtonId(1_000n))!.disabled).toBe(false);
  });
  it.skipIf(!process.env['BOARD_PICTURE'])('is painted for a look', () => {
    const folder = process.env['BOARD_PICTURE']!; mkdirSync(folder, { recursive: true });
    for (const [name, width, height] of [['gifts-to-the-village', 640, 360], ['gifts-to-the-village-phone', 360, 420]] as const) {
      const { made, press } = page(undefined, {}, { width, height }); press('village-board:page:gifts');
      const canvas = createCanvas(width * 2, height * 2), context = canvas.getContext('2d') as unknown as CanvasRenderingContext2D; context.imageSmoothingEnabled = false; context.scale(2, 2); context.fillStyle = '#41754f'; context.fillRect(0, 0, width, height);
      made.draw(context); writeFileSync(`${folder}/${name}.png`, canvas.toBuffer('image/png'));
    }
  });
});

describe('the page with the post', () => {
  const stack = (id: string, itemKind: string, quantity: number): GameParcelStack => ({ id, itemKind, itemName: registry.items.get(`item:${itemKind}`)!.displayName, quantity, durability: 0 });
  const post: GameBoardParcels = { incoming: [{ ...stack('7', 'raw_fish', 6), caption: 'From Ada', ready: true }, { ...stack('8', 'rope', 4), caption: 'From Ben, 4 minutes left', ready: false }],
    sent: [{ ...stack('5', 'pumpkin', 12), caption: 'To Ada, waits for them', ready: true }], friends: [{ id: 'aa', name: 'Ada' }, { id: 'bb', name: 'Ben' }],
    bag: [stack('hotbar:0', 'beetroot', 24), stack('hotbar:4', 'corn', 9), stack('backpack:1', 'copper_bar', 3), stack('backpack:2', 'brick', 64)], postageBronze: 100n, purseBronze: 4_000n, travelMinutes: 10, full: false };
  const page = (change: Partial<GameBoardParcels> = {}, screen = { width: 640, height: 360 }) => {
    const kinds = [...post.incoming, ...post.sent, ...post.bag].map(({ itemKind }) => itemKind);
    const artwork = Object.fromEntries(kinds.map((kind) => { const { asset } = registry.items.get(`item:${kind}`)!.icon; return [kind, uiTestAsset(asset, asset.startsWith('icon_') ? 'ui' : 'props')]; }));
    const send = vi.fn<(friend: string, stack: GameParcelStack) => Promise<void>>(() => Promise.resolve()), take = vi.fn<(id: string) => Promise<void>>(() => Promise.resolve());
    const made = new GameVillageBoard(art, { artwork, contentRegistry: () => registry, onBring: () => Promise.resolve(), onSend: send, onTake: take, onClose: vi.fn() }); open.push(made);
    const show = (now: Partial<GameBoardParcels>) => made.update({ title: 'Notice board', groups: [], parcels: { ...post, ...now } }, screen); show(change);
    const node = (id: string) => made.root.entries().find(({ element }) => element.id === `village-board:${id}`)?.element;
    const press = (id: string) => { made.root.focus.set(node(id)!, 'keyboard'); made.root.key({ key: 'Enter' }); };
    press('page:parcels'); return { made, send, take, node, press, show };
  };
  const answered = async () => { await Promise.resolve(); await Promise.resolve(); };

  it('sends what was chosen to the friend that was chosen, and nothing before both are', async () => {
    const { node, press, send, show } = page();
    expect(node('page:parcels')!.props['label']).toBe('Parcels 1'); expect(node('send')!.disabled).toBe(true);
    press('friend:bb'); expect(node('send')!.disabled).toBe(true);
    press('stack:hotbar:4'); expect(node('send')!.disabled).toBe(false);
    press('send'); expect(send).toHaveBeenCalledExactlyOnceWith('bb', post.bag[1]); expect(node('send')!.disabled).toBe(true);
    await answered(); show({ bag: post.bag.slice(0, 1) }); expect(node('send')!.disabled).toBe(true);
  });
  it('gives out a parcel that is here, not one on its way, and gives back what somebody sent', async () => {
    const { node, press, take } = page(); expect([node('take:7')!.disabled, node('take:8')!.disabled]).toEqual([false, true]);
    press('take:7'); expect(take).toHaveBeenLastCalledWith('7'); await answered(); press('take:5'); expect(take).toHaveBeenLastCalledWith('5');
  });
  it('offers nothing to send without postage, a friend, room in the post or something to send', () => {
    const poor = page({ purseBronze: 99n }); poor.press('friend:aa'); poor.press('stack:hotbar:0'); expect(poor.node('send')!.disabled).toBe(true);
    for (const change of [{ friends: [] }, { full: true }, { bag: [] }]) expect(page(change).node('send')).toBeUndefined();
  });
  it('has buttons and slots people can press, on a phone too', () => {
    const { node } = page({}, { width: 360, height: 420 });
    for (const [id, least] of [['page:parcels', 48], ['friend:aa', 20], ['stack:hotbar:0', 16], ['send', 48], ['take:7', 48]] as const) { expect(node(id)!.rect.width).toBeGreaterThan(least); expect(node(id)!.rect.x + node(id)!.rect.width).toBeLessThanOrEqual(360); }
  });
  it.runIf(process.env['BOARD_PICTURE'])('draws a picture for people', async () => {
    useUiTestDetailArt();
    for (const [name, width, height] of [['parcels', 640, 400], ['parcels-phone', 360, 420]] as const) {
      const { made, press } = page({}, { width, height }); press('friend:aa'); press('stack:hotbar:4');
      const canvas = createCanvas(width * 2, height * 2), context = canvas.getContext('2d');
      for (let turn = 0; turn < 3; turn += 1) {
        context.setTransform(2, 0, 0, 2, 0, 0); context.imageSmoothingEnabled = false; context.fillStyle = '#3f7550'; context.fillRect(0, 0, width, height);
        made.draw(context as unknown as CanvasRenderingContext2D); await new Promise((resolve) => setTimeout(resolve, 150));
      }
      writeFileSync(`${process.env['BOARD_PICTURE']!}/${name}.png`, canvas.toBuffer('image/png'));
    }
  });
});
