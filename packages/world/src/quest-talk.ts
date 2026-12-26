import { calendarAt, type CalendarLead } from '@orchard/sim/calendar-pace';
import { boardRows } from './ashguard.js';
import { SenderError, t } from 'spacetimedb/server';
import { coinPurseFromBronze, calendarAtAuthorityTick, QUEST_OWN_COUNTER, rankOfTrial, type ContentRegistry } from '@orchard/sim';
import {
  answerInQuestTalk, isQuestOwnNpcId, openQuestGifts, openQuestTalks, questConditionMet, questTalkNode, questTalkPage, QUEST_TALK_MENU, readQuestTalkNode, runtimeQuestGraph,
  type QuestCondition, type QuestTalkOpening, type QuestTalkPlace,
} from '@orchard/sim/quest-engine';
import type { WorldReducerContext as Context } from './index.js';
import { acceptQuest, creditQuestSpeaker, moveQuest, questFacts, questRefusal, questRunOf, questText, running, type QuestServices } from './quest-runs.js';
import { putInStore } from './quest-steps.js';
import { ownName, QUEST_OWN_GOODBYE, QUEST_OWN_MENU, questPersonSeen, questShownGreets, questShownTo } from './quest-shown.js';

/**
 * What people say for a quest. Design: wiki `Roadmap/Quest System`, "Talk".
 *
 * A player speaks with one person at a time (`active_dialogue`). While they are in the person's own menu, the talks of
 * their quests stand in it. While they are in one of those talks, the row names its page. The world works out what each
 * player sees and sends only that, so nobody can read ahead.
 */
interface Speaking { readonly npcId: bigint; readonly nodeId: string }

export const questTalkRow = t.row('QuestTalkShown', {
  npcId: t.u64(), nodeId: t.string(),
  /** Stands above the answers of the person's own menu. */
  menu: t.array(t.object('QuestTalkMenuEntry', { id: t.string(), label: t.string(), sign: t.option(t.string()), note: t.option(t.string()), resetMicros: t.option(t.u64()) })),
  page: t.option(t.object('QuestTalkPageShown', {
    speaker: t.string(), body: t.string(),
    answers: t.array(t.object('QuestTalkAnswerShown', { id: t.string(), label: t.string(), tone: t.option(t.string()), lacks: t.option(t.string()), final: t.bool() })),
  })),
  /** What this person says to this player first, in place of their usual words. */
  greeting: t.option(t.string()),
  /** The name of whoever stands in for them, for this player only. */
  standIn: t.option(t.string()),
});

function placeOf(ctx: Context, s: QuestServices, questId: string, tick: () => bigint): QuestTalkPlace | null {
  const graph = runtimeQuestGraph(s.registry(ctx), questId);
  return graph === null ? null : { graph, run: questRunOf(ctx, ctx.sender, graph), offered: graph.offer !== undefined && questRefusal(ctx, s, ctx.sender, graph, graph.repeat?.kind === 'afterTicks' ? tick() : 0n) === null };
}
/** Who waits for something first, then who has something to say, then who has a new quest. */
const rank = ({ talk, sign }: QuestTalkOpening): number => sign === 'offer' ? 3 : sign === undefined ? 2 : talk.goals === 'done' ? 0 : 1;

/** The talks of all quests that this person has for the player now. */
export function questMenu(ctx: Context, s: QuestServices, npcId: bigint, tick: () => bigint): readonly (QuestTalkOpening & { readonly questId: string })[] {
  const facts = questFacts(ctx, s, ctx.sender), registry = s.registry(ctx), found: (QuestTalkOpening & { questId: string })[] = [];
  const add = (place: QuestTalkPlace): void => { for (const opening of openQuestTalks(place, facts, npcId)) found.push({ ...opening, label: questText(ctx, s, opening.label), questId: place.graph.id }); };
  for (const { graph, run } of running(ctx, s, ctx.sender, ({ stages }) => stages.some(({ talks }) => talks?.some((talk) => talk.npcId === npcId)))) add({ graph, run, offered: false });
  for (const { id, offer, retired } of registry.quests.values()) {
    if (offer === undefined || retired === true) continue;
    const graph = runtimeQuestGraph(registry, id.slice('quest:'.length));
    if (graph?.offer?.npcId !== npcId) continue;
    const place = placeOf(ctx, s, graph.id, tick);
    if (place?.offered === true) add(place);
  }
  return found.sort((a, b) => rank(a) - rank(b));
}

/** An entry that hands something over is named after its goal. A talk has no colon in its name. */
const GIFT = 'give:';
/** What this person takes from the player for a quest, as much as is carried and still needed. */
function questGifts(ctx: Context, s: QuestServices, npcId: bigint) {
  const facts = questFacts(ctx, s, ctx.sender), takes = ({ stages }: QuestTalkPlace['graph']) => stages.some(({ goals }) => goals.some((goal) => goal.kind === 'give' && goal.npcIds.includes(npcId)));
  return [...running(ctx, s, ctx.sender, takes)].flatMap(({ graph, run }) => openQuestGifts(graph, run, npcId, facts).map((gift) => {
    const name = s.registry(ctx).items.get(`item:${gift.itemKind}`)?.displayName ?? gift.itemKind;
    return { ...gift, questId: graph.id, id: questTalkNode(graph.id, `${GIFT}${gift.goalId}`), label: gift.count < gift.left ? `Give ${gift.count} ${name}, ${gift.left} are needed` : `Give ${gift.count} ${name}`, sign: 'complete' as string | undefined };
  }));
}

/** Whether an answer takes the quest. */
const accepts = ({ graph }: QuestTalkPlace, at: { readonly talkId: string; readonly pageId?: string | undefined }, answerId: string): boolean =>
  graph.offer?.id === at.talkId && graph.offer.pages.find(({ id }) => id === at.pageId)?.answers.find(({ id }) => id === answerId)?.pulls?.kind === 'accept';
/** The trial of a guild says in its offer which level the rank asks for: nobody should gather for days and hear it at the end. */
function rankAsks(ctx: Context, s: QuestServices, questId: string): string {
  const trial = rankOfTrial(s.registry(ctx).guilds.values(), `quest:${questId}`);
  if (trial === null) return '';
  const { guild: { skillTrack }, rank: { name, requiredLevel } } = trial, level = s.trackLevel(ctx, ctx.sender, skillTrack);
  return ` (To be called ${name} you also need ${skillTrack} level ${requiredLevel}. ${level < requiredLevel ? `You are at level ${level}.` : 'You have it.'})`;
}

/** What the player who speaks with somebody sees of their quests. `tick` is when this is judged; the view must not read the clock. */
export function questTalkShown(ctx: Context, s: QuestServices, { npcId, nodeId }: Speaking, inMenu: boolean, tick: () => bigint) {
  const at = readQuestTalkNode(nodeId), ownPerson = isQuestOwnNpcId(npcId), seen = ownPerson ? undefined : questPersonSeen(ctx, s, npcId, nodeId);
  const heard = { greeting: seen?.greeting, standIn: seen?.standIn?.name };
  if (at === null) {
    const menu: { id: string; label: string; sign: string | undefined; note: string | undefined; resetMicros: bigint | undefined }[] = !inMenu ? [] : [
      ...questGifts(ctx, s, npcId).map(({ id, label, sign }) => ({ id, label, sign, note: undefined, resetMicros: undefined })), ...questMenu(ctx, s, npcId, tick).map(({ questId, talk, label, sign }) => ({ id: questTalkNode(questId, talk.id), label, sign, note: undefined, resetMicros: undefined })),
    ];
    if (inMenu) {
      // Keep every slip in its own place as it moves between offered, active and paid.
      const slips: typeof menu = [];
      for (const row of boardRows(ctx, s.registry(ctx), npcId, track => s.trackLevel(ctx, ctx.sender, track), tick)) {
        const index = menu.findIndex(item => readQuestTalkNode(item.id)?.questId === row.id);
        const purse = coinPurseFromBronze(row.amount);
        const price = Object.entries(purse).filter(([, count]) => count > 0).map(([coin, count]) => `${count} ${coin}`).join(' ');
        const label = row.title + ' · ' + price;
        if (index >= 0) {
          const [entry] = menu.splice(index, 1);
          slips.push({ ...entry!, label, note: row.note, resetMicros: row.resetMicros });
        } else if (row.done || row.lock) {
          slips.push({ id: 'notice/' + row.id, label: row.done ? row.title : label, sign: row.done ? 'done' : 'locked',
            note: row.done ? (row.resetMicros ? 'Done' : 'Done today') : row.lock, resetMicros: row.done ? row.resetMicros : undefined });
        }
      }
      menu.unshift(...slips);
    }
    // Somebody of a quest's own has no dialogue in the game to put a menu into: their greeting is a page like any other.
    const own = ownPerson && nodeId === QUEST_OWN_MENU ? questShownTo(ctx, s, npcId) : null, greeting = own === null ? undefined : questShownGreets(own);
    if (greeting === undefined) return { npcId, nodeId, page: undefined, menu, ...heard };
    return { npcId, nodeId, ...heard, menu: [], page: { speaker: ownName(ctx, s, npcId), body: greeting, answers: [
      ...menu.map(({ id, label }) => ({ id, label, tone: undefined, lacks: undefined, final: false })), { id: QUEST_OWN_GOODBYE, label: 'Goodbye', tone: undefined, lacks: undefined, final: false },
    ] } };
  }
  const place = placeOf(ctx, s, at.questId, tick), page = place && questTalkPage(place, at.talkId, at.pageId ?? '', questFacts(ctx, s, ctx.sender));
  const name = ownPerson ? ownName(ctx, s, npcId, at.questId) : seen?.standIn?.name ?? [...s.registry(ctx).npcs.values()].find(({ runtimeId }) => BigInt(runtimeId) === npcId)?.displayName ?? '', read = (text: string): string => questText(ctx, s, text);
  return { npcId, nodeId, ...heard, menu: [], page: {
    // The quest can be changed while somebody is in the middle of this talk.
    speaker: page?.speaker === undefined ? name : read(page.speaker), body: page === null ? 'There is nothing more to say about this.' : read(page.body) + (page.answers.some(({ id }) => accepts(place!, at, id)) ? rankAsks(ctx, s, at.questId) : ''),
    answers: (page?.answers ?? []).map(({ id, label, tone, lacks, final }) => ({ id, label: read(label), tone: tone as string | undefined, lacks: lacks === undefined ? undefined : read(lacks), final: final === true })),
  } };
}

const clocks = new WeakMap<ContentRegistry, readonly QuestCondition[]>();
/** Everything the quests of this content ask of the clock. */
function questClocks(registry: ContentRegistry): readonly QuestCondition[] {
  let known = clocks.get(registry);
  if (known === undefined) {
    const found = new Map<string, QuestCondition>();
    const look = (part: unknown): void => {
      if (typeof part !== 'object' || part === null) return;
      if (!Array.isArray(part) && ('timeOfDay' in part || 'season' in part)) found.set(JSON.stringify(part), part as QuestCondition);
      Object.values(part).forEach(look);
    };
    for (const quest of registry.quests.values()) if (quest.retired !== true) look(quest);
    clocks.set(registry, known = [...found.values()]);
  }
  return known;
}

/**
 * A talk that lies open is judged at the tick it was opened or last answered, so that nothing is worked out again while
 * the clock merely runs. When an hour or a season comes that a quest asks about, the talks that are open move on.
 */
export function keepQuestTalksOnTime(ctx: Context, registry: ContentRegistry, tick: bigint, lead: CalendarLead): void {
  const asked = questClocks(registry);
  if (asked.length === 0) return;
  const said = (at: bigint): string => {
    const { hour, minute, season } = calendarAtAuthorityTick(calendarAt(lead, at)), facts = { minuteOfDay: hour * 60 + minute, season, statistic: () => 0n, itemCount: () => 0 };
    return asked.map((condition) => questConditionMet(condition, facts) ? 1 : 0).join('');
  };
  const now = said(tick);
  for (const talk of [...ctx.db.active_dialogue.iter()]) if (said(talk.judgedTick) !== now) ctx.db.active_dialogue.identity.update({ ...talk, judgedTick: tick });
}

/** The player picks a talk in the menu, or an answer in a talk. Says where the talk is then: null when it is over. */
export function chooseInQuestTalk(ctx: Context, s: QuestServices, { npcId, nodeId }: Speaking, menuNode: string, choiceId: string, tick: bigint): { readonly nodeId: string | null; readonly questAction?: 'accept' | 'turn_in' } {
  const now = () => tick;
  const at = readQuestTalkNode(nodeId);
  if (at === null) {
    const gift = nodeId === menuNode ? questGifts(ctx, s, npcId).find(({ id }) => id === choiceId) : undefined;
    if (gift !== undefined) {
      s.take(ctx, ctx.sender, gift.itemKind, gift.count);
      // Into the store first: the count looks at the quest, and there everything that lies in it is counted once.
      if (gift.store !== undefined) putInStore(ctx, gift.store, gift.itemKind, BigInt(gift.count));
      s.record(ctx, ctx.sender, QUEST_OWN_COUNTER, BigInt(gift.count), tick, `${gift.questId}:${gift.goalId}`);
      return { nodeId: menuNode };
    }
    const picked = readQuestTalkNode(choiceId), entry = nodeId !== menuNode || picked === null ? undefined : questMenu(ctx, s, npcId, now).find(({ questId, talk }) => questId === picked.questId && talk.id === picked.talkId);
    if (entry === undefined) throw new SenderError('dialogue_choice_unavailable');
    return { nodeId: questTalkNode(entry.questId, entry.talk.id, entry.talk.pages[0]!.id) };
  }
  const place = placeOf(ctx, s, at.questId, now);
  if (place === null) throw new SenderError('quest_not_found');
  const said = answerInQuestTalk(place, at.talkId, at.pageId ?? '', choiceId, questFacts(ctx, s, ctx.sender), tick);
  if (!said.ok) throw new SenderError(said.reason === 'quest_answer_unavailable' ? 'dialogue_choice_unavailable' : said.reason);
  if (said.accept === true) { acceptQuest(ctx, s, at.questId, tick); creditQuestSpeaker(ctx, s, at.questId, npcId, tick); }
  if (said.step !== undefined) moveQuest(ctx, s, place.graph, said.step, tick);
  const questAction = said.accept === true ? 'accept' : said.step?.changes.some((change) => change.kind === 'ended' && change.outcome === 'success') === true ? 'turn_in' : undefined;
  return { nodeId: said.to === null ? null : said.to === QUEST_TALK_MENU ? menuNode : questTalkNode(at.questId, at.talkId, said.to), ...(questAction === undefined ? {} : { questAction }) };
}

/**
 * Whoever closes the game in the middle of a talk is gone after a while, and the person they spoke with goes back to the
 * day's work. Without this the person would stand there until that very player came back.
 */
export function endTalksOfTheGone(ctx: Pick<Context, 'db'>, present: (identity: string) => boolean): void {
  for (const { identity } of [...ctx.db.active_dialogue.iter()]) if (!present(identity.toHexString())) ctx.db.active_dialogue.identity.delete(identity);
}
