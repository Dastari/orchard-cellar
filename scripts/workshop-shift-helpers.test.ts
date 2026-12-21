import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createEnterprise, type WageSettlementReceipt } from '../packages/sim/src/living/enterprise.js';
import { initialWellbeing } from '../packages/sim/src/living/needs.js';
import { createWorks } from '../packages/sim/src/automation/index.js';
import {
  findWillowharbourHomesteadAnchors,
  parseInnHouseholdAccount,
  parseOwnEnterpriseSnapshot,
  verifyCompetingOwnerIsolation,
  verifyShiftWageAndConservation,
} from './workshop-shift-helpers.js';

function makeWireSnapshot(owner: string, spaceId: number, overrides: Record<string, unknown> = {}) {
  const state = createEnterprise(owner, spaceId, { tick: 100 });
  return {
    snapshotJson: JSON.stringify({
      spaceId,
      owner,
      state,
      availableBronze: 0,
      works: createWorks(owner),
      walletBronze: '200',
      tick: '100',
      calendarTick: '11250',
      candidates: [
        {
          residentId: '4294966933',
          definitionId: 'npc:willow_carpenter',
          name: 'Carpenter',
          role: 'carpenter',
          householdId: 'npc:willow_carpenter',
          villageDuty: { startTick: 1500, endTick: 9000 },
          wageFloorBronze: 12,
          craftFit: 92,
          commuteTicks: 40,
          routeReachable: true,
          alreadyEmployedElsewhere: false,
          wellbeing: initialWellbeing(),
          seed: 4294966933,
        },
      ],
      statusMessage: null,
      ...overrides,
    }),
  };
}

function makeReceipt(paidBronze: number): WageSettlementReceipt {
  return {
    receiptId: 'rcpt:10000:1',
    owner: 'owner-a',
    spaceId: 10000,
    contractId: 'emp:1',
    shiftSequence: 1,
    residentId: '4294966933',
    residentName: 'Carpenter',
    householdId: 'npc:willow_carpenter',
    workUnits: 8,
    targetWorkUnits: 8,
    itemsConsumed: { wood: 2 },
    itemsProduced: { plank: 8 },
    paidBronze,
    releasedReserveBronze: 0,
    tick: 600,
    reason: 'target_complete',
  };
}

describe('workshop-shift-helpers', () => {
  it('parses ownEnterprise wire snapshot and rejects leaked private wellbeing', () => {
    const valid = parseOwnEnterpriseSnapshot([makeWireSnapshot('owner-a', 10000)], 'owner-a', 10000);
    expect(valid.walletBronze).toBe('200');
    expect(valid.candidates[0]!.wellbeing).toEqual(initialWellbeing());

    const leakedWellbeing = initialWellbeing();
    leakedWellbeing.urgent = ['toilet'];
    const leaked = makeWireSnapshot('owner-a', 10000, {
      candidates: [
        {
          ...valid.candidates[0]!,
          wellbeing: leakedWellbeing,
        },
      ],
    });
    expect(() => parseOwnEnterpriseSnapshot([leaked], 'owner-a', 10000)).toThrow(/non-neutral wellbeing/);
  });

  it('parses willowharbour household bronze and earned totals from SQL response', () => {
    const acct = parseInnHouseholdAccount(
      [
        {
          schema: { elements: [{ name: { some: 'snapshot' } }] },
          rows: [
            [
              JSON.stringify({
                economy: {
                  households: [{ id: 'npc:willow_carpenter', bronze: 28, earned: 16, spent: 4 }],
                },
              }),
            ],
          ],
        },
      ],
      'npc:willow_carpenter',
    );
    expect(acct).toEqual({ id: 'npc:willow_carpenter', bronze: 28, earned: 16, spent: 4 });
  });

  it('enforces exact debit/credit conservation and rejects double pay', () => {
    const receipt = makeReceipt(16);
    expect(
      verifyShiftWageAndConservation({
        initialWalletBronze: 250n,
        finalWalletBronze: 210n,
        operatingBronze: 24,
        reservedBronze: 0,
        spentBronze: 16,
        receipts: [receipt],
        expectedWageBronze: 16,
        householdEarnedBefore: 10,
        householdEarnedAfter: 26,
        householdBronzeBefore: 10,
        householdBronzeAfter: 26,
      }),
    ).toEqual(receipt);

    // Double-paid household fails immediately.
    expect(() =>
      verifyShiftWageAndConservation({
        initialWalletBronze: 250n,
        finalWalletBronze: 210n,
        operatingBronze: 24,
        reservedBronze: 0,
        spentBronze: 16,
        receipts: [receipt],
        expectedWageBronze: 16,
        householdEarnedBefore: 10,
        householdEarnedAfter: 42,
      }),
    ).toThrow(/exactly-once household earned delta/);

    // Unconserved bronze fails immediately.
    expect(() =>
      verifyShiftWageAndConservation({
        initialWalletBronze: 250n,
        finalWalletBronze: 211n,
        operatingBronze: 24,
        reservedBronze: 0,
        spentBronze: 16,
        receipts: [receipt],
        expectedWageBronze: 16,
        householdEarnedBefore: 10,
        householdEarnedAfter: 26,
      }),
    ).toThrow(/Debit\/credit conservation violated/);
  });

  it('verifies competing owner isolation and alreadyEmployedElsewhere flag', () => {
    const base = parseOwnEnterpriseSnapshot([makeWireSnapshot('owner-b', 10001)], 'owner-b', 10001);
    const employedRow = makeWireSnapshot('owner-b', 10001, {
      candidates: [{ ...base.candidates[0]!, alreadyEmployedElsewhere: true }],
    });
    const checked = verifyCompetingOwnerIsolation({
      primaryOwnerHex: 'owner-a',
      primarySpaceId: 10000,
      competitorOwnerHex: 'owner-b',
      competitorSpaceId: 10001,
      competitorRowsOutside: [],
      competitorRowsInsidePrimary: [],
      competitorRowsInsideOwn: [employedRow],
      hiredResidentId: '4294966933',
    });
    expect(checked.owner).toBe('owner-b');

    expect(() =>
      verifyCompetingOwnerIsolation({
        primaryOwnerHex: 'owner-a',
        primarySpaceId: 10000,
        competitorOwnerHex: 'owner-b',
        competitorSpaceId: 10001,
        competitorRowsOutside: [],
        competitorRowsInsidePrimary: [makeWireSnapshot('owner-a', 10000)],
        competitorRowsInsideOwn: [employedRow],
        hiredResidentId: '4294966933',
      }),
    ).toThrow(/visiting primary homestead/);
  });

  it('selects clear Willowharbour homestead anchors outside excluded spacing', () => {
    const blocked = new Uint8Array(512 * 512);
    const first = findWillowharbourHomesteadAnchors(blocked, 512, 512, 149, 405, [], 4);
    expect(first[0]).toEqual({ tileX: 149, tileY: 405 });
    const second = findWillowharbourHomesteadAnchors(blocked, 512, 512, 149, 405, [first[0]!], 4);
    expect(Math.max(Math.abs(second[0]!.tileX - 149), Math.abs(second[0]!.tileY - 405))).toBeGreaterThan(5);
  });

  it('keeps workshop-shift-run.sh syntactically valid and scoped to disposable loopback cleanup', () => {
    const runnerPath = resolve(process.cwd(), 'scripts/workshop-shift-run.sh');
    execFileSync('bash', ['-n', runnerPath]);
    const source = readFileSync(runnerPath, 'utf8');
    expect(source).toContain('umask 077');
    expect(source).toContain('mktemp -d /tmp/orchard-workshop-shift.XXXXXXXX');
    expect(source).toContain('trap cleanup EXIT');
    expect(source).toContain('127.0.0.1');
  });
});
