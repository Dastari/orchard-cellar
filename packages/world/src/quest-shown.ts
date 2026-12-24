import { SenderError, t } from 'spacetimedb/server';
import {
  openQuestTalks, questOwnNpcId, questShownAnswers, questShownAtAll, questShownNow, questShownAs, questShowsAnything, questTalkNode, runtimeQuestGraph,
  type QuestGraph, type QuestRun, type QuestShown,
} from '@orchard/sim/quest-engine';
import type { WorldReducerContext as Context } from './index.js';
import { questFacts, questRunOf, type QuestServices } from './quest-runs.js';

/**
 * People and things that only one player sees. Design: wiki `Roadmap/Private Scenes`, "Behind a curtain".
 *
 * They are not in `world_npc` or `placeable`: nothing of them is kept, it is worked out from where the player stands in
 * their quests, and sent to that player only. The row names no quest, and the content that everybody has says no more
 * than that a quest shows something.
 */
export const questShownRow = t.row('QuestOwnShown', {
  npcId: t.u64(), kind: t.string(), spaceId: t.u32(), tileX: t.u32(), tileY: t.u32(), facing: t.string(),
  name: t.string(),
  /** What the key does beside a thing. */
  line: t.option(t.string()),
  /** The outfit of a person, or the item or object a thing looks like, as JSON. */
  look: t.string(),
  /** Whether the key does anything there now. */
  answers: t.bool(),
  /** Whether a glint shows from a little way off that something can be done there. */
  glint: t.bool(),
});

/** The person a player speaks with has a dialogue of the game; somebody of their own quest has none. */
export const QUEST_OWN_DIALOGUE = 'own';
/** The first page of somebody of a quest's own, with what they say to begin with. */
export const QUEST_OWN_MENU = 'menu';
export const QUEST_OWN_GOODBYE = 'goodbye';

export interface OwnShown { readonly graph: QuestGraph; readonly run: QuestRun; readonly entry: QuestShown; readonly npcId: bigint }
/** What is needed to see who is there. Not the clock: a view that could read it would run again on every tick. */
type ShownServices = Pick<QuestServices, 'registry' | 'words'>;
function* shownTo(ctx: Context, s: ShownServices): Generator<{ readonly graph: QuestGraph; readonly run: QuestRun; readonly shown: readonly QuestShown[] }> {
  const registry = s.registry(ctx);
  // Finished quests are looked at too: some of it stays.
  for (const { questId } of [...ctx.db.player_quest_run.by_identity.filter(ctx.sender)]) {
    const graph = runtimeQuestGraph(registry, questId);
    if (graph === null || !questShowsAnything(graph)) continue;
    const run = questRunOf(ctx, ctx.sender, graph);
    if (run !== null) yield { graph, run, shown: questShownNow(graph, run, s.words(ctx)) };
  }
}
export const questShownRows = (ctx: Context, s: ShownServices) => [...shownTo(ctx, s)].flatMap(({ graph, run, shown }) => shown.map((entry) => { const answers = questShownAnswers(graph, run, entry); return {
  npcId: questOwnNpcId(graph.id, entry.id), kind: entry.kind, spaceId: entry.spaceId, tileX: entry.tileX, tileY: entry.tileY, name: entry.name,
  facing: entry.kind === 'person' ? entry.facing : 'down', line: entry.kind === 'thing' ? entry.line : undefined,
  look: JSON.stringify(entry.kind === 'person' ? entry.outfit : entry.look), answers,
  glint: answers && entry.kind === 'thing' && entry.quiet !== true,
}; }));
/** The one of them that is meant. Null when this player does not see it now. */
export function questShownTo(ctx: Context, s: QuestServices, npcId: bigint): OwnShown | null {
  for (const { graph, run, shown } of shownTo(ctx, s)) {
    const entry = questShownAs(graph, shown, npcId);
    if (entry !== undefined) return { graph, run, entry, npcId };
  }
  return null;
}
export const questShownGreets = ({ entry }: OwnShown): string | undefined => entry.kind === 'person' ? entry.greeting : undefined;

/** Where a talk with somebody of a quest's own begins: with their greeting, or with the first thing they have to say. */
export function openOwnTalk(ctx: Context, s: QuestServices, own: OwnShown): string {
  if (questShownGreets(own) !== undefined) return QUEST_OWN_MENU;
  const { graph, run, npcId } = own, first = openQuestTalks({ graph, run, offered: false }, questFacts(ctx, s, ctx.sender), npcId)[0]?.talk;
  if (first === undefined) throw new SenderError('npc_dialogue_unavailable');
  return questTalkNode(graph.id, first.id, first.pages[0]!.id);
}
/** Their name. In a talk that goes on after they are gone, `questId` says where to look. */
export function ownName(ctx: Context, s: QuestServices, npcId: bigint, questId?: string): string {
  const graph = questId === undefined ? null : runtimeQuestGraph(s.registry(ctx), questId);
  return (questShownTo(ctx, s, npcId)?.entry ?? (graph === null ? undefined : questShownAs(graph, questShownAtAll(graph, s.words(ctx)), npcId)))?.name ?? '';
}
