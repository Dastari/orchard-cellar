import type { PlayerStatisticCategory } from '@orchard/sim';
import { AUTHORITY_HZ } from '@orchard/sim/net-timing';
import { visiblePlayerStatisticRows, formatPlayerStatisticValue, playerStatisticSubjectName, type StatisticsScreenModel, type StatisticsScreenRow } from '../../statistics-screen.js';
import type { UiRect } from '../../geometry.js';
import { measurePixelText } from '../../pixel-ui.js';
import type { UiElement } from '../runtime/element.js';
import { uiBookHost, type BookLeaves, type UiBookHostElement } from './book/host.js';
import { BOOK_PAPER, bookText, medalOf, paintMedal, paintMedalPips } from './book/paint.js';
import { bookHeading, bookScroll, bookScrollWidth, bookSpot, bookTabs } from './book/parts.js';
import { agoWords } from './book/words.js';
import { uiGameBookPage, type UiGameBookNavigation, type UiGameBookPage } from './character-book.js';
import { paintUiBar, paintUiHeadingRule, paintUiRowWash } from './parts.js';
import type { SkillPart } from './skills/stage.js';

export interface UiStatisticsOptions extends UiGameBookNavigation {
  readonly model: StatisticsScreenModel;
  /** Leaf size of the book spread; hosts derive it from the viewport with `uiGameBookPage`. */
  readonly page?: UiGameBookPage;
}
export interface UiStatisticsElement extends UiElement {
  updateStatistics(model: StatisticsScreenModel): void; focusStatistics(): void; setStatisticsPage(page: UiGameBookPage): void;
}

/** The Records chapter's categories: each gathers related statistic categories under one tab. */
export const STATISTICS_BOOK_GROUPS: readonly { readonly id: string; readonly label: string; readonly say: string; readonly categories: readonly PlayerStatisticCategory[] }[] = [
  { id: 'general', label: 'You', say: 'About you', categories: ['account', 'progression', 'social', 'future'] },
  { id: 'farming', label: 'Farm', say: 'Farming', categories: ['farming'] },
  { id: 'world', label: 'World', say: 'The world', categories: ['world', 'tools'] },
  { id: 'crafting', label: 'Craft', say: 'Crafting', categories: ['crafting', 'items'] },
  { id: 'economy', label: 'Trade', say: 'Trade', categories: ['commerce'] },
  { id: 'adventure', label: 'Travel', say: 'Travel and adventure', categories: ['exploration', 'creatures', 'combat'] },
];
const groupOf = (category: PlayerStatisticCategory): string => STATISTICS_BOOK_GROUPS.find(group => group.categories.includes(category))?.id ?? 'general';
const recordId = (row: StatisticsScreenRow): string => `statistics.record:${row.statisticKind}:${row.subjectKind}`;
const valueOf = (row: StatisticsScreenRow, value: bigint): string => formatPlayerStatisticValue(value, row.definition).replace(/^(\d+h) 0m$/u, '$1').replace(/^(\d+m) 0s$/u, '$1').replace(/(?<=\d[gs]) 0b$/u, '').replace(/(?<=\dg) 0s$/u, '');
const wonCount = (row: StatisticsScreenRow): number => row.definition.milestones.filter(milestone => milestone <= row.value).length;
const nextOf = (row: StatisticsScreenRow): bigint | undefined => row.definition.milestones.find(milestone => milestone > row.value);
/** How far it is from the last milestone to the next one. */
const wayOf = (row: StatisticsScreenRow): number => { const next = nextOf(row); if (next === undefined) return 1; const from = row.definition.milestones[wonCount(row) - 1] ?? 0n; return Number(row.value - from) / Math.max(1, Number(next - from)); };
/** Counted for the house and not for the player: they stay out of the book. */
const HOUSE_COUNTERS: ReadonlySet<string> = new Set(['connections_opened', 'world_entries', 'character_names_chosen', 'admin_teleports']);
/** Counted and shown, but a mishap or a by-the-way is nothing to work towards. */
const NO_GOALS: ReadonlySet<string> = new Set(['items_dropped', 'damage_taken', 'times_knocked_out', 'times_noticed', 'quests_abandoned', 'quest_actions', 'quest_goals_counted', 'resource_hits', 'skill_respecs', 'tool_uses', 'tool_whiffs', 'tools_broken']);
/** First medals worth going after, for a player who has hardly begun. */
const FIRST_MEDALS = ['crops_harvested', 'fish_caught', 'items_crafted', 'trees_cut_down', 'food_cooked', 'quests_completed'] as const;
/** Visits and talk are counted too, but nobody works towards them. */
const isDeed = (row: StatisticsScreenRow): boolean => row.definition.category !== 'account' && row.definition.category !== 'social' && !NO_GOALS.has(row.statisticKind);
interface Won { readonly row: StatisticsScreenRow; readonly index: number; readonly threshold: bigint; readonly tick: bigint }

/** Records chapter of the player's book: the medals won lately and those that are near on the left leaf, every record with its next medal
 * on the right one. A medal is a milestone of a record: bronze, silver or gold. Only the list of records scrolls. */
export function uiStatistics(options: UiStatisticsOptions): UiStatisticsElement {
  let { model } = options, page = options.page ?? uiGameBookPage(640, 400), rows: readonly StatisticsScreenRow[] = [], selected = '', key = '';
  const subjectOf = (row: StatisticsScreenRow): string => model.subjectName?.(row) ?? playerStatisticSubjectName(row.subjectKind, model.contentRegistry);
  const inGroup = (id: string) => rows.filter(row => groupOf(row.definition.category) === id);
  const wonLately = (): readonly Won[] => (model.milestones ?? []).flatMap((entry): Won[] => { const row = rows.find(row => row.statisticKind === entry.statisticKind && row.subjectKind === entry.subjectKind); if (!row || !isDeed(row)) return [];
    return [{ row, threshold: entry.threshold, tick: entry.achievedTick, index: Math.max(0, row.definition.milestones.findIndex(milestone => milestone === entry.threshold)) }]; }).sort((a, b) => a.tick === b.tick ? b.index - a.index : a.tick > b.tick ? -1 : 1)
    // One line for a record, with its newest medal: a good harvest wins several at once.
    .filter(({ row }, index, all) => all.findIndex(other => other.row === row) === index);
  const nearly = (): readonly StatisticsScreenRow[] => { const near = (row: StatisticsScreenRow) => Number(row.value) / Number(nextOf(row)!), begun = rows.filter(row => isDeed(row) && row.value > 0n && nextOf(row) !== undefined).sort((a, b) => near(b) - near(a));
    const first = FIRST_MEDALS.filter(kind => !rows.some(row => row.statisticKind === kind)).slice(0, Math.max(0, 3 - begun.length)); return [...begun, ...first.flatMap(statisticKind => visiblePlayerStatisticRows({ ...model, statistics: [{ statisticKind, subjectKind: '', value: 0n }] }))]; };
  const when = (tick: bigint): string => model.now === undefined ? '' : agoWords(Number(model.now - tick) / AUTHORITY_HZ);

  const lately = (y: number, w: number, most: number, step: number): { readonly parts: readonly SkillPart[]; readonly high: number } => {
    const all = wonLately().slice(0, most), heading = bookHeading('statistics.lately', 0, y, w, 'Won lately', { icon: 'check' });
    if (all.length === 0) return { high: 30, parts: [heading, bookSpot('statistics.lately.none', 'Nothing yet', { x: 0, y: y + 14, width: w, height: 12 }, (context, art) => { bookText(context, art, 'Nothing yet', 0, 2, { color: BOOK_PAPER.muted }); })] };
    return { high: 14 + all.length * step, parts: [heading, ...all.map(({ row, index, threshold, tick }, place) => { const subject = subjectOf(row), value = valueOf(row, threshold), ago = when(tick);
      return bookSpot(`statistics.lately.${place}`, [row.definition.name, subject, value, ago].filter(Boolean).join(', '), { x: 0, y: y + 14 + place * step, width: w, height: step }, (context, art) => {
        paintMedal(context, 1, Math.floor((step - 17) / 2) - 1, medalOf(index, row.definition.milestones.length)); const wide = bookText(context, art, value, w, 1, { font: 'bold', align: 'right', color: BOOK_PAPER.accent }); bookText(context, art, row.definition.name, 20, 1, { font: 'bold', room: w - wide - 28 });
        const time = bookText(context, art, ago, w, 11, { color: BOOK_PAPER.muted, align: 'right' }); bookText(context, art, subject, 20, 11, { color: BOOK_PAPER.muted, room: w - time - 28 }); }); })] };
  };
  const near = (y: number, w: number, most: number, step: number): { readonly parts: readonly SkillPart[]; readonly high: number } => {
    const all = nearly().slice(0, most), heading = bookHeading('statistics.near', 0, y, w, 'Nearly there', { icon: 'up' });
    return { high: 14 + all.length * step, parts: [heading, ...all.map((row, place) => { const subject = subjectOf(row), next = nextOf(row)!, words = `${valueOf(row, row.value).replace(/ tiles$/u, '')} of ${valueOf(row, next)}`;
      return bookSpot(`statistics.near.${place}`, [row.definition.name, subject, words].filter(Boolean).join(', '), { x: 0, y: y + 14 + place * step, width: w, height: step }, (context, art) => {
        paintMedal(context, 1, Math.floor((step - 17) / 2) - 1, null); const wide = bookText(context, art, words, w, 1, { color: BOOK_PAPER.muted, align: 'right' }), name = bookText(context, art, row.definition.name, 20, 1, { font: 'bold', room: w - wide - 28 }), room = w - wide - name - 36;
        if (subject && room > 24) bookText(context, art, subject, 25 + name, 1, { color: BOOK_PAPER.muted, room }); paintUiBar(context, art, { x: 20, y: 12, width: w - 20, height: 5 }, Number(row.value) / Number(next), 'power'); }); })] };
  };
  /** The records of the open tab. Records of one kind for several things stand under the name of the kind. */
  const ledger = (r: UiRect, step: number): SkillPart => {
    const all = inGroup(selected), many = (kind: string) => all.filter(row => row.statisticKind === kind).length > 1, say = STATISTICS_BOOK_GROUPS.find(({ id }) => id === selected)?.say ?? 'Records', lines: { readonly row: StatisticsScreenRow; readonly head: boolean }[] = [];
    all.forEach((row, index) => { if (many(row.statisticKind) && all[index - 1]?.statisticKind !== row.statisticKind) lines.push({ row, head: true }); lines.push({ row, head: false }); });
    const high = lines.reduce((sum, line) => sum + (line.head ? 13 : step), 0), goalOf = (row: StatisticsScreenRow) => { const next = nextOf(row); return row.definition.milestones.length === 0 ? '' : next === undefined ? 'all won' : `next ${valueOf(row, next)}`; };
    // The medals and the next goal have columns of their own, so that every bar is as long as the others.
    const medals = Math.max(0, ...all.map(row => row.definition.milestones.length)) * 6, goals = Math.max(0, ...all.map(row => measurePixelText(goalOf(row), 1, 'body'))), barEnd = medals + goals + 11,  w = bookScrollWidth(r, high), parts: SkillPart[] = []; let y = 0;
    if (all.length === 0) parts.push(bookSpot('statistics.none', 'Nothing here yet', { x: 0, y: 0, width: w, height: 14 }, (context, art) => { bookText(context, art, 'Nothing here yet', 0, 3, { color: BOOK_PAPER.muted }); }));
    for (const { row, head } of lines) {
      if (head) { parts.push(bookSpot(`statistics.kind.${row.statisticKind}`, row.definition.name, { x: 0, y, width: w, height: 13 }, (context, art) => { bookText(context, art, row.definition.name, 0, 3, { font: 'bold', color: BOOK_PAPER.accent, room: w }); })); y += 13; continue; }
      const folded = many(row.statisticKind), subject = subjectOf(row), name = folded ? subject : subject ? `${row.definition.name}: ${subject}` : row.definition.name, next = nextOf(row), value = valueOf(row, row.value), milestones = row.definition.milestones.length, goal = goalOf(row);
      // A record can have the focus so that keys and a gamepad reach the end of the list.
      parts.push(bookSpot(recordId(row), [`${folded ? `${row.definition.name}: ` : ''}${name} ${value}`, goal].filter(Boolean).join(', '), { x: 0, y, width: w, height: step }, (context, art, state) => {
        if (state.focused) paintUiRowWash(context, { x: 0, y: 0, width: w, height: step }, { focused: true }); const wide = bookText(context, art, value, w, 2, { font: 'bold', align: 'right' }); bookText(context, art, name, 0, 2, { room: w - wide - 8 }); if (!goal) return;
        paintMedalPips(context, w - medals + milestones * 6, 13, wonCount(row), milestones); bookText(context, art, goal, w - medals - 5, 12, { color: BOOK_PAPER.muted, align: 'right' }); paintUiBar(context, art, { x: 0, y: 13, width: Math.max(0, w - barEnd), height: 5 }, wayOf(row), next === undefined ? 'work' : 'power');
      }, { press: () => {}, group: 'statistics.records', props: { value } })); y += step;
    }
    return bookScroll('statistics.rows', say, r, high, parts);
  };
  const groupTabs = (y: number, height: number): readonly SkillPart[] => bookTabs('statistics.category', { x: 0, y, width: page.width, height }, STATISTICS_BOOK_GROUPS, selected, select);
  const leaves = (): BookLeaves => {
    const { width: W, height: H, single } = page, medals = rows.reduce((sum, row) => sum + wonCount(row), 0), words = `${medals} ${medals === 1 ? 'medal' : 'medals'} won`;
    if (single) {
      const few = H < 560 ? 2 : 3, last = lately(0, W, few, 24), more = near(last.high + 8, W, few, 23), tabs = last.high + more.high + 18;
      return { left: [...last.parts, ...more.parts, ...groupTabs(tabs, 30), ledger({ x: 0, y: tabs + 36, width: W, height: Math.max(40, H - tabs - 36) }, 26)], right: [] };
    }
    // Four of each on a high leaf, fewer on a low one: what does not fit is left out, for the right leaf has it all.
    const free = H - 35 - 28 - 5, fits = Math.max(1, Math.min(4, Math.floor(free / 2 / 21.5))), more = Math.max(1, Math.min(4, Math.floor((free - fits * 22) / 21))), last = lately(35, W, fits, 22);
    return { left: [bookSpot('statistics.title', `Records, ${words}`, { x: 0, y: 0, width: W, height: 32 }, (context, art) => { bookText(context, art, 'Records', W / 2, 0, { font: 'header', align: 'center' }); paintUiHeadingRule(context, 8, 17, W - 16); bookText(context, art, words, W / 2, 22, { color: BOOK_PAPER.muted, align: 'center' }); }), ...last.parts, ...(35 + last.high + 5 + 14 + 21 <= H ? near(35 + last.high + 5, W, more, 21).parts : [])],
      right: [...groupTabs(0, 19), ledger({ x: 0, y: 24, width: W, height: H - 24 }, 22)] };
  };
  const select = (id: string): void => { if (id === selected) return; selected = id; const list = host.part('statistics.rows'); if (list) list.scroll.y = 0; host.show(); };
  const host: UiBookHostElement = uiBookHost({ id: 'game.statistics', kind: 'statistics-screen', active: 'statistics', page, leaves, first: () => host.part(`statistics.category.${selected}`), face: options.face, points: options.points, onKey: options.onKey, onNavigate: options.onNavigate, onClose: options.onClose,
    turn: by => { const at = STATISTICS_BOOK_GROUPS.findIndex(({ id }) => id === selected), { id } = STATISTICS_BOOK_GROUPS[(at + by + STATISTICS_BOOK_GROUPS.length) % STATISTICS_BOOK_GROUPS.length]!; select(id); host.part(`statistics.category.${id}`)?.requestFocus(); } });
  const updateStatistics = (next: StatisticsScreenModel): void => {
    model = next; rows = visiblePlayerStatisticRows(model).filter(row => !HOUSE_COUNTERS.has(row.statisticKind)); if (!selected) selected = STATISTICS_BOOK_GROUPS.find(({ id }) => inGroup(id).length > 0)?.id ?? '';
    // Counters tick all the time. The page is laid out again only when it would say something else; the parts keep their focus and scroll.
    const written = JSON.stringify([selected, rows.map(row => [recordId(row), row.definition.name, subjectOf(row), valueOf(row, row.value)]), wonLately().slice(0, 4).map(({ row, threshold, tick }) => [recordId(row), String(threshold), when(tick)])]);
    if (written !== key) { key = written; if (!selected) selected = STATISTICS_BOOK_GROUPS[0]!.id; host.show(); }
  };
  updateStatistics(model);
  return Object.assign(host, { updateStatistics, focusStatistics: () => { host.focusPage(); }, setStatisticsPage: (next: UiGameBookPage) => { page = next; host.setBookPage(next); } });
}
