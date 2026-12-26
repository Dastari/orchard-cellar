import { afterAll, describe, expect, it, vi } from 'vitest';
import { campTestStage } from '../lab/testing/camp.js';
import { accountDeeds, box, choices, choose, chooseDeeds, faults, form, gone, looks, looksDeeds, make, SCREENS, six, tam, WINDOWS, wren, written } from '../lab/testing/camp-screens.js';
import { accountScreen, CAMP_TABS, campSize, deleteScreen, looksChoices, nameCheck, nameTyped, turned } from './index.js';
import { skillFace } from './choose.js';
import type { CampFrameRoom } from './signin.js';
import { dressed } from './figure.js';
import { campZoom } from './scene.js';
import { heldItemLook } from '../../wardrobe/index.js';

afterAll(() => { vi.unstubAllGlobals(); });
describe.each(Object.entries(WINDOWS))('the camp on a %s', (_, size) => {
  it('lays every screen inside the window without anything over anything', async () => {
    const { stage } = await campTestStage(size), found: string[] = [];
    for (const [name, screen] of Object.entries(SCREENS)) { stage.show(screen); found.push(...faults(stage.host).map(fault => `${name}: ${fault}`)); }
    stage.dispose();
    expect(found).toEqual([]);
  });
});

describe('the camp', () => {
  it('draws its pictures, people and slots, and asks for them only when a screen needs them', async () => {
    const { stage, canvas, draw } = await campTestStage({ width: 1280, height: 720 });
    stage.show(SCREENS['choose']!); await draw();
    const pixels = canvas.getContext('2d').getImageData(0, 0, 1280, 720).data, colours = new Set<number>();
    for (let at = 0; at < pixels.length; at += 4 * 97) colours.add(pixels[at]! << 16 | pixels[at + 1]! << 8 | pixels[at + 2]!);
    expect(colours.size).toBeGreaterThan(100);
    const { pictures } = stage.back;
    expect([pictures.has('desk-night'), pictures.has('desk-dawn'), pictures.has('upright-night'), pictures.has('hello-night')]).toEqual([true, false, false, false]);
    stage.dispose();
  });

  it('keeps the place of the item slots until they have arrived, and then shows them', async () => {
    const size = { width: 1280, height: 720 }, late = await campTestStage({ ...size, slots: false }), whole = await campTestStage(size);
    const pixels = ({ canvas }: typeof late): Buffer => Buffer.from(canvas.getContext('2d').getImageData(0, 0, size.width, size.height).data);
    for (const { stage, draw } of [late, whole]) { stage.show(SCREENS['choose']!); await draw(); }
    expect(late.stage.host.controls()).toEqual(whole.stage.host.controls());
    expect(pixels(late).equals(pixels(whole))).toBe(false);
    await late.stage.wantSlots(); await late.draw();
    expect(pixels(late).equals(pixels(whole))).toBe(true);
    late.stage.dispose(); whole.stage.dispose();
  });

  it('is sized by the window\'s height, so a very wide one does not come too close', () => {
    // whole device pixels to a picture pixel, as on a window of the usual shape and the same height
    const drawn = (width: number, height: number) => { const size = campSize(width, height, 1); return campZoom('desk', size) * size.density; };
    expect([drawn(1920, 1080), drawn(1920, 950), drawn(2560, 1300)]).toEqual([3, 3, 4]);
    expect([drawn(3440, 1270), drawn(5120, 1830), drawn(5120, 1440), drawn(3840, 1080)]).toEqual([4, 5, 4, 3]);
  });

  it('goes on with trees at both sides of a window wider than its picture', async () => {
    const { stage, canvas, draw } = await campTestStage({ width: 5120, height: 1440 });
    stage.show(SCREENS['wait']!); await draw();
    const { data } = canvas.getContext('2d').getImageData(0, 700, 5120, 1), at = (x: number) => (data[x * 4]! << 16 | data[x * 4 + 1]! << 8 | data[x * 4 + 2]!), colours = (from: number) => new Set(Array.from({ length: 640 }, (_, n) => at(from + n))).size;
    expect(colours(0)).toBeGreaterThan(6);
    // the seams: 1280 picture pixels across, 800 of them painted
    for (const seam of [240 * 4, 1040 * 4]) for (let n = 0; n < 80; n += 4) expect(at(seam + n)).toBe(at(seam - 1 - n));
    stage.dispose();
  });

  it.each(Object.entries(WINDOWS))('leaves room for the account server\'s form in the card, inside the window: %s', async (_name, window) => {
    const { stage, draw } = await campTestStage(window), { width, height } = stage.host.design;
    for (const name of ['form', 'long form', 'form over the world']) {
      form.room = null; stage.show(SCREENS[name]!); await draw(); const room = form.room as CampFrameRoom | null;
      expect(room, name).not.toBeNull(); const { x, y, w, h, across } = room!;
      expect(across).toBe(width); expect(x, name).toBeGreaterThanOrEqual(0); expect(y, name).toBeGreaterThan(20); expect(x + w, name).toBeLessThanOrEqual(width); expect(y + h, name).toBeLessThanOrEqual(height); expect(w, name).toBeGreaterThan(300); expect(h, name).toBeGreaterThanOrEqual(86);
    }
    stage.dispose();
  });

  it('chooses with the mouse, the arrow keys and Enter', async () => {
    const { stage } = await campTestStage({ width: 1280, height: 720 }), deeds = chooseDeeds(), { host } = stage;
    stage.show(choose({}, deeds));
    expect(host.key({ key: 'ArrowRight' })).toBe(true); expect(deeds.select).toHaveBeenLastCalledWith(1);
    host.key({ key: 'Enter' }); expect(deeds.enter).toHaveBeenCalledOnce();
    const go = host.rectOf('go')!, point = { x: (go.x + go.w / 2) / 2, y: (go.y + go.h / 2) / 2 };
    host.pointer({ type: 'down', point, pointerId: 1, button: 0 }); host.pointer({ type: 'up', point, pointerId: 1, button: 0 });
    expect(deeds.enter).toHaveBeenCalledTimes(2);
    host.key({ key: 'Tab' }); expect(host.root.focus.current).not.toBeNull();
    stage.dispose();
  });

  it('offers what fits the chosen one: play here instead, bring back, or make somebody', async () => {
    const { stage } = await campTestStage({ width: 390, height: 844 }), deeds = chooseDeeds(), label = () => stage.host.controls().find(({ id }) => id === 'go');
    stage.show(choose({ characters: [{ ...wren, away: true }] }, deeds)); expect(label()).toMatchObject({ label: 'Play here instead', disabled: false });
    stage.show(choose({ selected: 2 }, deeds)); expect(label()?.label).toBe('Bring Odette back');
    stage.host.press('go'); expect(deeds.restore).toHaveBeenCalledOnce();
    stage.show(choose({ characters: [...six, gone], selected: 6 }, deeds)); expect(label()?.disabled).toBe(true);
    stage.show(choose({ characters: [], selected: 0 }, deeds)); stage.host.press('go'); expect(deeds.make).toHaveBeenCalledOnce();
    stage.show(choose({ away: true }, deeds)); expect(label()?.disabled).toBe(true);
    stage.dispose();
  });

  it('keeps everything behind an open box still, and closes it with Escape', async () => {
    const { stage } = await campTestStage({ width: 1280, height: 720 }), deeds = box(), under = chooseDeeds();
    stage.show(back => deleteScreen(choose({ selected: 1 }, under)(back), { character: tam, typed: written('Wilhel') }, deeds));
    expect(stage.host.controls().find(({ id }) => id === 'go')?.disabled).toBe(true);
    stage.host.press('go-box'); stage.host.key({ key: 'Enter' }); expect(deeds.go).not.toHaveBeenCalled();
    stage.host.key({ key: 'Escape' }); expect(deeds.cancel).toHaveBeenCalledOnce();
    stage.show(back => deleteScreen(choose({ selected: 1 }, under)(back), { character: tam, typed: written('wilhelmina longname ') }, deeds));
    stage.host.press('go-box'); expect(deeds.go).toHaveBeenCalledOnce();
    expect(under.enter).not.toHaveBeenCalled();
    stage.dispose();
  });

  it('writes a name with the keyboard, and creates only with a good one', async () => {
    const { stage } = await campTestStage({ width: 1280, height: 720 }), deeds = looksDeeds(), name = written();
    stage.show(make({ name }, deeds));
    expect(stage.host.writing).toBe(true);
    stage.host.key({ key: 'Enter' }); expect(deeds.save).not.toHaveBeenCalled();
    for (const letter of 'Mara') stage.host.root.text(letter);
    expect(name.snapshot().value).toBe('Mara');
    stage.host.key({ key: 'Enter' }); expect(deeds.save).toHaveBeenCalledOnce();
    stage.host.key({ key: 'Escape' }); expect(deeds.back).toHaveBeenCalledOnce();
    // a finger opens the letters itself
    const phone = await campTestStage({ width: 390, height: 844, touch: true });
    phone.stage.show(make({ name: written() })); expect(phone.stage.host.writing).toBe(false);
    stage.dispose(); phone.stage.dispose();
  });

  it('picks looks, turns the figure and changes clothes', async () => {
    const { stage } = await campTestStage({ width: 1280, height: 720 }), deeds = looksDeeds();
    stage.show(make({}, deeds)); const hair = choices.hairKind[2]!.kind;
    stage.host.press(`hairKind-${hair}`); expect(deeds.pick).toHaveBeenCalledWith('hairKind', hair);
    stage.host.press('turn-right'); expect(deeds.turn).toHaveBeenCalledWith(1);
    stage.host.press('tab-clothes'); expect(deeds.tab).toHaveBeenCalledWith('clothes');
    expect(turned('down', 1)).toBe('right'); expect(turned('down', -1)).toBe('left'); expect(turned('left', 1)).toBe('down');
    stage.dispose();
  });

  it('offers skin, hair colour, eyes and beards, and only the tabs with something to choose', async () => {
    const { stage } = await campTestStage({ width: 390, height: 844 }), deeds = looksDeeds(), ids = () => stage.host.controls().map(({ id }) => id);
    stage.show(make({ tab: 'body' }, deeds)); stage.host.press('skin-ebony'); expect(deeds.pick).toHaveBeenLastCalledWith('skin', 'ebony');
    stage.show(make({}, deeds)); stage.host.press('part-hairColour'); expect(deeds.part).toHaveBeenLastCalledWith('hairColour');
    stage.show(make({ part: 'hairColour' }, deeds)); stage.host.press('hairColour-teal'); expect(deeds.pick).toHaveBeenLastCalledWith('hairColour', 'teal');
    stage.show(make({ tab: 'face' }, deeds)); stage.host.press('eyes-violet'); expect(deeds.pick).toHaveBeenLastCalledWith('eyes', 'violet');
    // every choice is as large as a finger
    for (const tab of ['body', 'hair', 'face', 'clothes'] as const) for (const part of CAMP_TABS[tab]) {
      stage.show(make({ tab, part }, deeds)); const tiles = stage.host.controls().filter(({ id }) => id.startsWith(`${part}-`));
      expect(tiles).toHaveLength(choices[part].length); expect(tiles.filter(({ w, h }) => Math.min(w, h) < 44), part).toEqual([]);
    }
    // content from before the wardrobe has one skin, one pair of eyes and no beards
    stage.show(make({ tab: 'face', choices: { ...choices, skin: looksChoices(['light']), eyes: looksChoices(['natural']), beard: looksChoices(['none']) } }, deeds));
    expect(ids().filter(id => id.startsWith('tab-'))).toEqual(['tab-hair', 'tab-clothes']);
    stage.dispose();
  });

  it('leads to signing in, a new account and a lost password, and waits while the page opens', async () => {
    const { stage } = await campTestStage({ width: 844, height: 390 }), deeds = accountDeeds(), show = (model: object) => stage.show(back => accountScreen(back, { configured: true, version: 'Version 1.2.3', ...model }, deeds));
    show({}); for (const id of ['go', 'register', 'recover']) stage.host.press(id);
    expect([deeds.signIn, deeds.register, deeds.recover].map(deed => deed.mock.calls.length)).toEqual([1, 1, 1]);
    show({ busy: 'Opening the account page' }); for (const id of ['go', 'register', 'recover']) stage.host.press(id); stage.host.key({ key: 'Enter' });
    expect(deeds.signIn).toHaveBeenCalledOnce(); expect(deeds.register).toHaveBeenCalledOnce();
    show({ signedIn: 'wren_player' }); stage.host.key({ key: 'Enter' }); stage.host.press('out');
    expect(deeds.enter).toHaveBeenCalledOnce(); expect(deeds.signOut).toHaveBeenCalledOnce();
    stage.dispose();
  });

  it('checks names by the rules of the server', () => {
    expect(nameCheck('').why).toBe('Give a name first');
    expect(nameCheck('Al').note[0]).toBe('bad');
    expect(nameCheck("Mae's Farm")).toEqual({ note: ['good', '3 to 20 letters'] });
    expect(nameCheck('Zoë').why).toBe('Choose another name');
    expect(nameCheck('mara', { taken: 'Mara' }).note).toEqual(['bad', 'That name is taken']);
    expect(nameCheck('Mara', { away: true }).why).toBe('Waiting for the server');
    expect(nameTyped({ character: wren, typed: written('wren') })).toBe(true);
    expect(looksChoices(['farmer_white_brown', 'flicked_bob', 'hair_1_brown', 'hair_6_brown']).map(({ word }) => word)).toEqual(['White and brown', 'Flicked bob', 'Brown', 'Brown 2']);
  });

  it('draws one design point on one, two or three screen pixels', () => {
    expect(campSize(1280, 720, 1)).toEqual({ width: 1280, height: 720, density: 1 });
    expect(campSize(390, 844, 3)).toEqual({ width: 390, height: 844, density: 3 });
    expect(campSize(844, 390, 2)).toEqual({ width: 844, height: 390, density: 2 });
  });

  it('keeps the number of a skill clear of its name, and a face clear of an apple', () => {
    expect(skillFace('Farming', 14, 129)).toBe('text'); expect(skillFace('Journeyman', 22, 129)).toBe('small');
    const wears = { ...looks('mop', 'farmer_red'), worn: [], held: ['apple', 'hoe'] };
    expect(dressed(wears).held?.design).toBe(heldItemLook('hoe')?.design);
    expect(dressed({ ...wears, held: ['apple'] }).held).toBeUndefined();
  });
});
