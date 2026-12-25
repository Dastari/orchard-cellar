import { writeFileSync } from 'node:fs';
import { createCanvas } from '@napi-rs/canvas';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { bootstrapContentRegistry } from '@orchard/sim';
import { uiTestArt, uiTestAsset, useUiTestDetailArt } from '../kit/lab/testing/art.js';
import type { UiKitArt } from '../kit/components/art.js';
import type { CanvasTextEditor } from '../kit/runtime/text-editor.js';
import { GameMail, type GameLetter, type GameLetterDraft, type GameMailModel } from './mail.js';
import type { GameMailParcels, GameParcelStack } from './mail-parcels.js';

const registry = bootstrapContentRegistry(), express = { bronze: 500n, minutes: 1 };
let art: UiKitArt;
const open: GameMail[] = [];
beforeAll(async () => { art = await uiTestArt(); vi.stubGlobal('document', { createElement: () => createCanvas(1, 1) }); });
afterEach(() => open.splice(0).forEach((mail) => mail.dispose()));
afterAll(() => vi.unstubAllGlobals());

const stack = (id: string, itemKind: string, quantity: number): GameParcelStack => ({ id, itemKind, itemName: registry.items.get(`item:${itemKind}`)!.displayName, quantity, durability: 0 });
const post: GameMailParcels = { incoming: [{ ...stack('7', 'raw_fish', 6), caption: 'From Ada', ready: true }, { ...stack('8', 'rope', 4), caption: 'From Ben, 4 minutes left', ready: false }],
  sent: [{ ...stack('5', 'pumpkin', 12), caption: 'To Ada, waits for them', ready: true }], friends: [{ id: 'aa', name: 'Ada' }, { id: 'bb', name: 'Ben' }], sends: true,
  bag: [stack('hotbar:0', 'beetroot', 24), stack('hotbar:4', 'corn', 9), stack('backpack:1', 'copper_bar', 3), stack('backpack:2', 'brick', 64)], postageBronze: 100n, purseBronze: 4_000n, travelMinutes: 10, express, full: false };
const letter = (id: string, from: string, change: Partial<GameLetter> = {}): GameLetter => ({ id, from, title: '', when: 'today', read: false, text: '', bill: null, player: true, ...change });
const model: GameMailModel = { title: 'Post box', coming: 1, purseBronze: 4_000n, friendsOnly: false, shutOut: [{ id: '3', name: 'Max' }], parcels: post,
  write: { friends: ['Ada', 'Ben'], stampBronze: 20n, minutes: 10, express, mostCharacters: 600 },
  letters: [letter('1', 'Ada'), letter('2', 'Tavi', { title: 'Thank you', when: 'yesterday', read: true, player: false, text: 'Brick, and all of it in time. I had not dared to count on it. The coins you have already; this is only to say that people noticed.\n\nThere will be a new list next week.' }),
    letter('4', 'Mara', { title: 'What is still open', when: '2 days ago', read: true, player: false, text: 'Two nights and a supper.', bill: { bronze: 900n, paid: false } })] };
function box(change: Partial<GameMailModel> = {}, screen = { width: 640, height: 360 }) {
  const artwork = Object.fromEntries([...post.incoming, ...post.sent, ...post.bag].map(({ itemKind }) => { const { asset } = registry.items.get(`item:${itemKind}`)!.icon; return [itemKind, uiTestAsset(asset, asset.startsWith('icon_') ? 'ui' : 'props')]; }));
  const yes = () => vi.fn<(...input: unknown[]) => Promise<void>>(() => Promise.resolve()), does = { onOpen: yes(), onDrop: yes(), onPay: yes(), onShutOut: yes(), onLetIn: yes(), onFriendsOnly: yes(), onSend: vi.fn<(draft: GameLetterDraft) => Promise<void>>(() => Promise.resolve()), onSendParcel: yes(), onTake: yes(), onClose: vi.fn() };
  const made = new GameMail(art, { artwork, contentRegistry: () => registry, ...does }); open.push(made);
  const show = (now: Partial<GameMailModel>) => made.update({ ...model, ...change, ...now }, screen); show({});
  const node = (id: string) => made.root.entries().find(({ element }) => element.id === `mail:${id}`)?.element;
  const press = (id: string) => { made.root.focus.set(node(id)!, 'keyboard'); made.root.key({ key: 'Enter' }); };
  const type = (id: string, text: string) => { (node(id)!.props['editor'] as CanvasTextEditor).setValue(text); };
  const value = (id: string) => (node(id)!.props['editor'] as CanvasTextEditor).snapshot().value;
  return { made, show, node, press, type, value, ...does };
}
const answered = async () => { await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); };

describe('the letters', () => {
  it('says how many are unread, opens one at the world and shows its words when they come', async () => {
    const { node, press, onOpen, show } = box(); expect([node('page:letters')!.props['label'], node('page:parcels')!.props['label']]).toEqual(['Letters 1', 'Parcels 1']);
    press('letter:1'); expect(onOpen).toHaveBeenCalledExactlyOnceWith('1'); await answered();
    show({ letters: [letter('1', 'Ada', { read: true, text: 'Supper?' })] }); expect(node('page:letters')!.props['label']).toBe('Letters'); expect(node('answer')).toBeDefined();
    press('back'); press('letter:1'); expect(onOpen).toHaveBeenCalledTimes(1);
  });
  it('answers who wrote, and no longer them once the name is another', async () => {
    const { press, type, value, onSend } = box(); press('letter:1'); await answered(); press('answer'); expect(value('to')).toBe('Ada');
    type('text', 'Yes, gladly.'); press('send-letter'); expect(onSend).toHaveBeenLastCalledWith({ to: 'Ada', answers: '1', text: 'Yes, gladly.', express: false }); await answered();
    expect([value('to'), value('text')]).toEqual(['', '']);
    press('page:letters'); press('letter:1'); await answered(); press('answer'); type('to', 'Ben'); type('text', 'Hello'); press('letter:fast'); press('send-letter');
    expect(onSend).toHaveBeenLastCalledWith({ to: 'Ben', answers: null, text: 'Hello', express: true });
  });
  it('sends nothing without a name, words or coins, and keeps the words when the world says no', async () => {
    const { press, type, value, node, onSend, show } = box(); press('page:write'); press('send-letter'); press('friend:Ada'); expect(value('to')).toBe('Ada'); press('send-letter'); expect(onSend).not.toHaveBeenCalled();
    onSend.mockImplementationOnce(() => Promise.reject(new Error('no'))); type('text', 'Hello'); press('send-letter'); press('send-letter'); expect(onSend).toHaveBeenCalledTimes(1); await answered(); expect(value('text')).toBe('Hello');
    show({ purseBronze: 519n }); expect(node('send-letter')!.disabled).toBe(false); press('letter:fast'); expect(node('send-letter')!.disabled).toBe(true);
  });
  it('leaves the field alone in which somebody writes while the post comes', () => {
    const { press, node, show } = box(); press('page:write'); const field = node('text'); show({ coming: 0, parcels: { ...post, purseBronze: 1n } }); expect(node('text')).toBe(field);
  });
  it('asks again before a letter goes, a bill is paid or somebody is shut out', async () => {
    const { press, node, onDrop, onPay, onShutOut } = box(); press('letter:4'); expect(node('drop')).toBeUndefined(); expect(node('answer')).toBeUndefined();
    press('pay'); expect(onPay).not.toHaveBeenCalled(); press('pay'); expect(onPay).toHaveBeenCalledExactlyOnceWith('4'); await answered();
    press('back'); press('letter:2'); press('drop'); expect(onDrop).not.toHaveBeenCalled(); press('drop'); expect(onDrop).toHaveBeenCalledExactlyOnceWith('2'); await answered();
    press('back'); press('letter:1'); await answered(); press('shut'); expect(onShutOut).not.toHaveBeenCalled(); press('shut'); expect(onShutOut).toHaveBeenCalledExactlyOnceWith('1');
  });
  it('does not let a bill be paid without the coins', () => { const { press, node } = box({ purseBronze: 899n }); press('letter:4'); expect(node('pay')!.disabled).toBe(true); });
  it('says who may write, and lets somebody in again', async () => {
    const { press, onFriendsOnly, onLetIn } = box(); press('from:everybody'); expect(onFriendsOnly).not.toHaveBeenCalled(); press('from:friends'); expect(onFriendsOnly).toHaveBeenCalledExactlyOnceWith(true); await answered(); press('in:3'); expect(onLetIn).toHaveBeenCalledExactlyOnceWith('3');
  });
  it('goes back from a letter with Escape, and closes from the list', () => {
    const { made, press, onClose, node } = box(); press('letter:2'); made.root.key({ key: 'Escape' }); expect(onClose).not.toHaveBeenCalled(); expect(node('letter:2')).toBeDefined(); made.root.key({ key: 'Escape' }); expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe('the parcels', () => {
  const page = (change: Partial<GameMailParcels> = {}, screen?: { width: number; height: number }) => { const made = box({ parcels: { ...post, ...change } }, screen); made.press('page:parcels'); return { ...made, send: made.onSendParcel, take: made.onTake, show: (now: Partial<GameMailParcels>) => made.show({ parcels: { ...post, ...now } }) }; };

  it('sends what was chosen to the friend that was chosen, and nothing before both are', async () => {
    const { node, press, send, show } = page();
    expect(node('page:parcels')!.props['label']).toBe('Parcels 1'); expect(node('send')!.disabled).toBe(true);
    press('friend:bb'); expect(node('send')!.disabled).toBe(true);
    press('stack:hotbar:4'); expect(node('send')!.disabled).toBe(false);
    press('send'); expect(send).toHaveBeenCalledExactlyOnceWith('bb', post.bag[1], false); expect(node('send')!.disabled).toBe(true);
    await answered(); show({ bag: post.bag.slice(0, 1) }); expect(node('send')!.disabled).toBe(true);
  });
  it('goes by express when that was chosen and can be paid', () => {
    const { press, send, node } = page({ purseBronze: 600n }); press('friend:aa'); press('stack:hotbar:0'); press('parcel:fast'); press('send'); expect(send).toHaveBeenCalledExactlyOnceWith('aa', post.bag[0], true);
    const poor = page({ purseBronze: 599n }); poor.press('friend:aa'); poor.press('stack:hotbar:0'); expect(poor.node('send')!.disabled).toBe(false); poor.press('parcel:fast'); expect(poor.node('send')!.disabled).toBe(true); expect(node('send')).toBeDefined();
  });
  it('sends nothing from the box of a home, but gives out what came', () => { const { node, press, take } = page({ sends: false }); expect(node('send')).toBeUndefined(); press('take:7'); expect(take).toHaveBeenCalledWith('7'); });
  it('gives out a parcel that is here, not one on its way, and gives back what somebody sent', async () => {
    const { node, press, take } = page(); expect([node('take:7')!.disabled, node('take:8')!.disabled]).toEqual([false, true]);
    press('take:7'); expect(take).toHaveBeenLastCalledWith('7'); await answered(); press('take:5'); expect(take).toHaveBeenLastCalledWith('5');
  });
  it('offers nothing to send without postage, a friend, room in the post or something to send', () => {
    const poor = page({ purseBronze: 99n }); poor.press('friend:aa'); poor.press('stack:hotbar:0'); expect(poor.node('send')!.disabled).toBe(true);
    for (const change of [{ friends: [] }, { full: true }, { bag: [] }] as const) expect(page(change).node('send')).toBeUndefined();
  });
  it('has buttons and slots people can press, on a phone too', () => {
    const { node } = page({}, { width: 360, height: 420 });
    for (const [id, least] of [['page:parcels', 48], ['friend:aa', 20], ['stack:hotbar:0', 16], ['send', 48], ['take:7', 48]] as const) { expect(node(id)!.rect.width).toBeGreaterThan(least); expect(node(id)!.rect.x + node(id)!.rect.width).toBeLessThanOrEqual(360); }
  });
  it.runIf(process.env['MAIL_PICTURE'])('draws pictures for people', async () => {
    useUiTestDetailArt();
    const draw = async (name: string, width: number, height: number, change: Partial<GameMailModel>, ready: (made: ReturnType<typeof box>) => void) => {
      const made = box(change, { width, height }); ready(made); await answered(); made.made.root.focus.set(null);
      const canvas = createCanvas(width * 2, height * 2), context = canvas.getContext('2d');
      for (let turn = 0; turn < 3; turn += 1) {
        context.setTransform(2, 0, 0, 2, 0, 0); context.imageSmoothingEnabled = false; context.fillStyle = '#3f7550'; context.fillRect(0, 0, width, height);
        made.made.draw(context as unknown as CanvasRenderingContext2D); await new Promise((resolve) => setTimeout(resolve, 150));
      }
      writeFileSync(`${process.env['MAIL_PICTURE']!}/${name}.png`, canvas.toBuffer('image/png'));
    };
    for (const [end, width, height] of [['', 640, 400], ['-phone', 360, 420]] as const) {
      await draw(`letters${end}`, width, height, {}, () => undefined);
      await draw(`letter-open${end}`, width, height, {}, ({ press }) => press('letter:2'));
      await draw(`letter-bill${end}`, width, height, {}, ({ press }) => press('letter:4'));
      await draw(`letter-write${end}`, width, height, {}, ({ press, type }) => { press('page:write'); type('to', 'Ada'); type('text', 'Dear Ada,\n\nthe cabbages are in, and there are far too many of them. Come to supper on Sunday and take some home.\n\nBring the cart.'); });
      await draw(`parcels${end}`, width, height, {}, ({ press }) => { press('page:parcels'); press('friend:aa'); press('stack:hotbar:4'); });
    }
  });
});
