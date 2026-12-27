vi.mock('spacetimedb/server', () => import('spacetimedb'));
import { describe, expect, it, vi } from 'vitest';
import {
  barSlot,
  bootstrapContentRegistry,
  GRIMOIRE_SPELL_PAGES_BALANCE_ID,
  pageFoundKey,
  pageSpotKey,
  spellBook,
  SURVIVAL_CHUNK_TILES,
  TILE_SIZE_FIXED,
  type ContentRegistry,
} from '@orchard/sim';
import {
  registryWithTestGrimoire,
  TEST_GRIMOIRE_CHAPTER_KIND,
  TEST_GRIMOIRE_SPELL_SLUG,
  TEST_GRIMOIRE_TRAIL_ID,
  TEST_GRIMOIRE_TRAIL_SLUG,
  testGrimoireSecret,
  type TestGrimoireOptions,
} from '@orchard/sim/grimoire-fixture';
import { ensureBoundSpellRow, placeSpell } from './character-spells.js';
import {
  cancelBookbinding,
  claimSpellPageSpot,
  collectBookbinding,
  containerHoldsSpellChapter,
  deleteTrailSecret,
  grantEnemySpellPageDrops,
  grimoireCastCheck,
  hasBoundGrimoireSpell,
  ownBookbindingJobRows,
  ownGrimoireRows,
  ownNearbySpellPageRows,
  setFollowedTrail,
  startBookbindingChapter,
  startBookbindingMend,
  studioSpellTrailSecretRows,
  syncCarriedGrimoireState,
  unsealSpellPage,
  upsertTrailSecret,
  type GrimoireServices,
} from './grimoire.js';
import { requestMagic, stepMagic } from './overworld-magic.js';
import type { WorldReducerContext } from './index.js';

type FakeIdentity = { toHexString(): string; isEqual(other: FakeIdentity): boolean };
const idOf = (hex: string): FakeIdentity => ({ toHexString: () => hex, isEqual: (other) => other.toHexString() === hex });

interface Cell { readonly id: string; readonly placeableId: bigint; readonly index: number; readonly itemKind: string; readonly quantity: number }
interface BagCell { readonly container: 'hotbar' | 'backpack'; readonly index: number; itemKind: string; quantity: number; durability?: number; contents?: bigint | undefined }

function makeWorld(options: TestGrimoireOptions = {}, opts: { readonly benchMaxBindPages?: number; readonly seedSecret?: boolean } = {}) {
  const base = bootstrapContentRegistry();
  const registry: ContentRegistry = registryWithTestGrimoire(base, { bindTicks: 100, ...options });
  const alice = idOf('aa01'), bob = idOf('bb02'), editor = idOf('ee03');
  let tick = 200n;
  let moonUp = false;
  let rain = false;
  let outdoor = true;
  let flame = false;
  let nextContainer = 500n;
  let benchMaxBindPages: number | undefined = opts.benchMaxBindPages;

  const contentDefs = new Map<string, { id: string; kind: string; slug: string; json: string }>();
  for (const def of registry.definitions.values()) {
    contentDefs.set(def.id, { id: def.id, kind: def.kind, slug: def.id.slice(def.id.indexOf(':') + 1), json: JSON.stringify(def) });
  }
  const grimoireRows = new Map<string, Record<string, unknown>>();
  const jobs = new Map<bigint, Record<string, unknown>>();
  const trailSecrets = new Map<string, Record<string, unknown>>();
  const pageSpots = new Map<string, Record<string, unknown>>();
  const placeables = new Map<bigint, Record<string, unknown>>([
    [10n, {
      id: 10n, kind: 'bookbinders_bench', definitionId: 'object:bookbinders_bench',
      spaceId: 0, tileX: 10, tileY: 10, carriedBy: undefined,
      processStartTick: undefined, processStartedBy: undefined, processInputKind: undefined,
    }],
  ]);
  const posAt = (who: FakeIdentity, tileX: number, tileY: number) => ({
    identity: who, spaceId: 0,
    chunkX: Math.floor(tileX / SURVIVAL_CHUNK_TILES),
    chunkY: Math.floor(tileY / SURVIVAL_CHUNK_TILES),
    x: tileX * TILE_SIZE_FIXED + 8, y: tileY * TILE_SIZE_FIXED + 8,
    moving: false, actionStartedTick: 0n, jumpUntilTick: 0n,
  });
  const positions = new Map<string, ReturnType<typeof posAt>>([
    [alice.toHexString(), posAt(alice, 10, 10)],
    [bob.toHexString(), posAt(bob, 10, 10)],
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
      const existing = list.find((cell) => cell.itemKind === itemKind && cell.contents === undefined && cell.quantity + quantity <= max);
      if (existing) { existing.quantity += quantity; return true; }
    }
    if (list.length >= (bagCapacity.get(who.toHexString()) ?? 20)) return false;
    list.push({ container: 'hotbar', index: list.length, itemKind, quantity, durability, ...(contents === undefined ? {} : { contents }) });
    return true;
  };
  const addGrimoire = (who: FakeIdentity, initial: readonly { index: number; itemKind: string; quantity: number }[] = []): bigint => {
    const id = nextContainer++;
    pouchCells.set(id, initial.map((c) => ({ id: `${id}:${c.index}`, placeableId: id, ...c })));
    addBagItem(who, 'field_grimoire', 1, id);
    return id;
  };
  const countItem = (who: FakeIdentity, itemKind: string): number => {
    let total = 0;
    for (const cell of bagOf(who)) {
      if (cell.itemKind === itemKind) total += cell.quantity;
      if (cell.contents !== undefined) {
        for (const inner of pouchCells.get(cell.contents) ?? []) {
          if (inner.itemKind === itemKind) total += inner.quantity;
        }
      }
    }
    return total;
  };

  const db = {
    content_definition: {
      id: { find: (id: string) => contentDefs.get(id) ?? null },
      iter: () => contentDefs.values(),
    },
    world_clock: { id: { find: () => ({ id: 0, authorityTick: tick }) } },
    player_position: { identity: { find: (id: FakeIdentity) => positions.get(id.toHexString()) ?? null } },
    player_stats: {
      identity: {
        find: (id: FakeIdentity) => stats.get(id.toHexString()) ?? null,
        update: (row: { identity: FakeIdentity }) => { stats.set(row.identity.toHexString(), row as never); },
      },
    },
    player_grimoire: {
      identity: {
        find: (id: FakeIdentity) => grimoireRows.get(id.toHexString()) ?? null,
        update: (row: { identity: FakeIdentity }) => { grimoireRows.set(row.identity.toHexString(), row); },
      },
      insert: (row: { identity: FakeIdentity }) => { grimoireRows.set(row.identity.toHexString(), row); },
    },
    spell_trail_secret: {
      trailId: {
        find: (id: string) => trailSecrets.get(id) ?? null,
        update: (row: { trailId: string }) => { trailSecrets.set(row.trailId, row); },
        delete: (id: string) => { trailSecrets.delete(id); },
      },
      insert: (row: { trailId: string }) => { trailSecrets.set(row.trailId, row); },
      iter: () => trailSecrets.values(),
    },
    spell_page_spot: {
      key: {
        find: (key: string) => pageSpots.get(key) ?? null,
        delete: (key: string) => { pageSpots.delete(key); },
      },
      by_chunk: {
        filter: ([spaceId, cx, cy]: readonly [number, number, number]) =>
          [...pageSpots.values()].filter((row) => row['spaceId'] === spaceId && row['chunkX'] === cx && row['chunkY'] === cy),
      },
      by_enemy: {
        filter: (enemyDefId: string) => [...pageSpots.values()].filter((row) => row['enemyDefId'] === enemyDefId),
      },
      by_trail: {
        filter: (trailId: string) => [...pageSpots.values()].filter((row) => row['trailId'] === trailId),
      },
      insert: (row: { key: string }) => { pageSpots.set(row.key, row); },
    },
    bookbinding_job: {
      placeableId: {
        find: (id: bigint) => jobs.get(id) ?? null,
        delete: (id: bigint) => { jobs.delete(id); },
      },
      by_owner: {
        filter: (owner: FakeIdentity) => [...jobs.values()].filter((row) => (row['owner'] as FakeIdentity).isEqual(owner)),
      },
      insert: (row: { placeableId: bigint }) => { jobs.set(row.placeableId, row); },
    },
    world_placeable: {
      id: {
        find: (id: bigint) => placeables.get(id) ?? null,
        update: (row: { id: bigint }) => { placeables.set(row.id, row); },
      },
    },
    placeable_container_cell: {
      by_placeable: {
        filter: (id: bigint) => pouchCells.get(id) ?? [],
      },
    },
    magic_cast: {
      id: {
        find: (id: bigint) => magicCasts.get(id) ?? null,
        update: (row: { id: bigint }) => { magicCasts.set(row.id, row); },
        delete: (id: bigint) => { magicCasts.delete(id); },
      },
      by_owner: {
        filter: (owner: FakeIdentity) => [...magicCasts.values()].filter((row) => (row['owner'] as FakeIdentity).isEqual(owner)),
      },
      iter: () => magicCasts.values(),
      insert: (row: Record<string, unknown>) => {
        const id = nextCastId++;
        const inserted = { ...row, id };
        magicCasts.set(id, inserted);
        return inserted;
      },
    },
    spell_book: {
      identity: {
        find: (id: FakeIdentity) => spellBookRows.get(id.toHexString()) ?? null,
        update: (row: { identity: FakeIdentity }) => { spellBookRows.set(row.identity.toHexString(), row); },
      },
      insert: (row: { identity: FakeIdentity }) => { spellBookRows.set(row.identity.toHexString(), row); },
    },
    character_spell: {
      id: {
        find: (id: string) => characterSpells.get(id) ?? null,
        update: (row: { id: string }) => { characterSpells.set(row.id, row); },
      },
      by_identity: {
        filter: (id: FakeIdentity) => [...characterSpells.values()].filter((row) => (row['identity'] as FakeIdentity).isEqual(id)),
      },
      insert: (row: { id: string }) => { characterSpells.set(row.id, row); },
    },
    magic_practice: { id: { find: () => null, update: () => undefined }, insert: () => undefined },
    spell_state: {
      id: { find: () => null, update: () => undefined, delete: () => undefined },
      insert: () => undefined,
      by_space: { filter: () => [] },
      iter: () => [],
    },
    world_npc: {
      id: { find: (id: bigint) => enemies.get(id) ?? null },
      by_chunk: { filter: () => [...enemies.values()] },
    },
    player_combat_state: { identity: { find: () => null } },
    player_public: { identity: { find: () => ({ online: true }) } },
    player_survival: { identity: { find: () => ({ selectedSlot: 0 }) } },
    player_seat: { identity: { find: () => null } },
    bow_charge: { identity: { find: () => null } },
    fishing_cast: { identity: { find: () => null } },
    rail_rider: { identity: { find: () => null } },
    outdoor_enemy_profile: { npcId: { find: () => ({}) } },
    rogue_enemy_profile: { npcId: { find: () => null } },
    player_container_cell: { by_identity_container: { filter: () => [] } },
  };

  const ctxFor = (sender: FakeIdentity): WorldReducerContext => ({ db, sender, timestamp: { microsSinceUnixEpoch: tick * 50_000n } } as unknown as WorldReducerContext);

  const insertPageIntoPocket = (who: FakeIdentity, itemKind: string, quantity: number): boolean => {
    if (!registry.items.get(`item:${itemKind}`)?.tags.includes('spell.page')) return false;
    for (const cell of bagOf(who)) {
      if (cell.itemKind !== 'field_grimoire' || cell.contents === undefined) continue;
      const list = pouchCells.get(cell.contents) ?? [];
      const existing = list.find((c) => c.index >= 3 && c.index < 15 && c.itemKind === itemKind);
      if (existing) {
        pouchCells.set(cell.contents, list.map((c) => (c.index === existing.index ? { ...c, quantity: c.quantity + quantity } : c)));
        return true;
      }
      const used = new Set(list.map((c) => c.index));
      for (let slot = 3; slot < 15; slot += 1) {
        if (!used.has(slot)) {
          pouchCells.set(cell.contents, [...list, { id: `${cell.contents}:${slot}`, placeableId: cell.contents, index: slot, itemKind, quantity }]);
          return true;
        }
      }
    }
    return false;
  };

  const services: GrimoireServices = {
    contentRegistry: () => registry,
    skillLevel: (_ctx, who) => magicLevels.get(who.toHexString()) ?? 0,
    cellsInReach: (_ctx, who) => bagOf(who),
    insertPageOrCarried: (_ctx, who, itemKind, quantity) =>
      insertPageIntoPocket(who, itemKind, quantity) || addBagItem(who, itemKind, quantity),
    insertCarriedOrOverflow: (_ctx, who, itemKind, quantity, preferPocket) => {
      if (preferPocket && insertPageIntoPocket(who, itemKind, quantity)) return;
      if (addBagItem(who, itemKind, quantity)) return;
      overflow.get(who.toHexString())!.push({ itemKind, quantity });
    },
    consumeCarriedAndPouches: (_ctx, who, items) => {
      for (const { itemKind, quantity } of items) {
        if (countItem(who, itemKind) < quantity) return false;
      }
      for (const { itemKind, quantity } of items) {
        let owed = quantity;
        const list = bagOf(who);
        for (let i = list.length - 1; i >= 0 && owed > 0; i -= 1) {
          const cell = list[i]!;
          if (cell.contents !== undefined || cell.itemKind !== itemKind) continue;
          const take = Math.min(owed, cell.quantity);
          cell.quantity -= take;
          owed -= take;
          if (cell.quantity === 0) list.splice(i, 1);
        }
        for (const cell of list) {
          if (owed <= 0 || cell.contents === undefined) continue;
          const inner = pouchCells.get(cell.contents) ?? [];
          const nextInner: Cell[] = [];
          for (const slot of inner) {
            if (owed > 0 && slot.itemKind === itemKind) {
              const take = Math.min(owed, slot.quantity);
              owed -= take;
              if (slot.quantity - take > 0) nextInner.push({ ...slot, quantity: slot.quantity - take });
            } else {
              nextInner.push(slot);
            }
          }
          pouchCells.set(cell.contents, nextInner);
        }
      }
      return true;
    },
    bookbindingBenchInReach: (_ctx, _who, id) => (placeables.get(id) as never) ?? null,
    benchMaxBindPages: () => benchMaxBindPages,
    moonIsUp: () => moonUp,
    rainFallsIn: () => rain,
    spaceIsOutdoor: () => outdoor,
    flameNear: () => flame,
    ensureBoundSpellSlot: (ctx, who, spell) => ensureBoundSpellRow(ctx.db, who, spell),
  };

  const collision = { width: 64, height: 64, blocked: new Uint8Array(64 * 64) };
  const damageCalls: { target: bigint; amount: number }[] = [];
  const magicServices = {
    contentRegistry: () => registry,
    playerSkillRanks: () => ({}),
    grantSkillExperience: () => undefined,
    spellWasCast: () => undefined,
    skillLevel: (_ctx: unknown, who: FakeIdentity) => magicLevels.get(who.toHexString()) ?? 0,
    itemName: (_ctx: unknown, kind: string) => registry.items.get(`item:${kind}`)?.displayName ?? kind,
    selectedInventorySlot: (_ctx: unknown, who: FakeIdentity) => {
      const wand = bagOf(who).find((c) => c.itemKind === 'ash_wand');
      return wand ? { container: 'hotbar', index: 0, itemKind: wand.itemKind, quantity: wand.quantity, durability: 50 } : { container: 'hotbar', index: 0, itemKind: '', quantity: 0, durability: 0 };
    },
    equipmentInventorySlot: () => ({ container: 'equipment', index: 5, itemKind: '', quantity: 0, durability: 0 }),
    hotbarAndBackpackCells: (_ctx: unknown, who: FakeIdentity) => bagOf(who),
    goodsInPouches: () => [],
    takeFromPouches: () => 0,
    writeInventorySlot: () => undefined,
    wearInventoryTool: () => undefined,
    tradeForPlayer: () => null,
    handsOccupiedFor: () => false,
    instanceForSpace: () => null,
    activeSpaceDefinition: () => ({ environment: 'outdoor' }),
    rogueRunForIdentity: () => null,
    damageRogueEnemy: () => 1,
    mountedNpcFor: () => null,
    advancePlayerStats: (_ctx: unknown, who: FakeIdentity) => stats.get(who.toHexString())!,
    combatRecovery: () => undefined,
    resolvedStatsForRow: () => ({ attributes: { int: 10 }, maxHealthCenti: 10_000 }),
    settleProcessorPlaceable: (_ctx: unknown, row: object) => row,
    isAuthoredLandmarkPlaceable: () => false,
    rainFallsIn: () => rain,
    tallGrassAt: () => false,
    drawGoods: () => 0,
    moonIsUp: () => moonUp,
    chargeJars: () => ({ standing: 0, filled: [] }),
    iceTiles: () => [],
    swimAshore: () => undefined,
    resourcesNear: () => [],
    haltEnemy: () => true,
    pushEnemy: () => undefined,
    shakeFruit: () => false,
    fruitCooldownTicks: () => 4_000n,
    outdoorEnemyDamageAllowed: () => true,
    damageOutdoorEnemy: (_ctx: unknown, target: { id: bigint }, _who: FakeIdentity, amount: number) => { damageCalls.push({ target: target.id, amount }); return 1; },
    collisionForSpace: () => collision,
    worldSoilId: (_: number, x: number, y: number) => `${x},${y}`,
    mutableFarmTileAuthorized: () => true,
    fireAuthorized: () => true,
    cropAutomaticallyWatered: () => false,
    cropCalendarOffset: () => 0n,
    cropGreenhouseProtected: () => false,
    grimoireCastCheck: (ctx: WorldReducerContext, who: FakeIdentity, spell: string) =>
      grimoireCastCheck(ctx, services, who as never, spell),
  };

  if (opts.seedSecret !== false) {
    const secret = testGrimoireSecret(base, {
      ...(options.page3State === undefined ? {} : { page3State: options.page3State }),
      ...(options.minSelfFound === undefined ? {} : { minSelfFound: options.minSelfFound }),
    });
    upsertTrailSecret(ctxFor(editor), registry, editor as never, secret.trailId, JSON.stringify(secret));
  }

  return {
    db, registry, alice, bob, editor, services, magicServices, ctxFor, addBagItem, addGrimoire, countItem, bagOf, pouchCells,
    characterSpells, damageCalls, positions, posAt,
    setTick: (next: bigint) => { tick = next; },
    setCapacity: (who: FakeIdentity, cap: number) => { bagCapacity.set(who.toHexString(), cap); },
    setPos: (who: FakeIdentity, tileX: number, tileY: number) => { positions.set(who.toHexString(), posAt(who, tileX, tileY)); },
    setBenchMaxBindPages: (cap: number | undefined) => { benchMaxBindPages = cap; },
    setMoon: (v: boolean) => { moonUp = v; },
    setRain: (v: boolean) => { rain = v; },
    setOutdoor: (v: boolean) => { outdoor = v; },
    setFlame: (v: boolean) => { flame = v; },
    setMagicLevel: (who: FakeIdentity, level: number) => { magicLevels.set(who.toHexString(), level); },
  };
}

describe('world grimoire authority', () => {
  it('lets a beginner restore the faded Kindle page, bind three pages at the small press and use the book at Magic zero', () => {
    const w = makeWorld({}, { benchMaxBindPages: 3, seedSecret: false });
    const ctx = w.ctxFor(w.alice);
    w.setMagicLevel(w.alice, 0);
    const spots = ['kindle_page_1', 'kindle_page_2_faded', 'kindle_page_3'].map((kind, i) => ({
      kind: 'world_tile', id: 'test_' + i, item: 'item:' + kind, pageNumber: i + 1, spaceId: 0, tileX: 10 + i, tileY: 10, reachTiles: 2,
    }));
    const trailId = 'spell_trail:kindle';
    upsertTrailSecret(w.ctxFor(w.editor), w.registry, w.editor as never, trailId, JSON.stringify({ trailId, spots, pageHints: [] }));
    for (const spot of spots) {
      w.setPos(w.alice, spot.tileX, spot.tileY);
      claimSpellPageSpot(ctx, w.services, 'kindle', spot.id);
    }
    for (const kind of ['ink', 'paper', 'leather', 'glue', 'linen_thread']) w.addBagItem(w.alice, kind, kind === 'linen_thread' ? 2 : 1);
    startBookbindingMend(ctx, w.services, 10n, 'kindle', 2);
    w.setTick(1_000n);
    collectBookbinding(ctx, w.services, 10n);
    expect(w.countItem(w.alice, 'ink')).toBe(0);
    startBookbindingChapter(ctx, w.services, 10n, 'kindle');
    w.setTick(10_000n);
    collectBookbinding(ctx, w.services, 10n);
    expect(w.countItem(w.alice, 'kindle_chapter')).toBe(1);
    const mayCast = (who: typeof w.alice) => grimoireCastCheck(w.ctxFor(who), w.services, who as never, 'kindle');
    expect(mayCast(w.alice)).toContain('Carry your grimoire');
    const book = w.addGrimoire(w.alice);
    w.pouchCells.set(book, [{ id: `${book}:0`, placeableId: book, index: 0, itemKind: 'kindle_chapter', quantity: 1 }]);
    expect(mayCast(w.alice)).toBe('ok');
    expect(mayCast(w.bob)).toBe('none');
  });

  it('leaks zero places, drops, minSelfFound, or unearned hints through any ordinary subscription while Studio with world_rules can read and edit them', () => {
    const w = makeWorld({ enabled: true, page3State: 'torn', minSelfFound: 2 });

    // 1. Public content_definition / runtime_content_definitions holds zero spots, drops, hints, or minSelfFound.
    const publicTrailRow = w.db.content_definition.id.find(TEST_GRIMOIRE_TRAIL_ID)!;
    expect(publicTrailRow).not.toBeNull();
    expect(publicTrailRow.json).not.toContain('marker_one');
    expect(publicTrailRow.json).not.toContain('drop_two');
    expect(publicTrailRow.json).not.toContain('Test margin hint');
    expect(publicTrailRow.json).not.toContain('minSelfFound');
    expect(publicTrailRow.json).not.toContain('spots');

    // No item displayName leaks a coordinate or drop source.
    for (const def of w.registry.items.values()) {
      if (!def.id.startsWith('item:test_prism_')) continue;
      expect(def.displayName).not.toMatch(/tile|\(\d+|wolf|marker_one/iu);
    }

    // 2. Ordinary identity cannot read studio_spell_trail_secrets; Studio editor with world_rules can.
    expect(studioSpellTrailSecretRows(w.db as never, false)).toEqual([]);
    const studioRows = studioSpellTrailSecretRows(w.db as never, true);
    expect(studioRows).toHaveLength(1);
    expect(studioRows[0]!.trailId).toBe(TEST_GRIMOIRE_TRAIL_ID);
    expect(studioRows[0]!.minSelfFound).toBe(2);

    // 3. Far away (> 10 tiles), own_nearby_spell_pages returns nothing.
    w.setPos(w.alice, 50, 50);
    expect(ownNearbySpellPageRows(w.db as never, w.alice as never)).toEqual([]);

    // 4. Standing at (10, 10), nearby view reveals ONLY unclaimed world spots within 10 tiles (never enemy drops, never spots > 10 tiles away).
    w.setPos(w.alice, 10, 10);
    const nearby = ownNearbySpellPageRows(w.db as never, w.alice as never);
    expect(nearby.map((s) => s.spotId).sort()).toEqual(['half_left', 'marker_one', 'shelf_two']);
    expect(nearby.some((s) => s.spotId === 'drop_two')).toBe(false);
    expect(nearby.some((s) => s.spotId === 'half_right')).toBe(false); // 10 tiles away at (20,10): hypot(10.5 - 10.03, 0) > 10

    // 5. Before finding anything, own_grimoire holds zero hints.
    expect(ownGrimoireRows(w.db as never, w.alice as never)).toEqual([]);

    // After claiming page 1 (whole), marker_one disappears from nearby view and ONLY page 1's hint is earned.
    claimSpellPageSpot(w.ctxFor(w.alice), w.services, TEST_GRIMOIRE_TRAIL_SLUG, 'marker_one');
    expect(ownNearbySpellPageRows(w.db as never, w.alice as never).map((s) => s.spotId)).not.toContain('marker_one');
    const own = ownGrimoireRows(w.db as never, w.alice as never)[0]!;
    expect(own.earnedHints).toEqual([
      { key: pageFoundKey(TEST_GRIMOIRE_TRAIL_SLUG, 1), hint: 'Test margin hint one: seek the faded sheet further east.' },
    ]);

    // Studio with world_rules can edit and delete the secret cleanly.
    const updatedSecret = {
      ...testGrimoireSecret(bootstrapContentRegistry(), { page3State: 'torn', minSelfFound: 1 }),
      pageHints: [
        { number: 1, hint: 'Edited hint one.' },
        { number: 2, hint: 'Edited hint two.' },
        { number: 3, hint: 'Edited hint three.' },
      ],
    };
    upsertTrailSecret(w.ctxFor(w.editor), w.registry, w.editor as never, TEST_GRIMOIRE_TRAIL_ID, JSON.stringify(updatedSecret));
    expect(studioSpellTrailSecretRows(w.db as never, true)[0]!.minSelfFound).toBe(1);
    deleteTrailSecret(w.ctxFor(w.editor), TEST_GRIMOIRE_TRAIL_ID);
    expect(studioSpellTrailSecretRows(w.db as never, true)).toEqual([]);
    expect(ownNearbySpellPageRows(w.db as never, w.alice as never)).toEqual([]);
  });

  it('switches everything off when balance:grimoire_spell_pages_enabled is 0 while ordinary spells work unchanged', () => {
    const w = makeWorld({ enabled: false });
    expect(ownNearbySpellPageRows(w.db as never, w.alice as never)).toEqual([]);
    expect(() => claimSpellPageSpot(w.ctxFor(w.alice), w.services, TEST_GRIMOIRE_TRAIL_SLUG, 'marker_one')).toThrow('grimoire_disabled');
    expect(() => setFollowedTrail(w.ctxFor(w.alice), w.services, TEST_GRIMOIRE_TRAIL_SLUG)).toThrow('grimoire_disabled');
    expect(() => startBookbindingMend(w.ctxFor(w.alice), w.services, 10n, TEST_GRIMOIRE_TRAIL_SLUG, 2)).toThrow('grimoire_disabled');
    expect(() => startBookbindingChapter(w.ctxFor(w.alice), w.services, 10n, TEST_GRIMOIRE_TRAIL_SLUG)).toThrow('grimoire_disabled');
    expect(hasBoundGrimoireSpell(w.db as never, w.registry, w.alice as never, TEST_GRIMOIRE_SPELL_SLUG)).toBe(false);
    expect(w.db.content_definition.id.find(GRIMOIRE_SPELL_PAGES_BALANCE_ID)).not.toBeNull();

    // Ordinary learned spell (fire) casts and lands exactly as today with the switch off.
    w.addBagItem(w.alice, 'ash_wand', 1);
    w.characterSpells.set(`${w.alice.toHexString()}:fire`, {
      id: `${w.alice.toHexString()}:fire`, identity: w.alice, spell: 'fire', slot: 0, learned: true, readyTick: 0n, cooldownTicks: 0,
    });
    requestMagic(w.ctxFor(w.alice), w.magicServices as never, {
      spell: 'fire', x: 12 * TILE_SIZE_FIXED, y: 10 * TILE_SIZE_FIXED, observed: 200n, target: 77n,
    });
    const fireCastTicks = spellBook(w.registry).spells.get('fire')!.castTicks;
    for (let step = 1; step <= fireCastTicks + 40; step += 1) {
      const nextTick = 200n + BigInt(step);
      w.setTick(nextTick);
      stepMagic(w.ctxFor(w.alice), w.magicServices as never, nextTick);
    }
    expect(w.damageCalls.length).toBeGreaterThan(0);
    expect(w.damageCalls[0]!.target).toBe(77n);
  });

  it('enforces world-authoritative per-character finding, full-bag protection, torn halves, and enemy drops', () => {
    const w = makeWorld({ enabled: true, page3State: 'torn' });
    w.addGrimoire(w.alice);

    // Out-of-range claim refused by the world.
    w.setPos(w.alice, 40, 40);
    expect(() => claimSpellPageSpot(w.ctxFor(w.alice), w.services, TEST_GRIMOIRE_TRAIL_SLUG, 'marker_one')).toThrow('spell_page_out_of_range');
    w.setPos(w.alice, 10, 10);

    // Full bag & no grimoire for bob: refuses without marking spot claimed (trail never blocked).
    w.setCapacity(w.bob, 0);
    expect(() => claimSpellPageSpot(w.ctxFor(w.bob), w.services, TEST_GRIMOIRE_TRAIL_SLUG, 'marker_one')).toThrow('inventory_full');
    expect(ownGrimoireRows(w.db as never, w.bob as never)).toEqual([]);
    w.setCapacity(w.bob, 20);

    // Alice claims page 1 -> lands in her Field Grimoire pocket; cannot claim twice; Bob can still claim the same spot.
    claimSpellPageSpot(w.ctxFor(w.alice), w.services, TEST_GRIMOIRE_TRAIL_SLUG, 'marker_one');
    expect(w.countItem(w.alice, 'test_prism_page_1')).toBe(1);
    expect((w.pouchCells.get(500n) ?? []).some((c) => c.itemKind === 'test_prism_page_1' && c.index >= 3)).toBe(true);
    expect(() => claimSpellPageSpot(w.ctxFor(w.alice), w.services, TEST_GRIMOIRE_TRAIL_SLUG, 'marker_one')).toThrow('spell_page_already_found');

    claimSpellPageSpot(w.ctxFor(w.bob), w.services, TEST_GRIMOIRE_TRAIL_SLUG, 'marker_one');
    expect(w.countItem(w.bob, 'test_prism_page_1')).toBe(1);

    // Torn half does NOT count as found and does NOT earn page 3's hint until joined at the bench.
    w.setPos(w.alice, 18, 10);
    claimSpellPageSpot(w.ctxFor(w.alice), w.services, TEST_GRIMOIRE_TRAIL_SLUG, 'half_left');
    const afterHalf = ownGrimoireRows(w.db as never, w.alice as never)[0]!;
    expect(afterHalf.claimedSpots).toContain(pageSpotKey(TEST_GRIMOIRE_TRAIL_SLUG, 'half_left'));
    expect(afterHalf.foundPages).not.toContain(pageFoundKey(TEST_GRIMOIRE_TRAIL_SLUG, 3));
    expect(afterHalf.earnedHints.some((h) => h.key === pageFoundKey(TEST_GRIMOIRE_TRAIL_SLUG, 3))).toBe(false);

    // Enemy defeat awards faded page 2 once per character; faded page counts as found but hint is NOT earned until mended!
    const firstEnemy = [...w.registry.enemies.values()].find((enemy) => enemy.retired !== true)!;
    grantEnemySpellPageDrops(w.ctxFor(w.alice), w.services, w.alice as never, firstEnemy.id);
    expect(w.countItem(w.alice, 'test_prism_page_2_faded')).toBe(1);
    const afterFaded = ownGrimoireRows(w.db as never, w.alice as never)[0]!;
    expect(afterFaded.foundPages).toContain(pageFoundKey(TEST_GRIMOIRE_TRAIL_SLUG, 2));
    expect(afterFaded.earnedHints.some((h) => h.key === pageFoundKey(TEST_GRIMOIRE_TRAIL_SLUG, 2))).toBe(false);
    grantEnemySpellPageDrops(w.ctxFor(w.alice), w.services, w.alice as never, firstEnemy.id);
    expect(w.countItem(w.alice, 'test_prism_page_2_faded')).toBe(1);
  });

  it('unseals a road-sealed page when a friend casts a spell of that road nearby and earns its hint', () => {
    const w = makeWorld({ enabled: true, page3State: 'sealed' });
    w.setPos(w.alice, 18, 10);
    claimSpellPageSpot(w.ctxFor(w.alice), w.services, TEST_GRIMOIRE_TRAIL_SLUG, 'sealed_three');
    expect(w.countItem(w.alice, 'test_prism_page_3_sealed')).toBe(1);
    expect(ownGrimoireRows(w.db as never, w.alice as never)[0]!.earnedHints).toEqual([]);

    expect(() => unsealSpellPage(w.ctxFor(w.alice), w.services, TEST_GRIMOIRE_TRAIL_SLUG, 3)).toThrow('seal_condition_unmet');

    w.db.magic_cast.insert({
      owner: w.bob, spaceId: 0, chunkX: 0, chunkY: 0, spell: 'fire', focus: 'ash_wand',
      x: 18 * TILE_SIZE_FIXED, y: 10 * TILE_SIZE_FIXED, aimX: 18 * TILE_SIZE_FIXED, aimY: 10 * TILE_SIZE_FIXED,
      start: 180n, release: 195n, impact: 0n, expires: 0n, target: 0n, power: 100, cells: 0, subject: '',
    });
    unsealSpellPage(w.ctxFor(w.alice), w.services, TEST_GRIMOIRE_TRAIL_SLUG, 3);
    expect(w.countItem(w.alice, 'test_prism_page_3_sealed')).toBe(0);
    expect(w.countItem(w.alice, 'test_prism_page_3')).toBe(1);
    const own = ownGrimoireRows(w.db as never, w.alice as never)[0]!;
    expect(own.unsealedPages).toContain(pageFoundKey(TEST_GRIMOIRE_TRAIL_SLUG, 3));
    expect(own.earnedHints).toEqual([
      { key: pageFoundKey(TEST_GRIMOIRE_TRAIL_SLUG, 3), hint: 'Test margin hint three: all three margins meet at the press.' },
    ]);
  });

  it('mends pages, supports stop-lose-nothing, enforces maxBindPages & minSelfFound, remembers book name, and casts only while carried by its binder', () => {
    const w = makeWorld({ enabled: true, page3State: 'torn', minSelfFound: 2, minLevel: 20 });
    const bookId = w.addGrimoire(w.alice);
    w.addBagItem(w.alice, 'ash_wand', 1);

    // Find page 1, faded page 2, and both torn halves of page 3.
    w.setPos(w.alice, 10, 10);
    claimSpellPageSpot(w.ctxFor(w.alice), w.services, TEST_GRIMOIRE_TRAIL_SLUG, 'marker_one');
    w.setPos(w.alice, 14, 10);
    claimSpellPageSpot(w.ctxFor(w.alice), w.services, TEST_GRIMOIRE_TRAIL_SLUG, 'shelf_two');
    w.setPos(w.alice, 18, 10);
    claimSpellPageSpot(w.ctxFor(w.alice), w.services, TEST_GRIMOIRE_TRAIL_SLUG, 'half_left');
    w.setPos(w.alice, 20, 10);
    claimSpellPageSpot(w.ctxFor(w.alice), w.services, TEST_GRIMOIRE_TRAIL_SLUG, 'half_right');

    // Mend faded page 2 with ink -> earns hint 2 upon collection.
    w.addBagItem(w.alice, 'ink', 1);
    startBookbindingMend(w.ctxFor(w.alice), w.services, 10n, TEST_GRIMOIRE_TRAIL_SLUG, 2);
    expect(ownBookbindingJobRows(w.db as never, w.alice as never)).toHaveLength(1);
    expect(() => collectBookbinding(w.ctxFor(w.alice), w.services, 10n)).toThrow('bookbinding_not_ready');
    w.setTick(250n);
    collectBookbinding(w.ctxFor(w.alice), w.services, 10n);
    expect(w.countItem(w.alice, 'test_prism_page_2')).toBe(1);
    expect(ownGrimoireRows(w.db as never, w.alice as never)[0]!.earnedHints.some(
      (h) => h.key === pageFoundKey(TEST_GRIMOIRE_TRAIL_SLUG, 2),
    )).toBe(true);

    // Start mending torn page 3 with glue, then cancel ("Stop, lose nothing") -> every input returned whole.
    w.addBagItem(w.alice, 'glue', 2);
    startBookbindingMend(w.ctxFor(w.alice), w.services, 10n, TEST_GRIMOIRE_TRAIL_SLUG, 3);
    expect(w.countItem(w.alice, 'test_prism_page_3_a')).toBe(0);
    expect(w.countItem(w.alice, 'glue')).toBe(1);
    cancelBookbinding(w.ctxFor(w.alice), w.services, 10n);
    expect(w.countItem(w.alice, 'test_prism_page_3_a')).toBe(1);
    expect(w.countItem(w.alice, 'test_prism_page_3_b')).toBe(1);
    expect(w.countItem(w.alice, 'glue')).toBe(2);

    // Mend page 3 for real and collect -> earns hint 3.
    startBookbindingMend(w.ctxFor(w.alice), w.services, 10n, TEST_GRIMOIRE_TRAIL_SLUG, 3);
    w.setTick(300n);
    collectBookbinding(w.ctxFor(w.alice), w.services, 10n);
    expect(w.countItem(w.alice, 'test_prism_page_3')).toBe(1);

    // Bench with maxBindPages: 2 refuses a 3-page chapter.
    w.addBagItem(w.alice, 'paper', 1);
    w.addBagItem(w.alice, 'string', 2);
    w.addBagItem(w.alice, 'leather', 1);
    w.setBenchMaxBindPages(2);
    expect(() => startBookbindingChapter(w.ctxFor(w.alice), w.services, 10n, TEST_GRIMOIRE_TRAIL_SLUG)).toThrow('bench_too_small_for_chapter');
    w.setBenchMaxBindPages(3);

    // Bind the 3-page chapter.
    startBookbindingChapter(w.ctxFor(w.alice), w.services, 10n, TEST_GRIMOIRE_TRAIL_SLUG);
    w.setTick(400n);
    collectBookbinding(w.ctxFor(w.alice), w.services, 10n);
    expect(w.countItem(w.alice, TEST_GRIMOIRE_CHAPTER_KIND)).toBe(1);
    expect(hasBoundGrimoireSpell(w.db as never, w.registry, w.alice as never, TEST_GRIMOIRE_SPELL_SLUG)).toBe(true);
    expect(w.characterSpells.get(`${w.alice.toHexString()}:${TEST_GRIMOIRE_SPELL_SLUG}`)?.['learned']).toBe(false);

    // Before placing the chapter into her grimoire, casting is refused.
    expect(() => requestMagic(w.ctxFor(w.alice), w.magicServices as never, {
      spell: TEST_GRIMOIRE_SPELL_SLUG, x: 12 * TILE_SIZE_FIXED, y: 10 * TILE_SIZE_FIXED, observed: 400n, target: 77n,
    })).toThrow(/Carry your grimoire/u);

    // Put the bound chapter into slot 0 (chapter part) of Alice's carried Field Grimoire -> sync remembers Field Grimoire!
    w.pouchCells.set(bookId, [{ id: `${bookId}:0`, placeableId: bookId, index: 0, itemKind: TEST_GRIMOIRE_CHAPTER_KIND, quantity: 1 }]);
    syncCarriedGrimoireState(w.db as never, w.registry, w.alice as never, w.bagOf(w.alice));
    expect(ownGrimoireRows(w.db as never, w.alice as never)[0]!.chapterBooks).toEqual([
      { chapterKind: TEST_GRIMOIRE_CHAPTER_KIND, bookItemKind: 'field_grimoire' },
    ]);
    expect(containerHoldsSpellChapter(w.db as never, w.registry, bookId)).toBe(true);

    // Magic level check still applies.
    w.setMagicLevel(w.alice, 10);
    expect(() => requestMagic(w.ctxFor(w.alice), w.magicServices as never, {
      spell: TEST_GRIMOIRE_SPELL_SLUG, x: 12 * TILE_SIZE_FIXED, y: 10 * TILE_SIZE_FIXED, observed: 400n, target: 77n,
    })).toThrow(/Magic level 20/u);
    w.setMagicLevel(w.alice, 25);

    // Now Alice can cast Test Prism Spark while carrying the Field Grimoire!
    requestMagic(w.ctxFor(w.alice), w.magicServices as never, {
      spell: TEST_GRIMOIRE_SPELL_SLUG, x: 12 * TILE_SIZE_FIXED, y: 10 * TILE_SIZE_FIXED, observed: 400n, target: 77n,
    });
    const castTicks = spellBook(w.registry).spells.get(TEST_GRIMOIRE_SPELL_SLUG)!.castTicks;
    for (let step = 1; step <= castTicks + 40; step += 1) {
      const nextTick = 400n + BigInt(step);
      w.setTick(nextTick);
      stepMagic(w.ctxFor(w.alice), w.magicServices as never, nextTick);
    }
    expect(w.damageCalls.length).toBeGreaterThan(0);

    // Removing the grimoire from Alice's reach stops casting and names her remembered book ("in your Field Grimoire")!
    w.pouchCells.set(bookId, []);
    expect(grimoireCastCheck(w.ctxFor(w.alice), w.services, w.alice as never, TEST_GRIMOIRE_SPELL_SLUG))
      .toBe('Test Prism Spark is in your Field Grimoire');

    // Putting Alice's chapter into Bob's grimoire does NOT let Bob cast it (belongs to its binder).
    w.addGrimoire(w.bob, [{ index: 0, itemKind: TEST_GRIMOIRE_CHAPTER_KIND, quantity: 1 }]);
    expect(grimoireCastCheck(w.ctxFor(w.bob), w.services, w.bob as never, TEST_GRIMOIRE_SPELL_SLUG)).toBe('none');

    // Bob cannot bind without finding minSelfFound (2) pages himself.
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

  it('preserves every page and chapter in existing grimoires and pouches when the switch flips from off to on', () => {
    // Player already carries a Field Grimoire with a chapter & loose pages, plus a Spell Pouch, while switched OFF.
    const w = makeWorld({ enabled: false });
    const bookId = w.addGrimoire(w.alice, [
      { index: 0, itemKind: TEST_GRIMOIRE_CHAPTER_KIND, quantity: 1 },
      { index: 3, itemKind: 'test_prism_page_1', quantity: 1 },
      { index: 4, itemKind: 'test_prism_page_2_faded', quantity: 1 },
    ]);
    const pouchId = 2001n;
    w.bagOf(w.alice).push({ container: 'backpack', index: 1, itemKind: 'spell_pouch', quantity: 1, contents: pouchId });
    w.pouchCells.set(pouchId, [{ id: `${pouchId}:0`, placeableId: pouchId, index: 0, itemKind: 'ash_wand', quantity: 1 }]);

    // While switched OFF, syncCarriedGrimoireState is a no-op and touches zero container cells.
    syncCarriedGrimoireState(w.db as never, w.registry, w.alice as never, w.bagOf(w.alice));
    expect(ownGrimoireRows(w.db as never, w.alice as never)).toEqual([]);
    expect(w.pouchCells.get(bookId)).toHaveLength(3);
    expect(w.pouchCells.get(pouchId)).toHaveLength(1);

    // Flip balance:grimoire_spell_pages_enabled -> 1 (live switch-on without migrating or deleting any container cells).
    const onRegistry = registryWithTestGrimoire(bootstrapContentRegistry(), { enabled: true });
    syncCarriedGrimoireState(w.db as never, onRegistry, w.alice as never, w.bagOf(w.alice));

    // Every single page, chapter, and Spell Pouch item stays intact.
    expect(w.pouchCells.get(bookId)?.map((c) => [c.index, c.itemKind, c.quantity])).toEqual([
      [0, TEST_GRIMOIRE_CHAPTER_KIND, 1],
      [3, 'test_prism_page_1', 1],
      [4, 'test_prism_page_2_faded', 1],
    ]);
    expect(w.pouchCells.get(pouchId)?.map((c) => [c.index, c.itemKind, c.quantity])).toEqual([
      [0, 'ash_wand', 1],
    ]);
    // Carrying whole page 1 immediately earns its hint (NOT faded page 2); unbound chapters are kept in the book without granting casts.
    const row = ownGrimoireRows(w.db as never, w.alice as never)[0]!;
    expect(row.earnedHints.map((h) => h.key)).toEqual([`${TEST_GRIMOIRE_TRAIL_SLUG}:1`]);
    expect(row.chapterBooks).toEqual([]);
  });
});
