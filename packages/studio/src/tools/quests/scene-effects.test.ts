import { questSceneIssues, testScene, type QuestSceneMove } from '@orchard/sim/quest-engine';
import { describe, expect, it } from 'vitest';
import { addEffect, CAMERA_ROW, effectChoices, HELD_ROW, removeEffect, SCREEN_ROW, stillTick, stretchEffect } from './scene-effects.js';
import { blockId, lineUp, named, sceneFault, SILENCE, sceneWay, type NamedScene } from './scene-way.js';

const scene = named(testScene(0, 20, 30)), question = scene.steps.find(({ ask }) => ask)!, ways = [...question.ask!.answers.map(({ id }) => id), SILENCE].map(id => new Map([[question.id, id]])), none = new Map<string, string>();
const moves: readonly QuestSceneMove[] = [...effectChoices(scene).map(({ move }) => move), { kind: 'camera', to: 'tester', near: 150 }, { kind: 'hold', on: true }], blocks = (made: NamedScene, answers: ReadonlyMap<string, string> = none) => lineUp(made, answers, null).blocks.filter(({ row }) => row.startsWith('@') && [SCREEN_ROW, CAMERA_ROW, HELD_ROW].includes(row));

describe('effects on the line of a scene', () => {
  it('can be put into every moment of every way, and every way through the scene still ends in the light', () => {
    for (const answers of ways) { const path = sceneWay(scene, answers); for (const index of path) for (const move of moves) { const { id, ask } = scene.steps[index]!; if (ask) continue; const made = addEffect(scene, path, id, move); expect(questSceneIssues(made.scene), `${id} ${JSON.stringify(move)}`).toEqual([]); expect(made.scene.steps.find(step => step.id === made.step)!.does[made.index]).toEqual(move); } }
  });
  it('go away as one, with what ends them', () => {
    for (const answers of ways) { const path = sceneWay(scene, answers); for (const index of path) for (const move of moves) { const { id, ask } = scene.steps[index]!; if (ask) continue; const made = addEffect(scene, path, id, move), less = removeEffect(made.scene, made.step, made.index); expect(questSceneIssues(less), `${id} ${JSON.stringify(move)}`).toEqual([]); expect(blocks(less, answers)).toEqual([]); } }
  });
  it('are one block from where they begin to where they end, each on a lane of its own', () => {
    const path = sceneWay(scene, none), first = scene.steps[path[0]!]!.id; let made = addEffect(scene, path, first, { kind: 'look', look: 'bars', level: 100 }).scene; made = addEffect(made, sceneWay(made, none), first, { kind: 'look', look: 'cold', level: 100 }).scene; made = addEffect(made, sceneWay(made, none), first, { kind: 'hold', on: true }).scene;
    const seen = blocks(made); expect(seen.map(({ label, row, lane }) => [label, row, lane])).toEqual([['Black bars', SCREEN_ROW, 0], ['Cold colours', SCREEN_ROW, 1], ['Stands still and safe', HELD_ROW, 0]]); for (const block of seen) { expect(block.moment).toBe(first); expect(block.to).not.toBe(first); expect([block.comes, block.goes]).toEqual([true, true]); }
  });
  it('are pulled longer and shorter, never to nothing', () => {
    const path = sceneWay(scene, none), ids = path.map(index => scene.steps[index]!.id), made = addEffect(scene, path, ids[0]!, { kind: 'look', look: 'bars', level: 100 }), now = made.scene, block = blockId(made.step, made.index), first = blocks(now)[0]!;
    expect(first.to).toBe(ids[2]); const shorter = stretchEffect(now, path, block, 'to', ids[1]!)!; expect(blocks(shorter.scene)[0]!.to).toBe(ids[1]); expect(questSceneIssues(shorter.scene)).toEqual([]); const later = stretchEffect(now, path, block, 'from', ids[1]!)!; expect(later.step).toBe(ids[1]); expect(blocks(later.scene)[0]).toMatchObject({ moment: ids[1], to: ids[2] });
    expect(stretchEffect(now, path, block, 'to', ids[0]!)).toBeNull(); expect(stretchEffect(now, path, block, 'from', ids[2]!)).toBeNull(); expect(stretchEffect(now, path, block, 'to', 'gone')).toBeNull();
  });
  it('end on every answer when their end is pulled into the way of one', () => {
    for (const answers of ways) {
      const path = sceneWay(scene, answers), ids = path.map(index => scene.steps[index]!.id), asked = ids.indexOf(question.id), made = addEffect(scene, path, ids[0]!, { kind: 'camera', to: 'tester', near: 150 }), pulled = stretchEffect(made.scene, path, blockId(made.step, made.index), 'to', ids[asked + 1]!)!;
      expect(questSceneIssues(pulled.scene)).toEqual([]); expect(blocks(pulled.scene, answers)[0]!.to).toBe(ids[asked + 1]); for (const other of ways) expect(blocks(pulled.scene, other)).toHaveLength(1); expect(questSceneIssues(removeEffect(pulled.scene, pulled.step, pulled.index))).toEqual([]); for (const other of ways) expect(blocks(removeEffect(pulled.scene, pulled.step, pulled.index), other)).toEqual([]);
    }
  });
  it('that somebody left on are named to the author in plain words', () => {
    const first = scene.steps[0]!.id; for (const [move, words] of [[{ kind: 'cover', on: true, way: 'fade', colour: 'black' }, /still covered/u], [{ kind: 'look', look: 'cold', level: 50 }, /still lies on the screen/u], [{ kind: 'camera', to: 'tester', near: 100 }, /camera is still away/u], [{ kind: 'hold', on: true }, /cannot move/u]] as const) {
      const fault = questSceneIssues({ ...scene, steps: scene.steps.map(step => step.id === first ? { ...step, does: [...step.does, move] } : step) })[0]!; expect(sceneFault(fault, scene)).toMatchObject({ words: expect.stringMatching(words) as string, step: scene.steps.at(-1)!.id });
    }
  });
  it('are shown at their best while somebody works on them', () => {
    const step = { id: 'a', ticks: 60, does: [] as QuestSceneMove[] }; expect(stillTick(step, undefined)).toBe(59); expect(stillTick(step, { kind: 'cover', on: true, way: 'wipe', colour: 'black' })).toBe(33); expect(stillTick({ ...step, does: [{ kind: 'words', body: 'A test' }] }, undefined)).toBe(30); expect(stillTick({ ...step, does: [{ kind: 'flash' }] }, undefined)).toBe(4);
  });
});
