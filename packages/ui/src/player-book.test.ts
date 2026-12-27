import { SKILL_NODE_DEFINITIONS, bootstrapContentRegistry, runtimePlayerAppearanceCatalog } from '@orchard/sim';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { CharacterScreen, type CharacterScreenModel } from './character-screen.js';
import type { UiKitArt } from './kit/components/art.js';
import { UI_GAME_BOOK_CHAPTERS, uiGameBookRect } from './kit/components/character-book.js';
import { uiTestArt } from './kit/lab/testing/art.js';
import type { UiRoot } from './kit/runtime/root.js';
import { QuestLog } from './quest-log.js';
import { SkillTreeUi } from './skill-tree-ui.js';
import { StatisticsScreen } from './statistics-screen.js';

let art: UiKitArt;
beforeAll(async () => { art = await uiTestArt(); });
const screens: { dispose(): void }[] = [];
afterEach(() => { screens.splice(0).forEach(screen => screen.dispose()); });
const mop = { hairKind: 'mop', shirtKind: 'farmer_green', pantsKind: 'farmer_white_brown', shoesKind: 'brown', hairColour: 'brown', skin: 'light', eyes: 'natural', beard: 'none' };
const model: CharacterScreenModel = { playerId: 'self', displayName: 'Mara', appearance: mop, appearanceCatalog: runtimePlayerAppearanceCatalog(bootstrapContentRegistry())!,
  baseAttributes: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 }, resolvedAttributes: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 },
  health: 1, maxHealth: 1, mana: 1, maxMana: 1, vigour: 1, maxVigour: 1, tracks: [], effects: [], equipment: [] };
const player = (setAppearance = vi.fn<(_: CharacterScreenModel['appearance']) => void>()) => { const screen = new CharacterScreen(art, { setAppearance }, () => {}, () => {}, { onClose: () => {} }); screens.push(screen); return screen; };
/** Every chapter with its page open, by the screen that shows it in the game. */
const PAGES: Readonly<Record<(typeof UI_GAME_BOOK_CHAPTERS)[number]['id'], () => { readonly root: UiRoot; setBounds(frame: { x: number; y: number; width: number; height: number }, width: number, height: number): void }>> = {
  character: () => { const screen = player(); screen.update(model); return screen; },
  standing: () => { const screen = player(); screen.open('standing'); screen.update({ ...model, standing: [{ name: 'Willowharbour', word: 'Friend', icon: 'item:fishing_smack', friendBenefit: 'Visit at night.', hint: 'Help at the inn.' }] }); return screen; },
  look: () => { const screen = player(); screen.open('look'); screen.update(model); return screen; },
  skills: () => { const screen = new SkillTreeUi(art, { purchase: () => {}, reset: () => {} }, { points: () => 6, onClose: () => {} }); screens.push(screen); screen.update({ nodes: SKILL_NODE_DEFINITIONS, tracks: [], ranks: [], balanceBronze: 0n }); return screen; },
  quests: () => { const screen = new QuestLog(art, { setPinned: () => {}, drop: () => {} }, { onClose: () => {} }); screens.push(screen); return screen; },
  statistics: () => { const screen = new StatisticsScreen(art, { onClose: () => {} }); screens.push(screen); screen.update({ statistics: [] }); return screen; },
};

describe('the player\'s book', () => {
  it.each([['desktop', 640, 360], ['large window', 960, 540], ['smallest window', 480, 270], ['lying phone', 844, 390], ['phone', 390, 797], ['low phone', 360, 640]] as const)(
    'is one book of one size on a %s: turning a page moves neither its cover, its tabs nor its close button', (_, width, height) => {
      const laid = UI_GAME_BOOK_CHAPTERS.map(({ id }) => {
        const screen = PAGES[id](); screen.setBounds({ x: 12, y: 20, width: 300, height: 200 }, width, height); screen.root.arrange();
        const all = screen.root.entries().map(({ element }) => element), cover = all.find(({ kind }) => kind === 'frame')!, tabs = UI_GAME_BOOK_CHAPTERS.map(chapter => all.find(element => element.id === `book.tab.${chapter.id}`)!.rect);
        return { cover: cover.rect, tabs, close: all.find(({ label }) => label === 'Close book')!.rect };
      });
      const [first] = laid; for (const page of laid) expect(page).toEqual(first);
      const { x, width: wide, y, height: high } = uiGameBookRect(width, height);
      expect(first!.cover.x).toBeGreaterThanOrEqual(x); expect(first!.cover.x + first!.cover.width).toBeLessThanOrEqual(x + wide);
      expect(Math.min(...first!.tabs.map(tab => tab.y))).toBeGreaterThanOrEqual(y); expect(first!.cover.y + first!.cover.height).toBe(y + high);
      expect(x).toBeGreaterThanOrEqual(0); expect(y).toBeGreaterThanOrEqual(0); expect(x + wide).toBeLessThanOrEqual(width); expect(y + high).toBeLessThanOrEqual(height);
    });

  it('turns from a friend to a place where you can make amends, with only the last deed remembered there', () => {
    const screen = player();
    screen.open('standing');
    screen.update({ ...model, standing: [
      { name: 'Willowharbour', word: 'Friend', icon: 'item:fishing_smack', friendBenefit: 'Visit at night.', hint: 'Help at the inn.', last: 'work' },
      { name: 'The castle', word: 'Unwelcome', icon: 'item:crown', friendBenefit: 'Visit at night.', hint: 'Stand watch.', last: 'broke_out' },
    ] });
    screen.setBounds({ x: 0, y: 0, width: 640, height: 360 }, 640, 360);
    const read = () => { screen.root.arrange(); return screen.root.entries().map(({ element }) => element); };
    expect(read().find(e => e.id === 'standing.deed')?.label).toBe('You finished a job for the inn.');
    screen.root.focus.set(read().find(e => e.id === 'standing.1')!, 'keyboard');
    screen.root.key({ key: 'Enter' });
    const page = read();
    expect(page.find(e => e.id === 'standing.deed')?.label).toBe('You broke out of the cell.');
    expect(page.find(e => e.id === 'standing.note.Open to you')?.label).toContain('main quest');
    expect(page.find(e => e.id === 'standing.note.Next · Stranger')?.label).toContain('honest work');
    expect(page.filter(e => e.id.startsWith('standing.word.')).map(e => e.label)).toEqual(['Unwelcome', 'Stranger', 'Known', 'Friend', 'One of ours']);
    expect(page.some(e => e.id === 'standing.2')).toBe(false);
  });

  it('undoes back to the look at opening after a visit to other pages, and to the newer one after it was closed', () => {
    const set = vi.fn<(_: CharacterScreenModel['appearance']) => void>(), screen = player(set), quiff = { ...mop, hairKind: 'quiff' };
    const press = (id: string) => { screen.root.arrange(); screen.root.focus.set(screen.root.entries().find(({ element }) => element.id === id)!.element, 'keyboard'); screen.root.key({ key: 'Enter' }); };
    const show = (look: CharacterScreenModel['appearance']) => { screen.open('look'); screen.update({ ...model, appearance: look }); screen.setBounds({ x: 0, y: 0, width: 640, height: 360 }, 640, 360); };
    show(mop); press('look.hairKind.quiff'); expect(set).toHaveBeenLastCalledWith(quiff);
    // To the Character page and back in the same window, then to the Quests, which another screen shows.
    screen.open('character'); expect(screen.shown).toEqual(quiff); show(quiff);
    screen.update(null); show(quiff); press('look.undo'); expect(set).toHaveBeenLastCalledWith(mop);
    screen.closed(); show(quiff); screen.root.arrange();
    expect(screen.root.entries().find(({ element }) => element.id === 'look.undo')!.element.disabled).toBe(true);
  });
});

it('shows a guild’s own ranks and benefits on its Standing page', () => {
  const screen = player();
  screen.open('standing');
  screen.update({ ...model, standing: [{ name: 'Ashguard', word: 'Recruit', icon: 'item:hearth_common_shield',
    ranks: ['Recruit', 'Guard'], hint: '70 standing', friendBenefit: 'Your bed' }] });
  screen.setBounds({ x: 0, y: 0, width: 640, height: 360 }, 640, 360);
  screen.root.arrange();
  const entries = screen.root.entries().map(({ element }) => element);
  expect(entries.filter(e => e.id.startsWith('standing.word.')).map(e => e.label)).toEqual(['Recruit', 'Guard']);
  expect(entries.find(e => e.id === 'standing.note.Your standing')?.label).toBe('70 standing');
  expect(entries.find(e => e.id === 'standing.note.Open to you')?.label).toBe('Your bed');
});
