import { describe, expect, it } from 'vitest';
import { actorPose, outfitLook, WardrobeArt } from '@orchard/ui/wardrobe';
import { repositoryWardrobe } from '@orchard/ui/wardrobe/testing';
import { bootstrapContentRegistry } from '@orchard/sim';
import { attackMoment, fightClip, fightFrame, fightOver, FightVoices, ENTRANCE_REST_MS, ownLineFirst, personEnemyLook, SAID_MS, weaponSwing, type FightMoment } from './gameplay-people-fight.js';

const wardrobe = await new WardrobeArt(await repositoryWardrobe()).load();
const swing = { kind: 'swing_axe', frames: 6 } as const;
const calm: FightMoment = { facing: 'right', moving: false, activity: 'idle', health: 10, clock: 0, hitAge: 9, downFor: 0 };
const registry = { combatAbilities: new Map([['combat_ability:mend', { form: 'self' }], ['combat_ability:powder', { form: 'patch', clip: 'throw' }]]) } as never;
const holding = (design: string) => outfitLook({ looks: {}, holds: { piece: design } } as never);

describe('how fighting people move', () => {
  it('swings each weapon with the blow it is drawn for', () => {
    expect(weaponSwing(holding('sabre'), wardrobe)).toEqual({ kind: 'swing_sword', frames: 4 });
    expect(weaponSwing(holding('hunting_spear'), wardrobe).kind).toBe('swing_axe');
    expect(weaponSwing(holding('signpost'), wardrobe).kind).toBe('swing_pickaxe');
  });
  it('gives everybody who wears clothes a face beside their Health, and beasts the picture they have', () => {
    const content = bootstrapContentRegistry(), dressed = [...content.enemies.values()].filter(({ outfit }) => outfit !== undefined); expect(dressed.length).toBeGreaterThan(9);
    for (const { runtimeKind, outfit } of dressed) expect(personEnemyLook(content, runtimeKind)?.figure, runtimeKind).toBe(outfitLook(outfit!));
    expect(personEnemyLook(content, 'river_giant')).toBeUndefined(); expect(personEnemyLook(content, undefined)).toBeUndefined();
  });
  it('gathers in the warning, strikes in the blow and stands low after it', () => {
    const at = (phase: 'tell' | 'act' | 'end', progress: number) => fightFrame({ ...calm, attack: { clip: 'blow', phase, progress } }, swing)!;
    expect(at('tell', 0.5).motion.action).toEqual({ kind: 'swing_axe', frame: 0 });
    expect(at('act', 0).motion.action!.frame).toBe(1);
    expect(at('act', 0.99).motion.action!.frame).toBe(3);
    expect(at('act', 0.99).right).toBeGreaterThan(0);
    expect(at('end', 0.9)).toMatchObject({ right: 0, motion: { low: true } });
  });
  it('has a drawn pose for every moment of every movement, on all sides', () => {
    for (const facing of ['up', 'down', 'left', 'right', 'upLeft', 'downRight'] as const) for (const design of ['sabre', 'hunting_spear', 'signpost', 'wreck_anchor', 'bow_short', 'crossbow_light', 'sling'])
      for (const clip of ['blow', 'rush', 'shoot', 'throw', 'call', 'guard'] as const) for (const phase of ['tell', 'act', 'end'] as const) for (const progress of [0, 0.3, 0.6, 1]) {
        if (clip === 'shoot' && !/bow/.test(design)) continue;
        const look = holding(design), frame = fightFrame({ ...calm, facing, attack: { clip, phase, progress } }, weaponSwing(look, wardrobe))!, pose = actorPose(look, frame.motion, wardrobe);
        expect(wardrobe.sheets.get('base')!.groups.has(pose.group), `${design} ${clip} ${phase} ${pose.group}`).toBe(true);
      }
  });
  it('holds the weapon ready only when somebody was noticed', () => {
    expect(fightFrame(calm, swing)!.motion.hold).toBe('rest');
    expect(fightFrame({ ...calm, activity: 'strolling', moving: true }, swing)!.motion.hold).toBe('rest');
    expect(fightFrame({ ...calm, activity: 'alert', moving: true }, swing)!.motion.hold).toBe('ready');
  });
  it('gives up with empty hands, turns round, runs and is gone', () => {
    const at = (downFor: number) => fightFrame({ ...calm, health: 0, activity: 'gives_up', downFor }, swing);
    expect(at(1)).toMatchObject({ disarmed: true, motion: { cast: { gesture: 'call' } } });
    expect(at(2)).toMatchObject({ disarmed: true, motion: { facing: 'left', moving: true } });
    expect(at(3)!.right).toBeLessThan(at(2)!.right);
    expect(at(4.1)).toBeNull();
    expect(fightOver({ health: 0, wanderDirection: 'gives_up' }, 4.1)).toBe(true);
    expect(fightOver({ health: 0, wanderDirection: 'defeated' }, 4.1)).toBe(false);
    expect(fightOver({ health: 1, wanderDirection: 'alert' }, 99)).toBe(false);
  });
  it('reads the moment of an attack from its row', () => {
    const row = { startedTick: 100n, tellTicks: 10, activeTicks: 4, recoveryTicks: 6, pattern: 'bolt' };
    expect(attackMoment(row, 105, registry, true)).toEqual({ clip: 'shoot', phase: 'tell', progress: 0.5 });
    expect(attackMoment(row, 112, registry, false)).toEqual({ clip: 'throw', phase: 'act', progress: 0.5 });
    expect(attackMoment(row, 120, registry, true)).toBeUndefined();
    expect(attackMoment({ ...row, ability: 'mend' }, 105, registry, true)!.clip).toBe('call');
    expect(attackMoment({ ...row, ability: 'powder' }, 105, registry, true)!.clip).toBe('throw');
    expect(fightClip('charge', undefined, false)).toBe('rush');
  });
});

it('speaks once when it comes and once when it gives up', () => {
  const voices = new FightVoices(), who = (wanderDirection: string, health = 5) => [{ id: 1n, health, wanderDirection, voice: { entrance: 'Halt.', givesUp: 'Enough.' } }];
  expect(voices.observe(who('idle'), 0).size).toBe(0);
  expect(voices.observe(who('alert'), 10).get(1n)).toBe('Halt.');
  expect(voices.observe(who('tell'), 10 + SAID_MS).size).toBe(0);
  expect(voices.observe(who('gives_up', 0), 20 + SAID_MS).get(1n)).toBe('Enough.');
  expect(voices.observe(who('idle'), 30 + SAID_MS).size).toBe(0);
  expect(voices.observe(who('alert'), 10 + ENTRANCE_REST_MS).get(1n)).toBe('Halt.');
});

it('lets one speak for the whole camp, and everybody who gives up for themselves', () => {
  const voices = new FightVoices(), camp = (awake: number, health = 5) => [1n, 2n, 3n, 4n].map((id, index) => ({ id, health, wanderDirection: health === 0 ? 'gives_up' : index < awake ? 'alert' : 'idle', voice: { entrance: `Halt ${id}.`, givesUp: `Enough ${id}.` } }));
  const heard = (awake: number, now: number, health?: number) => [...voices.observe(camp(awake, health), now).values()];
  expect([heard(0, 0), heard(3, 100), heard(3, 100 + SAID_MS)]).toEqual([[], ['Halt 1.'], []]);
  // Whoever comes later is heard again, and who kept silent does not make up for it.
  expect(heard(4, 100 + ENTRANCE_REST_MS)).toEqual(['Halt 4.']);
  expect(heard(4, 200 + ENTRANCE_REST_MS, 0)).toHaveLength(4);
});

it('leaves one bubble over a head: their own line goes before the call of a watcher', () => {
  const bubbles = [{ id: 'watch-call:7' }, { id: 'watch-call:8' }, { id: 'aside:7' }];
  ownLineFirst(bubbles, [7n, 9n]);
  expect(bubbles.map(({ id }) => id)).toEqual(['watch-call:8', 'aside:7']);
});
