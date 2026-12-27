import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  OBSERVER_EFFECT_STATISTICS,
  PRE_BOARD_ORDERS_REJOIN_EXCLUSIONS,
  PRE_FRIENDS_REJOIN_EXCLUSIONS,
  PRE_VILLAGE_GIFTS_REJOIN_EXCLUSIONS,
  PRE_FISH_REJOIN_EXCLUSIONS,
  PRE_THROWING_REJOIN_EXCLUSIONS,
  PRE_TOWN_LAW_REJOIN_EXCLUSIONS,
  PRE_SHOP_SHELF_REJOIN_EXCLUSIONS,
  PRE_UNTOLD_RECIPES_REJOIN_EXCLUSIONS,
  PRE_CONTAINER_CELL_REJOIN_EXCLUSIONS,
  PRE_CROSSING_REJOIN_EXCLUSIONS,
  PRE_LIVING_REJOIN_EXCLUSIONS,
  PRE_INDUSTRY_REJOIN_EXCLUSIONS,
  PRE_OWN_SCENE_REJOIN_EXCLUSIONS, PRE_OWN_SHOWN_REJOIN_EXCLUSIONS, PRE_QUEST_TALK_REJOIN_EXCLUSIONS, PRE_SHARED_WORKSHOP_REJOIN_EXCLUSIONS, PRE_STATION_FIRE_REJOIN_EXCLUSIONS,
  REQUIRED_REJOIN_TABLES,
  WORLD_REJOIN_EXCLUSIONS,
  RETIRED_CHEST_ACCESSORS,
  assertNoCredentialMaterial,
  assertGenericOnlyRejoinContract,
  assertRejoinTableCoverage,
  compareWorldRejoinSnapshots,
  derivedCustodyTables,
  normalizeRejoinTables,
  parseWorldRejoinSnapshot,
  normalizeRejoinValue,
  type WorldRejoinSnapshot,
} from './world-rejoin-snapshot.js';

function rawTables(identity = 'identity-a'): Record<string, readonly unknown[]> {
  return Object.fromEntries(REQUIRED_REJOIN_TABLES.map((coverage) => {
    const identityField = coverage.identityField ?? 'identity';
    const row = { id: coverage.accessor, ...(coverage.identityScoped ? { [identityField]: identity } : {}) };
    return [coverage.accessor, coverage.cardinality === 'zero_or_more' ? [] : [row]];
  }));
}

function snapshot(identity = 'identity-a'): WorldRejoinSnapshot {
  return {
    formatVersion: 2,
    database: 'orchard-cellar-world',
    capturedAt: '2026-09-03T00:00:00.000Z',
    exclusions: WORLD_REJOIN_EXCLUSIONS,
    identities: [{ label: 'owner', identity, tables: normalizeRejoinTables(rawTables(identity), identity) }],
  };
}

describe('world rejoin snapshot normalization', () => {
  it('preserves every private-map byte through its public digest, including old pre-retirement snapshots', () => {
    const before = snapshot();
    const map = { mapId: 'live-island', revision: 7, contentHash: 'head-hash', documentJson: '{"cells":{}}', clientMutationId: 'edit-7' };
    const { documentJson, ...metadata } = map;
    const after = { ...before, identities: [{ ...before.identities[0]!, tables: { ...before.identities[0]!.tables,
      liveMapDocument: [{ ...metadata, documentHash: createHash('sha256').update(documentJson).digest('hex') }] } }] };
    const legacy = { ...before, identities: [{ ...before.identities[0]!, tables: { ...before.identities[0]!.tables, liveMapDocument: [map] } }] };
    expect(compareWorldRejoinSnapshots(legacy, after)).toEqual([]);
    const changedDigest = { ...after, identities: [{ ...after.identities[0]!, tables: { ...after.identities[0]!.tables,
      liveMapDocument: [{ ...metadata, documentHash: '0'.repeat(64) }] } }] };
    expect(compareWorldRejoinSnapshots(legacy, changedDigest)).not.toEqual([]);
    const changedAudit = { ...after, identities: [{ ...after.identities[0]!, tables: { ...after.identities[0]!.tables,
      liveMapDocument: [{ ...metadata, clientMutationId: 'changed', documentHash: createHash('sha256').update(documentJson).digest('hex') }] } }] };
    expect(compareWorldRejoinSnapshots(legacy, changedAudit)).not.toEqual([]);
  });

  it('preserves Hearth custody, skill priorities, pending rewards and order revision across reconnect', () => {
    const rows = {
      ownHearthStashSlots: [{ identity: 'identity-a', id: 'stash:0', slot: 0, itemKind: 'sword', quantity: 1, durability: 71, lit: false }],
      ownEquipmentPreferences: [{ identity: 'identity-a', skillPriority: ['sword_mastery', 'vitality'] }],
      ownOutdoorRewards: [{ identity: 'identity-a', id: 'reward:1', itemsJson: '[{"kind":"ember_seal","quantity":1}]', combatExperience: 25, claimed: false }],
      ownVillageOrders: [{ id: 'timber', revision: 3n, totalBronze: 40n, contentHash: 'reviewed' }],
    };
    const before = snapshot();
    const tables = normalizeRejoinTables({ ...rawTables(), ...rows }, 'identity-a');
    const withTables = (value: typeof tables): WorldRejoinSnapshot => ({ ...before, identities: [{ label: 'owner', identity: 'identity-a', tables: value }] });
    expect(compareWorldRejoinSnapshots(withTables(tables), withTables(tables))).toEqual([]);
    for (const accessor of Object.keys(rows)) {
      const lost = normalizeRejoinTables({ ...rawTables(), ...rows, [accessor]: [] }, 'identity-a');
      expect(compareWorldRejoinSnapshots(withTables(tables), withTables(lost)).length).toBeGreaterThan(0);
    }
    for (const accessor of ['ownHearthStashSlots', 'ownEquipmentPreferences', 'ownOutdoorRewards']) {
      expect(() => normalizeRejoinTables({ ...rawTables(), [accessor]: [{ identity: 'someone-else' }] }, 'identity-a'))
        .toThrow(`identity_scope_mismatch:${accessor}`);
    }
  });
  it('keeps vessel identity and cargo exact across rejoin and rejects foreign holds', () => {
    const base = snapshot();
    const cell = { index: 7, itemKind: 'axe', quantity: 1, durability: 37, lit: false };
    const hold = { id: 123n, boatId: 202n, owner: 'identity-a', capacity: 8, cells: [cell] };
    const capture = (holds: typeof hold[]): WorldRejoinSnapshot => ({
      ...base, identities: [{ ...base.identities[0]!,
        tables: normalizeRejoinTables({ ...rawTables(), ownShipHolds: holds }, hold.owner) }],
    });
    const before = capture([hold]);
    const saved = parseWorldRejoinSnapshot(JSON.parse(JSON.stringify(before)));
    expect(compareWorldRejoinSnapshots(saved, before)).toEqual([]);
    // Coming back aboard gives the hold a number; its goods are the same.
    expect(compareWorldRejoinSnapshots(saved, capture([{ ...hold, container: 5n } as typeof hold]))).toEqual([]);
    for (const holds of [[], [{ ...hold, cells: [] }], [{ ...hold, boatId: 203n }],
      [{ ...hold, cells: [{ ...cell, quantity: 2 }] }], [{ ...hold, cells: [{ ...cell, durability: 1 }] }]]) {
      expect(compareWorldRejoinSnapshots(saved, capture(holds))).toEqual([
        expect.objectContaining({ table: 'owner:ownShipHolds' }),
      ]);
    }
    expect(() => capture([{ ...hold, owner: 'identity-b' }])).toThrow('identity_scope_mismatch:ownShipHolds');
  });

  it('accepts empty freight on upgrade but detects lost cargo and changed manifests', () => {
    const base = snapshot(), current = base.identities[0]!;
    const legacy = { ...current.tables };
    delete legacy['ownShipment'];
    const before = parseWorldRejoinSnapshot({ ...base, identities: [{ ...current, tables: legacy }] });
    const loaded = (quantity: number) => ({ ...base, identities: [{ ...current, tables: {
      ...current.tables, ownShipment: [{ lotId: 'shipment/1', status: 'aboard_ship', itemKind: 'apple', quantity }],
    } }] });
    expect(compareWorldRejoinSnapshots(before, base)).toEqual([]);
    for (const [a, b] of [[before, loaded(2)], [loaded(2), base], [loaded(2), loaded(1)], [base, before]] as const)
      expect(compareWorldRejoinSnapshots(a, b)).toContainEqual(expect.objectContaining({ table: 'owner:ownShipment' }));
  });

  it('accepts the first count of old bottles on upgrade, and later notices when it changes', () => {
    const base = snapshot(), current = base.identities[0]!;
    const legacy = { ...current.tables };
    delete legacy['ownShopHunger']; delete legacy['ownShopSpared'];
    const before = parseWorldRejoinSnapshot({ ...base, identities: [{ ...current, tables: legacy }] });
    const counted = (quantity: number) => ({ ...base, identities: [{ ...current, tables: {
      ...current.tables, ownShopSpared: [{ id: 'a:estate_bottles', account: 'identity-a', itemKind: 'estate_bottles', quantity }],
    } }] });
    expect(compareWorldRejoinSnapshots(before, counted(12))).toEqual([]);
    expect(compareWorldRejoinSnapshots(counted(12), counted(12))).toEqual([]);
    for (const [a, b] of [[counted(12), counted(11)], [counted(12), base]] as const)
      expect(compareWorldRejoinSnapshots(a, b)).toContainEqual(expect.objectContaining({ table: 'owner:ownShopSpared' }));
  });

  it('allows only empty new holds across the ship upgrade and requires the view on fresh captures', () => {
    const base = snapshot();
    const current = base.identities[0]!;
    const legacy = { ...current.tables };
    delete legacy['ownShipHolds'];
    const before = parseWorldRejoinSnapshot({ ...base, identities: [{ ...current, tables: legacy }] });
    expect(() => normalizeRejoinTables(legacy, current.identity)).toThrow('required_table_missing:ownShipHolds');
    const after = (cells: unknown[]): WorldRejoinSnapshot => ({ ...base, identities: [{ ...current,
      tables: normalizeRejoinTables({ ...rawTables(), ownShipHolds: [
        { id: 1n, boatId: 2n, owner: current.identity, capacity: 8, cells },
      ] }, current.identity) }] });
    expect(compareWorldRejoinSnapshots(before, base)).toEqual([]);
    expect(compareWorldRejoinSnapshots(before, after([]))).toEqual([]);
    expect(compareWorldRejoinSnapshots(before, after([{ index: 1, itemKind: 'wood', quantity: 3 }]))).toEqual([
      expect.objectContaining({ code: 'table_missing_before', table: 'owner:ownShipHolds' }),
    ]);
    expect(compareWorldRejoinSnapshots(after([]), before)).toEqual([
      expect.objectContaining({ code: 'table_missing_after', table: 'owner:ownShipHolds' }),
    ]);
  });

  it('retains every pending cooking obligation field across rejoin rather than normalizing its clock away', () => {
    const job = {
      identity: 'identity-a', targetKind: 'landmark', targetId: 3_000_000_004n,
      spaceId: 0, recipeId: 'cook_beef', inputKind: 'raw_beef', outputKind: 'cooked_beef',
      quantity: 8, startedTick: 21n, readyTick: 101n,
    };
    const tables = { ...rawTables(), ownCookingJob: [job] };
    expect(normalizeRejoinTables(tables, 'identity-a').ownCookingJob).toEqual([normalizeRejoinValue(job)]);
    for (const [field, value] of Object.entries(job)) {
      if (field === 'identity') continue;
      const changed = typeof value === 'bigint' ? value + 1n
        : typeof value === 'number' ? value + 1 : `${value}_changed`;
      expect(normalizeRejoinTables({ ...tables, ownCookingJob: [{ ...job, [field]: changed }] }, 'identity-a').ownCookingJob)
        .not.toEqual(normalizeRejoinTables(tables, 'identity-a').ownCookingJob);
    }
  });
  it('covers every mandated durable state family and owned generic containers', () => {
    const categories = new Set(REQUIRED_REJOIN_TABLES.flatMap(({ categories }) => categories));
    expect([...categories].sort()).toEqual([
      'containers', 'economy', 'equipment', 'homestead', 'inventory', 'position',
      'profile', 'progression', 'social', 'spawn', 'survival', 'world_revision',
    ]);
    expect(REQUIRED_REJOIN_TABLES.map(({ accessor }) => accessor)).toEqual(expect.arrayContaining([
      'ownInventorySlots', 'ownInventoryCursor', 'ownInventoryOverflow', 'ownPlayerSpawn',
      'worldPlaceable', 'ownPlacedPlaceableSlots', 'ownPlacedPlaceableDamage',
      'liveMapDocument', 'contentHead', 'spaceAdminFlag',
    ]));
  });

  it('pins retirement continuity to the v2 generic-only chest surface', () => {
    expect(() => assertGenericOnlyRejoinContract()).not.toThrow();
    expect(RETIRED_CHEST_ACCESSORS).toEqual(['worldChest', 'ownActiveChest', 'ownOpenChestSlots']);
    const required = REQUIRED_REJOIN_TABLES.map(({ accessor }) => accessor);
    for (const accessor of RETIRED_CHEST_ACCESSORS) expect(required).not.toContain(accessor);
  });

  it('fails closed on a missing view, singleton row, or identity-scoped leak', () => {
    const accessors = new Set(REQUIRED_REJOIN_TABLES.map(({ accessor }) => accessor));
    accessors.delete('ownPlayerSpawn');
    expect(() => assertRejoinTableCoverage(accessors)).toThrow('required_table_missing:ownPlayerSpawn');
    const missing = rawTables();
    missing['ownWallet'] = [];
    expect(() => normalizeRejoinTables(missing, 'identity-a')).toThrow('required_row_count:ownWallet');
    const leaked = rawTables();
    leaked['ownInventorySlots'] = [{ identity: 'identity-b' }];
    expect(() => normalizeRejoinTables(leaked, 'identity-a')).toThrow('identity_scope_mismatch:ownInventorySlots');
    const wrongPlacer = rawTables();
    wrongPlacer['worldPlaceable'] = [{ placedBy: 'identity-b' }];
    expect(() => normalizeRejoinTables(wrongPlacer, 'identity-a')).toThrow('identity_scope_mismatch:worldPlaceable');
  });

  it('normalizes bigint, bytes, identities, timestamps, keys, and row order', () => {
    const identity = { toHexString: () => 'abc' };
    const normalized = normalizeRejoinValue({
      z: 4n,
      bytes: new Uint8Array([2, 15]),
      identity,
      timestamp: { microsSinceUnixEpoch: 99n },
    });
    expect(normalized).toEqual({
      bytes: { $bytes: '020f' },
      identity: { $identity: 'abc' },
      timestamp: { $timestampMicros: '99' },
      z: { $bigint: '4' },
    });
  });

  it('compares inventory custody across the container-cell move (Uncapped Storage step 4)', () => {
    const legacy = {
      ownInventorySlots: [
        { identity: 'identity-a', id: 'identity-a:0', slot: 0, itemKind: 'axe', quantity: 1, durability: 71, lit: true },
        { identity: 'identity-a', id: 'identity-a:1', slot: 1, itemKind: 'empty', quantity: 0, durability: 0, lit: true },
        { identity: 'identity-a', id: 'identity-a:12', slot: 12, itemKind: 'wood', quantity: 9, durability: 0, lit: true },
        { identity: 'identity-a', id: 'identity-a:33', slot: 33, itemKind: 'hearth_rare_bow', quantity: 1, durability: 90, lit: true },
        { identity: 'identity-a', id: 'identity-a:40', slot: 40, itemKind: 'stone', quantity: 2, durability: 0, lit: true },
      ],
      ownHearthStashSlots: [
        { identity: 'identity-a', id: 'identity-a:2', slot: 2, itemKind: 'torch', quantity: 1, durability: 0, lit: false },
        { identity: 'identity-a', id: 'identity-a:3', slot: 3, itemKind: 'empty', quantity: 0, durability: 0, lit: true },
      ],
      ownPlacedPlaceableSlots: [
        { id: '7:0', placeableId: 7n, slot: 0, itemKind: 'apple', quantity: 4, durability: 0, lit: true },
        { id: '7:1', placeableId: 7n, slot: 1, itemKind: 'empty', quantity: 0, durability: 0, lit: true },
      ],
    };
    const cell = (container: string, index: number, itemKind: string, quantity: number, durability: number, lit: boolean) => ({
      identity: 'identity-a', id: `identity-a:${container}:${index}`, container, index, itemKind, quantity, durability, lit,
    });
    const cells = {
      ownPlayerContainerCells: [
        cell('hotbar', 0, 'axe', 1, 71, true), cell('backpack', 2, 'wood', 9, 0, true),
        cell('equipment', 3, 'hearth_rare_bow', 1, 90, true), cell('crafting', 0, 'stone', 2, 0, true),
        cell('stash', 2, 'torch', 1, 0, false),
      ],
      ownPlacedPlaceableContainerCells: [{ id: '7:0', placeableId: 7n, index: 0, itemKind: 'apple', quantity: 4, durability: 0, lit: true }],
    };
    const normalized = normalizeRejoinTables({ ...rawTables(), ...legacy, ...cells }, 'identity-a');
    // The previous release's capture has no container-cell views at all.
    const beforeTables = Object.fromEntries(Object.entries(normalized)
      .filter(([accessor]) => !['ownPlayerContainerCells', 'ownPlacedPlaceableContainerCells'].includes(accessor)));
    const base = snapshot();
    const withTables = (tables: Readonly<Record<string, readonly unknown[]>>): WorldRejoinSnapshot => (
      { ...base, identities: [{ label: 'owner', identity: 'identity-a', tables }] });
    const before = parseWorldRejoinSnapshot(JSON.parse(JSON.stringify(withTables(beforeTables))));
    expect(derivedCustodyTables(beforeTables)).toEqual(derivedCustodyTables(normalized));
    expect(compareWorldRejoinSnapshots(before, withTables(normalized))).toEqual([]);
    expect(compareWorldRejoinSnapshots(withTables(normalized), withTables(normalized))).toEqual([]);
    const moved = normalizeRejoinTables({ ...rawTables(), ...legacy, ...cells,
      ownPlayerContainerCells: [...cells.ownPlayerContainerCells.slice(0, 4), cell('stash', 3, 'torch', 1, 0, false)] }, 'identity-a');
    expect(compareWorldRejoinSnapshots(before, withTables(moved)))
      .toEqual([expect.objectContaining({ table: 'owner:derived:playerContainerCustody' })]);
    const lost = normalizeRejoinTables({ ...rawTables(), ...legacy, ...cells, ownPlacedPlaceableContainerCells: [] }, 'identity-a');
    expect(compareWorldRejoinSnapshots(before, withTables(lost)).map(({ table }) => table))
      .toContain('owner:derived:placedPlaceableCustody');
    // The frozen legacy views must still match exactly after the move.
    const touched = normalizeRejoinTables({ ...rawTables(), ...legacy, ...cells,
      ownInventorySlots: legacy.ownInventorySlots.slice(1) }, 'identity-a');
    expect(compareWorldRejoinSnapshots(before, withTables(touched)).map(({ table }) => table))
      .toContain('owner:ownInventorySlots');
  });

  it('excludes only enumerated session surfaces and observer-effect statistics', () => {
    expect(OBSERVER_EFFECT_STATISTICS).toEqual(['connections_opened', 'world_entries', 'time_played']);
    expect(WORLD_REJOIN_EXCLUSIONS.map(({ accessor }) => accessor)).toEqual([
      'activeFarmSkillNodes', 'activeFarmUpgrades',
      'connectionPresenceV2', 'playerPublic.online/lastActiveAtMicros',
      'contentHead.updatedAt', 'ownStats.regenTick',
      'ownConnectionNotices', 'ownSessionChatNotices',
      'ownPlayerPrediction', 'ownFishingCast', 'ownTradeSession', 'ownTradeOffers',
      'ownActiveDialogue', 'ownActiveHearthStash', 'ownCombatState',
      'worldChest', 'ownActiveChest', 'ownOpenChestSlots',
      'ownActivePlaceable', 'ownOpenPlaceableSlots', 'ownOpenPlaceableContainerCells', 'visibleWorldSpeech', 'observer statistics', 'ownInnBoard',
      'activeRailway', 'ownWorkshop', 'ownOpenStationFire',
      'visitedWorkshop', 'visitedMachine', 'ownQuestTalk', 'ownShown', 'ownScene', 'ownNearbySpellPages',
      'ownBoardOrders',
      'ownPartyInvites',
      'villageWork', 'villageThanks',
      'seaDrift', 'seaHunt', 'passageRider',
      'ownFarmVisits',
      'fishBest',
      'ownFarmhands',
      'ownRest', 'ownDelveState',
      'ownTownLock',
      'ownPrivateAreas', 'ownNightShop', 'nearDarts',
      'nearLures', 'ownLockCrack',
      'ownUntoldRecipes', 'ownPrivatePlaces',
      'roomPlayerPosition', 'roomPlayerJumpState', 'roomWorldItem',
      'roomWorldProjectile', 'roomWorldPlaceable', 'roomWorldChest',
      'roomWorldCombatTarget', 'roomWorldNpc', 'roomMagicCast',
      'roomSpellState', 'roomTravelCast', 'roomTravelPassage',
      'roomSpyglassLook', 'roomClimbingRope', 'roomWorldCampfireState', 'ownShopShelf',
    ]);
    const tables = rawTables();
    tables['ownPlayerStatistics'] = [
      { identity: 'identity-a', statisticKind: 'connections_opened', value: 4n },
      { identity: 'identity-a', statisticKind: 'trees_tended', value: 9n },
    ];
    expect(normalizeRejoinTables(tables, 'identity-a')['ownPlayerStatistics']).toHaveLength(1);
    // A release's own reconnects can cross an observer milestone (world_entries 500 on 2026-09-28); other milestones stay exact.
    tables['ownPlayerStatisticMilestones'] = [
      { identity: 'identity-a', statisticKind: 'world_entries', subjectKind: '', threshold: 500n, achievedTick: 7n },
      { identity: 'identity-a', statisticKind: 'trees_tended', subjectKind: '', threshold: 10n, achievedTick: 3n },
    ];
    expect(normalizeRejoinTables(tables, 'identity-a')['ownPlayerStatisticMilestones']).toHaveLength(1);
    const presenceTables = rawTables();
    presenceTables['playerPublic'] = [{ identity: 'identity-a', displayName: 'Toby', online: true, lastActiveAtMicros: 4n }];
    expect(normalizeRejoinTables(presenceTables, 'identity-a')['playerPublic']).toEqual([
      { displayName: 'Toby', identity: 'identity-a' },
    ]);
  });

  it('ignores only the stats regeneration cursor while keeping player values exact', () => {
    const stats = {
      identity: 'identity-a', str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10,
      healthCenti: 10_000, healthRemainder: 0, manaCenti: 10_000, manaRemainder: 0,
      vigourCenti: 10_000, vigourRemainder: 0, lastSwingTick: 40n, regenTick: 100n,
    };
    const beforeTables = rawTables();
    beforeTables['ownStats'] = [stats];
    const afterTables = rawTables();
    afterTables['ownStats'] = [{ ...stats, regenTick: 110n }];
    const withTables = (tables: Record<string, readonly unknown[]>) => ({
      ...snapshot(), identities: [{ label: 'owner', identity: 'identity-a',
        tables: normalizeRejoinTables(tables, 'identity-a') }],
    });
    expect(compareWorldRejoinSnapshots(withTables(beforeTables), withTables(afterTables))).toEqual([]);

    const driftedTables = rawTables();
    driftedTables['ownStats'] = [{ ...stats, healthCenti: 9_999, regenTick: 110n }];
    expect(compareWorldRejoinSnapshots(withTables(beforeTables), withTables(driftedTables))).toEqual([
      expect.objectContaining({ code: 'row_mismatch', table: 'owner:ownStats' }),
    ]);
  });

  it('ignores only the independent content bootstrap timestamp and still detects semantic drift', () => {
    const contentHead = {
      packId: 'live', revision: 1n, contentHash: 'content-a', engineVersion: 1,
      definitionCount: 459, clientMutationId: 'bootstrap-content-v1',
      updatedBy: 'database-identity', updatedAt: { microsSinceUnixEpoch: 10n },
    };
    const beforeTables = rawTables();
    beforeTables['contentHead'] = [contentHead];
    const afterTables = rawTables();
    afterTables['contentHead'] = [{ ...contentHead, updatedAt: { microsSinceUnixEpoch: 99n } }];
    const before = {
      ...snapshot(), identities: [{ label: 'owner', identity: 'identity-a',
        tables: normalizeRejoinTables(beforeTables, 'identity-a') }],
    };
    const after = {
      ...snapshot(), identities: [{ label: 'owner', identity: 'identity-a',
        tables: normalizeRejoinTables(afterTables, 'identity-a') }],
    };
    expect(before.identities[0]!.tables['contentHead']).toEqual([{
      clientMutationId: 'bootstrap-content-v1', contentHash: 'content-a', definitionCount: 459,
      engineVersion: 1, packId: 'live', revision: { $bigint: '1' }, updatedBy: 'database-identity',
    }]);
    expect(compareWorldRejoinSnapshots(before, after)).toEqual([]);

    const driftedTables = rawTables();
    driftedTables['contentHead'] = [{ ...contentHead, contentHash: 'content-b',
      updatedAt: { microsSinceUnixEpoch: 99n } }];
    const drifted = {
      ...snapshot(), identities: [{ label: 'owner', identity: 'identity-a',
        tables: normalizeRejoinTables(driftedTables, 'identity-a') }],
    };
    expect(compareWorldRejoinSnapshots(before, drifted)).toEqual([
      expect.objectContaining({ code: 'row_mismatch', table: 'owner:contentHead' }),
    ]);

    const actorDriftTables = rawTables();
    actorDriftTables['contentHead'] = [{ ...contentHead, updatedBy: 'different-database-identity',
      updatedAt: { microsSinceUnixEpoch: 99n } }];
    const actorDrift = {
      ...snapshot(), identities: [{ label: 'owner', identity: 'identity-a',
        tables: normalizeRejoinTables(actorDriftTables, 'identity-a') }],
    };
    expect(compareWorldRejoinSnapshots(before, actorDrift)).toEqual([
      expect.objectContaining({ code: 'row_mismatch', table: 'owner:contentHead' }),
    ]);
  });

  it('accepts the exact pre-industry list and rejects partial additions', () => {
    expect(createHash('sha256').update(JSON.stringify(PRE_INDUSTRY_REJOIN_EXCLUSIONS)).digest('hex'))
      .toBe('ecadf8d88b80c640e52149ed7b417ba7789187312e808811e37520dea9699de7');
    const current = snapshot();
    const previous = { ...current, exclusions: PRE_INDUSTRY_REJOIN_EXCLUSIONS };
    expect(compareWorldRejoinSnapshots(parseWorldRejoinSnapshot(previous), current)).toEqual([]);
    expect(() => parseWorldRejoinSnapshot({ ...current, exclusions: WORLD_REJOIN_EXCLUSIONS.filter(({ accessor }) => accessor !== 'fishBest') }))
      .toThrow('invalid_world_rejoin_snapshot');
  });

  it('keeps friends and the party over an update, whoever plays at that moment, also for a world that had none', () => {
    const friend = { id: 1n, name: 'Ada', state: 'friend' }, before = snapshot();
    const having = (rows: readonly unknown[]) => ({ ...before, identities: [{ ...before.identities[0]!, tables: normalizeRejoinTables({ ...rawTables(), ownFriends: rows, ownParty: rows }, 'identity-a') }] });
    expect(compareWorldRejoinSnapshots(having([{ ...friend, online: true }]), having([{ ...friend, online: false }]))).toEqual([]);
    expect(compareWorldRejoinSnapshots(having([{ ...friend, online: true }]), having([])).map(({ table }) => table)).toEqual(expect.arrayContaining(['owner:ownFriends', 'owner:ownParty']));
    const older = Object.fromEntries(Object.entries(before.identities[0]!.tables).filter(([name]) => name !== 'ownFriends' && name !== 'ownParty'));
    const previous = parseWorldRejoinSnapshot({ ...before, exclusions: PRE_FRIENDS_REJOIN_EXCLUSIONS, identities: [{ ...before.identities[0]!, tables: older }] });
    expect(compareWorldRejoinSnapshots(previous, having([friend]))).toEqual([]);
  });

  it('keeps what somebody has given to a village exact over an update, also from a world where nobody could give', () => {
    const before = snapshot(), having = (sumBronze: bigint) => ({ ...before, identities: [{ ...before.identities[0]!, tables: normalizeRejoinTables({ ...rawTables(), ownVillageGift: [{ id: 'own', sumBronze }] }, 'identity-a') }] });
    expect(compareWorldRejoinSnapshots(having(5n), having(4n)).map(({ table }) => table)).toEqual(['owner:ownVillageGift']);
    const older = Object.fromEntries(Object.entries(before.identities[0]!.tables).filter(([name]) => name !== 'ownVillageGift'));
    const previous = parseWorldRejoinSnapshot({ ...before, exclusions: PRE_VILLAGE_GIFTS_REJOIN_EXCLUSIONS, identities: [{ ...before.identities[0]!, tables: older }] });
    expect(compareWorldRejoinSnapshots(previous, having(5n))).toEqual([]);
  });

  it('keeps the notebook of an angler exact over an update, also from a world without one', () => {
    const before = snapshot(), line = { id: 'identity-a/pike', identity: 'identity-a', itemKind: 'pike', caught: 3, heaviestGrams: 4_100 };
    const having = (rows: readonly unknown[]) => ({ ...before, identities: [{ ...before.identities[0]!, tables: normalizeRejoinTables({ ...rawTables(), ownFishRecords: rows }, 'identity-a') }] });
    expect(compareWorldRejoinSnapshots(having([line]), having([{ ...line, heaviestGrams: 4_000 }])).map(({ table }) => table)).toEqual(['owner:ownFishRecords']);
    const older = Object.fromEntries(Object.entries(before.identities[0]!.tables).filter(([name]) => name !== 'ownFishRecords'));
    expect(compareWorldRejoinSnapshots(parseWorldRejoinSnapshot({ ...before, exclusions: PRE_FISH_REJOIN_EXCLUSIONS, identities: [{ ...before.identities[0]!, tables: older }] }), having([]))).toEqual([]);
  });

  it('keeps what lies under the coat and what a town remembers, but not what hands and guards do just then', () => {
    const before = snapshot(), row = { takenGoods: ['smith_goblet'], takenDays: [20_810], carriedGoods: ['smith_goblet'], handGood: '', handStage: '', handSinceTick: 0n, handDueTick: 0n, soughtStage: '', soughtDueTick: 0n, guard: 0n,
      warnedUntil: 9n, settledUntil: 0n, soughtUntil: 0n, dearerUntil: 0n, keeper: '', day: 20_810, clearedToday: 0, soldTo: ['fence:anybody'], soldDays: [20_810], soldBronze: [400], trust: 0 };
    const having = (rows: readonly unknown[]) => ({ ...before, identities: [{ ...before.identities[0]!, tables: normalizeRejoinTables({ ...rawTables(), ownTownLaw: rows }, 'identity-a') }] });
    for (const lost of [{ carriedGoods: [] }, { takenGoods: [], takenDays: [] }, { soldBronze: [0] }, { warnedUntil: 0n }, { dearerUntil: 5n }]) expect(compareWorldRejoinSnapshots(having([row]), having([{ ...row, ...lost }])).map(({ table }) => table)).toEqual(['owner:ownTownLaw']);
    // Leaving in the middle of a chase ends the chase, and the guard keeps the face in mind.
    expect(compareWorldRejoinSnapshots(having([{ ...row, soughtStage: 'held', soughtDueTick: 7n, guard: 3n, handStage: 'warned', handGood: 'smith_goblet' }]), having([{ ...row, soughtUntil: 99n }]))).toEqual([]);
    const reaching = { ...row, takenGoods: [], takenDays: [], carriedGoods: [], warnedUntil: 0n, day: 0, soldTo: [], soldDays: [], soldBronze: [], handGood: 'smith_goblet', handStage: 'asked' };
    expect(compareWorldRejoinSnapshots(having([reaching]), having([]))).toEqual([]);
    const older = Object.fromEntries(Object.entries(before.identities[0]!.tables).filter(([name]) => name !== 'ownTownLaw'));
    expect(compareWorldRejoinSnapshots(parseWorldRejoinSnapshot({ ...before, exclusions: PRE_TOWN_LAW_REJOIN_EXCLUSIONS, identities: [{ ...before.identities[0]!, tables: older }] }), having([]))).toEqual([]);
  });

  it('still takes a snapshot of a world where nothing was thrown yet', () => {
    const before = snapshot(); expect(compareWorldRejoinSnapshots(parseWorldRejoinSnapshot({ ...before, exclusions: PRE_THROWING_REJOIN_EXCLUSIONS }), before)).toEqual([]);
  });

  it('keeps the cross on a treasure map where it is over an update, also from a world without maps', () => {
    const before = snapshot(), spot = { identity: 'identity-a', spaceId: 0, tileX: 7, tileY: 9, beside: 'tree_oak', readMicros: 5n };
    const having = (rows: readonly unknown[]) => ({ ...before, identities: [{ ...before.identities[0]!, tables: normalizeRejoinTables({ ...rawTables(), ownTreasureSpot: rows }, 'identity-a') }] });
    expect(compareWorldRejoinSnapshots(having([spot]), having([{ ...spot, tileX: 8 }])).map(({ table }) => table)).toEqual(['owner:ownTreasureSpot']);
    const older = Object.fromEntries(Object.entries(before.identities[0]!.tables).filter(([name]) => name !== 'ownTreasureSpot'));
    expect(compareWorldRejoinSnapshots(parseWorldRejoinSnapshot({ ...before, identities: [{ ...before.identities[0]!, tables: older }] }), having([]))).toEqual([]);
  });

  it('keeps every parcel in the post exact over an update, also from a world without a post', () => {
    const before = snapshot(), parcel = { id: 1n, incoming: true, name: 'Ada', itemKind: 'wheat', quantity: 12 };
    const having = (rows: readonly unknown[]) => ({ ...before, identities: [{ ...before.identities[0]!, tables: normalizeRejoinTables({ ...rawTables(), ownParcels: rows }, 'identity-a') }] });
    expect(compareWorldRejoinSnapshots(having([parcel]), having([parcel]))).toEqual([]);
    expect(compareWorldRejoinSnapshots(having([parcel]), having([{ ...parcel, quantity: 11 }])).map(({ table }) => table)).toEqual(['owner:ownParcels']);
    const older = Object.fromEntries(Object.entries(before.identities[0]!.tables).filter(([name]) => name !== 'ownParcels'));
    expect(compareWorldRejoinSnapshots(parseWorldRejoinSnapshot({ ...before, identities: [{ ...before.identities[0]!, tables: older }] }), having([]))).toEqual([]);
  });

  it('keeps the goods and the rent of a market stall exact over an update, also from a world without a market', () => {
    const before = snapshot(), good = { id: 1n, owner: 'identity-a', itemKind: 'wheat', quantity: 12, priceBronze: 5n };
    const having = (rows: readonly unknown[]) => ({ ...before, identities: [{ ...before.identities[0]!, tables: normalizeRejoinTables({ ...rawTables(), marketGood: rows }, 'identity-a') }] });
    expect(compareWorldRejoinSnapshots(having([good]), having([good]))).toEqual([]);
    expect(compareWorldRejoinSnapshots(having([good]), having([{ ...good, quantity: 11 }])).map(({ table }) => table)).toEqual(['owner:marketGood']);
    expect(() => having([{ ...good, owner: 'identity-b' }])).toThrow('identity_scope_mismatch:marketGood');
    const older = Object.fromEntries(Object.entries(before.identities[0]!.tables).filter(([name]) => name !== 'marketGood' && name !== 'marketStall' && name !== 'ownMarketTill'));
    expect(compareWorldRejoinSnapshots(parseWorldRejoinSnapshot({ ...before, identities: [{ ...before.identities[0]!, tables: older }] }), having([]))).toEqual([]);
  });

  it('accepts the exact exclusion list from before shops kept furniture', () => {
    expect(createHash('sha256').update(JSON.stringify(PRE_SHOP_SHELF_REJOIN_EXCLUSIONS)).digest('hex')).toBe('681cca46217977c63f442883bcdf29f02557e1739311a793beba61612df9eec3');
    const current = snapshot(), previous = { ...current, exclusions: PRE_SHOP_SHELF_REJOIN_EXCLUSIONS };
    expect(compareWorldRejoinSnapshots(parseWorldRejoinSnapshot(previous), current)).toEqual([]);
  });

  it('accepts the exact exclusion list from before recipes that are told to nobody', () => {
    expect(createHash('sha256').update(JSON.stringify(PRE_UNTOLD_RECIPES_REJOIN_EXCLUSIONS)).digest('hex')).toBe('75c926f8de1fdaf24104488c6a180e2181905bdc69a62b262444818454ebd02a');
    const current = snapshot(), previous = { ...current, exclusions: PRE_UNTOLD_RECIPES_REJOIN_EXCLUSIONS };
    expect(compareWorldRejoinSnapshots(parseWorldRejoinSnapshot(previous), current)).toEqual([]);
  });

  it('accepts the exact exclusion list from before the orders on a notice board', () => {
    expect(createHash('sha256').update(JSON.stringify(PRE_BOARD_ORDERS_REJOIN_EXCLUSIONS)).digest('hex')).toBe('719ca6e79fc4de62dcbd605ac48270cf5070988c2ac3776a8a105dc0878c7ea6');
    const current = snapshot(), previous = { ...current, exclusions: PRE_BOARD_ORDERS_REJOIN_EXCLUSIONS };
    expect(compareWorldRejoinSnapshots(parseWorldRejoinSnapshot(previous), current)).toEqual([]);
  });

  it('accepts the exact exclusion list from before the crossing north', () => {
    expect(createHash('sha256').update(JSON.stringify(PRE_CROSSING_REJOIN_EXCLUSIONS)).digest('hex'))
      .toBe('719ca6e79fc4de62dcbd605ac48270cf5070988c2ac3776a8a105dc0878c7ea6');
    const current = snapshot();
    const previous = { ...current, exclusions: PRE_CROSSING_REJOIN_EXCLUSIONS };
    expect(compareWorldRejoinSnapshots(parseWorldRejoinSnapshot(previous), current)).toEqual([]);
  });

  it('accepts the exact exclusion list from before scenes only one player sees', () => {
    expect(createHash('sha256').update(JSON.stringify(PRE_OWN_SCENE_REJOIN_EXCLUSIONS)).digest('hex'))
      .toBe('65eb85bb1c522b21b56d1eccdc97c1fe07d43cd883f5f0693e2332635d4b381e');
    const current = snapshot();
    const previous = { ...current, exclusions: PRE_OWN_SCENE_REJOIN_EXCLUSIONS };
    expect(compareWorldRejoinSnapshots(parseWorldRejoinSnapshot(previous), current)).toEqual([]);
  });

  it('accepts the exact exclusion list from before people only one player sees', () => {
    expect(createHash('sha256').update(JSON.stringify(PRE_OWN_SHOWN_REJOIN_EXCLUSIONS)).digest('hex'))
      .toBe('b9c45b6c457016071b7f53848eea44c3d5d63d2e8344dbae288aeef258411d8b');
    const current = snapshot();
    const previous = { ...current, exclusions: PRE_OWN_SHOWN_REJOIN_EXCLUSIONS };
    expect(compareWorldRejoinSnapshots(parseWorldRejoinSnapshot(previous), current)).toEqual([]);
  });

  it('accepts the exact exclusion list from before quests had talk of their own', () => {
    expect(createHash('sha256').update(JSON.stringify(PRE_QUEST_TALK_REJOIN_EXCLUSIONS)).digest('hex'))
      .toBe('a9d974bce15414453fb6e0fd938da4c70a10a0997bc367cd7d523cc5bc8dff11');
    const current = snapshot();
    const previous = { ...current, exclusions: PRE_QUEST_TALK_REJOIN_EXCLUSIONS };
    expect(compareWorldRejoinSnapshots(parseWorldRejoinSnapshot(previous), current)).toEqual([]);
  });

  it('accepts the exact exclusion list from before visitors saw a workshop', () => {
    expect(createHash('sha256').update(JSON.stringify(PRE_SHARED_WORKSHOP_REJOIN_EXCLUSIONS)).digest('hex'))
      .toBe('d5ec2a71ded4ba49a0f188af337f675953517f88fe33fb3af1cdee69834169dd');
    const current = snapshot();
    const previous = { ...current, exclusions: PRE_SHARED_WORKSHOP_REJOIN_EXCLUSIONS };
    expect(compareWorldRejoinSnapshots(parseWorldRejoinSnapshot(previous), current)).toEqual([]);
  });

  it('accepts the exact exclusion list from before stations had a fire', () => {
    expect(createHash('sha256').update(JSON.stringify(PRE_STATION_FIRE_REJOIN_EXCLUSIONS)).digest('hex'))
      .toBe('b0e4342a325551a27622618c1bd8128fba26134466d89678d4d9e05be4deff33');
    const current = snapshot();
    const previous = { ...current, exclusions: PRE_STATION_FIRE_REJOIN_EXCLUSIONS };
    expect(compareWorldRejoinSnapshots(parseWorldRejoinSnapshot(previous), current)).toEqual([]);
  });

  it('accepts the exact exclusion list from before the shared inn notice', () => {
    expect(createHash('sha256').update(JSON.stringify(PRE_LIVING_REJOIN_EXCLUSIONS)).digest('hex'))
      .toBe('e0fdcadf0175759a26a3eac498d90506facddd46b817b05f4cc5aacd86425630');
    const current = snapshot();
    const previous = { ...current, exclusions: PRE_LIVING_REJOIN_EXCLUSIONS };
    expect(compareWorldRejoinSnapshots(parseWorldRejoinSnapshot(previous), current)).toEqual([]);
  });

  it('accepts a snapshot captured by the previous release tooling across the container-cell upgrade, and nothing looser', () => {
    // The pre-container list: the pre-Living World list without the entries tagged `introducedWith`. The hash is that of
    // the exclusions in the real pre-upgrade captures of the 2026-09-28 step-4 rehearsal (origin/main f7754da1).
    expect(PRE_LIVING_REJOIN_EXCLUSIONS.filter((exclusion) => 'introducedWith' in exclusion).map(({ accessor }) => accessor))
      .toEqual(['ownOpenPlaceableContainerCells']);
    expect(createHash('sha256').update(JSON.stringify(PRE_CONTAINER_CELL_REJOIN_EXCLUSIONS)).digest('hex'))
      .toBe('9f39092eb1c058fb5cfbb578f6e960d41a0eebcb8e4f4c2190ca2d57b2fb2da3');
    const introduced = REQUIRED_REJOIN_TABLES.filter(({ introducedWith }) => introducedWith !== undefined).map(({ accessor }) => accessor);
    const current = snapshot();
    const preTables = Object.fromEntries(Object.entries(current.identities[0]!.tables)
      .filter(([accessor]) => !introduced.includes(accessor)));
    // Sanitized pre-upgrade shape: v2, previous exclusion list, no container-cell views.
    const preUpgrade = { ...current, exclusions: PRE_CONTAINER_CELL_REJOIN_EXCLUSIONS,
      identities: [{ ...current.identities[0]!, tables: preTables }] };
    const parsed = parseWorldRejoinSnapshot(JSON.parse(JSON.stringify(preUpgrade)));
    expect(parsed.exclusions).toEqual(PRE_CONTAINER_CELL_REJOIN_EXCLUSIONS);
    expect(compareWorldRejoinSnapshots(parsed, current)).toEqual([]);
    expect(() => parseWorldRejoinSnapshot(JSON.parse(JSON.stringify(current)))).not.toThrow();

    const withExclusions = (exclusions: unknown) => JSON.parse(JSON.stringify({ ...preUpgrade, exclusions })) as unknown;
    const untagged = WORLD_REJOIN_EXCLUSIONS.map(({ accessor, reason }) => ({ accessor, reason }));
    const [first, second, ...rest] = PRE_CONTAINER_CELL_REJOIN_EXCLUSIONS;
    for (const exclusions of [
      PRE_CONTAINER_CELL_REJOIN_EXCLUSIONS.slice(1),
      [second, first, ...rest],
      [...PRE_CONTAINER_CELL_REJOIN_EXCLUSIONS, { accessor: 'ownPlayerContainerCells', reason: 'hidden custody' }],
      [{ ...first!, reason: 'changed' }, second, ...rest],
      untagged,
      WORLD_REJOIN_EXCLUSIONS.filter(({ accessor }) => accessor !== 'visibleWorldSpeech'),
      undefined,
    ]) expect(() => parseWorldRejoinSnapshot(withExclusions(exclusions))).toThrow('invalid_world_rejoin_snapshot');
  });

  it('uses exact parity for all remaining values and rejects identity drift', () => {
    const before = snapshot();
    const same = { ...snapshot(), capturedAt: '2026-09-04T00:00:00.000Z' };
    expect(compareWorldRejoinSnapshots(before, same)).toEqual([]);
    const changed = snapshot();
    const tables = { ...changed.identities[0]!.tables, ownWallet: [{ identity: 'identity-a', balance: 1 }] };
    expect(compareWorldRejoinSnapshots(before, {
      ...changed, identities: [{ ...changed.identities[0]!, tables }],
    })).toEqual([expect.objectContaining({ code: 'row_mismatch', table: 'owner:ownWallet' })]);
    expect(() => compareWorldRejoinSnapshots(before, snapshot('identity-b'))).toThrow('identity_drift:owner');
  });

  it('rejects credential material anywhere in a snapshot payload', () => {
    expect(() => assertNoCredentialMaterial({ identities: [{ tables: {}, refreshToken: 'secret' }] }))
      .toThrow('credential_material_in_snapshot:refreshToken');
    expect(() => assertNoCredentialMaterial(snapshot())).not.toThrow();
  });
});

describe('world rejoin smoke safety contract', () => {
  const source = readFileSync(new URL('./world-rejoin-smoke.ts', import.meta.url), 'utf8');
  const credentialSource = readFileSync(new URL('./world-rejoin-credentials.ts', import.meta.url), 'utf8');
  const clientSource = readFileSync(new URL('../packages/client/src/net/overworld-connection.ts', import.meta.url), 'utf8');

  it('loads in the Node release process without requiring Vite browser globals', async () => {
    await expect(import('./world-rejoin-smoke.js')).resolves.toBeDefined();
  });

  it('passes its bindings check against the regenerated bindings, container-cell views included (Uncapped Storage 4c)', async () => {
    const { assertCurrentBindings } = await import('./world-rejoin-smoke.js');
    expect(() => assertCurrentBindings()).not.toThrow();
    const { tables } = await import('@orchard/world-bindings');
    const surface = tables as unknown as Record<string, unknown>;
    for (const accessor of ['ownPlayerContainerCells', 'ownPlacedPlaceableContainerCells', 'ownOpenPlaceableContainerCells']) {
      expect(surface[accessor], accessor).toBeDefined();
    }
  });

  it('uses saved tokens only for connection and never invokes reducers or broad subscriptions', () => {
    expect(source).toContain('.withToken(credential.token)');
    expect(source).not.toMatch(/\.reducers\b|callReducer|subscribeToAllTables/);
    expect(source).not.toMatch(/\.heartbeat\s*\(/);
    expect(source).toContain('.onApplied(');
    expect(source).toContain('.onError(');
    expect(source).toContain("grant_type: 'refresh_token'");
    expect(source).toContain('refreshRejoinCredentialFile({');
    expect(credentialSource).toContain('refresh_capable_rejoin_credentials_required');
  });

  it('checks binding coverage before credentials/connect and creates snapshots mode 0600', () => {
    const main = source.slice(source.indexOf('async function main'));
    expect(main.indexOf("if (mode === 'refresh')")).toBeLessThan(main.indexOf('assertCurrentBindings()'));
    expect(main.indexOf('assertCurrentBindings()')).toBeLessThan(main.lastIndexOf('credentials()'));
    expect(main.indexOf('assertCurrentBindings()')).toBeLessThan(main.indexOf('captureAll(savedCredentials)'));
    expect(source).toContain("open(path, 'wx', 0o600)");
    expect(source).toContain('file.chmod(0o600)');
    expect(source).toContain('JSON.stringify(snapshot, null, 2)');
    expect(source).toContain('writePrivateSnapshot(afterSnapshotPath, actual)');
  });

  it('classifies every table in the current client self-subscription as durable or explicitly ephemeral', () => {
    const selfSubscription = clientSource.slice(
      clientSource.indexOf('private subscribeSelf'),
      clientSource.indexOf('private subscribeRegion'),
    );
    const currentAccessors = [...selfSubscription.matchAll(/tables\.([A-Za-z0-9]+)/g)]
      .map((match) => match[1]!);
    const classified = new Set([
      ...REQUIRED_REJOIN_TABLES.map(({ accessor }) => accessor),
      ...WORLD_REJOIN_EXCLUSIONS.map(({ accessor }) => accessor).filter((accessor) => /^[A-Za-z0-9]+$/.test(accessor)),
    ]);
    expect(currentAccessors.length).toBeGreaterThan(30);
    expect(currentAccessors.filter((accessor) => !classified.has(accessor))).toEqual([]);
  });
});
