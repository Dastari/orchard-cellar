import type { QuestScene, QuestSceneCoverWay, QuestSceneLookKind, QuestSceneMove } from '../content/quest-scene.js';
import type { QuestScenePath } from './scene.js';

/** Somebody of the scene or a place, and how many times nearer. */
export interface QuestSceneAim { readonly to?: string; readonly at?: { readonly tileX: number; readonly tileY: number }; readonly times: number }
/** What a scene does with the picture of its player. The state is worked out from the steps that were taken, never kept:
 * a scene that is over, broken off or loaded again has none, so nobody can be left in the dark. */
export interface QuestSceneScreen {
  /** `level` goes from 0 to 1. While it `leaves`, the picture comes back. */
  readonly cover?: { readonly way: QuestSceneCoverWay; readonly colour: 'black' | 'white'; readonly round?: string; readonly level: number; readonly leaves: boolean };
  /** Every level that is not 0, from 0 to 1. */
  readonly looks: Readonly<Partial<Record<QuestSceneLookKind, number>>>;
  readonly flash: number;
  readonly words?: { readonly body: string; readonly level: number };
  /** Where the picture looks, and how far on the way there it is. The way begins at `from`, or at the player. */
  readonly camera?: QuestSceneAim & { readonly level: number; readonly from?: QuestSceneAim };
  readonly held: boolean;
}
type Cover = Extract<QuestSceneMove, { readonly kind: 'cover'; readonly on: true }>;
type Aim = Exclude<Extract<QuestSceneMove, { readonly kind: 'camera' }>, { readonly back: true }>;
interface Standing { cover?: Cover; camera?: Aim; readonly looks: Map<QuestSceneLookKind, number>; held: boolean }

function take(was: Standing, move: QuestSceneMove): void {
  switch (move.kind) {
    case 'cover': if (move.on) was.cover = move; else delete was.cover; break;
    case 'look': if (move.level > 0) was.looks.set(move.look, move.level / 100); else was.looks.delete(move.look); break;
    case 'camera': if ('back' in move) delete was.camera; else was.camera = move; break;
    case 'hold': was.held = move.on; break;
    default: break;
  }
}
function standing(scene: QuestScene, path: QuestScenePath): Standing {
  const now: Standing = { looks: new Map(), held: false };
  for (const index of path) for (const move of scene.steps[index]?.does ?? []) take(now, move);
  return now;
}
const aim = (camera: Aim): QuestSceneAim => ({ ...('to' in camera ? { to: camera.to } : { at: { tileX: camera.tileX, tileY: camera.tileY } }), times: camera.near / 100 });
/** Ticks that words and a flash take to come and to go. */
const WORDS_TICKS = 10, FLASH_UP = 4, FLASH_DOWN = 20;

/** The screen when `tick` of the last step of this path has passed. */
export function questSceneScreen(scene: QuestScene, path: QuestScenePath, tick: number): QuestSceneScreen {
  const step = scene.steps[path.at(-1) ?? -1], before = standing(scene, path.slice(0, -1)); if (step === undefined) return { looks: {}, flash: 0, held: false };
  const after = standing(scene, path), part = Math.max(0, Math.min(1, tick / Math.max(1, step.ticks))), cover = after.cover ?? before.cover, camera = after.camera ?? before.camera;
  const between = (from: number, to: number): number => from + (to - from) * part, looks: Partial<Record<QuestSceneLookKind, number>> = {};
  for (const look of new Set([...before.looks.keys(), ...after.looks.keys()])) { const level = between(before.looks.get(look) ?? 0, after.looks.get(look) ?? 0); if (level > 0) looks[look] = level; }
  const words = step.does.find((move) => move.kind === 'words'), level = between(before.cover ? 1 : 0, after.cover ? 1 : 0);
  const moves = before.camera !== undefined && after.camera !== undefined && before.camera !== after.camera, near = moves ? part : between(before.camera ? 1 : 0, after.camera ? 1 : 0);
  return {
    looks, held: before.held || after.held, flash: step.does.some(({ kind }) => kind === 'flash') ? Math.max(0, tick < FLASH_UP ? tick / FLASH_UP : 1 - (tick - FLASH_UP) / FLASH_DOWN) : 0,
    ...(cover === undefined || level <= 0 ? {} : { cover: { way: cover.way, colour: cover.colour, ...(cover.round === undefined ? {} : { round: cover.round }), level, leaves: after.cover === undefined } }),
    ...(words === undefined ? {} : { words: { body: words.body, level: Math.max(0, Math.min(1, tick / WORDS_TICKS, (step.ticks - tick) / WORDS_TICKS)) } }),
    ...(camera === undefined || near <= 0 && !moves ? {} : { camera: { ...aim(camera), level: near, ...(moves ? { from: aim(before.camera!) } : {}) } }),
  };
}
/** What would still lie over the picture, or hold the player, when a scene ends after this path. Each is a fault. */
export function questSceneScreenLeft(scene: QuestScene, path: QuestScenePath): readonly string[] {
  const left = standing(scene, path);
  return [...(left.cover ? ['the picture does not come back'] : []), ...(left.looks.size ? [`${[...left.looks.keys()].join(' and ')} stay over the picture`] : []), ...(left.camera ? ['the camera does not come back'] : []), ...(left.held ? ['the player stays held'] : [])];
}
/** What is wrong with one move that changes the screen. */
export function questSceneScreenFault(move: QuestSceneMove, cast: ReadonlySet<string>): string | null {
  if (move.kind === 'look' && (move.level < 0 || move.level > 100)) return 'a level goes from 0 to 100';
  if (move.kind === 'camera' && !('back' in move) && (move.near < 100 || move.near > 200)) return 'a camera comes once to twice as near';
  const who = move.kind === 'camera' && 'to' in move ? move.to : move.kind === 'cover' && move.on ? move.round : undefined; return who !== undefined && !cast.has(who) ? `nobody is called ${who}` : null;
}
