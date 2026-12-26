import {
  accepts,
  byHand,
  command as workshopCommand,
  countOf as countKind,
  jobOf,
  staffable,
  total as stockTotal,
  type Made,
  type Machine,
  type MachineCatalogue,
  type MachineSpec,
  type Site,
  type Stack,
  type Works,
} from '../automation/index.js';
import { siteError } from '../automation/model.js';
import type { ContainerSnapshot } from '../item-containers.js';
import { AUTHORITY_TICKS_PER_DAY, clockMinutesAtDayProgress, dayProgressAtClockTime } from '../time.js';
import { chooseOpportunity } from './intentions.js';
import { DAY_MINUTES } from '../calendar-pace.js';
import { calendarHourTicks, type Wellbeing } from './needs.js';

export const ENTERPRISE_LIMITS = {
  /** One real day of unattended new work at 20 Hz authority ticks. */
  maxMandateTicks: 20 * 60 * 60 * 24,
  defaultMandateTicks: 20 * 60 * 60 * 24,
  defaultSpendCapBronze: 750,
  maxSpendCapBronze: 1_000_000,
  maxActiveWorkers: 2,
  maxContracts: 8,
  maxReceipts: 32,
  maxActivity: 32,
  maxRequests: 32,
  maxSettledTombstones: 64,
  maxCommandBytes: 1024,
  minShiftTicks: calendarHourTicks, // 1 game hour (2300 ticks)
  maxShiftTicks: calendarHourTicks * 6, // 6 game hours (13800 ticks)
  defaultWorkCadenceTicks: 20, // 1 second at 20 Hz
  defaultTargetWorkUnits: 24,
  minTargetWorkUnits: 1,
  maxTargetWorkUnits: 192,
  sleepStartTick: Math.round(dayProgressAtClockTime(22) * AUTHORITY_TICKS_PER_DAY),
  sleepEndTick: AUTHORITY_TICKS_PER_DAY,
  minMoodToAccept: 35,
} as const;

export type EnterpriseBlocker =
  | 'out_of_stock'
  | 'output_full'
  | 'machine_missing'
  | 'machine_stopped'
  | 'machine_invalid'
  | 'unfunded'
  | 'mandate_expired'
  | 'spend_cap'
  | 'route_blocked'
  | 'resident_busy'
  | 'urgent_need'
  | 'paused';

export type OfferDecisionReason =
  | 'accepted'
  | 'unfunded_offer'
  | 'mandate_expired'
  | 'spend_cap_exceeded'
  | 'business_paused'
  | 'worker_limit_reached'
  | 'machine_not_found'
  | 'machine_unsupported'
  | 'machine_already_staffed'
  | 'invalid_shift_window'
  | 'village_duty_overlap'
  | 'sleep_window_overlap'
  | 'already_employed'
  | 'route_unreachable'
  | 'urgent_need'
  | 'low_mood'
  | 'wage_below_floor'
  | 'declined_utility';

export type SettlementReason = 'shift_complete' | 'target_complete' | 'paused' | 'dismissed' | 'mandate_expired';

export type AttendancePhase =
  | 'off_shift'
  | 'commuting_to_work'
  | 'attending'
  | 'working'
  | 'blocked'
  | 'commuting_home';

export interface DutyWindow {
  readonly startTick: number;
  readonly endTick: number;
}

export interface EnterpriseCandidate {
  readonly residentId: string;
  readonly definitionId: string;
  readonly name: string;
  readonly role: string;
  readonly householdId: string;
  readonly villageDuty: DutyWindow;
  readonly sleepWindow?: DutyWindow;
  readonly wageFloorBronze: number;
  readonly craftFit: number;
  readonly commuteTicks: number;
  readonly routeReachable: boolean;
  readonly alreadyEmployedElsewhere: boolean;
  readonly wellbeing: Wellbeing;
  readonly seed: number;
}

export interface EnterpriseOfferTerms {
  readonly residentId: string;
  readonly machineId: number;
  readonly shiftStartTick: number;
  readonly shiftEndTick: number;
  readonly wageBronze: number;
  readonly targetWorkUnits: number;
  readonly workCadenceTicks?: number;
}

export interface OfferDecision {
  readonly accepted: boolean;
  readonly reason: OfferDecisionReason;
  readonly explanation: string;
  readonly minimumWageBronze: number;
  readonly score: number;
}

export interface ActiveShiftLedger {
  sequence: number;
  calendarDay: number;
  startedTick: number;
  reservedBronze: number;
  accruedBronze: number;
  paidBronze: number;
  workUnits: number;
  attendedTicks: number;
  itemsConsumed: Record<string, number>;
  itemsProduced: Record<string, number>;
  settled: boolean;
}

export interface EmploymentContract {
  id: string;
  residentId: string;
  residentName: string;
  role: string;
  householdId: string;
  machineId: number;
  shiftStartTick: number;
  shiftEndTick: number;
  commuteTicks: number;
  wageBronze: number;
  targetWorkUnits: number;
  workCadenceTicks: number;
  status: 'active' | 'paused' | 'dismissed';
  attendance: AttendancePhase;
  blocker: EnterpriseBlocker | null;
  commuteProgress: number;
  lastWorkTick: number;
  shiftSequence: number;
  lastSettledSequence: number;
  lastShiftCalendarDay: number;
  /** When the present round of work and pay began. Only on a day longer than 46 minutes. */
  roundTick?: number;
  currentShift: ActiveShiftLedger | null;
  totalPaidBronze: number;
  totalWorkUnits: number;
  totalItemsProduced: number;
}

export interface WageSettlementReceipt {
  readonly receiptId: string;
  readonly owner: string;
  readonly spaceId: number;
  readonly contractId: string;
  readonly shiftSequence: number;
  readonly residentId: string;
  readonly residentName: string;
  readonly householdId: string;
  readonly workUnits: number;
  readonly targetWorkUnits: number;
  readonly itemsConsumed: Readonly<Record<string, number>>;
  readonly itemsProduced: Readonly<Record<string, number>>;
  readonly paidBronze: number;
  readonly releasedReserveBronze: number;
  readonly tick: number;
  readonly reason: SettlementReason;
}

export interface EnterpriseActivityEntry {
  readonly tick: number;
  readonly kind:
    | 'funded'
    | 'withdrawn'
    | 'mandate'
    | 'offer_accepted'
    | 'offer_refused'
    | 'shift_started'
    | 'work_blocked'
    | 'settled'
    | 'paused'
    | 'resumed'
    | 'dismissed';
  readonly summary: string;
  readonly residentId?: string;
  readonly contractId?: string;
  readonly bronze?: number;
}

export interface EnterpriseRequestRecord {
  readonly id: string;
  readonly digest: string;
  readonly revision: number;
  readonly walletDeltaBronze: number;
  readonly settlementIds: readonly string[];
  readonly decision?: OfferDecision;
}

export interface EnterpriseState {
  version: 1;
  owner: string;
  spaceId: number;
  revision: number;
  paused: boolean;
  operatingBronze: number;
  reservedBronze: number;
  spentBronze: number;
  totalSpendCapBronze: number;
  mandateExpiresTick: number;
  nextContractSeq: number;
  nextReceiptSeq: number;
  contracts: EmploymentContract[];
  receipts: WageSettlementReceipt[];
  settledShiftKeys: string[];
  activity: EnterpriseActivityEntry[];
  requests: EnterpriseRequestRecord[];
}

export type EnterpriseCommand = {
  readonly requestId: string;
  readonly revision: number;
} & (
  | { readonly op: 'fund'; readonly amountBronze: number }
  | { readonly op: 'withdraw_funds'; readonly amountBronze: number }
  | { readonly op: 'set_mandate'; readonly spendCapBronze: number; readonly durationTicks: number }
  | ({ readonly op: 'offer_shift' } & EnterpriseOfferTerms)
  | { readonly op: 'pause_business' }
  | { readonly op: 'resume_business' }
  | { readonly op: 'pause_contract'; readonly contractId: string }
  | { readonly op: 'resume_contract'; readonly contractId: string }
  | { readonly op: 'dismiss_worker'; readonly contractId: string }
);

export interface EnterpriseCommandContext {
  readonly actor: string;
  readonly tick: number;
  readonly walletBronze: number;
  readonly works: Works;
  /** The machines of the active content. */
  readonly machines: MachineCatalogue;
  readonly candidates?: readonly EnterpriseCandidate[];
}

export interface EnterpriseCommandResult {
  readonly duplicate: boolean;
  readonly state: EnterpriseState;
  /** Signed delta to apply to the player's personal wallet: negative = debit, positive = credit. */
  readonly walletDeltaBronze: number;
  readonly settlements: readonly WageSettlementReceipt[];
  readonly decision?: OfferDecision;
}

export interface PhysicalPresence {
  readonly residentId: string;
  readonly atWorkstation: boolean;
  readonly routeBlocked?: boolean;
  readonly busy?: boolean;
  readonly urgentNeed?: boolean;
}

/**
 * A shift is paid once, for so much work, and lasts as long as it did on a day of 46 minutes. A longer day holds several
 * such rounds in the same hours: whoever has done the work of one begins the next when its time has come, for the same wage.
 */
export function nextEnterpriseRound(contract: Pick<EmploymentContract, 'roundTick' | 'shiftStartTick' | 'shiftEndTick' | 'commuteTicks'>, tick: number, dayMinutes: number): boolean {
  if (dayMinutes <= DAY_MINUTES || contract.roundTick === undefined) return false;
  return tick - contract.roundTick >= contract.shiftEndTick - Math.max(0, contract.shiftStartTick - contract.commuteTicks);
}

export interface EnterpriseStepInput {
  readonly tick: number;
  readonly calendarTick: number;
  /** How long a day lasts, in real minutes; 46 where nobody says. */
  readonly dayMinutes?: number;
  /** Authoritative physical presence observations keyed by residentId.
   * If omitted for a resident, uses pure commute simulation with `allowSimulatedCommute`. */
  readonly presence?: Readonly<Record<string, PhysicalPresence>>;
  /** Pure simulation fallback for offline/unit scenarios without live world NPC coordinates. */
  readonly allowSimulatedCommute?: boolean;
}

export interface EnterpriseStepResult {
  readonly state: EnterpriseState;
  readonly works: Works;
  readonly changed: boolean;
  readonly workshopChanged: boolean;
  /** Units the staff finished by hand. They count for the owner of the machine. */
  readonly made: readonly Made[];
  readonly settlements: readonly WageSettlementReceipt[];
}

export interface EnterprisePublicWorker {
  readonly residentId: string;
  readonly residentName: string;
  readonly machineId: number;
  readonly attendance: AttendancePhase;
}

export interface EnterprisePublicSummary {
  readonly spaceId: number;
  readonly paused: boolean;
  readonly activeWorkers: readonly EnterprisePublicWorker[];
}

function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

function isUint(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isIdString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= 64 && /^[a-zA-Z0-9:_-]+$/.test(value);
}

function pushBounded<T>(items: T[], entry: T, limit: number): void {
  items.push(entry);
  while (items.length > limit) items.shift();
}

function cloneRecord<T extends Record<string, number>>(record: T): Record<string, number> {
  return { ...record };
}

function cloneContract(c: EmploymentContract): EmploymentContract {
  return {
    ...c,
    currentShift: c.currentShift
      ? {
          ...c.currentShift,
          itemsConsumed: cloneRecord(c.currentShift.itemsConsumed),
          itemsProduced: cloneRecord(c.currentShift.itemsProduced),
        }
      : null,
  };
}

export function cloneEnterpriseState(state: EnterpriseState): EnterpriseState {
  return {
    ...state,
    contracts: state.contracts.map(cloneContract),
    receipts: state.receipts.map((r) => ({
      ...r,
      itemsConsumed: cloneRecord(r.itemsConsumed),
      itemsProduced: cloneRecord(r.itemsProduced),
    })),
    settledShiftKeys: [...state.settledShiftKeys],
    activity: state.activity.map((a) => ({ ...a })),
    requests: state.requests.map((r) => ({
      ...r,
      settlementIds: [...r.settlementIds],
      ...(r.decision ? { decision: { ...r.decision } } : {}),
    })),
  };
}

export function availableOperatingBronze(state: Pick<EnterpriseState, 'operatingBronze' | 'reservedBronze'>): number {
  return Math.max(0, state.operatingBronze - state.reservedBronze);
}

export function recomputeReservedBronze(state: EnterpriseState): number {
  return state.contracts.reduce(
    (sum, c) => sum + (c.currentShift && !c.currentShift.settled ? c.currentShift.reservedBronze : 0),
    0,
  );
}

export function formatClockTick(tickOfDay: number): string {
  const normalized = ((tickOfDay % AUTHORITY_TICKS_PER_DAY) + AUTHORITY_TICKS_PER_DAY) % AUTHORITY_TICKS_PER_DAY;
  const totalMinutes = clockMinutesAtDayProgress(normalized / AUTHORITY_TICKS_PER_DAY);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
}

export function createEnterprise(
  owner: string,
  spaceId: number,
  options: {
    readonly tick?: number;
    readonly spendCapBronze?: number;
    readonly mandateDurationTicks?: number;
  } = {},
): EnterpriseState {
  check(owner.trim().length > 0, 'Missing enterprise owner');
  check(isUint(spaceId) && spaceId <= 65535, 'Invalid enterprise spaceId');
  const tick = options.tick ?? 0;
  check(isUint(tick), 'Invalid starting tick');
  const spendCap = options.spendCapBronze ?? ENTERPRISE_LIMITS.defaultSpendCapBronze;
  check(isUint(spendCap) && spendCap <= ENTERPRISE_LIMITS.maxSpendCapBronze, 'Invalid spend cap');
  const duration = options.mandateDurationTicks ?? ENTERPRISE_LIMITS.defaultMandateTicks;
  check(isUint(duration) && duration <= ENTERPRISE_LIMITS.maxMandateTicks, 'Invalid mandate duration');
  return {
    version: 1,
    owner,
    spaceId,
    revision: 0,
    paused: false,
    operatingBronze: 0,
    reservedBronze: 0,
    spentBronze: 0,
    totalSpendCapBronze: spendCap,
    mandateExpiresTick: tick + duration,
    nextContractSeq: 1,
    nextReceiptSeq: 1,
    contracts: [],
    receipts: [],
    settledShiftKeys: [],
    activity: [],
    requests: [],
  };
}

export function shiftsOverlap(startA: number, endA: number, startB: number, endB: number): boolean {
  return startA < endB && startB < endA;
}

export function hasVillageDutyConflict(
  candidate: Pick<EnterpriseCandidate, 'villageDuty' | 'commuteTicks'>,
  shiftStartTick: number,
  shiftEndTick: number,
): boolean {
  const commute = Math.max(0, candidate.commuteTicks);
  const bufferedStart = Math.max(0, shiftStartTick - commute);
  const bufferedEnd = Math.min(AUTHORITY_TICKS_PER_DAY, shiftEndTick + commute);
  return shiftsOverlap(bufferedStart, bufferedEnd, candidate.villageDuty.startTick, candidate.villageDuty.endTick);
}

export function hasSleepWindowConflict(
  candidate: Pick<EnterpriseCandidate, 'sleepWindow' | 'commuteTicks'>,
  shiftStartTick: number,
  shiftEndTick: number,
): boolean {
  const sleep = candidate.sleepWindow ?? {
    startTick: ENTERPRISE_LIMITS.sleepStartTick,
    endTick: ENTERPRISE_LIMITS.sleepEndTick,
  };
  const commute = Math.max(0, candidate.commuteTicks);
  const bufferedStart = Math.max(0, shiftStartTick - commute);
  const bufferedEnd = Math.min(AUTHORITY_TICKS_PER_DAY, shiftEndTick + commute);
  return shiftsOverlap(bufferedStart, bufferedEnd, sleep.startTick, sleep.endTick);
}

/** Deterministic resident wage floor adjusted for shift length and fatigue. */
export function residentMinimumWage(candidate: EnterpriseCandidate, shiftStartTick: number, shiftEndTick: number): number {
  const duration = Math.max(ENTERPRISE_LIMITS.minShiftTicks, shiftEndTick - shiftStartTick);
  const hours = Math.max(1, Math.ceil(duration / calendarHourTicks));
  const lengthSurcharge = Math.max(0, hours - 2) * 6;
  const fatigueSurcharge = candidate.wellbeing.levels.energy < 450 ? 12 : 0;
  return candidate.wageFloorBronze + lengthSurcharge + fatigueSurcharge;
}

/** Pure, deterministic resident evaluation of a player's funded workshop shift offer. */
export function evaluateEnterpriseOffer(
  state: EnterpriseState,
  works: Works,
  candidate: EnterpriseCandidate,
  terms: EnterpriseOfferTerms,
  tick: number,
  machines: MachineCatalogue,
): OfferDecision {
  const minWage = residentMinimumWage(candidate, terms.shiftStartTick, terms.shiftEndTick);
  const refuse = (reason: OfferDecisionReason, explanation: string, score = 0): OfferDecision => ({
    accepted: false,
    reason,
    explanation,
    minimumWageBronze: minWage,
    score,
  });

  if (state.paused) return refuse('business_paused', 'Resume the workshop enterprise before making offers.');
  if (tick >= state.mandateExpiresTick) {
    return refuse('mandate_expired', 'Mandate expired; renew the operating mandate before hiring.');
  }
  const activeContracts = state.contracts.filter((c) => c.status !== 'dismissed');
  if (activeContracts.length >= ENTERPRISE_LIMITS.maxActiveWorkers) {
    return refuse('worker_limit_reached', `Maximum ${ENTERPRISE_LIMITS.maxActiveWorkers} active workers reached.`);
  }
  const machine = works.machines.find((m) => m.id === terms.machineId);
  if (!machine) return refuse('machine_not_found', `Workshop machine #${terms.machineId} not found.`);
  if (!staffable(machines.machines.get(machine.kind))) {
    return refuse('machine_unsupported', `Machine type ${machine.kind} cannot be staffed.`);
  }
  if (activeContracts.some((c) => c.machineId === terms.machineId)) {
    return refuse('machine_already_staffed', `Machine #${terms.machineId} already has a worker assigned.`);
  }
  const shiftLength = terms.shiftEndTick - terms.shiftStartTick;
  if (
    !isUint(terms.shiftStartTick) ||
    !isUint(terms.shiftEndTick) ||
    terms.shiftEndTick > AUTHORITY_TICKS_PER_DAY ||
    shiftLength < ENTERPRISE_LIMITS.minShiftTicks ||
    shiftLength > ENTERPRISE_LIMITS.maxShiftTicks ||
    !isUint(terms.wageBronze) ||
    terms.wageBronze < 1 ||
    !isUint(terms.targetWorkUnits) ||
    terms.targetWorkUnits < ENTERPRISE_LIMITS.minTargetWorkUnits ||
    terms.targetWorkUnits > ENTERPRISE_LIMITS.maxTargetWorkUnits
  ) {
    return refuse('invalid_shift_window', 'Shift hours, wage or work target is outside valid bounds.');
  }
  if (availableOperatingBronze(state) < terms.wageBronze) {
    return refuse(
      'unfunded_offer',
      `Fund at least ${terms.wageBronze}b available in operating treasury before offering.`,
    );
  }
  if (state.spentBronze + state.reservedBronze + terms.wageBronze > state.totalSpendCapBronze) {
    return refuse('spend_cap_exceeded', 'Offer exceeds the enterprise total spend cap.');
  }
  if (
    candidate.alreadyEmployedElsewhere ||
    activeContracts.some((c) => c.residentId === candidate.residentId)
  ) {
    return refuse('already_employed', `${candidate.name} already holds an active employment contract.`);
  }
  if (!candidate.routeReachable) {
    return refuse('route_unreachable', `${candidate.name} cannot safely reach this workshop.`);
  }
  if (hasVillageDutyConflict(candidate, terms.shiftStartTick, terms.shiftEndTick)) {
    return refuse(
      'village_duty_overlap',
      `${candidate.name} has village duty ${formatClockTick(candidate.villageDuty.startTick)}-${formatClockTick(candidate.villageDuty.endTick)}.`,
    );
  }
  if (hasSleepWindowConflict(candidate, terms.shiftStartTick, terms.shiftEndTick)) {
    return refuse('sleep_window_overlap', `${candidate.name} sleeps between 22:00 and 06:00.`);
  }
  if (candidate.wellbeing.urgent.length > 0) {
    return refuse(
      'urgent_need',
      `${candidate.name} must attend to urgent ${candidate.wellbeing.urgent[0]} before taking extra work.`,
    );
  }
  if (candidate.wellbeing.mood < ENTERPRISE_LIMITS.minMoodToAccept) {
    return refuse('low_mood', `${candidate.name} is too worn out to take an extra workshop shift right now.`);
  }
  if (terms.wageBronze < minWage) {
    return refuse(
      'wage_below_floor',
      `${candidate.name} asks for at least ${minWage}b for this shift (offered ${terms.wageBronze}b).`,
    );
  }

  // Score the shift against personal rest using the shared living-world utility scorer.
  const wageBonus = Math.min(100, Math.round((terms.wageBronze / Math.max(1, minWage)) * 55));
  const choice = chooseOpportunity(
    { ...candidate.wellbeing, seed: candidate.seed, tick },
    {
      day: Math.floor(tick / AUTHORITY_TICKS_PER_DAY),
      offers: [
        {
          id: `enterprise:${state.spaceId}:${terms.machineId}:${terms.shiftStartTick}`,
          activity: 'service',
          durationTicks: shiftLength,
          wages: wageBonus,
          fit: Math.max(0, Math.min(100, candidate.craftFit)),
          commitment: 35,
          cost: Math.min(15, Math.ceil(candidate.commuteTicks / 20)),
        },
        {
          id: 'personal:rest',
          activity: 'rest',
          durationTicks: shiftLength,
          commitment: 15,
        },
      ],
    },
  );
  const workCandidate = choice.candidates.find((c) => c.offer.activity === 'service');
  const score = workCandidate?.points ?? 0;
  if (choice.winner?.offer.activity !== 'service') {
    return refuse(
      'declined_utility',
      `${candidate.name} prefers to rest right now unless offered higher pay.`,
      score,
    );
  }

  return {
    accepted: true,
    reason: 'accepted',
    explanation: `${candidate.name} accepted ${formatClockTick(terms.shiftStartTick)}-${formatClockTick(terms.shiftEndTick)} for ${terms.wageBronze}b.`,
    minimumWageBronze: minWage,
    score,
  };
}

/** Flat wire command parser. Never trusts caller-supplied actor, wallet, or balances. */
export function parseEnterpriseCommand(json: string): EnterpriseCommand {
  check(typeof json === 'string' && json.length <= ENTERPRISE_LIMITS.maxCommandBytes, 'Enterprise command too large');
  let raw: unknown;
  try {
    raw = JSON.parse(json) as unknown;
  } catch {
    throw new Error('Malformed enterprise JSON');
  }
  check(isRecord(raw), 'Invalid enterprise command');
  const { requestId, revision, op } = raw;
  check(isIdString(requestId) && isUint(revision), 'Invalid enterprise request header');
  const onlyFields = (...allowed: string[]) => {
    const keys = new Set(['requestId', 'revision', 'op', ...allowed]);
    check(Object.keys(raw).every((k) => keys.has(k)), 'Unexpected enterprise command field');
  };

  switch (op) {
    case 'fund':
    case 'withdraw_funds': {
      onlyFields('amountBronze');
      const { amountBronze } = raw;
      check(isUint(amountBronze) && amountBronze > 0 && amountBronze <= ENTERPRISE_LIMITS.maxSpendCapBronze, 'Invalid bronze amount');
      return { requestId, revision, op, amountBronze };
    }
    case 'set_mandate': {
      onlyFields('spendCapBronze', 'durationTicks');
      const { spendCapBronze, durationTicks } = raw;
      check(
        isUint(spendCapBronze) &&
          spendCapBronze <= ENTERPRISE_LIMITS.maxSpendCapBronze &&
          isUint(durationTicks) &&
          durationTicks > 0 &&
          durationTicks <= ENTERPRISE_LIMITS.maxMandateTicks,
        'Invalid enterprise mandate terms',
      );
      return { requestId, revision, op, spendCapBronze, durationTicks };
    }
    case 'offer_shift': {
      onlyFields(
        'residentId',
        'machineId',
        'shiftStartTick',
        'shiftEndTick',
        'wageBronze',
        'targetWorkUnits',
        'workCadenceTicks',
      );
      const { residentId, machineId, shiftStartTick, shiftEndTick, wageBronze, targetWorkUnits, workCadenceTicks } = raw;
      check(
        isIdString(residentId) &&
          isUint(machineId) &&
          machineId > 0 &&
          isUint(shiftStartTick) &&
          isUint(shiftEndTick) &&
          isUint(wageBronze) &&
          wageBronze > 0 &&
          isUint(targetWorkUnits) &&
          targetWorkUnits > 0 &&
          (workCadenceTicks === undefined || (isUint(workCadenceTicks) && workCadenceTicks > 0 && workCadenceTicks <= 600)),
        'Invalid shift offer terms',
      );
      return {
        requestId,
        revision,
        op,
        residentId,
        machineId,
        shiftStartTick,
        shiftEndTick,
        wageBronze,
        targetWorkUnits,
        ...(workCadenceTicks !== undefined ? { workCadenceTicks } : {}),
      };
    }
    case 'pause_business':
    case 'resume_business':
      onlyFields();
      return { requestId, revision, op };
    case 'pause_contract':
    case 'resume_contract':
    case 'dismiss_worker': {
      onlyFields('contractId');
      const { contractId } = raw;
      check(isIdString(contractId), 'Invalid contract id');
      return { requestId, revision, op, contractId };
    }
    default:
      throw new Error('Unknown enterprise command');
  }
}

function commandDigest(cmd: EnterpriseCommand): string {
  const keys = Object.keys(cmd).sort();
  const sorted: Record<string, unknown> = {};
  for (const k of keys) sorted[k] = (cmd as Record<string, unknown>)[k];
  return JSON.stringify(sorted);
}

function shiftTombstoneKey(contractId: string, shiftSequence: number): string {
  return `${contractId}:${shiftSequence}`;
}

/** Exact cumulative integer accrual: prevents rounding from inflating total shift wages. */
export function earnedWageForWork(workUnits: number, targetWorkUnits: number, wageBronze: number): number {
  const clamped = Math.max(0, Math.min(workUnits, targetWorkUnits));
  return Math.floor((clamped * wageBronze) / Math.max(1, targetWorkUnits));
}

/** Atomically settles any accrued unpaid wages and releases unearned reserve.
 * Idempotent per (contractId, shiftSequence). Never loses pay or double-charges. */
function settleActiveShift(
  state: EnterpriseState,
  contract: EmploymentContract,
  tick: number,
  reason: SettlementReason,
): WageSettlementReceipt | null {
  const shift = contract.currentShift;
  if (!shift) return null;
  const tombstone = shiftTombstoneKey(contract.id, shift.sequence);
  if (shift.settled || contract.lastSettledSequence >= shift.sequence || state.settledShiftKeys.includes(tombstone)) {
    contract.currentShift = null;
    state.reservedBronze = recomputeReservedBronze(state);
    return null;
  }

  const payAmount = Math.max(0, shift.accruedBronze - shift.paidBronze);
  const releasedReserve = Math.max(0, shift.reservedBronze - shift.accruedBronze);
  check(payAmount <= state.operatingBronze, 'Enterprise escrow invariant violated');
  check(payAmount <= shift.reservedBronze, 'Enterprise accrual exceeded shift reserve');

  state.operatingBronze -= payAmount;
  state.spentBronze += payAmount;
  shift.paidBronze += payAmount;
  shift.reservedBronze = 0;
  shift.settled = true;
  contract.lastSettledSequence = shift.sequence;
  contract.totalPaidBronze += payAmount;
  contract.currentShift = null;
  state.reservedBronze = recomputeReservedBronze(state);
  pushBounded(state.settledShiftKeys, tombstone, ENTERPRISE_LIMITS.maxSettledTombstones);

  const receipt: WageSettlementReceipt = {
    receiptId: `rcpt:${state.spaceId}:${state.nextReceiptSeq++}`,
    owner: state.owner,
    spaceId: state.spaceId,
    contractId: contract.id,
    shiftSequence: shift.sequence,
    residentId: contract.residentId,
    residentName: contract.residentName,
    householdId: contract.householdId,
    workUnits: shift.workUnits,
    targetWorkUnits: contract.targetWorkUnits,
    itemsConsumed: cloneRecord(shift.itemsConsumed),
    itemsProduced: cloneRecord(shift.itemsProduced),
    paidBronze: payAmount,
    releasedReserveBronze: releasedReserve,
    tick,
    reason,
  };
  pushBounded(state.receipts, receipt, ENTERPRISE_LIMITS.maxReceipts);
  pushBounded(
    state.activity,
    {
      tick,
      kind: 'settled',
      residentId: contract.residentId,
      contractId: contract.id,
      bronze: payAmount,
      summary: `Settled ${payAmount}b to ${contract.residentName} (${shift.workUnits}/${contract.targetWorkUnits} work, ${reason.replaceAll('_', ' ')}).`,
    },
    ENTERPRISE_LIMITS.maxActivity,
  );
  return receipt;
}

/** Open and reserve funds for the next shift sequence if funded and within mandate/cap. */
function openFundedShift(
  state: EnterpriseState,
  contract: EmploymentContract,
  calendarDay: number,
  tick: number,
): { ok: true } | { ok: false; blocker: EnterpriseBlocker } {
  if (state.paused || contract.status !== 'active') return { ok: false, blocker: 'paused' };
  if (tick >= state.mandateExpiresTick) return { ok: false, blocker: 'mandate_expired' };
  if (state.spentBronze + state.reservedBronze + contract.wageBronze > state.totalSpendCapBronze) {
    return { ok: false, blocker: 'spend_cap' };
  }
  if (availableOperatingBronze(state) < contract.wageBronze) {
    return { ok: false, blocker: 'unfunded' };
  }

  contract.shiftSequence += 1;
  contract.lastShiftCalendarDay = calendarDay;
  contract.currentShift = {
    sequence: contract.shiftSequence,
    calendarDay,
    startedTick: tick,
    reservedBronze: contract.wageBronze,
    accruedBronze: 0,
    paidBronze: 0,
    workUnits: 0,
    attendedTicks: 0,
    itemsConsumed: {},
    itemsProduced: {},
    settled: false,
  };
  state.reservedBronze = recomputeReservedBronze(state);
  pushBounded(
    state.activity,
    {
      tick,
      kind: 'shift_started',
      residentId: contract.residentId,
      contractId: contract.id,
      bronze: contract.wageBronze,
      summary: `Reserved ${contract.wageBronze}b for ${contract.residentName}'s shift #${contract.shiftSequence}.`,
    },
    ENTERPRISE_LIMITS.maxActivity,
  );
  return { ok: true };
}

export function applyEnterpriseCommand(
  inputState: EnterpriseState,
  cmd: EnterpriseCommand,
  ctx: EnterpriseCommandContext,
): EnterpriseCommandResult {
  check(ctx.actor === inputState.owner, 'Enterprise access denied');
  check(isUint(ctx.tick) && isUint(ctx.walletBronze), 'Invalid authority context');
  check(ctx.works.owner === inputState.owner, 'Workshop ownership mismatch');

  const digest = commandDigest(cmd);
  const prior = inputState.requests.find((r) => r.id === cmd.requestId);
  if (prior) {
    check(prior.digest === digest, 'Request ID reused with altered payload');
    const settlements = prior.settlementIds
      .map((id) => inputState.receipts.find((r) => r.receiptId === id))
      .filter((r): r is WageSettlementReceipt => r !== undefined);
    return {
      duplicate: true,
      state: inputState,
      walletDeltaBronze: prior.walletDeltaBronze,
      settlements,
      ...(prior.decision ? { decision: prior.decision } : {}),
    };
  }

  check(cmd.revision === inputState.revision, 'Enterprise changed, refresh and retry');

  const state = cloneEnterpriseState(inputState);
  let walletDeltaBronze = 0;
  const settlements: WageSettlementReceipt[] = [];
  let decision: OfferDecision | undefined;

  switch (cmd.op) {
    case 'fund': {
      check(ctx.walletBronze >= cmd.amountBronze, 'Insufficient wallet bronze');
      state.operatingBronze += cmd.amountBronze;
      walletDeltaBronze = -cmd.amountBronze;
      pushBounded(
        state.activity,
        {
          tick: ctx.tick,
          kind: 'funded',
          bronze: cmd.amountBronze,
          summary: `Funded workshop operating treasury with ${cmd.amountBronze}b.`,
        },
        ENTERPRISE_LIMITS.maxActivity,
      );
      break;
    }
    case 'withdraw_funds': {
      const free = availableOperatingBronze(state);
      check(free >= cmd.amountBronze, 'Insufficient unencumbered operating funds');
      state.operatingBronze -= cmd.amountBronze;
      walletDeltaBronze = cmd.amountBronze;
      pushBounded(
        state.activity,
        {
          tick: ctx.tick,
          kind: 'withdrawn',
          bronze: cmd.amountBronze,
          summary: `Withdrew ${cmd.amountBronze}b unencumbered funds to personal wallet.`,
        },
        ENTERPRISE_LIMITS.maxActivity,
      );
      break;
    }
    case 'set_mandate': {
      check(cmd.spendCapBronze >= state.spentBronze + state.reservedBronze, 'Spend cap below already committed wages');
      state.totalSpendCapBronze = cmd.spendCapBronze;
      state.mandateExpiresTick = ctx.tick + cmd.durationTicks;
      pushBounded(
        state.activity,
        {
          tick: ctx.tick,
          kind: 'mandate',
          bronze: cmd.spendCapBronze,
          summary: `Updated operating mandate cap to ${cmd.spendCapBronze}b.`,
        },
        ENTERPRISE_LIMITS.maxActivity,
      );
      break;
    }
    case 'offer_shift': {
      const candidate = ctx.candidates?.find((c) => c.residentId === cmd.residentId);
      check(candidate, 'Unknown candidate resident');
      decision = evaluateEnterpriseOffer(state, ctx.works, candidate, cmd, ctx.tick, ctx.machines);
      if (!decision.accepted) {
        pushBounded(
          state.activity,
          {
            tick: ctx.tick,
            kind: 'offer_refused',
            residentId: candidate.residentId,
            bronze: cmd.wageBronze,
            summary: decision.explanation,
          },
          ENTERPRISE_LIMITS.maxActivity,
        );
      } else {
        // Evict oldest dismissed contract if at storage cap so active hiring stays bounded.
        if (state.contracts.length >= ENTERPRISE_LIMITS.maxContracts) {
          const dismissedIndex = state.contracts.findIndex((c) => c.status === 'dismissed');
          check(dismissedIndex >= 0, 'Enterprise contract limit reached');
          state.contracts.splice(dismissedIndex, 1);
        }
        const contract: EmploymentContract = {
          id: `emp:${state.nextContractSeq++}`,
          residentId: candidate.residentId,
          residentName: candidate.name,
          role: candidate.role,
          householdId: candidate.householdId,
          machineId: cmd.machineId,
          shiftStartTick: cmd.shiftStartTick,
          shiftEndTick: cmd.shiftEndTick,
          commuteTicks: Math.max(1, candidate.commuteTicks),
          wageBronze: cmd.wageBronze,
          targetWorkUnits: cmd.targetWorkUnits,
          workCadenceTicks: cmd.workCadenceTicks ?? ENTERPRISE_LIMITS.defaultWorkCadenceTicks,
          status: 'active',
          attendance: 'off_shift',
          blocker: null,
          commuteProgress: 0,
          lastWorkTick: -1,
          shiftSequence: 1,
          lastSettledSequence: 0,
          lastShiftCalendarDay: -1,
          currentShift: {
            sequence: 1,
            calendarDay: -1,
            startedTick: ctx.tick,
            reservedBronze: cmd.wageBronze,
            accruedBronze: 0,
            paidBronze: 0,
            workUnits: 0,
            attendedTicks: 0,
            itemsConsumed: {},
            itemsProduced: {},
            settled: false,
          },
          totalPaidBronze: 0,
          totalWorkUnits: 0,
          totalItemsProduced: 0,
        };
        state.contracts.push(contract);
        state.reservedBronze = recomputeReservedBronze(state);
        pushBounded(
          state.activity,
          {
            tick: ctx.tick,
            kind: 'offer_accepted',
            residentId: candidate.residentId,
            contractId: contract.id,
            bronze: cmd.wageBronze,
            summary: decision.explanation,
          },
          ENTERPRISE_LIMITS.maxActivity,
        );
      }
      break;
    }
    case 'pause_business': {
      check(!state.paused, 'Enterprise is already paused');
      state.paused = true;
      for (const contract of state.contracts) {
        if (contract.status === 'dismissed') continue;
        const receipt = settleActiveShift(state, contract, ctx.tick, 'paused');
        if (receipt) settlements.push(receipt);
        contract.attendance = contract.commuteProgress > 0 ? 'commuting_home' : 'off_shift';
        contract.blocker = 'paused';
      }
      pushBounded(
        state.activity,
        { tick: ctx.tick, kind: 'paused', summary: 'Paused workshop enterprise and settled accrued wages.' },
        ENTERPRISE_LIMITS.maxActivity,
      );
      break;
    }
    case 'resume_business': {
      check(state.paused, 'Enterprise is not paused');
      state.paused = false;
      for (const contract of state.contracts) {
        if (contract.status === 'active' && contract.blocker === 'paused') contract.blocker = null;
      }
      pushBounded(
        state.activity,
        { tick: ctx.tick, kind: 'resumed', summary: 'Resumed workshop enterprise operations.' },
        ENTERPRISE_LIMITS.maxActivity,
      );
      break;
    }
    case 'pause_contract': {
      const contract = state.contracts.find((c) => c.id === cmd.contractId);
      check(contract && contract.status === 'active', 'Active contract not found');
      contract.status = 'paused';
      const receipt = settleActiveShift(state, contract, ctx.tick, 'paused');
      if (receipt) settlements.push(receipt);
      contract.attendance = contract.commuteProgress > 0 ? 'commuting_home' : 'off_shift';
      contract.blocker = 'paused';
      pushBounded(
        state.activity,
        {
          tick: ctx.tick,
          kind: 'paused',
          residentId: contract.residentId,
          contractId: contract.id,
          summary: `Paused ${contract.residentName}'s contract; earned wages settled.`,
        },
        ENTERPRISE_LIMITS.maxActivity,
      );
      break;
    }
    case 'resume_contract': {
      const contract = state.contracts.find((c) => c.id === cmd.contractId);
      check(contract && contract.status === 'paused', 'Paused contract not found');
      contract.status = 'active';
      contract.blocker = state.paused ? 'paused' : null;
      pushBounded(
        state.activity,
        {
          tick: ctx.tick,
          kind: 'resumed',
          residentId: contract.residentId,
          contractId: contract.id,
          summary: `Resumed ${contract.residentName}'s workshop contract.`,
        },
        ENTERPRISE_LIMITS.maxActivity,
      );
      break;
    }
    case 'dismiss_worker': {
      const contract = state.contracts.find((c) => c.id === cmd.contractId);
      check(contract, 'Contract not found');
      check(contract.status !== 'dismissed', 'Worker already dismissed');
      const receipt = settleActiveShift(state, contract, ctx.tick, 'dismissed');
      if (receipt) settlements.push(receipt);
      contract.status = 'dismissed';
      contract.attendance = 'off_shift';
      contract.commuteProgress = 0;
      contract.blocker = null;
      pushBounded(
        state.activity,
        {
          tick: ctx.tick,
          kind: 'dismissed',
          residentId: contract.residentId,
          contractId: contract.id,
          summary: `Dismissed ${contract.residentName}; accrued wages settled and unused reserve released.`,
        },
        ENTERPRISE_LIMITS.maxActivity,
      );
      break;
    }
  }

  state.reservedBronze = recomputeReservedBronze(state);
  check(state.reservedBronze <= state.operatingBronze, 'Enterprise reserve exceeds operating balance');
  state.revision += 1;
  pushBounded(
    state.requests,
    {
      id: cmd.requestId,
      digest,
      revision: state.revision,
      walletDeltaBronze,
      settlementIds: settlements.map((s) => s.receiptId),
      ...(decision ? { decision } : {}),
    },
    ENTERPRISE_LIMITS.maxRequests,
  );

  return {
    duplicate: false,
    state,
    walletDeltaBronze,
    settlements,
    ...(decision ? { decision } : {}),
  };
}

function emptyHandBag(): ContainerSnapshot {
  return { id: 'worker-hand', capacity: 1, slots: [null] };
}

/** Atomically transfer one stack between two machines inside the same Works via existing workshop command(). */
function transferBetweenMachines(
  works: Works,
  site: Site,
  fromId: number,
  toId: number,
  kind: string,
  count: number,
): Works | null {
  const taken = workshopCommand(works, works.revision, site, emptyHandBag(), {
    op: 'withdraw',
    id: fromId,
    stack: { kind, count },
  });
  if (!taken.ok) return null;
  const placed = workshopCommand(taken.works, taken.works.revision, site, taken.inventory, {
    op: 'deposit',
    id: toId,
    stack: { kind, count },
  });
  if (!placed.ok) return null;
  // Conservation check: transient worker hand must be completely empty after transfer.
  if (placed.inventory.slots.some((slot) => slot !== null)) return null;
  return placed.works;
}

/** Goods a worker would fetch for a machine: what its next unit lacks for hand work, else whatever it has room for. */
function wantedStock(machine: Machine, spec: MachineSpec, site: Site): Stack[] {
  if (spec.engine.type === 'boiler') {
    const room = spec.room.fuel - stockTotal(machine.fuel);
    return room > 0 ? spec.burns.map((kind) => ({ kind, count: 1 })) : [];
  }
  const chosen = spec.processes.filter(({ id }) => id === machine.recipe);
  const wanted: Stack[] = [];
  for (const { inputs } of chosen.length ? chosen : spec.processes) {
    for (const { kind, count } of inputs) {
      const lacks = byHand(spec) ? count - countKind(machine.input, kind) : 1;
      if (lacks > 0 && !wanted.some((s) => s.kind === kind)
        && accepts(machine, { kind, count: lacks }, site.machines, 'input')) wanted.push({ kind, count: lacks });
    }
  }
  return wanted;
}

function difference(before: readonly Stack[], after: readonly Stack[]): Record<string, number> {
  const result: Record<string, number> = {};
  for (const { kind } of before) {
    const count = countKind(before, kind) - countKind(after, kind);
    if (count > 0) result[kind] = count;
  }
  return result;
}

function performWorkshopWorkUnit(
  works: Works,
  site: Site,
  machineId: number,
):
  | { ok: true; works: Works; consumed: Record<string, number>; produced: Record<string, number>; made?: readonly Made[] }
  | { ok: false; works: Works; blocker: EnterpriseBlocker } {
  let current = works;
  const findMachine = (w: Works) => w.machines.find((m) => m.id === machineId);
  let machine = findMachine(current);
  if (!machine) return { ok: false, works: current, blocker: 'machine_missing' };
  if (!machine.enabled) return { ok: false, works: current, blocker: 'machine_stopped' };
  const spec = site.machines.machines.get(machine.kind);
  if (siteError(current.owner, machine, site) || !staffable(spec)) {
    return { ok: false, works: current, blocker: 'machine_invalid' };
  }
  // Bins hold goods for the workers. Hoppers and loaders have their own work.
  const findBin = (suits: (bin: Machine) => boolean) => current.machines.find((b) => {
    const engine = site.machines.machines.get(b.kind)?.engine;
    return b.id !== machineId && engine?.type === 'store' && !engine.passesOn && engine.freight !== 'load'
      && b.enabled && !siteError(current.owner, b, site) && suits(b);
  });
  const store = ({ kind, count }: Stack) => {
    const bin = findBin((b) => accepts(b, { kind, count }, site.machines));
    const moved = bin && transferBetweenMachines(current, site, machineId, bin.id, kind, count);
    if (moved) current = moved;
    return Boolean(moved);
  };
  const fetch = ({ kind, count }: Stack) => {
    const bin = findBin((b) => countKind(b.input, kind) >= count);
    const moved = bin && transferBetweenMachines(current, site, bin.id, machineId, kind, count);
    if (moved) current = moved;
    return Boolean(moved);
  };

  if (byHand(spec)) {
    if (!jobOf(machine, spec)) {
      for (const goods of wantedStock(machine, spec, site)) {
        if (fetch(goods) && jobOf(findMachine(current)!, spec)) break;
      }
      machine = findMachine(current)!;
    }
    const job = jobOf(machine, spec);
    if (!job) return { ok: false, works: current, blocker: 'out_of_stock' };
    const full = () => stockTotal(findMachine(current)!.output) + job.made > spec.room.output;
    if (full()) {
      const made = machine.output[0]!;
      store({ kind: made.kind, count: Math.min(made.count, job.made) });
    }
    if (full()) return { ok: false, works: current, blocker: 'output_full' };

    const before = findMachine(current)!;
    const cranked = workshopCommand(current, current.revision, site, emptyHandBag(), { op: 'crank', id: machineId });
    if (!cranked.ok) {
      const blocker: EnterpriseBlocker =
        cranked.error === 'idle' ? 'out_of_stock' : cranked.error === 'invalid' ? 'machine_invalid' : 'machine_stopped';
      return { ok: false, works: current, blocker };
    }
    current = cranked.works;
    const after = findMachine(current)!;
    return {
      ok: true, works: current, made: cranked.made,
      consumed: difference(before.input, after.input), produced: difference(after.output, before.output),
    };
  }

  // Machines that run by themselves: clear away what they made, then keep them supplied.
  const made = machine.output[0];
  if (made && store({ kind: made.kind, count: 1 })) {
    return { ok: true, works: current, consumed: {}, produced: { [made.kind]: 1 } };
  }
  for (const goods of wantedStock(machine, spec, site)) {
    if (fetch(goods)) return { ok: true, works: current, consumed: { [goods.kind]: goods.count }, produced: {} };
  }
  if (machine.state === 'output_full') return { ok: false, works: current, blocker: 'output_full' };
  const empty = spec.engine.type === 'boiler' ? !machine.fuel.length : !jobOf(machine, spec);
  if (empty) return { ok: false, works: current, blocker: 'out_of_stock' };
  if (machine.state === 'working' || machine.state === 'low_power') return { ok: true, works: current, consumed: {}, produced: {} };
  return { ok: false, works: current, blocker: 'machine_stopped' };
}

function addCounts(target: Record<string, number>, delta: Record<string, number>): number {
  let sum = 0;
  for (const [kind, count] of Object.entries(delta)) {
    if (count <= 0) continue;
    target[kind] = (target[kind] ?? 0) + count;
    sum += count;
  }
  return sum;
}

/** Advance workshop enterprise state by one authoritative step.
 * Enforces physical attendance, real stock consumption through existing workshop APIs,
 * exact cumulative integer wage accrual, and idempotent settlement. */
export function stepEnterprise(
  inputState: EnterpriseState,
  inputWorks: Works,
  site: Site,
  input: EnterpriseStepInput,
): EnterpriseStepResult {
  check(isUint(input.tick) && isUint(input.calendarTick), 'Invalid enterprise step clock');
  check(inputWorks.owner === inputState.owner, 'Workshop ownership mismatch');

  const state = cloneEnterpriseState(inputState);
  let works = inputWorks;
  let changed = false;
  let workshopChanged = false;
  const made: Made[] = [];
  const settlements: WageSettlementReceipt[] = [];

  const timeOfDay = input.calendarTick % AUTHORITY_TICKS_PER_DAY;
  const calendarDay = Math.floor(input.calendarTick / AUTHORITY_TICKS_PER_DAY);
  const dayMinutes = input.dayMinutes ?? DAY_MINUTES;
  // On a day of 46 minutes nothing of it is written down.
  const beginRound = (contract: EmploymentContract): void => { if (dayMinutes > DAY_MINUTES) contract.roundTick = input.tick; else delete contract.roundTick; };
  const workerSite: Site = {
    ...site,
    actor: state.owner,
    loaded: (id) => id === state.spaceId && site.loaded(id),
    reachable: (t) => t.spaceId === state.spaceId,
  };

  for (const contract of state.contracts) {
    if (contract.status === 'dismissed') continue;

    // Paused contract/business: walk home if still returning, never start or accrue work.
    if (state.paused || contract.status === 'paused') {
      if (contract.currentShift && !contract.currentShift.settled) {
        const receipt = settleActiveShift(state, contract, input.tick, 'paused');
        if (receipt) {
          settlements.push(receipt);
          changed = true;
        }
      }
      if (contract.commuteProgress > 0) {
        contract.commuteProgress = Math.max(0, contract.commuteProgress - 1);
        contract.attendance = contract.commuteProgress > 0 ? 'commuting_home' : 'off_shift';
        changed = true;
      } else if (contract.attendance !== 'off_shift') {
        contract.attendance = 'off_shift';
        changed = true;
      }
      if (contract.blocker !== 'paused') {
        contract.blocker = 'paused';
        changed = true;
      }
      continue;
    }

    // Mandate expiry: settle already-earned pay, release unearned reserve, never start new work.
    if (input.tick >= state.mandateExpiresTick) {
      if (contract.currentShift && !contract.currentShift.settled) {
        const receipt = settleActiveShift(state, contract, input.tick, 'mandate_expired');
        if (receipt) {
          settlements.push(receipt);
          changed = true;
        }
      }
      if (contract.blocker !== 'mandate_expired' || contract.attendance !== 'off_shift') {
        contract.blocker = 'mandate_expired';
        contract.attendance = 'off_shift';
        changed = true;
      }
      continue;
    }

    const departTick = Math.max(0, contract.shiftStartTick - contract.commuteTicks);
    const inCommuteOrShift = timeOfDay >= departTick && timeOfDay < contract.shiftEndTick;
    const inShift = timeOfDay >= contract.shiftStartTick && timeOfDay < contract.shiftEndTick;

    // Outside shift window: settle finished shift (if any) and commute home.
    if (!inCommuteOrShift) {
      if (
        contract.currentShift &&
        !contract.currentShift.settled &&
        (contract.currentShift.calendarDay >= 0 &&
          (calendarDay > contract.currentShift.calendarDay || timeOfDay >= contract.shiftEndTick))
      ) {
        const receipt = settleActiveShift(state, contract, input.tick, 'shift_complete');
        if (receipt) {
          settlements.push(receipt);
          changed = true;
        }
      }
      if (contract.commuteProgress > 0) {
        contract.commuteProgress = Math.max(0, contract.commuteProgress - 1);
        contract.attendance = contract.commuteProgress > 0 ? 'commuting_home' : 'off_shift';
        changed = true;
      } else if (contract.attendance !== 'off_shift') {
        contract.attendance = 'off_shift';
        changed = true;
      }
      continue;
    }

    // Calendar rewind guard: if this calendarDay already settled for this contract, do not reopen or pay twice.
    if (!contract.currentShift && contract.lastShiftCalendarDay >= calendarDay && !nextEnterpriseRound(contract, input.tick, dayMinutes)) {
      if (contract.attendance !== 'off_shift') {
        contract.attendance = 'off_shift';
        changed = true;
      }
      continue;
    }

    // Ensure a funded shift ledger exists for today.
    if (!contract.currentShift) {
      const opened = openFundedShift(state, contract, calendarDay, input.tick);
      if (!opened.ok) {
        if (contract.blocker !== opened.blocker || contract.attendance !== 'blocked') {
          contract.blocker = opened.blocker;
          contract.attendance = 'blocked';
          changed = true;
        }
        continue;
      }
      beginRound(contract);
      changed = true;
    } else if (contract.currentShift.calendarDay < 0) {
      // Initial funded shift from hiring offer binds to its first actual calendar day.
      contract.currentShift.calendarDay = calendarDay;
      contract.lastShiftCalendarDay = calendarDay;
      beginRound(contract);
      changed = true;
    } else if (contract.currentShift.calendarDay < calendarDay) {
      // Previous day's shift rolled past midnight without explicit end step: settle it first, then open today.
      const receipt = settleActiveShift(state, contract, input.tick, 'shift_complete');
      if (receipt) {
        settlements.push(receipt);
        changed = true;
      }
      const opened = openFundedShift(state, contract, calendarDay, input.tick);
      if (!opened.ok) {
        contract.blocker = opened.blocker;
        contract.attendance = 'blocked';
        changed = true;
        continue;
      }
      beginRound(contract);
    }

    const shift = contract.currentShift;
    if (!shift || shift.settled) continue;

    // Resolve physical attendance: schedule alone NEVER supplies labour.
    const observed = input.presence?.[contract.residentId];
    let physicallyPresent: boolean;
    if (observed) {
      if (observed.urgentNeed) {
        contract.attendance = 'blocked';
        contract.blocker = 'urgent_need';
        changed = true;
        continue;
      }
      if (observed.busy) {
        contract.attendance = 'blocked';
        contract.blocker = 'resident_busy';
        changed = true;
        continue;
      }
      if (observed.routeBlocked) {
        contract.attendance = 'blocked';
        contract.blocker = 'route_blocked';
        changed = true;
        continue;
      }
      physicallyPresent = observed.atWorkstation;
      if (!physicallyPresent) {
        if (contract.attendance !== 'commuting_to_work' || contract.blocker !== null) {
          contract.attendance = 'commuting_to_work';
          contract.blocker = null;
          changed = true;
        }
        continue;
      }
    } else if (input.allowSimulatedCommute) {
      if (contract.commuteProgress < contract.commuteTicks) {
        contract.commuteProgress += 1;
        contract.attendance = contract.commuteProgress < contract.commuteTicks ? 'commuting_to_work' : 'attending';
        contract.blocker = null;
        changed = true;
      }
      physicallyPresent = contract.commuteProgress >= contract.commuteTicks;
    } else {
      // No physical presence observation and simulation commute not enabled: cannot perform work.
      if (contract.attendance !== 'commuting_to_work') {
        contract.attendance = 'commuting_to_work';
        changed = true;
      }
      continue;
    }

    if (!physicallyPresent || !inShift) {
      if (physicallyPresent && contract.attendance !== 'attending') {
        contract.attendance = 'attending';
        contract.blocker = null;
        changed = true;
      }
      continue;
    }

    shift.attendedTicks += 1;
    changed = true;

    // Respect per-contract work cadence so work does not run faster than bounded rate.
    const due = contract.lastWorkTick < 0 || input.tick - contract.lastWorkTick >= contract.workCadenceTicks;
    if (!due) {
      if (contract.attendance !== 'working' && contract.blocker === null) {
        contract.attendance = 'working';
      }
      continue;
    }

    contract.lastWorkTick = input.tick;
    const outcome = performWorkshopWorkUnit(works, workerSite, contract.machineId);
    if (!outcome.ok) {
      if (outcome.works !== works) {
        works = outcome.works;
        workshopChanged = true;
      }
      if (contract.blocker !== outcome.blocker || contract.attendance !== 'blocked') {
        contract.blocker = outcome.blocker;
        contract.attendance = 'blocked';
        pushBounded(
          state.activity,
          {
            tick: input.tick,
            kind: 'work_blocked',
            residentId: contract.residentId,
            contractId: contract.id,
            summary: `${contract.residentName} blocked at machine #${contract.machineId}: ${outcome.blocker.replaceAll('_', ' ')}.`,
          },
          ENTERPRISE_LIMITS.maxActivity,
        );
      }
      continue;
    }

    works = outcome.works;
    made.push(...outcome.made ?? []);
    workshopChanged = true;
    contract.blocker = null;
    contract.attendance = 'working';
    shift.workUnits += 1;
    contract.totalWorkUnits += 1;
    addCounts(shift.itemsConsumed, outcome.consumed);
    const producedCount = addCounts(shift.itemsProduced, outcome.produced);
    contract.totalItemsProduced += producedCount;

    const earned = earnedWageForWork(shift.workUnits, contract.targetWorkUnits, contract.wageBronze);
    if (earned > shift.accruedBronze) {
      shift.accruedBronze = Math.min(shift.reservedBronze, earned);
    }

    // Complete and settle shift once full target work is delivered.
    if (shift.workUnits >= contract.targetWorkUnits) {
      const receipt = settleActiveShift(state, contract, input.tick, 'target_complete');
      if (receipt) settlements.push(receipt);
      contract.attendance = contract.commuteProgress > 0 ? 'commuting_home' : 'off_shift';
    }
  }

  state.reservedBronze = recomputeReservedBronze(state);
  if (changed) state.revision += 1;
  return { state, works, changed, workshopChanged, made, settlements };
}

/** Public-safe allowlisted summary: exposes only physical attendance, never private treasury or ledger. */
export function enterprisePublicSummary(state: EnterpriseState): EnterprisePublicSummary {
  return {
    spaceId: state.spaceId,
    paused: state.paused,
    activeWorkers: state.contracts
      .filter((c) => c.status === 'active' && (c.attendance === 'attending' || c.attendance === 'working' || c.attendance === 'commuting_to_work'))
      .map((c) => ({
        residentId: c.residentId,
        residentName: c.residentName,
        machineId: c.machineId,
        attendance: c.attendance,
      })),
  };
}

/** Returns true when no active work, pending settlement, or commute requires ticking. */
export function enterpriseIsSleeping(state: EnterpriseState, tick: number): boolean {
  if (state.paused || tick >= state.mandateExpiresTick) {
    return state.contracts.every((c) => c.commuteProgress === 0 && (!c.currentShift || c.currentShift.settled));
  }
  return !state.contracts.some((c) => c.status === 'active');
}
