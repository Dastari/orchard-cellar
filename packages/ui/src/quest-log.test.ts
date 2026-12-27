import { hearthFaceOfImage } from './hearth-font.js';
import { mkdirSync, writeFileSync } from 'node:fs';
import { createCanvas } from '@napi-rs/canvas';
import { beforeAll, afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { QuestLog, type QuestLogEntry } from './quest-log.js';
import { uiGameBookRect } from './kit/components/character-book.js';
import { uiTestArt } from './kit/lab/testing/art.js';
import { scrollUiElement } from './kit/layout/scroll.js';
import type { UiKitArt } from './kit/components/art.js';
import type { UiElement } from './kit/runtime/element.js';

let art: UiKitArt;
let glyphs: string[] = [];
function canvas(width: number, height: number) {
  const image = createCanvas(width, height), context = image.getContext('2d'), draw = context.drawImage.bind(context);
  context.drawImage = ((...args: Parameters<typeof context.drawImage>) => {
    const face = hearthFaceOfImage(args[0] as object); if (face) glyphs.push(face);
    return draw(...args);
  }) as typeof context.drawImage;
  return image;
}
beforeAll(async () => {
  art = await uiTestArt();
  vi.stubGlobal('document', { createElement: () => canvas(1, 1) });
});
afterAll(() => vi.unstubAllGlobals());
const logs: QuestLog[] = [];
afterEach(() => logs.splice(0).forEach(log => log.dispose()));
const quests: QuestLogEntry[] = Array.from({ length: 30 }, (_, index) => ({ id: `quest${index}`, title: `A long quest title ${index}`, summary: 'Find the important book and return it safely. '.repeat(30),
  state: index === 29 ? 'complete' : 'active', pinned: false, objectives: [{ label: 'Collect the important book', complete: false, progress: '0/1' }], rewards: [{ label: '1 gold', coin: 'gold' }, { label: '100 Explorer XP', track: 'explorer' }, { label: 'Fruit', itemKind: 'apple' }, { label: 'Seeds' }] }));
function fixture(entries = quests, width = 640, height = 400) {
  const setPinned = vi.fn(), drop = vi.fn(), close = vi.fn(), navigate = vi.fn(), log = new QuestLog(art, { setPinned, drop }, { onClose: close, onNavigate: navigate }); logs.push(log);
  log.update(entries); log.setBounds({ x: 4, y: 4, width: width - 8, height: height - 8 }, width, height); log.focus();
  return { log, setPinned, drop, close, navigate };
}
function node(log: QuestLog, id: string): UiElement { log.root.arrange(); return log.root.entries().find(entry => entry.element.id === id)!.element; }
function press(log: QuestLog, id: string) { const element = node(log, id); expect(element.disabled).toBe(false); log.root.focus.set(element); log.root.key({ key: 'Enter' }); }
function point(element: UiElement) { return { x: element.clip.x + element.clip.width / 2, y: element.clip.y + element.clip.height / 2 }; }
function click(log: QuestLog, element: UiElement, pointerId = 1) { const p = point(element); log.root.pointer({ type: 'down', point: p, pointerId, button: 0 }); log.root.pointer({ type: 'up', point: p, pointerId, button: 0 }); }
const row = (id: string) => `quests.row.${id}`;

describe('production quest log retained adapter (Quests chapter of the player book)', () => {
  it('uses the shared book composition and keeps list, focus, selection and scroll through authority updates/resizing', () => {
    const { log } = fixture(); const root = log.root;
    expect(root.scale).toBe(1); expect(node(log, 'game.quests').label).toBe('Quests');
    for (const chapter of ['character', 'look', 'skills', 'quests', 'statistics']) expect(node(log, `book.tab.${chapter}`).kind).toBe('tab');
    expect(node(log, 'quests.tab.open').label).toBe('Open 30'); expect(node(log, 'quests.tab.done').label).toBe('Done 0');
    // The quest that is ready to hand in stands on top, so it is the one that is open.
    expect(log.selectedQuest).toBe('quest29'); expect(root.focus.current?.id).toBe(row('quest29'));
    expect(log.select('missing')).toBe(false); expect(log.select('quest28')).toBe(true); log.focus(); root.arrange();
    const list = node(log, 'quests.list'); expect(list.scroll.y).toBeGreaterThan(0); expect(root.focus.current?.id).toBe(row('quest28'));
    expect(root.entries().filter(entry => entry.element.id.startsWith('quests.row.') && entry.element.clip.height > 0).length).toBeGreaterThanOrEqual(Math.floor(list.contentRect.height / 27));
    const focused = root.focus.current; log.update(quests.map(quest => ({ ...quest, pinned: true }))); log.setBounds({ x: 4, y: 4, width: 552, height: 352 }, 560, 360);
    expect(log.root).toBe(root); expect(node(log, 'quests.list')).toBe(list); expect(root.focus.current).toBe(focused); expect(log.selectedQuest).toBe('quest28');
    root.key({ key: 'ArrowUp' }); root.arrange(); expect(log.selectedQuest).toBe('quest27'); expect(root.focus.current?.id).toBe(row('quest27')); expect(node(log, 'quests.title').label).toContain('A long quest title 27');
    root.key({ key: 'End' }); root.arrange(); expect(log.selectedQuest).toBe('quest28');
    root.key({ key: 'Home' }); root.arrange(); expect(log.selectedQuest).toBe('quest29');
  });

  const entries: QuestLogEntry[] = [
    { ...quests[0]!, id: 'old', state: 'done', title: 'A Warm Coat', giver: 'Marlow', when: '3 days ago' }, { ...quests[0]!, id: 'other', title: 'Another' },
    { ...quests[0]!, id: 'cellar', title: 'From Orchard to Cellar', giver: 'Marlow', pinned: true, objectives: [{ label: 'Press', complete: true, progress: '3/3' }, { label: 'Age', complete: false, progress: '0/1' }, { label: 'Sell', complete: false }] },
    { ...quests[0]!, id: 'ready', state: 'complete', title: 'First Harvest', giver: 'Marlow' }];
  const rows = (log: QuestLog) => { log.root.arrange(); return log.root.entries().map(({ element }) => element.id).filter(id => id.startsWith('quests.row.')); };
  it('puts what is ready on top, then what the player follows, then the rest, and finished quests behind a tab of their own', () => {
    const { log } = fixture(entries);
    expect(rows(log)).toEqual([row('ready'), row('cellar'), row('other')]);
    expect(node(log, row('ready')).label).toContain('Hand in to Marlow'); expect(node(log, 'quests.next').label).toBe('Hand in to Marlow');
    // The next step stands on the row and first on the quest's page.
    expect(node(log, row('cellar')).label).toBe('From Orchard to Cellar, Age, 0/1');
    click(log, node(log, row('cellar'))); expect(log.selectedQuest).toBe('cellar'); expect(node(log, 'quests.next').label).toBe('Age, 0/1');
    expect(node(log, 'quests.title').label).toBe('From Orchard to Cellar, from Marlow'); expect(node(log, 'quests.steps').label).toBe('All steps: 1 of 3');
    expect([0, 1, 2].map(index => node(log, `quests.step.${index}`).label)).toEqual(['Press, 3/3, done', 'Age, 0/1', 'Sell']);
    expect([0, 1, 2, 3].map(index => node(log, `quests.reward.${index}`).label)).toEqual(['1 gold', '100 Explorer XP', 'Fruit', 'Seeds']);
    press(log, 'quests.tab.done'); expect(rows(log)).toEqual([row('old')]); expect(log.selectedQuest).toBe('old');
    expect(node(log, row('old')).label).toBe('A Warm Coat, For Marlow, 3 days ago'); expect(node(log, 'quests.next').label).toBe('Done, 3 days ago');
    // Nothing is left to follow or to give up.
    expect(log.root.entries().some(({ element }) => ['quests.pin', 'quests.drop'].includes(element.id))).toBe(false);
    log.root.key({ key: 'PageUp' }); expect(rows(log)).toHaveLength(3);
    expect(log.select('old')).toBe(true); expect(rows(log)).toEqual([row('old')]);
  });

  it('speaks of the compass only to those who carry one that knows the place of the quest they follow', () => {
    const said = (compass: boolean, pinned: boolean) => { const { log } = fixture([{ ...entries[2]!, pinned, compass }]); log.root.arrange(); return log.root.entries().some(({ element }) => element.id === 'quests.compass'); };
    expect(said(true, true)).toBe(true); expect(said(false, true)).toBe(false); expect(said(true, false)).toBe(false);
  });

  it('opens the quest as a page of its own on a phone, and Escape goes back to the list before it closes the book', () => {
    const { log, close } = fixture(entries, 390, 797); const has = (id: string) => { log.root.arrange(); return log.root.entries().some(({ element }) => element.id === id); };
    expect(has('quests.details')).toBe(false); expect(node(log, row('cellar')).rect.height).toBeGreaterThanOrEqual(44);
    click(log, node(log, row('cellar'))); expect(has('quests.details')).toBe(true); expect(has('quests.list')).toBe(false);
    log.root.key({ key: 'Escape' }); expect(close).not.toHaveBeenCalled(); expect(has('quests.list')).toBe(true); expect(log.root.focus.current?.id).toBe(row('cellar'));
    log.root.key({ key: 'Escape' }); expect(close).toHaveBeenCalledOnce();
  });

  it('sends pin/abandon once on release or keyboard, using latest authoritative pinned state', () => {
    const { log, setPinned, drop } = fixture(); log.select('quest29'); log.root.arrange();
    expect(node(log, 'quests.pin').props['label']).toBe('Follow');
    const p = point(node(log, 'quests.pin'));
    log.root.pointer({ type: 'down', point: p, pointerId: 1, button: 0 }); expect(setPinned).not.toHaveBeenCalled();
    log.root.pointer({ type: 'up', point: p, pointerId: 1, button: 0 }); expect(setPinned).toHaveBeenCalledExactlyOnceWith('quest29', true);
    log.update(quests.map(quest => ({ ...quest, pinned: true })));
    expect(node(log, 'quests.pin').props['label']).toBe('Stop following');
    press(log, 'quests.pin'); expect(setPinned).toHaveBeenLastCalledWith('quest29', false);
    press(log, 'quests.drop'); expect(drop).not.toHaveBeenCalled();
    press(log, 'quests.confirm'); expect(drop).toHaveBeenCalledExactlyOnceWith('quest29');
  });

  it.each([[320, 180], [320, 568], [390, 797], [844, 390]])(
    'keeps confirmation visible and separate from repeated taps at %i by %i', (width, height) => {
      const { log, drop, setPinned } = fixture(quests.slice(0, 29), width, height);
      const root = log.root; log.select('quest0');
      const touch = (type: 'down' | 'move' | 'up', position: { x: number; y: number }) =>
        root.pointer({ type, point: position, pointerId: 5, button: 0, pointerType: 'touch', isPrimary: true });
      const tap = (position: { x: number; y: number }) => { touch('down', position); touch('up', position); };
      const trigger = node(log, 'quests.drop');
      const pin = node(log, 'quests.pin');
      expect(trigger.rect.height).toBeGreaterThanOrEqual(width > height ? 24 : 42);
      expect(trigger.rect.x - pin.rect.x - pin.rect.width).toBeGreaterThanOrEqual(8);
      const original = point(trigger);
      tap(original);
      const confirm = node(log, 'quests.confirm'), cancel = node(log, 'quests.cancel');
      expect(root.focus.current).toBe(cancel);
      for (const button of [confirm, cancel]) {
        expect(button.clip).toEqual(button.rect);
        expect(button.rect.height).toBe(trigger.rect.height);
        expect(button.rect.width).toBeGreaterThanOrEqual(72);
      }
      // Neither the button that asks nor the one that follows lies under the one that gives up.
      expect(confirm.rect.y + confirm.rect.height).toBeLessThan(trigger.rect.y);
      const image = canvas(width, height);
      glyphs = [];
      log.draw(image.getContext('2d') as unknown as CanvasRenderingContext2D);
      expect(glyphs).toContain('text');
      const directory = process.env['ORCHARD_QUEST_HELP_EVIDENCE'];
      if (directory) { mkdirSync(directory, { recursive: true }); writeFileSync(`${directory}/quest-confirm-${width}x${height}.png`, image.toBuffer('image/png')); }
      tap(original);
      expect(drop).not.toHaveBeenCalled();
      // On short screens the second tap may reach Cancel. Start fresh either way.
      log.focus();
      tap(original);
      const target = point(node(log, 'quests.confirm'));
      touch('down', target); for (const type of ['move', 'up'] as const) touch(type, { ...target, y: target.y - trigger.rect.height });
      expect(drop).not.toHaveBeenCalled();
      tap(point(node(log, 'quests.cancel')));
      expect(drop).not.toHaveBeenCalled();
      tap(original);
      const commit = point(node(log, 'quests.confirm'));
      tap(commit);
      tap(commit);
      expect(drop).toHaveBeenCalledExactlyOnceWith('quest0');
      expect(setPinned).not.toHaveBeenCalled();
    },
  );

  it('cancels with Escape, ignores key repeat and retires confirmation when the quest changes', () => {
    const { log, drop, close } = fixture(quests.slice(0, 29));
    press(log, 'quests.drop'); log.root.arrange();
    expect(log.root.focus.current?.id).toBe('quests.cancel');
    log.root.key({ key: 'Escape' }); log.root.arrange();
    expect(close).not.toHaveBeenCalled();
    expect(log.root.focus.current?.id).toBe('quests.drop');
    press(log, 'quests.drop');
    const confirm = node(log, 'quests.confirm');
    log.root.focus.set(confirm);
    log.root.key({ key: 'Enter', repeat: true });
    const p = point(confirm);
    log.root.pointer({ type: 'down', point: p, pointerId: 1, button: 0 });
    log.update(quests.slice(1, 29));
    log.root.pointer({ type: 'up', point: p, pointerId: 1, button: 0 });
    expect(log.selectedQuest).toBe('quest1');
    expect(drop).not.toHaveBeenCalled();
    expect(node(log, 'quests.drop').disabled).toBe(false);
  });

  it('retires captured actions when their quest disappears, handles empty data and cancellation', () => {
    const { log, drop } = fixture(quests.slice(0, 29)); const p = point(node(log, 'quests.drop'));
    log.root.pointer({ type: 'down', point: p, pointerId: 1, button: 0 });
    log.update(quests.slice(1, 29)); log.root.pointer({ type: 'up', point: p, pointerId: 1, button: 0 }); expect(drop).not.toHaveBeenCalled();
    expect(log.selectedQuest).toBe('quest1');
    const next = point(node(log, 'quests.drop'));
    log.root.pointer({ type: 'down', point: next, pointerId: 2, button: 0 }); log.root.pointer({ type: 'cancel', point: next, pointerId: 2, button: 0 });
    expect(drop).not.toHaveBeenCalled(); log.update([]); log.root.arrange(); expect(log.selectedQuest).toBeNull();
    expect(log.root.entries().some(({ element }) => ['quests.pin', 'quests.drop', 'quests.details'].includes(element.id))).toBe(false);
    expect(node(log, 'quests.note').label).toBe('New quests you take are written here.');
  });

  it('never lets a captured row release select a different quest after an authoritative reorder, and accepts a fresh gesture', () => {
    const { log, setPinned, drop } = fixture(quests.slice(0, 3));
    const pressed = node(log, row('quest1')), p = point(pressed);
    expect(log.root.pointer({ type: 'down', point: p, pointerId: 7, button: 0 })).toBe(true);
    log.update([quests[0]!, quests[2]!, quests[1]!]); log.root.arrange();
    // Rows are retained per quest: the pressed row now sits lower, so the release lands outside it.
    expect(node(log, row('quest1'))).toBe(pressed); expect(pressed.clip.y).toBeGreaterThan(p.y);
    expect(log.root.pointer({ type: 'up', point: p, pointerId: 7, button: 0 })).toBe(true);
    expect(log.selectedQuest).toBe('quest0'); expect(setPinned).not.toHaveBeenCalled(); expect(drop).not.toHaveBeenCalled();
    log.root.pointer({ type: 'down', point: p, pointerId: 7, button: 0 });
    log.root.pointer({ type: 'up', point: p, pointerId: 7, button: 0 });
    expect(log.selectedQuest).toBe('quest2'); press(log, 'quests.pin');
    expect(setPinned).toHaveBeenCalledExactlyOnceWith('quest2', true);
  });

  it('keeps detail scroll across progress updates and resets it for a deep link', () => {
    const { log } = fixture(); log.select('quest0'); const details = node(log, 'quests.details'); scrollUiElement(details, 0, 60); log.root.arrange();
    expect(details.scroll.y).toBeGreaterThan(0);
    log.update(quests.map(quest => ({ ...quest, objectives: [{ label: 'Collect the important book', complete: true, progress: '1/1' }] })));
    log.root.arrange(); expect(details.scroll.y).toBeGreaterThan(0);
    log.select('quest1'); log.root.arrange(); expect(details.scroll.y).toBe(0);
  });

  it('keeps quest actions reachable in a short 320 by 180 viewport', () => {
    const { log } = fixture(quests, 320, 180);
    for (const id of ['quests.list', row('quest0'), 'quests.pin', 'quests.drop']) {
      const action = node(log, id); expect(action.clip).toEqual(action.rect); expect(action.clip.height).toBeGreaterThan(0);
      expect(action.rect.y + action.rect.height).toBeLessThanOrEqual(180); expect(action.rect.x + action.rect.width).toBeLessThanOrEqual(320);
    }
  });

  it('keeps the book in its one place, ignores edge drags and keeps actions reachable across viewport resizing', () => {
    const { log, setPinned, drop } = fixture(quests, 320, 180);
    const check = (viewport: { width: number; height: number }) => {
      const book = node(log, 'game.quests.host').rect;
      expect(book.x).toBeGreaterThanOrEqual(0); expect(book.y).toBeGreaterThanOrEqual(0);
      expect(book.x + book.width).toBeLessThanOrEqual(viewport.width); expect(book.y + book.height).toBeLessThanOrEqual(viewport.height);
      // The book has one place for all its pages, whatever room the host has in mind.
      expect(book).toEqual(uiGameBookRect(viewport.width, viewport.height));
      for (const id of ['quests.list', 'quests.pin', 'quests.drop']) {
        const control = node(log, id);
        expect(control.clip).toEqual(control.rect); expect(control.clip.height).toBeGreaterThan(0);
        expect(control.rect.y + control.rect.height).toBeLessThanOrEqual(book.y + book.height);
        expect(control.rect.x + control.rect.width).toBeLessThanOrEqual(book.x + book.width);
      }
      return book;
    };
    const compact = { x: 4, y: 4, width: 312, height: 172 };
    const before = check({ width: 320, height: 180 });
    for (const [pointerId, point] of [{ x: 308, y: 168 }, { x: 12, y: 168 }, { x: 160, y: 174 }].entries()) {
      log.root.pointer({ type: 'down', point, pointerId, button: 0 });
      log.root.pointer({ type: 'move', point: { x: point.x + 40, y: point.y + 40 }, pointerId, button: 0 });
      log.root.pointer({ type: 'up', point: { x: point.x + 40, y: point.y + 40 }, pointerId, button: 0 });
      expect(check({ width: 320, height: 180 })).toEqual(before);
    }
    expect(setPinned).not.toHaveBeenCalled(); expect(drop).not.toHaveBeenCalled();
    const wide = { x: 200, y: 100, width: 400, height: 400 };
    log.setBounds(wide, 800, 600); expect(check({ width: 800, height: 600 }).width).toBe(616);
    log.setBounds(compact, 320, 180); expect(check({ width: 320, height: 180 })).toEqual(before);
    const action = point(node(log, 'quests.pin'));
    log.root.pointer({ type: 'down', point: action, pointerId: 10, button: 0 });
    log.root.pointer({ type: 'up', point: action, pointerId: 10, button: 0 });
    expect(setPinned).toHaveBeenCalledExactlyOnceWith('quest29', true);
  });

  it('returns close and chapter navigation to the host and reopens/focuses the same root', () => {
    const { log, close, navigate } = fixture(); const root = log.root;
    const x = root.entries().find(entry => entry.element.kind === 'button' && entry.element.label === 'Close book')!.element;
    root.focus.set(x); root.key({ key: 'Enter' }); expect(close).toHaveBeenCalledOnce();
    root.key({ key: 'Escape' }); expect(close).toHaveBeenCalledTimes(2);
    press(log, 'book.tab.quests'); expect(navigate).not.toHaveBeenCalled();
    press(log, 'book.tab.character'); expect(navigate).toHaveBeenCalledExactlyOnceWith('character');
    click(log, node(log, 'book.tab.statistics'), 3); expect(navigate).toHaveBeenLastCalledWith('statistics');
    log.focus(); expect(log.root).toBe(root); expect(root.focus.current?.id).toBe(row('quest29'));
    log.dispose(); expect(root.disposed).toBe(true);
  });

  it('orders keyboard focus: chapter tabs, close, quest rows, then the selected quest actions', () => {
    const { log } = fixture(quests.slice(0, 2)); const root = log.root; press(log, 'book.tab.quests'); root.focus.set(node(log, 'book.tab.character'));
    const order: string[] = ['book.tab.character'];
    for (let index = 0; index < 12; index++) { root.key({ key: 'Tab' }); const current = root.focus.current!; order.push(current.kind === 'button' && current.label === 'Close book' ? 'close' : current.id); }
    expect(order).toEqual(['book.tab.character', 'book.tab.look', 'book.tab.skills', 'book.tab.quests', 'book.tab.statistics', 'book.tab.standing', 'close', 'quests.tab.open', 'quests.tab.done', row('quest0'), row('quest1'), 'quests.pin', 'quests.drop']);
  });

  it.each(['active', 'complete', 'empty'] as const)('draws %s real-art state at compact/wide scales 1/2/3 and fractional DPR in the book fonts', state => {
    for (const width of [320, 640]) for (const scale of [1, 2, 3]) for (const dpr of [1, 1.25]) {
      const height = width === 320 ? 240 : 400;
      const { log } = fixture(state === 'empty' ? [] : quests, width, height);
      if (state === 'complete') log.select('quest29');
      const image = canvas(Math.round(width * scale * dpr), Math.round(height * scale * dpr)), ctx = image.getContext('2d'); ctx.scale(scale * dpr, scale * dpr);
      glyphs = []; log.draw(ctx as unknown as CanvasRenderingContext2D);
      // Page headings use the title face; everything else the reading face.
      expect(glyphs).toContain('text'); if (state !== 'empty' && width !== 320) expect(glyphs).toContain('title');
      for (const id of state === 'empty' || width === 320 ? [] : ['quests.pin', 'quests.drop']) { const action = node(log, id); expect(action.clip.height).toBe(action.rect.height); expect(action.clip.width).toBe(action.rect.width); }
      expect(log.root.scale).toBe(1);
      const directory = process.env['ORCHARD_QUEST_HELP_EVIDENCE']; if (directory && dpr === 1.25) { mkdirSync(directory, { recursive: true }); writeFileSync(`${directory}/quests-${state}-${width}-scale${scale}.png`, image.toBuffer('image/png')); }
    }
  });
});
