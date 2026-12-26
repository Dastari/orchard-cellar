import { bootstrapContentRegistry } from '@orchard/sim';
import { townKey } from '@orchard/sim/living/towns';
import { expect, it, vi } from 'vitest';
import * as residents from './residents.js';
import { tickTownResidents } from './town-authority.js';
import { rememberInteraction } from './town-social.js';

const npcId = 42n;
const open = { kind: 'dialogue_open', dialogueId: 'inn', npcId } as const;
const delivery = { kind: 'player_favour', favour: 'delivery', npcId } as const;
function fixture(town = 'willowharbour') {
  const { person } = residents.newRoutine(npcId);
  let row = {
    key: townKey(town, 'resident', String(npcId)),
    town,
    npcId,
    state: JSON.stringify({ person, bed: 'east', path: [5, 9] }),
    lastTick: 7n,
    calendarTick: 8n,
  };
  const update = vi.fn((next: typeof row) => {
    row = next;
  });
  function player(id: string, enabled = false) {
    return {
      sender: { toHexString: () => id },
      db: {
        town_routine: {
          key: {
            find: (key: string) => (key === row.key ? row : null),
            update,
          },
        },
        active_town: { slot: { find: () => ({ enabled, town: 'yarrow' }) } },
      },
    } as unknown as Parameters<typeof rememberInteraction>[0];
  }
  return { player, update, read: () => row };
}

it('remembers a delivery once and thanks only the player who made it', () => {
  const { player, update, read } = fixture();
  const alice = player('aaaa');
  rememberInteraction(alice, 11n, delivery);
  rememberInteraction(alice, 12n, delivery);
  expect(update).toHaveBeenCalledTimes(1);
  expect(rememberInteraction(player('bbbb'), 13n, open)).not.toMatch(/delivery|aaaa/);
  expect(rememberInteraction(alice, 14n, open)).toBe('That delivery you brought through made my day easier.');
  expect(read()).toMatchObject({ lastTick: 7n, calendarTick: 8n });
  expect(JSON.parse(read().state)).toMatchObject({ bed: 'east', path: [5, 9] });
});

it('only changes matching routines for an enabled additional town', () => {
  const { player, update } = fixture('yarrow');
  expect(rememberInteraction(player('aa'), 3n, open)).toBe('');
  const active = player('aa', true);
  expect(rememberInteraction(active, 4n, { ...open, npcId: 43n })).toBe('');
  expect(update).not.toHaveBeenCalled();
  expect(rememberInteraction(active, 5n, open)).not.toBe('');
  rememberInteraction(active, 6n, {
    ...open,
    kind: 'dialogue_choice',
    nodeId: 'start',
    choiceId: 'welcome',
  });
  expect(update).toHaveBeenCalledTimes(2);
});

it('saves the reciprocal memory when a visited resident has already stepped', () => {
  const registry = bootstrapContentRegistry();
  const plans = residents.residentRoster(registry);
  const first = plans[0]!;
  const second = plans.find((p) => p.id !== first.id && p.post.spaceId === first.post.spaceId)!;
  const actors = [first, second].map((plan) => ({
    ...plan.post,
    id: plan.id,
    health: 100,
    moving: false,
    wanderDirection: 'break',
  }));
  type Row = { key: string; npcId: bigint; state: string; lastTick: bigint };
  const rows = new Map<string, Row>();
  const save = (row: Row) => rows.set(row.key, row);
  const ctx = {
    db: {
      world_npc: {
        id: {
          find: (id: bigint) => actors.find((actor) => actor.id === id) ?? null,
        },
      },
      active_dialogue: { by_npc: { filter: () => [] } },
      resident_routine: { role: { find: () => null } },
      town_routine: {
        key: { find: (key: string) => rows.get(key) ?? null, update: save },
        insert: save,
      },
    },
  } as unknown as Parameters<typeof tickTownResidents>[0];
  let visited: bigint | undefined;
  const step = vi.spyOn(residents, 'residentStep').mockImplementation((...args) => {
    const [plan, npc] = args;
    const hooks = args[10]!;
    if (visited === undefined) visited = npc.id;
    else {
      expect(hooks.companions?.(npc.id).map((p) => p.id)).toEqual([visited]);
      hooks.onSocialEncounter?.({
        npcId: npc.id,
        counterpartId: String(visited),
        destination: plan.post,
        outcome: 'warm',
        tick: 1,
        stance: 'acquaintance',
        topic: 'warm_chat',
        valence: 10,
        recovery: 190,
      });
    }
    return {
      ...npc,
      facing: 'down' as const,
      moving: false,
      wanderDirection: 'break',
    };
  });
  try {
    tickTownResidents(
      ctx,
      registry,
      1n,
      1n,
      () => null,
      () => {},
      true,
    );
    expect(step).toHaveBeenCalledTimes(2);
    const peer = [...rows.values()].find((r) => r.npcId === visited)!;
    expect(peer.lastTick).toBe(1n);
    expect(JSON.parse(peer.state).person.levels.belonging).toBe(990);
    expect(JSON.parse(peer.state).autonomy.memories).toMatchObject([{ topic: 'warm_chat' }]);
  } finally {
    step.mockRestore();
  }
});
