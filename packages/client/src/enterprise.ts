import type { Machine, Stack, Works } from '@orchard/sim/automation';
import { AUTHORITY_TICKS_PER_DAY, dayProgressAtClockTime } from '@orchard/sim/time';
import {
  availableOperatingBronze,
  evaluateEnterpriseOffer,
  formatClockTick,
  type AttendancePhase,
  type EnterpriseBlocker,
  type EnterpriseCandidate,
  type EnterpriseCommand,
  type EnterpriseState,
  type SettlementReason,
} from '../../sim/src/living/enterprise.js';
import {
  uiEnterpriseWindow,
  type EnterpriseUiCallbacks,
  type EnterpriseUiModel,
  type EnterpriseUiOfferDraft,
  type EnterpriseUiShiftPreset,
  type EnterpriseUiTab,
  type UiEnterpriseWindowElement,
} from '../../ui/src/enterprise-window.js';

export interface EnterpriseClientSnapshot {
  readonly state: EnterpriseState;
  readonly works: Works;
  readonly walletBronze: number;
  readonly tick: number;
  readonly candidates: readonly EnterpriseCandidate[];
  readonly statusMessage?: string | null;
}

export type EnterpriseSend = (commandJson: string) => void;

const atHour = (hour: number, minute = 0) =>
  Math.round(dayProgressAtClockTime(hour, minute) * AUTHORITY_TICKS_PER_DAY);

const STAFFABLE_KINDS = new Set<Machine['kind']>(['hand_mill', 'mill', 'press', 'boiler']);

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

/** Pure projection from authoritative enterprise & workshop state to the native framed UI model. */
export function buildEnterpriseUiModel(
  snapshot: EnterpriseClientSnapshot,
  presets: readonly EnterpriseUiShiftPreset[] = defaultEnterpriseShiftPresets(),
): EnterpriseUiModel {
  const { state, works, walletBronze, tick, candidates, statusMessage } = snapshot;
  const activeContracts = state.contracts.filter((c) => c.status !== 'dismissed');
  const staffedMachine = new Map(activeContracts.map((c) => [c.machineId, c.residentName]));

  const machines = works.machines
    .filter((m) => STAFFABLE_KINDS.has(m.kind))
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
      `${titleCase(m.kind)} #${m.id} (${stockSummary(m.input)} -> ${stockSummary(m.output)})`,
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
      shiftWindowLabel: `${formatClockTick(c.shiftStartTick)}-${formatClockTick(c.shiftEndTick)}`,
      status: c.status,
      attendanceLabel: formatAttendance(c.attendance),
      blockerLabel: formatBlocker(c.blocker, `${titleCase(works.machines.find((m) => m.id === c.machineId)?.kind ?? 'machine')} #${c.machineId}`),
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
      const decision = evaluateEnterpriseOffer(state, works, candidate, draft, tick);
      return {
        accepted: decision.accepted,
        reason: decision.reason,
        explanation: decision.explanation,
        minimumWageBronze: decision.minimumWageBronze,
      };
    },
  };
}

/** Client-side enterprise controller: reads authoritative snapshots and dispatches flat JSON commands. */
export class EnterpriseController {
  private requestSeq = 1;
  constructor(
    readonly read: () => EnterpriseClientSnapshot,
    private readonly send: EnterpriseSend,
    private readonly clientTag = 'client',
  ) {}

  private nextRequestId(op: string, spaceId: number): string {
    return `${this.clientTag}:${spaceId}:${op}:${this.requestSeq++}`;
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

/** Convenience host mounting helper for parent game-host integration. */
export function mountEnterpriseWindow(
  controller: EnterpriseController,
  options: {
    readonly onClose: () => void;
    readonly initialTab?: EnterpriseUiTab;
    readonly viewportWidth?: number;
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
  });
  return {
    element,
    refresh() {
      element.updateEnterprise(controller.uiModel());
    },
  };
}
