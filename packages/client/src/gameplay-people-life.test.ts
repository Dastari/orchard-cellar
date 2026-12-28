import { describe, expect, it } from 'vitest';
import { PERSON_ACTS, PERSON_WORK, type NpcContentDefinition } from '@orchard/sim';
import { actorPose, WardrobeArt } from '@orchard/ui/wardrobe';
import { repositoryWardrobe } from '@orchard/ui/wardrobe/testing';
import { personLife } from './gameplay-people-life.js';
import { Greetings, personRemark, skyOf, type RemarkWorld } from './gameplay-people-remarks.js';

const wardrobe = await new WardrobeArt(await repositoryWardrobe()).load();
const TOOL: Partial<Record<string, string>> = { hammer: 'hammer_forge', stir: 'camp_ladle', write: 'field_book', cast: 'rod_cane', practise: 'bow_long', dig: 'pick_mattock', chop: 'hammer_forge', fork: 'pitchfork', carry: 'basket_fruit' };
const person = (act: string): NpcContentDefinition => ({ id: 'npc:test', outfit: { looks: {}, wears: { head: { piece: 'head_wool_hat' }, cloak: { piece: 'cloak_pedlar_pack' } }, holds: { piece: 'staff_root' } },
  rounds: [], work: { act, tool: { piece: TOOL[act] ?? 'staff_root' } } }) as never;
const moment = { activity: 'work', facing: 'down', moving: false, clock: 0 } as const;

describe('what people with an outfit do all day', () => {
  it('has a drawn pose, with the tool in it, for every step of every work on every side', () => {
    for (const act of PERSON_WORK) for (const facing of ['up', 'down', 'left', 'right'] as const) for (let clock = 0; clock < 160; clock++) {
      const { look, frame } = personLife(person(act), { ...moment, facing, clock }, wardrobe)!, pose = actorPose(look, frame.motion, wardrobe);
      expect(wardrobe.sheets.get('base')!.groups.has(pose.group), `${act} ${pose.group}`).toBe(true);
      if (look.held) expect(wardrobe.sheets.get(wardrobe.held[look.held.design!]!.sheet)!.groups.has(pose.group), `${act}: ${look.held.design} has no ${pose.group}`).toBe(true);
    }
  });
  it('works in a loop and stands still for no activity but standing', () => {
    for (const act of PERSON_WORK.filter(act => act !== 'carry' && act !== 'guard')) {
      const shown = new Set(Array.from({ length: 160 }, (_, clock) => { const { frame, look } = personLife(person(act), { ...moment, clock }, wardrobe)!, { group, index } = actorPose(look, frame.motion, wardrobe); return `${group}${index}`; }));
      expect(shown.size, act).toBeGreaterThan(2);
    }
  });
  it('keeps the hay fork low or in both hands, never sideways behind the head', () => {
    for (const facing of ['up', 'down', 'left', 'right'] as const) {
      const shown = new Set(Array.from({ length: 160 }, (_, clock) => { const { frame, look } = personLife(person('fork'), { ...moment, facing, clock }, wardrobe)!, { group, index } = actorPose(look, frame.motion, wardrobe); return `${group.replace(/_[a-z]+$/, '')} ${index}`; }));
      expect([...shown].sort()).toEqual(['idle_two 0', 'swing_hoe 1', 'swing_hoe 2', 'swing_hoe 3']);
    }
  });
  it('sleeps in a bedroll, sits lower, and keeps the pack on while walking', () => {
    const at = (activity: string, moving = false) => personLife(person('carry'), { ...moment, activity, moving }, wardrobe)!;
    expect(at('sleep').look.worn!.cloak!.piece).toBe('cloak_bedroll'); expect(at('sleep').look.worn!.head).toBeUndefined(); expect(at('sleep').frame.motion.task).toBe('lie');
    expect(at('sit').frame).toMatchObject({ lower: 8, motion: { task: 'sit' } }); expect(at('sit').look.held).toBeUndefined();
    expect(at('walking', true).look.worn!.cloak!.piece).toBe('cloak_pedlar_pack');
    for (const act of PERSON_ACTS) {
      expect(at(act)).not.toBeNull();
      // A name the wardrobe does not know would be left out of the picture without a word.
      for (const [slot, worn] of Object.entries(at(act).look.worn ?? {})) expect(wardrobe.pieces[worn.piece]?.slot, `${act} ${worn.piece}`).toBe(slot);
    }
  });
  it('shows somebody who lives in a house at their work, and leaves meals, seats and beds to the house', () => {
    const housed = { ...person('feed'), rounds: undefined, day: { hours: { from: 9, to: 19 } } } as unknown as NpcContentDefinition;
    const shown = new Set(Array.from({ length: 24 }, (_, clock) => JSON.stringify(personLife(housed, { ...moment, activity: 'working', clock }, wardrobe)!.frame.motion.cast))); expect(shown.size).toBeGreaterThan(2);
    for (const activity of ['sleep', 'break', 'walking', 'idle', 'home']) expect(personLife(housed, { ...moment, activity }, wardrobe), activity).toBeNull();
  });
  it('leaves the villagers their own drawings', () => { expect(personLife({ id: 'npc:bob' } as never, moment, wardrobe)).toBeNull(); });
});

describe('what they say', () => {
  const world: RemarkWorld = { authorityTick: 0n, calendarTick: 0n, season: 'spring', sky: { raining: false, cloudShadow: 0, wind: 0 }, statistics: [{ statisticKind: 'fish_caught', subjectKind: 'carp', value: 6n }, { statisticKind: 'fish_caught', subjectKind: 'pike', value: 5n }, { statisticKind: 'trees_cut_down', subjectKind: '', value: 90n }], quests: [{ questId: 'first', state: 'active' }] };
  const talker = { id: 'npc:test', remarks: [{ say: 'Fish!', statistic: { kind: 'fish_caught', atLeast: 10 } }] } as never, npc = { id: 5n, wanderDirection: 'work' };
  it('knows what the player has done and what the sky does', () => {
    expect(personRemark(talker, npc, world)).toBe('Fish!');
    expect(personRemark(talker, npc, { ...world, statistics: [] })).toBeUndefined();
    const quest = { id: 'npc:test', remarks: [{ say: 'Well done.', quest: 'quest:first' }] } as never;
    expect(personRemark(quest, npc, world)).toBeUndefined();
    expect(personRemark(quest, npc, { ...world, quests: [{ questId: 'first', state: 'turned_in' }] })).toBe('Well done.');
    expect(personRemark({ id: 'npc:bob' } as never, npc, world)).toBeUndefined();
    expect([skyOf({ raining: true, cloudShadow: 1, wind: 1 }), skyOf({ raining: false, cloudShadow: 0.9, wind: 0 }), skyOf(world.sky)]).toEqual(['rain', 'cloudy', 'clear']);
  });
  it('knows what somebody of the village is about, who tells it in a field of its own', () => {
    const smith = { id: 'npc:test', remarks: [{ say: 'Hot!', act: 'work' }, { say: 'Soup.', act: 'eat' }] } as never;
    const says = (more: object) => personRemark(smith, { id: 5n, wanderDirection: 'home', ...more }, world);
    expect([says({ residentAction: 'service' }), says({ residentAction: 'meal' }), says({ residentAction: 'service', moving: true }), says({ residentAction: 'sleep' }), says({ residentAction: '' })])
      .toEqual(['Hot!', 'Soup.', undefined, undefined, undefined]);
  });
  it('keeps the words of a greeting while the talk is open', () => {
    const greetings = new Greetings(); let said = 0; const say = () => `line ${said++}`;
    expect([greetings.line('5', say), greetings.line('5', say), greetings.line('6', say)]).toEqual(['line 0', 'line 0', 'line 1']);
    greetings.close(); expect(greetings.line('6', say)).toBe('line 2');
  });
});
