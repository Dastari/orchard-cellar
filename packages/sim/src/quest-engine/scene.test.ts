import { describe, expect, it } from 'vitest';
import type { QuestScene } from '../content/quest-scene.js';
import { QUEST_SCENE_BEGIN, questSceneAnswered, questSceneIssues, questSceneMark, questSceneNext, questSceneShown, questWalkFacing, type QuestScenePath } from './scene.js';
import { testScene } from './test-scene.js';

const scene = testScene(0, 20, 30);
/** Plays a scene to its end. At a question it gives the answer, or none. */
function play(played: QuestScene, answer?: string): QuestScenePath[] {
  const paths: QuestScenePath[] = [];
  for (let path: QuestScenePath | null | undefined = QUEST_SCENE_BEGIN; path; path = answer !== undefined && played.steps[path.at(-1)!]!.ask !== undefined ? questSceneAnswered(played, path, answer) : questSceneNext(played, path)) paths.push(path);
  return paths;
}
const said = (answer?: string) => play(scene, answer).flatMap((path) => questSceneShown(scene, path)!.does.flatMap((move) => move.kind === 'say' ? [move.body] : []));
const at = (ticks: number) => { let left = ticks; return play(scene, 'yes').find((path) => { left -= scene.steps[path.at(-1)!]!.ticks; return left < 0; })!; };
const changed = (change: (copy: { -readonly [K in keyof QuestScene]: QuestScene[K] }) => void) => { const copy = structuredClone(scene); change(copy); return questSceneIssues(copy); };

describe('a scene only its player sees', () => {
  it('plays from the first step to the last, and an answer decides what follows', () => {
    expect(questSceneIssues(scene)).toEqual([]);
    expect(said('yes')).toEqual(['This is a test.', 'Good. The test goes on.']); expect(said('no')).toEqual(['This is a test.', 'Then please report it.']); expect(said()).toEqual(['This is a test.', 'No answer is an answer too.']);
    expect(questSceneAnswered(scene, QUEST_SCENE_BEGIN, 'yes')).toBeUndefined();
  });

  it('shows what earlier steps have left standing, and nothing of what comes', () => {
    const first = questSceneShown(scene, QUEST_SCENE_BEGIN)!;
    expect(first).toMatchObject({ figures: [], doors: [], light: 100, coming: [{ entry: { id: 'lamp' }, lit: true }] }); expect(JSON.stringify(first)).not.toMatch(/A test figure|This is a test/u);
    const question = questSceneShown(scene, at(260))!;
    expect(question).toMatchObject({ light: 45, doors: [{ id: 'door', tileX: 24, tileY: 29 }], figures: [{ entry: { id: 'lamp' }, lit: false }, { entry: { id: 'tester' }, tileX: 22, tileY: 30, facing: 'left' }], coming: [] });
    // The answers are named, and where they lead is not.
    expect(question.ask).toEqual({ who: 'tester', body: 'Did the lamp go out?', answers: [{ id: 'yes', label: 'Yes' }, { id: 'no', label: 'No' }] });
    expect(questSceneShown(scene, play(scene, 'yes').at(-1)!)).toMatchObject({ light: 100, doors: [], figures: [{ entry: { id: 'lamp' }, lit: true }] });
  });

  it('goes on at the last safe point after a break, or from its beginning', () => {
    expect(questSceneMark(scene, at(100))).toEqual([0]);
    const late = play(scene).at(-2)!; expect(questSceneMark(scene, late)).toEqual([0, 1, 2, 3, 4]);
    expect(questSceneShown(scene, questSceneMark(scene, late))).toMatchObject({ light: 45, figures: [{ entry: { id: 'lamp' } }, { entry: { id: 'tester' }, tileX: 22 }] });
  });

  it('keeps an answer that was given, and asks again after silence', () => {
    const asked = play(scene).findIndex((path) => scene.steps[path.at(-1)!]!.ask !== undefined), after = (answer?: string) => questSceneMark(scene, play(scene, answer).at(-2)!).map((step) => scene.steps[step]!.id).at(-1);
    expect([after('yes'), after('no'), after()]).toEqual(['good', 'bad', undefined]);
    // Where an answer and silence lead to the same step, nobody can tell them apart.
    const same: QuestScene = { ...scene, steps: scene.steps.map((step, index) => index === asked ? { ...step, ask: { ...step.ask!, silence: { to: 'bad' } } } : step) };
    expect(questSceneMark(same, play(same, 'no').at(-2)!)).toEqual([0, 1, 2, 3, 4]);
  });

  it('turns the way it walks', () => {
    const from = { tileX: 5, tileY: 5, facing: 'up' };
    expect([[9, 6], [1, 5], [5, 9], [6, 1], [5, 5]].map(([tileX, tileY]) => questWalkFacing(from, { tileX: tileX!, tileY: tileY! }))).toEqual(['right', 'left', 'down', 'up', 'up']);
  });

  it('is refused when it could leave somebody in the dark', () => {
    expect(changed((copy) => { copy.steps = copy.steps.slice(0, 3); })).toEqual(['the light does not come back after step 3', 'a door stays open after step 3']);
    expect(changed((copy) => { copy.steps = copy.steps.map((step) => step.id === 'leave' ? { ...step, next: 'leave' } : step); })).toEqual(['leave comes again and again']);
    expect(changed((copy) => { copy.steps = copy.steps.map((step) => ({ ...step, ticks: 600 })); })).toEqual(['step 4 comes later than 90 seconds after the last question']);
    expect(changed((copy) => { copy.cast = copy.cast.slice(0, 1); })).toContain('step 4: nobody is called tester');
    expect(changed((copy) => { copy.steps = copy.steps.map((step) => step.id === 'good' ? { ...step, next: 'nowhere' } : step); })).toEqual(['good leads to nowhere, which is not there']);
    expect(changed((copy) => { copy.steps = Array.from({ length: 61 }, () => ({ ticks: 1, does: [] })); })).toContain('a scene has 60 steps at most'); expect(changed((copy) => { copy.steps = []; })).toEqual(['a scene needs a step']);
    expect(changed((copy) => { copy.withinTiles = 14; })).toEqual(['a scene begins between 1 and 13 tiles away']);
  });
});
