import { describe, expect, it } from 'vitest';
import { QUEST_SCENE_LOOKS, type QuestScene, type QuestSceneMove } from '../content/quest-scene.js';
import { questSceneIssues, questSceneShown } from './scene.js';
import { readQuestScene } from './scene-content.js';
import { testScene } from './test-scene.js';
import { questSceneCoversOrHolds, questSceneHeldTicksBefore, questSceneScreen, questSceneScreenLeft, questSceneStepScreen } from './scene-screen.js';

const person = testScene(0, 3, 4).cast.find(({ id }) => id === 'tester')!;
/** One step for each list of moves, 20 ticks long, one after the other. */
const scene = (...steps: readonly (readonly QuestSceneMove[])[]): QuestScene => ({ spaceId: 0, tileX: 3, tileY: 4, withinTiles: 4, cast: [person], steps: steps.map((does) => ({ ticks: 20, does: [...does] })) });
const cover: QuestSceneMove = { kind: 'cover', on: true, way: 'iris', colour: 'black', round: 'tester' }, open: QuestSceneMove = { kind: 'cover', on: false };
const path = (steps: number) => Array.from({ length: steps }, (_, index) => index);

describe('the screen of a scene', () => {
  it('goes dark within its moment, stays dark, and comes back within another', () => {
    const played = scene([cover], [], [open], []), level = (steps: number, tick: number) => questSceneScreen(played, path(steps), tick).cover?.level;
    expect([0, 5, 10, 20].map((tick) => level(1, tick))).toEqual([undefined, .25, .5, 1]); expect(level(2, 7)).toBe(1); expect([0, 10, 20].map((tick) => level(3, tick))).toEqual([1, .5, undefined]); expect(level(4, 3)).toBeUndefined();
    expect(questSceneScreen(played, path(3), 10).cover).toMatchObject({ way: 'iris', round: 'tester', leaves: true });
  });
  it('is as it was when no scene plays', () => { expect(questSceneScreen(scene([cover]), [], 10)).toEqual({ looks: {}, flash: 0, held: false }); });
  it('lets a look grow and go, several at once', () => {
    const played = scene([{ kind: 'look', look: 'cold', level: 100 }, { kind: 'look', look: 'bars', level: 50 }], [{ kind: 'look', look: 'cold', level: 0 }], []);
    expect(questSceneScreen(played, path(1), 10).looks).toEqual({ cold: .5, bars: .25 }); expect(questSceneScreen(played, path(2), 15).looks).toEqual({ cold: .25, bars: .5 }); expect(questSceneScreen(played, path(3), 0).looks).toEqual({ bars: .5 });
  });
  it('shows words and one flash only for their own moment, and neither begins or ends hard', () => {
    const played = scene([{ kind: 'words', body: 'A test' }, { kind: 'flash' }], []), at = (tick: number) => questSceneScreen(played, path(1), tick);
    expect([0, 5, 10, 15, 20].map((tick) => at(tick).words!.level)).toEqual([0, .5, 1, .5, 0]); expect(at(0).flash).toBe(0); expect(at(4).flash).toBe(1); expect(at(14).flash).toBe(.5); expect(questSceneScreen(played, path(2), 4)).toEqual({ looks: {}, flash: 0, held: false });
  });
  it('takes the camera there, on to the next aim, and back', () => {
    const played = scene([{ kind: 'camera', to: 'tester', near: 150 }], [{ kind: 'camera', tileX: 9, tileY: 8, near: 100 }], [{ kind: 'camera', back: true }]), at = (steps: number, tick: number) => questSceneScreen(played, path(steps), tick).camera;
    expect(at(1, 5)).toEqual({ to: 'tester', times: 1.5, level: .25 }); expect(at(2, 0)).toEqual({ at: { tileX: 9, tileY: 8 }, times: 1, level: 0, from: { to: 'tester', times: 1.5 } }); expect(at(3, 5)).toEqual({ at: { tileX: 9, tileY: 8 }, times: 1, level: .75 }); expect(at(3, 20)).toBeUndefined();
  });
  it('holds the player from the first tick to the last', () => {
    const played = scene([], [{ kind: 'hold', on: true }], [{ kind: 'hold', on: false }], []); expect([1, 2, 3, 4].map((steps) => questSceneScreen(played, path(steps), 0).held)).toEqual([false, true, true, false]);
  });
});

describe('nobody is left behind the screen', () => {
  const begun: readonly QuestSceneMove[] = [cover, ...QUEST_SCENE_LOOKS.map((look): QuestSceneMove => ({ kind: 'look', look, level: 40 })), { kind: 'camera', to: 'tester', near: 120 }, { kind: 'hold', on: true }];
  it('refuses a scene that ends with anything of it still there', () => {
    for (const move of begun) { expect(questSceneScreenLeft(scene([move]), [0]), JSON.stringify(move)).toHaveLength(1); expect(questSceneIssues(scene([move])).join(), JSON.stringify(move)).toMatch(/come back|stay over|stays held/u); }
    expect(questSceneIssues(scene([cover], [open]))).toEqual([]);
  });
  it('looks at every way through it, not only the first', () => {
    const played = scene([cover], [], [open], []), asked: QuestScene = { ...played, steps: [{ id: 'ask', ticks: 20, does: [cover], ask: { who: 'tester', body: 'A test?', answers: [{ id: 'a', label: 'Yes', to: 'a' }, { id: 'b', label: 'No', to: 'b' }], silence: { to: 'a' } } }, { id: 'a', ticks: 20, does: [open], next: null }, { id: 'b', ticks: 20, does: [], next: null }] };
    expect(questSceneIssues(asked).some((words) => words.includes('come back'))).toBe(true); expect(questSceneIssues({ ...asked, steps: asked.steps.map((step) => step.id === 'b' ? { ...step, does: [open] } : step) })).toEqual([]);
  });
  it('knows a wrong level, a camera that comes too near, and somebody who is not in the scene', () => {
    const faults = (move: QuestSceneMove) => questSceneIssues(scene([move], [open, { kind: 'camera', back: true }, { kind: 'look', look: 'blur', level: 0 }])); expect(faults({ kind: 'look', look: 'blur', level: 101 })).not.toEqual([]); expect(faults({ kind: 'camera', to: 'tester', near: 201 })).not.toEqual([]);
    expect(faults({ kind: 'camera', to: 'nobody', near: 100 })).not.toEqual([]); expect(faults({ ...cover, round: 'nobody' } as QuestSceneMove)).not.toEqual([]);
  });
  it('is read as it was written, and nothing else is', () => {
    const all = scene([...begun, { kind: 'flash' }, { kind: 'words', body: 'A test' }, { kind: 'camera', tileX: 1, tileY: 2, near: 100 }], [open, { kind: 'camera', back: true }, { kind: 'hold', on: false }]); expect(readQuestScene(JSON.stringify(all))).toEqual(all);
    for (const wrong of [{ kind: 'cover', on: true, way: 'spin', colour: 'black' }, { kind: 'cover', on: true, way: 'fade', colour: 'red' }, { kind: 'cover', on: false, way: 'fade' }, { kind: 'look', look: 'fire', level: 10 }, { kind: 'camera', back: false }, { kind: 'camera', to: 'tester', near: 1.5 }, { kind: 'camera', to: 'tester', tileX: 1, tileY: 2, near: 100 }, { kind: 'flash', times: 9 }]) expect(() => readQuestScene(JSON.stringify(scene([wrong as unknown as QuestSceneMove]))), JSON.stringify(wrong)).toThrow();
  });
  it('refuses holding the player for more than 30 seconds without a question, and resets at a question', () => {
    const heldFor = (first: number, second: number): QuestScene => ({
      spaceId: 0, tileX: 3, tileY: 4, withinTiles: 4, cast: [person],
      steps: [{ ticks: first, does: [{ kind: 'hold', on: true }] }, { ticks: second, does: [{ kind: 'hold', on: false }] }],
    });
    expect(questSceneIssues(heldFor(400, 200))).toEqual([]);
    expect(questSceneIssues(heldFor(400, 201)).join()).toContain('holds the player for more than 30 seconds');
    const withQuestion: QuestScene = {
      spaceId: 0, tileX: 3, tileY: 4, withinTiles: 4, cast: [person],
      steps: [
        { id: 'a', ticks: 500, does: [{ kind: 'hold', on: true }] },
        { id: 'q', ticks: 200, does: [], ask: { who: 'tester', body: 'Ready?', answers: [{ id: 'y', label: 'Yes', to: 'b' }], silence: { to: 'b' } } },
        { id: 'b', ticks: 500, does: [{ kind: 'hold', on: false }], next: null },
      ],
    };
    expect(questSceneIssues(withQuestion)).toEqual([]);
    expect(questSceneHeldTicksBefore(heldFor(400, 200), [0, 1])).toBe(400);
    expect(questSceneHeldTicksBefore(withQuestion, [0, 1, 2])).toBe(0);
  });
  it('sends standing screen state step by step so client screen matches preview', () => {
    const played = scene([cover, { kind: 'look', look: 'bars', level: 100 }, { kind: 'hold', on: true }], [{ kind: 'words', body: 'Later' }], [open, { kind: 'look', look: 'bars', level: 0 }, { kind: 'hold', on: false }]);
    for (const steps of [1, 2, 3]) {
      const p = path(steps), shown = questSceneShown(played, p)!;
      for (const tick of [0, 10, 20]) expect(questSceneStepScreen(shown.screen, shown, tick)).toEqual(questSceneScreen(played, p, tick));
    }
    expect(questSceneCoversOrHolds(played)).toBe(true);
    expect(questSceneCoversOrHolds(scene([{ kind: 'look', look: 'cold', level: 50 }], [{ kind: 'look', look: 'cold', level: 0 }]))).toBe(false);
  });
});
