import { SenderError, t } from 'spacetimedb/server';
import {
  findQuestTalk, openQuestTalks, questOwnNpcId, questPersonNow, questShownAnswers, questShownAtAll, questShownNow, questShownAs, questShownWhile, questShowsAnything, questTalkNode, questWorkAt, readQuestTalkNode, runtimeQuestGraph,
  type QuestGraph, type QuestPersonNow, type QuestRun, type QuestShown, type QuestShownFigure,
} from '@orchard/sim/quest-engine';
import type { ContentRegistry } from '@orchard/sim';
import type { WorldReducerContext as Context } from './index.js';
import { questFacts, questRunOf, type QuestServices } from './quest-runs.js';

/**
 * People and things that only one player sees, and what this player finds different. Design: wiki
 * `Roadmap/Private Scenes`, "Behind a curtain" and "The world after it".
 *
 * They are not in `world_npc` or `placeable`: nothing of them is kept, it is worked out from where the player stands in
 * their quests, and sent to that player only. The row names no quest, and the content that everybody has says no more
 * than that a quest shows something.
 *
 * A row is a `person` or a `thing` of the quest's own, or a difference: `gone`, where `npcId` is somebody whom everybody
 * else still sees, and `object`, where what stands on that tile looks different. A `follower` is a person who walks along:
 * the tile is only where they began, and the client says where they are now.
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
  /** For a person: whose work they do while that one is gone. Speaking to them is speaking to that one. */
  standsFor: t.option(t.u64()),
});

/** The person a player speaks with has a dialogue of the game; somebody of their own quest has none. */
export const QUEST_OWN_DIALOGUE = 'own';
/** The first page of somebody of a quest's own, with what they say to begin with. */
export const QUEST_OWN_MENU = 'menu';
export const QUEST_OWN_GOODBYE = 'goodbye';

export interface OwnShown { readonly graph: QuestGraph; readonly run: QuestRun; readonly entry: QuestShownFigure; readonly npcId: bigint }
/** What is needed to see who is there. Not the clock: a view that could read it would run again on every tick. */
type ShownServices = Pick<QuestServices, 'registry' | 'words' | 'statisticValue'>;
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
const runtimeIdOf = (registry: ContentRegistry, npc: `npc:${string}`): bigint | undefined => { const known = registry.npcs.get(npc); return known === undefined ? undefined : BigInt(known.runtimeId); };
const npcOf = (registry: ContentRegistry, npcId: bigint): `npc:${string}` | undefined => { const id = npcId.toString(); for (const npc of registry.npcs.values()) if (npc.runtimeId === id) return npc.id; return undefined; };
export function questShownRows(ctx: Context, s: ShownServices) {
  const quests = [...shownTo(ctx, s)], all = quests.flatMap(({ shown }) => shown), registry = s.registry(ctx), gone = new Set<string>();
  const nowhere = { spaceId: 0, tileX: 0, tileY: 0, facing: 'down', name: '', line: undefined as string | undefined, look: '{}', answers: false, glint: false, standsFor: undefined as bigint | undefined };
  return quests.flatMap(({ graph, run, shown }) => shown.flatMap((entry) => {
    if (entry.kind === 'npc') {
      const npcId = runtimeIdOf(registry, entry.npc);
      if (npcId === undefined || entry.gone !== true || gone.has(entry.npc)) return [];
      gone.add(entry.npc);
      return [{ ...nowhere, npcId, kind: 'gone' }];
    }
    const { spaceId, tileX, tileY } = entry, at = { ...nowhere, npcId: questOwnNpcId(graph.id, entry.id), kind: entry.kind as string, spaceId, tileX, tileY };
    if (entry.kind === 'object') return [{ ...at, look: JSON.stringify({ ...entry.look, there: entry.object }) }];
    if (entry.kind === 'person' && entry.standsFor !== undefined) {
      // They come when the other goes, and nobody has two of them.
      const standsFor = runtimeIdOf(registry, entry.standsFor);
      return standsFor === undefined || questPersonNow(entry.standsFor, all).standIn !== entry ? [] : [{ ...at, name: entry.name, facing: entry.facing, look: JSON.stringify(entry.outfit), answers: true, standsFor }];
    }
    const work = entry.kind === 'thing' ? questWorkAt(graph, run, at.npcId, { statistic: (kind, subject) => s.statisticValue(ctx, ctx.sender, kind, subject) }) : null, answers = questShownAnswers(graph, run, entry, work?.next !== undefined);
    return [{ ...at, ...(followsPlayer(entry) ? { kind: 'follower' } : {}), name: entry.name, facing: entry.kind === 'person' ? entry.facing : 'down', line: entry.kind === 'thing' ? work?.next?.does ?? entry.line : undefined,
      look: JSON.stringify(entry.kind === 'person' ? entry.outfit : work?.look ?? entry.look), answers, glint: answers && entry.kind === 'thing' && entry.quiet !== true }];
  }));
}
/**
 * How this player finds somebody whom everybody sees. In the middle of a talk of a quest (`nodeId`) it is still as it was
 * when that talk began: whoever leaves because of an answer is heard out.
 */
export function questPersonSeen(ctx: Context, s: ShownServices, npcId: bigint, nodeId = ''): QuestPersonNow {
  const registry = s.registry(ctx), npc = npcOf(registry, npcId), at = readQuestTalkNode(nodeId);
  if (npc === undefined) return { gone: false, greeting: undefined, standIn: undefined };
  return questPersonNow(npc, [...shownTo(ctx, s)].flatMap(({ graph, run, shown }) => {
    if (at?.questId !== graph.id) return shown;
    // An offer was made before anything of the quest was there.
    const stage = findQuestTalk(graph, at.talkId)?.stage;
    return stage === undefined ? [] : questShownWhile(graph, run, stage.id, s.words(ctx));
  }));
}
/** Whom somebody of a quest's own stands in for, by their number in the world. */
export function questStandsFor(ctx: Context, s: ShownServices, npcId: bigint): bigint | undefined {
  return questShownRows(ctx, s).find((row) => row.npcId === npcId)?.standsFor;
}
/** The one of them that is meant. Null when this player does not see it now. */
export function questShownTo(ctx: Context, s: ShownServices, npcId: bigint): OwnShown | null {
  for (const { graph, run, shown } of shownTo(ctx, s)) {
    const entry = questShownAs(graph, shown, npcId);
    if (entry !== undefined) return { graph, run, entry, npcId };
  }
  return null;
}
/** Somebody who walks along is always beside the player, in every space. */
export const followsPlayer = (entry: QuestShownFigure): boolean => entry.kind === 'person' && entry.follows === true;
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
