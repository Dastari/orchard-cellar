import { describe, expect, it } from 'vitest';
import { bootstrapContentRegistry } from '../content/bootstrap-registry.js';
import { innFixture, overnightRoute } from './towns.js';
import { rehearseOvernight, type OvernightCommand } from './overnight.js';

const registry = bootstrapContentRegistry();
const plan = innFixture(registry);
const town = plan.towns[0]!;
const [nell, mara] = town.residents.map(r => overnightRoute(registry, plan, town.id, r.runtimeId));
const { runtimeId, sleepTick, wakeTick, inbound, outbound, enter, exit } = nell!;
const start = sleepTick - 60;
const claims = [nell!, mara!].map(({ runtimeId, bed }) =>
  ({ kind: 'check-in', runtimeId, bed, tick: start, generation: 0 } as const));
const run = (tick: number, commands: readonly OvernightCommand[] = claims) =>
  rehearseOvernight(registry, plan, commands, tick);
const command = (kind: 'block' | 'interrupt' | 'resume', tick: number, generation: number) =>
  ({ kind, tick, generation, runtimeId } as const);

describe('offline inn clock', () => {
  it('reserves distinct beds, moves through both portals and releases at dawn without changing NPCs', () => {
    const before = structuredClone(registry.npcs);
    expect(run(start).occupancy).toHaveLength(2);
    expect(run(start).residents[0]).toMatchObject({ phase: 'reserved',
      position: { tileX: enter.fromTileX, tileY: enter.fromTileY } });
    for (const i of [0, 1, inbound.length - 1]) {
      expect(run(start + i + 1).residents[0]!.position).toEqual({
        ...inbound[i], spaceId: registry.spaces.get(enter.toSpace)!.spaceId });
    }
    expect(run(sleepTick - 1).residents.map(r => r.phase)).toEqual(['resting', 'resting']);
    expect(run(sleepTick).occupancy.map(r => r.sleeping)).toEqual([true, true]);
    expect(run(wakeTick).occupancy).toEqual([]);
    expect(run(wakeTick).residents[0]).toMatchObject({ phase: 'outbound', position: outbound[0] });
    expect(run(wakeTick + outbound.length - 1).residents[0]!.position).toMatchObject(outbound.at(-1)!);
    const end = run(wakeTick * 1000);
    for (const p of end.residents) expect(p).toMatchObject({ phase: 'returned',
      sleptTicks: wakeTick - sleepTick, position: { spaceId: registry.spaces.get(exit.toSpace)!.spaceId,
        tileX: exit.toTileX, tileY: exit.toTileY } });
    expect(registry.npcs).toEqual(before);
  });

  it('keeps assignments exclusive regardless of claim order and rejects duplicate and future generations', () => {
    const steal = { ...claims[1]!, bed: nell!.bed };
    const snapshot = run(start, [steal, claims[0]!, steal, claims[1]!, claims[0]!,
      { ...claims[0]!, generation: 2 }]);
    expect(snapshot.results.map(r => r.reason)).toEqual([
      'wrong-bed', null, 'bed-taken', null, 'stale-generation', 'stale-generation']);
    expect(snapshot.occupancy).toEqual(run(start, [...claims].reverse()).occupancy);
    expect(() => run(start, [claims[0]!, { ...claims[1]!, tick: start - 1 }])).toThrow('Out-of-order');
  });

  it('replays a saved interrupted return, ignores stale resumes and never reclaims a released bed', () => {
    const pause = wakeTick + 3;
    const commands = [...claims, command('interrupt', pause, 1)];
    const saved = JSON.parse(JSON.stringify(run(pause + 80, commands).save));
    const stopped = rehearseOvernight(registry, plan, [], saved.tick, saved);
    expect(stopped.residents[0]).toMatchObject({ paused: 'interrupted', position: outbound[3] });
    expect(stopped.residents[1]!.phase).toBe('returned');
    expect(stopped.occupancy).toEqual([]);
    const resume = [command('resume', saved.tick, 1), command('resume', saved.tick, 2)];
    const resumed = rehearseOvernight(registry, plan, resume, saved.tick + 1, saved);
    expect(resumed.results.at(-2)!.reason).toBe('stale-generation');
    expect(resumed.residents[0]!.position).toMatchObject(outbound[4]!);
    expect(rehearseOvernight(registry, plan, resume, wakeTick * 2, saved)).toEqual(run(wakeTick * 2, [...commands, ...resume]));
    expect(run(wakeTick * 2, [...commands, ...resume]).residents[0]!.phase).toBe('returned');
  });

  it('rejects rewound time, retroactive commands and changes to saved assignments', () => {
    const { save } = run(sleepTick);
    expect(() => rehearseOvernight(registry, plan, [], start, save)).toThrow('save boundary');
    expect(() => rehearseOvernight(registry, plan, claims, wakeTick, save)).toThrow('save boundary');
    const edited = structuredClone(plan);
    edited.towns[0]!.rooms.reverse();
    [edited.towns[0]!.rooms[0]!.bed, edited.towns[0]!.rooms[1]!.bed] = [nell!.bed, mara!.bed];
    expect(() => rehearseOvernight(registry, edited, [], wakeTick, save)).toThrow('Stale overnight plan');
  });

  it('expires a blocked reservation and protects the following night from old commands', () => {
    const blocked = [...claims, command('block', start, 1)];
    expect(run(start, blocked).residents[0]!.paused).toBe('blocked-route');
    expect(run(wakeTick, blocked).residents[0]).toMatchObject({ phase: 'outside', missed: true });
    const next = run(wakeTick + start, [...blocked, { ...claims[0]!, generation: 2, tick: wakeTick + start },
      command('interrupt', wakeTick + start, 2)]);
    expect(next.results.at(-1)!.reason).toBe('stale-generation');
    expect(next.occupancy).toMatchObject([{ runtimeId, generation: 3 }]);
  });

  it('never awards missed sleep or teleports a stranded resident', () => {
    expect(run(wakeTick, [{ ...claims[0]!, tick: wakeTick - inbound.length }]).results[0]!.reason)
      .toBe('missed-night');
    const blocked = [...claims, command('block', start + 2, 1)];
    const dawn = run(wakeTick, blocked);
    expect(dawn.occupancy).toEqual([]);
    expect(dawn.residents[0]).toMatchObject({ missed: true, position: inbound[1] });
    const resumed = [...blocked, command('resume', wakeTick, 2)];
    expect(run(wakeTick + 1, resumed).residents[0]!.position).toMatchObject(inbound[2]!);
    expect(run(wakeTick * 2, resumed).residents[0]).toMatchObject({ phase: 'returned', sleptTicks: 0 });
  });
});
