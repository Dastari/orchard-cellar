import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  BASELINE_TO_CANDIDATE_SCHEMA_ADDITIONS,
  validateMigrationSnapshots,
  verifyInnBoardScoping,
  verifyPrivateSocialGreeting,
  verifyShipmentOwnerScoping,
  verifyYarrowStreetlamps,
  verifyYarrowStreetlampsRemoved,
  yarrowStreetlampPlans,
  type MigrationSnapshots,
  type SqlSnapshotResult,
  type StreetlampPlanLike,
  type StreetlampRowLike,
} from './village-migration-helpers.js';

function cols(...names: string[]) {
  return { elements: names.map((name) => ({ name: { some: name } })) };
}

function makeSnapshots(overrides: {
  legacy?: Partial<Record<keyof MigrationSnapshots, SqlSnapshotResult>>;
  migrated?: Partial<Record<keyof MigrationSnapshots, SqlSnapshotResult>>;
} = {}): { legacy: MigrationSnapshots; migrated: MigrationSnapshots } {
  const routineRows = Array.from({ length: 16 }, (_, idx) => [
    `willowharbour:resident:${idx === 0 ? 9001 : 9001 + idx}`,
    'willowharbour',
    idx === 0 ? 9001 : 9001 + idx,
    1000,
    1500,
    JSON.stringify({
      autonomy: {
        traits: ['steady'],
        desires: [{ horizon: 'aspiration', target: 'cook', expiresTick: 99999 }],
      },
    }),
  ]);
  const migratedRoutineRows = routineRows.map((row) => [row[0], row[1], row[2], 1020, 1520, row[5]]);
  const appearances = [
    ['id0', 'body', 'hair', ''],
    ['id1', 'body', 'hair', 'hearth_common_head'],
  ];
  const npcs = [
    [9001, 'willow_cook', 'Nell', 'service', 'steady'],
    [9002, 'willow_farmer', 'Otto', '', ''],
  ];
  const dialogues = [['id0', 9001, 'dialogue:willow_cook', 'greeting']];
  const migratedDialogues = [['id0', 9001, 'dialogue:willow_cook', 'greeting', '']];

  const legacy: MigrationSnapshots = {
    town_routine: [
      overrides.legacy?.town_routine ?? {
        schema: cols('key', 'town', 'npc_id', 'last_tick', 'calendar_tick', 'state'),
        rows: routineRows,
      },
    ],
    player_appearance: [
      overrides.legacy?.player_appearance ?? {
        schema: cols('identity', 'body', 'hair', 'visible_gear'),
        rows: appearances,
      },
    ],
    world_npc: [
      overrides.legacy?.world_npc ?? {
        schema: cols('id', 'kind', 'display_name', 'resident_action', 'resident_mood'),
        rows: npcs,
      },
    ],
    active_dialogue: [
      overrides.legacy?.active_dialogue ?? {
        schema: cols('identity', 'npc_id', 'dialogue_id', 'node_id'),
        rows: dialogues,
      },
    ],
    world_clock: [
      overrides.legacy?.world_clock ?? {
        schema: cols('id', 'authority_tick'),
        rows: [[0, 5000]],
      },
    ],
    world_environment: [
      overrides.legacy?.world_environment ?? {
        schema: cols('id', 'crop_calendar_offset'),
        rows: [[0, 1234]],
      },
    ],
    town_payroll: [
      overrides.legacy?.town_payroll ?? {
        schema: cols('town', 'state'),
        rows: [['willowharbour', '{"revision":1}']],
      },
    ],
  };

  const migrated: MigrationSnapshots = {
    town_routine: [
      overrides.migrated?.town_routine ?? {
        schema: cols('key', 'town', 'npc_id', 'last_tick', 'calendar_tick', 'state'),
        rows: migratedRoutineRows,
      },
    ],
    player_appearance: [
      overrides.migrated?.player_appearance ?? {
        schema: cols('identity', 'body', 'hair', 'visible_gear'),
        rows: appearances,
      },
    ],
    world_npc: [
      overrides.migrated?.world_npc ?? {
        schema: cols('id', 'kind', 'display_name', 'resident_action', 'resident_mood'),
        rows: npcs,
      },
    ],
    active_dialogue: [
      overrides.migrated?.active_dialogue ?? {
        schema: cols('identity', 'npc_id', 'dialogue_id', 'node_id', 'social_greeting'),
        rows: migratedDialogues,
      },
    ],
    world_clock: [
      overrides.migrated?.world_clock ?? {
        schema: cols('id', 'authority_tick'),
        rows: [[0, 5025]],
      },
    ],
    world_environment: [
      overrides.migrated?.world_environment ?? {
        schema: cols('id', 'crop_calendar_offset'),
        rows: [[0, 1234]],
      },
    ],
    town_payroll: [
      overrides.migrated?.town_payroll ?? {
        schema: cols('town', 'state'),
        rows: [['willowharbour', '{"revision":1}']],
      },
    ],
  };

  return { legacy, migrated };
}

describe('village-migration-helpers', () => {
  it('validates clean 6be9665d -> 8852797c additive schema and retained row snapshots', () => {
    expect(BASELINE_TO_CANDIDATE_SCHEMA_ADDITIONS.active_dialogue).toEqual(['social_greeting']);
    const { legacy, migrated } = makeSnapshots();
    expect(validateMigrationSnapshots(legacy, migrated, 9001)).toEqual({
      routineCount: 16,
      npcCount: 2,
      appearanceCount: 2,
      activeDialogueCount: 1,
    });
  });

  it('rejects unexpected schema additions, missing social_greeting default, or routine drift', () => {
    const unexpectedCol = makeSnapshots({
      migrated: {
        world_npc: {
          schema: cols('id', 'kind', 'display_name', 'resident_action', 'resident_mood', 'extra_col'),
          rows: [
            [9001, 'willow_cook', 'Nell', 'service', 'steady', ''],
            [9002, 'willow_farmer', 'Otto', '', '', ''],
          ],
        },
      },
    });
    expect(() => validateMigrationSnapshots(unexpectedCol.legacy, unexpectedCol.migrated, 9001)).toThrow(
      /Unexpected column additions/,
    );

    const badDialogueDefault = makeSnapshots({
      migrated: {
        active_dialogue: {
          schema: cols('identity', 'npc_id', 'dialogue_id', 'node_id', 'social_greeting'),
          rows: [['id0', 9001, 'dialogue:willow_cook', 'greeting', 'unexpected']],
        },
      },
    });
    expect(() => validateMigrationSnapshots(badDialogueDefault.legacy, badDialogueDefault.migrated, 9001)).toThrow(
      /social_greeting default/,
    );

    const regressedClock = makeSnapshots({
      migrated: {
        world_clock: {
          schema: cols('id', 'authority_tick'),
          rows: [[0, 4999]],
        },
      },
    });
    expect(() => validateMigrationSnapshots(regressedClock.legacy, regressedClock.migrated, 9001)).toThrow(
      /authority_tick regressed/,
    );
  });

  it('validates Yarrow #483 streetlamp materialization, day/night lighting, and rollback removal', () => {
    const plans: StreetlampPlanLike[] = [
      { id: 100n, objectId: 'willow-lamp-1', tileX: 120, tileY: 440 },
      ...Array.from({ length: 8 }, (_, i) => ({
        id: BigInt(200 + i),
        objectId: `yarrow-lamp-${i}`,
        tileX: 460 + i,
        tileY: 365,
      })),
    ];
    const yarrowOnly = yarrowStreetlampPlans(plans);
    expect(yarrowOnly).toHaveLength(8);

    const makeRows = (lit: boolean): StreetlampRowLike[] =>
      plans.map((p) => ({
        id: p.id,
        kind: 'hearth_streetlamp',
        spaceId: 0,
        tileX: p.tileX,
        tileY: p.tileY,
        lit,
      }));

    expect(() => verifyYarrowStreetlamps(makeRows(false), yarrowOnly, false)).not.toThrow();
    expect(() => verifyYarrowStreetlamps(makeRows(true), yarrowOnly, true)).not.toThrow();
    expect(() => verifyYarrowStreetlamps(makeRows(false), yarrowOnly, true)).toThrow(/lit=true/);

    const rolledBack = makeRows(false).filter((row) => row.id === 100n);
    expect(() => verifyYarrowStreetlampsRemoved(rolledBack, yarrowOnly)).not.toThrow();
    expect(() => verifyYarrowStreetlampsRemoved(makeRows(false), yarrowOnly)).toThrow(/removed on map rollback/);
  });

  it('validates #488 inn board scoping, private social greeting isolation, and owner-only shipments', () => {
    const decode = (notice: string) => (notice.includes('INN_JSON') ? { seats: [{ seatId: 's1' }] } : null);
    expect(verifyInnBoardScoping('supper INN_JSON', 'regular board', decode).seats).toHaveLength(1);
    expect(() => verifyInnBoardScoping('supper INN_JSON', 'leaked INN_JSON', decode)).toThrow(/outside the inn/);

    expect(() =>
      verifyPrivateSocialGreeting(
        'Welcome. Mind the work area and take your time.',
        'Always glad to trade a few words when our paths cross.',
        'Welcome. Mind the work area and take your time.',
      ),
    ).not.toThrow();
    expect(() =>
      verifyPrivateSocialGreeting(
        'Welcome.',
        'Always glad to trade a few words when our paths cross.',
        'Always glad to trade a few words when our paths cross.',
      ),
    ).toThrow(/private dialogue memory cue/);

    const ownerRow = {
      lotId: 'shipment/42',
      status: 'cart_in_transit',
      itemKind: 'apple',
      quantity: 2,
      destination: 'orchard',
      atQuay: false,
    };
    expect(verifyShipmentOwnerScoping([ownerRow], [], { status: 'cart_in_transit', quantity: 2 })).toEqual(ownerRow);
    expect(() => verifyShipmentOwnerScoping([ownerRow], [ownerRow], { status: 'cart_in_transit' })).toThrow(
      /non-owner connected clients/,
    );
  });

  it('keeps scripts/village-migration-run.sh syntactically valid and pinned to the 6be9665d baseline', () => {
    const scriptPath = resolve(import.meta.dirname, 'village-migration-run.sh');
    execFileSync('bash', ['-n', scriptPath]);
    const content = readFileSync(scriptPath, 'utf8');
    expect(content).toContain('6be9665d8240f477f3d882a7099e67bcebf8e278');
    expect(content).toContain('active_dialogue');
    expect(content).toContain('--delete-data=never');
  });
});
