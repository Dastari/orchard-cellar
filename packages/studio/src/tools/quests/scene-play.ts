import { questSceneAnswered, questSceneNext, questSceneScreen, questSceneShown, questWalkFacing, type QuestScene, type QuestSceneScreen, type QuestSceneShown, type QuestShownFigure } from '@orchard/sim/quest-engine';
import { TRAVEL } from '@orchard/sim/travel';
import { followed, SILENCE, type NamedScene, type SceneAnswers } from './scene-way.js';

/** The scene as the game plays it, for the picture in the editor. Everything is worked out from the moment and the time that has passed in it, so any place in it can be looked at. */
export interface SceneFigure { readonly entry: QuestShownFigure; readonly tileX: number; readonly tileY: number; readonly facing: string; readonly lit?: boolean; readonly open?: boolean; readonly moving: boolean }
export interface SceneDoor { readonly id: string; readonly tileX: number; readonly tileY: number; /** Since when it stands, and in how long it is shut. */ readonly age: number; readonly left: number }
export interface SceneStill { readonly figures: readonly SceneFigure[]; readonly doors: readonly SceneDoor[]; /** From 0 to 100. */ readonly light: number; readonly said: readonly { readonly who: string; readonly text: string }[]; readonly ask?: QuestSceneShown['ask']; readonly ticks: number; readonly screen?: QuestSceneScreen; /** How long the moment has lasted. */ readonly tick?: number }
/** How long a door folds up after the last one went through, as in the game. */
const SHUTTING = TRAVEL.doorTicks + 16, STANDS = 10_000;
const between = (from: number, to: number, part: number): number => from + (to - from) * Math.max(0, Math.min(1, part));

/** What is seen when `tick` of the last moment of this path has passed. */
export function sceneStill(scene: QuestScene, path: readonly number[], tick: number): SceneStill | null {
  const shown = questSceneShown(scene, path); if (!shown) return null;
  const doors = new Map<string, { tileX: number; tileY: number; opened: number; closes: number }>(); let begins = 0, now = 0;
  path.forEach((index, at) => {
    const step = scene.steps[index]!; for (const move of step.does) if (move.kind === 'door') { if (move.open) doors.set(move.id, { tileX: move.tileX, tileY: move.tileY, opened: begins, closes: Infinity }); else { const door = doors.get(move.id); if (door) door.closes = begins + SHUTTING; } }
    if (at === path.length - 1) now = begins + tick; else begins += step.ticks;
  });
  const passes = ({ tileX, tileY }: { readonly tileX: number; readonly tileY: number }) => [...doors.values()].some(door => door.tileX === tileX && door.tileY === tileY && door.closes > begins), gone = new Set(shown.does.flatMap(move => move.kind === 'hide' ? [move.who] : [])), part = tick / shown.ticks;
  const stand = (figure: QuestSceneShown['figures'][number], comes: number): SceneFigure[] => {
    if (tick < comes) return []; let { tileX, tileY, facing, lit, open } = figure, moving = false;
    for (const move of shown.does) if ('who' in move && move.who === figure.entry.id) {
      if (move.kind === 'turn') facing = move.facing; else if (move.kind === 'set') { lit = move.lit ?? lit; open = move.open ?? open; }
      else if (move.kind === 'walk') { facing = questWalkFacing({ tileX, tileY, facing }, move); const on = (tick - comes) / Math.max(1, shown.ticks - comes); tileX = between(tileX, move.tileX, on); tileY = between(tileY, move.tileY, on); moving = on < 1; }
    }
    return [{ entry: figure.entry, tileX, tileY, facing, moving, ...(lit === undefined ? {} : { lit }), ...(open === undefined ? {} : { open }) }];
  };
  const to = shown.does.findLast(move => move.kind === 'light');
  return {
    figures: [...shown.figures.filter(({ entry }) => !gone.has(entry.id)).flatMap(figure => stand(figure, 0)), ...shown.coming.flatMap(figure => stand(figure, figure.entry.kind === 'person' && passes(figure) ? TRAVEL.doorTicks : 0))],
    doors: [...doors].filter(([, { closes }]) => now <= closes).map(([id, { tileX, tileY, opened, closes }]) => ({ id, tileX, tileY, age: now - opened, left: closes === Infinity ? STANDS : closes - now })),
    light: to ? between(shown.light, to.level, part) : shown.light, said: shown.does.flatMap(move => move.kind === 'say' ? [{ who: move.who, text: move.body }] : []), ticks: shown.ticks, tick, screen: questSceneScreen(scene, path, tick), ...(shown.ask ? { ask: shown.ask } : {}),
  };
}

/** Plays one way through a scene. A question waits for its answer and takes silence when its time is up, like the game. */
export class ScenePlayer {
  #path: readonly number[]; #begun: number; #over = false;
  constructor(readonly scene: NamedScene, path: readonly number[], now: number) { this.#path = path; this.#begun = now; }
  get path(): readonly number[] { return this.#path; } get over(): boolean { return this.#over; }
  get step(): string { return this.scene.steps[this.#path.at(-1)!]!.id; }
  tick(now: number): number { return Math.min(this.scene.steps[this.#path.at(-1)!]!.ticks, (now - this.#begun) / 50); }
  /** Goes on to where the time has come. True when another moment began. */
  update(now: number): boolean {
    let changed = false;
    while (!this.#over) { const { ticks } = this.scene.steps[this.#path.at(-1)!]!, ends = this.#begun + ticks * 50; if (now < ends) break; this.#go(questSceneNext(this.scene, this.#path), ends); changed = true; }
    return changed;
  }
  #go(next: readonly number[] | null, now: number): void { if (next === null || next.length > 200) this.#over = true; else { this.#path = next; this.#begun = now; } }
  answer(id: string, now: number): boolean { const next = id === SILENCE ? questSceneNext(this.scene, this.#path) : questSceneAnswered(this.scene, this.#path, id); if (next === undefined) return false; this.#go(next, now); return true; }
  /** What was answered on this path, so that the line of moments shows the way that was played. */
  answers(known: SceneAnswers): SceneAnswers {
    const made = new Map(known); this.#path.forEach((index, at) => {
      const step = this.scene.steps[index]!, next = this.#path[at + 1]; if (!step.ask || next === undefined) return; const before = this.#path.slice(0, at + 1);
      const said = step.ask.answers.find(({ id }) => questSceneAnswered(this.scene, before, id)?.at(-1) === next); made.set(step.id, said?.id ?? (questSceneNext(this.scene, before)?.at(-1) === next ? SILENCE : followed(step, known)));
    }); return made;
  }
}
