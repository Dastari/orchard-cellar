import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TRAVEL } from '@orchard/sim/travel';
import { QUEST_SCENE_BEGIN, questSceneAnswered, questSceneCalled, questSceneNext, questSceneShown, testScene, type QuestScene, type QuestScenePath } from '@orchard/sim/quest-engine';
import type { OwnSceneRecord } from '@orchard/world-bindings/types';
import { dimmedLight, escortScreen, SAY_NOTHING, SceneStage, type SceneHost } from './scene-stage.js';

const scene = testScene(0, 20, 30), QUESTION = 1250;
/** The rows that the world would send, one for each step, when the question is answered at once. */
const rows: OwnSceneRecord[] = [];
for (let path: QuestScenePath | null | undefined = QUEST_SCENE_BEGIN, tick = 1000; path; ) {
  const step: QuestScene['steps'][number] = scene.steps[path.at(-1)!]!, asks: boolean = step.ask !== undefined;
  rows.push({ spaceId: 0, step: path.length, stepTick: BigInt(tick), dueTick: BigInt(tick + step.ticks), tries: false, canSkip: false, shown: JSON.stringify(questSceneShown(scene, path)) });
  tick += asks ? 0 : step.ticks; path = asks ? questSceneAnswered(scene, path, 'yes') : questSceneNext(scene, path);
}
const mocks = () => ({ shift: vi.fn<SceneHost['shift']>(), sound: vi.fn<SceneHost['sound']>(), look: vi.fn<SceneHost['look']>(), takeTime: vi.fn<SceneHost['takeTime']>(), silence: vi.fn<SceneHost['silence']>(), ready: vi.fn<SceneHost['ready']>(() => true), unhurried: () => false });
let host: ReturnType<typeof mocks>, stage: SceneStage;
beforeEach(() => { host = mocks(); stage = new SceneStage(host); });
const rowAt = (tick: number) => rows.findLast(({ stepTick }) => Number(stepTick) <= tick)!;
/** Lets the pictures run from one tick to another. They are a little behind the world. */
function run(from: number, to: number, calm = false, behind = 2): void { for (let tick = from; tick <= to; tick += 1) stage.update(rowAt(tick + behind), { tick, spaceId: 0, calm }); }
const seen = () => stage.rows.map(({ name, tileX, tileY, facing, moving }) => [name, tileX, tileY, facing, moving === true]);

describe('a scene only this player sees', () => {
  it('puts out the lamp and lets the light sink, for this player only', () => {
    run(1000, 1039); expect(seen()).toEqual([['A test lamp', 18, 29, 'down', false]]); expect(stage.rows[0]!.look).toContain('"lit":true'); expect(stage.brightness).toBe(1);
    run(1040, 1070); expect(stage.rows[0]!.look).toContain('"lit":false'); expect(stage.brightness).toBeCloseTo(.725); run(1071, 1110); expect(stage.brightness).toBeCloseTo(.45);
    expect(dimmedLight({ r: 200, g: 100, b: 50 }, .5)).toEqual({ r: 100, g: 50, b: 25 });
  });

  it('opens a door of light, lets somebody out and has them walk up', () => {
    run(1000, 1139); expect(stage.doors(undefined)).toMatchObject([{ x: 392, y: 472, opened: 1100 }]); expect(stage.doors(undefined)[0]!.closes).toBeGreaterThan(2000); expect(host.shift).not.toHaveBeenCalled();
    run(1140, 1140 + TRAVEL.doorTicks - 1); expect(host.shift).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ kind: 'door', coming: true, start: 1140, x: 392, y: 480, door: stage.doors(undefined)[0]!.id }), expect.objectContaining({ name: 'A test figure' })); expect(seen()).toHaveLength(1);
    run(1140 + TRAVEL.doorTicks, 1172); expect(seen()[1]).toEqual(['A test figure', 23, 29.5, 'left', true]);
    run(1173, 1191); expect(seen()[1]).toEqual(['A test figure', 22, 30, 'left', false]); expect(stage.said()).toEqual([{ id: 'scene:1190:0', text: 'This is a test.', x: 360, y: 496 }]);
  });

  it('asks as a talk, and takes the time limit off for those who want it', () => {
    run(1000, QUESTION - 1); expect(stage.question()).toBeNull(); host.unhurried = () => true;
    stage.update(rows[5]!, { tick: QUESTION, spaceId: 0, calm: false });
    // It waits, so there is no line of the time, and saying nothing is an answer to choose.
    expect(stage.question()!.talk.time).toBeUndefined(); expect(stage.question()).toMatchObject({ step: 6, talk: { nodeId: 'scene:6', page: { speaker: 'A test figure', body: 'Did the lamp go out?', answers: [{ id: 'yes', label: 'Yes' }, { id: 'no', label: 'No' }, { id: SAY_NOTHING, label: 'Say nothing' }] } } });
    expect(host.takeTime).toHaveBeenCalledExactlyOnceWith(6); stage.update({ ...rows[5]!, dueTick: undefined }, { tick: QUESTION + 1, spaceId: 0, calm: false }); expect(host.takeTime).toHaveBeenCalledOnce();
    for (let tick = QUESTION + 2; tick < QUESTION + 900; tick += 1) stage.update({ ...rows[5]!, dueTick: undefined }, { tick, spaceId: 0, calm: false });
    // Even when the setting is changed again meanwhile: the world waits.
    host.unhurried = () => false; stage.update({ ...rows[5]!, dueTick: undefined }, { tick: QUESTION + 901, spaceId: 0, calm: false }); expect(stage.question()).not.toBeNull(); expect(host.silence).not.toHaveBeenCalled(); expect(host.takeTime).toHaveBeenCalledOnce();
  });

  it('shows the time to answer, and tells the world when it ran out before the eyes of the player', () => {
    const at = (tick: number) => { stage.update(rows[5]!, { tick, spaceId: 0, calm: false }); return stage.question()?.talk.time; };
    expect(at(QUESTION)).toEqual({ left: 1, hurry: false }); expect(at(QUESTION + 100)).toEqual({ left: .5, hurry: false }); expect(at(QUESTION + 140)).toEqual({ left: .3, hurry: true }); expect(at(QUESTION + 199)!.left).toBeCloseTo(.005);
    expect(host.silence).not.toHaveBeenCalled(); expect(at(QUESTION + 200)).toBeUndefined(); expect(stage.question()).toBeNull(); expect(host.silence).toHaveBeenCalledExactlyOnceWith(6);
    // Again, if the world has not heard it.
    at(QUESTION + 239); expect(host.silence).toHaveBeenCalledOnce(); at(QUESTION + 240); expect(host.silence).toHaveBeenCalledTimes(2);
  });

  it('takes a closed window for no answer, and offers to say nothing', () => {
    const answers = () => stage.question()!.talk.page!.answers.map(({ label }) => label), at = (tick: number) => { stage.update(rows[5]!, { tick, spaceId: 0, calm: false }); };
    at(QUESTION); expect(answers()).toEqual(['Yes', 'No']); stage.close(); at(QUESTION + 1); expect(answers()).toEqual(['Yes', 'No', 'Say nothing']); expect(stage.question()!.talk.time).toBeDefined(); expect(host.silence).not.toHaveBeenCalled();
    // The next time it is asked, nothing was closed yet.
    stage.update(null, { tick: QUESTION + 2, spaceId: 0, calm: false }); stage.close(); stage.update({ ...rows[5]!, stepTick: BigInt(QUESTION + 50) }, { tick: QUESTION + 50, spaceId: 0, calm: false }); expect(answers()).toEqual(['Yes', 'No']);
  });

  it('sends them back through the door, shuts it and gives the light back', () => {
    const end = Number(rows.at(-1)!.stepTick) + 20; run(1000, 1349); expect(seen()[1]!.slice(1, 3)).toEqual([23.96, 29.02]);
    run(1350, 1352); expect(host.shift).toHaveBeenLastCalledWith(expect.objectContaining({ coming: false, start: 1350 }), expect.anything()); expect(seen()).toHaveLength(1); expect(stage.doors(undefined)[0]!.closes).toBe(1350 + TRAVEL.doorTicks + 16);
    run(1353, 1390); expect(stage.doors(undefined)).toEqual([]); run(1391, end - 21); expect(stage.brightness).toBeCloseTo(1, 1); expect(stage.rows[0]!.look).toContain('"lit":true');
    stage.update(null, { tick: end, spaceId: 0, calm: false }); expect([stage.playing, stage.rows, stage.said(), stage.question()]).toEqual([false, [], [], null]);
  });

  it('is there at once for somebody who comes back, without opening its door again, and leaves no darkness behind', () => {
    stage.update(rows[4]!, { tick: 1200, spaceId: 0, calm: true }); expect(seen()).toHaveLength(2); expect(host.shift).not.toHaveBeenCalled(); expect(stage.doors(undefined)[0]!.opened).toBeLessThan(1000);
    for (let tick = 1201; tick < 1230; tick += 1) stage.update(rows[4]!, { tick, spaceId: 0, calm: true }); expect(stage.brightness).toBeCloseTo(.45);
    // Broken off: the light comes back, slowly for those who want no flashes.
    stage.update(null, { tick: 1231, spaceId: 0, calm: true }); expect(stage.brightness).toBeLessThan(.55); stage.update(null, { tick: 1290, spaceId: 0, calm: true }); expect(stage.brightness).toBe(1);
    stage.update(rows[4]!, { tick: 1291, spaceId: 7, calm: true }); expect(stage.playing).toBe(false);
  });

  it('tells the world that somebody is looking, now and then until the scene goes on', () => {
    const called: OwnSceneRecord = { ...rows[4]!, dueTick: undefined, shown: JSON.stringify(questSceneCalled(scene, [0, 1, 2, 3, 4])) }, look = (tick: number, row = called, spaceId = 0) => { stage.update(row, { tick, spaceId, calm: false }); return host.look.mock.calls.length; };
    expect(look(1200)).toBe(0);
    // One picture, and the loading screen is back.
    expect(look(1300)).toBe(0); const pictures = (from: number, to: number, spaceId = 0): number => { for (let tick = from; tick < to; tick += 2) look(tick, called, spaceId); return host.look.mock.calls.length; };
    expect(pictures(1302, 1320)).toBe(0); expect(pictures(1320, 1360)).toBe(1); expect(stage.playing).toBe(false); expect(pictures(1360, 1362)).toBe(2); expect(pictures(1362, 1500, 7)).toBe(2);
    expect(look(1501, rows[4]!)).toBe(2); expect(stage.playing).toBe(true);
  });

  it('waits for the pictures before it begins, but not for ever', () => {
    const soon = questSceneCalled(scene, QUEST_SCENE_BEGIN), called: OwnSceneRecord = { ...rows[0]!, dueTick: undefined, shown: JSON.stringify(soon) };
    const wait = (from: number, to: number): number => { for (let tick = from; tick < to; tick += 1) stage.update(called, { tick, spaceId: 0, calm: false }); return host.look.mock.calls.length; };
    host.ready.mockReturnValue(false); expect(wait(1000, 1060)).toBe(0); expect(host.ready).toHaveBeenLastCalledWith(soon.soon);
    host.ready.mockReturnValue(true); expect(wait(1060, 1061)).toBe(1); const asked = host.ready.mock.calls.length; wait(1061, 1070); expect(host.ready).toHaveBeenCalledTimes(asked);
    // The pictures never come: it begins without them.
    stage = new SceneStage(host); host.look.mockClear(); host.ready.mockReturnValue(false); expect(wait(2000, 2100)).toBe(0); expect(wait(2100, 2101)).toBe(1);
  });

  it('fetches the pictures of the next seconds while it plays', () => {
    host.ready.mockReturnValue(false); run(1000, 1010); expect(host.ready).toHaveBeenLastCalledWith(questSceneShown(scene, QUEST_SCENE_BEGIN)!.soon); expect(JSON.stringify(host.ready.mock.lastCall)).toContain('farmer_green'); expect(stage.playing).toBe(true);
  });

  it('drives screen effects, hides HUD on hold/cover/bars, calms shake and flash, and clears on disconnect', () => {
    const fxScene: QuestScene = {
      spaceId: 0, tileX: 20, tileY: 30, withinTiles: 5, cast: scene.cast,
      steps: [
        { ticks: 20, does: [{ kind: 'show', who: 'tester' }, { kind: 'hold', on: true }, { kind: 'cover', on: true, way: 'iris', colour: 'black', round: 'tester' }, { kind: 'look', look: 'bars', level: 100 }, { kind: 'look', look: 'shake', level: 80 }, { kind: 'flash' }, { kind: 'camera', to: 'tester', near: 150 }] },
        { ticks: 20, does: [{ kind: 'words', body: 'Three days later' }] },
        { ticks: 20, does: [{ kind: 'cover', on: false }, { kind: 'look', look: 'bars', level: 0 }, { kind: 'look', look: 'shake', level: 0 }, { kind: 'camera', back: true }, { kind: 'hold', on: false }] },
      ],
    };
    const row1: OwnSceneRecord = { spaceId: 0, step: 1, stepTick: 2000n, dueTick: 2020n, tries: false, canSkip: false, shown: JSON.stringify(questSceneShown(fxScene, [0])) };
    const row2: OwnSceneRecord = { spaceId: 0, step: 2, stepTick: 2020n, dueTick: 2040n, tries: false, canSkip: true, shown: JSON.stringify(questSceneShown(fxScene, [0, 1])) };
    const project = (x: number, y: number) => ({ x, y });

    // Normal motion: shake, flash, iris and near zoom all active; HUD hidden; cannot skip on 1st viewing.
    stage.update(row1, { tick: 2004, spaceId: 0, calm: false });
    expect([stage.held, stage.hidesHud, stage.canSkip]).toEqual([true, true, false]); expect([stage.hushes(false), stage.hushes(true)]).toEqual([true, false]);
    const normal = stage.screenState(800, 600, project)!;
    expect(normal.cover?.way).toBe('iris');
    expect(normal.bars).toBeGreaterThan(0);
    expect(normal.shake?.level).toBeGreaterThan(0);
    expect(normal.flash).toBeGreaterThan(0);
    expect(normal.near?.times).toBeGreaterThan(1);
    expect(stage.camera(100, 100, () => 0)).not.toBeNull();

    // Reduced motion (`calm: true`): turns shaking, flashing and zoom OFF, and iris becomes plain fade!
    stage.update(row1, { tick: 2004, spaceId: 0, calm: true });
    const calm = stage.screenState(800, 600, project)!;
    expect(calm.shake).toBeUndefined();
    expect(calm.flash).toBeUndefined();
    expect(calm.near).toBeUndefined();
    expect(calm.cover?.way).toBe('fade');

    // Step 2: standing cover + bars + hold persist across steps, words show, and canSkip reflects server flag.
    stage.update(row2, { tick: 2030, spaceId: 0, calm: false });
    expect([stage.held, stage.hidesHud, stage.canSkip]).toEqual([true, true, true]);
    expect(stage.words()).toEqual({ body: 'Three days later', level: 1, on: 'black' });

    // Disconnect (`null`): leaves zero dark screen, hold, words, camera lock, or hidden HUD behind!
    stage.update(null, { tick: 2031, spaceId: 0, calm: false });
    expect([stage.held, stage.hidesHud, stage.canSkip, stage.words(), stage.camera(100, 100, () => 0), stage.screenState(800, 600, project)]).toEqual([false, false, false, null, null, null]); expect(stage.hushes(false)).toBe(false);
  });

  it('keeps the interface away while words stand in the middle of the screen, without bars as well', () => {
    const spoken: QuestScene = { spaceId: 0, tileX: 20, tileY: 30, withinTiles: 5, cast: scene.cast, steps: [{ ticks: 60, does: [{ kind: 'words', body: 'The water is quite smooth.' }] }, { ticks: 60, does: [] }] };
    const row = (step: number): OwnSceneRecord => ({ spaceId: 0, step, stepTick: 2000n + BigInt(step) * 60n, dueTick: 2060n + BigInt(step) * 60n, tries: false, canSkip: false, shown: JSON.stringify(questSceneShown(spoken, [...Array(step + 1).keys()])) });
    stage.update(row(0), { tick: 2030, spaceId: 0, calm: false }); expect([stage.words()?.level, stage.hidesHud]).toEqual([1, true]);
    stage.update(row(1), { tick: 2100, spaceId: 0, calm: false }); expect([stage.words(), stage.hidesHud]).toEqual([null, false]);
  });
});

it('uses the same four seconds after a reconnect, and never takes over a later scene', () => {
  const start = 5_000_000n;
  const show = (ms: number, cell = true) => stage.update(null, { tick: 1, spaceId: 1, calm: false, escort: escortScreen(start, cell, start + BigInt(ms) * 1_000n) });
  show(500); expect(stage.screen().cover?.level).toBe(.5); expect(stage.words()).toBeNull(); expect(stage.held).toBe(true);
  show(1_000); expect(stage.words()?.body).toBe('You are led to the watch house.');
  stage = new SceneStage(host); show(2_500, false); expect(stage.words()?.body).toBe('You are led outside.');
  show(3_500); expect(stage.screen().cover).toMatchObject({ level: .5, leaves: true }); expect(stage.words()).toBeNull();
  show(4_000); expect(stage.hidesHud).toBe(false); expect(stage.held).toBe(false);
});
