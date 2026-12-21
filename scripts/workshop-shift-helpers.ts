import assert from 'node:assert/strict';
import {
  HEARTH_ISLANDS,
  homesteadMarkerPlacementTiles,
} from '../packages/sim/src/index.js';
import type { EnterpriseCandidate, EnterpriseState, WageSettlementReceipt } from '../packages/sim/src/living/enterprise.js';
import { initialWellbeing } from '../packages/sim/src/living/needs.js';
import type { Works } from '../packages/sim/src/automation/index.js';

export interface ParsedOwnEnterpriseSnapshot {
  readonly spaceId: number;
  readonly owner: string;
  readonly state: EnterpriseState;
  readonly availableBronze: number;
  readonly works: Works;
  readonly walletBronze: string;
  readonly tick: string;
  readonly calendarTick: string;
  readonly candidates: readonly EnterpriseCandidate[];
  readonly statusMessage: string | null;
}

export interface HouseholdAccountSnapshot {
  readonly id: string;
  readonly bronze: number;
  readonly earned: number;
  readonly spent: number;
}

export interface SqlQueryResult {
  readonly schema: { readonly elements: readonly { readonly name: { readonly some: string } }[] };
  readonly rows: readonly (readonly unknown[])[];
}

const DECIMAL_UINT_RE = /^(0|[1-9][0-9]*)$/;

/**
 * Validate and parse the single-row `own_enterprise` view projection.
 * Enforces owner match, lossless decimal strings for u64 fields, and full
 * privacy redaction of resident wellbeing (no raw need scores or urgent lists).
 */
export function parseOwnEnterpriseSnapshot(
  rows: readonly { readonly snapshotJson: string }[],
  expectedOwnerHex: string,
  expectedSpaceId?: number,
): ParsedOwnEnterpriseSnapshot {
  assert.equal(rows.length, 1, `Expected 1 own_enterprise row, got ${rows.length}`);
  const parsed = JSON.parse(rows[0]!.snapshotJson) as ParsedOwnEnterpriseSnapshot;
  assert.equal(parsed.owner, expectedOwnerHex, 'own_enterprise owner mismatch');
  if (expectedSpaceId !== undefined) {
    assert.equal(parsed.spaceId, expectedSpaceId, 'own_enterprise spaceId mismatch');
  }
  assert.equal(parsed.state.owner, expectedOwnerHex, 'own_enterprise state.owner mismatch');
  assert.equal(parsed.state.spaceId, parsed.spaceId, 'own_enterprise state.spaceId mismatch');
  assert.match(parsed.walletBronze, DECIMAL_UINT_RE, 'walletBronze must be a decimal string');
  assert.match(parsed.tick, DECIMAL_UINT_RE, 'tick must be a decimal string');
  assert.match(parsed.calendarTick, DECIMAL_UINT_RE, 'calendarTick must be a decimal string');
  assert.equal(parsed.statusMessage, null, 'statusMessage must be null');
  assert(Array.isArray(parsed.candidates) && parsed.candidates.length > 0, 'Expected enterprise candidates');
  const neutral = initialWellbeing();
  for (const candidate of parsed.candidates) {
    assert.deepEqual(
      candidate.wellbeing,
      neutral,
      `Candidate ${candidate.residentId} leaked non-neutral wellbeing in own_enterprise`,
    );
  }
  return parsed;
}

/**
 * Parse Willowharbour's private `inn_supply` SQL readback for one household wallet.
 */
export function parseInnHouseholdAccount(
  sqlResults: readonly SqlQueryResult[],
  householdId: string,
): HouseholdAccountSnapshot {
  const result = sqlResults[0];
  assert(result, 'Missing SQL result for inn_supply');
  const snapshotIdx = result.schema.elements.findIndex((col) => col.name.some === 'snapshot');
  assert(snapshotIdx >= 0, 'Missing snapshot column in inn_supply SQL response');
  const row = result.rows[0];
  assert(row, 'Missing willowharbour row in inn_supply');
  const inn = JSON.parse(String(row[snapshotIdx])) as {
    economy?: { households?: { id: string; bronze: number; earned: number; spent?: number }[] };
  };
  const acct = inn.economy?.households?.find((h) => h.id === householdId);
  if (!acct) {
    return { id: householdId, bronze: 0, earned: 0, spent: 0 };
  }
  return {
    id: acct.id,
    bronze: acct.bronze,
    earned: acct.earned,
    spent: acct.spent ?? 0,
  };
}

export interface ConservationInput {
  readonly initialWalletBronze: bigint;
  readonly finalWalletBronze: bigint;
  readonly operatingBronze: number;
  readonly reservedBronze: number;
  readonly spentBronze: number;
  readonly receipts: readonly WageSettlementReceipt[];
  readonly expectedWageBronze: number;
  readonly householdEarnedBefore: number;
  readonly householdEarnedAfter: number;
  readonly householdBronzeBefore?: number;
  readonly householdBronzeAfter?: number;
}

/**
 * Verify exact bronze conservation across player wallet debits/credits,
 * enterprise operating escrow, settlement receipts, and household earnings.
 */
export function verifyShiftWageAndConservation(input: ConservationInput): WageSettlementReceipt {
  assert.equal(input.receipts.length, 1, `Expected exactly 1 settlement receipt, got ${input.receipts.length}`);
  const receipt = input.receipts[0]!;
  assert.equal(receipt.paidBronze, input.expectedWageBronze, 'Unexpected settlement paidBronze');
  assert.equal(receipt.releasedReserveBronze, 0, 'Expected zero unreleased reserve on full target completion');
  assert.equal(input.reservedBronze, 0, 'Expected zero reservedBronze after shift settlement');
  assert.equal(input.spentBronze, input.expectedWageBronze, 'Expected spentBronze to equal paid wage');

  const playerTotal = input.finalWalletBronze + BigInt(input.operatingBronze) + BigInt(input.spentBronze);
  assert.equal(
    playerTotal,
    input.initialWalletBronze,
    `Debit/credit conservation violated: wallet(${input.finalWalletBronze}) + operating(${input.operatingBronze}) + spent(${input.spentBronze}) != initial(${input.initialWalletBronze})`,
  );

  const earnedDelta = input.householdEarnedAfter - input.householdEarnedBefore;
  assert.equal(
    earnedDelta,
    input.expectedWageBronze,
    `Expected exactly-once household earned delta ${input.expectedWageBronze}, got ${earnedDelta}`,
  );
  if (input.householdBronzeBefore !== undefined && input.householdBronzeAfter !== undefined) {
    const bronzeDelta = input.householdBronzeAfter - input.householdBronzeBefore;
    assert.equal(
      bronzeDelta,
      input.expectedWageBronze,
      `Expected immediate household bronze delta ${input.expectedWageBronze}, got ${bronzeDelta}`,
    );
  }
  return receipt;
}

export interface CompetingOwnerIsolationInput {
  readonly primaryOwnerHex: string;
  readonly primarySpaceId: number;
  readonly competitorOwnerHex: string;
  readonly competitorSpaceId: number;
  readonly competitorRowsOutside: readonly { readonly snapshotJson: string }[];
  readonly competitorRowsInsidePrimary: readonly { readonly snapshotJson: string }[];
  readonly competitorRowsInsideOwn: readonly { readonly snapshotJson: string }[];
  readonly hiredResidentId: string;
}

/**
 * Verify competing owner isolation:
 * - Competitor receives no `own_enterprise` rows outside or while visiting primary's plot.
 * - Competitor inside their own homestead sees only their own enterprise and sees
 *   primary's hired resident flagged as `alreadyEmployedElsewhere: true`.
 */
export function verifyCompetingOwnerIsolation(
  input: CompetingOwnerIsolationInput,
): ParsedOwnEnterpriseSnapshot {
  assert.deepEqual(input.competitorRowsOutside, [], 'Competitor must not see own_enterprise on topside');
  assert.deepEqual(
    input.competitorRowsInsidePrimary,
    [],
    'Competitor visiting primary homestead must not see primary own_enterprise',
  );
  const own = parseOwnEnterpriseSnapshot(
    input.competitorRowsInsideOwn,
    input.competitorOwnerHex,
    input.competitorSpaceId,
  );
  assert.notEqual(own.owner, input.primaryOwnerHex, 'Competitor snapshot owner collided with primary');
  assert.notEqual(own.spaceId, input.primarySpaceId, 'Competitor snapshot spaceId collided with primary');
  const hired = own.candidates.find((c) => c.residentId === input.hiredResidentId);
  assert(hired, `Expected resident ${input.hiredResidentId} in competitor candidates`);
  assert.equal(
    hired.alreadyEmployedElsewhere,
    true,
    `Expected resident ${input.hiredResidentId} to be flagged alreadyEmployedElsewhere for competitor`,
  );
  return own;
}

/**
 * Find clear Willowharbour homestead deed anchors near a target tile, excluding
 * blocked cells and any anchor within Chebyshev distance 4 of existing anchors.
 */
export function findWillowharbourHomesteadAnchors(
  blocked: Uint8Array,
  width: number,
  height: number,
  targetX: number,
  targetY: number,
  excludeAnchors: readonly { readonly tileX: number; readonly tileY: number }[] = [],
  limit = 16,
): { readonly tileX: number; readonly tileY: number }[] {
  const bounds = HEARTH_ISLANDS.willowharbour;
  const minX = Math.max(2, bounds.minX + 2);
  const maxX = Math.min(width - 3, bounds.maxX - 2);
  const minY = Math.max(3, bounds.minY + 3);
  const maxY = Math.min(height - 4, bounds.maxY - 3);

  const candidates: { tileX: number; tileY: number; dist: number }[] = [];
  for (let tileY = minY; tileY <= maxY; tileY += 1) {
    for (let tileX = minX; tileX <= maxX; tileX += 1) {
      if (
        excludeAnchors.some(
          (other) => Math.abs(other.tileX - tileX) <= 5 && Math.abs(other.tileY - tileY) <= 5,
        )
      ) {
        continue;
      }
      const required = [
        ...homesteadMarkerPlacementTiles(tileX, tileY),
        { tileX, tileY: tileY + 2 },
      ];
      if (required.every((t) => !blocked[t.tileY * width + t.tileX])) {
        candidates.push({
          tileX,
          tileY,
          dist: Math.abs(tileX - targetX) + Math.abs(tileY - targetY),
        });
      }
    }
  }
  candidates.sort((a, b) => a.dist - b.dist || a.tileY - b.tileY || a.tileX - b.tileX);
  return candidates.slice(0, limit).map(({ tileX, tileY }) => ({ tileX, tileY }));
}
