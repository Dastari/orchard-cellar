import { onInterfaceSize } from '@orchard/ui/interface-size';
import { bootstrapMachineCatalogue, staffable, type Machine, type MachineCatalogue, type Stack, type Works } from '@orchard/sim/automation';
import { DAY_MINUTES } from '@orchard/sim/calendar-pace';
import { AUTHORITY_TICKS_PER_DAY, dayProgressAtClockTime } from '@orchard/sim/time';
import { loadUiKitArt, UiRoot, type UiKitArt } from '@orchard/ui/game';
import { windowUiScale } from './interface-scale.js';
import {
  ENTERPRISE_LIMITS,
  availableOperatingBronze,
  formatClockTick,
  hasSleepWindowConflict,
  hasVillageDutyConflict,
  type AttendancePhase,
  type DutyWindow,
  type EnterpriseBlocker,
  type EnterpriseCommand,
  type EnterpriseState,
  type SettlementReason,
} from '../../sim/src/living/enterprise.js';
import {
  uiEnterpriseModalHost,
  uiEnterpriseWindow,
  type EnterpriseUiCallbacks,
  type EnterpriseUiModel,
  type EnterpriseUiOfferDraft,
  type EnterpriseUiOfferPreview,
  type EnterpriseUiShiftPreset,
  type EnterpriseUiTab,
  type UiEnterpriseWindowElement,
} from '../../ui/src/enterprise-window.js';

/** Small network interface for parent wiring onto OverworldConnection. */
export interface EnterpriseNetwork {
  readonly enterpriseSnapshotJson: string | null;
  enterpriseCommand(commandJson: string): Promise<unknown>;
}

/** Public client-side candidate projection. Never depends on private NPC wellbeing. */
export interface EnterpriseClientCandidate {
  readonly residentId: string;
  readonly definitionId?: string;
  readonly name: string;
  readonly role: string;
  readonly householdId?: string;
  readonly villageDuty: DutyWindow;
  readonly sleepWindow?: DutyWindow;
  readonly wageFloorBronze: number;
  readonly craftFit: number;
  readonly commuteTicks: number;
  readonly routeReachable: boolean;
  readonly alreadyEmployedElsewhere: boolean;
  readonly seed?: number;
}

export type EnterpriseStatusTone = 'info' | 'success' | 'warning' | 'danger';

export interface EnterpriseClientSnapshot {
  readonly state: EnterpriseState;
  readonly works: Works;
  readonly walletBronze: number;
  readonly tick: number;
  readonly candidates: readonly EnterpriseClientCandidate[];
  /** The machines of the active content. */
  readonly machines?: MachineCatalogue;
  readonly statusMessage?: string | null;
  readonly statusTone?: EnterpriseStatusTone;
  readonly busy?: boolean;
  readonly busyLabel?: string | null;
  readonly stale?: boolean;
  readonly staleReason?: string | null;
  /** How long a day lasts in real minutes; 46 where nobody says. */
  readonly dayMinutes?: number;
}

export type EnterpriseSnapshotParseResult =
  | { readonly ok: true; readonly snapshot: EnterpriseClientSnapshot }
  | { readonly ok: false; readonly error: string };

export type EnterpriseSend = (commandJson: string) => void;

const atHour = (hour: number, minute = 0) =>
  Math.round(dayProgressAtClockTime(hour, minute) * AUTHORITY_TICKS_PER_DAY);

const ENTERPRISE_KIT_FAMILIES = ['frame', 'button', 'icon', 'meter', 'feedback', 'slider', 'cursor', 'kit'] as const;
const DECIMAL_UINT_PATTERN = /^\d+$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isUint(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function parseDecimalNonNegativeInt(value: unknown): number | null {
  if (typeof value === 'number') {
    return Number.isSafeInteger(value) && value >= 0 ? value : null;
  }
  if (typeof value === 'string' && DECIMAL_UINT_PATTERN.test(value)) {
    const big = BigInt(value);
    return big > BigInt(Number.MAX_SAFE_INTEGER) ? Number.MAX_SAFE_INTEGER : Number(big);
  }
  return null;
}

function parseDutyWindow(value: unknown): DutyWindow | null {
  if (!isRecord(value)) return null;
  const startTick = parseDecimalNonNegativeInt(value['startTick']);
  const endTick = parseDecimalNonNegativeInt(value['endTick']);
  if (startTick === null || endTick === null) return null;
  return { startTick, endTick };
}

function parseCandidate(value: unknown): EnterpriseClientCandidate | null {
  if (!isRecord(value)) return null;
  const { residentId, name, role } = value;
  if (typeof residentId !== 'string' || !residentId.length) return null;
  if (typeof name !== 'string' || !name.length) return null;
  if (typeof role !== 'string' || !role.length) return null;
  const villageDuty = parseDutyWindow(value['villageDuty']);
  if (!villageDuty) return null;
  const sleepWindowRaw = value['sleepWindow'];
  const sleepWindow = sleepWindowRaw === undefined ? undefined : parseDutyWindow(sleepWindowRaw);
  if (sleepWindowRaw !== undefined && !sleepWindow) return null;
  const wageFloorBronze = parseDecimalNonNegativeInt(value['wageFloorBronze']);
  if (wageFloorBronze === null) return null;
  const craftFitRaw = value['craftFit'];
  if (typeof craftFitRaw !== 'number' || !Number.isFinite(craftFitRaw)) return null;
  const commuteRaw = value['commuteTicks'];
  const commuteTicks = commuteRaw === undefined ? 20 : parseDecimalNonNegativeInt(commuteRaw);
  if (commuteTicks === null) return null;
  const routeReachable = value['routeReachable'] === undefined ? true : value['routeReachable'];
  if (typeof routeReachable !== 'boolean') return null;
  const alreadyEmployedElsewhere =
    value['alreadyEmployedElsewhere'] === undefined ? false : value['alreadyEmployedElsewhere'];
  if (typeof alreadyEmployedElsewhere !== 'boolean') return null;

  return {
    residentId,
    ...(typeof value['definitionId'] === 'string' ? { definitionId: value['definitionId'] } : {}),
    name,
    role,
    ...(typeof value['householdId'] === 'string' ? { householdId: value['householdId'] } : {}),
    villageDuty,
    ...(sleepWindow ? { sleepWindow } : {}),
    wageFloorBronze,
    craftFit: Math.max(0, Math.min(100, Math.round(craftFitRaw))),
    commuteTicks,
    routeReachable,
    alreadyEmployedElsewhere,
    ...(typeof value['seed'] === 'number' && Number.isSafeInteger(value['seed']) ? { seed: value['seed'] } : {}),
  };
}

function isValidWorks(value: unknown): value is Works {
  return (
    isRecord(value) &&
    typeof value['owner'] === 'string' &&
    isUint(value['revision']) &&
    Array.isArray(value['machines'])
  );
}

/** Parse authoritative server `own_enterprise` snapshot JSON.
 * Accepts decimal strings (u64/bigint) or safe integers for `tick` and `walletBronze`,
 * and never reads or depends on private resident wellbeing. */
export function parseEnterpriseSnapshotJson(
  json: string,
  options: { readonly fallbackWorks?: Works } = {},
): EnterpriseSnapshotParseResult {
  let raw: unknown;
  try {
    raw = JSON.parse(json) as unknown;
  } catch {
    return { ok: false, error: 'Workshop business snapshot could not be parsed.' };
  }
  if (!isRecord(raw)) {
    return { ok: false, error: 'Workshop business snapshot payload is invalid.' };
  }

  const tick = parseDecimalNonNegativeInt(raw['tick']);
  if (tick === null) {
    return { ok: false, error: 'Workshop business snapshot is missing a valid tick.' };
  }
  const walletBronze = parseDecimalNonNegativeInt(raw['walletBronze']);
  if (walletBronze === null) {
    return { ok: false, error: 'Workshop business snapshot is missing a valid wallet balance.' };
  }

  const stateRaw = raw['state'];
  if (
    !isRecord(stateRaw) ||
    stateRaw['version'] !== 1 ||
    typeof stateRaw['owner'] !== 'string' ||
    !stateRaw['owner'].length ||
    !isUint(stateRaw['spaceId']) ||
    !isUint(stateRaw['revision']) ||
    typeof stateRaw['paused'] !== 'boolean' ||
    !isUint(stateRaw['operatingBronze']) ||
    !isUint(stateRaw['reservedBronze']) ||
    !isUint(stateRaw['spentBronze']) ||
    !isUint(stateRaw['totalSpendCapBronze']) ||
    !isUint(stateRaw['mandateExpiresTick']) ||
    !Array.isArray(stateRaw['contracts']) ||
    !Array.isArray(stateRaw['receipts']) ||
    !Array.isArray(stateRaw['activity'])
  ) {
    return { ok: false, error: 'Workshop business state is incomplete or invalid.' };
  }

  if (raw['spaceId'] !== undefined && raw['spaceId'] !== stateRaw['spaceId']) {
    return { ok: false, error: 'Workshop business snapshot space mismatch.' };
  }
  if (raw['owner'] !== undefined && raw['owner'] !== stateRaw['owner']) {
    return { ok: false, error: 'Workshop business snapshot owner mismatch.' };
  }

  const worksRaw = raw['works'];
  const works = isValidWorks(worksRaw) ? worksRaw : options.fallbackWorks;
  if (!works) {
    return { ok: false, error: 'Workshop layout state is unavailable.' };
  }

  const candidatesRaw = raw['candidates'];
  if (candidatesRaw !== undefined && !Array.isArray(candidatesRaw)) {
    return { ok: false, error: 'Workshop resident roster payload is invalid.' };
  }
  const candidates: EnterpriseClientCandidate[] = [];
  for (const entry of candidatesRaw ?? []) {
    const parsed = parseCandidate(entry);
    if (!parsed) {
      return { ok: false, error: 'Workshop resident entry is invalid.' };
    }
    candidates.push(parsed);
  }

  const state: EnterpriseState = {
    ...(stateRaw as unknown as EnterpriseState),
    settledShiftKeys: Array.isArray(stateRaw['settledShiftKeys'])
      ? (stateRaw['settledShiftKeys'] as string[])
      : [],
    requests: Array.isArray(stateRaw['requests'])
      ? (stateRaw['requests'] as EnterpriseState['requests'])
      : [],
  };

  return {
    ok: true,
    snapshot: {
      state,
      works,
      walletBronze,
      tick,
      candidates,
      ...(typeof raw['statusMessage'] === 'string' ? { statusMessage: raw['statusMessage'] } : {}),
    },
  };
}

function titleCase(value: string): string {
  return value
    .replaceAll('_', ' ')
    .replace(/\b\w/g, (char) => char.toUpperCase());
}

function stockSummary(items: readonly Stack[]): string {
  return items.map((s) => `${s.count} ${titleCase(s.kind)}`).join(', ') || 'Empty';
}

function recordSummary(items: Readonly<Record<string, number>>): string {
  const parts = Object.entries(items)
    .filter(([, count]) => count > 0)
    .map(([kind, count]) => `${count} ${kind.replaceAll('_', ' ')}`);
  return parts.join(', ') || 'none';
}

function formatAttendance(phase: AttendancePhase): string {
  switch (phase) {
    case 'off_shift':
      return 'Off shift';
    case 'commuting_to_work':
      return 'Walking to workshop';
    case 'attending':
      return 'On site - ready';
    case 'working':
      return 'On site - working';
    case 'blocked':
      return 'Blocked on site';
    case 'commuting_home':
      return 'Heading home';
  }
}

function formatBlocker(blocker: EnterpriseBlocker | null, machineLabel: string): string | null {
  if (!blocker) return null;
  switch (blocker) {
    case 'out_of_stock':
      return `Out of stock: supply input to ${machineLabel} or a workshop bin.`;
    case 'output_full':
      return `Output full: withdraw finished goods from ${machineLabel}.`;
    case 'machine_missing':
      return `${machineLabel} was removed.`;
    case 'machine_stopped':
      return `${machineLabel} is stopped: start it in Workshop controls.`;
    case 'machine_invalid':
      return `${machineLabel} placement or power is invalid.`;
    case 'unfunded':
      return 'Insufficient operating funds for next shift: fund treasury.';
    case 'mandate_expired':
      return 'Operating mandate expired: renew mandate to resume.';
    case 'spend_cap':
      return 'Total spend cap reached: raise mandate cap to continue.';
    case 'route_blocked':
      return 'Worker route to workshop is blocked.';
    case 'resident_busy':
      return 'Resident is busy with dialogue or village duty.';
    case 'urgent_need':
      return 'Resident stepped away for an urgent personal need.';
    case 'paused':
      return 'Paused by owner.';
  }
}

function formatSettlementReason(reason: SettlementReason): string {
  switch (reason) {
    case 'target_complete':
      return 'Target Complete';
    case 'shift_complete':
      return 'Shift Complete';
    case 'paused':
      return 'Paused';
    case 'dismissed':
      return 'Dismissed';
    case 'mandate_expired':
      return 'Mandate Expired';
  }
}

function formatMandateRemaining(remainingTicks: number): string {
  if (remainingTicks <= 0) return 'Expired';
  const totalSeconds = Math.floor(remainingTicks / 20);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  if (hours > 0) return `${hours}h ${minutes}m left`;
  return `${Math.max(1, minutes)}m left`;
}

export function defaultEnterpriseShiftPresets(): readonly EnterpriseUiShiftPreset[] {
  return [
    { id: 'morning', label: 'Morning 06:15-07:45', shiftStartTick: atHour(6, 15), shiftEndTick: atHour(7, 45) },
    { id: 'midday', label: 'Midday 09:00-11:00', shiftStartTick: atHour(9, 0), shiftEndTick: atHour(11, 0) },
    { id: 'evening', label: 'Evening 18:30-20:30', shiftStartTick: atHour(18, 30), shiftEndTick: atHour(20, 30) },
  ];
}

/** Public preflight preview for shift offers. Checks schedule, funding, machine,
 * and base wage floor without ever reading private resident wellbeing. */
export function previewEnterpriseOffer(
  state: EnterpriseState,
  works: Works,
  candidate: EnterpriseClientCandidate,
  draft: EnterpriseUiOfferDraft,
  tick: number,
  machines: MachineCatalogue = bootstrapMachineCatalogue(),
): EnterpriseUiOfferPreview {
  const duration = Math.max(ENTERPRISE_LIMITS.minShiftTicks, draft.shiftEndTick - draft.shiftStartTick);
  const hours = Math.max(1, Math.ceil(duration / ENTERPRISE_LIMITS.minShiftTicks));
  const lengthSurcharge = Math.max(0, hours - 2) * 2;
  const minWage = candidate.wageFloorBronze + lengthSurcharge;
  const refuse = (reason: string, explanation: string): EnterpriseUiOfferPreview => ({
    accepted: false,
    reason,
    explanation,
    minimumWageBronze: minWage,
  });

  if (state.paused) return refuse('business_paused', 'Resume the workshop enterprise before making offers.');
  if (tick >= state.mandateExpiresTick) {
    return refuse('mandate_expired', 'Mandate expired; renew the operating mandate before hiring.');
  }
  const activeContracts = state.contracts.filter((c) => c.status !== 'dismissed');
  if (activeContracts.length >= ENTERPRISE_LIMITS.maxActiveWorkers) {
    return refuse('worker_limit_reached', `Maximum ${ENTERPRISE_LIMITS.maxActiveWorkers} active workers reached.`);
  }
  const machine = works.machines.find((m) => m.id === draft.machineId);
  if (!machine) return refuse('machine_not_found', `Workshop machine #${draft.machineId} not found.`);
  if (!staffable(machines.machines.get(machine.kind))) {
    return refuse('machine_unsupported', `Machine type ${machine.kind} cannot be staffed.`);
  }
  if (activeContracts.some((c) => c.machineId === draft.machineId)) {
    return refuse('machine_already_staffed', `Machine #${draft.machineId} already has a worker assigned.`);
  }
  const shiftLength = draft.shiftEndTick - draft.shiftStartTick;
  if (
    !isUint(draft.shiftStartTick) ||
    !isUint(draft.shiftEndTick) ||
    draft.shiftEndTick > AUTHORITY_TICKS_PER_DAY ||
    shiftLength < ENTERPRISE_LIMITS.minShiftTicks ||
    shiftLength > ENTERPRISE_LIMITS.maxShiftTicks ||
    !isUint(draft.wageBronze) ||
    draft.wageBronze < 1 ||
    !isUint(draft.targetWorkUnits) ||
    draft.targetWorkUnits < ENTERPRISE_LIMITS.minTargetWorkUnits ||
    draft.targetWorkUnits > ENTERPRISE_LIMITS.maxTargetWorkUnits
  ) {
    return refuse('invalid_shift_window', 'Shift hours, wage or work target is outside valid bounds.');
  }
  if (availableOperatingBronze(state) < draft.wageBronze) {
    return refuse(
      'unfunded_offer',
      `Fund at least ${draft.wageBronze}b available in operating treasury before offering.`,
    );
  }
  if (state.spentBronze + state.reservedBronze + draft.wageBronze > state.totalSpendCapBronze) {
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
  if (hasVillageDutyConflict(candidate, draft.shiftStartTick, draft.shiftEndTick)) {
    return refuse(
      'village_duty_overlap',
      `${candidate.name} has village duty ${formatClockTick(candidate.villageDuty.startTick)}-${formatClockTick(candidate.villageDuty.endTick)}.`,
    );
  }
  if (hasSleepWindowConflict(candidate, draft.shiftStartTick, draft.shiftEndTick)) {
    return refuse('sleep_window_overlap', `${candidate.name} sleeps between 22:00 and 06:00.`);
  }
  if (draft.wageBronze < minWage) {
    return refuse(
      'wage_below_floor',
      `${candidate.name} asks for at least ${minWage}b for this shift (offered ${draft.wageBronze}b).`,
    );
  }

  return {
    accepted: true,
    reason: 'eligible',
    explanation: `${candidate.name} is free ${formatClockTick(draft.shiftStartTick)}-${formatClockTick(draft.shiftEndTick)} (base floor ${minWage}b). Server confirms willingness.`,
    minimumWageBronze: minWage,
  };
}

/** Pure projection from authoritative enterprise & workshop state to the native framed UI model. */
export function buildEnterpriseUiModel(
  snapshot: EnterpriseClientSnapshot,
  presets: readonly EnterpriseUiShiftPreset[] = defaultEnterpriseShiftPresets(),
): EnterpriseUiModel {
  const catalogue = snapshot.machines ?? bootstrapMachineCatalogue();
  const {
    state,
    works,
    walletBronze,
    tick,
    candidates,
    statusMessage,
    statusTone,
    busy,
    busyLabel,
    stale,
    staleReason,
  } = snapshot;
  // A longer day holds several rounds of the same work and wage in one shift.
  const rounds = Math.ceil((snapshot.dayMinutes ?? DAY_MINUTES) / DAY_MINUTES);
  const activeContracts = state.contracts.filter((c) => c.status !== 'dismissed');
  const staffedMachine = new Map(activeContracts.map((c) => [c.machineId, c.residentName]));

  const machines = works.machines
    .filter((m) => staffable(catalogue.machines.get(m.kind)))
    .map((m) => ({
      id: m.id,
      label: `${titleCase(m.kind)} #${m.id}`,
      kind: m.kind,
      inputSummary: stockSummary(m.input),
      outputSummary: stockSummary(m.output),
      staffedBy: staffedMachine.get(m.id) ?? null,
      enabled: m.enabled,
    }));

  const machineLabelById = new Map(
    works.machines.map((m) => [
      m.id,
      `${titleCase(m.kind)} #${m.id} (${stockSummary([...m.input, ...m.fuel])} -> ${stockSummary(m.output)})`,
    ]),
  );

  const contracts = state.contracts.map((c) => {
    const machineLabel = machineLabelById.get(c.machineId) ?? `Machine #${c.machineId}`;
    return {
      id: c.id,
      residentId: c.residentId,
      residentName: c.residentName,
      roleLabel: titleCase(c.role),
      machineId: c.machineId,
      machineLabel,
      shiftWindowLabel: `${formatClockTick(c.shiftStartTick)}-${formatClockTick(c.shiftEndTick)}${rounds > 1 ? `, up to ${rounds} rounds of pay` : ''}`,
      status: c.status,
      attendanceLabel: formatAttendance(c.attendance),
      blockerLabel: formatBlocker(
        c.blocker,
        `${titleCase(works.machines.find((m) => m.id === c.machineId)?.kind ?? 'machine')} #${c.machineId}`,
      ),
      wageBronze: c.wageBronze,
      reservedBronze: c.currentShift?.reservedBronze ?? 0,
      accruedBronze: c.currentShift?.accruedBronze ?? 0,
      workUnits: c.currentShift?.workUnits ?? 0,
      targetWorkUnits: c.targetWorkUnits,
      totalPaidBronze: c.totalPaidBronze,
      totalItemsProduced: c.totalItemsProduced,
    };
  });

  const candidateMap = new Map(candidates.map((c) => [c.residentId, c]));
  const uiCandidates = candidates.map((c) => ({
    residentId: c.residentId,
    name: c.name,
    roleLabel: titleCase(c.role),
    villageDutyLabel: `${formatClockTick(c.villageDuty.startTick)}-${formatClockTick(c.villageDuty.endTick)}`,
    wageFloorBronze: c.wageFloorBronze,
    craftFit: c.craftFit,
    alreadyEmployed: c.alreadyEmployedElsewhere || activeContracts.some((a) => a.residentId === c.residentId),
  }));

  const receipts = state.receipts.map((r) => ({
    receiptId: r.receiptId,
    residentName: r.residentName,
    workSummary: `${r.workUnits}/${r.targetWorkUnits} work`,
    stockSummary: `${recordSummary(r.itemsConsumed)} -> ${recordSummary(r.itemsProduced)}`,
    paidBronze: r.paidBronze,
    releasedReserveBronze: r.releasedReserveBronze,
    reasonLabel: formatSettlementReason(r.reason),
  }));

  const remainingTicks = state.mandateExpiresTick - tick;

  return {
    spaceId: state.spaceId,
    revision: state.revision,
    paused: state.paused,
    mandateExpired: remainingTicks <= 0,
    mandateRemainingLabel: formatMandateRemaining(remainingTicks),
    walletBronze,
    operatingBronze: state.operatingBronze,
    reservedBronze: state.reservedBronze,
    availableBronze: availableOperatingBronze(state),
    spentBronze: state.spentBronze,
    totalSpendCapBronze: state.totalSpendCapBronze,
    machines,
    contracts,
    candidates: uiCandidates,
    shiftPresets: presets,
    receipts,
    activity: state.activity,
    statusMessage: statusMessage ?? null,
    ...(statusTone ? { statusTone } : {}),
    ...(busy !== undefined ? { busy } : {}),
    ...(busyLabel !== undefined ? { busyLabel } : {}),
    ...(stale !== undefined ? { stale } : {}),
    ...(staleReason !== undefined ? { staleReason } : {}),
    previewOffer(draft: EnterpriseUiOfferDraft) {
      const candidate = candidateMap.get(draft.residentId);
      if (!candidate) {
        return {
          accepted: false,
          reason: 'unknown_resident',
          explanation: 'Resident not found in village roster.',
          minimumWageBronze: 0,
        };
      }
      return previewEnterpriseOffer(state, works, candidate, draft, tick, catalogue);
    },
  };
}

/** Concise label for the Workshop menu launcher button. */
export function enterpriseTriggerSummary(snapshot: EnterpriseClientSnapshot | null, stale = false): string {
  if (!snapshot) return 'Staff & Treasury';
  if (stale) return 'Staff · Syncing…';
  const { state, tick } = snapshot;
  const active = state.contracts.filter((c) => c.status !== 'dismissed');
  const blocked = active.some((c) => c.blocker !== null);
  const available = availableOperatingBronze(state);
  if (state.paused) return `Staff (${active.length}) · Paused`;
  if (tick >= state.mandateExpiresTick) return `Staff (${active.length}) · Mandate expired`;
  if (blocked) return `Staff (${active.length}) · Needs attention`;
  if (active.length > 0) return `Staff (${active.length}) · ${available}b`;
  return available > 0 ? `Staff & Treasury · ${available}b` : 'Staff & Treasury';
}

/** Summary of staffing state for one selected workshop machine in workshop-panel. */
export function enterpriseMachineStaffSummary(
  snapshot: EnterpriseClientSnapshot | null,
  machine: Pick<Machine, 'id' | 'kind'>,
  machines: MachineCatalogue = snapshot?.machines ?? bootstrapMachineCatalogue(),
): { readonly supported: boolean; readonly staffed: boolean; readonly detailLine: string | null; readonly buttonLabel: string } {
  if (!staffable(machines.machines.get(machine.kind))) {
    return { supported: false, staffed: false, detailLine: null, buttonLabel: 'Staff & Treasury' };
  }
  if (!snapshot) {
    return { supported: true, staffed: false, detailLine: null, buttonLabel: 'Staff & Treasury' };
  }
  const contract = snapshot.state.contracts.find((c) => c.status !== 'dismissed' && c.machineId === machine.id);
  if (!contract) {
    return { supported: true, staffed: false, detailLine: 'Staff · Unassigned', buttonLabel: 'Hire Staff' };
  }
  const attendance = formatAttendance(contract.attendance);
  const blocker = contract.blocker ? ` · ${contract.blocker.replaceAll('_', ' ')}` : '';
  return {
    supported: true,
    staffed: true,
    detailLine: `Staff · ${contract.residentName} (${attendance}${blocker})`,
    buttonLabel: 'Manage Staff',
  };
}

/** Client-side enterprise controller: reads authoritative snapshots and dispatches flat JSON commands. */
export class EnterpriseController {
  private requestSeq = 1;
  private tag: string;
  constructor(
    readonly read: () => EnterpriseClientSnapshot,
    private readonly send: EnterpriseSend,
    clientTag = 'client',
  ) {
    this.tag = sanitizeTag(clientTag);
  }

  setClientTag(tag: string): void {
    this.tag = sanitizeTag(tag);
  }

  private nextRequestId(op: string, spaceId: number): string {
    return `${this.tag}:${spaceId}:${op}:${this.requestSeq++}`.slice(0, 64);
  }

  private dispatch(cmd: EnterpriseCommand): void {
    this.send(JSON.stringify(cmd));
  }

  fund(amountBronze: number, revision = this.read().state.revision): void {
    const { spaceId } = this.read().state;
    this.dispatch({ requestId: this.nextRequestId('fund', spaceId), revision, op: 'fund', amountBronze });
  }

  withdraw(amountBronze: number, revision = this.read().state.revision): void {
    const { spaceId } = this.read().state;
    this.dispatch({ requestId: this.nextRequestId('withdraw', spaceId), revision, op: 'withdraw_funds', amountBronze });
  }

  setMandate(spendCapBronze: number, durationTicks: number, revision = this.read().state.revision): void {
    const { spaceId } = this.read().state;
    this.dispatch({
      requestId: this.nextRequestId('mandate', spaceId),
      revision,
      op: 'set_mandate',
      spendCapBronze,
      durationTicks,
    });
  }

  pauseBusiness(revision = this.read().state.revision): void {
    const { spaceId } = this.read().state;
    this.dispatch({ requestId: this.nextRequestId('pause_biz', spaceId), revision, op: 'pause_business' });
  }

  resumeBusiness(revision = this.read().state.revision): void {
    const { spaceId } = this.read().state;
    this.dispatch({ requestId: this.nextRequestId('resume_biz', spaceId), revision, op: 'resume_business' });
  }

  offerShift(draft: EnterpriseUiOfferDraft, revision = this.read().state.revision): void {
    const { spaceId } = this.read().state;
    this.dispatch({
      requestId: this.nextRequestId('offer', spaceId),
      revision,
      op: 'offer_shift',
      ...draft,
    });
  }

  pauseContract(contractId: string, revision = this.read().state.revision): void {
    const { spaceId } = this.read().state;
    this.dispatch({ requestId: this.nextRequestId('pause_c', spaceId), revision, op: 'pause_contract', contractId });
  }

  resumeContract(contractId: string, revision = this.read().state.revision): void {
    const { spaceId } = this.read().state;
    this.dispatch({ requestId: this.nextRequestId('resume_c', spaceId), revision, op: 'resume_contract', contractId });
  }

  dismissWorker(contractId: string, revision = this.read().state.revision): void {
    const { spaceId } = this.read().state;
    this.dispatch({ requestId: this.nextRequestId('dismiss', spaceId), revision, op: 'dismiss_worker', contractId });
  }

  callbacks(onClose: () => void): EnterpriseUiCallbacks {
    return {
      onClose,
      onFund: (amount, rev) => this.fund(amount, rev),
      onWithdraw: (amount, rev) => this.withdraw(amount, rev),
      onSetMandate: (cap, duration, rev) => this.setMandate(cap, duration, rev),
      onPauseBusiness: (rev) => this.pauseBusiness(rev),
      onResumeBusiness: (rev) => this.resumeBusiness(rev),
      onOfferShift: (draft, rev) => this.offerShift(draft, rev),
      onPauseContract: (id, rev) => this.pauseContract(id, rev),
      onResumeContract: (id, rev) => this.resumeContract(id, rev),
      onDismissWorker: (id, rev) => this.dismissWorker(id, rev),
    };
  }

  uiModel(presets?: readonly EnterpriseUiShiftPreset[]): EnterpriseUiModel {
    return buildEnterpriseUiModel(this.read(), presets);
  }
}

function sanitizeTag(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 16);
  return cleaned || 'client';
}

/** Convenience host mounting helper for parent game-host integration. */
export function mountEnterpriseWindow(
  controller: EnterpriseController,
  options: {
    readonly onClose: () => void;
    readonly initialTab?: EnterpriseUiTab;
    readonly viewportWidth?: number;
    readonly viewportHeight?: number;
  },
): {
  readonly element: UiEnterpriseWindowElement;
  refresh(): void;
} {
  const element = uiEnterpriseWindow({
    model: controller.uiModel(),
    callbacks: controller.callbacks(options.onClose),
    initialTab: options.initialTab,
    viewportWidth: options.viewportWidth,
    viewportHeight: options.viewportHeight,
  });
  return {
    element,
    refresh() {
      element.updateEnterprise(controller.uiModel());
    },
  };
}

function pendingLabelForOp(op: EnterpriseCommand['op']): string {
  switch (op) {
    case 'fund':
      return 'Funding operating treasury...';
    case 'withdraw_funds':
      return 'Withdrawing to wallet...';
    case 'set_mandate':
      return 'Updating operating mandate...';
    case 'offer_shift':
      return 'Sending shift offer...';
    case 'pause_business':
      return 'Pausing workshop business...';
    case 'resume_business':
      return 'Resuming workshop business...';
    case 'pause_contract':
      return 'Pausing worker shift...';
    case 'resume_contract':
      return 'Resuming worker shift...';
    case 'dismiss_worker':
      return 'Settling pay and dismissing worker...';
  }
}

function isStaleRevisionError(message: string): boolean {
  return /changed|stale|revision|refresh/i.test(message);
}

interface PendingCommandState {
  readonly requestId: string;
  readonly op: EnterpriseCommand['op'];
  readonly sentRevision: number;
  readonly sessionGeneration: number;
  readonly scopeKey: string;
  readonly label: string;
}

interface LastSentRequestState {
  readonly requestId: string;
  readonly op: EnterpriseCommand['op'];
  readonly sentRevision: number;
}

export interface EnterpriseOverlaySyncInput {
  readonly owner: string;
  readonly spaceId: number;
  readonly sessionGeneration: number;
  readonly snapshotJson: string | null;
  readonly fallbackWorks?: Works;
  readonly machines?: MachineCatalogue;
  readonly canManage: boolean;
  readonly hidden: boolean;
}

export interface EnterpriseOverlayHostOptions {
  readonly host: HTMLElement;
  readonly sendCommand: (commandJson: string) => Promise<unknown>;
  readonly onOpenChange?: (open: boolean) => void;
  /** How long a day lasts now, in real minutes. */
  readonly dayMinutes?: () => number;
  readonly loadArt?: () => Promise<UiKitArt>;
  readonly viewportSize?: () => { readonly width: number; readonly height: number; readonly dpr: number };
}

/** Manages the native wood-and-parchment `@orchard/ui` workshop business overlay inside
 * the workshop HUD, including snapshot parsing, revision-fenced command dispatch,
 * authoritative feedback, stale-state guards, reconnect recovery, and mobile/desktop scaling. */
export class EnterpriseOverlayHost {
  readonly overlay: HTMLDivElement;
  readonly canvas: HTMLCanvasElement;
  readonly statusRegion: HTMLDivElement;

  private readonly controller: EnterpriseController;
  private readonly sendCommand: (commandJson: string) => Promise<unknown>;
  private readonly onOpenChange?: (open: boolean) => void;
  private readonly dayMinutesFn: () => number;
  private readonly loadArtFn: () => Promise<UiKitArt>;
  private readonly viewportSizeFn: () => { readonly width: number; readonly height: number; readonly dpr: number };

  private art: UiKitArt | undefined;
  private artLoading = false;
  private root: UiRoot | null = null;
  private windowEl: UiEnterpriseWindowElement | null = null;
  private unbindCanvas: (() => void) | null = null;
  private unbindResize: (() => void) | null = null;

  private isOpen = false;
  private scopeKey = '';
  private sessionGeneration = -1;
  private lastRawJson: string | null = null;
  private lastWorksStamp = '';
  private latestSnapshot: EnterpriseClientSnapshot | null = null;
  private parseError: string | null = null;
  private stale = false;
  private staleReason: string | null = null;
  private pending: PendingCommandState | null = null;
  private lastSent: LastSentRequestState | null = null;
  private statusMessage: string | null = null;
  private statusTone: EnterpriseStatusTone = 'info';
  private lastUiSignature = '';

  constructor(options: EnterpriseOverlayHostOptions) {
    this.sendCommand = options.sendCommand;
    this.dayMinutesFn = options.dayMinutes ?? (() => DAY_MINUTES);
    this.onOpenChange = options.onOpenChange;
    this.loadArtFn =
      options.loadArt ??
      (() => loadUiKitArt({ families: [...ENTERPRISE_KIT_FAMILIES], icons: [] }));
    this.viewportSizeFn =
      options.viewportSize ??
      (() => ({
        width: typeof window !== 'undefined' ? Math.max(320, window.innerWidth) : 800,
        height: typeof window !== 'undefined' ? Math.max(240, window.innerHeight) : 600,
        dpr: typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1,
      }));

    this.overlay = document.createElement('div');
    this.overlay.className = 'enterprise-overlay';
    this.overlay.setAttribute('role', 'dialog');
    this.overlay.setAttribute('aria-modal', 'true');
    this.overlay.setAttribute('aria-label', 'Workshop Business');
    this.overlay.hidden = true;

    this.canvas = document.createElement('canvas');
    this.canvas.className = 'enterprise-canvas';
    this.statusRegion = document.createElement('div');
    this.statusRegion.className = 'enterprise-sr-status';
    this.statusRegion.setAttribute('role', 'status');
    this.statusRegion.setAttribute('aria-live', 'polite');

    this.overlay.append(this.canvas, this.statusRegion);
    options.host.append(this.overlay);

    this.controller = new EnterpriseController(
      () => this.currentSnapshotForUi(),
      (json) => this.dispatchCommandJson(json),
      'c0',
    );
  }

  get open(): boolean {
    return this.isOpen;
  }

  get available(): boolean {
    return this.latestSnapshot !== null;
  }

  get snapshot(): EnterpriseClientSnapshot | null {
    return this.latestSnapshot;
  }

  get isStale(): boolean {
    return this.stale;
  }

  get uiRoot(): UiRoot | null {
    return this.root;
  }

  get uiWindowElement(): UiEnterpriseWindowElement | null {
    return this.windowEl;
  }

  get triggerLabel(): string {
    return enterpriseTriggerSummary(this.latestSnapshot, this.stale);
  }

  get lastError(): string | null {
    return this.parseError;
  }

  openModal(options: { readonly tab?: EnterpriseUiTab; readonly machineId?: number } = {}): boolean {
    if (!this.latestSnapshot) return false;
    const wasOpen = this.isOpen;
    this.isOpen = true;
    this.overlay.hidden = false;
    this.ensureMounted(options.tab);
    if (options.tab && this.windowEl) this.windowEl.setEnterpriseTab(options.tab);
    if (options.machineId !== undefined && this.windowEl) {
      this.windowEl.selectEnterpriseMachine(options.machineId);
    }
    this.refreshWindow(true);
    this.ensureArtLoaded();
    try {
      this.canvas.focus?.({ preventScroll: true });
    } catch {
      // Minimal test DOMs may not support focus options.
    }
    if (!wasOpen) this.onOpenChange?.(true);
    return true;
  }

  closeModal(): void {
    if (!this.isOpen && !this.root) return;
    const wasOpen = this.isOpen;
    this.isOpen = false;
    this.overlay.hidden = true;
    this.unmountUi();
    if (wasOpen) this.onOpenChange?.(false);
  }

  clear(): void {
    this.closeModal();
    this.scopeKey = '';
    this.sessionGeneration = -1;
    this.lastRawJson = null;
    this.lastWorksStamp = '';
    this.latestSnapshot = null;
    this.parseError = null;
    this.stale = false;
    this.staleReason = null;
    this.pending = null;
    this.lastSent = null;
    this.statusMessage = null;
    this.statusTone = 'info';
    this.lastUiSignature = '';
    this.statusRegion.textContent = '';
  }

  sync(input: EnterpriseOverlaySyncInput): void {
    const { owner, spaceId, sessionGeneration, snapshotJson, fallbackWorks, machines, canManage, hidden } = input;
    if (!canManage) {
      this.clear();
      return;
    }

    const nextScopeKey = `${owner}/${spaceId}`;
    const scopeChanged = this.scopeKey !== '' && this.scopeKey !== nextScopeKey;
    const reconnected =
      this.scopeKey === nextScopeKey &&
      this.sessionGeneration !== -1 &&
      this.sessionGeneration !== sessionGeneration;

    if (scopeChanged) {
      this.clear();
    }

    this.scopeKey = nextScopeKey;
    if (this.sessionGeneration !== sessionGeneration) {
      this.sessionGeneration = sessionGeneration;
      this.controller.setClientTag(`c${sessionGeneration}`);
      if (reconnected) {
        // Drop any stale in-flight command from the previous connection generation.
        this.pending = null;
        this.lastSent = null;
        this.lastRawJson = null;
        if (this.isOpen) {
          if (snapshotJson === null) {
            this.stale = true;
            this.staleReason = 'Reconnecting - waiting for refreshed workshop business state...';
            this.statusMessage = null;
          } else {
            this.statusMessage = 'Reconnected - workshop business state refreshed.';
            this.statusTone = 'info';
          }
        }
      }
    }

    if (hidden && this.isOpen) {
      this.closeModal();
    }

    const worksStamp = fallbackWorks
      ? `${fallbackWorks.owner}:${fallbackWorks.revision}:${fallbackWorks.tick}:${fallbackWorks.machines.length}`
      : '';

    if (snapshotJson === null) {
      this.lastRawJson = null;
      this.parseError = null;
      if (this.isOpen && this.latestSnapshot) {
        if (!this.stale) {
          this.stale = true;
          this.staleReason = 'Waiting for refreshed workshop business snapshot from server...';
        }
      } else {
        this.latestSnapshot = null;
        this.stale = false;
        this.staleReason = null;
      }
      this.refreshWindow();
      return;
    }

    const rawChanged = snapshotJson !== this.lastRawJson || worksStamp !== this.lastWorksStamp;
    if (rawChanged) {
      this.lastRawJson = snapshotJson;
      this.lastWorksStamp = worksStamp;
      const parsed = parseEnterpriseSnapshotJson(snapshotJson, { fallbackWorks });
      if (!parsed.ok) {
        this.parseError = parsed.error;
        if (this.isOpen && this.latestSnapshot) {
          this.stale = true;
          this.staleReason = parsed.error;
        } else {
          this.latestSnapshot = null;
        }
      } else if (parsed.snapshot.state.spaceId !== spaceId || parsed.snapshot.state.owner !== owner) {
        this.parseError = null;
        if (this.isOpen && this.latestSnapshot) {
          this.stale = true;
          this.staleReason = 'Waiting for this plot’s workshop business state...';
        } else {
          this.latestSnapshot = null;
        }
      } else {
        const wasStale = this.stale;
        this.parseError = null;
        this.stale = false;
        this.staleReason = null;
        this.latestSnapshot = { ...parsed.snapshot, ...(machines ? { machines } : {}) };
        this.reconcileFeedbackFromSnapshot(parsed.snapshot);
        if (wasStale && !this.statusMessage) {
          this.statusMessage = 'Workshop business state refreshed.';
          this.statusTone = 'info';
        }
      }
    }

    this.refreshWindow();
  }

  private currentSnapshotForUi(): EnterpriseClientSnapshot {
    if (!this.latestSnapshot) {
      throw new Error('Enterprise overlay has no active snapshot');
    }
    return {
      ...this.latestSnapshot,
      statusMessage: this.statusMessage,
      statusTone: this.statusTone,
      busy: this.pending !== null,
      busyLabel: this.pending?.label ?? null,
      stale: this.stale,
      staleReason: this.staleReason,
      dayMinutes: this.dayMinutesFn(),
    };
  }

  private reconcileFeedbackFromSnapshot(snapshot: EnterpriseClientSnapshot): void {
    const target = this.lastSent;
    if (!target) return;
    const req = snapshot.state.requests.find((r) => r.id === target.requestId);
    if (req) {
      if (this.pending?.requestId === target.requestId) this.pending = null;
      if (req.decision) {
        this.statusMessage = req.decision.explanation;
        this.statusTone = req.decision.accepted ? 'success' : 'warning';
      } else {
        const latestActivity = snapshot.state.activity.at(-1);
        this.statusMessage = latestActivity ? latestActivity.summary : 'Workshop business updated.';
        this.statusTone = 'success';
      }
      this.lastSent = null;
      return;
    }
    if (snapshot.state.revision > target.sentRevision) {
      if (this.pending?.requestId === target.requestId) this.pending = null;
      const latestActivity = snapshot.state.activity.at(-1);
      this.statusMessage = latestActivity ? latestActivity.summary : 'Workshop business updated.';
      this.statusTone = latestActivity?.kind === 'offer_refused' ? 'warning' : 'success';
      this.lastSent = null;
    }
  }

  private dispatchCommandJson(commandJson: string): void {
    if (this.stale || !this.latestSnapshot) {
      this.statusMessage = 'Waiting for refreshed workshop business state before sending commands.';
      this.statusTone = 'warning';
      this.refreshWindow(true);
      return;
    }
    if (this.pending) return;

    let parsed: { requestId?: unknown; revision?: unknown; op?: unknown };
    try {
      parsed = JSON.parse(commandJson) as { requestId?: unknown; revision?: unknown; op?: unknown };
    } catch {
      this.statusMessage = 'Invalid workshop business command.';
      this.statusTone = 'danger';
      this.refreshWindow(true);
      return;
    }

    const requestId = typeof parsed.requestId === 'string' ? parsed.requestId : '';
    const revision = typeof parsed.revision === 'number' ? parsed.revision : -1;
    const op = parsed.op as EnterpriseCommand['op'];

    if (revision !== this.latestSnapshot.state.revision) {
      this.statusMessage = 'Workshop business state changed. Review the latest view and try again.';
      this.statusTone = 'warning';
      this.refreshWindow(true);
      return;
    }

    const activeScope = this.scopeKey;
    const activeGen = this.sessionGeneration;
    this.pending = {
      requestId,
      op,
      sentRevision: revision,
      sessionGeneration: activeGen,
      scopeKey: activeScope,
      label: pendingLabelForOp(op),
    };
    this.lastSent = { requestId, op, sentRevision: revision };
    this.statusMessage = null;
    this.refreshWindow(true);

    let dispatchPromise: Promise<unknown>;
    try {
      dispatchPromise = Promise.resolve(this.sendCommand(commandJson));
    } catch (error) {
      dispatchPromise = Promise.reject(error);
    }

    void dispatchPromise
      .then(() => {
        if (this.scopeKey !== activeScope || this.sessionGeneration !== activeGen) return;
        if (this.pending?.requestId === requestId) this.pending = null;
        if (this.latestSnapshot) {
          this.reconcileFeedbackFromSnapshot(this.latestSnapshot);
        }
        if (!this.statusMessage && this.lastSent?.requestId === requestId) {
          this.statusMessage = 'Command accepted - updating workshop view...';
          this.statusTone = 'info';
        }
        this.refreshWindow(true);
      })
      .catch((error: unknown) => {
        if (this.scopeKey !== activeScope || this.sessionGeneration !== activeGen) return;
        if (this.pending?.requestId === requestId) this.pending = null;
        if (this.lastSent?.requestId === requestId) this.lastSent = null;
        const message = error instanceof Error && error.message ? error.message : 'Workshop business request rejected.';
        if (isStaleRevisionError(message)) {
          this.statusMessage = 'Workshop business changed on the server. Review the refreshed view and try again.';
          this.statusTone = 'warning';
        } else {
          this.statusMessage = message;
          this.statusTone = 'danger';
        }
        this.refreshWindow(true);
      });
  }

  private ensureArtLoaded(): void {
    if (this.art || this.artLoading) return;
    this.artLoading = true;
    void this.loadArtFn()
      .then((loaded) => {
        this.art = loaded;
        if (this.root && !this.root.disposed) {
          this.root.art = loaded;
          this.root.invalidate(true);
        }
      })
      .catch(() => {
        this.artLoading = false;
      });
  }

  private computeViewport(): {
    readonly cssWidth: number;
    readonly cssHeight: number;
    readonly dpr: number;
    readonly scale: number;
    readonly logicalWidth: number;
    readonly logicalHeight: number;
  } {
    const measured = this.viewportSizeFn();
    const cssWidth = Math.max(320, Math.floor(measured.width));
    const cssHeight = Math.max(240, Math.floor(measured.height));
    const dpr = Math.max(1, measured.dpr || 1);
    const scale = windowUiScale(cssWidth, cssHeight);
    return {
      cssWidth,
      cssHeight,
      dpr,
      scale,
      logicalWidth: Math.max(280, Math.floor(cssWidth / scale)),
      logicalHeight: Math.max(220, Math.floor(cssHeight / scale)),
    };
  }

  private syncViewport(): void {
    if (!this.root || !this.windowEl) return;
    const vp = this.computeViewport();
    this.root.setScale(vp.scale);
    this.root.resize(vp.cssWidth, vp.cssHeight, vp.dpr);
    this.windowEl.setEnterpriseViewport(vp.logicalWidth, vp.logicalHeight);
    this.root.arrange();
  }

  private ensureMounted(initialTab?: EnterpriseUiTab): void {
    if (this.root && this.windowEl) {
      this.syncViewport();
      return;
    }
    const vp = this.computeViewport();
    const root = new UiRoot({
      art: this.art,
      scale: vp.scale,
      dpr: vp.dpr,
      label: 'Workshop Business',
    });
    const windowEl = uiEnterpriseWindow({
      model: this.controller.uiModel(),
      callbacks: this.controller.callbacks(() => this.closeModal()),
      initialTab,
      viewportWidth: vp.logicalWidth,
      viewportHeight: vp.logicalHeight,
    });
    const modalHost = uiEnterpriseModalHost(windowEl, () => this.closeModal());
    root.mount(modalHost);
    this.root = root;
    this.windowEl = windowEl;

    const canBindDomCanvas =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      typeof ResizeObserver !== 'undefined';
    if (canBindDomCanvas) {
      this.unbindCanvas = root.bindCanvas(this.canvas);
    }
    this.syncViewport();

    if (typeof window !== 'undefined') {
      const onResize = () => this.syncViewport();
      window.addEventListener('resize', onResize);
      const stop = onInterfaceSize(onResize);
      this.unbindResize = () => { window.removeEventListener('resize', onResize); stop(); };
    }
  }

  private unmountUi(): void {
    this.unbindResize?.();
    this.unbindResize = null;
    this.unbindCanvas?.();
    this.unbindCanvas = null;
    this.root?.dispose();
    this.root = null;
    this.windowEl = null;
    this.lastUiSignature = '';
  }

  private refreshWindow(force = false): void {
    const liveStatus = this.stale
      ? (this.staleReason ?? 'Waiting for refreshed workshop business state...')
      : (this.pending?.label ?? this.statusMessage ?? '');
    if (this.statusRegion.textContent !== liveStatus) {
      this.statusRegion.textContent = liveStatus;
    }
    if (!this.isOpen || !this.windowEl || !this.latestSnapshot) return;

    const sig = JSON.stringify([
      this.latestSnapshot.state.spaceId,
      this.latestSnapshot.state.revision,
      this.latestSnapshot.tick,
      this.latestSnapshot.walletBronze,
      this.latestSnapshot.works.revision,
      this.latestSnapshot.candidates.length,
      this.statusMessage,
      this.statusTone,
      this.pending?.requestId ?? null,
      this.stale,
      this.staleReason,
    ]);
    if (!force && sig === this.lastUiSignature) return;
    this.lastUiSignature = sig;
    this.windowEl.updateEnterprise(this.controller.uiModel());
    this.root?.arrange();
  }
}
