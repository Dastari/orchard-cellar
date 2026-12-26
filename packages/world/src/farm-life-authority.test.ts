import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { describe, expect, it, vi } from 'vitest';
import * as sim from '@orchard/sim';
import * as livestock from '@orchard/sim/livestock';
import { nextActionStartedTick } from './world-rules.js';
vi.mock('spacetimedb/server', async () => ({ ...await import('spacetimedb'), SenderError: Error }));
import { tonicExtra } from './alchemy-goods.js';

const source = ts.createSourceFile('index.ts', readFileSync(new URL('./index.ts', import.meta.url), 'utf8'), ts.ScriptTarget.Latest, true);
const registry = sim.bootstrapContentRegistry();
const NAMES = ['MINING_DROP_RESERVATION_TICKS', 'requireFarmHands', 'giveFarmProduce', 'reachFarmTarget', 'gatherHoneycomb', 'tendAnimal', 'followedAnimals'];
const person = (name: string) => ({ toHexString: () => name, isEqual: (other: { toHexString(): string }) => other.toHexString() === name });

function table<Row extends Record<string, unknown>>(key: string, rows: Row[] = []) {
  const byKey = new Map(rows.map(row => [row[key], row]));
  return { rows: byKey, insert: (row: Row) => { byKey.set(row[key], row); },
    [key]: { find: (id: unknown) => byKey.get(id) ?? null, update: (row: Row) => { byKey.set(row[key], row); }, delete: (id: unknown) => byKey.delete(id) },
    by_chunk: { filter: (spaceId: unknown) => [...byKey.values()].filter(row => row['spaceId'] === spaceId) },
    by_identity: { filter: (who: { toHexString(): string }) => [...byKey.values()].filter(row => (row['identity'] as typeof who).toHexString() === who.toHexString()) } };
}

function farm(ranks: Record<string, number>, species: readonly string[] = ['sheep', 'cow', 'pig']) {
  const centre = 5.5 * sim.TILE_SIZE_FIXED;
  const me = person('farmer');
  const position = { identity: me, spaceId: 0, x: centre, y: centre, facing: 'down', actionStartedTick: 0n };
  const clock = { authorityTick: 1_000n };
  const state = { allowed: true, mounted: false, hands: false };
  const payouts: sim.LootDrop[] = [], xp: bigint[] = [];
  const npcs = table('id', species.map((_, index) => ({ id: BigInt(index + 1), spaceId: 0, x: centre + 100, y: centre, health: 5, rider: undefined })));
  const profiles = table('npcId', species.map((name, index) => ({ npcId: BigInt(index + 1), species: name })));
  const hives = table('id', [{ id: 1n, spaceId: 0, tileX: 6, tileY: 5, honey: 110 }]);
  const placed = table('id', [{ id: 9n, kind: 'beehive', definitionId: 'object:beehive', spaceId: 0, tileX: 5, tileY: 6, processStartTick: 1_000n as bigint | undefined }]);
  const friends = table<{ npcId: bigint; identity: ReturnType<typeof person>; untilTick: bigint }>('npcId');
  const produce = table<{ npcId: bigint; identity: ReturnType<typeof person>; readyTick: bigint }>('npcId');
  const context = (sender = me) => ({ sender, senderAuth: { jwt: {} }, db: {
    world_resource: table('id'), world_crop: table('id'),
    membership: { identity: { find: () => ({}) } }, world_clock: { id: { find: () => clock } },
    player_position: { identity: { find: () => position, update: () => {} } },
    world_npc: npcs, world_wildlife_profile: profiles, world_hive: hives, world_placeable: placed, animal_friend: friends, animal_tonic: table('npcId'), animal_produce: produce } });
  const dependencies: Record<string, unknown> = { ...sim, ...livestock, tonicExtra, cropCalendarTick: () => 0n, nextActionStartedTick, SenderError: Error, contentRegistry: () => registry, accountOf: (who: unknown) => who,
    t: { u64: () => {}, bool: () => {} }, spacetimedb: { reducer: (_schema: unknown, reducer: unknown) => reducer },
    requireAuthorizedSender: () => {}, requireCombatActionReady: () => {}, requirePersistentInventoryAvailable: () => {},
    handsOccupiedFor: () => state.hands, mountedNpcFor: () => state.mounted ? {} : null, advancePlayerStats: () => ({ healthCenti: 100 }),
    requireWorldModificationAuthorized: () => { if (!state.allowed) throw new Error('homestead_owner_required'); },
    authoredPlaceableDefinition: (_ctx: unknown, row: sim.PlaceableContentReference) => sim.placeableObjectDefinition(registry, row),
    playerSkillRanks: () => ranks, recordPlayerStatistic: () => {}, lootAuthorityDependencies: {},
    grantSkillExperience: (_ctx: unknown, _who: unknown, _track: string, amount: bigint) => xp.push(amount),
    applyLootDropsBehaviour: (_ctx: unknown, drops: sim.LootDrop[]) => payouts.push(...drops) };
  const code = NAMES.map(name => source.statements.find(node => (ts.isFunctionDeclaration(node) && node.name?.text === name)
    || (ts.isVariableStatement(node) && node.declarationList.declarations.some(row => row.name.getText(source) === name)))!.getText(source))
    .join('\n').replaceAll('export const ', 'const ');
  const run = new Function(...Object.keys(dependencies), ts.transpile(`${code}\nreturn {${NAMES.join(',')}};`, { target: ts.ScriptTarget.ES2022 }))(...Object.values(dependencies));
  return { clock, state, position, payouts, xp, friends, produce, hives, placed, npcs,
    comb: (kept: boolean, id: bigint) => run.gatherHoneycomb(context(), { kept, id }),
    tend: (npcId: bigint, who = me) => run.tendAnimal(context(who), { npcId }),
    followed: () => [...run.followedAnimals(context(), [position], clock.authorityTick).keys()] };
}

describe('a crystal bed', () => {
  it('gives its crystals to anyone who may work the farm, without experience', () => {
    const f = farm({}); f.placed.rows.set(7n, { id: 7n, kind: 'crystal_bed', definitionId: 'object:crystal_bed', spaceId: 0, tileX: 5, tileY: 6, processStartTick: 1_000n });
    expect(() => f.comb(true, 7n)).toThrow('crystals_not_ready');
    f.clock.authorityTick += 5_000n;
    f.state.allowed = false; expect(() => f.comb(true, 7n)).toThrow('homestead_owner_required');
    f.state.allowed = true; f.comb(true, 7n);
    expect(f.payouts).toEqual([{ itemKind: 'crystal_shard', quantity: 2 }]);
    expect(f.placed.rows.get(7n)!.processStartTick).toBe(4_600n);
    f.clock.authorityTick += 900_000n; f.comb(true, 7n);
    expect(f.payouts[1]).toEqual({ itemKind: 'crystal_shard', quantity: 20 });
    expect(f.xp).toEqual([]);
  });
});

describe('hives', () => {
  it('gives nothing without Beekeeping', () => {
    const f = farm({ hive_keeper: 3 });
    expect(() => f.comb(false, 1n)).toThrow('beekeeping_required');
    expect(() => f.comb(true, 9n)).toThrow('beekeeping_required');
  });
  it('takes the filled combs from a wild hive once', () => {
    const f = farm({ beekeeping: 1 }); f.comb(false, 1n);
    expect(f.payouts).toEqual([{ itemKind: 'honeycomb', quantity: 4 }]);
    expect(f.xp).toEqual([13n]);
    expect(f.hives.rows.get(1n)!.honey).toBe(10);
    expect(() => f.comb(false, 1n)).toThrow('honeycomb_not_ready');
    expect(f.payouts).toHaveLength(1);
  });
  it('fills a kept beehive, only for people who may work the farm', () => {
    const f = farm({ beekeeping: 1 });
    expect(() => f.comb(true, 9n)).toThrow('honeycomb_not_ready');
    f.clock.authorityTick += 9_500n;
    f.state.allowed = false; expect(() => f.comb(true, 9n)).toThrow('homestead_owner_required');
    f.state.allowed = true; f.comb(true, 9n);
    expect(f.payouts).toEqual([{ itemKind: 'honeycomb', quantity: 2 }]);
    expect(f.placed.rows.get(9n)!.processStartTick).toBe(10_000n);
  });
  it.each([[1, 6], [3, 10]] as const)('holds more at Hive Keeper rank %i', (rank, combs) => {
    const f = farm({ beekeeping: 1, hive_keeper: rank }); f.clock.authorityTick += 900_000n; f.comb(true, 9n);
    expect(f.payouts).toEqual([{ itemKind: 'honeycomb', quantity: combs }]);
  });
  it('refuses out of reach, mounted and full-handed gathering', () => {
    const f = farm({ beekeeping: 1 });
    f.state.mounted = true; expect(() => f.comb(false, 1n)).toThrow('mounted_action_forbidden'); f.state.mounted = false;
    f.state.hands = true; expect(() => f.comb(false, 1n)).toThrow('hands_occupied'); f.state.hands = false;
    f.position.x += 9 * sim.TILE_SIZE_FIXED; expect(() => f.comb(false, 1n)).toThrow('target_out_of_range');
  });
});

describe('animals', () => {
  it('needs a skill, a living farm animal and reach', () => {
    expect(() => farm({}).tend(1n)).toThrow('animal_skill_required');
    const f = farm({ animal_friend: 1 }, ['horse', 'cow']);
    expect(() => f.tend(1n)).toThrow('target_not_ready');
    f.npcs.rows.get(2n)!.health = 0; expect(() => f.tend(2n)).toThrow('target_not_ready');
    f.npcs.rows.get(2n)!.health = 5; f.position.x += 9 * sim.TILE_SIZE_FIXED; expect(() => f.tend(2n)).toThrow('target_out_of_range');
  });
  it.each([1, 2] as const)('gathers wool once a day at Herd Keeper rank %i', (rank) => {
    const f = farm({ herd_keeper: rank }); f.tend(1n);
    expect(f.payouts).toEqual([{ itemKind: 'wool', quantity: rank }]);
    expect(() => f.tend(1n)).toThrow('animal_not_ready');
    f.clock.authorityTick += BigInt(sim.AUTHORITY_TICKS_PER_DAY); f.tend(1n);
    expect(f.payouts).toHaveLength(2);
  });
  it('gathers first, then makes friends, then lets go', () => {
    const f = farm({ herd_keeper: 1, animal_friend: 1 });
    f.tend(1n); expect(f.friends.rows.size).toBe(0);
    f.tend(1n); expect(f.followed()).toEqual([1n]);
    f.tend(1n); expect(f.followed()).toEqual([]);
    expect(f.payouts).toHaveLength(1);
  });
  it.each([[1, [3n]], [2, [2n, 3n]]] as const)('lets %i animals follow and sends the oldest home', (rank, following) => {
    const f = farm({ animal_friend: rank });
    for (const id of [1n, 2n, 3n]) { f.tend(id); f.clock.authorityTick += 10n; }
    expect(f.followed()).toEqual(following);
  });
  it('ends the friendship after five minutes and never takes a friend from someone else', () => {
    const f = farm({ animal_friend: 1 }); f.tend(2n);
    expect(() => f.tend(2n, person('thief'))).toThrow('animal_following_other');
    f.clock.authorityTick += sim.ANIMAL_FRIEND_TICKS;
    expect(f.followed()).toEqual([]);
    expect(f.friends.rows.size).toBe(0);
  });
});
