vi.mock('spacetimedb/server', () => import('spacetimedb'));
import { describe, expect, it, vi } from 'vitest';
import {
  barSlot,
  bootstrapContentRegistry,
  pageFoundKey,
  pageSpotKey,
  spellBook,
  TILE_SIZE_FIXED,
  type ContentRegistry,
} from '@orchard/sim';
import {
  registryWithTestGrimoire,
  TEST_GRIMOIRE_CHAPTER_KIND,
  TEST_GRIMOIRE_SPELL_SLUG,
  TEST_GRIMOIRE_TRAIL_SLUG,
  type TestGrimoireOptions,
} from '@orchard/sim/grimoire-fixture';
import { ensureBoundSpellRow, placeSpell } from './character-spells.js';
import {
  cancelBookbinding,
  claimSpellPageSpot,
  collectBookbinding,
  containerHoldsSpellChapter,
  grantEnemySpellPageDrops,
  grimoireCastCheck,
  hasBoundGrimoireSpell,
  ownBookbindingJobRows,
  ownGrimoireRows,
  setFollowedTrail,
  startBookbindingChapter,
  startBookbindingMend,
  unsealSpellPage,
  type GrimoireServices,
} from './grimoire.js';
import { requestMagic, stepMagic } from './overworld-magic.js';
import type { WorldReducerContext } from './index.js';

type FakeIdentity = { toHexString(): string; isEqual(other: FakeIdentity): boolean };
const idOf = (hex: string): FakeIdentity => ({ toHexString: () => hex, isEqual: (other) => other.toHexString() === hex });

interface Cell { readonly id: string; readonly placeableId: bigint; readonly index: number; readonly itemKind: string; readonly quantity: number }
interface BagCell { readonly container: 'hotbar' | 'backpack'; readonly index: number; itemKind: string; quantity: number; durability?: number; contents?: bigint | undefined }

function makeWorld(options: TestGrimoireOptions = {}) {
  const base = bootstrapContentRegistry();
  const registry: ContentRegistry = registryWithTestGrimoire(base, options);
  const alice = idOf('aa01'), bob = idOf('bb02');
  let tick = 200n;
  let moonUp = false;
  let rain = false;
  let outdoor = true;
  let flame = false;
  let nextContainer = 500n;

  const grimoireRows = new Map<string, Record<string, unknown>>();
  const jobs = new Map<bigint, Record<string, unknown>>();
  const placeables = new Map<bigint, Record<string, unknown>>([
    [10n, {
      id: 10n, kind: 'bookbinders_bench', definitionId: 'object:bookbinders_bench',
      spaceId: 0, tileX: 10, tileY: 10, carriedBy: undefined,
      processStartTick: undefined, processStartedBy: undefined, processInputKind: undefined,
    }],
  ]);
  const positions = new Map<string, { identity: FakeIdentity; spaceId: number; chunkX: number; chunkY: number; x: number; y: number; moving: boolean; actionStartedTick: bigint; jumpUntilTick: bigint }>([
    [alice.toHexString(), { identity: alice, spaceId: 0, chunkX: 0, chunkY: 0, x: 10 * TILE_SIZE_FIXED + 8, y: 10 * TILE_SIZE_FIXED + 8, moving: false, actionStartedTick: 0n, jumpUntilTick: 0n }],
    [bob.toHexString(), { identity: bob, spaceId: 0, chunkX: 0, chunkY: 0, x: 10 * TILE_SIZE_FIXED + 8, y: 10 * TILE_SIZE_FIXED + 8, moving: false, actionStartedTick: 0n, jumpUntilTick: 0n }],
  ]);
  const bags = new Map<string, BagCell[]>([[alice.toHexString(), []], [bob.toHexString(), []]]);
  const bagCapacity = new Map<string, number>([[alice.toHexString(), 20], [bob.toHexString(), 20]]);
  const overflow = new Map<string, { itemKind: string; quantity: number }[]>([[alice.toHexString(), []], [bob.toHexString(), []]]);
  const pouchCells = new Map<bigint, Cell[]>();
  const magicCasts = new Map<bigint, Record<string, unknown>>();
  const spellBookRows = new Map<string, Record<string, unknown>>();
  const characterSpells = new Map<string, Record<string, unknown>>();
  const stats = new Map<string, { identity: FakeIdentity; healthCenti: number; manaCenti: number; vigourCenti: number; str: number; dex: number; con: number; int: number; wis: number; cha: number }>([
    [alice.toHexString(), { identity: alice, healthCenti: 10000, manaCenti: 10000, vigourCenti: 10000, str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 }],
    [bob.toHexString(), { identity: bob, healthCenti: 10000, manaCenti: 10000, vigourCenti: 10000, str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 }],
  ]);
  const magicLevels = new Map<string, number>([[alice.toHexString(), 30], [bob.toHexString(), 30]]);
  const enemies = new Map<bigint, { id: bigint; spaceId: number; x: number; y: number; health: number; kind: string }>([
    [77n, { id: 77n, spaceId: 0, x: 12 * TILE_SIZE_FIXED + 8, y: 10 * TILE_SIZE_FIXED + 8, health: 5000, kind: 'wolf' }],
  ]);
  let nextCastId = 1n;

  const bagOf = (who: FakeIdentity) => bags.get(who.toHexString())!;
  const addBagItem = (who: FakeIdentity, itemKind: string, quantity = 1, contents?: bigint): boolean => {
    const list = bagOf(who);
    const max = registry.items.get(`item:${itemKind}`)?.maxStack ?? 99;
    const durability = registry.items.get(`item:${itemKind}`)?.durability?.max ?? 0;
    if (contents === undefined && max > 1) {
      const existing = list.find((c) => c.itemKind === itemKind && c.contents === undefined && c.quantity + quantity <= max);
      if (existing) { existing.quantity += quantity; return true; }
    }
    if (list.length >= (bagCapacity.get(who.toHexString()) ?? 20)) return false;
    list.push({ container: list.length < 10 ? 'hotbar' : 'backpack', index: list.length % 10, itemKind, quantity, durability, contents });
    return true;
  };
  const addPouchCell = (contents: bigint, index: number, itemKind: string, quantity = 1) => {
    const cells = pouchCells.get(contents) ?? [];
    cells.push({ id: `${contents}:${index}`, placeableId: contents, index, itemKind, quantity });
    pouchCells.set(contents, cells);
  };
  const giveGrimoire = (who: FakeIdentity): bigint => {
    const num = nextContainer++;
    pouchCells.set(num, []);
    addBagItem(who, 'field_grimoire', 1, num);
    return num;
  };

  const db = {
    world_clock: { id: { find: () => ({ id: 0, authorityTick: tick }) } },
    player_position: { identity: { find: (id: FakeIdentity) => positions.get(id.toHexString()) ?? null } },
    player_public: { identity: { find: () => ({ online: true }) } },
    player_survival: { identity: { find: () => ({ selectedSlot: 0 }) } },
    player_combat_state: { identity: { find: () => null } },
    player_seat: { identity: { find: () => null } },
    bow_charge: { identity: { find: () => null } },
    fishing_cast: { identity: { find: () => null } },
    player_stats: {
      identity: {
        find: (id: FakeIdentity) => stats.get(id.toHexString()) ?? null,
        update: (row: { identity: FakeIdentity }) => stats.set(row.identity.toHexString(), row as never),
      },
    },
    player_grimoire: {
      identity: {
        find: (id: FakeIdentity) => grimoireRows.get(id.toHexString()) ?? null,
        update: (row: { identity: FakeIdentity }) => grimoireRows.set(row.identity.toHexString(), row),
      },
      insert: (row: { identity: FakeIdentity }) => { grimoireRows.set(row.identity.toHexString(), row); return row; },
    },
    bookbinding_job: {
      placeableId: {
        find: (id: bigint) => jobs.get(id) ?? null,
        delete: (id: bigint) => jobs.delete(id),
      },
      by_owner: { filter: (id: FakeIdentity) => [...jobs.values()].filter((row) => (row['owner'] as FakeIdentity).isEqual(id)) },
      insert: (row: { placeableId: bigint }) => { jobs.set(row.placeableId, row); return row; },
    },
    world_placeable: {
      id: {
        find: (id: bigint) => placeables.get(id) ?? null,
        update: (row: { id: bigint }) => placeables.set(row.id, row),
      },
    },
    placeable_container_cell: {
      by_placeable: { filter: (id: bigint) => [...(pouchCells.get(id) ?? [])] },
    },
    player_container_cell: {
      by_identity: { filter: (id: FakeIdentity) => bagOf(id).map((c) => ({ ...c, identity: id })) },
      by_identity_container: {
        filter: ([id, container]: readonly [FakeIdentity, string]) =>
          bagOf(id).filter((c) => c.container === container).map((c) => ({ ...c, identity: id })),
      },
    },
    character_spell: {
      id: {
        find: (id: string) => characterSpells.get(id) ?? null,
        update: (row: { id: string }) => characterSpells.set(row.id, row),
      },
      by_identity: { filter: (id: FakeIdentity) => [...characterSpells.values()].filter((row) => (row['identity'] as FakeIdentity).isEqual(id)) },
      insert: (row: { id: string }) => { characterSpells.set(row.id, row); return row; },
    },
    spell_book: {
      identity: {
        find: (id: FakeIdentity) => spellBookRows.get(id.toHexString()) ?? null,
        update: (row: { identity: FakeIdentity }) => spellBookRows.set(row.identity.toHexString(), row),
      },
      insert: (row: { identity: FakeIdentity }) => { spellBookRows.set(row.identity.toHexString(), row); return row; },
    },
    magic_cast: {
      id: {
        find: (id: bigint) => magicCasts.get(id) ?? null,
        update: (row: { id: bigint }) => magicCasts.set(row.id, row),
        delete: (id: bigint) => magicCasts.delete(id),
      },
      by_owner: { filter: (id: FakeIdentity) => [...magicCasts.values()].filter((row) => (row['owner'] as FakeIdentity).isEqual(id)) },
      iter: () => [...magicCasts.values()],
      insert: (row: Record<string, unknown>) => { const id = nextCastId++; const full = { ...row, id }; magicCasts.set(id, full); return full; },
    },
    magic_practice: {
      id: { find: () => null, update: () => undefined },
      insert: () => undefined,
    },
    spell_state: {
      id: { find: () => null, update: () => undefined, delete: () => undefined },
      by_space: { filter: () => [] },
      iter: () => [],
      insert: () => undefined,
    },
    world_npc: {
      id: { find: (id: bigint) => enemies.get(id) ?? null },
      by_space: { filter: () => [...enemies.values()] },
    },
    rogue_enemy_profile: { npcId: { find: () => null } },
  };

  const countInPouchAndBag = (who: FakeIdentity, itemKind: string): number => {
    let total = 0;
    for (const c of bagOf(who)) {
      if (c.itemKind === itemKind) total += c.quantity;
      if (c.contents !== undefined) {
        for (const inner of pouchCells.get(c.contents) ?? []) if (inner.itemKind === itemKind) total += inner.quantity;
      }
    }
    return total;
  };

  const services: GrimoireServices = {
    contentRegistry: () => registry,
    skillLevel: (_ctx, identity) => magicLevels.get(identity.toHexString()) ?? 0,
    cellsInReach: (_ctx, identity) => bagOf(identity),
    insertPageOrCarried: (_ctx, identity, itemKind, quantity) => {
      // Try grimoire loose-pages pocket (indices 3..14) first
      if (registry.items.get(`item:${itemKind}`)?.tags.includes('spell.page')) {
        for (const c of bagOf(identity)) {
          if (c.itemKind === 'field_grimoire' && c.contents !== undefined) {
            const cells = pouchCells.get(c.contents) ?? [];
            const taken = new Set(cells.map((cell) => cell.index));
            for (let idx = 3; idx < 15; idx += 1) {
              if (!taken.has(idx)) { addPouchCell(c.contents, idx, itemKind, quantity); return true; }
            }
          }
        }
      }
      return addBagItem(identity, itemKind, quantity);
    },
    insertCarriedOrOverflow: (_ctx, identity, itemKind, quantity, preferPocket) => {
      if (preferPocket && services.insertPageOrCarried(ctxFor(identity), identity, itemKind, quantity)) return;
      if (addBagItem(identity, itemKind, quantity)) return;
      overflow.get(identity.toHexString())!.push({ itemKind, quantity });
    },
    consumeCarriedAndPouches: (_ctx, identity, items) => {
      for (const { itemKind, quantity } of items) {
        if (countInPouchAndBag(identity, itemKind) < quantity) return false;
      }
      for (const { itemKind, quantity } of items) {
        let owed = quantity;
        const list = bagOf(identity);
        for (let i = list.length - 1; i >= 0 && owed > 0; i -= 1) {
          if (list[i]!.itemKind !== itemKind || list[i]!.contents !== undefined) continue;
          const take = Math.min(owed, list[i]!.quantity);
          list[i]!.quantity -= take;
          owed -= take;
          if (list[i]!.quantity === 0) list.splice(i, 1);
        }
        if (owed > 0) {
          for (const c of list) {
            if (c.contents === undefined || owed <= 0) continue;
            const cells = pouchCells.get(c.contents) ?? [];
            for (let i = cells.length - 1; i >= 0 && owed > 0; i -= 1) {
              if (cells[i]!.itemKind !== itemKind) continue;
              const take = Math.min(owed, cells[i]!.quantity);
              cells[i] = { ...cells[i]!, quantity: cells[i]!.quantity - take };
              owed -= take;
              if (cells[i]!.quantity === 0) cells.splice(i, 1);
            }
            pouchCells.set(c.contents, cells);
          }
        }
      }
      return true;
    },
    bookbindingBenchInReach: (_ctx, identity, placeableId) => {
      const bench = placeables.get(placeableId);
      const pos = positions.get(identity.toHexString());
      if (!bench || !pos || bench['spaceId'] !== pos.spaceId) return null;
      const dx = Math.abs(Math.floor(pos.x / TILE_SIZE_FIXED) - (bench['tileX'] as number));
      const dy = Math.abs(Math.floor(pos.y / TILE_SIZE_FIXED) - (bench['tileY'] as number));
      return Math.max(dx, dy) <= 2 ? bench as never : null;
    },
    moonIsUp: () => moonUp,
    rainFallsIn: () => rain,
    spaceIsOutdoor: () => outdoor,
    flameNear: () => flame,
    ensureBoundSpellSlot: (_ctx, identity, spell) => ensureBoundSpellRow(db as never, identity as never, spell),
  };

  let enemyDamaged = 0;
  const magicServices = {
    contentRegistry: () => registry,
    skillLevel: (_ctx: unknown, identity: FakeIdentity) => magicLevels.get(identity.toHexString()) ?? 0,
    playerSkillRanks: () => ({}),
    spellWasCast: () => undefined,
    wearInventoryTool: () => undefined,
    selectedInventorySlot: (_ctx: unknown, identity: FakeIdentity) => bagOf(identity)[0] ?? { itemKind: 'empty', quantity: 0 },
    equipmentInventorySlot: () => ({ itemKind: 'empty', quantity: 0 }),
    hotbarAndBackpackCells: (_ctx: unknown, identity: FakeIdentity) => bagOf(identity),
    writeInventorySlot: () => undefined,
    goodsInPouches: () => [],
    takeFromPouches: () => 0,
    advancePlayerStats: (_ctx: unknown, identity: FakeIdentity) => stats.get(identity.toHexString())!,
    resolvedStatsForRow: (_ctx: unknown, row: { int: number }) => ({ attributes: { int: row.int } }),
    tradeForPlayer: () => null,
    handsOccupiedFor: () => false,
    mountedNpcFor: () => null,
    instanceForSpace: () => undefined,
    activeSpaceDefinition: () => ({ environment: outdoor ? 'outdoor' : 'indoor' }),
    collisionForSpace: () => null,
    outdoorEnemyDamageAllowed: () => true,
    damageOutdoorEnemy: (_ctx: unknown, _id: bigint, _owner: unknown, amount: number) => { enemyDamaged += amount; },
    rogueRunForIdentity: () => null,
    combatRecovery: () => undefined,
    grantSkillExperience: () => undefined,
    itemName: (_ctx: unknown, kind: string) => registry.items.get(`item:${kind}`)?.displayName ?? kind,
    rainFallsIn: () => rain,
    grimoireCastCheck: (ctx: WorldReducerContext, identity: FakeIdentity, spell: string) =>
      grimoireCastCheck(ctx, services, identity as never, spell),
  };

  const ctxFor = (who: FakeIdentity) => ({ db, sender: who }) as unknown as WorldReducerContext;

  return {
    registry, alice, bob, db, services, magicServices, ctxFor,
    addBagItem, addPouchCell, giveGrimoire, bagOf, pouchCells, overflow, positions, bagCapacity, magicLevels, characterSpells, magicCasts,
    setTick: (next: bigint) => { tick = next; },
    getTick: () => tick,
    setMoon: (v: boolean) => { moonUp = v; },
    setRain: (v: boolean) => { rain = v; },
    setOutdoor: (v: boolean) => { outdoor = v; },
    setFlame: (v: boolean) => { flame = v; },
    getEnemyDamaged: () => enemyDamaged,
    countInPouchAndBag,
  };
}

describe('world grimoire authority', () => {
  it('switches everything off when balance:grimoire_spell_pages_enabled is 0 while ordinary spells work unchanged', () => {
    const w = makeWorld({ enabled: false });
    expect(() => claimSpellPageSpot(w.ctxFor(w.alice), w.services, TEST_GRIMOIRE_TRAIL_SLUG, 'marker_one')).toThrow('grimoire_disabled');
    expect(() => startBookbindingChapter(w.ctxFor(w.alice), w.services, 10n, TEST_GRIMOIRE_TRAIL_SLUG)).toThrow('grimoire_disabled');
    expect(() => setFollowedTrail(w.ctxFor(w.alice), w.services, TEST_GRIMOIRE_TRAIL_SLUG)).toThrow('grimoire_disabled');

    // Ordinary learned spell (fire) casts cleanly without any grimoire.
    w.addBagItem(w.alice, 'ash_wand', 1);
    w.characterSpells.set(`${w.alice.toHexString()}:fire`, {
      id: `${w.alice.toHexString()}:fire`, identity: w.alice, spell: 'fire', learned: true, slot: 0, readyTick: 0n, cooldownTicks: 0, castsLeft: 0,
    });
    requestMagic(w.ctxFor(w.alice), w.magicServices as never, {
      spell: 'fire', x: 12 * TILE_SIZE_FIXED + 8, y: 10 * TILE_SIZE_FIXED + 8, observed: w.getTick(), target: 77n,
    });
    expect(w.magicCasts.size).toBe(1);

    // Unlearned test spell still fails with the standard ordinary refusal.
    w.magicCasts.clear();
    w.setTick(w.getTick() + 1n);
    expect(() => requestMagic(w.ctxFor(w.alice), w.magicServices as never, {
      spell: TEST_GRIMOIRE_SPELL_SLUG, x: 12 * TILE_SIZE_FIXED + 8, y: 10 * TILE_SIZE_FIXED + 8, observed: w.getTick(), target: 77n,
    })).toThrow('You have not learned this spell');
  });

  it('enforces world-authoritative per-character finding, full-bag protection, torn halves, and enemy drops', () => {
    const w = makeWorld({ enabled: true, page3State: 'torn' });
    const firstEnemy = [...w.registry.enemies.values()].find((e) => e.retired !== true)!;

    // Out-of-range pickup is refused by the world.
    w.positions.get(w.alice.toHexString())!.x = 30 * TILE_SIZE_FIXED;
    expect(() => claimSpellPageSpot(w.ctxFor(w.alice), w.services, TEST_GRIMOIRE_TRAIL_SLUG, 'marker_one')).toThrow('spell_page_out_of_range');

    // Move in range, but with a full bag: spot stays UNCLAIMED so the trail is never blocked.
    w.positions.get(w.alice.toHexString())!.x = 10 * TILE_SIZE_FIXED + 8;
    w.bagCapacity.set(w.alice.toHexString(), 0);
    expect(() => claimSpellPageSpot(w.ctxFor(w.alice), w.services, TEST_GRIMOIRE_TRAIL_SLUG, 'marker_one')).toThrow('inventory_full');
    expect(ownGrimoireRows(w.db as never, w.alice as never)).toEqual([]);

    // Give Alice room (and a Field Grimoire): loose page lands in her grimoire pocket and marks found + selfFound.
    w.bagCapacity.set(w.alice.toHexString(), 20);
    const aliceBook = w.giveGrimoire(w.alice);
    claimSpellPageSpot(w.ctxFor(w.alice), w.services, TEST_GRIMOIRE_TRAIL_SLUG, 'marker_one');
    expect(w.pouchCells.get(aliceBook)!.map((c) => c.itemKind)).toEqual(['test_prism_page_1']);
    expect(ownGrimoireRows(w.db as never, w.alice as never)[0]!.foundPages).toEqual([pageFoundKey(TEST_GRIMOIRE_TRAIL_SLUG, 1)]);

    // Alice cannot claim the same spot a second time.
    expect(() => claimSpellPageSpot(w.ctxFor(w.alice), w.services, TEST_GRIMOIRE_TRAIL_SLUG, 'marker_one')).toThrow('spell_page_already_found');

    // Bob can still claim the very same spot in the world!
    claimSpellPageSpot(w.ctxFor(w.bob), w.services, TEST_GRIMOIRE_TRAIL_SLUG, 'marker_one');
    expect(ownGrimoireRows(w.db as never, w.bob as never)[0]!.foundPages).toEqual([pageFoundKey(TEST_GRIMOIRE_TRAIL_SLUG, 1)]);

    // Torn half does NOT count in foundPages yet (claimedSpots records the spot so it cannot be duplicated).
    w.positions.get(w.alice.toHexString())!.x = 18 * TILE_SIZE_FIXED + 8;
    claimSpellPageSpot(w.ctxFor(w.alice), w.services, TEST_GRIMOIRE_TRAIL_SLUG, 'half_left');
    const afterHalf = ownGrimoireRows(w.db as never, w.alice as never)[0]!;
    expect(afterHalf.claimedSpots).toContain(pageSpotKey(TEST_GRIMOIRE_TRAIL_SLUG, 'half_left'));
    expect(afterHalf.foundPages).not.toContain(pageFoundKey(TEST_GRIMOIRE_TRAIL_SLUG, 3));

    // Enemy defeat awards the faded page drop once (and faded counts as found).
    grantEnemySpellPageDrops(w.ctxFor(w.alice), w.services, w.alice as never, firstEnemy.id);
    expect(w.countInPouchAndBag(w.alice, 'test_prism_page_2_faded')).toBe(1);
    expect(ownGrimoireRows(w.db as never, w.alice as never)[0]!.foundPages).toContain(pageFoundKey(TEST_GRIMOIRE_TRAIL_SLUG, 2));
    // Killing again does not duplicate the spot.
    grantEnemySpellPageDrops(w.ctxFor(w.alice), w.services, w.alice as never, firstEnemy.id);
    expect(w.countInPouchAndBag(w.alice, 'test_prism_page_2_faded')).toBe(1);
  });

  it('unseals a road-sealed page when a friend casts a spell of that road nearby', () => {
    const w = makeWorld({ enabled: true, page3State: 'sealed' });
    w.positions.get(w.alice.toHexString())!.x = 18 * TILE_SIZE_FIXED + 8;
    claimSpellPageSpot(w.ctxFor(w.alice), w.services, TEST_GRIMOIRE_TRAIL_SLUG, 'sealed_three');
    expect(w.countInPouchAndBag(w.alice, 'test_prism_page_3_sealed')).toBe(1);
    expect(() => unsealSpellPage(w.ctxFor(w.alice), w.services, TEST_GRIMOIRE_TRAIL_SLUG, 3)).toThrow('seal_condition_unmet');

    // Bob (a friend) releases a fire-road spell nearby -> Alice opens her wax seal!
    w.magicCasts.set(99n, {
      id: 99n, owner: w.bob, spaceId: 0, spell: 'fire', x: 18 * TILE_SIZE_FIXED, y: 10 * TILE_SIZE_FIXED,
      aimX: 18 * TILE_SIZE_FIXED, aimY: 10 * TILE_SIZE_FIXED, release: w.getTick() - 10n,
    });
    unsealSpellPage(w.ctxFor(w.alice), w.services, TEST_GRIMOIRE_TRAIL_SLUG, 3);
    expect(w.countInPouchAndBag(w.alice, 'test_prism_page_3_sealed')).toBe(0);
    expect(w.countInPouchAndBag(w.alice, 'test_prism_page_3')).toBe(1);
    expect(ownGrimoireRows(w.db as never, w.alice as never)[0]!.unsealedPages).toContain(pageFoundKey(TEST_GRIMOIRE_TRAIL_SLUG, 3));
  });

  it('mends faded and torn pages, supports stop-lose-nothing, binds a chapter, and casts only while carried by its binder', () => {
    const w = makeWorld({ enabled: true, page3State: 'torn', minSelfFound: 2, minLevel: 20, mendTicks: 40, bindTicks: 100 });
    const aliceBook = w.giveGrimoire(w.alice);
    w.addBagItem(w.alice, 'ash_wand', 1);

    // Find page 1 (whole), page 2 (faded), and both halves of page 3.
    claimSpellPageSpot(w.ctxFor(w.alice), w.services, TEST_GRIMOIRE_TRAIL_SLUG, 'marker_one');
    w.positions.get(w.alice.toHexString())!.x = 14 * TILE_SIZE_FIXED + 8;
    claimSpellPageSpot(w.ctxFor(w.alice), w.services, TEST_GRIMOIRE_TRAIL_SLUG, 'shelf_two');
    w.positions.get(w.alice.toHexString())!.x = 18 * TILE_SIZE_FIXED + 8;
    claimSpellPageSpot(w.ctxFor(w.alice), w.services, TEST_GRIMOIRE_TRAIL_SLUG, 'half_left');
    w.positions.get(w.alice.toHexString())!.x = 20 * TILE_SIZE_FIXED + 8;
    claimSpellPageSpot(w.ctxFor(w.alice), w.services, TEST_GRIMOIRE_TRAIL_SLUG, 'half_right');

    // Return to the Bookbinder's Bench at (10, 10) with mending + binding materials.
    w.positions.get(w.alice.toHexString())!.x = 10 * TILE_SIZE_FIXED + 8;
    w.addBagItem(w.alice, 'ink', 1);
    w.addBagItem(w.alice, 'glue', 2);
    w.addBagItem(w.alice, 'paper', 1);
    w.addBagItem(w.alice, 'string', 2);
    w.addBagItem(w.alice, 'leather', 1);

    // Mend faded page 2 (pulls faded page directly from Alice's grimoire pocket + ink from bag).
    startBookbindingMend(w.ctxFor(w.alice), w.services, 10n, TEST_GRIMOIRE_TRAIL_SLUG, 2);
    expect(ownBookbindingJobRows(w.db as never, w.alice as never)).toHaveLength(1);
    // "Stop, lose nothing" returns faded page and ink intact!
    cancelBookbinding(w.ctxFor(w.alice), w.services, 10n);
    expect(ownBookbindingJobRows(w.db as never, w.alice as never)).toHaveLength(0);
    expect(w.countInPouchAndBag(w.alice, 'test_prism_page_2_faded')).toBe(1);
    expect(w.countInPouchAndBag(w.alice, 'ink')).toBe(1);

    // Restart mend for faded page 2 and collect when finished.
    startBookbindingMend(w.ctxFor(w.alice), w.services, 10n, TEST_GRIMOIRE_TRAIL_SLUG, 2);
    expect(() => collectBookbinding(w.ctxFor(w.alice), w.services, 10n)).toThrow('bookbinding_not_ready');
    w.setTick(w.getTick() + 40n);
    collectBookbinding(w.ctxFor(w.alice), w.services, 10n);
    expect(w.countInPouchAndBag(w.alice, 'test_prism_page_2')).toBe(1);

    // Mend torn halves of page 3 -> joining halves marks page 3 found & self-found!
    startBookbindingMend(w.ctxFor(w.alice), w.services, 10n, TEST_GRIMOIRE_TRAIL_SLUG, 3);
    w.setTick(w.getTick() + 40n);
    collectBookbinding(w.ctxFor(w.alice), w.services, 10n);
    expect(w.countInPouchAndBag(w.alice, 'test_prism_page_3')).toBe(1);
    expect(ownGrimoireRows(w.db as never, w.alice as never)[0]!.foundPages).toContain(pageFoundKey(TEST_GRIMOIRE_TRAIL_SLUG, 3));

    // Bind the 3-page chapter (pulls all 3 pages straight from the grimoire pocket + materials from bag).
    startBookbindingChapter(w.ctxFor(w.alice), w.services, 10n, TEST_GRIMOIRE_TRAIL_SLUG);
    w.setTick(w.getTick() + 100n);
    collectBookbinding(w.ctxFor(w.alice), w.services, 10n);
    expect(w.countInPouchAndBag(w.alice, TEST_GRIMOIRE_CHAPTER_KIND)).toBe(1);
    expect(hasBoundGrimoireSpell(w.db as never, w.registry, w.alice as never, TEST_GRIMOIRE_SPELL_SLUG)).toBe(true);
    // Bound spell keeps a bar slot with learned: false (never written as learned: true!).
    const spellSlotRow = w.characterSpells.get(`${w.alice.toHexString()}:${TEST_GRIMOIRE_SPELL_SLUG}`);
    expect(spellSlotRow?.['learned']).toBe(false);

    // While the chapter is still loose in the bag (not in the grimoire), casting is refused.
    expect(() => requestMagic(w.ctxFor(w.alice), w.magicServices as never, {
      spell: TEST_GRIMOIRE_SPELL_SLUG, x: 12 * TILE_SIZE_FIXED + 8, y: 10 * TILE_SIZE_FIXED + 8, observed: w.getTick(), target: 77n,
    })).toThrow(/Carry your grimoire/u);

    // Put the bound chapter into Alice's Field Grimoire (chapter slot 0).
    w.addPouchCell(aliceBook, 0, TEST_GRIMOIRE_CHAPTER_KIND, 1);
    expect(containerHoldsSpellChapter(w.db as never, w.registry, aliceBook)).toBe(true);

    // Magic level check still applies.
    w.magicLevels.set(w.alice.toHexString(), 10);
    w.setTick(w.getTick() + 1n);
    expect(() => requestMagic(w.ctxFor(w.alice), w.magicServices as never, {
      spell: TEST_GRIMOIRE_SPELL_SLUG, x: 12 * TILE_SIZE_FIXED + 8, y: 10 * TILE_SIZE_FIXED + 8, observed: w.getTick(), target: 77n,
    })).toThrow('You need Magic level 20');

    // At Magic level 30 with the grimoire carried -> spell casts and damages the enemy!
    w.magicLevels.set(w.alice.toHexString(), 30);
    w.setTick(w.getTick() + 1n);
    requestMagic(w.ctxFor(w.alice), w.magicServices as never, {
      spell: TEST_GRIMOIRE_SPELL_SLUG, x: 12 * TILE_SIZE_FIXED + 8, y: 10 * TILE_SIZE_FIXED + 8, observed: w.getTick(), target: 77n,
    });
    expect(w.magicCasts.size).toBe(1);
    const castTicks = BigInt(spellBook(w.registry).spells.get(TEST_GRIMOIRE_SPELL_SLUG)!.castTicks);
    for (let step = 0; step < Number(castTicks) + 25; step += 1) {
      w.setTick(w.getTick() + 1n);
      stepMagic(w.ctxFor(w.alice), w.magicServices as never, w.getTick());
    }
    expect(w.getEnemyDamaged()).toBeGreaterThan(0);

    // Bob puts the same chapter into his grimoire WITHOUT binding it himself -> casts nothing!
    const bobBook = w.giveGrimoire(w.bob);
    w.addBagItem(w.bob, 'ash_wand', 1);
    w.addPouchCell(bobBook, 0, TEST_GRIMOIRE_CHAPTER_KIND, 1);
    expect(grimoireCastCheck(w.ctxFor(w.bob), w.services, w.bob as never, TEST_GRIMOIRE_SPELL_SLUG)).toBe('none');
    expect(() => requestMagic(w.ctxFor(w.bob), w.magicServices as never, {
      spell: TEST_GRIMOIRE_SPELL_SLUG, x: 12 * TILE_SIZE_FIXED + 8, y: 10 * TILE_SIZE_FIXED + 8, observed: w.getTick(), target: 77n,
    })).toThrow('You have not learned this spell');

    // A grimoire with loose pages alone is NOT flagged as holding a chapter (so it may be traded).
    const looseOnlyBook = w.giveGrimoire(w.bob);
    w.addPouchCell(looseOnlyBook, 3, 'test_prism_page_1', 1);
    expect(containerHoldsSpellChapter(w.db as never, w.registry, looseOnlyBook)).toBe(false);

    // Enforcing minSelfFound: Bob tries to bind with 3 traded pages and 0 self-found -> refused!
    w.addBagItem(w.bob, 'test_prism_page_1', 1);
    w.addBagItem(w.bob, 'test_prism_page_2', 1);
    w.addBagItem(w.bob, 'test_prism_page_3', 1);
    w.addBagItem(w.bob, 'paper', 1);
    w.addBagItem(w.bob, 'string', 2);
    w.addBagItem(w.bob, 'glue', 1);
    w.addBagItem(w.bob, 'leather', 1);
    expect(() => startBookbindingChapter(w.ctxFor(w.bob), w.services, 10n, TEST_GRIMOIRE_TRAIL_SLUG)).toThrow('more_self_found_pages_required');

    // Placing a bound grimoire spell on a spell bar slot works even with learned: false.
    const spellBarZero = barSlot(1, 0);
    placeSpell(w.ctxFor(w.alice), {
      contentRegistry: () => w.registry,
      playerSkillRanks: () => ({}),
      hasBoundSpell: (ctx: { db: Parameters<typeof hasBoundGrimoireSpell>[0] }, id: Parameters<typeof hasBoundGrimoireSpell>[2], spell: string) =>
        hasBoundGrimoireSpell(ctx.db, w.registry, id, spell),
    } as never, TEST_GRIMOIRE_SPELL_SLUG, spellBarZero);
    expect(w.characterSpells.get(`${w.alice.toHexString()}:${TEST_GRIMOIRE_SPELL_SLUG}`)?.['slot']).toBe(spellBarZero);
  });
});
