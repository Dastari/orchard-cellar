import { SenderError, table, t } from 'spacetimedb/server';
import { anchorTile, tileAnchor, TILE_SIZE_FIXED, TRAVEL, travelLanding } from '@orchard/sim';
import {
  openQuestScene, QUEST_SCENE_BEGIN, QUEST_SCENE_LIMITS, questSceneAnswered, questSceneCalled, questSceneCoversOrHolds, questSceneHeldTicksBefore, questSceneIssues, questSceneLeads, questSceneMark, questSceneMayBegin, questSceneNext, questSceneScreen, questSceneShown, questStage,
  readQuestScene, runtimeQuestGraph, testScene, type QuestGraph, type QuestScene, type QuestScenePath, type QuestSceneShown,
} from '@orchard/sim/quest-engine';
import type { TravelServices, WorldReducerContext as Context } from './index.js';
import { endQuestScene, questFacts, running, type QuestServices } from './quest-runs.js';
import { refuseStanding, type Traveller } from './travel.js';

/**
 * Scenes that only one player sees. Design: wiki `Roadmap/Private Scenes`, "Behind a curtain".
 *
 * The world keeps which step runs and since when, and does nothing in between: the game of that player draws the walks,
 * the light and the doors from it. Nothing of a scene is in the shared world, and only the step that runs is sent,
 * with the bare looks of those who come in the next seconds, so that their pictures are there when they are.
 */
export const player_scene = table(
  {
    name: 'player_scene',
    indexes: [
      { accessor: 'by_identity', algorithm: 'btree', columns: ['identity'] },
      { accessor: 'by_state', algorithm: 'btree', columns: ['state'] },
    ],
  },
  {
    id: t.string().primaryKey(), identity: t.identity(),
    /** Where the scene comes from: 'test', 'trial' for one that a writer tries, or a stage of a quest (`questSource`). */ source: t.string(),
    /** 'waits' for its player to be near and free, is 'called' until their screen shows the game, or 'plays'. The scene of a stage is 'over' until the stage is; any other has no row then. */ state: t.string(),
    spaceId: t.u16(), tileX: t.i32(), tileY: t.i32(),
    /** Every step that was taken. The last one runs. */ path: t.array(t.u16()),
    stepTick: t.u64(), /** When the step is over. None: a question that waits for as long as the player likes. */ dueTick: t.option(t.u64()),
    /** Since when nobody is there to see it. */ leftTick: t.option(t.u64()),
  },
);
/** Somebody who may write content tries a scene in the game. It holds where they stood, and the scene as it is on their
 * desk. While there is a row nothing they do counts, and nobody can hurt them: see `whileTrying` and `triesScene`. */
export const scene_trial = table(
  { name: 'scene_trial' },
  { identity: t.identity().primaryKey(), spaceId: t.u16(), x: t.i32(), y: t.i32(), facing: t.string(), scene: t.string(), startedTick: t.u64() },
);
/** Scenes this character has finished at least once, so they may skip them on a second viewing. Never written for trials. */
export const player_scene_seen = table(
  {
    name: 'player_scene_seen',
    indexes: [{ accessor: 'by_identity', algorithm: 'btree', columns: ['identity'] }],
  },
  { id: t.string().primaryKey(), identity: t.identity(), sceneKey: t.string(), seenAtTick: t.u64() },
);
/** The step that runs. Of what follows it says only which pictures to fetch. */
export const ownSceneRow = t.object('OwnSceneRecord', {
  spaceId: t.u16(), /** How many steps were taken, so an answer that comes late is not taken for another question. */ step: t.u32(),
  stepTick: t.u64(), dueTick: t.option(t.u64()), /** Whether they only try it, from Studio. */ tries: t.bool(),
  /** Whether the player has seen this scene before and may skip it now. */ canSkip: t.bool(),
  /** `QuestSceneShown` as JSON, or `QuestSceneCalled`: a scene would go on here as soon as their screen shows the game. */ shown: t.string(),
});

type Identity = Context['sender'];
type Row = NonNullable<ReturnType<Context['db']['player_scene']['id']['find']>>;
/** What a scene of a quest needs from the world. A view has no more than this, and reads no clock. */
export type SceneContent = Pick<QuestServices, 'registry' | 'words'>;
const TEST = 'test', TRIAL = 'trial', WAITING_LOOK_TICKS = 10n;
/** A tester whose game never comes back from Studio is sent home after this. */
const TRIAL_WAITS_TICKS = 60n * 20n;
/** The longest scene there can be is much shorter. */
const TRIAL_LETTERS = 60_000;
/** When the time of a question is up, the game of the player says that they saw it and kept silent. Nothing heard for so
 * long after it: they did not see it, because of a lost line or a loading screen, and are asked again later. */
const SILENCE_HEARD_TICKS = 100n;
const rowId = (identity: Identity, source: string): string => JSON.stringify([identity.toHexString(), source]);
/** The stage of a quest that a scene belongs to. A quest that is taken again plays it again. */
interface QuestSource { readonly questId: string; readonly stage: string; readonly run: number }
const questSource = ({ questId, stage, run }: QuestSource): string => JSON.stringify([questId, stage, run]);
function readQuestSource(source: string): QuestSource | null {
  if (!source.startsWith('[')) return null;
  const [questId, stage, run] = JSON.parse(source) as [string, string, number];
  return { questId, stage, run };
}
/** Stable key for remembering a finished scene across runs. Null for a trial so nothing of a trial is remembered. */
function seenKey(source: string): string | null {
  if (source === TRIAL) return null;
  const from = readQuestSource(source);
  return from === null ? source : JSON.stringify([from.questId, from.stage]);
}
function hasSeenScene(ctx: Pick<Context, 'db'>, identity: Identity, source: string): boolean {
  const key = seenKey(source), tableRef = ctx.db.player_scene_seen;
  return key !== null && tableRef !== undefined && tableRef.id.find(rowId(identity, key)) !== null;
}
function markSceneSeen(ctx: Pick<Context, 'db'>, identity: Identity, source: string, tick: bigint): void {
  const key = seenKey(source), tableRef = ctx.db.player_scene_seen;
  if (key === null || tableRef === undefined) return;
  const id = rowId(identity, key);
  if (tableRef.id.find(id) === null) tableRef.insert({ id, identity, sceneKey: key, seenAtTick: tick });
}
function sceneOf(ctx: Context, c: SceneContent, row: Row): QuestScene | null {
  if (row.source === TEST) return testScene(row.spaceId, row.tileX, row.tileY);
  if (row.source === TRIAL) { const tried = ctx.db.scene_trial.identity.find(row.identity); return tried === null ? null : readQuestScene(tried.scene); }
  const from = readQuestSource(row.source), graph = from && runtimeQuestGraph(c.registry(ctx), from.questId);
  return graph ? openQuestScene(questStage(graph, from!.stage)?.scene, c.words(ctx)) : null;
}
/** Whether somebody only tries a scene now. */
export const triesScene = (ctx: Pick<Context, 'db'>, identity: Identity): boolean => ctx.db.scene_trial.identity.find(identity) !== null;

function near(p: Traveller, row: Row, tiles: number): boolean {
  const dx = p.x - (row.tileX + .5) * TILE_SIZE_FIXED, dy = p.y - (row.tileY + 1) * TILE_SIZE_FIXED;
  return p.spaceId === row.spaceId && dx * dx + dy * dy <= (tiles * TILE_SIZE_FIXED) ** 2;
}
const fights = (ctx: Context, identity: Identity, tick: bigint): boolean => {
  const fought = ctx.db.player_travel.identity.find(identity)?.fightTick ?? 0n;
  return fought !== 0n && fought + BigInt(TRAVEL.fightRest) > tick;
};
/** Why no scene can begin for this player now, or null. They may be on their feet. */
function refuseScene(ctx: Context, s: TravelServices, p: Traveller, tick: bigint): string | null {
  if (fights(ctx, p.identity, tick)) return 'Not in a fight';
  if (ctx.db.active_dialogue.identity.find(p.identity) !== null) return 'Finish your talk first';
  if ([...ctx.db.travel_cast.by_owner.filter(p.identity)].length > 0) return 'You are about to travel';
  if (s.rogueRunForIdentity(ctx, p.identity) !== null || s.spaceIsDelve(ctx, p.spaceId)) return 'Not in a delve';
  return refuseStanding(ctx, s, p, tick, true);
}
function run(ctx: Context, s: TravelServices, q: QuestServices, row: Row, scene: QuestScene, path: QuestScenePath | null, tick: bigint): void {
  const step = path === null ? undefined : scene.steps[path.at(-1)!];
  if (path === null || step === undefined) { finish(ctx, s, q, row, scene.steps[row.path.at(-1)!]?.ends, tick); return; }
  ctx.db.player_scene.id.update({ ...row, state: 'plays', path: [...path], stepTick: tick, dueTick: tick + BigInt(step.ticks), leftTick: undefined });
}

/** The scene is over. Its quest hears how it ended. A test and a trial end without a trace. */
function finish(ctx: Context, s: TravelServices, q: QuestServices, row: Row, ends: string | undefined, tick: bigint): void {
  const from = readQuestSource(row.source);
  if (row.source === TRIAL) { endTrial(ctx, s, row.identity); return; }
  markSceneSeen(ctx, row.identity, row.source, tick);
  if (from === null) { ctx.db.player_scene.id.delete(row.id); return; }
  // Before the quest moves on: what it does next may look at the scenes of this player.
  ctx.db.player_scene.id.update({ ...row, state: 'over', dueTick: undefined, leftTick: undefined });
  endQuestScene(ctx, q, row.identity, from.questId, from.stage, ends, tick);
}
/** Goes back to the last safe point, and waits there. A trial does not wait: its tester goes home. */
const breakOff = (ctx: Context, s: TravelServices, row: Row, scene: QuestScene, tick: bigint): void => { if (row.source === TRIAL) { endTrial(ctx, s, row.identity); return; } ctx.db.player_scene.id.update({ ...row, state: 'waits', path: [...questSceneMark(scene, row.path)], stepTick: tick, dueTick: undefined, leftTick: tick }); };
/** Breaks off any running scene for `identity` (on disconnect, knockout, or delve exit). */
export function pauseScenesFor(ctx: Context, s: TravelServices, q: SceneContent, identity: Identity, tick: bigint, leaves = true): void {
  for (const row of [...ctx.db.player_scene.by_identity.filter(identity)]) {
    // The tester comes back from Studio into a trial that is called already.
    if (leaves && row.source === TRIAL) { endTrial(ctx, s, row.identity); continue; }
    const scene = row.state === 'plays' ? sceneOf(ctx, q, row) : null;
    if (scene !== null) breakOff(ctx, s, row, scene, tick);
  }
}
/** The caller's connection has ended or is new. They count as online for a while after they have gone, and must not miss
 * what plays meanwhile. */
export function pauseScenes(ctx: Context, s: TravelServices, q: SceneContent, tick: bigint, leaves: boolean): void {
  pauseScenesFor(ctx, s, q, ctx.sender, tick, leaves);
}

/** Every running quest whose stage has a scene waits for its player to come by. What belongs to a stage that is over goes. */
export function offerScenes(ctx: Context, q: QuestServices, identity: Identity, tick: bigint): void {
  const wanted = new Map<string, QuestScene>();
  for (const { graph, run: at } of running(ctx, q, identity, hasScene)) {
    const scene = openQuestScene(questStage(graph, at.stage)?.scene, q.words(ctx));
    if (scene !== null) wanted.set(questSource({ questId: graph.id, stage: at.stage, run: at.run }), scene);
  }
  for (const row of [...ctx.db.player_scene.by_identity.filter(identity)]) if (readQuestSource(row.source) !== null && !wanted.delete(row.source)) ctx.db.player_scene.id.delete(row.id);
  for (const [source, { spaceId, tileX, tileY }] of wanted) ctx.db.player_scene.insert({ id: rowId(identity, source), identity, source, state: 'waits', spaceId, tileX, tileY, path: [...QUEST_SCENE_BEGIN], stepTick: tick, dueTick: undefined, leftTick: undefined });
}
const hasScene = ({ stages }: QuestGraph): boolean => stages.some(({ scene }) => scene !== undefined);

export function stepScenes(ctx: Context, s: TravelServices, q: QuestServices, tick: bigint): void {
  for (const row of [...ctx.db.player_scene.by_state.filter('plays')]) {
    const scene = sceneOf(ctx, q, row), p = ctx.db.player_position.identity.find(row.identity);
    if (scene === null) { forget(ctx, s, row); continue; }
    // Nobody is there to see it, or something else needs their eyes: it goes on later from its last safe point.
    if (p === null || !near(p, row, QUEST_SCENE_LIMITS.awayTiles) || ctx.db.player_public.identity.find(row.identity)?.online !== true || fights(ctx, row.identity, tick) || ctx.db.player_stats?.identity.find(row.identity)?.healthCenti === 0) {
      breakOff(ctx, s, row, scene, tick);
    } else if (row.dueTick !== undefined && tick >= row.dueTick) {
      if (scene.steps[row.path.at(-1)!]?.ask === undefined) run(ctx, s, q, row, scene, questSceneNext(scene, row.path), tick);
      else if (tick >= row.dueTick + SILENCE_HEARD_TICKS) breakOff(ctx, s, row, scene, tick);
    }
  }
  if (tick % WAITING_LOOK_TICKS !== 0n) return;
  for (const row of ['waits', 'called'].flatMap((state) => [...ctx.db.player_scene.by_state.filter(state)])) {
    const scene = sceneOf(ctx, q, row), p = ctx.db.player_position.identity.find(row.identity), left = row.leftTick === undefined ? 0n : tick - row.leftTick;
    // A test that nobody comes back to is over. It would only surprise its tester later.
    if (scene === null || row.source === TRIAL && left > TRIAL_WAITS_TICKS) { forget(ctx, s, row); continue; }
    if (left > BigInt(QUEST_SCENE_LIMITS.forgottenAfterTicks)) {
      if (readQuestSource(row.source) === null) ctx.db.player_scene.id.delete(row.id);
      // Of a quest they have long forgotten what was said, so it begins anew when they come by.
      else ctx.db.player_scene.id.update({ ...row, state: 'waits', path: [...QUEST_SCENE_BEGIN], leftTick: undefined });
      continue;
    }
    const state = p !== null && canGoOn(ctx, s, q, row, scene, p, tick) ? 'called' : 'waits';
    // The writer may have moved it.
    if (state !== row.state || scene.tileX !== row.tileX || scene.tileY !== row.tileY || scene.spaceId !== row.spaceId) ctx.db.player_scene.id.update({ ...row, state, spaceId: scene.spaceId, tileX: scene.tileX, tileY: scene.tileY });
  }
}
/** The scene itself is gone: the quest was changed, or its words are lost. */
function forget(ctx: Context, s: TravelServices, row: Row): void { if (row.source === TRIAL) endTrial(ctx, s, row.identity); else ctx.db.player_scene.id.delete(row.id); }
/** Whether any live hostile enemy stands within scene range of `p`. */
function enemyNear(ctx: Context, p: Traveller): boolean {
  const npcs = ctx.db.world_npc;
  if (npcs === undefined) return false;
  const maxDistSq = (QUEST_SCENE_LIMITS.awayTiles * TILE_SIZE_FIXED) ** 2;
  const check = (npcId: bigint): boolean => {
    const npc = npcs.id.find(npcId);
    if (npc === null || npc.health <= 0 || npc.spaceId !== p.spaceId) return false;
    const dx = npc.x - p.x, dy = npc.y - p.y;
    return dx * dx + dy * dy <= maxDistSq;
  };
  for (const profile of ctx.db.outdoor_enemy_profile?.iter() ?? []) if (check(profile.npcId)) return true;
  for (const profile of ctx.db.rogue_enemy_profile?.iter() ?? []) if (check(profile.npcId)) return true;
  return false;
}
function canGoOn(ctx: Context, s: TravelServices, q: QuestServices, row: Row, scene: QuestScene, p: Traveller, tick: bigint): boolean {
  return near(p, row, scene.withinTiles) && !inScene(ctx, row.identity) && (row.source === TRIAL) === triesScene(ctx, row.identity) && refuseScene(ctx, s, p, tick) === null
    && (row.source === TRIAL || !questSceneCoversOrHolds(scene) || !enemyNear(ctx, p))
    // At night, in autumn: asked before it begins, never in the middle. Whoever tries a scene has no need to wait.
    && (row.source === TRIAL || row.path.length > 1 || scene.when === undefined || questSceneMayBegin(scene, questFacts(ctx, q, row.identity)));
}
/** The caller's screen shows the game, so nothing is missed: the scene that was called goes on. */
export function lookAtScene(ctx: Context, s: TravelServices, q: QuestServices, tick: bigint): void {
  const p = ctx.db.player_position.identity.find(ctx.sender), trying = triesScene(ctx, ctx.sender), row = [...ctx.db.player_scene.by_identity.filter(ctx.sender)].find(({ state, source }) => state === 'called' && (source === TRIAL) === trying), scene = row === undefined ? null : sceneOf(ctx, q, row);
  if (p !== null && row !== undefined && scene !== null && canGoOn(ctx, s, q, row, scene, p, tick)) run(ctx, s, q, row, scene, row.path, tick);
}

/** Whether a scene plays for somebody now. Nobody can trade with them or invite them until it is over. */
export const inScene = (ctx: Pick<Context, 'db'>, identity: Identity): boolean => [...ctx.db.player_scene.by_identity.filter(identity)].some(({ state }) => state === 'plays');
export function refuseInScene(ctx: Pick<Context, 'db'>, ...people: readonly Identity[]): void { if (people.some((identity) => inScene(ctx, identity) || triesScene(ctx, identity))) throw new SenderError('player_is_busy'); }

function playingScene(ctx: Context, c: SceneContent, identity: Identity): { readonly row: Row; readonly scene: QuestScene } | null {
  const trying = triesScene(ctx, identity);
  for (const row of ctx.db.player_scene.by_identity.filter(identity)) {
    if (row.state !== 'plays' || (row.source === TRIAL) !== trying) continue;
    const scene = sceneOf(ctx, c, row);
    if (scene !== null) return { row, scene };
  }
  return null;
}
/** Whether a scene currently holds `identity` still. The server never holds longer than 30 seconds without a question. */
export function heldInScene(ctx: Context, c: SceneContent, identity: Identity, tick: bigint): boolean {
  const active = playingScene(ctx, c, identity);
  if (active === null) return false;
  const { row, scene } = active, step = scene.steps[row.path.at(-1) ?? -1];
  const elapsed = tick > row.stepTick ? Number(tick - row.stepTick) : 0;
  if (!questSceneScreen(scene, row.path, elapsed).held) return false;
  if (step?.ask !== undefined) return true;
  return questSceneHeldTicksBefore(scene, row.path) + elapsed <= QUEST_SCENE_LIMITS.holdTicksWithoutQuestion;
}
/** Whether `identity` is held or behind a dark/covered screen in a scene, so nothing in the world can hurt them. */
export function protectedInScene(ctx: Context, c: SceneContent, identity: Identity, tick: bigint): boolean {
  if (heldInScene(ctx, c, identity, tick)) return true;
  const active = playingScene(ctx, c, identity);
  if (active === null) return false;
  const elapsed = tick > active.row.stepTick ? Number(tick - active.row.stepTick) : 0;
  return (questSceneScreen(active.scene, active.row.path, elapsed).cover?.level ?? 0) > 0;
}

/** Strips hold from `shown` if a bypassed scene already exceeded the 30-second hold limit without a question. */
function capShownHold(scene: QuestScene, path: QuestScenePath, shown: QuestSceneShown): QuestSceneShown {
  const step = scene.steps[path.at(-1) ?? -1];
  if (step?.ask !== undefined || questSceneHeldTicksBefore(scene, path) < QUEST_SCENE_LIMITS.holdTicksWithoutQuestion) return shown;
  const does = shown.does.filter((move) => move.kind !== 'hold' || !move.on);
  const screen = shown.screen === undefined ? undefined : { ...shown.screen, held: false };
  return { ...shown, does, ...(screen === undefined ? {} : { screen }) };
}

export const ownSceneRows = (ctx: Context, c: SceneContent) => {
  const trying = triesScene(ctx, ctx.sender);
  return [...ctx.db.player_scene.by_identity.filter(ctx.sender)].flatMap((row) => {
    const scene = (row.source === TRIAL) !== trying || row.state !== 'called' && row.state !== 'plays' ? null : sceneOf(ctx, c, row);
    const shown = scene === null ? null : row.state === 'called' ? questSceneCalled(scene, row.path) : capShownHold(scene, row.path, questSceneShown(scene, row.path)!);
    return shown === null ? [] : [{ spaceId: row.spaceId, step: row.path.length, stepTick: row.stepTick, dueTick: row.dueTick, tries: row.source === TRIAL, canSkip: row.state === 'plays' && hasSeenScene(ctx, row.identity, row.source), shown: JSON.stringify(shown) }];
  });
};

/** Skips a playing scene to its end. Refused on the first viewing; always allowed from the second viewing on. */
export function skipScene(ctx: Context, s: TravelServices, q: QuestServices, tick: bigint): void {
  const active = playingScene(ctx, q, ctx.sender);
  if (active === null) throw new SenderError('scene_not_playing');
  const { row, scene } = active;
  if (!hasSeenScene(ctx, row.identity, row.source)) throw new SenderError('scene_cannot_skip');
  let path: QuestScenePath = row.path;
  for (let steps = 0; steps <= scene.steps.length; steps += 1) {
    const next = questSceneNext(scene, path);
    if (next === null) break;
    path = next;
  }
  finish(ctx, s, q, row, scene.steps[path.at(-1)!]?.ends, tick);
}

/** The question that is open for the caller now. */
function openQuestion(ctx: Context, c: SceneContent, step: number): { readonly row: Row; readonly scene: QuestScene } {
  for (const row of ctx.db.player_scene.by_identity.filter(ctx.sender)) {
    const scene = row.state === 'plays' && row.path.length === step ? sceneOf(ctx, c, row) : null;
    if (scene?.steps[row.path.at(-1)!]?.ask !== undefined) return { row, scene };
  }
  throw new SenderError('scene_question_over');
}
/** `''` is to say nothing: the player chose it, or watched the time run out. */
export function answerScene(ctx: Context, s: TravelServices, q: QuestServices, step: number, answerId: string, tick: bigint): void {
  const { row, scene } = openQuestion(ctx, q, step), path = answerId === '' ? questSceneNext(scene, row.path) : questSceneAnswered(scene, row.path, answerId);
  if (path === undefined) throw new SenderError('scene_answer_unknown');
  run(ctx, s, q, row, scene, path, tick);
}
/** For players who have switched off the time to answer. */
export function waitForSceneAnswer(ctx: Context, c: SceneContent, step: number): void { const { row } = openQuestion(ctx, c, step); if (row.dueTick !== undefined) ctx.db.player_scene.id.update({ ...row, dueTick: undefined }); }

/** Plays the test scene around the caller, once their game has its pictures. Whoever calls it has shown that they may. */
export function startTestScene(ctx: Context, s: TravelServices, tick: bigint): void {
  const p = ctx.db.player_position.identity.find(ctx.sender), id = rowId(ctx.sender, TEST);
  if (p === null) throw new SenderError('player_not_found');
  if (inScene(ctx, ctx.sender)) throw new SenderError('A scene is playing already');
  const refused = refuseScene(ctx, s, p, tick);
  if (refused !== null) throw new SenderError(refused);
  ctx.db.player_scene.id.delete(id);
  ctx.db.player_scene.insert({ id, identity: ctx.sender, source: TEST, state: 'called', spaceId: p.spaceId, ...anchorTile(p), path: [...QUEST_SCENE_BEGIN], stepTick: tick, dueTick: undefined, leftTick: tick });
}

/**
 * Plays a scene from Studio for the caller, at its real place and from any point of it. Whoever calls it has shown that
 * they may write quests and that their character is out of the world, in Studio. They are set beside the scene and find
 * themselves there when they come back into the game.
 */
export function startTrial(ctx: Context, s: TravelServices, text: string, path: readonly number[], tick: bigint): void {
  const p = ctx.db.player_position.identity.find(ctx.sender);
  if (p === null) throw new SenderError('player_not_found');
  if (text.length > TRIAL_LETTERS) throw new SenderError('scene_too_long');
  let scene: QuestScene | null;
  try { scene = readQuestScene(text); } catch { scene = null; }
  if (scene === null || questSceneIssues(scene).length > 0 || !questSceneLeads(scene, path)) throw new SenderError('scene_not_finished');
  if (s.activeSpaceDefinition(ctx, scene.spaceId, s.instanceForSpace(ctx, scene.spaceId)) == null || s.spaceIsDelve(ctx, scene.spaceId)) throw new SenderError('scene_place_not_there');
  const taken = new Set([...scene.cast, ...scene.steps.flatMap(({ does }) => does.flatMap((move) => 'tileX' in move ? [move] : []))].map(({ tileX, tileY }) => `${tileX},${tileY}`));
  const spot = travelLanding(scene, s.collisionForSpace(ctx, scene.spaceId), { tiles: scene.withinTiles, allowed: (tileX, tileY) => !taken.has(`${tileX},${tileY}`) });
  if (spot === null) throw new SenderError('scene_place_blocked');
  // A second try from Studio still goes home to where the first one began.
  endTrial(ctx, s, ctx.sender);
  for (const row of [...ctx.db.player_scene.by_identity.filter(ctx.sender)]) if (row.state === 'called') ctx.db.player_scene.id.update({ ...row, state: 'waits' });
  const home = ctx.db.player_position.identity.find(ctx.sender)!, foot = tileAnchor(spot.tileX, spot.tileY);
  ctx.db.scene_trial.insert({ identity: ctx.sender, spaceId: home.spaceId, x: home.x, y: home.y, facing: home.facing, scene: text, startedTick: tick });
  ctx.db.player_scene.insert({ id: rowId(ctx.sender, TRIAL), identity: ctx.sender, source: TRIAL, state: 'called', spaceId: scene.spaceId, tileX: scene.tileX, tileY: scene.tileY, path: [...path], stepTick: tick, dueTick: undefined, leftTick: tick });
  s.teleportPlayer(ctx, home, scene.spaceId, foot.x, foot.y);
}
/** Whoever tried a scene stands again where they stood, and nothing is left of it. */
export function endTrial(ctx: Context, s: TravelServices, identity: Identity): void {
  const tried = ctx.db.scene_trial.identity.find(identity), p = ctx.db.player_position.identity.find(identity);
  ctx.db.player_scene.id.delete(rowId(identity, TRIAL));
  if (tried === null) return;
  if (p !== null) s.teleportPlayer(ctx, { ...p, facing: tried.facing }, tried.spaceId, tried.x, tried.y);
  // Last, so that nothing on the way home counts either.
  ctx.db.scene_trial.identity.delete(identity);
}
