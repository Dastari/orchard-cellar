import { bootstrapContentRegistry } from '@orchard/sim';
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
