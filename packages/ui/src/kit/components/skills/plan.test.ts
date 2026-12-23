import { SKILL_NODE_DEFINITIONS as nodes } from '@orchard/sim';
import { skillExperienceForLevel } from '@orchard/sim/skill-trees';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SkillTreeModel } from '../../../skill-tree-ui.js';
import { SKILL_ANSWER_MS, SkillLearner } from './plan.js';
import { nextSkillStep, readSkillTrack, skillStatus, skillsToLearn, validSkillPlan, type SkillPlan } from './state.js';

const costs = new Map(nodes.map(node => [node.id, node.pointCost]));
function player(level: number, ranks: Readonly<Record<string, number>>, track = 'combat'): SkillTreeModel {
  const mine = Object.entries(ranks);
  return { nodes, balanceBronze: 0n, ranks: mine.map(([nodeId, rank]) => ({ nodeId, rank })), tracks: ['combat', 'magic', 'farming', 'explorer'].map(entry => ({ track: entry as 'combat', bonusPoints: 0, respecCount: 0,
    experience: skillExperienceForLevel(entry === track ? level : 0), spentPoints: entry === track ? mine.reduce((sum, [id, rank]) => sum + rank * costs.get(id)!, 0) : 0 })) };
}
const plan = (...steps: readonly (readonly [string, number])[]): SkillPlan => steps.map(([id, rank]) => ({ id, rank }));

describe('the state of the skills', () => {
  it('says what can be learnt, what waits for a level and what for another skill', () => {
    const state = readSkillTrack(player(9, { archery_basics: 3, critical_eye: 1 }), 'combat');
    expect([state.level, state.points, state.left, state.spent]).toEqual([9, 5, 5, 4]);
    const of = (id: string) => state.skills.get(id)!;
    expect([of('combat_root').state, of('archery_basics').state, of('steady_draw').state, of('multishot').state, of('piercing_shot').state, of('quick_recovery').state]).toEqual(['full', 'owned', 'open', 'level', 'before', 'before']);
    expect(of('piercing_shot').needs?.id).toBe('steady_draw'); expect(of('steady_draw').fits).toBe(true); expect(of('piercing_shot').fits).toBe(false);
    expect(skillStatus(state, of('multishot'))).toMatchObject({ title: 'Opens at level 10', text: 'You are level 9, 1 level to go.' });
    expect(skillStatus(state, of('piercing_shot'))).toMatchObject({ title: 'First learn Steady Draw', action: { kind: 'show' } });
    expect(skillsToLearn(state).map(skill => skill.id).slice(0, 2)).toEqual(['critical_eye', 'archery_basics']);
  });
  it('lets a planned skill open the next one, and counts the points that are left', () => {
    const model = player(9, { archery_basics: 3, critical_eye: 1 }), steps = plan(['steady_draw', 1]);
    expect(nextSkillStep(model, 'combat', [], 'piercing_shot')).toBeNull(); expect(nextSkillStep(model, 'combat', steps, 'piercing_shot')).toEqual({ id: 'piercing_shot', rank: 1 });
    const state = readSkillTrack(model, 'combat', [...steps, { id: 'piercing_shot', rank: 1 }]);
    expect([state.used, state.left]).toEqual([4, 1]); expect(state.skills.get('piercing_shot')).toMatchObject({ planned: 1, state: 'open', fits: false }); expect(skillStatus(state, state.skills.get('piercing_shot')!).title).toBe('This skill is planned');
  });
  it('keeps the skill under the finger in place while points are added to it', () => {
    const model = player(10, {}, 'magic'), top = skillsToLearn(readSkillTrack(model, 'magic'))[0]!;
    for (let rank = 1; rank < top.max; rank += 1) {
      const steps = Array.from({ length: rank }, (_, index) => ({ id: top.id, rank: index + 1 })), list = skillsToLearn(readSkillTrack(model, 'magic', steps));
      expect(list[0]!.id).toBe(top.id); expect(list.some(skill => skill.planOpens)).toBe(true);
    }
  });
  it('drops from a plan what is owned already and what depended on a step that fell away', () => {
    const steps = plan(['steady_draw', 1], ['steady_draw', 2], ['piercing_shot', 1]);
    expect(validSkillPlan(player(12, { archery_basics: 3 }), 'combat', steps)).toBe(steps);
    expect(validSkillPlan(player(12, { archery_basics: 3, steady_draw: 1 }), 'combat', steps)).toEqual(plan(['steady_draw', 2], ['piercing_shot', 1]));
    expect(validSkillPlan(player(12, {}), 'combat', steps)).toEqual([]);
  });
});

describe('learning a plan', () => {
  beforeEach(() => { vi.useFakeTimers(); }); afterEach(() => { vi.useRealTimers(); });
  function table() {
    const calls: { readonly id: string; readonly yes: () => void; readonly no: () => void }[] = [], changed = vi.fn();
    const learner = new SkillLearner({ changed, purchase: id => new Promise<void>((resolve, reject) => { calls.push({ id, yes: resolve, no: () => reject(new Error('skill_points_required')) }); }) });
    return { calls, changed, learner, settle: () => vi.advanceTimersByTimeAsync(0) };
  }
  const steps = plan(['steady_draw', 1], ['steady_draw', 2], ['critical_eye', 1]);
  it('asks for one rank at a time and only after the one before it has arrived', async () => {
    const { calls, learner, settle } = table(), start = player(9, { archery_basics: 1 }); learner.see(start);
    expect(learner.start('combat', steps, start)).toBe(true); expect(learner.start('combat', steps, start)).toBe(false);
    expect(calls.map(call => call.id)).toEqual(['steady_draw']); calls[0]!.yes(); await settle(); expect(calls).toHaveLength(1);
    learner.see(player(9, { archery_basics: 1, steady_draw: 1 })); expect(calls.map(call => call.id)).toEqual(['steady_draw', 'steady_draw']);
    // The rank can also arrive before the answer to its own request.
    learner.see(player(9, { archery_basics: 1, steady_draw: 2 })); expect(calls).toHaveLength(2); calls[1]!.yes(); await settle(); expect(calls[2]!.id).toBe('critical_eye');
    calls[2]!.yes(); await settle(); learner.see(player(9, { archery_basics: 1, steady_draw: 2, critical_eye: 1 }));
    expect(learner.busy).toBe(false); expect(learner.result).toEqual({ learned: 3, refused: null, silent: false }); expect(learner.waiting).toEqual([]);
  });
  it('sends nothing more after a refusal and hands the rest back', async () => {
    const { calls, changed, learner, settle } = table(), start = player(9, { archery_basics: 1 }); learner.see(start); learner.start('combat', steps, start);
    calls[0]!.yes(); await settle(); learner.see(player(9, { archery_basics: 1, steady_draw: 1 })); calls[1]!.no(); await settle();
    expect(calls).toHaveLength(2); expect(learner.busy).toBe(false); expect(changed).toHaveBeenCalled();
    expect(learner.result).toMatchObject({ learned: 1, refused: { id: 'steady_draw', rank: 2 }, silent: false }); expect(learner.waiting).toEqual(steps.slice(1));
  });
  it('stops when an answered rank never arrives, and never asks for a rank twice when it arrives late', async () => {
    const { calls, learner, settle } = table(), start = player(9, { archery_basics: 1 }); learner.see(start); learner.start('combat', steps, start); calls[0]!.yes(); await settle();
    await vi.advanceTimersByTimeAsync(SKILL_ANSWER_MS); expect(learner.result).toMatchObject({ learned: 0, silent: true }); expect(calls).toHaveLength(1);
    const late = player(9, { archery_basics: 1, steady_draw: 1 }); learner.see(late);
    learner.start('combat', learner.waiting, late); expect(calls).toHaveLength(2); expect(validSkillPlan(late, 'combat', steps)).toEqual(steps.slice(1));
  });
  it('stops when the world changes so that the next step is no longer possible', async () => {
    const { calls, learner, settle } = table(), start = player(9, { archery_basics: 1 }); learner.see(start); learner.start('combat', steps, start); calls[0]!.yes(); await settle();
    const poorer = player(3, { archery_basics: 1, steady_draw: 1 }); learner.see({ ...poorer, tracks: poorer.tracks.map(track => ({ ...track, spentPoints: 3 })) });
    expect(calls).toHaveLength(1); expect(learner.busy).toBe(false); expect(learner.result?.refused).toMatchObject({ id: 'steady_draw', rank: 2 });
  });
});
