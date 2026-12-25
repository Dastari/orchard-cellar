import { AUTHORITY_TICKS_PER_DAY, bootstrapContentRegistry } from '@orchard/sim';
import { expect, it, vi } from 'vitest';
import { residentRoster } from './residents.js';
import { tickTownResidents } from './town-authority.js';

type Row = {
  key: string;
  state: string;
  lastTick: bigint;
  calendarTick: bigint;
};

it('reads external edits and retries an aborted tick from persisted bytes', () => {
  const registry = bootstrapContentRegistry();
  const plan = residentRoster(registry)[0]!;
  const actor = {
    ...plan.post,
    id: plan.id,
    health: 100,
    moving: false,
    wanderDirection: 'idle',
  };
  let row: Row | undefined;
  let abort = false;
  const save = (next: Row) => {
    if (abort) throw Error('aborted');
    row = next;
  };
  const ctx = {
    db: {
      world_npc: {
        id: { find: (id: bigint) => (id === actor.id ? actor : null) },
      },
      active_dialogue: { by_npc: { filter: () => [{}] } },
      resident_routine: { role: { find: () => null } },
      town_routine: {
        key: {
          find: (key: string) => (row?.key === key ? row : null),
          update: save,
        },
        insert: save,
      },
    },
  } as unknown as Parameters<typeof tickTownResidents>[0];
  function step(t: bigint, content = registry) {
    tickTownResidents(
      ctx,
      content,
      t,
      t,
      () => null,
      () => {},
      true,
    );
    return row!;
  }
  const initial = step(1n);
  const edited = JSON.parse(initial.state);
  edited.person.tick = 501;
  row = { ...initial, state: JSON.stringify(edited) };
  const checkpoint = step(2n);
  expect(JSON.parse(checkpoint.state).person.tick).toBe(502);
  abort = true;
  expect(() => step(3n)).toThrow('aborted');
  abort = false;
  const retry = step(3n);
  expect(JSON.parse(retry.state).person.tick).toBe(503);
  const parse = vi.spyOn(JSON, 'parse');
  try {
    const warm = step(4n);
    expect(parse).not.toHaveBeenCalledWith(retry.state);
    row = retry;
    expect(step(4n, { ...registry })).toEqual(warm);
    expect(parse).toHaveBeenCalledWith(retry.state);
  } finally {
    parse.mockRestore();
  }
});

it('does not read a sleeper again while nobody changed what is saved', () => {
  const registry = bootstrapContentRegistry();
  const plan = residentRoster(registry).find((one) => one.home && one.end < 43_000)!;
  const sleeper = { ...plan.home!.position, id: plan.id, health: 100, moving: false, wanderDirection: 'sleep' };
  let row: Row | undefined;
  const save = (next: Row) => { row = next; };
  const ctx = {
    db: {
      world_npc: { id: { find: (id: bigint) => (id === sleeper.id ? sleeper : null) } },
      active_dialogue: { by_npc: { filter: () => [] } },
      space_portal: { id: { find: () => null } },
      resident_routine: { role: { find: () => null } },
      town_routine: { key: { find: (key: string) => (row?.key === key ? row : null), update: save }, insert: save },
    },
  } as unknown as Parameters<typeof tickTownResidents>[0];
  const night = BigInt(Math.round((AUTHORITY_TICKS_PER_DAY * 17) / 24));
  // The first tick after a save by the clock of this resident, so that the next nineteen have nothing to do.
  const first = night + 20n - ((night + plan.id) % 20n);
  const step = (tick: bigint) => tickTownResidents(ctx, registry, tick, tick, () => ({ width: 512, height: 512, blocked: new Uint8Array(512 * 512), elevations: new Int16Array(512 * 512) }), () => {}, true);
  step(first);
  const kept = row!;
  const parse = vi.spyOn(JSON, 'parse');
  try {
    for (let tick = 1n; tick < 20n; tick += 1n) step(first + tick);
    expect(row).toBe(kept);
    expect(parse).not.toHaveBeenCalledWith(kept.state);
    // Somebody else wrote it: that is read, also in the middle of the sleep.
    const edited = JSON.parse(kept.state);
    edited.person.tick = 501;
    row = { ...kept, state: JSON.stringify(edited) };
    step(first + 19n);
    step(first + 20n);
    expect(JSON.parse(row.state).person.tick).toBeGreaterThan(501);
  } finally {
    parse.mockRestore();
  }
});
