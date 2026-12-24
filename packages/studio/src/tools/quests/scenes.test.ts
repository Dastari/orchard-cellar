import { questSceneIssues, testScene, type QuestContentDefinition } from '@orchard/sim/quest-engine';
import { describe, expect, it } from 'vitest';
import { addAnswer, addCast, addMoment, addMove, addQuestion, canSwap, changeAnswer, changeMoment, endWith, leadTo, lineAfter, moveScene, newScene, removeAnswer, removeCast, removeMoment, removeMove, sceneOf, setScene, setSeconds, swapMoments } from './scene-edit.js';
import { ScenePlayer, sceneStill } from './scene-play.js';
import { DOOR_ROW, LIGHT_ROW, lineUp, momentName, named, saidSeconds, sceneEnds, sceneFault, sceneWay, SILENCE, type NamedScene } from './scene-way.js';

const scene = named(testScene(0, 20, 30)), none = new Map<string, string>(), question = scene.steps.find(({ ask }) => ask)!, by = (made: NamedScene, id: string) => made.steps.find(step => step.id === id)!, ways = (made: NamedScene) => [...question.ask!.answers.map(({ id }) => id), SILENCE].map(answer => sceneWay(made, new Map([[question.id, answer]])).map(index => made.steps[index]!.id));
const quest = { id: 'quest:sample', kind: 'quest', schemaVersion: 1, title: 'A sample', summary: 'Find the bread.', giver: 'npc:marlow', start: 'look', stages: [{ id: 'look', title: 'Look', goals: [], lines: [] }, { id: 'after', title: 'After', goals: [], lines: [] }], endings: [{ id: 'won', outcome: 'success' }] } as unknown as QuestContentDefinition;
/** What an author can do to a scene must never break it. */
const whole = (made: NamedScene): NamedScene => { expect(questSceneIssues(made)).toEqual([]); return made; };

describe('one way through a scene', () => {
  it('follows the chosen answer, the first one when none is chosen, and silence', () => {
    const [yes, no, quiet] = ways(scene); expect([yes!.includes('good'), no!.includes('bad'), quiet!.includes('quiet')]).toEqual([true, true, true]); expect(sceneWay(scene, none).map(index => scene.steps[index]!.id)).toEqual(yes); expect(sceneWay(scene, new Map([[question.id, 'gone']]))).toEqual(sceneWay(scene, none));
  });
  it('stands on the line in plain words, each thing in the row of whoever does it', () => {
    const line = lineUp(scene, none, null), said = line.blocks.map(({ label }) => label); expect(line.moments.reduce((sum, { seconds }) => sum + seconds, 0)).toBe(line.seconds); expect(line.doors).toEqual(['door']);
    for (const words of ['Comes out', 'Goes in', 'Goes out', 'Lights up', 'Sinks to 45', 'Full again', 'Walks 2', 'This is a test.', 'Did the lamp go out?']) expect(said).toContain(words);
    expect(new Set(line.blocks.map(({ row }) => row))).toEqual(new Set(['lamp', 'tester', LIGHT_ROW, `${DOOR_ROW}door`])); for (const { moment } of line.blocks) expect(line.moments.some(({ id }) => id === moment)).toBe(true);
  });
  it('calls a moment by what one sees or hears in it, never by its inner name', () => {
    const names = scene.steps.map(step => momentName(scene, step)); expect(names[4]).toBe('"This is a test."'); expect(names[5]).toBe('"Did the lamp go out?"'); expect(names[1]).toMatch(/, and more$/u); expect(names[2]).toBe('A door of light opens'); expect(momentName(scene, { ticks: 50, does: [] })).toBe('A pause of 2.5 s');
    for (const [index, name] of names.entries()) { expect(name).not.toMatch(/undefined|\bm\d+\b/u); expect(name).not.toBe(scene.steps[index]!.id); } expect([saidSeconds(2), saidSeconds(2.5)]).toEqual(['2 s', '2.5 s']);
  });
  it('names every end once, and with the answer only where answers end apart', () => {
    expect(sceneEnds(scene)).toEqual([{ step: scene.steps.at(-1)!.id, after: '' }]);
    const apart = { ...scene, steps: scene.steps.map(step => step.id === 'good' ? { ...step, next: null, ends: 'one' } : step) }; expect(sceneEnds(apart)).toMatchObject([{ step: 'good', ends: 'one', after: '"Yes"' }, { after: '"No" or Says nothing' }]);
  });
  it('says what is wrong in the words of an author, and where', () => {
    const faults = (made: NamedScene) => questSceneIssues(made).map(message => sceneFault(message, made)), dark = { ...scene, steps: scene.steps.slice(0, 3) };
    expect(faults(dark)).toEqual([{ words: expect.stringContaining('It ends in the dark after moment 3'), step: scene.steps[2]!.id }, { words: expect.stringContaining('A door'), step: scene.steps[2]!.id }]);
    const longHold: NamedScene = { ...scene, steps: [{ id: 'h1', ticks: 700, does: [{ kind: 'hold', on: true }] }, { id: 'h2', ticks: 20, does: [{ kind: 'hold', on: false }] }] };
    expect(faults(longHold)[0]!.words).toContain('Thirty seconds are the most');
    for (const made of [{ ...scene, withinTiles: 14 }, { ...scene, cast: scene.cast.slice(0, 1) }, { ...scene, steps: scene.steps.map(step => ({ ...step, ticks: 600 })) }]) for (const { words } of faults(made)) expect(words).not.toMatch(/ticks|step|undefined|who\b.*:/u);
  });
});

describe('what an author does to a scene', () => {
  it('puts moments in and takes them out, and all others lead where they led', () => {
    const put = addMoment(scene, scene.steps[2]!.id), after = whole(put.scene); expect(ways(after)[0]!.filter(id => id !== put.id)).toEqual(ways(scene)[0]); expect(ways(after)[0]!.indexOf(put.id)).toBe(3); const back = whole(removeMoment(after, put.id)!); expect([back.steps.map(({ id }) => id), ways(back)]).toEqual([scene.steps.map(({ id }) => id), ways(scene)]);
    // Behind a question it stands on the way of one answer.
    const one = addMoment(scene, question.id, 'no'), [yes, no, quiet] = ways(whole(one.scene)); expect([yes!.includes(one.id), no!.includes(one.id), quiet!.includes(one.id)]).toEqual([false, true, false]);
    const only = named({ ...testScene(0, 20, 30), steps: [{ ticks: 40, does: [] }] }); expect(removeMoment(only, only.steps[0]!.id)).toBeNull();
  });
  it('takes a question out and keeps its first way', () => { const less = removeMoment(scene, question.id)!; whole(less); expect(less.steps.some(({ ask }) => ask)).toBe(false); expect(less.steps.map(({ id }) => id)).toContain('good'); expect(less.steps.map(({ id }) => id)).not.toContain('bad'); });
  it('asks with a way for each answer and an own one for silence, and never without', () => {
    const plain = named({ ...testScene(0, 20, 30), steps: [{ ticks: 40, does: [{ kind: 'show', who: 'tester' }] }, { ticks: 40, does: [] }] }), asked = addQuestion(plain, plain.steps[0]!.id, SILENCE, 'tester'); whole(asked.scene); const { ask, mark } = by(asked.scene, asked.id);
    expect(mark).toBe(true); expect(new Set([...ask!.answers.map(({ to }) => to), ask!.silence!.to]).size).toBe(3); const more = whole(addAnswer(asked.scene, asked.id)); expect(by(more, asked.id).ask!.answers).toHaveLength(3); expect(whole(removeAnswer(more, asked.id, by(more, asked.id).ask!.answers[2]!.id))).toEqual(asked.scene);
    const last = by(asked.scene, asked.id).ask!.answers[0]!.to!; expect(by(whole(leadTo(asked.scene, asked.id, SILENCE, last)), asked.id).ask!.silence).toEqual({ to: last }); expect(by(changeAnswer(asked.scene, asked.id, 'a1', answer => ({ ...answer, label: 'Gladly' })), asked.id).ask!.answers[0]).toMatchObject({ label: 'Gladly', to: last });
  });
  it('lets two moments change places only where nobody asks and nobody else comes in', () => {
    const [a, b] = scene.steps.map(({ id }) => id); expect(canSwap(scene, a!, b!)).toBe(true); expect(canSwap(scene, question.id, 'good')).toBe(false); expect(canSwap(scene, 'good', 'leave')).toBe(false);
    const turned = swapMoments(scene, a!, b!); expect(by(turned, a!).does).toEqual(by(scene, b!).does); expect(swapMoments(turned, a!, b!)).toEqual(scene);
  });
  it('gives a moment its length and at most one light, one walk and one state for each', () => {
    const id = scene.steps[1]!.id; expect(by(setSeconds(scene, id, 0), id).ticks).toBe(10); expect(by(setSeconds(scene, id, 2.5), id).ticks).toBe(50);
    const again = addMove(scene, id, { kind: 'light', level: 20 }); expect(by(again.scene, id).does).toHaveLength(2); expect(by(again.scene, id).does[again.index]).toEqual({ kind: 'light', level: 20 }); expect(by(removeMove(scene, id, 0), id).does).toHaveLength(1);
    expect(changeMoment(scene, id, step => ({ ...step, mark: true })).steps[1]!.mark).toBe(true);
  });
  it('takes somebody out with all they do, but not whoever asks, and names newcomers itself', () => {
    expect(removeCast(scene, 'tester')).toBeNull(); const less = removeCast(scene, 'lamp')!; whole(less); expect(JSON.stringify(less)).not.toContain('lamp"'); const more = addCast(scene, id => ({ ...scene.cast[0]!, id }), false); expect(more.id).toBe('thing_1'); expect(whole(more.scene).cast).toHaveLength(3);
  });
  it('moves with everybody in it', () => { const moved = moveScene(scene, { spaceId: 3, tileX: 25, tileY: 28 }); whole(moved); expect(moved.cast.map(({ spaceId, tileX, tileY }) => [spaceId, tileX, tileY])).toEqual(scene.cast.map(({ tileX, tileY }) => [3, tileX + 5, tileY - 2])); expect(moveScene(moved, scene)).toEqual(scene); });
  it('belongs to one stage, and its ends lead to cards', () => {
    const made = newScene(quest, 'look', { spaceId: 0, tileX: 5, tileY: 6 }); expect(sceneOf(made.stages[0])).toMatchObject({ tileX: 5, tileY: 6, cast: [] }); const { steps } = named(sceneOf(made.stages[0])!), led = endWith(made, 'look', steps[0]!.id, 'after'), end = sceneOf(led.stages[0])!.steps[0]!.ends;
    expect(lineAfter(led.stages[0]!, end)).toMatchObject({ to: 'after', trigger: { kind: 'scene', ends: end } }); const other = endWith(led, 'look', steps[0]!.id, 'won'); expect(other.stages[0]!.lines).toHaveLength(1); expect(other.stages[0]!.lines[0]).toMatchObject({ to: 'won' });
    // Everybody can read the name of an end, so it tells nothing.
    expect(end).toMatch(/^end_\d+$/u); expect(setScene(led, 'look', null)).toEqual(quest);
  });
});

describe('the scene as Studio plays it', () => {
  const at = (id: string, answer = 'yes') => { const path = sceneWay(scene, new Map([[question.id, answer]])); return path.slice(0, path.findIndex(index => scene.steps[index]!.id === id) + 1); };
  it('shows walks, light and doors as they are at any time of a moment', () => {
    const dims = scene.steps[1]!.id, comes = scene.steps[3]!.id; expect([0, 30, 60].map(tick => sceneStill(scene, at(dims), tick)!.light)).toEqual([100, 72.5, 45]); expect(sceneStill(scene, at(comes), 0)!.figures.map(({ entry }) => entry.id)).toEqual(['lamp']); expect(sceneStill(scene, at(comes), 0)!.doors).toHaveLength(1);
    const late = sceneStill(scene, at(comes), 50)!.figures.find(({ entry }) => entry.id === 'tester')!; expect(late).toMatchObject({ tileX: 22, tileY: 30, moving: false }); expect(sceneStill(scene, at(question.id), 10)!.ask).toMatchObject({ body: 'Did the lamp go out?' }); expect(sceneStill(scene, [], 0)).toBeNull();
  });
  it('waits at a question, takes silence when the time is up, and says which way was taken', () => {
    const play = (answer?: string) => { const player = new ScenePlayer(scene, [0], 0); let now = 0; while (!player.over && now < 100_000) { now += 100; player.update(now); if (answer && player.step === question.id) player.answer(answer, now); } return player; };
    expect(play().answers(none).get(question.id)).toBe(SILENCE); expect(play('no').answers(none).get(question.id)).toBe('no'); expect(play('yes').over).toBe(true); const player = new ScenePlayer(scene, at(question.id), 0); expect(player.answer('perhaps', 0)).toBe(false); expect(player.answer('no', 0)).toBe(true); expect(player.step).toBe('bad');
  });
});
