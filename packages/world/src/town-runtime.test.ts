import { expect, it } from 'vitest';
import { SURVIVAL_CHUNK_TILES as chunk, hearthInteriorCollision } from '@orchard/sim';
import { candidateRegistry } from '../../../scripts/second-town.js';
import { secondTownCandidate } from '../../sim/src/living/second-town.js';
import { decode } from '../../studio/src/tools/living-world/model.js';
import { reviewTown } from '../../studio/src/tools/living-world/publication.js';
import { authoredNpcRowPlan } from './behaviour/npc.js';
import type { WorldReducerContext } from './index.js';
import { tickResidentEconomy } from './resident-economy.js';
import { residentStreetRows } from './residents.js';
import { changeTownActivation } from './town-activation.js';
import { publishTown } from './town-publication.js';
import { townRuntime, stopTown } from './town-runtime.js';

const registry = candidateRegistry();
const target = 'yarrow-fold';
function setup() {
  const draft = decode(JSON.stringify(secondTownCandidate(registry)));
  const staged = { town: target, revision: 1, raw: '' };
  publishTown(target, reviewTown(registry, draft, 0, null).raw, {
    authorized: () => true,
    snapshot: () => ({ registry, heads: [] }),
    compareAndSwap: (_target, _base, _rev, raw) => {
      staged.raw = raw;
      return true;
    },
  });
  const row = changeTownActivation(
    registry,
    { target, action: 'activate', revision: 1, expectedGeneration: 0 },
    { authorized: true, current: null, staged, payroll: null },
  );
  const actors = new Map(
    [...registry.npcs.values()]
      .filter((d) => d.id.startsWith('npc:yarrow_'))
      .map((d) => {
        const actor = {
          ...authoredNpcRowPlan(d, 0n),
          moving: true,
          residentAction: 'walk',
          residentMood: 'low',
        };
        return [actor.id, actor] as const;
      }),
  );
  const none = { npcId: { find: () => null } };
  const chunks = { by_chunk: { filter: () => [] } };
  const absent = { find: () => null };
  const payroll: string[] = [];
  const inns: string[] = [];
  const ctx = {
    db: {
      world_npc: { id: { find: (id: bigint) => actors.get(id) ?? null } },
      world_wildlife_profile: none,
      outdoor_enemy_profile: none,
      rogue_enemy_profile: none,
      world_resource: chunks,
      world_chest: chunks,
      world_combat_target: chunks,
      resident_routine: { role: absent },
      town_routine: { key: absent, insert: () => {} },
      town_payroll: { town: absent, insert: (r: { town: string }) => payroll.push(r.town) },
      inn_supply: { town: absent, insert: (r: { town: string }) => inns.push(r.town) },
      area_pursuit: { npcId: { find: () => null } }, town_heard: { npcId: { find: () => null } },
      active_dialogue: { by_npc: { filter: () => [] } },
      space_portal: { id: absent },
    },
  } as unknown as WorldReducerContext;
  return { ctx, row, actors, payroll, inns };
}

it('runs the two staged staff alongside Willowharbour with separate pay and collision coverage', () => {
  const { ctx, row, actors, payroll, inns } = setup();
  const { compiled } = townRuntime(ctx, registry, row);
  expect(compiled?.[0]?.town.id).toBe(target);
  const street = compiled![0]!.streets[0]!;
  const { toTileX, toTileY } = street.home.exit;
  const scope = () => residentStreetRows(ctx, registry, compiled).chunkScope;
  expect(scope()).toContain(Math.floor(toTileX / chunk) + ':' + Math.floor(toTileY / chunk));
  const owned = tickResidentEconomy(
    ctx,
    registry,
    1n,
    1n,
    (space) => hearthInteriorCollision(registry, space) ?? null,
    () => {},
    true,
    false,
    compiled,
  );
  expect(owned.size).toBe(32);
  expect(payroll).toEqual([target]);
  expect(inns).toEqual(['willowharbour']);
  Object.assign(actors.get(street.id)!, { spaceId: 0, chunkX: 10, chunkY: 2 });
  expect(scope()).toContain('10:2');
});

it('stops retained actors even after a content change without taking control of a mount or moving a resident', () => {
  const { ctx, row, actors } = setup();
  const [first, second] = [...actors.values()];
  Object.assign(first!, { rider: {} });
  expect(townRuntime(ctx, registry, row).compiled).toBeUndefined();
  const paused = townRuntime(ctx, { ...registry, contentHash: 'changed' }, { ...row, enabled: false });
  expect([...paused.owned]).toEqual([second!.id]);
  const writes: unknown[] = [];
  stopTown(paused.actors, 40n, (actor) => writes.push(actor));
  expect(writes).toEqual([
    {
      ...second!,
      moving: false,
      residentAction: '',
      residentMood: '',
      wanderDirection: 'idle',
      nextDecisionTick: 40n,
      authorityTick: 40n,
    },
  ]);
});
