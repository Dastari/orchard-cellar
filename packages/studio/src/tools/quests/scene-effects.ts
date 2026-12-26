import type { QuestScene, QuestSceneLookKind, QuestSceneMove, QuestSceneStep } from '@orchard/sim/quest-engine';
import type { UiStudioPictureSource, UiStudioSceneBlock, UiStudioSceneTone } from '@orchard/ui/studio';
import { addMoment, addMove, removeMove } from './scene-edit.js';
import { blockId, type NamedScene } from './scene-way.js';

/** What a scene does with the screen, the camera and the player. Most of it lasts: one move begins it and another ends it, and the line shows both as one block. */
export const SCREEN_ROW = '@screen', CAMERA_ROW = '@camera', HELD_ROW = '@held';
const LOOKS: Readonly<Record<QuestSceneLookKind, string>> = { bars: 'Black bars', edges: 'Darker edges', cold: 'Cold colours', sepia: 'Sepia', faded: 'Washed out', blur: 'Blurred', shake: 'The ground shakes' };
type Kind = QuestSceneMove['kind'];
const EFFECTS: ReadonlySet<Kind> = new Set<Kind>(['cover', 'look', 'flash', 'words', 'camera', 'hold']);
/** The moment as it is shown while somebody works on it: at its end, but an effect at its best. */
export function stillTick(step: QuestSceneStep, chosen: QuestSceneMove | undefined): number {
  return chosen?.kind === 'cover' ? Math.round(step.ticks * .55) : step.does.some(({ kind }) => kind === 'flash') ? 4 : step.does.some(({ kind }) => kind === 'words') ? Math.round(step.ticks / 2) : Math.max(0, step.ticks - 1);
}
export const isEffect = ({ kind }: QuestSceneMove): boolean => EFFECTS.has(kind);
export const effectRow = ({ kind }: QuestSceneMove): string => kind === 'camera' ? CAMERA_ROW : kind === 'hold' ? HELD_ROW : SCREEN_ROW;
export const effectTone = ({ kind }: QuestSceneMove): UiStudioSceneTone => kind === 'camera' ? 'camera' : kind === 'hold' ? 'held' : kind === 'words' ? 'words' : 'screen';
export const effectPicture = ({ kind }: QuestSceneMove): UiStudioPictureSource => ({ glyph: kind === 'camera' ? 'camera' : kind === 'hold' ? 'held' : 'screen' });
/** The name of an effect. `who` names somebody of the cast. */
export function effectWords(move: QuestSceneMove, who: (id: string) => string): string {
  switch (move.kind) {
    case 'cover': return !move.on ? 'The picture comes back' : move.way === 'fade' ? `Fade to ${move.colour}` : move.way === 'iris' ? `Closes round ${move.round === undefined ? 'the middle' : who(move.round)}` : 'Slow wipe';
    case 'look': return move.level > 0 ? LOOKS[move.look] : `${LOOKS[move.look]}: over`; case 'flash': return 'Soft flash'; case 'words': return `"${move.body}"`;
    case 'camera': return 'back' in move ? 'Back to the player' : `To ${'to' in move ? who(move.to) : 'a place'}${move.near > 100 ? ', closer' : ''}`; case 'hold': return move.on ? 'Stands still and safe' : 'Is free again'; default: return '';
  }
}
/** Everything that begins with one move and ends with another has a name. */
const lasting = (move: QuestSceneMove): string | null => move.kind === 'look' ? `look ${move.look}` : move.kind === 'cover' || move.kind === 'camera' || move.kind === 'hold' ? move.kind : null;
const begins = (move: QuestSceneMove): boolean => move.kind === 'cover' || move.kind === 'hold' ? move.on : move.kind === 'look' ? move.level > 0 : move.kind === 'camera' && !('back' in move);
const over = (move: QuestSceneMove): QuestSceneMove => move.kind === 'look' ? { ...move, level: 0 } : move.kind === 'cover' ? { kind: 'cover', on: false } : move.kind === 'camera' ? { kind: 'camera', back: true } : { kind: 'hold', on: false };

type Lasting = Omit<UiStudioSceneBlock, 'lane'> & { to: string; goes: boolean; lane: number };
/** The blocks of the effects on one way through the scene, each on a lane of its own where they lie over each other. */
export function effectBlocks(scene: NamedScene, path: readonly number[], chosen: string | null, wrong: ReadonlySet<string>): { readonly blocks: readonly UiStudioSceneBlock[]; readonly lanes: number } {
  const who = (id: string) => scene.cast.find(entry => entry.id === id)?.name ?? 'somebody', open = new Map<string, Lasting>(), made: Lasting[] = [], spans: { readonly block: Lasting; readonly from: number; to: number }[] = [];
  path.forEach((index, at) => {
    const step = scene.steps[index]!; step.does.forEach((move, place) => {
      if (!isEffect(move)) return; const id = blockId(step.id, place), name = lasting(move), was = name === null ? undefined : open.get(name);
      if (was) { was.to = step.id; was.goes = true; spans.find(({ block }) => block === was)!.to = at; open.delete(name!); if (!begins(move)) return; }
      const lasts = name !== null && begins(move), block: Lasting = { id, row: effectRow(move), moment: step.id, to: step.id, label: effectWords(move, who), tone: effectTone(move), chosen: id === chosen, wrong: wrong.has(id), comes: lasts, goes: false, lane: 0 };
      made.push(block); spans.push({ block, from: at, to: at }); if (lasts) open.set(name, block);
    });
  });
  const last = path.at(-1); for (const block of open.values()) if (last !== undefined) { block.to = scene.steps[last]!.id; spans.find(entry => entry.block === block)!.to = path.length - 1; }
  let lanes = 1; const rows = new Map<string, number[]>();
  for (const { block, from, to } of [...spans].sort((a, b) => a.from - b.from)) { const ends = rows.get(block.row) ?? []; rows.set(block.row, ends); let lane = ends.findIndex(end => end < from); if (lane < 0) lane = ends.length; ends[lane] = to; block.lane = lane; if (block.row === SCREEN_ROW) lanes = Math.max(lanes, lane + 1); }
  return { blocks: made, lanes };
}
/** Where a lasting effect that begins here is over, on this way. */
function ending(scene: NamedScene, path: readonly number[], step: string, index: number): { readonly step: string; readonly index: number } | null {
  const at = path.findIndex(place => scene.steps[place]!.id === step), move = scene.steps[path[at]!]?.does[index], name = move && lasting(move); if (!name) return null;
  for (const place of path.slice(at + 1)) { const { id, does } = scene.steps[place]!, found = does.findIndex(entry => lasting(entry) === name); if (found >= 0) return { step: id, index: found }; } return null;
}
interface Put { readonly scene: NamedScene; readonly step: string; readonly index: number }
/** The moments that can follow this one. Who does not say where it leads goes to the one below. */
function nextOf(scene: NamedScene, id: string): readonly string[] {
  const at = scene.steps.findIndex(step => step.id === id), { ask, next } = scene.steps[at]!, below = next === undefined ? scene.steps[at + 1]?.id : next;
  return [...new Set((ask ? [...ask.answers.map(({ to }) => to ?? below), ask.silence?.to ?? below] : [below]).filter((to): to is string => typeof to === 'string' && to !== ''))];
}
/** Every way that leads on from an effect: where something ends it, and the moments of the ways on which nothing does. */
function follow(scene: NamedScene, step: string, name: string): { readonly ended: readonly { readonly step: string; readonly index: number }[]; readonly open: readonly (readonly string[])[] } {
  const ended = new Map<string, number>(), open: (readonly string[])[] = [], seen = new Set<string>();
  const go = (path: readonly string[]): void => {
    const now = scene.steps.find(({ id }) => id === path.at(-1)); if (!now) return; if (path.length > 1) { const index = now.does.findIndex(move => lasting(move) === name); if (index >= 0) { ended.set(now.id, index); return; } if (seen.has(now.id)) return; seen.add(now.id); }
    const next = nextOf(scene, now.id); if (next.length === 0) open.push(path); else for (const to of next) go([...path, to]);
  };
  go([step]); return { ended: [...ended].map(([id, index]) => ({ step: id, index })), open };
}
/** The effect ends on every way, not only on the one that is on the line. `path` names that one: another way gets the end in a moment of its own where it has one. */
function everywhere(scene: NamedScene, path: ReadonlySet<string>, step: string, move: QuestSceneMove): NamedScene {
  let made = scene; for (let left = 24; left > 0; left -= 1) {
    const way = follow(made, step, lasting(move)!).open[0]; if (!way) return made; const own = way.slice(1);
    made = own.length ? addMove(made, own.findLast(id => !path.has(id)) ?? own.at(-1)!, over(move)).scene : addMoment(made, step, undefined, [over(move)], 1.5).scene;
  } return made;
}
const idsOf = (scene: NamedScene, path: readonly number[]): ReadonlySet<string> => new Set(path.map(index => scene.steps[index]!.id));
/** A new effect in this moment. What lasts gets its end two moments later, and what covers the picture a dark moment behind it. */
export function addEffect(scene: NamedScene, path: readonly number[], step: string, move: QuestSceneMove): Put {
  const first = addMove(scene, step, move), at = path.findIndex(index => scene.steps[index]!.id === step), done = (all: NamedScene): Put => ({ scene: everywhere(all, idsOf(scene, path), step, move), step, index: first.index }); if (lasting(move) === null || !begins(move)) return { scene: first.scene, step, index: first.index };
  if (move.kind === 'cover') { const dark = addMoment(first.scene, step, undefined, [], 2); return done(addMoment(dark.scene, dark.id, undefined, [over(move)], 1.5).scene); }
  const later = path.slice(at + 1).find((index, far, rest) => (far >= 1 || far === rest.length - 1) && !scene.steps[index]!.ask); return done(later === undefined ? first.scene : addMove(first.scene, scene.steps[later]!.id, over(move)).scene);
}
/** The effect goes, with the moves that end it. */
export function removeEffect(scene: NamedScene, step: string, index: number): NamedScene {
  const move = scene.steps.find(({ id }) => id === step)?.does[index], name = move && begins(move) ? lasting(move) : null; let made = scene;
  if (name) for (const end of follow(scene, step, name).ended) if (!begins(scene.steps.find(({ id }) => id === end.step)!.does[end.index]!)) made = removeMove(made, end.step, end.index);
  return removeMove(made, step, index);
}
/** One end of a lasting effect goes to another moment of this way. It always lasts from one moment into a later one. */
export function stretchEffect(scene: NamedScene, path: readonly number[], block: string, end: 'from' | 'to', moment: string): Put | null {
  const cut = block.lastIndexOf('.'), step = block.slice(0, cut), index = Number(block.slice(cut + 1)), order = path.map(place => scene.steps[place]!.id), move = scene.steps.find(({ id }) => id === step)?.does[index], last = ending(scene, path, step, index); if (!move || lasting(move) === null || !begins(move)) return null;
  const start = order.indexOf(step), stop = last ? order.indexOf(last.step) : order.length, to = order.indexOf(moment); if (to < 0) return null;
  const whole = (made: Put): Put => ({ ...made, scene: everywhere(made.scene, new Set(order), made.step, move) });
  if (end === 'to') { if (to <= start || last?.step === moment) return null; const less = last ? removeMove(scene, last.step, last.index) : scene; return whole({ scene: addMove(less, moment, over(move)).scene, step, index }); }
  if (to >= stop || to === start) return null; const made = addMove(removeMove(scene, step, index), moment, move); return whole({ scene: made.scene, step: moment, index: made.index });
}

/** What one can choose from, in the order of the list. */
export const effectChoices = (scene: QuestScene): readonly { readonly id: string; readonly name: string; readonly words: string; readonly move: QuestSceneMove }[] => {
  const round = scene.cast.find(({ kind }) => kind === 'person')?.id, cover = (way: 'fade' | 'iris' | 'wipe', colour: 'black' | 'white' = 'black'): QuestSceneMove => ({ kind: 'cover', on: true, way, colour, ...(way === 'iris' && round !== undefined ? { round } : {}) }), look = (kind: QuestSceneLookKind, level = 100): QuestSceneMove => ({ kind: 'look', look: kind, level });
  return [
    { id: 'black', name: 'Fade to black and back', words: 'Behind it anything can change', move: cover('fade') }, { id: 'white', name: 'Fade to white and back', words: 'Behind it anything can change', move: cover('fade', 'white') },
    { id: 'iris', name: 'Close round somebody', words: 'And open again', move: cover('iris') }, { id: 'wipe', name: 'Slow wipe', words: 'From one side to the other', move: cover('wipe') }, { id: 'words', name: 'Words on the screen', words: 'Such as how much time has passed', move: { kind: 'words', body: 'Three days later' } },
    { id: 'bars', name: LOOKS.bars, words: 'Above and below, as in a film', move: look('bars') }, { id: 'edges', name: LOOKS.edges, words: 'The rim sinks into the dark', move: look('edges') }, { id: 'cold', name: LOOKS.cold, words: 'As the picture of a winter night', move: look('cold') }, { id: 'sepia', name: LOOKS.sepia, words: 'As an old photograph', move: look('sepia') },
    { id: 'faded', name: LOOKS.faded, words: 'As a memory', move: look('faded') }, { id: 'blur', name: LOOKS.blur, words: 'As with tired eyes', move: look('blur', 40) }, { id: 'shake', name: LOOKS.shake, words: 'Slightly', move: look('shake', 60) }, { id: 'flash', name: 'One soft flash', words: 'Once in a moment', move: { kind: 'flash' } },
  ];
};
