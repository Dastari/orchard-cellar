import assert from 'node:assert/strict';

export const BASELINE_TO_CANDIDATE_SCHEMA_ADDITIONS = {
  town_routine: [],
  player_appearance: [],
  world_npc: [],
  active_dialogue: ['social_greeting'],
  world_clock: [],
  world_environment: [],
  town_payroll: [],
} as const;

export type MigrationTableName = keyof typeof BASELINE_TO_CANDIDATE_SCHEMA_ADDITIONS;

export interface SqlColumnSpec {
  readonly name: { readonly some: string };
}

export interface SqlSnapshotResult {
  readonly schema: { readonly elements: readonly SqlColumnSpec[] };
  readonly rows: readonly (readonly unknown[])[];
}

export type MigrationSnapshots = Record<MigrationTableName, readonly [SqlSnapshotResult, ...SqlSnapshotResult[]]>;

export interface MigrationValidationSummary {
  readonly routineCount: number;
  readonly npcCount: number;
  readonly appearanceCount: number;
  readonly activeDialogueCount: number;
}

/**
 * Validate additive SpacetimeDB migration snapshots between baseline (6be9665d)
 * and candidate (#489 / 8852797c):
 * - Preserves all baseline columns in order and checks exact additive columns
 *   (`active_dialogue` gains `social_greeting`, all other tracked tables unchanged).
 * - Preserves resident routines, aspiration deadlines, player appearances, NPCs,
 *   active dialogues (with default `social_greeting: ''`), monotonic world clock,
 *   environment and payroll rows.
 */
export function validateMigrationSnapshots(
  legacy: MigrationSnapshots,
  migrated: MigrationSnapshots,
  cookRuntimeId: string | number,
  expectedRoutineCount = 16,
): MigrationValidationSummary {
  const entries = Object.entries(BASELINE_TO_CANDIDATE_SCHEMA_ADDITIONS) as [
    MigrationTableName,
    readonly string[],
  ][];
  const readRows = (phase: MigrationSnapshots, comparePrevious?: MigrationSnapshots) =>
    entries.map(([table, extra]) => {
      const result = phase[table]?.[0];
      if (!result) assert.fail(`Missing SQL snapshot result for ${table}`);
      if (comparePrevious) {
        const previous = comparePrevious[table][0].schema.elements;
        const columns = result.schema.elements;
        assert.deepEqual(
          columns.slice(0, previous.length),
          previous,
          `Existing columns changed for ${table}`,
        );
        assert.deepEqual(
          columns.slice(previous.length).map((column) => column.name.some),
          [...extra],
          `Unexpected column additions for ${table}`,
        );
      }
      return result.rows;
    });

  const [routines, looks, actors, dialogues, time, environment, payroll] = readRows(legacy);
  const [after, appearances, npcs, migratedDialogues, now, current, retained] = readRows(migrated, legacy);

  assert(
    routines!.length === expectedRoutineCount && routines!.some((r) => String(r[2]) === String(cookRuntimeId)),
    `Expected ${expectedRoutineCount} retained resident routines including cook ${cookRuntimeId}, got ${routines!.length}`,
  );
  assert.equal(looks!.length, 2, 'Expected both player appearance rows');
  assert(actors!.length > 0, 'Expected world_npc rows');
  assert(dialogues!.length > 0, 'Expected at least one seeded active_dialogue row to verify column default');

  // Scheduled ticks can run between SQL reads. Long-lived aspiration deadlines
  // distinguish retained resident state from a freshly initialized routine.
  for (const row of routines!) {
    const kept = after!.find((r) => r[0] === row[0]);
    if (!kept) assert.fail(`Missing retained town_routine row ${String(row[0])}`);
    assert.deepEqual(kept.slice(0, 3), row.slice(0, 3));
    assert(Number(kept[3]) >= Number(row[3]), 'Routine last_tick regressed');
    assert.equal(
      Number(kept[4]) - Number(kept[3]),
      Number(row[4]) - Number(row[3]),
      'Routine calendar offset drifted',
    );
    const continuity = (record: readonly unknown[]) => {
      const autonomy = JSON.parse(String(record[5])).autonomy;
      const aspiration = autonomy.desires.find((goal: { horizon: string }) => goal.horizon === 'aspiration');
      assert(aspiration?.expiresTick, 'Missing resident aspiration deadline');
      return [autonomy.traits, aspiration.target, aspiration.expiresTick];
    };
    assert.deepEqual(continuity(kept), continuity(row));
  }

  for (const look of looks!) {
    assert(
      appearances!.some((r) => JSON.stringify(r) === JSON.stringify(look)),
      'player_appearance row was not retained cleanly',
    );
  }

  for (const actor of actors!) {
    const migratedActor = npcs!.find((row) => row[0] === actor[0]);
    assert.deepEqual(migratedActor?.slice(0, 3), actor.slice(0, 3));
  }

  assert.equal(migratedDialogues!.length, dialogues!.length, 'active_dialogue row count changed across migration');
  for (const row of dialogues!) {
    assert(
      migratedDialogues!.some((afterRow) => JSON.stringify(afterRow) === JSON.stringify([...row, ''])),
      'active_dialogue row did not receive empty social_greeting default',
    );
  }

  assert.deepEqual(retained, payroll, 'town_payroll changed across migration');
  assert(Number(now![0]![1]) >= Number(time![0]![1]), 'world_clock authority_tick regressed');
  assert.deepEqual(current, environment, 'world_environment changed across migration');

  return {
    routineCount: routines!.length,
    npcCount: actors!.length,
    appearanceCount: looks!.length,
    activeDialogueCount: dialogues!.length,
  };
}

export interface StreetlampPlanLike {
  readonly id: bigint;
  readonly objectId: string;
  readonly tileX: number;
  readonly tileY: number;
}

export interface StreetlampRowLike {
  readonly id: bigint;
  readonly kind: string;
  readonly spaceId: number;
  readonly tileX: number;
  readonly tileY: number;
  readonly lit: boolean;
}

export function yarrowStreetlampPlans<T extends StreetlampPlanLike>(plans: readonly T[]): T[] {
  return plans.filter((plan) => plan.objectId.startsWith('yarrow-'));
}

export function verifyYarrowStreetlamps(
  placeables: readonly StreetlampRowLike[],
  expectedPlans: readonly StreetlampPlanLike[],
  expectLit: boolean,
): void {
  assert(expectedPlans.length >= 8, `Expected at least 8 Yarrow streetlamp plans, got ${expectedPlans.length}`);
  const byId = new Map(placeables.map((row) => [row.id, row]));
  for (const plan of expectedPlans) {
    const row = byId.get(plan.id);
    if (!row) assert.fail(`Missing materialized Yarrow streetlamp ${plan.objectId} (${plan.id})`);
    assert.equal(row.kind, 'hearth_streetlamp', `Unexpected kind for ${plan.objectId}`);
    assert.equal(row.spaceId, 0, `Unexpected spaceId for ${plan.objectId}`);
    assert.equal(row.tileX, plan.tileX, `Unexpected tileX for ${plan.objectId}`);
    assert.equal(row.tileY, plan.tileY, `Unexpected tileY for ${plan.objectId}`);
    assert.equal(row.lit, expectLit, `Expected ${plan.objectId} lit=${String(expectLit)}, got ${String(row.lit)}`);
  }
}

export function verifyYarrowStreetlampsRemoved(
  placeables: readonly StreetlampRowLike[],
  yarrowPlans: readonly StreetlampPlanLike[],
): void {
  const yarrowIds = new Set(yarrowPlans.map((plan) => plan.id));
  const remaining = placeables.filter((row) => yarrowIds.has(row.id));
  assert.equal(
    remaining.length,
    0,
    `Expected all Yarrow streetlamps removed on map rollback, still found ${remaining.map((r) => String(r.id)).join(', ')}`,
  );
}

export function verifyInnBoardScoping<T extends { readonly seats: readonly unknown[] }>(
  insideNotice: string,
  outsideNotice: string,
  decodeNotice: (notice: string) => T | null,
): T {
  assert.equal(
    decodeNotice(outsideNotice),
    null,
    'Dining room service projection must not be exposed to a player outside the inn',
  );
  const inside = decodeNotice(insideNotice);
  if (!inside || inside.seats.length === 0) {
    assert.fail('Expected structured evening supper projection inside the inn');
  }
  return inside;
}

export function verifyPrivateSocialGreeting(
  firstInterlocutorGreeting: string,
  repeatInterlocutorGreeting: string,
  bystanderGreeting: string,
): void {
  assert(firstInterlocutorGreeting.trim().length > 0, 'Expected non-empty initial social greeting');
  assert.equal(
    repeatInterlocutorGreeting,
    'Always glad to trade a few words when our paths cross.',
    'Expected interlocutor repeat dialogue to reflect recorded private player memory',
  );
  assert(bystanderGreeting.trim().length > 0, 'Expected non-empty bystander greeting');
  assert.notEqual(
    bystanderGreeting,
    repeatInterlocutorGreeting,
    'Other player must not see another player’s private dialogue memory cue',
  );
}

export interface ShipmentNoticeLike {
  readonly lotId: string;
  readonly status: string;
  readonly itemKind: string;
  readonly quantity: number;
  readonly destination: string;
  readonly atQuay: boolean;
}

export function verifyShipmentOwnerScoping(
  ownerRows: readonly ShipmentNoticeLike[],
  bystanderRows: readonly ShipmentNoticeLike[],
  expected: Partial<ShipmentNoticeLike>,
): ShipmentNoticeLike {
  assert.deepEqual(bystanderRows, [], 'own_shipment must stay empty for non-owner connected clients');
  assert.equal(ownerRows.length, 1, `Expected 1 owner shipment row, got ${ownerRows.length}`);
  const row = ownerRows[0]!;
  for (const [key, value] of Object.entries(expected)) {
    assert.equal(
      row[key as keyof ShipmentNoticeLike],
      value,
      `Unexpected shipment.${key}: expected ${String(value)}, got ${String(row[key as keyof ShipmentNoticeLike])}`,
    );
  }
  return row;
}
