vi.mock('spacetimedb/server', () => import('spacetimedb'));
import { expect, it, vi } from 'vitest';
import {
  activeEquipmentSlotAccepts,
  bootstrapContentRegistry,
  AUTHORITY_TICKS_PER_DAY,
  cropDefinition,
  TILE_SIZE_FIXED as T,
  TOPSIDE_SPACE_ID,
} from '@orchard/sim';
import { interruptMagic, requestMagic, stepMagic } from './overworld-magic.js';
import type { MagicServices, WorldReducerContext } from './index.js';

function fixture(ranks: Record<string, number> = {}) {
  const xp = vi.fn();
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
  type SpellRow = ReturnType<WorldReducerContext['db']['character_spell']['insert']>;
  const spellRows = new Map<string, SpellRow>();
  const saveSpell = (row: SpellRow) => { spellRows.set(row.id, row); return row; };
  const clock = { authorityTick: 10n };
  const casts = new Map<bigint, ReturnType<WorldReducerContext['db']['magic_cast']['insert']>>();
  type Cast = NonNullable<ReturnType<WorldReducerContext['db']['magic_cast']['id']['find']>>;
  const npc = { id: 5n, x: T * 5.5, y: p.y };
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
      player_position: identity(p),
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
      world_npc: { id: { find: () => npc } },
      world_soil: {
        id: {
          find: (id: string) => (id === '5,2' ? soil : null),
          update: (row: object) => Object.assign(soil, row),
        },
      },
      world_crop: {
        id: {
          find: (id: string) => (id === '5,2' ? crop : null),
          update: vi.fn(),
        },
      },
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
  const damage = vi.fn<(...args: unknown[]) => number>(() => 1);
  const services = {
    contentRegistry: bootstrapContentRegistry,
    playerSkillRanks: () => ranks,
    grantSkillExperience: xp,
    selectedInventorySlot: () => slot,
    equipmentInventorySlot: (_ctx: unknown, _id: unknown, index: number) =>
      index === 5 ? offHand : slot.container === 'equipment' ? slot : { quantity: 0 },
    hotbarAndBackpackCells: () => slot.container === 'equipment' ? bag : [slot, ...bag],
    writeInventorySlot: (_ctx: unknown, row: object) => Object.assign(slot, row),
    wearInventoryTool: (_ctx: unknown, row: typeof slot) => row.durability--,
    tradeForPlayer: () => null,
    handsOccupiedFor: () => false,
    homesteadForSpace: (_ctx: unknown, spaceId: number) => spaceId >= 10_000 ? { spaceId: 10_000 } : null,
    mountedNpcFor: () => null,
    advancePlayerStats: () => stats,
    combatRecovery: vi.fn(),
    resolvedStatsForRow: () => ({ attributes: { int: 10 } }),
    outdoorEnemyDamageAllowed: () => true,
    damageOutdoorEnemy: damage,
    collisionForSpace: () => collision,
    worldSoilId: (_: number, x: number, y: number) => [x, y].join(','),
    mutableFarmTileAuthorized: () => true,
    cropAutomaticallyWatered: () => false,
    cropCalendarOffset: () => 0n,
    cropGreenhouseProtected: () => false,
    cropDefinitionForHomestead: () => cropDefinition('beetroot'),
  } as unknown as MagicServices;
  return {
    casts,
    xp,
    clock,
    slot,
    stats,
    p,
    book,
    offHand,
    bag,
    spellRows,
    ready: (spell: string) => spellRows.get('caster:' + spell)?.readyTick,
    npc,
    damage,
    soil,
    crop,
    collision,
    disconnect: () => interruptMagic(ctx),
    send: (spell: string, observed = clock.authorityTick) =>
      requestMagic(ctx, services, {
        spell,
        observed,
        x: npc.x,
        y: npc.y,
        target: npc.id,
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
it('says that magic only works outdoors in a cellar, and works on farm land', () => {
  const f = fixture();
  f.p.spaceId = 30_001;
  expect(() => f.send('fire')).toThrow('Magic only works outdoors');
  f.p.spaceId = 10_000;
  expect(() => f.send('fire')).not.toThrow('Magic only works outdoors');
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
    expect(f.xp).not.toHaveBeenCalled();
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
  expect(f.slot.quantity).toBe(0);
  f.p.chunkX = 1;
  f.step(17);
  expect(f.casts.get(1n)?.chunkX).toBe(1);
  f.step(216);
  expect(f.xp).not.toHaveBeenCalled();
  expect(f.casts.size).toBe(0);
});
it('rechecks LOS and ownership and only waters confirmed dry cells', () => {
  const f = fixture();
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
