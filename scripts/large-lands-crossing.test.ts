import { runtimeHearthEncounterDefinition, newOutdoorEncounter } from '@orchard/sim';
import { placeAreas, placeContains } from '../packages/sim/src/content/place-definition.js';
import { packs } from './large-lands/shore-encounters.js';
import { houseDoors, stepRounds, type WalkingPerson } from '../packages/world/src/people-rounds.js';
import { site } from '../packages/world/src/resident-route.js';
import { residentPillow } from '../packages/client/src/gameplay-residents.js';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { selectPacket } from './release-map/northern-packet.js';
import { expect, it } from 'vitest';
import { bootstrapContentDefinitions, bootstrapContentRegistry, buildContentRegistry, roomPlanCollisionForSpace, TILE_SIZE_FIXED as T } from '@orchard/sim';
import { questOpenWords, questSeals } from '../packages/sim/src/content/quest-letters.js';
import { knockoutPlaces } from '../packages/sim/src/land-camps.js';
import { localStanding, standingRules, standingWord } from '../packages/sim/src/local-standing.js';
import { privateAreasAt } from '../packages/sim/src/private-areas.js';
import { seaCrossing } from '../packages/sim/src/sea-join.js';
import { passageEnd, passageFare, passageOf } from '../packages/sim/src/sea-passage.js';
import { areas, crossingRows, joinSeas, packet } from './large-lands/crossing.js';
import { quayContent } from './large-lands/quay-content.js';
import { QUAY } from './large-lands/north-quay.js';

const quay = quayContent(), base = bootstrapContentRegistry();
const land = { id: 'space:northern_lands', kind: 'space', schemaVersion: 1, spaceId: 1, name: quay.name, sizeTiles: quay.width,
  generator: 'land', environment: 'outdoor', ambient: 'clock', weather: true, audioBed: base.spaces.get('space:island')!.audioBed,
  seaJoin: joinSeas, knockoutPlaces: quay.knockoutPlaces };
const definitions = new Map<string, { id: string; kind: string }>();
for (const row of [...bootstrapContentDefinitions(), land, ...quay.places, ...Object.values(crossingRows).flat()]) definitions.set(row.id, row);
const { registry, report } = buildContentRegistry([...definitions.values()].map(json => ({ id: json.id, kind: json.kind, json })), {authoredIds: new Set(crossingRows.encounters.map(row=>row.id))});

it('opens only the private copy, with a continuous sea in both directions', () => {
  expect(report.errors).toEqual([]);
  expect(passageOf(base, packet.id)).toBeNull();
  const ferry = passageOf(registry, packet.id)!;
  expect(passageEnd(ferry, 0)).toMatchObject({ spaceId: 0, tileX: 449, tileY: 296 });
  expect(passageEnd(ferry, 1)).toMatchObject({ spaceId: 1, tileX: 658, tileY: 986 });
  expect([passageFare(ferry, 0), passageFare(ferry, 1)]).toEqual([30, 0]);
  const north = seaCrossing(registry, { spaceId: 0, x: 398 * T, y: 26 * T })!;
  expect(north).toEqual({ spaceId: 1, x: 670 * T, y: 1090 * T });
  expect(seaCrossing(registry, north)).toBeNull();
  expect(seaCrossing(registry, { ...north, y: 1094 * T })).toEqual({ spaceId: 0, x: 398 * T, y: 30 * T });
  for (const sea of crossingRows.seas) for (const id of ['outbound_road', 'inbound_road']) expect(sea.streams.find(row => row.id === id)?.open).toBe(true);
  expect(knockoutPlaces(registry, 0)).toEqual(knockoutPlaces(base, 0));
  expect(knockoutPlaces(registry, 1)).toEqual([{ tileX: QUAY.tileX, tileY: QUAY.tileY }]);
});

it('keeps private stores on their own shore and leaves the public pier and road open', () => {
  const at = (spaceId: number, x: number, y: number) => privateAreasAt(registry, [], { spaceId, x: (x + .5) * T, y: (y + .5) * T }).map(row => row.id);
  for (const area of areas) {
    for (const [y, left, right] of area.places[0]!.land) for (let x = left!; x <= right!; ++x) {
      expect(at(1, x, y!)).toContain(area.id);
      expect(at(0, x, y!)).not.toContain(area.id);
    }
    expect(at(1, area.out.tileX, area.out.tileY)).toEqual([]);
  }
  for (let y = 975; y <= 986; y++) expect(at(1, 658, y)).toEqual([]);
});

it('only offers sealed errands from residents on the shore', () => {
  expect(crossingRows.quests).toHaveLength(23);
  for (const { id, giver } of crossingRows.quests) {
    expect(crossingRows.npcs.find(row => row.id === giver)?.questGiver).toContain(id);
    const quest = [...registry.quests.values()].find(row => row.id === id)!;
    expect(questSeals(quest)).toHaveLength(1);
    expect(questOpenWords(quest)).toEqual([]);
    expect([...base.quests.values()].some(row => row.id === id)).toBe(false);
  }
});

it('undoes the packet independently and refuses to overwrite edits made after it', () => {
  const copy = mkdtempSync(join(tmpdir(), 'private-land-'));
  try {
    const dir = join(copy, 'packages/assets/content');
    mkdirSync(dir, { recursive: true });
    const originals = new Map<string, string>();
    const disconnected = { ...land, seaJoin: undefined };
    for (const file of [...Object.keys(crossingRows), 'spaces']) {
      const name = join(dir, file + '.json');
      const before = JSON.stringify(file === 'spaces' ? [disconnected] : file === 'places' ? quay.places : []) + '\n';
      originals.set(name, before);
      writeFileSync(name, before);
    }
    selectPacket(copy, 'apply');
    const spaces = join(dir, 'spaces.json'), next = readFileSync(spaces, 'utf8');
    expect(JSON.parse(next)[0].seaJoin).toEqual(joinSeas);
    writeFileSync(spaces, '[]');
    expect(() => selectPacket(copy, 'undo')).toThrow('Content changed');
    writeFileSync(spaces, next);
    selectPacket(copy, 'undo');
    for (const [file, before] of originals) expect(readFileSync(file, 'utf8')).toBe(before);
  } finally { rmSync(copy, { recursive: true, force: true }); }
});

it('keeps the quay’s warning local and earns trust by both errands', () => {
  const rule = standingRules(registry).find(row => row.holder === 'shore_quay')!;
  const warned = localStanding(rule, 1, undefined, { kind: 'crime', crime: 'would_not_leave', what: areas[0]!.id });
  expect(warned.score).toBe(-2);
  expect(localStanding(rule, 1, undefined, { kind: 'crime', crime: 'would_not_leave', what: 'private_area:ember_and_iron' }).score).toBe(0);
  const known = localStanding(rule, 3, warned, { kind: 'quest', id: crossingRows.quests[0]!.id });
  expect(standingWord(rule, known.score)).toBe('Known');
  const friend = localStanding(rule, 3, known, { kind: 'quest', id: crossingRows.quests[1]!.id });
  expect(standingWord(rule, friend.score)).toBe('Friend');
});

it('keeps the ten other residents and all of their work on shore, covering every hour exactly once', () => {
  expect(crossingRows.npcs).toHaveLength(13);
  const jobs = new Set(crossingRows.npcs.map((row) => row.id));
  expect(jobs.size).toBe(13);
  for (const person of crossingRows.npcs) {
    expect(base.npcs.has(person.id as `npc:${string}`)).toBe(false);
    expect(person.home.spaceId).toBe(1);
    expect(person.rounds.some((r) => r.act === 'work')).toBe(true);
    expect(person.rounds.find((r) => r.act === 'sleep')!.spaceId).toBeGreaterThan(1);
    for (let h = 0; h < 24; h++) {
      expect(person.rounds.filter(({ from, to }) => (from < to ? h >= from && h < to : h >= from || h < to))).toHaveLength(1);
    }
  }
  for (const area of areas) {
    expect(area.belongs.length).toBeGreaterThan(0);
    for (const id of area.belongs) expect(jobs.has(id)).toBe(true);
  }
  for (const q of crossingRows.quests) {
    for (const required of q.prerequisites ?? []) expect(crossingRows.quests.some((quest) => quest.id === required)).toBe(true);
  }
});

it('walks from each shore door to a separate pillow and back to the same land in the morning', () => {
  const doors = houseDoors(registry), pillows = new Set<string>();
  for (const { id } of crossingRows.npcs) {
    const npc = registry.npcs.get(id as `npc:${string}`)!;
    const rest = npc.rounds!.find(row => row.act === 'sleep')!;
    const bedroom = rest.spaceId!, room = roomPlanCollisionForSpace(registry, bedroom)!;
    const door = doors(bedroom)!;
    expect(door.enter.from).toEqual(site(1, npc.home.tileX, npc.home.tileY));
    const quarters = privateAreasAt(registry, [], door.enter.to);
    expect(quarters).toHaveLength(1);
    expect(quarters[0]!.belongs).toContain(id);
    expect(privateAreasAt(registry, [], door.exit.to)).toEqual([]);
    let walker: WalkingPerson = { ...door.enter.from, id: BigInt(npc.runtimeId), facing:'down', moving:false, wanderDirection:'stand' };
    for (const hour of [rest.from, rest.to]) {
      for (let tick=0n; tick<1500n; ++tick) {
        const next = stepRounds(npc, walker, {tick,hour,map:room,stride:42,watched:()=>true,doors});
        if (!next) break;
        walker = {...walker,...next};
        if (hour === rest.to && walker.spaceId === 1) break;
      }
      if (hour === rest.to) expect(walker).toMatchObject(door.exit.to);
      else {
        expect(walker).toMatchObject({ spaceId: bedroom, wanderDirection:'sleep',moving:false });
        const pillow = residentPillow(registry, bedroom, walker.x*16/T,walker.y*16/T);
        expect(pillow).not.toBeNull();
        pillows.add(JSON.stringify([bedroom,pillow]));
      }
    }
  }
  expect(pillows.size).toBe(13);
  for (const room of crossingRows.spaces) {
    expect(base.spaces.has(room.id as `space:${string}`)).toBe(false);
    for (const item of room.roomPlan.things) expect(registry.recipes.has(item.object.replace('object:', 'recipe:') as `recipe:${string}`),item.object).toBe(true);
  }
});

it('places each foe in its area and keeps pursuits out of sleeping and working places', () => {
  const area = placeAreas(registry);
  const number = new Set<number>();
  for (const {place,row} of packs) {
    expect(base.encounters.has(row.id as `encounter:${string}`)).toBe(false);
    expect(registry.encounters.get(row.id as `encounter:${string}`)?.spaceId).toBe(1);
    expect(number.has(row.runtimeIndex)).toBe(false);
    number.add(row.runtimeIndex);
    const projected = runtimeHearthEncounterDefinition(registry, row.runtimeId)!;
    expect(newOutdoorEncounter(row.runtimeId, 1, projected.reward, 1).generation).toBe(1n);
    expect(row.members.length).toBeLessThanOrEqual(3);
    expect(row.roles).toContain('off_road');
    for (const other of packs) if (other.place === place && other.row !== row) {
      for (const m of other.row.members) {
        expect(Math.max(Math.abs(row.tileX-m.tileX),Math.abs(row.tileY-m.tileY)),row.id).toBeGreaterThan(row.radiusTiles+2);
      }
    }
    const reach = row.radiusTiles+2;
    for (const person of crossingRows.npcs) for (const round of person.rounds) {
      if (round.spaceId !== undefined) continue;
      for (const point of round.stops)
        expect(Math.max(Math.abs(row.tileX-point.tileX),Math.abs(row.tileY-point.tileY))).toBeGreaterThan(reach+2);
    }
    for (const member of row.members) {
      expect(placeContains(area(place)!, {spaceId:1,x:(member.tileX+.5)*T,y:(member.tileY+.5)*T}),row.id).toBe(true);
      expect(Math.max(Math.abs(row.tileX-member.tileX),Math.abs(row.tileY-member.tileY))).toBeLessThanOrEqual(row.radiusTiles);
      expect(registry.enemies.get(member.enemy as `enemy:${string}`)?.retired).not.toBe(true);
    }
  }
  for (const q of registry.quests.values()) if (q.giver.startsWith('npc:shore_')) for (const stage of q.stages) for (const goal of stage.goals) {
    if (goal.kind !== 'statistic') continue;
    const members = packs.filter(p=>p.place===goal.place).flatMap(p=>p.row.members);
    expect(members.filter(m=>goal.anySubject || m.enemy==='enemy:'+goal.subjectKind).length).toBeGreaterThanOrEqual(goal.count!);
  }
});
