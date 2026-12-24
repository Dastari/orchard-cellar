import { questSceneAnswered, questSceneNext, QUEST_SCENE_BEGIN, type QuestScene, type QuestSceneMove, type QuestSceneStep, type QuestShownFigure } from '@orchard/sim/quest-engine';
import { effectBlocks, effectRow, effectTone, effectWords, isEffect } from './scene-effects.js';
import type { UiStudioSceneBlock, UiStudioSceneMoment, UiStudioSceneTone } from '@orchard/ui/studio';

/** A scene as the page shows it: one way through it from left to right. What the game calls a step is a moment here. */
export type SceneStep = QuestSceneStep & { readonly id: string };
export type NamedScene = Omit<QuestScene, 'steps'> & { readonly steps: readonly SceneStep[] };
export const TICKS = 20, SILENCE = '@silence';
/** What is answered at each question, by the name of its moment. */
export type SceneAnswers = ReadonlyMap<string, string>;
export const LIGHT_ROW = '@light', SOUND_ROW = '@sound', DOOR_ROW = '@door:';

/** Gives every moment a name, so that one can be pointed at while others come and go. */
export function named(scene: QuestScene): NamedScene {
  const used = new Set(scene.steps.flatMap(({ id }) => id ?? [])); let next = 1;
  const free = (): string => { while (used.has(`m${next}`)) next += 1; used.add(`m${next}`); return `m${next}`; };
  return { ...scene, steps: scene.steps.map(step => ({ ...step, id: step.id ?? free() })) };
}
/** The answer that is followed at a question: the one that was chosen, else the first. */
export const followed = (step: QuestSceneStep & { readonly id?: string }, answers: SceneAnswers): string => {
  const wish = answers.get(step.id ?? ''); return wish === SILENCE || step.ask?.answers.some(({ id }) => id === wish) ? wish! : step.ask?.answers[0]?.id ?? SILENCE;
};
/** Every moment of one way, by its place in the list. A way that turns in a circle stops where it began to. */
export function sceneWay(scene: QuestScene, answers: SceneAnswers): readonly number[] {
  let path: readonly number[] = scene.steps.length ? QUEST_SCENE_BEGIN : [];
  while (path.length > 0) {
    const step = scene.steps[path.at(-1)!]!, answer = step.ask ? followed(step, answers) : SILENCE, next = answer === SILENCE ? questSceneNext(scene, path) : questSceneAnswered(scene, path, answer);
    if (!next || path.includes(next.at(-1)!)) break; path = next;
  }
  return path;
}
export const secondsOf = ({ ticks }: QuestSceneStep): number => ticks / TICKS;
export const saidSeconds = (seconds: number): string => `${Number.isInteger(seconds) ? seconds : seconds.toFixed(1)} s`;

/** What one thing in a moment belongs to: a person, the light, a door or the sound. */
export const rowOf = (move: QuestSceneMove): string => isEffect(move) ? effectRow(move) : 'who' in move ? move.who : move.kind === 'light' ? LIGHT_ROW : move.kind === 'sound' ? SOUND_ROW : move.kind === 'door' ? `${DOOR_ROW}${move.id}` : SOUND_ROW;
export const toneOf = (move: QuestSceneMove, person: boolean): UiStudioSceneTone => isEffect(move) ? effectTone(move) : move.kind === 'light' ? 'light' : move.kind === 'sound' ? 'sound' : move.kind === 'door' ? 'door' : move.kind === 'say' ? 'say' : move.kind === 'walk' || person ? 'walk' : 'thing';
export const plainSound = (sound: string): string => { const words = sound.replace(/^(?:travel|spell|ui)_/u, '').replaceAll('_', ' '); return `${words[0]!.toUpperCase()}${words.slice(1)}`; };

export interface ScenePlace { readonly tileX: number; readonly tileY: number }
export const steps = (from: ScenePlace, to: ScenePlace): number => Math.round(Math.hypot(to.tileX - from.tileX, to.tileY - from.tileY));
const TURNS = { up: 'Turns away', down: 'Turns to us', left: 'Turns left', right: 'Turns right' } as const;
/** What happens, in the few words that a block has room for. `from` is where somebody stands before it. */
export function moveWords(move: QuestSceneMove, at: { readonly from?: ScenePlace; readonly door?: boolean; readonly light?: number; readonly person?: boolean } = {}): string {
  switch (move.kind) {
    case 'show': return at.door ? 'Comes out' : at.person ? 'Appears' : 'Is there'; case 'hide': return at.door ? 'Goes in' : 'Is gone';
    case 'walk': return at.from ? `Walks ${steps(at.from, move)}` : 'Walks'; case 'turn': return TURNS[move.facing];
    case 'set': return move.lit !== undefined ? move.lit ? 'Lights up' : 'Goes out' : move.open ? 'Opens' : 'Shuts'; case 'say': return move.body;
    case 'light': return move.level >= 100 ? 'Full again' : `${move.level > (at.light ?? 100) ? 'Rises' : 'Sinks'} to ${move.level}`; case 'door': return move.open ? 'Opens' : 'Shuts'; case 'sound': return plainSound(move.sound);
    default: return effectWords(move, () => 'somebody');
  }
}

const small = (words: string): string => `${words[0]!.toLowerCase()}${words.slice(1)}`;
/** A moment by what one sees or hears in it, for a list where it stands without the line. */
export function momentName(scene: QuestScene, step: QuestSceneStep): string {
  const say = step.does.find(move => move.kind === 'say'); if (say) return `"${say.body}"`; if (step.ask) return `"${step.ask.body}"`; const [first] = step.does; if (!first) return `A pause of ${saidSeconds(secondsOf(step))}`;
  const entry = 'who' in first ? scene.cast.find(({ id }) => id === first.who) : undefined, words = isEffect(first) ? effectWords(first, id => scene.cast.find(entry => entry.id === id)?.name ?? 'somebody') : first.kind === 'light' ? first.level >= 100 ? 'The light is full again' : `The light goes to ${first.level}` : first.kind === 'door' ? `A door of light ${first.open ? 'opens' : 'shuts'}` : first.kind === 'sound' ? `A sound: ${small(plainSound(first.sound))}` : `${entry?.name ?? 'Somebody'} ${small(moveWords(first, { person: isPerson(entry) }))}`;
  return step.does.length > 1 ? `${words}, and more` : words;
}

export interface SceneLineUp { readonly path: readonly number[]; readonly moments: readonly (UiStudioSceneMoment & { readonly step: SceneStep })[]; readonly blocks: readonly UiStudioSceneBlock[]; readonly doors: readonly string[]; /** How many effects of the screen lie over each other. */ readonly lanes: number; readonly seconds: number }
export const blockId = (step: string, index: number): string => `${step}.${index}`;
/** One way through the scene, for the line of moments. `at` tells how things stand when a moment of the way begins. */
export function lineUp(scene: NamedScene, answers: SceneAnswers, chosen: string | null, wrong: ReadonlySet<string> = new Set()): SceneLineUp {
  const path = sceneWay(scene, answers), kinds = new Map(scene.cast.map(entry => [entry.id, entry.kind])), places = new Map<string, ScenePlace>(scene.cast.map(({ id, tileX, tileY }) => [id, { tileX, tileY }])), open = new Map<string, ScenePlace>(), doors: string[] = [], blocks: UiStudioSceneBlock[] = []; let light = 100;
  for (const index of path) {
    const step = scene.steps[index]!; for (const move of step.does) if (move.kind === 'door' && !doors.includes(move.id)) doors.push(move.id);
    for (const move of step.does) if (move.kind === 'door' && move.open) open.set(move.id, move);
    step.does.forEach((move, place) => {
      if (isEffect(move)) return;
      const who = 'who' in move ? move.who : null, from = who ? places.get(who) : undefined, person = who !== null && kinds.get(who) === 'person', door = from !== undefined && person && [...open.values()].some(({ tileX, tileY }) => tileX === from.tileX && tileY === from.tileY), id = blockId(step.id, place);
      blocks.push({ id, row: rowOf(move), moment: step.id, label: moveWords(move, { ...(from ? { from } : {}), door, light, person }), tone: toneOf(move, person), chosen: id === chosen, wrong: wrong.has(id) });
    });
    if (step.ask) blocks.push({ id: blockId(step.id, -1), row: step.ask.who, moment: step.id, label: step.ask.body, tone: 'ask', chosen: blockId(step.id, -1) === chosen });
    for (const move of step.does) { if (move.kind === 'walk') places.set(move.who, move); if (move.kind === 'light') light = move.level; if (move.kind === 'door' && !move.open) open.delete(move.id); }
  }
  const effects = effectBlocks(scene, path, chosen, wrong);
  const most = (id: string): number => { const here = blocks.filter(({ moment }) => moment === id), many = new Map<string, number>(); for (const { row, label } of here) many.set(row, (many.get(row) ?? 0) + (here.filter(other => other.row === row).length > 1 ? Math.min(56, 10 + label.length * 5) : 0)); return Math.max(0, ...many.values()); };
  const moments = path.map(index => { const step = scene.steps[index]!; return { id: step.id, seconds: secondsOf(step), least: most(step.id), mark: step.mark === true, ask: step.ask !== undefined, wrong: wrong.has(step.id), step }; });
  return { path, moments, blocks: [...effects.blocks, ...blocks], doors, lanes: effects.lanes, seconds: moments.reduce((sum, { seconds }) => sum + seconds, 0) };
}
/** Where everybody is when this moment of the way begins. */
export function placesAt(scene: QuestScene, path: readonly number[], step: number): ReadonlyMap<string, ScenePlace> {
  const places = new Map<string, ScenePlace>(scene.cast.map(({ id, tileX, tileY }) => [id, { tileX, tileY }]));
  for (const index of path) { if (index === step) break; for (const move of scene.steps[index]!.does) if (move.kind === 'walk') places.set(move.who, move); }
  return places;
}
export const isPerson = (entry: QuestShownFigure | undefined): boolean => entry?.kind === 'person';

/** Every end of the scene, with the last answer that leads only there. An end that every answer comes to has none. */
export function sceneEnds(scene: NamedScene): readonly { readonly step: string; readonly ends?: string; readonly after: string }[] {
  const found = new Map<string, Set<string>>();
  const walk = (path: readonly number[], said: string, seen: number): void => {
    if (seen > 200) return; const step = scene.steps[path.at(-1)!]!, go = (next: readonly number[] | null | undefined, words: string): void => { if (next === undefined || next && path.includes(next.at(-1)!)) return; if (next === null) { const all = found.get(step.id) ?? new Set(); all.add(words); found.set(step.id, all); } else walk(next, words, seen + 1); };
    go(questSceneNext(scene, path), step.ask ? SAYS_NOTHING : said); for (const { id, label } of step.ask?.answers ?? []) go(questSceneAnswered(scene, path, id), `"${label}"`);
  };
  if (scene.steps.length) walk(QUEST_SCENE_BEGIN, '', 0);
  return scene.steps.flatMap(({ id, ends }) => { const words = found.get(id); return words ? [{ step: id, ...(ends === undefined ? {} : { ends }), after: words.size === 1 || found.size > 1 ? [...words].sort((a, b) => Number(a === SAYS_NOTHING) - Number(b === SAYS_NOTHING)).join(' or ') : '' }] : []; });
}
export const SAYS_NOTHING = 'Says nothing';

/** What the check of the game says of a scene, for the person who writes it, and the moment it speaks of. */
export function sceneFault(message: string, scene: QuestScene | null): { readonly words: string; readonly step?: string } {
  const steps = scene ? named(scene).steps : [], found = steps.findIndex(({ id }, index) => new RegExp(`(?:^|after )(?:${id}|step ${index + 1})(?=[ :]|$)`, 'u').test(message)), at = found < 0 ? 'A moment' : `Moment ${found + 1}`, step = steps[found]?.id;
  const words = /has no length/u.test(message) ? `${at} has no length.` : /has no answer/u.test(message) ? `${at} asks and offers no answer.` : /nobody answers/u.test(message) ? `${at} asks and does not say what follows when the player says nothing.` : /again and again/u.test(message) ? `The scene goes round and round at ${at.toLowerCase()}.`
    : /holds the player for more than/u.test(message) ? 'It holds the player for too long without a question. Thirty seconds are the most.' : /seconds after/u.test(message) ? 'It is too long without a question. Players cannot do anything while they watch, so 90 seconds are the most.' : /light does not come back/u.test(message) ? `It ends in the dark after ${at.toLowerCase()}. Make the light full again before the end.` : /picture does not come back/u.test(message) ? `The screen is still covered when it ends after ${at.toLowerCase()}. Let the picture come back first.` : /over the picture/u.test(message) ? `An effect still lies on the screen when it ends after ${at.toLowerCase()}. Pull its end to the left.` : /camera does not come back/u.test(message) ? `The camera is still away when it ends after ${at.toLowerCase()}. Let it come back first.` : /stays held/u.test(message) ? `The player still cannot move when it ends after ${at.toLowerCase()}. Let them go first.` : /goes from 0 to 100|twice as near/u.test(message) ? `${at} has an effect that is too strong.` : /door stays open/u.test(message) ? `A door of light still stands when it ends after ${at.toLowerCase()}. Shut it first.`
      : /tiles away/u.test(message) ? 'It must begin between 1 and 13 tiles away.' : /another space/u.test(message) ? 'Somebody stands in another place than the scene.' : /nobody is called/u.test(message) ? `${at} needs somebody who is not in the scene.` : /at most/u.test(message) ? 'There is too much in it. Make two scenes of it.' : /which is not there/u.test(message) ? `${at} leads to a moment that is gone.` : 'Something in the scene does not fit together.';
  return { words, ...(step === undefined ? {} : { step }) };
}
