import { readdirSync, readFileSync } from 'node:fs';
import { bootstrapContentRegistry, childrenOf, hearthInteriorCollision, personStopAt, positionCollides, type CollisionMap } from '@orchard/sim';
import { describe, expect, it } from 'vitest';
import { houseDoors, stepRounds, unwatchedPlace, type RoundsMoment, type WalkingPerson } from './people-rounds.js';
import { route, same, site, type Site } from './resident-route.js';
import { residentRoster, residentStride } from './residents.js';
import { villageHousing } from '../../sim/src/living/harbour.js';

const registry = bootstrapContentRegistry(), children = [...childrenOf(registry).values()], doors = houseDoors(registry);
const meadow = (): CollisionMap => ({ width: 620, height: 620, blocked: new Uint8Array(620 * 620), obstacles: [] }) as never, open = meadow(), STRIDE = residentStride(registry);
const map = (spaceId: number) => spaceId === 0 ? open : hearthInteriorCollision(registry, spaceId)!;
const standing = (id: string, { spaceId, x, y }: Site): WalkingPerson => ({ id: BigInt(id), spaceId, x, y, facing: 'down', moving: false, wanderDirection: 'stand' });

describe.each(children.map(child => [child.displayName, child] as const))('%s', (_, child) => {
  const home = site(child.home.spaceId, child.home.tileX, child.home.tileY), bed = child.day!.bed!, asleep = site(bed.spaceId, bed.tileX, bed.tileY + 1), pair = doors(child.home.spaceId)!;
  const moment = (tick: bigint, hour: number, person: Site, more: Partial<RoundsMoment> = {}): RoundsMoment => ({ tick, hour, map: map(person.spaceId), stride: STRIDE, watched: () => true, doors, ...more });
  it('has a place at home that is free, with a way to the door and back', () => {
    expect(positionCollides(home, map(home.spaceId))).toBe(false);
    expect(route(map(home.spaceId), home, pair.exit.from).length).toBeGreaterThan(0); expect(route(map(home.spaceId), pair.enter.to, home).length).toBeGreaterThan(0);
  });
  it('has a bed of their own at home, with a way to it', () => {
    const { others, interiors } = villageHousing(registry), mine = others.find(({ actor }) => actor.id === child.id)!, by = { tileX: bed.tileX, tileY: bed.tileY };
    expect(mine.bed).toMatchObject(by); expect(interiors.find(({ spaceId }) => spaceId === bed.spaceId)!.furniture.filter(({ kind, tileX, tileY }) => kind.endsWith('_bed') && tileX === by.tileX && tileY === by.tileY)).toHaveLength(1);
    expect(bed.spaceId).toBe(child.home.spaceId); expect(positionCollides(asleep, map(asleep.spaceId))).toBe(false);
    for (const from of [home, pair.enter.to]) expect(route(map(asleep.spaceId), from, asleep).length).toBeGreaterThan(0); expect(route(map(asleep.spaceId), asleep, home).length).toBeGreaterThan(0);
  });
  it('comes out of the door after three, and goes home by it at eight', () => {
    const outside = personStopAt(child, BigInt(child.runtimeId), 0n, 16)!; expect(outside.spaceId).toBe(0);
    let person = standing(child.runtimeId, home), ticks = 0n, through = 0;
    const walk = (hour: number, goal: Site) => {
      for (; ticks < 40_000n && !(person.spaceId === goal.spaceId && same(person, goal)); ticks += 1n) {
        // One stop for the whole walk, however long it is.
        const next = stepRounds({ ...child, rounds: [{ ...child.rounds![0]!, stops: [outside.stop] }] }, person, moment(ticks, hour, person)); if (next === null) continue;
        if (next.spaceId !== person.spaceId) { through += 1; expect(next).toMatchObject(person.spaceId === 0 ? pair.enter.to : pair.exit.to); }
        person = { ...person, ...next };
      }
      expect(person).toMatchObject(goal);
    };
    walk(16, site(0, outside.stop.tileX, outside.stop.tileY)); expect(through).toBe(1); walk(20, home); expect(through).toBe(2);
  });
  it('stays while somebody speaks to them, and goes home when the talk is over', () => {
    // The one place that moves them leaves whoever is in a talk where they stand.
    const index = readFileSync(new URL('./index.ts', import.meta.url), 'utf8'), held = index.lastIndexOf('active_dialogue.by_npc.filter(npc.id)', index.indexOf('stepRounds(walker'));
    expect(held).toBeGreaterThan(0); expect(index.slice(held, index.indexOf('stepRounds(walker'))).toContain('continue;');
    const { stop } = personStopAt(child, BigInt(child.runtimeId), 0n, 16)!, spoken = { ...standing(child.runtimeId, site(0, stop.tileX, stop.tileY)), wanderDirection: 'idle' };
    expect(stepRounds(child, spoken, moment(0n, 21, spoken))).toMatchObject({ moving: true });
  });
  it('is simply asleep at home when nobody looks, and comes out of the door when somebody does', () => {
    const { stop } = personStopAt(child, BigInt(child.runtimeId), 0n, 16)!, far = standing(child.runtimeId, site(0, stop.tileX, stop.tileY));
    expect(unwatchedPlace(child, far, moment(0n, 23, far, { watched: () => false }))).toMatchObject({ ...asleep, wanderDirection: 'sleep' });
    expect(unwatchedPlace(child, standing(child.runtimeId, home), moment(0n, 16, home))).toMatchObject({ ...pair.exit.to, moving: false });
  });
  it('never stands or lies where somebody else has their place', () => {
    const places = new Set([...registry.npcs.values()].filter(npc => npc.child !== true).map(({ home }) => `${home.spaceId} ${home.tileX},${home.tileY}`));
    for (const { spaceId, tileX, tileY } of [child.home, ...child.rounds!.flatMap(({ stops }) => stops.map(({ tileX, tileY }) => ({ spaceId: 0, tileX, tileY })))]) expect(places.has(`${spaceId} ${tileX},${tileY}`), `${child.id} ${tileX},${tileY}`).toBe(false);
  });
  it('has no wages, meals or errands', () => { expect(residentRoster(registry).some(({ definition }) => definition === child.id)).toBe(false); });
});

describe('the one rule', () => {
  const folder = new URL('./', import.meta.url), files = readdirSync(folder).filter(file => file.endsWith('.ts') && !file.includes('.test.') && !file.includes('.fixture.'));
  const read = (file: string) => readFileSync(new URL(file, folder), 'utf8');
  it('nobody is written past the guard that keeps children whole', () => {
    // Help for animals and the serpent write their own rows, and neither of them is ever a child.
    expect(files.filter(file => /world_npc\.id\.update\(/u.test(read(file))).sort()).toEqual(['index.ts', 'sea-serpent.ts', 'spell-help.ts']);
    const index = read('index.ts'); expect(index.match(/world_npc\.id\.update\(/gu)).toHaveLength(1);
    expect(index).toMatch(/const row = keptWhole\(contentRegistry\(ctx\), asked\);(?:(?!\n\}|\.world_npc\.)[\s\S])*\n {2}ctx\.db\.world_npc\.id\.update\(row\);/u);
  });
  it('no swing, no fire and no spikes ask for a child', () => {
    const index = read('index.ts'), hazards = index.slice(index.indexOf('function stepTraversalHazards('));
    expect(hazards.slice(0, 5_000)).toContain('if (isChild(registry, snapshot)) continue;'); expect(index).toMatch(/!isChild\(registry, npc\)\) include\('npc', npc\.id, npc\);/u);
  });
  it('no child is an enemy, and no enemy, camp or animal of the content is a child', () => {
    const kinds = new Set(children.flatMap(({ runtimeKind, id }) => [runtimeKind, id.slice('npc:'.length)]));
    for (const enemy of registry.enemies.values()) expect(kinds.has(enemy.id.slice('enemy:'.length)), enemy.id).toBe(false);
    for (const creature of registry.creatures.values()) expect(kinds.has(creature.species), creature.id).toBe(false);
  });
});
