vi.mock('spacetimedb/server', () => import('spacetimedb'));
import { changedPace, type CalendarLead } from '@orchard/sim/calendar-pace';
import { expect, it, vi } from 'vitest';
import {
  activeEquipmentSlotAccepts,
  bootstrapContentRegistry,
  AUTHORITY_TICKS_PER_DAY,
  cropDefinition,
  DAYS_PER_SEASON,
  TILE_SIZE_FIXED as T,
  SPELL_KINDS,
  skillNodesForTrack,
  spellBook,
  TOPSIDE_SPACE_ID,
  type ContentRegistry,
  type SpellContentDefinition,
} from '@orchard/sim';
import { SPELL_BEHAVIOURS } from './spell-kinds.js';
import { interruptMagic, requestMagic, stepMagic } from './overworld-magic.js';
import type { MagicServices, WorldReducerContext } from './index.js';
import { challengedBy, enemyHeld, enemyPace, enemySteps, icePaths, moonlitCrop, throughWard } from './spell-state.js';
import { readStrikes } from '@orchard/sim/pixel-magic';

function fixture(ranks: Record<string, number> = {}, more: readonly SpellContentDefinition[] = []) {
  const registry: ContentRegistry = more.length === 0 ? bootstrapContentRegistry()
    : { ...bootstrapContentRegistry(), spells: new Map([...bootstrapContentRegistry().spells, ...more.map(row => [row.id, row] as const)]) };
  const practiceHit = vi.fn(), xp = vi.fn(), castCounted = vi.fn();
  const marks = new Map<string, { id: string; day: bigint }>();
  const save = (row: { id: string; day: bigint }) => marks.set(row.id, row);
  const owner = { __identity__: 1n, toHexString: () => 'caster', isEqual: (other: unknown) => other === owner };
  const p = {
    identity: owner,
    x: T * 2.5,
    y: T * 2.5,
    spaceId: TOPSIDE_SPACE_ID,
    chunkX: 0,
    chunkY: 0,
    moving: false,
    actionStartedTick: 0n,
  };
  const stats = { healthCenti: 1000, manaCenti: 5000 };
  const attributes = { int: 10, dex: 10, con: 10 };
  const slot = {
    itemKind: 'ash_wand',
    container: 'equipment',
    index: 3,
    quantity: 1,
    durability: 10,
  };
  const book = { learned: true, lastRequest: 0n };
  const offHand = { quantity: 0 };
  const bag: (typeof slot)[] = [];
  const pouch: { itemKind: string; quantity: number }[] = [];
  /** A pile of each ingredient, in cells of its own. */
  const supplies: (typeof slot)[] = [...new Set([...registry.spells.values()].flatMap(({ price }) => price.ingredient?.item ?? []))]
    .map((item, index) => ({ itemKind: item.slice('item:'.length), container: 'supplies', index, quantity: 50, durability: 0 }));
  type SpellRow = ReturnType<WorldReducerContext['db']['character_spell']['insert']>;
  const spellRows = new Map<string, SpellRow>();
  const saveSpell = (row: SpellRow) => { spellRows.set(row.id, row); return row; };
  const clock = { authorityTick: 10n };
  const casts = new Map<bigint, ReturnType<WorldReducerContext['db']['magic_cast']['insert']>>();
  type Cast = NonNullable<ReturnType<WorldReducerContext['db']['magic_cast']['id']['find']>>;
  const npc = { id: 5n, kind: 'ember_slime', x: T * 5.5, y: p.y, spaceId: TOPSIDE_SPACE_ID, health: 9, authorityTick: 0n };
  /** More enemies near the first one. */
  const others: (typeof npc)[] = [];
  const npcs = () => [npc, ...others];
  type State = NonNullable<ReturnType<WorldReducerContext['db']['spell_state']['id']['find']>>;
  const states = new Map<string, State>();
  const setState = (row: State) => { states.set(row.id, row); return row; };
  const fire = { placeableId: 9n, burningKind: undefined as string | undefined, burnTicksLeft: 0, fuelPermille: 1_000 };
  const sky = { raining: false, moon: true, magicLevel: 50, lead: 0n as CalendarLead };
  const iceTiles = vi.fn<MagicServices['iceTiles']>(() => [{ x: 5, y: 2 }, { x: 6, y: 2 }]), swimAshore = vi.fn<MagicServices['swimAshore']>();
  const chargeJars = vi.fn<MagicServices['chargeJars']>(() => ({ standing: 1, filled: [3] }));
  /** The delve run of the caster and that of the enemy. */
  const delve: { caster: { id: bigint } | null; enemy: { runId: bigint } | null } = { caster: null, enemy: null };
  const friend = { ...p, identity: { toHexString: () => 'ab'.repeat(32), isEqual: () => false }, x: T * 4.5 };
  const placed = { id: 9n, kind: 'campfire', tileX: 4, tileY: 2, spaceId: TOPSIDE_SPACE_ID, carriedBy: undefined, lit: false, definitionId: 'object:campfire', stateJson: '{}', open: false };
  const trees: { id: bigint; tileX: number; tileY: number; depleted: boolean; growthStage: number; regrowthProgress: number; fruitReadyAtTick: bigint }[] = [];
  const soil = { watered: false, wateredAtTick: 0n };
  const crop = {
    owner,
    cropKind: 'beetroot',
    growthTicks: 0n,
    growthUpdatedAtTick: 1n,
  };
  const collision = { width: 12, height: 12, blocked: new Uint8Array(144) };
  const identity = (value: object | null = null) => ({
    identity: {
      find: () => value,
      update: (row: object) => Object.assign(value!, row),
    },
  });
  const ctx = {
    sender: owner,
    db: {
      magic_practice: { insert: save, id: { find: (id: string) => marks.get(id), update: save } },
      player_position: { identity: { find: (id: object) => id === owner ? p : friend, update: (row: object) => Object.assign(p, row) } },
      rogue_enemy_profile: { npcId: { find: () => delve.enemy } },
      outdoor_enemy_profile: { npcId: { find: () => delve.enemy ? null : { enemyKind: npc.kind } } },
      npc_doubt: { npcId: { delete: vi.fn() } },
      enemy_alarm: { npcId: { find: () => null }, insert: vi.fn() },
      world_placeable: {
        id: { find: (id: bigint) => id === placed.id ? placed : null, update: (row: object) => Object.assign(placed, row) },
        by_chunk: { filter: ([, x, y]: number[]) => x === 0 && y === 0 ? [placed] : [] },
      },
      world_campfire_state: { id: { find: () => null } },
      station_fire: { placeableId: { find: (id: bigint) => id === fire.placeableId ? fire : null, update: (row: object) => Object.assign(fire, row) } },
      spell_state: { insert: setState, iter: () => states.values(), by_space: { filter: (space: number) => [...states.values()].filter(row => row.spaceId === space) }, id: { find: (id: string) => states.get(id) ?? null, update: setState, delete: (id: string) => states.delete(id) } },
      player_stats: identity(stats),
      player_public: identity({ online: true }),
      player_survival: identity({ selectedSlot: 33 }),
      player_combat_state: identity(),
      player_seat: identity(),
      bow_charge: identity(),
      fishing_cast: identity(),
      spell_book: identity(book),
      character_spell: {
        insert: saveSpell,
        by_identity: { filter: () => spellRows.values() },
        id: { find: (id: string) => spellRows.get(id) ?? null, update: saveSpell },
      },
      player_container_cell: { by_identity_container: { filter: () => bag } },
      world_clock: { id: { find: () => clock } },
      world_npc: { id: { find: (id: bigint) => npcs().find(row => row.id === id) ?? null }, by_chunk: { filter: ([, x, y]: number[]) => x === 0 && y === 0 ? npcs() : [] } },
      world_soil: {
        id: {
          find: (id: string) => (id === '5,2' ? soil : null),
          update: (row: object) => Object.assign(soil, row),
        },
      },
      world_crop: {
        id: {
          find: (id: string) => (id === '5,2' ? crop : null),
          update: (row: object) => Object.assign(crop, row),
        },
      },
      world_resource: { id: { update: (row: { id: bigint }) => Object.assign(trees.find(({ id }) => id === row.id)!, row) } },
      magic_cast: {
        insert: (row: Cast) => casts.set(1n, { ...row, id: 1n }),
        iter: () => casts.values(),
        by_owner: { filter: () => casts.values() },
        id: {
          find: (id: bigint) => casts.get(id),
          delete: (id: bigint) => casts.delete(id),
          update: (row: Cast) => casts.set(row.id, row),
        },
      },
    },
  } as unknown as WorldReducerContext;
  let wrote = (row: typeof slot): void => { Object.assign(slot, row); };
  const damage = vi.fn<(...args: unknown[]) => number>(() => 1), delveDamage = vi.fn<(...args: unknown[]) => number>(() => 1);
  const pushEnemy = vi.fn<(...args: unknown[]) => void>(), shakeFruit = vi.fn(() => true), wardens = new Set<bigint>();
  const services = {
    contentRegistry: () => registry,
    playerSkillRanks: () => ranks,
    grantSkillExperience: xp, practiceHit, spellWasCast: castCounted,
    skillLevel: () => sky.magicLevel,
    itemName: (_ctx: unknown, kind: string) => registry.items.get(`item:${kind}`)?.displayName ?? kind,
    selectedInventorySlot: () => slot,
    equipmentInventorySlot: (_ctx: unknown, _id: unknown, index: number) =>
      index === 5 ? offHand : slot.container === 'equipment' ? slot : { quantity: 0 },
    hotbarAndBackpackCells: () => [...(slot.container === 'equipment' ? [] : [slot]), ...bag, ...supplies],
    goodsInPouches: (_ctx: unknown, _id: unknown, itemKind?: string) => pouch
      .filter((cell) => cell.quantity > 0 && (itemKind === undefined || cell.itemKind === itemKind))
      .map((cell) => ({ pouch: slot, cell })),
    takeFromPouches: (_ctx: unknown, _id: unknown, itemKind: string, amount: number) => {
      let owed = amount;
      for (const cell of pouch) {
        if (owed === 0) break;
        if (cell.itemKind !== itemKind || cell.quantity <= 0) continue;
        const used = Math.min(owed, cell.quantity);
        cell.quantity -= used;
        owed -= used;
      }
      return owed;
    },
    writeInventorySlot: (_ctx: unknown, row: typeof slot) => { if (row.container === 'supplies') supplies[row.index] = row; else wrote(row); },
    wearInventoryTool: (_ctx: unknown, row: typeof slot) => row.durability--,
    tradeForPlayer: () => null,
    handsOccupiedFor: () => false,
    instanceForSpace: () => null,
    activeSpaceDefinition: (_ctx: unknown, spaceId: number) => ({ environment: spaceId === 30_001 ? 'underground' : 'outdoor' }),
    rogueRunForIdentity: () => delve.caster, rogueNpcId: () => npc.id,
    damageRogueEnemy: delveDamage,
    mountedNpcFor: () => null,
    advancePlayerStats: () => stats,
    combatRecovery: vi.fn(),
    resolvedStatsForRow: () => ({ attributes, maxHealthCenti: 10_000 }),
    settleProcessorPlaceable: (_ctx: unknown, row: object) => row,
    isAuthoredLandmarkPlaceable: () => false,
    rainFallsIn: () => sky.raining,
    // The nursery world of these tests has no tall grass and no loose goods; spell-charms.test.ts has both.
    tallGrassAt: () => false,
    drawGoods: () => 0,
    moonIsUp: () => sky.moon,
    chargeJars, iceTiles, swimAshore,
    resourcesNear: () => trees,
    haltEnemy: (_ctx: unknown, id: bigint) => !wardens.has(id),
    pushEnemy,
    shakeFruit,
    fruitCooldownTicks: () => 4_000n,
    outdoorEnemyDamageAllowed: () => true,
    damageOutdoorEnemy: damage,
    collisionForSpace: () => collision,
    worldSoilId: (_: number, x: number, y: number) => [x, y].join(','),
    mutableFarmTileAuthorized: () => true, fireAuthorized: () => true,
    cropAutomaticallyWatered: () => false,
    cropCalendarOffset: () => sky.lead,
    cropGreenhouseProtected: () => false,
    cropDefinitionForHomestead: () => cropDefinition('beetroot'),
  } as unknown as MagicServices;
  return {
    casts,
    xp, practiceHit, castCounted,
    clock,
    slot,
    stats,
    attributes,
    p,
    book,
    offHand,
    bag,
    pouch,
    supplies,
    spellRows,
    ready: (spell: string) => spellRows.get('caster:' + spell)?.readyTick,
    npc,
    others,
    states,
    fire,
    sky,
    trees,
    delve,
    friend,
    placed,
    delveDamage,
    damage,
    pushEnemy,
    shakeFruit,
    chargeJars, iceTiles, swimAshore,
    wardens,
    db: ctx.db,
    /** Teaches a spell out of a book. */
    know: (spell: string) => saveSpell({ id: `caster:${spell}`, identity: owner as never, spell, learned: true, slot: -1, readyTick: 0n, cooldownTicks: 0, castsLeft: 0 }),
    soil,
    crop,
    collision,
    wrote: (next: typeof wrote) => { wrote = next; },
    disconnect: () => interruptMagic(ctx),
    send: (spell: string, observed = clock.authorityTick, more: { x?: number; y?: number; target?: bigint; subject?: string } = {}) =>
      requestMagic(ctx, services, {
        spell,
        observed,
        x: npc.x,
        y: npc.y,
        target: npc.id,
        ...more,
      }),
    step: (until: number) => {
      while (clock.authorityTick < BigInt(until)) stepMagic(ctx, services, ++clock.authorityTick);
    },
  };
}
it('requires a learned spell and a carried staff or wand', () => {
  for (const kind of ['ash_wand', 'ash_staff']) expect(activeEquipmentSlotAccepts(3, kind)).toBe(true);
  const f = fixture();
  f.book.learned = false;
  expect(() => f.send('fire')).toThrow('You have not learned this spell');
  expect(() => f.send('learn')).toThrow('Hold a primer to read it');
  f.slot.itemKind = 'aether_primer';
  f.send('learn');
  expect(f.book.learned).toBe(true);
  expect([...f.spellRows.values()].map(row => [row.spell, row.learned, row.slot]))
    .toEqual([['fire', true, 0], ['rain', true, 1], ['wisp', true, 2]]);
  expect(f.slot.quantity).toBe(0);
  f.step(11);
  expect(() => f.send('fire')).toThrow('You need a staff or wand');
  Object.assign(f.slot, { quantity: 1, itemKind: 'aether_primer' });
  expect(() => f.send('learn')).toThrow('You already know these spells');
  expect(f.slot.quantity).toBe(1);
});
it('works in a cellar as outdoors, but rain needs open sky', () => {
  const f = fixture();
  f.p.spaceId = f.npc.spaceId = 30_001;
  expect(() => f.send('rain')).toThrow('Summon Rain needs open sky');
  f.send('wisp');
  f.step(16);
  expect(f.casts.get(1n)?.release).toBe(16n);
  f.step(60);
  f.send('fire');
  f.step(90);
  expect(f.damage).toHaveBeenCalled();
});
it('casts with a wand in the hotbar or bag while something else is held, and wears that wand', () => {
  const f = fixture();
  Object.assign(f.slot, { itemKind: 'stick', container: 'hotbar', index: 0 });
  f.bag.push({ itemKind: 'ash_wand', container: 'backpack', index: 4, quantity: 1, durability: 7 });
  f.send('fire');
  expect(f.casts.get(1n)?.focus).toBe('ash_wand');
  f.step(16);
  expect(f.casts.get(1n)?.release).toBe(16n);
  expect(f.bag[0]?.durability).toBe(6);
  expect(f.slot).toMatchObject({ itemKind: 'stick', durability: 10 });
});
it('needs an empty off hand for a staff, at the start and at release', () => {
  const f = fixture();
  f.slot.itemKind = 'ash_staff';
  f.offHand.quantity = 1;
  expect(() => f.send('wisp')).toThrow('You need a staff or wand');
  f.offHand.quantity = 0;
  f.send('wisp');
  f.offHand.quantity = 1;
  f.step(20);
  expect(f.casts.size).toBe(0);
  expect(f.stats.manaCenti).toBe(5000);
});
it('never spends a held scroll for a spell cast from the bar', () => {
  const f = fixture();
  Object.assign(f.slot, { itemKind: 'wisp_scroll', container: 'hotbar', quantity: 3, durability: 0 });
  expect(() => f.send('wisp')).toThrow('You need a staff or wand');
  f.bag.push({ itemKind: 'ash_wand', container: 'backpack', index: 0, quantity: 1, durability: 7 });
  f.send('wisp');
  f.step(16);
  expect(f.slot.quantity).toBe(3);
});
it('lets rain fall on the flower beds east of the tower steps without a farm plot', () => {
  const f = fixture();
  f.npc.health = 0;
  Object.assign(f.collision, { width: 500, height: 500, blocked: new Uint8Array(500 * 500) });
  Object.assign(f.p, { x: 481.5 * T, y: 405 * T });
  f.send('rain', undefined, { x: 481.5 * T, y: 404.5 * T, target: 0n, subject: '' });
  f.step(40);
  expect(f.castCounted).toHaveBeenCalledWith(expect.anything(), f.p.identity, 'rain', expect.anything());
  expect(f.soil.watered).toBe(false);
});

it('only credits a tower mark on impact, without hitting an NPC or teaching twice', () => {
  const f = fixture();
  const aim = { x: 460.5 * T, y: 409 * T, target: 0n, subject: 'south_dummy' };
  expect(() => f.send('fire', undefined, aim)).toThrow();
  Object.assign(f.p, { x: 465 * T, y: 409 * T });
  expect(() => f.send('fire', undefined, { ...aim, x: 465 * T })).toThrow();
  f.send('fire', undefined, aim);
  expect(f.practiceHit).not.toHaveBeenCalled();
  f.step(80);
  f.send('fire', undefined, aim);
  f.step(160);
  expect(f.practiceHit.mock.calls.map(args => args[2])).toEqual(['north_target', 'north_target']);
  expect(f.xp).toHaveBeenCalledTimes(1);
  expect(f.damage).not.toHaveBeenCalled();
});

it('charges once, retains cooldown across retries and credits the original caster for hits and burns', () => {
  const f = fixture();
  f.send('fire');
  expect(() => f.send('fire')).toThrow();
  f.step(16);
  expect(f.stats.manaCenti).toBe(3800);
  expect(f.slot.durability).toBe(9);
  expect(() => f.send('fire', 10n)).toThrow();
  expect(() => f.send('fire')).toThrow();
  f.step(52);
  expect(f.damage).toHaveBeenCalledTimes(4);
  expect(f.damage.mock.calls.every(args => args[7] === 'magic')).toBe(true);
  expect(f.castCounted.mock.calls.map(args => args.slice(1, 3))).toEqual([[f.p.identity, 'fire']]);
  expect(f.xp).toHaveBeenCalledTimes(1);
  expect(f.xp.mock.calls[0]?.slice(1)).toEqual([f.p.identity, 'magic', 10n]);
  expect(f.damage.mock.calls[0]).toContain(f.p.identity);
  expect(f.casts.size).toBe(0);
});
it('does not debit on cancellation, movement, damage or focus loss', () => {
  for (const reason of ['cancel', 'move', 'damage', 'focus']) {
    const f = fixture();
    f.send('fire');
    f.step(12);
    if (reason === 'cancel') f.send('cancel');
    if (reason === 'move') f.p.moving = true;
    if (reason === 'damage') f.stats.healthCenti--;
    if (reason === 'focus') f.slot.itemKind = 'stick';
    f.step(20);
    expect(f.casts.size).toBe(0);
    expect(f.stats.manaCenti).toBe(5000);
    expect(f.castCounted).not.toHaveBeenCalled(); expect(f.xp).not.toHaveBeenCalled();
  }
});
it('allows an untrained scroll exactly once at release, follows across chunks and expires', () => {
  const f = fixture();
  f.book.learned = false;
  Object.assign(f.slot, { itemKind: 'wisp_scroll', container: 'hotbar' });
  expect(() => f.send('wisp')).toThrow('You have not learned this spell');
  f.send('scroll');
  f.step(15);
  expect(f.slot.quantity).toBe(1);
  f.step(16);
  expect(f.slot.quantity).toBe(0); expect(f.castCounted.mock.calls[0]?.[2]).toBe('wisp');
  f.p.chunkX = 1;
  f.step(17);
  expect(f.casts.get(1n)?.chunkX).toBe(1);
  f.step(216);
  expect(f.xp).not.toHaveBeenCalled();
  expect(f.casts.size).toBe(0);
});
it('rechecks LOS and ownership and only waters confirmed dry cells', () => {
  const f = fixture();
  // Nobody to rain on: only the crops count.
  f.npc.health = 0;
  f.collision.blocked[2 * 12 + 4] = 1;
  expect(() => f.send('rain')).toThrow();
  f.collision.blocked.fill(0);
  f.send('rain');
  f.step(20);
  expect(f.soil.watered).toBe(true);
  expect(f.xp.mock.calls[0]?.slice(1)).toEqual([f.p.identity, 'magic', 5n]);
  expect(f.casts.get(1n)?.cells).toBe(16);
  const g = fixture();
  g.send('rain');
  g.step(16);
  g.crop.owner = { __identity__: 2n, toHexString: () => 'other', isEqual: () => false };
  g.step(20);
  expect(g.soil.watered).toBe(false);
  expect(g.xp).not.toHaveBeenCalled();
});
it('rejects distant targets, insufficient mana and dodged impacts', () => {
  const f = fixture();
  f.npc.x += T * 20;
  expect(() => f.send('fire')).toThrow();
  f.npc.x -= T * 20;
  f.send('fire');
  f.step(16);
  f.npc.x += T * 2;
  f.step(50);
  expect(f.damage).not.toHaveBeenCalled();
  expect(f.xp).not.toHaveBeenCalled();
  f.stats.manaCenti = 0;
  expect(() => f.send('wisp')).toThrow();
});

it('interrupts only uncommitted charges on disconnect and rejects a replay on reconnect', () => {
  const f = fixture();
  f.send('wisp');
  f.disconnect();
  expect(f.casts.size).toBe(0);
  expect(() => f.send('wisp', 10n)).toThrow();
  f.step(11);
  f.send('wisp');
  f.step(17);
  f.disconnect();
  expect(f.casts.get(1n)?.release).toBe(17n);
  expect(f.stats.manaCenti).toBe(4200);
  expect(() => f.send('wisp')).toThrow();
});

it('snapshots Firebolt perks at release and grants no XP for zero damage', () => {
  const ranks = { magic_fire_mastery: 2, magic_fire_refund: 1, magic_fire_tempo: 2 };
  const f = fixture(ranks);
  f.damage.mockReturnValue(0);
  f.send('fire');
  f.step(16);
  ranks.magic_fire_mastery = 0;
  expect(f.stats.manaCenti).toBe(3900);
  expect(f.ready('fire')).toBe(40n);
  f.step(52);
  expect(f.damage.mock.calls[0]).toContain(1800);
  expect(f.damage).toHaveBeenCalledTimes(1);
  expect(f.xp).not.toHaveBeenCalled();
});

it('reaches the outer ring only at rank three and keeps its mask through a respec', () => {
  const ranks = { magic_rain_mastery: 2 };
  const f = fixture(ranks);
  // Nobody to rain on: only the crops count.
  f.npc.health = 0;
  f.npc.x -= 2 * T;
  expect(() => f.send('rain')).toThrow();
  ranks.magic_rain_mastery = 3;
  f.send('rain');
  f.step(16);
  ranks.magic_rain_mastery = 0;
  f.step(20);
  expect(f.ready('rain')).toBe(61n);
  expect(f.casts.get(1n)?.power).toBe(1 << 14);
  expect(f.xp).toHaveBeenCalledTimes(1);
});

it('credits a focused wisp once per day across disconnects and subsequent releases', () => {
  const f = fixture({ magic_wisp_mastery: 1 });
  f.send('wisp');
  f.step(16);
  expect(f.casts.get(1n)?.expires).toBe(416n);
  f.disconnect();
  f.step(420);
  f.send('wisp');
  f.step(426);
  expect(f.xp).toHaveBeenCalledTimes(1);
  expect(f.xp.mock.calls[0]?.slice(1)).toEqual([f.p.identity, 'magic', 20n]);
  f.clock.authorityTick = BigInt(AUTHORITY_TICKS_PER_DAY);
  f.send('wisp');
  f.step(AUTHORITY_TICKS_PER_DAY + 6);
  expect(f.xp).toHaveBeenCalledTimes(2);
});

it('caps practice per enemy and plot while still applying subsequent valid casts', () => {
  for (const spell of ['fire', 'rain'] as const) {
    const f = fixture();
    f.send(spell);
    f.step(90);
    f.soil.watered = false;
    f.send(spell);
    f.step(150);
    if (spell === 'fire') expect(f.damage).toHaveBeenCalledTimes(8);
    else expect(f.soil.watered).toBe(true);
    expect(f.xp).toHaveBeenCalledTimes(1);
  }
});

const FIRE = spellBook(bootstrapContentRegistry()).spells.get('fire')!, LIGHT = spellBook(bootstrapContentRegistry()).spells.get('wisp')!;
/** A light that needs a target: it shows how each kind of target is read. */
const aimed = (target: SpellContentDefinition['target'], change: Partial<SpellContentDefinition> = {}): SpellContentDefinition =>
  ({ ...LIGHT, id: 'spell:aimed', order: 900, target, learn: { skill: 'aimed' }, scroll: 'item:none', ...change });

it('has one behaviour for each kind of spell', () => {
  expect(Object.keys(SPELL_BEHAVIOURS).sort()).toEqual(Object.keys(SPELL_KINDS).sort());
});
it('casts a new spell of a known kind from its row alone, for as long as its skill is trained', () => {
  const spark: SpellContentDefinition = { ...FIRE, id: 'spell:dart', order: 150, castTicks: 2, cooldownTicks: 16, price: { manaCenti: 800 },
    numbers: { damageCenti: 300, damagePerIntCenti: 50, speed: 24 }, training: [], learn: { skill: 'magic_spark' } };
  const ranks: Record<string, number> = {}, f = fixture(ranks, [spark]);
  expect(() => f.send('dart')).toThrow('You have not learned this spell');
  ranks['magic_spark'] = 1;
  f.send('dart');
  f.step(12);
  expect(f.casts.get(1n)).toMatchObject({ release: 12n, power: 800 });
  expect([f.stats.manaCenti, f.ready('dart')]).toEqual([4200, 28n]);
  f.step(60);
  // It does not burn: one hit and it is over.
  expect(f.damage).toHaveBeenCalledTimes(1);
  expect(f.casts.size).toBe(0);
});
it('reads a point, a direction, a friend, a fallen enemy, an object and a choice', () => {
  const at = (target: SpellContentDefinition['target']) => fixture({ aimed: 1 }, [aimed(target)]);
  const range = 48, cast = (f: ReturnType<typeof at>, more: Parameters<typeof f.send>[2]) => {
    f.send('aimed', undefined, more); f.step(16); const { aimX, aimY, target, subject, release } = f.casts.get(1n) ?? {};
    expect(release).toBe(16n); return [Number(aimX) / T, Number(aimY) / T, target, subject];
  };
  const tile = { kind: 'tile', range, prompt: 'a place' } as const;
  expect(cast(at(tile), { x: T * 4.1, y: T * 2.9 })).toEqual([4.5, 2.5, 0n, '']);
  expect(() => at(tile).send('aimed', undefined, { x: T * 9 })).toThrow('Too far away');
  expect(cast(at({ kind: 'direction', range, prompt: 'a direction' }), { x: T * 9, y: T * 2.5 })).toEqual([5.5, 2.5, 0n, '']);
  const friendly = { kind: 'friend', range, prompt: 'yourself or a friend' } as const, f = at(friendly), subject = f.friend.identity.toHexString();
  expect(cast(f, { subject })).toEqual([4.5, 2.5, 0n, subject]);
  expect(cast(at(friendly), {})).toEqual([2.5, 2.5, 0n, '']);
  f.friend.x = T * 9; f.step(400); expect(() => f.send('aimed', undefined, { subject })).toThrow('Too far away');
  f.friend.spaceId = 7; expect(() => f.send('aimed', undefined, { subject })).toThrow('Nobody there to help');
  expect(() => f.send('aimed', undefined, { subject: 'nobody' })).toThrow('Nobody there to help');
  const fallen = at({ kind: 'fallen', range, prompt: 'a fallen enemy' });
  expect(() => fallen.send('aimed')).toThrow('Aim at an enemy that fell just now');
  fallen.npc.health = 0; expect(cast(fallen, {})).toEqual([5.5, 2.5, 5n, '']);
  fallen.step(400); expect(() => fallen.send('aimed')).toThrow('Aim at an enemy that fell just now');
  const object = at({ kind: 'object', range, prompt: 'a campfire', objects: ['campfire'] });
  expect(cast(object, { target: 9n })).toEqual([4.5, 2.5, 9n, '']);
  object.step(400); object.placed.kind = 'chest'; expect(() => object.send('aimed', undefined, { target: 9n })).toThrow('Aim at a campfire');
  expect(cast(at({ kind: 'chosen' }), { subject: 'lodestone:3' })).toEqual([2.5, 2.5, 0n, 'lodestone:3']);
});
it('takes the items a spell costs at the release, and none when it is broken off', () => {
  const f = fixture({ aimed: 1 }, [aimed({ kind: 'self' }, { price: { manaCenti: 100, items: [{ item: 'item:essence', count: 3 }] } })]);
  expect(() => f.send('aimed')).toThrow('You lack what Wisp Light costs');
  f.bag.push(...[2, 4].map((quantity, index) => ({ itemKind: 'essence', container: 'backpack', index, quantity, durability: 0 })));
  const held: number[] = []; f.wrote(row => { const cell = f.bag.find(entry => entry.index === row.index)!; Object.assign(cell, row); held.push(row.quantity); });
  f.send('aimed'); f.send('cancel'); f.step(20); expect(held).toEqual([]);
  f.send('aimed'); f.step(26); expect(held).toEqual([0, 3]);
});

it('opens an ingredient when the spell goes off, and it lasts for its number of casts', () => {
  const f = fixture({ aimed: 1 }, [aimed({ kind: 'self' }, { price: { manaCenti: 100, ingredient: { item: 'item:storm_glass', casts: 3 } } })]);
  const pile = f.supplies.find(({ itemKind }) => itemKind === 'storm_glass')!.index;
  const state = () => [f.supplies[pile]!.quantity, f.spellRows.get('caster:aimed')?.castsLeft ?? 0];
  const cast = () => { f.send('aimed'); f.step(Number(f.clock.authorityTick) + 60); return state(); };
  f.supplies[pile] = { ...f.supplies[pile]!, quantity: 2 };
  // Broken off by the caster, by a step and by a hit.
  f.send('aimed'); f.send('cancel'); f.step(20); expect(state()).toEqual([2, 0]);
  f.send('aimed'); f.p.x += 1; f.step(40); expect(state()).toEqual([2, 0]);
  f.send('aimed'); f.stats.healthCenti -= 1; f.step(60); expect(state()).toEqual([2, 0]);
  expect(f.stats.manaCenti).toBe(5000);
  expect([cast(), cast(), cast(), cast()]).toEqual([[1, 2], [1, 1], [1, 0], [0, 2]]);
  // The open one goes on with none carried; after it there is nothing to cast with, and no Mana is taken for it.
  expect([cast(), cast()]).toEqual([[0, 1], [0, 0]]);
  const mana = f.stats.manaCenti;
  expect(() => f.send('aimed')).toThrow('Wisp Light needs Storm Glass');
  // One that is given away during the charge breaks the spell off.
  f.supplies[pile] = { ...f.supplies[pile]!, itemKind: 'storm_glass', quantity: 1 };
  f.send('aimed'); f.supplies[pile] = { ...f.supplies[pile]!, quantity: 0 }; f.step(Number(f.clock.authorityTick) + 60);
  expect([f.stats.manaCenti, ...state()]).toEqual([mana, 0, 0]);
});
it('asks for no ingredient and opens none in a delve or from a scroll', () => {
  const row = (scroll: string) => aimed({ kind: 'self' }, { price: { manaCenti: 100, ingredient: { item: 'item:storm_glass', casts: 3 } }, scroll: scroll as never });
  const f = fixture({ aimed: 1 }, [row('item:none')]); f.supplies.length = 0; f.delve.caster = { id: 3n };
  f.send('aimed'); f.step(20); expect(f.casts.get(1n)?.release).toBe(16n); expect(f.spellRows.get('caster:aimed')?.castsLeft).toBe(0);
  const s = fixture({}, [row('item:storm_scroll')]); s.supplies.length = 0; Object.assign(s.slot, { itemKind: 'storm_scroll', container: 'hotbar', index: 0 });
  s.send('scroll'); s.step(20); expect([s.casts.get(1n)?.release, s.slot.quantity]).toEqual([16n, 0]);
});
it('has the ingredient and its casts of the list for each spell, and leaves the first spells and travel without', () => {
  const rows = [...bootstrapContentRegistry().spells.values()], of = (row: SpellContentDefinition) => row.id.slice('spell:'.length);
  expect(Object.fromEntries(rows.flatMap(row => row.price.ingredient ? [[of(row), [row.price.ingredient.item.slice('item:'.length), row.price.ingredient.casts]]] : []))).toEqual({
    frost_shard: ['charged_dust', 20], charge: ['charged_dust', 1], ice_path: ['charged_dust', 1],
    ward: ['moon_powder', 1], root_snare: ['moon_powder', 20], thunderclap: ['storm_glass', 20], chain_lightning: ['storm_glass', 20],
    flame_burst: ['ember_phial', 20], flame_wall: ['ember_phial', 20], daybreak: ['moon_oil', 10],
    thunderhead: ['bottled_storm', 10], ember_storm: ['cinder_heart', 10], harvest_moon: ['full_moon_draught', 1],
    // The books of charms.
    root_bridge: ['moon_powder', 5], fair_wind: ['charged_dust', 5], arrow_shell: ['storm_glass', 10], mist_veil: ['moon_powder', 5], stone_skin: ['moon_powder', 10],
    chain_of_light: ['moon_oil', 20], mirror: ['moon_powder', 10], spirit_friend: ['moon_oil', 5], quake: ['cinder_heart', 20], starfall: ['full_moon_draught', 15],
  });
  expect(rows.filter(row => !row.price.ingredient).map(of).sort()).toEqual(['blink', 'calm', 'fire', 'hanging_lantern', 'hearth_recall', 'kindle', 'lift', 'mark', 'mend', 'portal',
    'quicken_growth', 'rain', 'recall', 'snare_trap', 'spark', 'taunt', 'warm_breeze', 'wisp']);
});

it('hurts nobody in Willowharbour and still lights the way there', () => {
  const f = fixture(), at = (tileX: number) => { f.p.x = (tileX + .5) * T; f.p.y = 400.5 * T; f.npc.x = f.p.x + 3 * T; f.npc.y = f.p.y; };
  at(220);
  expect(() => f.send('fire')).toThrow('No magic that harms works in Willowharbour');
  // From outside onto the island.
  at(60); f.npc.x = 65.5 * T;
  expect(() => f.send('fire')).toThrow('No magic that harms works in Willowharbour');
  // An enemy that flees onto the island burns no longer.
  at(58); f.collision.width = f.collision.height = 500; f.collision.blocked = new Uint8Array(500 * 500);
  f.send('fire'); f.step(24); const hits = f.damage.mock.calls.length; expect(hits).toBeGreaterThan(0);
  f.npc.x = 70 * T; f.step(60); expect(f.damage).toHaveBeenCalledTimes(hits);
  at(100); f.send('wisp'); f.step(70); expect(f.casts.get(1n)?.release).toBe(66n);
});
it('works in the caster’s own delve without touching the locked bag or teaching anything', () => {
  const f = fixture();
  f.delve.caster = { id: 3n }; f.delve.enemy = { runId: 3n };
  f.p.spaceId = f.npc.spaceId = 40_000;
  f.send('fire'); f.step(52);
  expect(f.delveDamage).toHaveBeenCalledTimes(4);
  expect(f.damage).not.toHaveBeenCalled();
  expect([f.stats.manaCenti, f.slot.durability]).toEqual([3800, 10]);
  f.send('wisp'); f.step(60);
  expect(f.xp).not.toHaveBeenCalled();
  f.slot.itemKind = 'wisp_scroll'; expect(() => f.send('scroll')).toThrow('descent_inventory_locked');
  f.slot.itemKind = 'aether_primer'; expect(() => f.send('learn')).toThrow('descent_inventory_locked');
  Object.assign(f.slot, { itemKind: 'ash_wand' }); f.step(200);
  // Neither the enemies of another run nor those behind a wall.
  f.delve.enemy = { runId: 4n }; expect(() => f.send('fire')).toThrow('Blocked');
  f.delve.enemy = { runId: 3n }; f.collision.blocked[2 * 12 + 4] = 1; expect(() => f.send('fire')).toThrow('Blocked');
});

const RANKS = { magic_fire_mastery: 1, magic_fire_refund: 1, magic_fire_kindle: 1, magic_storm_spark: 1, magic_rain_mastery: 1, magic_rain_refund: 1,
  magic_rain_quicken: 1, magic_rain_frost_shard: 1, magic_wisp_mastery: 1, magic_wisp_refund: 1, magic_wisp_mend: 1 };
it('lights a fire and feeds it once in five minutes', () => {
  const f = fixture(RANKS), cast = () => { f.stats.manaCenti = 5000; f.send('kindle', f.clock.authorityTick, { target: 9n }); f.step(Number(f.clock.authorityTick) + 20); };
  cast();
  expect([f.placed.lit, f.fire.burnTicksLeft, f.fire.burningKind]).toEqual([true, 3000, 'plank']);
  f.step(400);
  expect(cast).toThrow('This fire was fed a short while ago');
  // Out again: it can be lit, but takes no more fuel.
  f.placed.lit = false;
  cast();
  expect([f.placed.lit, f.fire.burnTicksLeft]).toEqual([true, 3000]);
  f.step(7000);
  cast();
  expect(f.fire.burnTicksLeft).toBe(6000);
  // What holds no fuel, such as a torch, is only lit.
  f.fire.placeableId = 0n;
  f.step(14_000);
  expect(cast).toThrow('It burns already');
});
it('lets a spark jump to the next enemy, and twice as far to a wet one', () => {
  const f = fixture(RANKS), other = { ...f.npc, id: 6n, x: f.npc.x + T * 5 }, third = { ...f.npc, id: 7n, x: f.npc.x + T * 2, health: 0 };
  f.others.push(other, third);
  f.send('spark');
  f.step(20);
  expect(f.damage.mock.calls.map(call => [(call[1] as { id: bigint }).id, call[3]])).toEqual([[5n, 800]]);
  f.states.set('npc:6|wet', { id: 'npc:6|wet', subject: 'npc:6', kind: 'wet', until: 1000n } as never);
  f.step(60);
  f.send('spark');
  f.step(80);
  expect(f.damage.mock.calls.slice(1).map(call => [(call[1] as { id: bigint }).id, call[3]])).toEqual([[5n, 800], [6n, 400]]);
});
it('writes down whom a spark struck, for the painter', () => {
  const f = fixture(RANKS);
  f.others.push({ ...f.npc, id: 6n, x: f.npc.x + T });
  f.send('spark');
  f.step(15);
  expect(f.casts.get(1n)).toMatchObject({ release: 14n, impact: 15n, cells: 2, subject: '5,6' });
});
it('makes enemies wet with rain, which puts out their burning and slows them more in the cold', () => {
  const f = fixture(RANKS);
  f.send('rain');
  f.step(50);
  expect(f.states.get('npc:5|wet')).toMatchObject({ kind: 'wet', subject: 'npc:5' });
  f.send('fire');
  f.step(100);
  expect(f.damage).toHaveBeenCalledTimes(1);
  f.send('frost_shard');
  f.step(130);
  expect(f.states.get('npc:5|slowed')).toMatchObject({ amount: 70 });
  f.step(500);
  expect(f.states.size).toBe(0);
  f.stats.manaCenti = 5000;
  f.send('frost_shard');
  f.step(530);
  expect(f.states.get('npc:5|slowed')).toMatchObject({ amount: 40, until: f.states.get('npc:5|slowed')!.since + 80n });
  expect(enemyPace({ spell_state: { id: { find: (id: string) => f.states.get(id) ?? null } } } as never, 5n, 530n)).toBe(60);
});
it('puts out open fires with rain, and needs something to rain on', () => {
  const f = fixture();
  f.soil.watered = true; f.soil.wateredAtTick = 10n;
  f.placed.lit = true;
  const there = { x: T * 4.5, y: T * 2.5 };
  f.send('rain', 10n, there);
  f.step(50);
  expect(f.placed.lit).toBe(false);
  f.npc.x = T * 10.5;
  f.step(100);
  expect(() => f.send('rain', 100n, there)).toThrow('Rain needs dry crops of yours, a fire or an enemy there');
});
it('mends a friend a part each second, and stops when they are whole or leave', () => {
  const f = fixture(RANKS);
  f.send('mend');
  f.step(22 + 60);
  expect(f.stats.healthCenti).toBe(1900);
  f.step(300);
  expect([f.stats.healthCenti, f.states.size]).toEqual([2800, 0]);
  f.stats.healthCenti = 9_900; f.stats.manaCenti = 5000;
  f.send('mend');
  f.step(600);
  expect(f.stats.healthCenti).toBe(10_000);
  expect(() => f.send('mend')).toThrow('Nothing to mend there');
  // Oneself once and a friend twice as much, each once a day.
  f.stats.healthCenti = 1000; f.stats.manaCenti = 5000;
  f.send('mend', 600n, { subject: f.friend.identity.toHexString() });
  f.step(900);
  expect(f.xp.mock.calls.map(call => call[3])).toEqual([15n, 30n]);
});
it('grows a crop one stage a day on wet soil only, and fruit trees at the last rank', () => {
  const ranks: Record<string, number> = { ...RANKS }, f = fixture(ranks), whole = cropDefinition('beetroot')!.growthTicks;
  const cast = () => { f.stats.manaCenti = 5000; f.send('quicken_growth'); f.step(Number(f.clock.authorityTick) + 100); };
  expect(cast).toThrow('The soil is dry. Water it first');
  f.soil.watered = true; f.soil.wateredAtTick = 10n;
  cast();
  expect(f.crop.growthTicks).toBeGreaterThanOrEqual(whole / 4n);
  expect(f.crop.growthTicks).toBeLessThan(whole / 4n + 100n);
  expect(f.casts.size).toBe(0);
  expect(cast).toThrow('Not yet — it grew by magic recently');
  ranks['magic_rain_quicken'] = 3;
  f.trees.push({ id: 1n, tileX: 5, tileY: 1, depleted: false, growthStage: 1, regrowthProgress: 6, fruitReadyAtTick: 0n },
    { id: 2n, tileX: 6, tileY: 2, depleted: false, growthStage: 3, regrowthProgress: 24, fruitReadyAtTick: 9_000n });
  cast();
  expect(f.trees.map(({ growthStage, regrowthProgress, fruitReadyAtTick }) => [growthStage, regrowthProgress, fruitReadyAtTick])).toEqual([[2, 15, 0n], [3, 24, 8_000n]]);
});
it('leaves out steps of a slowed enemy evenly', () => {
  const db = { spell_state: { id: { find: (id: string) => id.endsWith('|slowed') ? { amount: 40, until: 1000n } : null } } } as never;
  expect(Array.from({ length: 100 }, (_, tick) => Number(enemySteps(db, 5n, BigInt(tick)))).reduce((a, b) => a + b)).toBe(60);
});

const LATE = { ...RANKS, magic_fire_tempo: 1, magic_fire_recovery: 1, magic_fire_flame_burst: 1, magic_fire_ember_storm: 1, magic_storm_focused_mind: 1, magic_storm_thunderclap: 1,
  magic_storm_chain_lightning: 1, magic_rain_root_snare: 1, magic_wisp_deep_well: 1, magic_wisp_ward: 1 };
const struck = (f: ReturnType<typeof fixture>) => f.damage.mock.calls.map(call => Number((call[1] as { id: bigint }).id));
it('burns up to four enemies in the ring of a Flame Burst, and lights the fire that stands in it', () => {
  const f = fixture(LATE);
  for (const [i, away] of [1, -1, 1.5, 2, 5].entries()) f.others.push({ ...f.npc, id: BigInt(6 + i), x: f.npc.x + T * away });
  f.send('flame_burst');
  f.step(60);
  expect(struck(f)).toEqual([5, 6, 7, 8]);
  expect(f.placed.lit).toBe(true);
  // One lesson a day for each enemy.
  expect(f.xp.mock.calls.map(call => call[3])).toEqual([80n]);
});
it('throws back all round with Thunderclap, fells the wet and shakes ripe fruit down', () => {
  const f = fixture(LATE);
  f.npc.x = f.p.x + T;
  f.others.push({ ...f.npc, id: 6n, x: f.p.x - T }, { ...f.npc, id: 7n, x: f.p.x + T * 2 });
  f.wardens.add(7n);
  for (const id of [5, 7]) f.states.set(`npc:${id}|wet`, { id: `npc:${id}|wet`, subject: `npc:${id}`, kind: 'wet', until: 1000n } as never);
  f.trees.push({ id: 1n, tileX: 3, tileY: 1, depleted: false, growthStage: 3, regrowthProgress: 24, fruitReadyAtTick: 0n });
  f.send('thunderclap');
  f.step(16);
  expect(struck(f)).toEqual([5, 6, 7]);
  expect(f.pushEnemy.mock.calls.map(call => [call[1], call[3]])).toEqual([[5n, 2], [6n, 2], [7n, 2]]);
  expect(f.shakeFruit).toHaveBeenCalledTimes(1);
  expect([5n, 6n, 7n].map(id => enemyHeld(f.db, id, 16n))).toEqual([true, false, false]);
  expect(enemyHeld(f.db, 5n, 60n)).toBe(false);
  expect(f.casts.get(1n)?.subject ?? ',5,6,7').toBe(',5,6,7');
});
it('does not push away an enemy that roots hold', () => {
  const f = fixture(LATE); f.npc.x = f.p.x + T;
  f.states.set('npc:5|held', { id: 'npc:5|held', subject: 'npc:5', kind: 'held', until: 1000n } as never);
  f.send('thunderclap');
  f.step(16);
  expect(struck(f)).toEqual([5]);
  expect(f.pushEnemy).not.toHaveBeenCalled();
});
it('holds up to three enemies in roots without hurting them, but no warden', () => {
  const f = fixture(LATE);
  f.others.push({ ...f.npc, id: 6n, x: f.npc.x + T }, { ...f.npc, id: 7n, x: f.npc.x - T }, { ...f.npc, id: 8n, x: f.npc.x + T * 1.2 });
  f.wardens.add(6n);
  f.send('root_snare');
  f.step(40);
  expect([5n, 6n, 7n, 8n].map(id => enemyHeld(f.db, id, 40n))).toEqual([true, false, true, false]);
  expect(enemyHeld(f.db, 5n, 70n)).toBe(false);
  expect(f.damage).not.toHaveBeenCalled();
  f.step(300); f.stats.manaCenti = 5000;
  expect(() => f.send('root_snare', 300n, { x: f.p.x, y: T * 8.5 })).toThrow('No enemy stands there');
});
it('wards someone against the next blows, until it is used up or over', () => {
  const f = fixture(LATE);
  f.send('ward', 10n, { subject: f.friend.identity.toHexString() });
  f.step(20);
  const row = () => f.states.get(`player:${f.friend.identity.toHexString()}|warded`);
  expect(row()).toMatchObject({ amount: 2000 });
  const blow = (damage: number, tick = 30n) => throughWard(f.db, f.friend.identity as never, damage, tick);
  expect([blow(0), blow(1500), row()?.amount, blow(900), row(), blow(900)]).toEqual([0, 0, 500, 400, undefined, 900]);
  f.stats.manaCenti = 5000; f.step(400);
  f.send('ward', 400n, { subject: '' });
  f.step(700);
  expect(f.states.size).toBe(0);
});
it('burns whoever stands in the wall of flames once a second, four times at most, and rain puts it out', () => {
  const f = fixture(LATE); f.know('flame_wall');
  // The wall stands across the way: the second enemy is on it, the third behind it.
  f.others.push({ ...f.npc, id: 6n, y: f.npc.y + T * 2 }, { ...f.npc, id: 7n, x: f.npc.x + T * 2 });
  f.send('flame_wall');
  f.step(60);
  expect(new Set(struck(f))).toEqual(new Set([5, 6]));
  f.step(200);
  expect([5, 6, 7].map(id => struck(f).filter(other => other === id).length)).toEqual([4, 4, 0]);
  f.step(400); f.stats.manaCenti = 5000; f.damage.mockClear();
  f.send('flame_wall');
  f.step(425);
  const before = struck(f).length;
  f.sky.raining = true;
  f.step(500);
  expect(struck(f).length).toBe(before);
  f.step(900); f.stats.manaCenti = 5000;
  expect(() => f.send('flame_wall', 900n)).toThrow('It rains. The flames would go out at once');
});
it('shows where each strike of a storm will fall before it falls, and spreads them over the enemies', () => {
  const f = fixture(LATE); f.know('thunderhead');
  f.others.push({ ...f.npc, id: 6n, x: f.npc.x + T * 1.8 });
  f.send('thunderhead');
  let seen = 0;
  for (let tick = 11; tick < 260; tick += 1) {
    f.step(tick);
    const strikes = readStrikes(f.casts.get(1n)?.subject ?? '');
    if (strikes.length > seen) { seen = strikes.length; expect(strikes.at(-1)).toMatchObject({ tick: tick + 4, npc: '' }); }
  }
  expect(seen).toBe(4);
  expect(struck(f).sort()).toEqual([5, 5, 6, 6]);
});
it('lets an enemy step out from under a strike', () => {
  const f = fixture(LATE);
  f.send('ember_storm');
  for (let tick = 11; tick < 200; tick += 1) { f.step(tick); if (readStrikes(f.casts.get(1n)?.subject ?? '').length === 1) f.npc.x = T * 11; }
  expect(f.damage).not.toHaveBeenCalled();
});
it('fills a storm jar with Charge, and says why it cannot', () => {
  const f = fixture({ ...LATE, magic_storm_charge: 2 });
  f.npc.x = T * 4.5;
  f.chargeJars.mockReturnValue({ standing: 0, filled: [] });
  expect(() => f.send('charge')).toThrow('Aim at a storm jar');
  f.chargeJars.mockReturnValue({ standing: 1, filled: [] });
  expect(() => f.send('charge')).toThrow('This jar is full');
  f.chargeJars.mockReturnValue({ standing: 1, filled: [3] });
  f.send('charge'); f.chargeJars.mockClear();
  f.step(80);
  const applied = f.chargeJars.mock.calls.filter(call => call[5]);
  expect(applied).toHaveLength(1);
  expect(applied[0]!.slice(2, 5)).toEqual([{ x: f.npc.x, y: f.npc.y }, 0, expect.objectContaining({ jars: 1, jarTicks: 1800 })]);
});
it('fills two jars where a Thunderhead gathers, once', () => {
  const f = fixture(LATE); f.know('thunderhead');
  f.send('thunderhead');
  f.step(200);
  expect(f.chargeJars).toHaveBeenCalledTimes(1);
  expect(f.chargeJars.mock.calls[0]!.slice(4)).toEqual([expect.objectContaining({ jars: 2, jarTicks: 1200 }), true]);
});
it('lets a Harvest Moon shine once a season, by night, on the crops that stand there', () => {
  const f = fixture({ ...LATE, magic_rain_harvest_moon: 1 }); f.stats.manaCenti = 9000;
  f.sky.moon = false;
  expect(() => f.send('harvest_moon')).toThrow('The moon is not up');
  f.sky.moon = true;
  f.crop.owner = { ...f.friend.identity, __identity__: 2n } as never;
  expect(() => f.send('harvest_moon')).toThrow('No crops of yours grow here');
  f.crop.owner = f.p.identity;
  f.send('harvest_moon');
  f.step(100);
  const shines = (tileX: number, tileY: number, plantedAtTick = 0n, tick = 100n, mine = true) => moonlitCrop(f.db, { spaceId: TOPSIDE_SPACE_ID, tileX, tileY, plantedAtTick }, tick, () => mine);
  expect([shines(5, 2), shines(7, 7), shines(8, 2), shines(5, 2, 95n), shines(5, 2, 0n, 100n, false), shines(5, 2, 0n, 200_000n)]).toEqual([true, true, false, false, false, false]);
  f.step(800); f.stats.manaCenti = 9000;
  expect(() => f.send('harvest_moon')).toThrow('once a season');
  f.clock.authorityTick += BigInt(AUTHORITY_TICKS_PER_DAY * DAYS_PER_SEASON);
  expect(() => f.send('harvest_moon')).not.toThrow();
  // A season of long days is ten hours of play: then it is once a night, and back at the old length the season counts again.
  const day = 200n * 1_200n, shine = () => { f.casts.clear(); f.stats.manaCenti = 9000; f.send('harvest_moon'); f.step(Number(f.clock.authorityTick) + 100); };
  f.step(Number(f.clock.authorityTick) + 100); f.sky.lead = changedPace(0n, f.clock.authorityTick, 200);
  f.clock.authorityTick += day; expect(shine).not.toThrow(); f.clock.authorityTick += 900n; expect(shine).toThrow('once a night');
  f.clock.authorityTick += day; expect(shine).not.toThrow();
  f.sky.lead = changedPace(f.sky.lead, f.clock.authorityTick, 46); f.clock.authorityTick += BigInt(AUTHORITY_TICKS_PER_DAY * DAYS_PER_SEASON); expect(shine).not.toThrow();
});
it('freezes a path over water for 20 seconds and brings ashore whoever is still on it then', () => {
  const f = fixture({ ...LATE, magic_rain_ice_path: 1 });
  f.iceTiles.mockReturnValueOnce([]);
  expect(() => f.send('ice_path')).toThrow('No river or lake lies there');
  expect(f.casts.size).toBe(0);
  f.send('ice_path');
  f.step(30);
  const cast = [...f.casts.values()][0]!, now = f.clock.authorityTick;
  expect(cast.subject).toBe('5:2,6:2');
  expect(cast.expires - cast.impact).toBe(400n);
  expect(icePaths(f.db, TOPSIDE_SPACE_ID, now)).toEqual(['5:2,6:2']);
  expect(icePaths(f.db, 30_001, now)).toEqual([]);
  // It carries people until the very tick it goes, also when its caster has left.
  f.step(Number(cast.expires) - 1);
  expect(icePaths(f.db, TOPSIDE_SPACE_ID, f.clock.authorityTick)).toHaveLength(1);
  expect(f.swimAshore).not.toHaveBeenCalled();
  f.step(Number(cast.expires));
  expect(icePaths(f.db, TOPSIDE_SPACE_ID, f.clock.authorityTick)).toEqual([]);
  expect(f.swimAshore.mock.calls.map(call => call.slice(1))).toEqual([[TOPSIDE_SPACE_ID, [{ x: 5, y: 2 }, { x: 6, y: 2 }]]]);
  f.step(Number(cast.expires) + 50);
  expect(f.swimAshore).toHaveBeenCalledTimes(1);
});
it('harms only the undead with Daybreak', () => {
  const f = fixture(LATE); f.know('daybreak');
  f.others.push({ ...f.npc, id: 6n, kind: 'rogue_skeleton_archer' });
  f.send('daybreak');
  f.step(60);
  expect(struck(f)).toEqual([6]);
});
it.each([['flame_wall', 24], ['thunderhead', 26], ['daybreak', 20]] as const)('lets nobody read the book of %s below Magic level %i', (spell, level) => {
  const f = fixture(), node = skillNodesForTrack('magic').find(({ id }) => id === spellBook(bootstrapContentRegistry()).spells.get(spell)!.icon);
  // The book asks for what the skill of the spell asks for.
  expect(node?.requiresLevel).toBe(level);
  f.slot.itemKind = `${spell}_book`;
  f.sky.magicLevel = level - 1;
  expect(() => f.send('learn')).toThrow(`You need Magic level ${level} to read `);
  expect([f.slot.quantity, f.spellRows.get(`caster:${spell}`)]).toEqual([1, undefined]);
  f.sky.magicLevel = level;
  f.send('learn');
  expect([f.slot.quantity, f.spellRows.get(`caster:${spell}`)?.learned]).toEqual([0, true]);
});
it('teaches only its own spell from a book, and never the spells of the primer', () => {
  const f = fixture();
  f.book.learned = false;
  f.slot.itemKind = 'thunderhead_book';
  f.send('learn');
  expect(f.book.learned).toBe(false);
  expect([...f.spellRows.values()].filter(row => row.learned).map(row => row.spell)).toEqual(['thunderhead']);
  f.slot.itemKind = 'ash_wand'; f.slot.quantity = 1;
  f.step(12);
  expect(() => f.send('fire')).toThrow('You have not learned this spell');
});

it('takes a spell ingredient from a carried pouch before the bag, and falls back to the bag when the pouch is empty', () => {
  const f = fixture(LATE);
  f.stats.manaCenti = 20_000;
  const bagIndex = f.supplies.findIndex((row) => row.itemKind === 'storm_glass');
  f.supplies[bagIndex]!.quantity = 3;
  f.pouch.push({ itemKind: 'storm_glass', quantity: 2 });

  // First cast opens one Storm Glass from the pouch (19 casts left); the bag keeps all 3.
  f.send('thunderclap');
  f.step(60);
  expect(f.pouch[0]!.quantity).toBe(1);
  expect(f.supplies[bagIndex]!.quantity).toBe(3);
  expect(f.spellRows.get('caster:thunderclap')?.castsLeft).toBe(19);

  // Second cast uses the already-opened casts and touches neither pouch nor bag.
  f.clock.authorityTick += 400n;
  f.send('thunderclap');
  f.step(Number(f.clock.authorityTick) + 60);
  expect(f.pouch[0]!.quantity).toBe(1);
  expect(f.supplies[bagIndex]!.quantity).toBe(3);
  expect(f.spellRows.get('caster:thunderclap')?.castsLeft).toBe(18);

  // When the pouch runs out and castsLeft hits 0, the next cast falls back to the bag.
  f.pouch[0]!.quantity = 0;
  f.spellRows.get('caster:thunderclap')!.castsLeft = 0;
  f.clock.authorityTick += 400n;
  f.send('thunderclap');
  f.step(Number(f.clock.authorityTick) + 60);
  expect(f.supplies[bagIndex]!.quantity).toBe(2);
  expect(f.spellRows.get('caster:thunderclap')?.castsLeft).toBe(19);

  // In a delve, neither pouch nor bag is touched even with 0 casts left.
  f.pouch[0]!.quantity = 1;
  f.spellRows.get('caster:thunderclap')!.castsLeft = 0;
  f.delve.caster = { id: 1n };
  f.clock.authorityTick += 400n;
  f.send('thunderclap');
  f.step(Number(f.clock.authorityTick) + 60);
  expect(f.pouch[0]!.quantity).toBe(1);
  expect(f.supplies[bagIndex]!.quantity).toBe(2);
});

it('calls only one eligible enemy for four seconds without a staff, damage or a reveal', () => {
  for (const inDelve of [false, true]) {
    const f = fixture();
    f.slot.quantity = 0;
    if (inDelve) { f.delve.caster = { id: 8n }; f.delve.enemy = { runId: 8n }; }
    expect(() => f.send('taunt')).toThrow('not learned');
    f.know('taunt');
    expect(() => f.send('taunt', undefined, { target: 0n })).toThrow('Aim at an enemy');
    f.send('taunt'); f.step(16);
    const state = f.states.get('npc:5|taunted')!;
    expect(state.until - state.since).toBe(80n);
    expect(f.ready('taunt')).toBe(state.since + 240n);
    const caster = { identity: state.owner };
    expect(challengedBy(f.db, 5n, [caster], state.until - 1n)).toBe(caster);
    expect(challengedBy(f.db, 5n, [], state.since)).toBeUndefined();
    expect(challengedBy(f.db, 5n, [caster], state.until)).toBeUndefined();
    expect(challengedBy(f.db, 6n, [caster], state.since)).toBeUndefined();
    expect([...f.states.keys()]).toEqual(['npc:5|taunted']);
    expect(f.stats.manaCenti).toBe(5000);
    expect(f.damage).not.toHaveBeenCalled();
    expect(f.delveDamage).not.toHaveBeenCalled();
  }
});

it('leaves the Warden and the Delve guardian alone', () => {
  const f = fixture();
  f.know('taunt');
  f.npc.kind = 'caldera_warden';
  expect(() => f.send('taunt')).toThrow('ignores');
  f.delve.caster = Object.assign({ id: 8n }, { roomKind: 'boss' });
  f.delve.enemy = { runId: 8n };
  expect(() => f.send('taunt')).toThrow('ignores');
});

it('sets a single-use trap on empty ground, checks the caster and holds only one enemy', () => {
  const f = fixture();
  f.slot.quantity = 0;
  expect(() => f.send('snare_trap')).toThrow('not learned');
  f.know('snare_trap');
  expect(() => f.send('snare_trap')).toThrow('12 Dexterity');
  f.attributes.dex = 12;
  expect(() => f.send('snare_trap')).toThrow('11 Constitution');
  f.attributes.con = 11;
  const x = f.npc.x;
  f.npc.x += T * 2;
  f.send('snare_trap', undefined, { x });
  f.step(30);
  expect(f.states.size).toBe(0);
  f.npc.x = x;
  f.others.push({ ...f.npc, id: 6n, x: x + 1 });
  f.step(40);
  const state = f.states.get('npc:5|held')!;
  expect(state.until - state.since).toBe(40n);
  expect(f.states.size).toBe(1);
  expect(f.damage).not.toHaveBeenCalled();
  expect(f.stats.manaCenti).toBe(4200);
  f.step(100);
  expect(enemyHeld(f.db, 5n, 100n)).toBe(false);
  expect(enemyHeld(f.db, 6n, 100n)).toBe(false);
});
