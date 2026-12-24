import type { QuestContentDefinition, QuestLineContent, QuestScene, QuestSceneAnswer, QuestSceneAsk, QuestSceneMove, QuestShownFigure, QuestStageContent } from '@orchard/sim/quest-engine';
import { changeStage, freeName, tidy } from './edit.js';
import { named, SILENCE, TICKS, type NamedScene, type SceneStep } from './scene-way.js';

/** Every change an author can make to a scene. The page names everything itself, and no name tells anything: some of them can be read by everybody. */
type Rewrite<T> = (was: T) => T;
const free = (used: Iterable<string>, stem: string): string => { const known = new Set(used); for (let next = 1; ; next += 1) if (!known.has(`${stem}${next}`)) return `${stem}${next}`; };
const newMoment = (scene: NamedScene): string => free(scene.steps.map(({ id }) => id), 'm');

/** Every moment says where it leads, so moments can be put in and taken out without anything else moving. */
function told(scene: NamedScene): NamedScene {
  const after = (index: number): string | null => scene.steps[index + 1]?.id ?? null;
  return { ...scene, steps: scene.steps.map((step, index): SceneStep => step.ask
    ? { ...step, ask: { ...step.ask, answers: step.ask.answers.map(answer => ({ ...answer, to: answer.to ?? (step.next ?? after(index) ?? '') })) } }
    : { ...step, next: step.next === undefined ? after(index) : step.next }) };
}
/** As short as it can be written: a moment that leads to the one below it does not say so. */
function short(scene: NamedScene): NamedScene {
  const seen = new Set<string>(), by = new Map(scene.steps.map(step => [step.id, step]));
  const walk = (id: string | null | undefined): void => { const step = id ? by.get(id) : undefined; if (!step || seen.has(step.id)) return; seen.add(step.id); if (step.ask) { step.ask.answers.forEach(({ to }) => walk(to)); walk(step.ask.silence?.to); } else walk(step.next); };
  walk(scene.steps[0]?.id); const kept = scene.steps.filter(({ id }) => seen.has(id));
  return { ...scene, steps: kept.map((step, index): SceneStep => {
    const { next, ends, ...rest } = step, below = kept[index + 1]?.id ?? null;
    // An answer without a place to go ends the scene, and so does nothing after the question.
    if (rest.ask) { const { answers, silence, ...asks } = rest.ask, over = answers.some(({ to }) => !to); return tidyStep({ ...rest, ask: { ...asks, answers: answers.map(({ to, ...answer }) => to ? { ...answer, to } : answer), ...(silence?.to ? { silence } : {}) }, ...(over ? { next: null } : {}) }); }
    return tidyStep({ ...rest, ...(next === below ? {} : { next: next ?? null }), ...(ends !== undefined && (next ?? null) === null ? { ends } : {}) });
  }) };
}
const tidyStep = (step: SceneStep): SceneStep => { const does = step.does; return { ...tidy(step), does }; };
const inOrder = (scene: NamedScene, make: Rewrite<NamedScene>): NamedScene => short(make(told(scene)));

export const changeMoment = (scene: NamedScene, id: string, make: Rewrite<SceneStep>): NamedScene => ({ ...scene, steps: scene.steps.map(step => step.id === id ? tidyStep(make(step)) : step) });
export const setSeconds = (scene: NamedScene, id: string, seconds: number): NamedScene => changeMoment(scene, id, step => ({ ...step, ticks: Math.max(TICKS / 2, Math.round(seconds * TICKS)) }));
/** A new moment after this one. After a question it stands on the way of one answer only. */
export function addMoment(scene: NamedScene, after: string, answer: string = SILENCE, does: readonly QuestSceneMove[] = [], seconds = 2): { readonly scene: NamedScene; readonly id: string } {
  const id = newMoment(scene);
  return { id, scene: inOrder(scene, all => {
    const at = all.steps.findIndex(step => step.id === after), was = all.steps[at]; if (!was) return all; let made: SceneStep = { id, ticks: Math.round(seconds * TICKS), does }, from: SceneStep;
    if (was.ask) {
      const to = answer === SILENCE ? was.ask.silence?.to : was.ask.answers.find(entry => entry.id === answer)?.to; made = { ...made, next: to || null };
      from = { ...was, ask: answer === SILENCE ? { ...was.ask, silence: { to: id } } : { ...was.ask, answers: was.ask.answers.map(entry => entry.id === answer ? { ...entry, to: id } : entry) } };
      const target = all.steps.findIndex(step => step.id === to), place = target > at ? target : at + 1; const list = all.steps.map(step => step.id === after ? from : step); return { ...all, steps: [...list.slice(0, place), made, ...list.slice(place)] };
    }
    const { ends, ...rest } = was; made = { ...made, next: was.next ?? null, ...(ends === undefined ? {} : { ends }) }; from = { ...rest, next: id };
    return { ...all, steps: [...all.steps.slice(0, at), from, made, ...all.steps.slice(at + 1)] };
  }) };
}
/** Whoever came to it comes to what followed it. Behind a question the first way stays, and the others go with it. */
export function removeMoment(scene: NamedScene, id: string): NamedScene | null {
  if (scene.steps.length < 2) return null;
  const made = inOrder(scene, all => {
    const gone = all.steps.find(step => step.id === id); if (!gone) return all; const to = (gone.ask ? gone.ask.answers[0]?.to || gone.ask.silence?.to : gone.next) || null, turn = <T extends string | null | undefined>(next: T) => next === id ? to : next;
    const rest = all.steps.filter(step => step.id !== id).map((step): SceneStep => step.ask
      ? { ...step, ask: { ...step.ask, answers: step.ask.answers.map(answer => ({ ...answer, to: turn(answer.to) ?? '' })), ...(step.ask.silence ? { silence: { to: turn(step.ask.silence.to) ?? '' } } : {}) } }
      : { ...step, ...(step.next === id ? { next: to, ...(to === null && gone.ends !== undefined ? { ends: gone.ends } : {}) } : {}) });
    // The first moment is where a scene begins, wherever it stands in the list.
    const first = all.steps[0]!.id === id ? to : null; return { ...all, steps: first ? [...rest.filter(step => step.id === first), ...rest.filter(step => step.id !== first)] : rest };
  });
  return made.steps.length > 0 ? made : null;
}
const comeTo = (scene: NamedScene, id: string): number => told(scene).steps.reduce((sum, step) => sum + (step.ask ? step.ask.answers.filter(({ to }) => to === id).length + Number(step.ask.silence?.to === id) : Number(step.next === id)), 0);
/** Whether two moments that follow each other can change places: neither asks, and nobody comes to the second from elsewhere. */
export const canSwap = (scene: NamedScene, first: string, second: string): boolean => { const one = scene.steps.find(({ id }) => id === first), two = scene.steps.find(({ id }) => id === second); return one !== undefined && two !== undefined && !one.ask && !two.ask && comeTo(scene, second) === 1; };
/** Two moments change places. What they lead to stays where it was. */
export function swapMoments(scene: NamedScene, first: string, second: string): NamedScene {
  if (!canSwap(scene, first, second)) return scene; const inside = ({ ticks, does, mark }: SceneStep) => ({ ticks, does, mark }), one = scene.steps.find(({ id }) => id === first)!, two = scene.steps.find(({ id }) => id === second)!;
  return { ...scene, steps: scene.steps.map(step => step.id === first ? tidyStep({ ...step, ...inside(two) } as SceneStep) : step.id === second ? tidyStep({ ...step, ...inside(one) } as SceneStep) : step) };
}

/** A person can only walk to one place in a moment, and it can only be as dark as one number says. */
const only = (a: QuestSceneMove, b: QuestSceneMove): boolean => a.kind === b.kind && (a.kind === 'light' || a.kind === 'sound' || a.kind === 'cover' || a.kind === 'flash' || a.kind === 'words' || a.kind === 'camera' || a.kind === 'hold' || (a.kind === 'look' && b.kind === 'look' && a.look === b.look) || (a.kind === 'door' && b.kind === 'door' && a.id === b.id) || ('who' in a && 'who' in b && a.who === b.who));
export function addMove(scene: NamedScene, id: string, move: QuestSceneMove): { readonly scene: NamedScene; readonly index: number } {
  const was = scene.steps.find(step => step.id === id)!.does, there = was.findIndex(entry => only(entry, move)), index = there < 0 ? was.length : there;
  return { index, scene: changeMoment(scene, id, step => ({ ...step, does: there < 0 ? [...step.does, move] : step.does.map((entry, at) => at === there ? move : entry) })) };
}
export const changeMove = (scene: NamedScene, id: string, index: number, make: Rewrite<QuestSceneMove>): NamedScene => changeMoment(scene, id, step => ({ ...step, does: step.does.map((move, at) => at === index ? make(move) : move) }));
export const removeMove = (scene: NamedScene, id: string, index: number): NamedScene => changeMoment(scene, id, step => ({ ...step, does: step.does.filter((_, at) => at !== index) }));

/** Somebody asks: a moment of its own, with an own way for each answer and one for silence. All of them come together again. */
export function addQuestion(scene: NamedScene, after: string, answer: string, who: string): { readonly scene: NamedScene; readonly id: string } {
  const put = addMoment(scene, after, answer), { id } = put, says = (body: string): readonly QuestSceneMove[] => [{ kind: 'say', who, body }];
  return { id, scene: inOrder(put.scene, all => {
    const at = all.steps.findIndex(step => step.id === id), { next = null, ends } = all.steps[at]!, used = all.steps.map(step => step.id), yes = free(used, 'm'), no = free([...used, yes], 'm'), quiet = free([...used, yes, no], 'm'), on = { next, ...(ends === undefined ? {} : { ends }) };
    const ask: SceneStep = { id, ticks: 10 * TICKS, does: [], mark: true, ask: { who, body: 'What do you say?', answers: [{ id: 'a1', label: 'Yes', to: yes }, { id: 'a2', label: 'No', to: no }], silence: { to: quiet } } };
    return { ...all, steps: [...all.steps.slice(0, at), ask, { id: yes, ticks: 50, does: says('Good.'), ...on }, { id: no, ticks: 50, does: says('Another time, then.'), ...on }, { id: quiet, ticks: 50, does: says('No answer is an answer too.'), ...on }, ...all.steps.slice(at + 1)] };
  }) };
}
export const changeAsk = (scene: NamedScene, id: string, make: Rewrite<QuestSceneAsk>): NamedScene => changeMoment(scene, id, step => step.ask ? { ...step, ask: make(step.ask) } : step);
export const changeAnswer = (scene: NamedScene, id: string, answer: string, make: Rewrite<QuestSceneAnswer>): NamedScene => changeAsk(scene, id, ask => ({ ...ask, answers: ask.answers.map(entry => entry.id === answer ? make(entry) : entry) }));
export const leadTo = (scene: NamedScene, id: string, answer: string, to: string): NamedScene => inOrder(scene, all => changeAsk(all, id, ask => answer === SILENCE ? { ...ask, silence: { to } } : { ...ask, answers: ask.answers.map(entry => entry.id === answer ? { ...entry, to } : entry) }));
export function addAnswer(scene: NamedScene, id: string): NamedScene {
  return inOrder(scene, all => { const at = all.steps.findIndex(step => step.id === id), ask = all.steps[at]?.ask; if (!ask) return all; const made = newMoment(all), like = all.steps.find(step => step.id === ask.answers.at(-1)?.to);
    return { ...all, steps: [...all.steps.slice(0, at), { ...all.steps[at]!, ask: { ...ask, answers: [...ask.answers, { id: free(ask.answers.map(answer => answer.id), 'a'), label: 'Another answer', to: made }] } }, { id: made, ticks: 50, does: [{ kind: 'say', who: ask.who, body: 'I see.' }], next: like?.next ?? null, ...(like?.ends === undefined ? {} : { ends: like.ends }) }, ...all.steps.slice(at + 1)] }; });
}
export const removeAnswer = (scene: NamedScene, id: string, answer: string): NamedScene => inOrder(scene, all => changeAsk(all, id, ask => ask.answers.length < 2 ? ask : { ...ask, answers: ask.answers.filter(entry => entry.id !== answer) }));

export function addCast(scene: NamedScene, make: (id: string) => QuestShownFigure, person: boolean): { readonly scene: NamedScene; readonly id: string } { const id = free(scene.cast.map(entry => entry.id), person ? 'person_' : 'thing_'); return { id, scene: { ...scene, cast: [...scene.cast, make(id)] } }; }
export const changeCast = (scene: NamedScene, id: string, make: Rewrite<QuestShownFigure>): NamedScene => ({ ...scene, cast: scene.cast.map(entry => entry.id === id ? tidy(make(entry)) : entry) });
/** Somebody goes with all they do. Whoever asks something has to stay. */
export const removeCast = (scene: NamedScene, id: string): NamedScene | null => scene.steps.some(({ ask }) => ask?.who === id) ? null : { ...scene, cast: scene.cast.filter(entry => entry.id !== id), steps: scene.steps.map(step => ({ ...step, does: step.does.filter(move => !(move.kind === 'camera' && 'to' in move && move.to === id)).filter(move => !('who' in move) || move.who !== id) })) };
export const freeDoor = (scene: NamedScene): string => free(scene.steps.flatMap(({ does }) => does.flatMap(move => move.kind === 'door' ? [move.id] : [])), 'door_');
/** The place of the scene moves with everybody and everything in it. */
export function moveScene(scene: NamedScene, to: { readonly spaceId: number; readonly tileX: number; readonly tileY: number }): NamedScene {
  const dx = to.tileX - scene.tileX, dy = to.tileY - scene.tileY, shift = <T extends { readonly tileX: number; readonly tileY: number }>(at: T): T => ({ ...at, tileX: Math.max(0, at.tileX + dx), tileY: Math.max(0, at.tileY + dy) });
  return { ...shift(scene), spaceId: to.spaceId, cast: scene.cast.map(entry => ({ ...shift(entry), spaceId: to.spaceId })), steps: scene.steps.map(step => ({ ...step, does: step.does.map(move => 'tileX' in move ? shift(move) : move) })) };
}

/** A scene with nobody in it yet, for a stage. The stage gets a way that waits until it is over. */
export function newScene(quest: QuestContentDefinition, stage: string, at: { readonly spaceId: number; readonly tileX: number; readonly tileY: number }): QuestContentDefinition {
  return changeStage(quest, stage, was => ({ ...was, scene: { spaceId: at.spaceId, tileX: at.tileX, tileY: at.tileY, withinTiles: 5, cast: [], steps: [{ id: 'm1', ticks: 2 * TICKS, does: [] }] } }));
}
export const sceneOf = (stage: QuestStageContent | undefined): QuestScene | null => stage?.scene === undefined || typeof stage.scene === 'string' ? null : stage.scene;
export const setScene = (quest: QuestContentDefinition, stage: string, scene: QuestScene | null): QuestContentDefinition => changeStage(quest, stage, was => {
  if (scene) return { ...was, scene }; const { scene: _gone, ...rest } = was; void _gone; return { ...rest, lines: rest.lines.filter(({ trigger }) => trigger.kind !== 'scene') };
});
/** The way of the stage that is taken when the scene ends with this moment. */
export const lineAfter = (stage: QuestStageContent, ends: string | undefined): QuestLineContent | undefined => stage.lines.find(({ trigger }) => trigger.kind === 'scene' && (trigger.ends === undefined || trigger.ends === ends));
/** Where the quest goes when the scene ends with this moment. Endings that lead to the same card share one way. */
export function endWith(quest: QuestContentDefinition, stage: string, moment: string, to: string): QuestContentDefinition {
  const was = quest.stages.find(({ id }) => id === stage)!, scene = named(sceneOf(was)!), there = was.lines.find(({ to: card, trigger }) => trigger.kind === 'scene' && trigger.ends !== undefined && card === to), names = scene.steps.flatMap(({ ends }) => ends ?? []);
  const ends = there?.trigger.kind === 'scene' ? there.trigger.ends! : free([...names, ...was.lines.flatMap(({ trigger }) => trigger.kind === 'scene' ? trigger.ends ?? [] : [])], 'end_'), next = changeMoment(scene, moment, step => ({ ...step, ends })), used = new Set(next.steps.flatMap(step => step.ends ?? []));
  return changeStage(quest, stage, entry => ({ ...entry, scene: next, lines: [...(there ? [] : [{ id: freeName(quest, `${stage}_scene`), to, trigger: { kind: 'scene', ends } } as const]), ...entry.lines.filter(({ trigger }) => trigger.kind !== 'scene' || trigger.ends === undefined || used.has(trigger.ends))] }));
}
