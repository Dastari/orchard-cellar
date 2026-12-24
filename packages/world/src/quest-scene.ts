import { SenderError, table, t } from 'spacetimedb/server';
import { anchorTile, TILE_SIZE_FIXED, TRAVEL } from '@orchard/sim';
import {
  QUEST_SCENE_BEGIN, QUEST_SCENE_LIMITS, questSceneAnswered, questSceneCalled, questSceneMark, questSceneNext, questSceneShown, testScene,
  type QuestScene, type QuestScenePath,
} from '@orchard/sim/quest-engine';
import type { TravelServices, WorldReducerContext as Context } from './index.js';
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
    /** Where the scene comes from. Today there is only 'test'. */ source: t.string(),
    /** 'waits' for its player to be near and free, is 'called' until their screen shows the game, or 'plays'. A scene that is over has no row. */ state: t.string(),
    spaceId: t.u16(), tileX: t.i32(), tileY: t.i32(),
    /** Every step that was taken. The last one runs. */ path: t.array(t.u16()),
    stepTick: t.u64(), /** When the step is over. None: a question that waits for as long as the player likes. */ dueTick: t.option(t.u64()),
    /** Since when nobody is there to see it. */ leftTick: t.option(t.u64()),
  },
);
/** The step that runs. Of what follows it says only which pictures to fetch. */
export const ownSceneRow = t.object('OwnSceneRecord', {
  spaceId: t.u16(), /** How many steps were taken, so an answer that comes late is not taken for another question. */ step: t.u32(),
  stepTick: t.u64(), dueTick: t.option(t.u64()), /** `QuestSceneShown` as JSON, or `QuestSceneCalled`: a scene would go on here as soon as their screen shows the game. */ shown: t.string(),
});

type Identity = Context['sender'];
type Row = NonNullable<ReturnType<Context['db']['player_scene']['id']['find']>>;
const TEST = 'test', WAITING_LOOK_TICKS = 10n;
/** When the time of a question is up, the game of the player says that they saw it and kept silent. Nothing heard for so
 * long after it: they did not see it, because of a lost line or a loading screen, and are asked again later. */
const SILENCE_HEARD_TICKS = 100n;
const rowId = (identity: Identity, source: string): string => JSON.stringify([identity.toHexString(), source]);
const sceneOf = (row: Row): QuestScene | null => row.source === TEST ? testScene(row.spaceId, row.tileX, row.tileY) : null;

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
function run(ctx: Context, row: Row, scene: QuestScene, path: QuestScenePath | null, tick: bigint): void {
  const step = path === null ? undefined : scene.steps[path.at(-1)!];
  if (path === null || step === undefined) { ctx.db.player_scene.id.delete(row.id); return; }
  ctx.db.player_scene.id.update({ ...row, state: 'plays', path: [...path], stepTick: tick, dueTick: tick + BigInt(step.ticks), leftTick: undefined });
}

/** Goes back to the last safe point, and waits there. */
const breakOff = (ctx: Context, row: Row, scene: QuestScene, tick: bigint): void => { ctx.db.player_scene.id.update({ ...row, state: 'waits', path: [...questSceneMark(scene, row.path)], stepTick: tick, dueTick: undefined, leftTick: tick }); };
/** The caller's connection has ended or is new. They count as online for a while after they have gone, and must not miss
 * what plays meanwhile. */
export function pauseScenes(ctx: Context, tick: bigint): void {
  for (const row of [...ctx.db.player_scene.by_identity.filter(ctx.sender)]) {
    const scene = row.state === 'plays' ? sceneOf(row) : null;
    if (scene !== null) breakOff(ctx, row, scene, tick);
  }
}

export function stepScenes(ctx: Context, s: TravelServices, tick: bigint): void {
  for (const row of [...ctx.db.player_scene.by_state.filter('plays')]) {
    const scene = sceneOf(row), p = ctx.db.player_position.identity.find(row.identity);
    if (scene === null) { ctx.db.player_scene.id.delete(row.id); continue; }
    // Nobody is there to see it, or something else needs their eyes: it goes on later from its last safe point.
    if (p === null || !near(p, row, QUEST_SCENE_LIMITS.awayTiles) || ctx.db.player_public.identity.find(row.identity)?.online !== true || fights(ctx, row.identity, tick)) {
      breakOff(ctx, row, scene, tick);
    } else if (row.dueTick !== undefined && tick >= row.dueTick) {
      if (scene.steps[row.path.at(-1)!]?.ask === undefined) run(ctx, row, scene, questSceneNext(scene, row.path), tick);
      else if (tick >= row.dueTick + SILENCE_HEARD_TICKS) breakOff(ctx, row, scene, tick);
    }
  }
  if (tick % WAITING_LOOK_TICKS !== 0n) return;
  for (const row of ['waits', 'called'].flatMap((state) => [...ctx.db.player_scene.by_state.filter(state)])) {
    const scene = sceneOf(row), p = ctx.db.player_position.identity.find(row.identity);
    // A test that nobody comes back to is over. It would only surprise its tester later.
    if (scene === null || row.leftTick !== undefined && tick - row.leftTick > BigInt(QUEST_SCENE_LIMITS.forgottenAfterTicks)) { ctx.db.player_scene.id.delete(row.id); continue; }
    const state = p !== null && canGoOn(ctx, s, row, scene, p, tick) ? 'called' : 'waits';
    if (state !== row.state) ctx.db.player_scene.id.update({ ...row, state });
  }
}
const canGoOn = (ctx: Context, s: TravelServices, row: Row, scene: QuestScene, p: Traveller, tick: bigint): boolean => near(p, row, scene.withinTiles) && !inScene(ctx, row.identity) && refuseScene(ctx, s, p, tick) === null;
/** The caller's screen shows the game, so nothing is missed: the scene that was called goes on. */
export function lookAtScene(ctx: Context, s: TravelServices, tick: bigint): void {
  const p = ctx.db.player_position.identity.find(ctx.sender), row = [...ctx.db.player_scene.by_identity.filter(ctx.sender)].find(({ state }) => state === 'called'), scene = row === undefined ? null : sceneOf(row);
  if (p !== null && row !== undefined && scene !== null && canGoOn(ctx, s, row, scene, p, tick)) run(ctx, row, scene, row.path, tick);
}

/** Whether a scene plays for somebody now. Nobody can trade with them or invite them until it is over. */
export const inScene = (ctx: Pick<Context, 'db'>, identity: Identity): boolean => [...ctx.db.player_scene.by_identity.filter(identity)].some(({ state }) => state === 'plays');
export function refuseInScene(ctx: Pick<Context, 'db'>, ...people: readonly Identity[]): void { if (people.some((identity) => inScene(ctx, identity))) throw new SenderError('player_is_busy'); }

export const ownSceneRows = (ctx: Context) => [...ctx.db.player_scene.by_identity.filter(ctx.sender)].flatMap((row) => {
  const scene = row.state === 'waits' ? null : sceneOf(row), shown = scene === null ? null : row.state === 'called' ? questSceneCalled(scene, row.path) : questSceneShown(scene, row.path);
  return shown === null ? [] : [{ spaceId: row.spaceId, step: row.path.length, stepTick: row.stepTick, dueTick: row.dueTick, shown: JSON.stringify(shown) }];
});

/** The question that is open for the caller now. */
function openQuestion(ctx: Context, step: number): { readonly row: Row; readonly scene: QuestScene } {
  for (const row of ctx.db.player_scene.by_identity.filter(ctx.sender)) {
    const scene = row.state === 'plays' && row.path.length === step ? sceneOf(row) : null;
    if (scene?.steps[row.path.at(-1)!]?.ask !== undefined) return { row, scene };
  }
  throw new SenderError('scene_question_over');
}
/** `''` is to say nothing: the player chose it, or watched the time run out. */
export function answerScene(ctx: Context, step: number, answerId: string, tick: bigint): void {
  const { row, scene } = openQuestion(ctx, step), path = answerId === '' ? questSceneNext(scene, row.path) : questSceneAnswered(scene, row.path, answerId);
  if (path === undefined) throw new SenderError('scene_answer_unknown');
  run(ctx, row, scene, path, tick);
}
/** For players who have switched off the time to answer. */
export function waitForSceneAnswer(ctx: Context, step: number): void { const { row } = openQuestion(ctx, step); if (row.dueTick !== undefined) ctx.db.player_scene.id.update({ ...row, dueTick: undefined }); }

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
