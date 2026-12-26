import type { QuestContentDefinition, QuestStageContent } from '@orchard/sim/quest-engine';
import type { UiStudioBoardCard, UiStudioBoardInk, UiStudioBoardLine } from '@orchard/ui/studio';
import { answersOf } from './own-talk.js';
import { stageTitle, type QuestWords, type Said } from './words.js';

/** The card of the person who asks: it is not a stage, but the quest begins there. */
export const ASKED = '@asked';
export interface QuestBoard { readonly cards: readonly UiStudioBoardCard[]; readonly lines: readonly UiStudioBoardLine[] }
export interface QuestBoardLight { readonly chosen?: string; /** Lines of the road that is shown, and cards where something is wrong. */ readonly walked?: ReadonlySet<string>; readonly wrong?: ReadonlyMap<string, string> }
const short = (words: string, room = 22): string => words.length <= room ? words : `${words.slice(0, room - 2).trimEnd()}..`;

/** Which column and lane every card stands in: a column for each step from the start, and the ways of a choice above and below each other. */
export function questLanes(quest: QuestContentDefinition): ReadonlyMap<string, { readonly column: number; readonly lane: number }> {
  const stages = new Map(quest.stages.map(stage => [stage.id, stage])), column = new Map<string, number>(), back = new Set<string>();
  // Lines that lead back to a card of their own road do not push it to the right.
  const walk = (id: string, road: readonly string[], at: number): void => {
    if ((column.get(id) ?? -1) >= at || at > quest.stages.length + 1) return; column.set(id, at);
    for (const line of stages.get(id)?.lines ?? []) if (road.includes(line.to) || line.to === id) back.add(line.id); else walk(line.to, [...road, id], at + 1);
  };
  walk(quest.start, [], 1);
  const all = [...quest.stages.map(({ id }) => id), ...quest.endings.map(({ id }) => id)], last = Math.max(1, ...column.values());
  // What no line reaches still has to be seen.
  for (const id of all) if (!column.has(id)) column.set(id, quest.endings.some(ending => ending.id === id) ? last : Math.min(last, 1));
  const lane = new Map<string, number>([[ASKED, 0]]), wishes = new Map<string, number[]>([[quest.start, [0]]]);
  for (let at = 1; at <= Math.max(...column.values()); at += 1) {
    const here = all.filter(id => column.get(id) === at).map((id, index) => { const wished = wishes.get(id); return { id, index, wish: wished ? wished.reduce((sum, one) => sum + one, 0) / wished.length : Number.MAX_SAFE_INTEGER }; }).sort((a, b) => a.wish - b.wish || a.index - b.index);
    let free = -Infinity; const placed = here.map(({ id, wish }) => { const to = Math.max(wish === Number.MAX_SAFE_INTEGER ? (free === -Infinity ? 0 : free) : wish, free); free = to + 1; return { id, to, wish }; });
    // Pushed apart around where they wanted to be, not only downwards.
    const known = placed.filter(({ wish }) => wish !== Number.MAX_SAFE_INTEGER), shift = known.length ? known.reduce((sum, { to, wish }) => sum + to - wish, 0) / known.length : 0;
    for (const { id, to } of placed) {
      const mine = to - shift; lane.set(id, mine); const on = (stages.get(id)?.lines ?? []).filter(line => !back.has(line.id) && column.get(line.to)! > at), ways = [...new Set(on.map(line => line.to))];
      ways.forEach((next, index) => { wishes.set(next, [...wishes.get(next) ?? [], mine + index - (ways.length - 1) / 2]); });
    }
  }
  return new Map([[ASKED, { column: 0, lane: 0 }], ...all.map(id => [id, { column: column.get(id)!, lane: lane.get(id)! }] as const)]);
}

const rows = (said: readonly Said[], most = 6): readonly Said[] => said.length <= most ? said : [...said.slice(0, most - 1), { icon: 'list', text: `and ${said.length - most + 1} more` }];
function stageRows(stage: QuestStageContent, words: QuestWords): readonly Said[] {
  return [
    ...(stage.ordered ? [{ icon: 'list', text: 'One after the other' } as const] : stage.need !== undefined ? [{ icon: 'list', text: `Any ${stage.need} of these` } as const] : []),
    ...stage.goals.map(goal => { const said = words.goal(goal); return goal.optional ? { ...said, text: `If you like: ${said.text}` } : said; }),
    ...(stage.talks ?? []).map(({ npc, pages, goals }): Said => ({ icon: 'info', text: `${words.person(npc)} ${goals === 'open' ? 'reminds' : goals === 'done' ? 'waits' : 'speaks'}, ${pages.length} ${pages.length === 1 ? 'letter' : 'letters'}` })),
    ...(stage.onEnter ?? []).map(effect => words.effect(effect)), ...stage.lines.flatMap(line => (line.effects ?? []).map(effect => words.effect(effect))), ...(stage.moments ?? []).flatMap(moment => moment.effects.map(effect => words.effect(effect))),
    ...(stage.talks ?? []).flatMap(talk => answersOf(talk).flatMap(({ effects = [] }) => effects.map(effect => words.effect(effect)))),
  ];
}
/** The drawing of a quest: who asks, every stage, every ending, and the lines between them. */
export function questBoard(quest: QuestContentDefinition, all: QuestWords, light: QuestBoardLight = {}): QuestBoard {
  const words = all.of(quest);
  const lanes = questLanes(quest), chosen = (id: string) => ({ ...lanes.get(id)!, chosen: light.chosen === id, ...(light.wrong?.has(id) ? { mark: light.wrong.get(id)! } : {}) });
  const cards: UiStudioBoardCard[] = [
    { id: ASKED, title: `${words.person(quest.giver)} asks`, tone: 'start', ...chosen(ASKED), rows: rows([...(quest.prerequisites ?? []).map((id): Said => ({ icon: 'lock', text: `After ${words.quest(id)}` })), ...(quest.offerWhen ?? []).map((part): Said => ({ icon: 'lock', text: words.condition(part) })), ...(quest.onStart ?? []).map(effect => words.effect(effect)), ...(quest.repeat ? [{ icon: 'turn', text: 'Can be done again' } as const] : [])]), foot: { text: 'Start', tone: 'good' } },
    ...quest.stages.map((stage): UiStudioBoardCard => { const said = stageRows(stage, words), ways = new Set(stage.lines.map(({ to }) => to)).size; return { id: stage.id, title: stageTitle(quest, stage.id), tone: stage.lines.some(({ trigger }) => trigger.kind === 'choice') || ways > 1 ? 'choice' : 'step', ...chosen(stage.id), rows: rows(said.length ? said : [{ icon: 'dot', text: 'Nothing to do here' }]), ...(ways > 1 ? { foot: { text: `${ways} ways lead on` } } : ways === 0 ? { foot: { text: 'No way leads on', tone: 'bad' as const } } : {}) }; }),
    ...quest.endings.map((ending): UiStudioBoardCard => { const pays = [...(ending.reward ? words.reward(ending.reward) : []), ...(ending.chooseOne ? [{ icon: 'collect', text: `Choose one of ${ending.chooseOne.length}` } as const] : []), ...(ending.effects ?? []).map(effect => words.effect(effect))]; return { id: ending.id, title: stageTitle(quest, ending.id), tone: ending.outcome === 'success' ? 'good' : 'bad', last: true, ...chosen(ending.id), rows: rows(pays.length ? pays : [{ icon: 'dot', text: 'Pays nothing' }]), foot: ending.outcome === 'success' ? { text: 'Ending', tone: 'good' } : { text: 'Ending, may try again', tone: 'bad' } }; }),
  ];
  const lines: UiStudioBoardLine[] = [{ id: ASKED, from: ASKED, to: quest.start, ink: light.walked ? 'walked' : 'on' }];
  for (const stage of quest.stages) {
    const ways = [...new Set(stage.lines.map(({ to }) => to))];
    for (const line of stage.lines) {
      const bad = line.trigger.kind === 'timeout' || quest.endings.some(ending => ending.id === line.to && ending.outcome !== 'success'), ink: UiStudioBoardInk = light.walked ? light.walked.has(line.id) ? 'walked' : bad ? 'bad' : 'on' : bad ? 'bad' : ways.length < 2 ? 'on' : (['one', 'two', 'three'] as const)[ways.indexOf(line.to) % 3]!, label = words.way(line, quest);
      lines.push({ id: line.id, from: stage.id, to: line.to, ink, chosen: light.chosen === line.id, ...(label ? { label: short(label) } : {}) });
    }
  }
  return { cards, lines };
}
