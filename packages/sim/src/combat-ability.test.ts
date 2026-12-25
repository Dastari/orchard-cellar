import { describe, expect, it } from 'vitest';
import { abilityAreas, abilityAreasAt, abilityBodyAt, abilityLines, abilityPlaces, abilityUsable, chooseAbility, commitAbility, nextPhase, shapeHolds, warningFill, type AbilitySituation } from './combat-ability.js';
import { parseCombatAbilityFields } from './content/combat-ability-definition.js';
import { TILE_SIZE_FIXED as T } from './state.js';

const row = (fields: object) => parseCombatAbilityFields({ name: 'Test', reachTiles: 4, windUpTicks: 12, activeTicks: 4, recoveryTicks: 10, cooldownTicks: 60, ...fields });
const at = (x: number, y: number) => ({ x: x * T, y: y * T });
const cast = (ability: ReturnType<typeof row>, target = at(2, 0)) => commitAbility(ability, 7n, 100n, at(0, 0), target);
const hits = (ability: ReturnType<typeof row>, tick: bigint, where: { x: number; y: number }, target = at(2, 0)) =>
  abilityAreasAt(ability, cast(ability, target), tick).some(shape => shapeHolds(shape, where));
const calm: AbilitySituation = { awayTiles: 2, healthPermille: 1000, adds: 0, playersWithin: () => 1, friendHealthWithin: () => 1000 };

describe('the shapes of an ability', () => {
  it('an arc strikes in front, only while it lasts', () => {
    const arc = row({ form: 'arc', degrees: 90 });
    expect(hits(arc, 111n, at(3, 0))).toBe(false);
    expect(hits(arc, 112n, at(3, 0))).toBe(true);
    expect(hits(arc, 115n, at(3, 0))).toBe(true);
    expect(hits(arc, 116n, at(3, 0))).toBe(false);
    expect(hits(arc, 112n, at(-1, 0))).toBe(false);
    expect(hits(arc, 112n, at(1, 1.2))).toBe(false);
    expect(hits(arc, 112n, at(4.1, 0))).toBe(false);
  });
  it('an arc that looks to the left holds the far side of the half turn', () => {
    const arc = row({ form: 'arc', degrees: 90 });
    expect(hits(arc, 112n, at(-2, 0.3), at(-2, -0.3))).toBe(true);
  });
  it('a cone grows outwards', () => {
    const cone = row({ form: 'cone', degrees: 60 });
    expect(hits(cone, 112n, at(3, 0))).toBe(false);
    expect(hits(cone, 115n, at(3, 0))).toBe(true);
  });
  it('a ring leaves its middle safe', () => {
    const ring = row({ form: 'ring', innerTiles: 1.5 });
    expect(hits(ring, 112n, at(1, 0))).toBe(false);
    expect(hits(ring, 112n, at(0, -3))).toBe(true);
  });
  it('a charge stops at its target, or runs on beyond it, and harms only where it is', () => {
    const charge = row({ form: 'charge', widthTiles: 1 }), beyond = row({ form: 'charge', widthTiles: 1, beyond: true });
    expect(cast(charge).targetX).toBe(2 * T);
    expect(cast(beyond).targetX).toBe(4 * T);
    expect(hits(beyond, 112n, at(3.5, 0))).toBe(false);
    expect(hits(beyond, 115n, at(3.5, 0))).toBe(true);
    expect(hits(beyond, 115n, at(3.5, 0.6))).toBe(false);
    expect(abilityBodyAt(beyond, cast(beyond), 111n)).toBeNull();
    expect(abilityBodyAt(beyond, cast(beyond), 115n)).toEqual(at(4, 0));
  });
  it('a leap harms only where and when it lands', () => {
    const leap = row({ form: 'leap', widthTiles: 1 });
    expect(hits(leap, 114n, at(2, 0))).toBe(false);
    expect(hits(leap, 115n, at(2, 0.9))).toBe(true);
  });
  it('a volley is a fan about its aim', () => {
    const lines = abilityLines(row({ form: 'volley', widthTiles: 0.5, degrees: 60, count: 3 }), cast(row({ form: 'volley', widthTiles: 0.5, degrees: 60, count: 3 })));
    expect(lines).toHaveLength(3);
    expect(lines[1]!.to).toEqual(at(4, 0));
    expect(lines[0]!.to.y).toBe(-lines[2]!.to.y);
  });
  it('several places strike one after another, at the same places for everybody', () => {
    const lob = row({ form: 'lob', widthTiles: 1, count: 3, spreadTiles: 3, everyTicks: 5, activeTicks: 11 });
    const places = abilityPlaces(lob, cast(lob));
    expect(abilityPlaces(lob, cast(lob))).toEqual(places);
    expect(places[0]).toEqual(at(2, 0));
    expect(abilityAreas(lob, cast(lob)).map(area => area.from)).toEqual([12, 17, 22]);
    expect(hits(lob, 117n, places[1]!)).toBe(true);
    expect(places.every(place => Math.hypot(place.x - 2 * T, place.y) <= 3 * T + 1)).toBe(true);
  });
  it('never strikes a place its warning did not show, for any form', () => {
    for (const ability of [row({ form: 'arc', degrees: 120 }), row({ form: 'cone', degrees: 50 }), row({ form: 'charge', widthTiles: 1.2, beyond: true }), row({ form: 'leap', widthTiles: 1.5 }),
      row({ form: 'shot', widthTiles: 0.6 }), row({ form: 'volley', widthTiles: 0.5, degrees: 80, count: 5 }), row({ form: 'line', widthTiles: 1 }), row({ form: 'ring', innerTiles: 1 }),
      row({ form: 'lob', widthTiles: 1, count: 2, everyTicks: 3 })]) {
      const frozen = cast(ability, at(1.7, 1.1)), warned = abilityAreas(ability, frozen);
      let struck = 0;
      for (let tick = 100n; tick < 130n; tick++) for (let x = -6; x <= 6; x += 0.5) for (let y = -6; y <= 6; y += 0.5) {
        if (!abilityAreasAt(ability, frozen, tick).some(shape => shapeHolds(shape, at(x, y)))) continue;
        struck++;
        // One fixed unit of slack: points along a band are whole numbers.
        expect(warned.some(({ shape }) => shapeHolds(shape.kind === 'band' ? { ...shape, half: shape.half + 1 } : shape, at(x, y))), `${ability.form} ${x},${y}`).toBe(true);
      }
      expect(struck, ability.form).toBeGreaterThan(0);
    }
  });
  it('is full 150 ms before the blow, so that a late picture is still in time', () => {
    const ring = row({ form: 'ring' }), [area] = abilityAreas(ring, cast(ring));
    expect(warningFill(area!, cast(ring), 100n)).toBe(0);
    expect(warningFill(area!, cast(ring), 108n)).toBeLessThan(1);
    expect(warningFill(area!, cast(ring), 109n)).toBe(1);
    expect(hits(ring, 111n, at(1, 0))).toBe(false);
  });
});

describe('what an enemy chooses', () => {
  it('asks for every condition', () => {
    const use = (fields: object) => row({ form: 'arc', degrees: 90, use: fields });
    expect(abilityUsable(use({}), { ...calm, awayTiles: 4.1 })).toBe(false);
    expect(abilityUsable(use({ minTiles: 3 }), calm)).toBe(false);
    expect(abilityUsable(use({ healthBelowPermille: 500 }), calm)).toBe(false);
    expect(abilityUsable(use({ healthBelowPermille: 500 }), { ...calm, healthPermille: 499 })).toBe(true);
    expect(abilityUsable(use({ healthAbovePermille: 500 }), { ...calm, healthPermille: 499 })).toBe(false);
    expect(abilityUsable(use({ playersWithin: 2 }), calm)).toBe(false);
    expect(abilityUsable(use({ friendHurtBelowPermille: 600 }), calm)).toBe(false);
    expect(abilityUsable(use({ friendHurtBelowPermille: 600 }), { ...calm, friendHealthWithin: () => 300 })).toBe(true);
  });
  it('never calls more helpers than its most', () => {
    const call = row({ form: 'self', summon: { enemy: 'enemy:ember_slime', count: 2, radiusTiles: 3, maximum: 2 } });
    expect(abilityUsable(call, { ...calm, adds: 1 })).toBe(true);
    expect(abilityUsable(call, { ...calm, adds: 2 })).toBe(false);
  });
  it('chooses by weight among those that fit, or nothing', () => {
    const often = row({ form: 'arc', degrees: 90, use: { weight: 300 } }), seldom = row({ form: 'ring', use: { weight: 100 } }), far = row({ form: 'ring', use: { minTiles: 3 } });
    const all = [often, far, seldom];
    expect(chooseAbility(all, calm, below => { expect(below).toBe(400); return 299; })).toBe(often);
    expect(chooseAbility(all, calm, () => 300)).toBe(seldom);
    expect(chooseAbility([far], calm, () => 0)).toBeNull();
  });
});

describe('phases', () => {
  const phases = [{ name: 'One', abilities: [] }, { name: 'Two', enter: { healthBelowPermille: 600 }, abilities: [] },
    { name: 'Three', enter: { addsBelow: 1 }, abilities: [] }, { name: 'Four', enter: { afterTicks: 200 }, abilities: [] }];
  const now = { healthPermille: 1000, ticksInPhase: 0, adds: 0, calledAdds: false };
  it('begin by Health, by fallen helpers and by time, one at a time', () => {
    expect(nextPhase(phases, 0, { ...now, healthPermille: 600 })).toBe(0);
    expect(nextPhase(phases, 0, { ...now, healthPermille: 100, ticksInPhase: 999 })).toBe(1);
    expect(nextPhase(phases, 1, now)).toBe(1);
    expect(nextPhase(phases, 1, { ...now, calledAdds: true, adds: 1 })).toBe(1);
    expect(nextPhase(phases, 1, { ...now, calledAdds: true })).toBe(2);
    expect(nextPhase(phases, 2, { ...now, ticksInPhase: 200 })).toBe(3);
    expect(nextPhase(phases, 3, { ...now, ticksInPhase: 9999 })).toBe(3);
  });
  it('do not begin for one that has fallen', () => expect(nextPhase(phases, 0, { ...now, healthPermille: 0 })).toBe(0));
});
