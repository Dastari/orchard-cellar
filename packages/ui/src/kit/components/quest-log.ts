import type { QuestLogCallbacks, QuestLogEntry, QuestLogReward } from '../../quest-log.js';
import { measurePixelText, wrapPixelText } from '../../pixel-ui.js';
import type { UiRect } from '../../geometry.js';
import type { UiElement } from '../runtime/element.js';
import { paintUiSkin, type UiKitArt } from './art.js';
import { uiBookHost, type BookLeaves, type UiBookHostElement } from './book/host.js';
import { BOOK_GOOD, BOOK_PAPER, bookText, paintQuestFlag } from './book/paint.js';
import { bookButton, bookHeading, bookScroll, bookScrollWidth, bookSpot, bookTabs } from './book/parts.js';
import { uiGameBookPage, type UiGameBookNavigation, type UiGameBookPage } from './character-book.js';
import { paintUiCheck, paintUiHeading, paintUiHeadingRule, paintUiKitIcon, paintUiRowWash, paintUiStrip, type UiKitIconName } from './parts.js';
import type { SkillPart } from './skills/stage.js';

export interface UiQuestLogOptions extends QuestLogCallbacks, UiGameBookNavigation {
  readonly entries: readonly QuestLogEntry[]; readonly selected?: string | null;
  /** Leaf size; defaults to the approved desktop spread. */
  readonly page?: UiGameBookPage;
  /** The picture of a reward: an item or a profession. Coins are the kit's own. */
  readonly renderReward?: (context: CanvasRenderingContext2D, bounds: UiRect, reward: QuestLogReward) => void;
}
export interface UiQuestLogElement extends UiElement {
  select(id: string): boolean; updateQuests(entries: readonly QuestLogEntry[]): void;
  focusQuests(): void; setBookPage(page: UiGameBookPage): void;
  readonly selectedQuest: string | null;
}
type Tab = 'open' | 'done';
type Context = CanvasRenderingContext2D;
const { muted: MUTED, text: INK } = BOOK_PAPER, LINE = 10;
/** Longer progress ("1/3 Apple, 0/2 Pear") gets lines of its own instead of crushing the words beside it. */
const SHORT = 7;
const isDone = (quest: QuestLogEntry) => quest.state === 'done', isReady = (quest: QuestLogEntry) => quest.state === 'complete';
const nextOf = (quest: QuestLogEntry) => quest.state !== 'active' ? undefined : quest.objectives.find(objective => !objective.complete);
const handIn = (quest: QuestLogEntry) => quest.giver ? `Hand in to ${quest.giver}` : 'Ready to hand in';

/** Quests chapter of the player's book: what is open on the left leaf, with the quests that are ready on top and those the player follows
 * next, or what is done; on the right one the chosen quest with its next step first. On a phone the list and the quest are two pages. */
export function uiQuestLog(options: UiQuestLogOptions): UiQuestLogElement {
  let { entries } = options, page = options.page ?? uiGameBookPage(640, 400), tab: Tab = 'open', key = '', asking: string | null = null;
  /** On a phone: the quest is open, not the list. */ let opened = false;
  const chosen: Record<Tab, string | null> = { open: options.selected ?? null, done: null };
  const groups = (): readonly (readonly [string, readonly QuestLogEntry[]])[] => tab === 'done' ? [['', entries.filter(isDone)]] as const : ([
    ['Ready to hand in', entries.filter(isReady)], ['You follow', entries.filter(quest => quest.state === 'active' && quest.pinned)], ['Also open', entries.filter(quest => quest.state === 'active' && !quest.pinned)]] as const).filter(([, all]) => all.length > 0);
  const listed = () => groups().flatMap(([, all]) => all), current = () => entries.find(entry => entry.id === chosen[tab]);

  const row = (quest: QuestLogEntry, y: number, w: number, h: number): SkillPart => {
    const next = nextOf(quest), under = isDone(quest) ? quest.giver ? `For ${quest.giver}` : '' : isReady(quest) ? handIn(quest) : next?.label ?? '', right = isDone(quest) ? quest.when ?? '' : next?.progress && next.progress.length <= SHORT ? next.progress : '';
    return bookSpot(`quests.row.${quest.id}`, [quest.title, under, right].filter(Boolean).join(', '), { x: 0, y, width: w, height: h }, (context, art, state) => {
      paintUiRowWash(context, { x: 0, y: 0, width: w, height: h - 1 }, { ...state, selected: !page.single && chosen[tab] === quest.id }); const middle = Math.floor(h / 2);
      if (quest.state === 'active') paintQuestFlag(context, 6, middle - 8, quest.pinned); else paintUiKitIcon(context, art, 'check', 6, middle - 6, BOOK_GOOD);
      bookText(context, art, quest.title, 22, middle - 11, { font: 'bold', room: w - 28 }); const wide = right ? bookText(context, art, right, w - 6, middle + 1, { color: MUTED, align: 'right' }) + 8 : 0; bookText(context, art, under, 22, middle + 1, { color: isReady(quest) ? BOOK_GOOD : MUTED, room: w - 28 - wide });
      if (page.single) { context.fillStyle = '#dcb98a'; context.fillRect(22, h - .5, w - 22, .5); }
    }, { press: () => activate(quest.id, true), group: 'quests.rows', props: { selected: chosen[tab] === quest.id } });
  };
  const list = (r: UiRect, step: number): SkillPart => {
    const all = groups(), high = all.reduce((sum, [name, quests]) => sum + (name ? 15 : 0) + quests.length * step, 0), note = listed().length === 0 ? tab === 'done' ? 'What you finish is written here.' : 'New quests you take are written here.' : tab === 'open' && listed().length === 1 && high + 20 <= r.height ? 'New quests you take are written here.' : '', w = bookScrollWidth(r, high), parts: SkillPart[] = []; let y = 0;
    for (const [name, quests] of all) { if (name) { parts.push(bookHeading(`quests.group.${name}`, 0, y, w, name)); y += 13; } for (const quest of quests) { parts.push(row(quest, y, w, step)); y += step; } if (name) y += 2; }
    if (note) parts.push(bookSpot('quests.note', note, { x: 0, y: y + (y ? 8 : 4), width: w, height: 12 }, (context, art) => { bookText(context, art, note, 2, 2, { color: MUTED, room: w - 2 }); }));
    return bookScroll('quests.list', tab === 'done' ? 'Finished quests' : 'Open quests', r, high, parts);
  };

  /** The chosen quest from top to bottom, written for one width. */
  const story = (quest: QuestLogEntry, w: number): { readonly parts: readonly SkillPart[]; readonly high: number } => {
    const parts: SkillPart[] = [], done = isDone(quest), next = nextOf(quest); let y = 0;
    const put = (key: string, label: string, height: number, paint: (context: Context, art: UiKitArt) => void, gap = 0): void => { parts.push(bookSpot(`quests.${key}`, label, { x: 0, y, width: w, height }, paint)); y += height + gap; };
    const lines = (text: string, room: number, font: 'body' | 'bold' | 'header' = 'body') => text ? wrapPixelText(text, Math.max(12, room), 1, font) : [];
    const heading = (key: string, title: string, icon: UiKitIconName, right?: string): void => put(key, right ? `${title}: ${right}` : title, 13, (context, art) => { paintUiHeading(context, art, BOOK_PAPER, 0, 0, w, title, { icon, ...(right ? { right } : {}) }); });
    const title = lines(quest.title, w - 4, 'header'); put('title', quest.giver ? `${quest.title}, from ${quest.giver}` : quest.title, title.length * 14 + (quest.giver ? 13 : 2) + 7, (context, art) => {
      title.forEach((line, index) => bookText(context, art, line, w / 2, index * 14, { font: 'header', align: 'center' })); let top = title.length * 14; if (quest.giver) { bookText(context, art, `From ${quest.giver}`, w / 2, top + 2, { color: MUTED, align: 'center' }); top += 11; } paintUiHeadingRule(context, 8, top + 3, w - 16); });
    // What to do now, before everything else.
    const count = next?.progress ?? '', brief = count.length <= SHORT, words = done ? [quest.when ? `Done, ${quest.when}` : 'Done'] : lines(next ? next.label : handIn(quest), w - 30 - (brief ? measurePixelText(count, 1, 'bold') + 6 : 0), 'bold'), more = brief ? [] : lines(count, w - 30);
    put('next', words.join(' ') + (count ? `, ${count}` : ''), 12 + (words.length + more.length) * LINE, (context, art) => { paintUiStrip(context, art, { x: 0, y: 0, width: w, height: 12 + (words.length + more.length) * LINE }, done ? 'working' : next ? 'needs' : 'ready', false, next ? 'right' : 'check');
      words.forEach((line, index) => bookText(context, art, line, 21, 6 + index * LINE, { font: 'bold' })); more.forEach((line, index) => bookText(context, art, line, 21, 6 + (words.length + index) * LINE)); if (brief && count) bookText(context, art, count, w - 7, 6, { font: 'bold', align: 'right', color: BOOK_PAPER.accent }); }, 3);
    // Help comes from what one owns: the line is only there for whoever carries a compass that shows this place.
    if (quest.compass && quest.pinned && !done) put('compass', 'Your compass points the way.', 11, (context, art) => { paintUiKitIcon(context, art, 'info', 5, 0, MUTED); bookText(context, art, 'Your compass points the way.', 21, 1, { color: MUTED, room: w - 21 }); });
    y += 3; const finished = quest.objectives.filter(objective => objective.complete || done).length; if (quest.objectives.length > 0) heading('steps', 'All steps', 'list', `${finished} of ${quest.objectives.length}`);
    quest.objectives.forEach((objective, index) => { const complete = done || objective.complete, progress = done ? '' : objective.progress ?? '', short = progress.length <= SHORT, label = lines(objective.label, w - 18 - (short && progress ? measurePixelText(progress) + 6 : 0)), under = short ? [] : lines(progress, w - 16);
      put(`step.${index}`, [objective.label, progress, complete ? 'done' : ''].filter(Boolean).join(', '), (label.length + under.length) * LINE + 3, (context, art) => { paintUiCheck(context, art, 0, -.5, complete); label.forEach((line, row) => bookText(context, art, line, 16, 1.5 + row * LINE, { color: complete ? MUTED : INK })); under.forEach((line, row) => bookText(context, art, line, 16, 1.5 + (label.length + row) * LINE, { color: MUTED })); if (short) bookText(context, art, progress, w, 1.5, { align: 'right', color: complete ? BOOK_GOOD : MUTED }); }); });
    y += 3; const about = lines(quest.summary, w); if (about.length > 0) { heading('about', done ? 'What it was about' : 'What it is about', 'info'); put('summary', quest.summary, about.length * LINE, (context, art) => { about.forEach((line, index) => bookText(context, art, line, 0, index * LINE)); }, 5); }
    if (quest.rewards.length > 0) { heading('reward', done ? 'You were given' : 'Reward', 'box'); let x = 0; y += 1;
      quest.rewards.forEach((reward, index) => { const wide = Math.min(w, measurePixelText(reward.label) + 28); if (x > 0 && x + wide > w) { x = 0; y += 23; }
        parts.push(bookSpot(`quests.reward.${index}`, reward.label, { x, y, width: wide, height: 20 }, (context, art) => { paintUiSkin(context, art.skin.kit, 'card.sunk.paper', { x: 0, y: 0, width: wide, height: 20 }); if (reward.coin) paintUiSkin(context, art.skin.icon, `coin.${reward.coin}`, { x: 4, y: 3, width: 14, height: 14 }); else options.renderReward?.(context, { x: 3, y: 2, width: 16, height: 16 }, reward); bookText(context, art, reward.label, 22, 6, { room: wide - 25 }); }));
        x += wide + 4; }); y += 20; }
    return { parts, high: y };
  };
  const chosenQuest = (x: number, y: number, w: number, h: number): readonly SkillPart[] => {
    const quest = current(); if (!quest) return [];
    const done = isDone(quest), high = page.single ? 42 : 24, ask = asking === quest.id, warning = ask ? wrapPixelText('Abandon this quest? You will lose progress and may lose quest items.', w, 1, 'body') : [], foot = done ? 0 : high + 6 + (ask ? warning.length * LINE + 4 + high + 6 : 0), r: UiRect = { x, y, width: w, height: h - foot }, total = story(quest, w).high;
    const parts: SkillPart[] = [bookScroll('quests.details', quest.title, r, total, story(quest, bookScrollWidth(r, total)).parts)]; if (done) return parts;
    // The question keeps the quest where Abandon was pressed, and gives it up on a row of its own: a second press by mistake does nothing in either place.
    const wide = Math.floor(w * .62) - 4, top = y + h - high, first: UiRect = { x, y: top, width: wide, height: high }, second: UiRect = { x: x + wide + 8, y: top, width: w - wide - 8, height: high };
    if (ask) parts.push(bookSpot('quests.question', warning.join(' '), { x, y: top - high - 10 - warning.length * LINE, width: w, height: warning.length * LINE }, (context, art) => { warning.forEach((line, index) => bookText(context, art, line, 0, index * LINE, { color: BOOK_PAPER.warn })); }),
      bookButton('quests.confirm', 'Abandon', { x, y: top - high - 6, width: w, height: high }, () => { asking = null; options.drop(quest.id); host.show(); host.part(`quests.row.${quest.id}`)?.requestFocus(); }, { icon: 'cross', tone: 'danger', means: quest.id }), bookButton('quests.cancel', 'Keep it', { x, y: top, width: w, height: high }, () => { asking = null; host.show(); host.part('quests.drop')?.requestFocus(); }, { tone: 'primary', means: quest.id }));
    else parts.push(bookButton('quests.pin', quest.pinned ? 'Stop following' : 'Follow', first, () => { options.setPinned(quest.id, !quest.pinned); }, { tone: 'primary', means: `${quest.id}:${quest.pinned}` }), bookButton('quests.drop', 'Abandon', second, () => { asking = quest.id; host.show(); host.part('quests.cancel')?.requestFocus(); }, { means: quest.id }));
    return parts;
  };
  const leaves = (): BookLeaves => {
    const { width: W, height: H, single } = page, tabs = (high: number) => bookTabs<Tab>('quests.tab', { x: 0, y: 0, width: W, height: high }, [{ id: 'open', label: `Open ${entries.filter(quest => !isDone(quest)).length}` }, { id: 'done', label: `Done ${entries.filter(isDone).length}` }], tab, turnTo);
    if (!single) return { left: [...tabs(19), list({ x: 0, y: 25, width: W, height: H - 25 }, 27)], right: chosenQuest(0, 0, W, H) };
    if (opened && current()) return { left: [bookButton('quests.back', 'All quests', { x: 0, y: 0, width: 120, height: 42 }, () => { back(); }, { icon: 'left' }), ...chosenQuest(0, 52, W, H - 52)], right: [] };
    return { left: [...tabs(30), list({ x: 0, y: 38, width: W, height: H - 38 }, 46)], right: [] };
  };
  const top = () => { const details = host.part('quests.details'); if (details) details.scroll.y = 0; };
  const back = (): boolean => { if (!page.single || !opened) return false; opened = false; asking = null; host.show(); host.part(`quests.row.${chosen[tab]}`)?.requestFocus(); return true; };
  const turnTo = (next: Tab): void => { if (next === tab) return; tab = next; asking = null; opened = false; settle(); const all = host.part('quests.list'); if (all) all.scroll.y = 0; top(); host.show(); };
  const activate = (id: string, open = false): void => { if (chosen[tab] !== id) { chosen[tab] = id; asking = null; top(); } if (open) opened = true; host.show(); if (page.single && open) host.part('quests.back')?.requestFocus(); };
  /** Something is always chosen while there is something to choose. */
  const settle = (): void => { if (!listed().some(quest => quest.id === chosen[tab])) { chosen[tab] = listed()[0]?.id ?? null; opened = false; if (host.part('quests.details')) top(); } };
  const focusRow = (): UiElement | undefined => (chosen[tab] ? host.part(`quests.row.${chosen[tab]}`) : undefined) ?? host.part('quests.back') ?? host.part(`quests.tab.${tab}`);
  const host: UiBookHostElement = uiBookHost({ id: 'game.quests', kind: 'quest-log', active: 'quests', page, leaves, first: focusRow, face: options.face, points: options.points, onKey: options.onKey, onNavigate: options.onNavigate, onClose: options.onClose,
    turn: () => { turnTo(tab === 'open' ? 'done' : 'open'); focusRow()?.requestFocus(); }, dismiss: () => { if (asking !== null) { asking = null; host.show(); host.part('quests.drop')?.requestFocus(); return true; } return back(); },
    // On a spread the right leaf follows the row that the arrow keys come to.
    stepped: id => { const quest = id.startsWith('quests.row.') ? id.slice('quests.row.'.length) : null; if (quest !== null && !page.single) activate(quest); } });
  const updateQuests = (next: readonly QuestLogEntry[]): void => {
    entries = next; settle(); const quest = entries.find(entry => entry.id === asking); if (asking !== null && (!quest || isDone(quest))) asking = null;
    const written = JSON.stringify([tab, chosen, asking, entries]); if (written !== key) { key = written; host.show(); }
  };
  const select = (id: string): boolean => {
    const quest = entries.find(entry => entry.id === id); if (!quest) return false;
    tab = isDone(quest) ? 'done' : 'open'; chosen[tab] = id; asking = null; opened = true; top(); host.show(); return true;
  };
  settle(); updateQuests(entries);
  const lay = host.setBookPage, made = Object.assign(host, { select, updateQuests, focusQuests: () => { if (asking !== null) { asking = null; host.show(); } host.focusPage(); }, setBookPage: (next: UiGameBookPage) => { page = next; lay(next); } });
  return Object.defineProperty(made, 'selectedQuest', { get: () => chosen[tab] }) as typeof made & Pick<UiQuestLogElement, 'selectedQuest'>;
}
