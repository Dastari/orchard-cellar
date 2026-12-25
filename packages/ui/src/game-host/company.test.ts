import { mkdirSync, writeFileSync } from 'node:fs';
import { createCanvas } from '@napi-rs/canvas';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { uiTestArt, useUiTestDetailArt } from '../kit/lab/testing/art.js';
import type { UiKitArt } from '../kit/components/art.js';
import { GameCompany, type GameCompanyGroup } from './company.js';

const end = { id: 'drop', label: 'End', sure: true }, party = { id: 'invite', label: 'To party' }, whisper = { id: 'whisper', label: 'Whisper' };
const groups: readonly GameCompanyGroup[] = [
  { id: 'asked', title: 'Asked to be friends', rows: [{ id: '9', name: 'Marigold', caption: 'wants to be friends', actions: [{ id: 'yes', label: 'Yes', tone: 'success' }, { id: 'drop', label: 'No' }] }] },
  { id: 'party', title: 'Your party  3 of 5', action: { id: 'leave', label: 'Leave', sure: true }, rows: [
    { id: 'me', name: 'Juniper', self: true, online: true, caption: 'You lead the party', actions: [] },
    { id: 'b', name: 'Barnaby', online: true, caption: '', actions: [{ id: 'remove', label: 'Remove', sure: true }] },
    { id: 'c', name: 'Clementine', online: false, caption: 'Away', actions: [{ id: 'remove', label: 'Remove', sure: true }] }] },
  { id: 'friends', title: 'Your friends', rows: [
    { id: '1', name: 'Barnaby', online: true, caption: 'In your party', actions: [whisper, end] }, { id: '2', name: 'Odette', online: true, caption: 'Plays now', actions: [party, whisper, end] },
    { id: '3', name: 'Percival', online: false, caption: 'Away', actions: [end] }, { id: '4', name: 'Rosalind', caption: 'has not answered yet', actions: [{ id: 'drop', label: 'Take back' }] }] },
  { id: 'others', title: 'Others who play now', rows: [{ id: 'x', name: 'Thaddeus', caption: '', actions: [party, { id: 'ask', label: 'Be friends' }] }] },
];
let art: UiKitArt;
const open: GameCompany[] = [];
beforeAll(async () => { art = await uiTestArt(); vi.stubGlobal('document', { createElement: () => createCanvas(1, 1) }); });
afterEach(() => open.splice(0).forEach((window) => window.dispose()));
afterAll(() => vi.unstubAllGlobals());

function company(act = vi.fn(() => Promise.resolve()), screen = { width: 640, height: 360 }) {
  const close = vi.fn(), made = new GameCompany(art, { onAction: act, onClose: close });
  open.push(made); made.update(groups, screen);
  const node = (id: string) => made.root.entries().find((entry) => entry.element.id === `company:do:${id}`)?.element;
  const press = (id: string) => { made.root.focus.set(node(id)!, 'keyboard'); made.root.key({ key: 'Enter' }); };
  return { made, act, close, node, press, screen };
}
const settle = async () => { await Promise.resolve(); await Promise.resolve(); };

describe('the window with friends and the party', () => {
  it('sends what is pressed with its group and row, one thing at a time', async () => {
    let done!: () => void;
    const { made, press, act, node } = company(vi.fn(() => new Promise<void>((resolve) => { done = resolve; })));
    press('asked:9:yes'); expect(act).toHaveBeenCalledWith('asked', '9', 'yes');
    expect(node('others:x:ask')!.disabled).toBe(true); press('others:x:ask'); expect(act).toHaveBeenCalledTimes(1);
    expect(made.root.focus.current?.id).toBe('company');
    done(); await settle(); expect(node('others:x:ask')!.disabled).toBe(false);
    // The keys are on the button again that was pressed.
    expect(made.root.focus.current?.id).toBe('company:do:asked:9:yes');
  });
  it('asks once more before something ends, and forgets the question when something else is pressed', async () => {
    const { press, act, node } = company();
    press('party::leave'); expect(act).not.toHaveBeenCalled(); expect(node('party::leave')!.props['label']).toBe('Sure?');
    press('others:x:ask'); await settle(); expect(act).toHaveBeenCalledTimes(1); expect(node('party::leave')!.props['label']).toBe('Leave');
    press('party::leave'); press('party::leave'); expect(act).toHaveBeenLastCalledWith('party', null, 'leave');
  });
  it('says at its foot what the game says, because it lies over the place for that, and nothing moves', () => {
    const { made, screen } = company(), at = (id: string) => made.root.entries().find(({ element }) => element.id === id)?.element, before = { ...at('company')!.rect };
    made.update(groups, screen, 'The party is full'); expect(at('company:said:text')?.props['text']).toBe('The party is full');
    expect({ ...at('company')!.rect }).toEqual(before);
    made.update(groups, screen, null); expect(at('company:said:text')).toBeUndefined();
  });
  it('closes with Escape and fits a phone', () => {
    const { made, close } = company(undefined, { width: 320, height: 240 });
    const { x, y, width, height } = made.root.entries().find(({ element }) => element.id === 'company')!.element.rect;
    expect([x >= 0, y >= 0, x + width <= 320, y + height <= 240]).toEqual([true, true, true, true]);
    made.root.key({ key: 'Escape' }); expect(close).toHaveBeenCalledTimes(1);
    made.update(null, { width: 320, height: 240 }); expect(made.open).toBe(false);
  });
  it.runIf(process.env['COMPANY_PICTURE'])('draws a picture for people', async () => {
    useUiTestDetailArt();
    const folder = process.env['COMPANY_PICTURE']!; mkdirSync(folder, { recursive: true });
    for (const [name, screen] of [['friends-and-party', { width: 640, height: 360 }], ['friends-and-party-phone', { width: 360, height: 420 }]] as const) {
      const { made } = company(undefined, screen), canvas = createCanvas(screen.width * 2, screen.height * 2), context = canvas.getContext('2d');
      for (let turn = 0; turn < 3; turn += 1) {
        context.setTransform(2, 0, 0, 2, 0, 0); context.imageSmoothingEnabled = false; context.fillStyle = '#3f7550'; context.fillRect(0, 0, screen.width, screen.height);
        made.draw(context as unknown as CanvasRenderingContext2D); await new Promise((resolve) => setTimeout(resolve, 150));
      }
      writeFileSync(`${folder}/${name}.png`, canvas.toBuffer('image/png'));
    }
  });
});
