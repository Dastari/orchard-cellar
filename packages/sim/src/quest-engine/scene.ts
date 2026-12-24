import { QUEST_SCENE_LIMITS, type QuestScene, type QuestSceneAnswer, type QuestSceneAsk, type QuestSceneMove, type QuestSceneStep } from '../content/quest-scene.js';
import { questSceneScreenFault, questSceneScreenLeft, questSceneScreenStanding, questSceneScreenStandingEmpty, type QuestSceneScreenStanding } from './scene-screen.js';
import type { QuestShownFigure, QuestShownPerson, QuestShownThing } from '../content/quest-shown.js';

/** Where a scene is: every step that was taken, the last one runs now. It is all that has to be kept. */
export type QuestScenePath = readonly number[];
export const QUEST_SCENE_BEGIN: QuestScenePath = [0];

const at = (scene: QuestScene, path: QuestScenePath): QuestSceneStep | undefined => scene.steps[path.at(-1) ?? -1];
/** The path with the step after this one, or null when the scene is over. */
function follow(scene: QuestScene, path: QuestScenePath, to: string | null | undefined): QuestScenePath | null {
  const next = to === null ? -1 : to === undefined ? path.at(-1)! + 1 : scene.steps.findIndex(({ id }) => id === to);
  return next < 0 || next >= scene.steps.length ? null : [...path, next];
}
/** The time of a step is up. A question that nobody answered was answered with silence. Null: the scene is over. */
export function questSceneNext(scene: QuestScene, path: QuestScenePath): QuestScenePath | null {
  const step = at(scene, path);
  return step === undefined ? null : follow(scene, path, step.ask?.silence?.to ?? step.next);
}
/** The player gives an answer. Undefined when there is no such answer now. */
export function questSceneAnswered(scene: QuestScene, path: QuestScenePath, answerId: string): QuestScenePath | null | undefined {
  const step = at(scene, path), answer = step?.ask?.answers.find(({ id }) => id === answerId);
  return answer === undefined ? undefined : follow(scene, path, answer.to ?? step!.next);
}
/** Every way on from here: silence or the end of the step first, then each answer. */
const ways = (scene: QuestScene, path: QuestScenePath): readonly (QuestScenePath | null)[] => [questSceneNext(scene, path), ...(at(scene, path)?.ask?.answers ?? []).map(({ id }) => questSceneAnswered(scene, path, id)!)];
/** Whether somebody can have come this way through the scene. */
export const questSceneLeads = (scene: QuestScene, path: QuestScenePath): boolean => path.length > 0 && path[0] === QUEST_SCENE_BEGIN[0] && at(scene, path) !== undefined
  && path.every((step, index) => index === 0 || ways(scene, path.slice(0, index)).some((next) => next?.at(-1) === step));
/** Whether the last step of this path is where only an answer leads, and not silence. */
function spokenFor(scene: QuestScene, path: QuestScenePath): boolean {
  const before = path.slice(0, -1), ask = at(scene, before)?.ask, here = path.at(-1);
  return ask !== undefined && questSceneNext(scene, before)?.at(-1) !== here && ask.answers.some(({ id }) => questSceneAnswered(scene, before, id)?.at(-1) === here);
}
/** Where a scene goes on that was broken off: at the last safe point it had reached, else at its beginning. An answer that
 * was given is safe too, so nobody can walk away and choose again. */
export function questSceneMark(scene: QuestScene, path: QuestScenePath): QuestScenePath {
  for (let length = path.length; length > 0; length -= 1) if (scene.steps[path[length - 1]!]?.mark === true || spokenFor(scene, path.slice(0, length))) return path.slice(0, length);
  return QUEST_SCENE_BEGIN;
}

export interface QuestSceneFigure { readonly entry: QuestShownFigure; readonly tileX: number; readonly tileY: number; readonly facing: string; readonly lit?: boolean; readonly open?: boolean }
export interface QuestSceneDoor { readonly id: string; readonly tileX: number; readonly tileY: number }
/** How somebody or something looks: no name, no place and no word. */
export type QuestSceneLook = Pick<QuestShownPerson, 'kind'> & { readonly look: QuestShownPerson['outfit'] } | Pick<QuestShownThing, 'kind' | 'look'>;
/** What is seen of one step. Of what comes after it tells only which pictures will be needed in a moment. */
export interface QuestSceneShown {
  readonly ticks: number;
  /** Who stands there and how it looks when the step begins. */
  readonly figures: readonly QuestSceneFigure[];
  readonly doors: readonly QuestSceneDoor[];
  readonly light: number;
  /** Screen effects, camera and hold left standing by earlier steps. Omitted when none stand. */
  readonly screen?: QuestSceneScreenStanding;
  readonly does: readonly QuestSceneMove[];
  /** Who comes in with this step. */
  readonly coming: readonly QuestSceneFigure[];
  readonly ask?: Omit<QuestSceneAsk, 'answers' | 'silence'> & { readonly answers: readonly Pick<QuestSceneAnswer, 'id' | 'label'>[] };
  readonly soon: readonly QuestSceneLook[];
}
/** What the game hears of a scene that waits until its player can see it. */
export type QuestSceneCalled = Pick<QuestSceneShown, 'soon'>;
const FULL_LIGHT = 100;
/** Pictures are asked for this long before the step that needs them. A question counts for two seconds: an answer can come early. */
const AHEAD_TICKS = 5 * 20, ANSWER_TICKS = 2 * 20;

export function questSceneLook({ entry, lit, open }: QuestSceneFigure): QuestSceneLook {
  if (entry.kind === 'person') return { kind: entry.kind, look: entry.outfit };
  return { kind: entry.kind, look: 'object' in entry.look ? { ...entry.look, ...(lit === undefined ? {} : { lit }), ...(open === undefined ? {} : { open }) } : entry.look };
}
/** Every look that a step shows, by its text. */
function looksIn(scene: QuestScene, path: QuestScenePath): Map<string, QuestSceneLook> {
  const { figures, coming, does } = standing(scene, path)!, looks = new Map<string, QuestSceneLook>();
  for (const figure of [...figures, ...coming]) {
    let now = figure;
    const see = (): void => { const look = questSceneLook(now); looks.set(JSON.stringify(look), look); };
    see();
    for (const move of does) if (move.kind === 'set' && move.who === figure.entry.id) { now = { ...now, ...(move.lit === undefined ? {} : { lit: move.lit }), ...(move.open === undefined ? {} : { open: move.open }) }; see(); }
  }
  return looks;
}
/** The looks that can be needed in the seconds after this step, whatever the answer is. */
function looksAfter(scene: QuestScene, path: QuestScenePath): Map<string, QuestSceneLook> {
  const looks = new Map<string, QuestSceneLook>();
  const walk = (from: QuestScenePath, begins: number): void => {
    for (const next of begins > AHEAD_TICKS ? [] : ways(scene, from)) {
      if (next === null) continue;
      for (const [text, look] of looksIn(scene, next)) looks.set(text, look);
      const { ticks, ask } = at(scene, next)!;
      walk(next, begins + (ask === undefined ? ticks : Math.min(ticks, ANSWER_TICKS)));
    }
  };
  walk(path, 0);
  return looks;
}
/** For a scene that goes on with this step as soon as its player looks. */
export const questSceneCalled = (scene: QuestScene, path: QuestScenePath): QuestSceneCalled => ({ soon: [...new Map([...looksIn(scene, path), ...looksAfter(scene, path)]).values()] });
/** The step that runs now, with everything that the steps before it have left standing. */
export function questSceneShown(scene: QuestScene, path: QuestScenePath): QuestSceneShown | null {
  const shown = standing(scene, path);
  if (shown === null) return null;
  const here = looksIn(scene, path);
  return { ...shown, soon: [...looksAfter(scene, path)].flatMap(([text, look]) => here.has(text) ? [] : [look]) };
}
function standing(scene: QuestScene, path: QuestScenePath): Omit<QuestSceneShown, 'soon'> | null {
  const step = at(scene, path);
  if (step === undefined) return null;
  // Everybody keeps their place and their look while they are out of sight.
  const cast = new Map<string, QuestSceneFigure>(scene.cast.map((entry) => {
    const look = entry.kind === 'thing' && 'object' in entry.look ? entry.look : undefined;
    return [entry.id, { entry, tileX: entry.tileX, tileY: entry.tileY, facing: entry.kind === 'person' ? entry.facing : 'down', ...(look?.lit === undefined ? {} : { lit: look.lit }), ...(look?.open === undefined ? {} : { open: look.open }) }];
  }));
  const seen = new Set<string>(), doors = new Map<string, QuestSceneDoor>();
  let light = FULL_LIGHT;
  const change = (who: string, how: Partial<QuestSceneFigure>): void => { const figure = cast.get(who); if (figure !== undefined) cast.set(who, { ...figure, ...how }); };
  for (const index of path.slice(0, -1)) for (const move of scene.steps[index]?.does ?? []) switch (move.kind) {
    case 'show': seen.add(move.who); break;
    case 'hide': seen.delete(move.who); break;
    case 'walk': { const from = cast.get(move.who); change(move.who, { tileX: move.tileX, tileY: move.tileY, ...(from === undefined ? {} : { facing: questWalkFacing(from, move) }) }); break; }
    case 'turn': change(move.who, { facing: move.facing }); break;
    case 'set': change(move.who, { ...(move.lit === undefined ? {} : { lit: move.lit }), ...(move.open === undefined ? {} : { open: move.open }) }); break;
    case 'light': light = move.level; break;
    case 'door': if (move.open) doors.set(move.id, { id: move.id, tileX: move.tileX, tileY: move.tileY }); else doors.delete(move.id); break;
    default: break;
  }
  const { ask } = step, screen = questSceneScreenStanding(scene, path.slice(0, -1));
  return {
    ticks: step.ticks, figures: [...seen].flatMap((who) => cast.get(who) ?? []), doors: [...doors.values()], light,
    ...(questSceneScreenStandingEmpty(screen) ? {} : { screen }), does: step.does,
    coming: step.does.flatMap((move) => move.kind === 'show' && !seen.has(move.who) ? cast.get(move.who) ?? [] : []),
    ...(ask === undefined ? {} : { ask: { who: ask.who, body: ask.body, answers: ask.answers.map(({ id, label }) => ({ id, label })) } }),
  };
}
/** Which way somebody looks who goes from one place to another. */
export function questWalkFacing(from: { readonly tileX: number; readonly tileY: number; readonly facing?: string }, to: { readonly tileX: number; readonly tileY: number }): string {
  const dx = to.tileX - from.tileX, dy = to.tileY - from.tileY;
  return dx === 0 && dy === 0 ? from.facing ?? 'down' : Math.abs(dx) >= Math.abs(dy) ? dx < 0 ? 'left' : 'right' : dy < 0 ? 'up' : 'down';
}

/** Every last step that a way through the scene comes to. Empty for a scene without an end. */
export function questSceneEnds(scene: QuestScene): readonly number[] {
  const seen = new Set<number>(), last = new Set<number>();
  const walk = (path: QuestScenePath): void => {
    const here = path.at(-1)!;
    if (seen.has(here)) return;
    seen.add(here);
    for (const next of ways(scene, path)) if (next === null) last.add(here); else walk(next);
  };
  if (scene.steps.length > 0) walk(QUEST_SCENE_BEGIN);
  return [...last];
}
/** Everything that would leave a player in a scene without an end, or with something that is not there. */
export function questSceneIssues(scene: QuestScene): readonly string[] {
  const issues: string[] = [], cast = new Set(scene.cast.map(({ id }) => id)), names = new Map<string, number>(), { steps } = scene;
  if (steps.length === 0) return ['a scene needs a step'];
  if (steps.length > QUEST_SCENE_LIMITS.steps) issues.push(`a scene has ${QUEST_SCENE_LIMITS.steps} steps at most`);
  if (scene.cast.length > QUEST_SCENE_LIMITS.cast) issues.push(`a scene has ${QUEST_SCENE_LIMITS.cast} people and things at most`);
  if (cast.size !== scene.cast.length) issues.push('somebody stands twice in the cast');
  if (scene.withinTiles < 1 || scene.withinTiles >= QUEST_SCENE_LIMITS.awayTiles) issues.push(`a scene begins between 1 and ${QUEST_SCENE_LIMITS.awayTiles - 1} tiles away`);
  for (const { id, spaceId } of scene.cast) if (spaceId !== scene.spaceId) issues.push(`${id} stands in another space`);
  steps.forEach(({ id }, index) => { if (id === undefined) return; if (names.has(id)) issues.push(`two steps are called ${id}`); names.set(id, index); });
  steps.forEach((step, index) => {
    const here = step.id ?? `step ${index + 1}`;
    if (!Number.isInteger(step.ticks) || step.ticks < 1) issues.push(`${here} has no length`);
    for (const move of step.does) {
      if ('who' in move && !cast.has(move.who)) issues.push(`${here}: nobody is called ${move.who}`);
      if (move.kind === 'light' && (move.level < 0 || move.level > FULL_LIGHT)) issues.push(`${here}: light goes from 0 to ${FULL_LIGHT}`);
      const fault = questSceneScreenFault(move, cast); if (fault !== null) issues.push(`${here}: ${fault}`);
    }
    if (step.ask !== undefined && !cast.has(step.ask.who)) issues.push(`${here}: nobody is called ${step.ask.who}`);
    if (step.ask?.answers.length === 0) issues.push(`${here} asks and has no answer`);
    if (step.ask !== undefined && step.ask.silence === undefined) issues.push(`${here} asks and does not say what follows when nobody answers`);
    for (const to of [step.next, step.ask?.silence?.to, ...(step.ask?.answers ?? []).map((answer) => answer.to)]) if (typeof to === 'string' && !names.has(to)) issues.push(`${here} leads to ${to}, which is not there`);
  });
  if (issues.length > 0) return issues;
  // Every way must come to an end, with the light back and the doors shut, and none may be longer than a player will watch.
  const walk = (path: QuestScenePath, length: number, heldLength: number, wasHeld: boolean): void => {
    if (issues.length > 0) return;
    const step = at(scene, path)!, here = step.id ?? `step ${path.at(-1)! + 1}`, until = step.ask === undefined ? length + step.ticks : 0;
    if (path.indexOf(path.at(-1)!) !== path.length - 1) { issues.push(`${here} comes again and again`); return; }
    if (until > QUEST_SCENE_LIMITS.ticksWithoutQuestion) { issues.push(`${here} comes later than ${QUEST_SCENE_LIMITS.ticksWithoutQuestion / 20} seconds after the last question`); return; }
    let endHeld = wasHeld;
    for (const move of step.does) if (move.kind === 'hold') endHeld = move.on;
    const heldNow = wasHeld || endHeld, nextHeld = step.ask !== undefined ? 0 : heldNow ? heldLength + step.ticks : 0;
    if (nextHeld > QUEST_SCENE_LIMITS.holdTicksWithoutQuestion) { issues.push(`${here} holds the player for more than ${QUEST_SCENE_LIMITS.holdTicksWithoutQuestion / 20} seconds without a question`); return; }
    for (const next of ways(scene, path)) {
      if (next !== null) { walk(next, until, nextHeld, endHeld); continue; }
      const left = standing({ ...scene, steps: [...steps, { ticks: 1, does: [] }] }, [...path, steps.length])!;
      if (left.light !== FULL_LIGHT) issues.push(`the light does not come back after ${here}`);
      if (left.doors.length > 0) issues.push(`a door stays open after ${here}`);
      for (const fault of questSceneScreenLeft(scene, path)) issues.push(`${fault} after ${here}`);
    }
  };
  walk(QUEST_SCENE_BEGIN, 0, 0, false);
  return issues;
}
