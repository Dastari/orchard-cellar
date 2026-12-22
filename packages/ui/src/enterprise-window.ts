import { containsPoint } from './geometry.js';
import { uiFixed, type UiStyle } from './kit/layout/box.js';
import { UiElement, type UiElementKey } from './kit/runtime/element.js';
import { uiButton, type UiButtonOptions } from './kit/components/button.js';
import { uiTabFace, uiTabStrip } from './kit/components/collections.js';
import { UI_TAB_HEIGHT, uiHeading, uiTabWidth } from './kit/components/parts.js';
import { uiCurrency, uiCurrencyLabel } from './kit/components/currency.js';
import { uiFrame } from './kit/components/frame.js';
import { uiFlex } from './kit/components/layout.js';
import { uiMeter } from './kit/components/meter.js';
import { uiText } from './kit/components/text.js';
import { uiWindow, uiWindowClose, uiWindowDivider } from './kit/components/window.js';
import type { UiTone } from './kit/tokens.js';

export type EnterpriseUiTab = 'staff' | 'hire' | 'ledger';

export interface EnterpriseUiShiftPreset {
  readonly id: string;
  readonly label: string;
  readonly shiftStartTick: number;
  readonly shiftEndTick: number;
}

export interface EnterpriseUiMachine {
  readonly id: number;
  readonly label: string;
  readonly kind: string;
  readonly inputSummary: string;
  readonly outputSummary: string;
  readonly staffedBy: string | null;
  readonly enabled: boolean;
}

export interface EnterpriseUiContract {
  readonly id: string;
  readonly residentId: string;
  readonly residentName: string;
  readonly roleLabel: string;
  readonly machineId: number;
  readonly machineLabel: string;
  readonly shiftWindowLabel: string;
  readonly status: 'active' | 'paused' | 'dismissed';
  readonly attendanceLabel: string;
  readonly blockerLabel: string | null;
  readonly wageBronze: number;
  readonly reservedBronze: number;
  readonly accruedBronze: number;
  readonly workUnits: number;
  readonly targetWorkUnits: number;
  readonly totalPaidBronze: number;
  readonly totalItemsProduced: number;
}

export interface EnterpriseUiOfferPreview {
  readonly accepted: boolean;
  readonly reason: string;
  readonly explanation: string;
  readonly minimumWageBronze: number;
}

export interface EnterpriseUiCandidate {
  readonly residentId: string;
  readonly name: string;
  readonly roleLabel: string;
  readonly villageDutyLabel: string;
  readonly wageFloorBronze: number;
  readonly craftFit: number;
  readonly alreadyEmployed: boolean;
}

export interface EnterpriseUiReceipt {
  readonly receiptId: string;
  readonly residentName: string;
  readonly workSummary: string;
  readonly stockSummary: string;
  readonly paidBronze: number;
  readonly releasedReserveBronze: number;
  readonly reasonLabel: string;
}

export interface EnterpriseUiActivity {
  readonly tick: number;
  readonly kind: string;
  readonly summary: string;
}

export interface EnterpriseUiOfferDraft {
  readonly residentId: string;
  readonly machineId: number;
  readonly shiftStartTick: number;
  readonly shiftEndTick: number;
  readonly wageBronze: number;
  readonly targetWorkUnits: number;
}

export interface EnterpriseUiModel {
  readonly title?: string;
  readonly spaceId: number;
  readonly revision: number;
  readonly paused: boolean;
  readonly mandateExpired: boolean;
  readonly mandateRemainingLabel: string;
  readonly walletBronze: number;
  readonly operatingBronze: number;
  readonly reservedBronze: number;
  readonly availableBronze: number;
  readonly spentBronze: number;
  readonly totalSpendCapBronze: number;
  readonly machines: readonly EnterpriseUiMachine[];
  readonly contracts: readonly EnterpriseUiContract[];
  readonly candidates: readonly EnterpriseUiCandidate[];
  readonly shiftPresets: readonly EnterpriseUiShiftPreset[];
  readonly receipts: readonly EnterpriseUiReceipt[];
  readonly activity: readonly EnterpriseUiActivity[];
  readonly statusMessage?: string | null;
  readonly statusTone?: 'info' | 'success' | 'warning' | 'danger';
  readonly busy?: boolean;
  readonly busyLabel?: string | null;
  readonly stale?: boolean;
  readonly staleReason?: string | null;
  readonly previewOffer?: (draft: EnterpriseUiOfferDraft) => EnterpriseUiOfferPreview;
}

export interface EnterpriseUiCallbacks {
  readonly onClose: () => void;
  readonly onFund: (amountBronze: number, revision: number) => void;
  readonly onWithdraw: (amountBronze: number, revision: number) => void;
  readonly onSetMandate?: (spendCapBronze: number, durationTicks: number, revision: number) => void;
  readonly onPauseBusiness: (revision: number) => void;
  readonly onResumeBusiness: (revision: number) => void;
  readonly onOfferShift: (draft: EnterpriseUiOfferDraft, revision: number) => void;
  readonly onPauseContract: (contractId: string, revision: number) => void;
  readonly onResumeContract: (contractId: string, revision: number) => void;
  readonly onDismissWorker: (contractId: string, revision: number) => void;
}

export interface UiEnterpriseWindowOptions {
  readonly model: EnterpriseUiModel;
  readonly callbacks: EnterpriseUiCallbacks;
  readonly initialTab?: EnterpriseUiTab;
  readonly viewportWidth?: number;
  readonly viewportHeight?: number;
  readonly layout?: UiStyle;
}

export interface UiEnterpriseWindowElement extends UiElement {
  updateEnterprise(model: EnterpriseUiModel): void;
  setEnterpriseViewport(width: number, height?: number): void;
  setEnterpriseTab(tab: EnterpriseUiTab): void;
  selectEnterpriseMachine(machineId: number): void;
  readonly activeTab: EnterpriseUiTab;
}

const repeated = (event: UiElementKey): boolean => 'repeat' in event && event.repeat === true;
const NARROW_BREAKPOINT = 480;
const MANDATE_RENEWAL_TICKS = 20 * 60 * 60 * 24;
const MAX_SPEND_CAP_BRONZE = 1_000_000;
const SPEND_CAP_STEP_BRONZE = 250;

/** Native framed, touch-friendly workshop business management window using @orchard/ui kit chrome.
 * Projects authoritative enterprise snapshots and dispatches revision-fenced commands only. */
export function uiEnterpriseWindow(options: UiEnterpriseWindowOptions): UiEnterpriseWindowElement {
  let model = options.model;
  let live = true;
  let activeTab: EnterpriseUiTab = options.initialTab ?? 'staff';
  let viewportWidth = options.viewportWidth ?? 640;
  let viewportHeight = options.viewportHeight;
  let confirmingDismissId: string | null = null;

  // Interactive draft state for the Hire tab.
  let selectedMachineId: number = model.machines.find((m) => !m.staffedBy)?.id ?? model.machines[0]?.id ?? 0;
  let selectedPresetId: string = model.shiftPresets.at(-1)?.id ?? model.shiftPresets[0]?.id ?? '';
  let draftWageBronze = 12;
  let draftTargetUnits = 8;

  const revisionKey = () =>
    `${model.spaceId}:${model.revision}:${activeTab}:${confirmingDismissId ?? ''}:${model.stale ? 1 : 0}:${model.busy ? 1 : 0}`;
  const mutationsLocked = () => Boolean(model.stale || model.busy);

  const guarded = (base: UiElement, key: () => string = revisionKey): UiElement => {
    let pressedKey: string | null = null;
    return new UiElement({
      ...base.hooks,
      id: base.id,
      kind: base.kind,
      label: base.label,
      style: base.style,
      props: base.props,
      focusable: base.focusable,
      disabled: base.disabled,
      pointerMode: base.pointerMode,
      children: [...base.children],
      onPointer(event, element) {
        if (event.type === 'down') pressedKey = key();
        if (event.type === 'up' && pressedKey !== key()) {
          pressedKey = null;
          return base.hooks.onPointer?.({ ...event, type: 'cancel' }, element) ?? true;
        }
        const handled = base.hooks.onPointer?.(event, element) ?? false;
        if (handled && event.type === 'down') event.capture();
        if (event.type === 'up' || event.type === 'cancel') pressedKey = null;
        return handled;
      },
      onKey(event, element) {
        if (repeated(event) && (event.key === 'Enter' || event.key === ' ')) return true;
        return base.hooks.onKey?.(event, element) ?? false;
      },
    });
  };

  const isCompact = () => viewportWidth < NARROW_BREAKPOINT;

  const button = (btnOptions: UiButtonOptions) =>
    guarded(
      uiButton({
        size: 'md',
        ...btnOptions,
        layout: { minHeight: uiFixed(isCompact() ? 30 : 26), ...btnOptions.layout },
      }),
    );

  // uiWindow adds 48px horizontal chrome padding (24 left + 24 right); keep body strictly inside viewport.
  const contentWidth = () => Math.max(220, Math.min(480, viewportWidth - 56));

  const bodyHost = uiFlex({ direction: 'column', gap: 8, width: uiFixed(contentWidth()) });
  const footerHost = uiFlex({ direction: 'row', wrap: true, gap: 6, align: 'center', justify: 'center' });

  const close = guarded(
    uiWindowClose({
      id: 'enterprise.close',
      label: 'Close workshop business window',
      onPress: () => {
        if (live) options.callbacks.onClose();
      },
    }),
    () => `close:${model.spaceId}`,
  );

  const win = uiWindow({
    id: 'game.enterprise',
    title: options.model.title ?? 'WORKSHOP BUSINESS',
    frame: 'notice',
    accent: 'hearth',
    closeControl: close,
    layout: { direction: 'column', gap: 8 },
    children: [bodyHost],
    footer: footerHost,
  });
  if (options.layout) win.setStyle(options.layout);

  const scrollHost = win.children[0] ?? null;

  const root = new UiElement({
    ...win.hooks,
    id: win.id,
    kind: win.kind,
    label: win.label,
    style: win.style,
    props: win.props,
    children: [...win.children],
    onPointer(event) {
      return event.type === 'down';
    },
    onKeyCapture(event) {
      if (event.key === 'Escape' && !repeated(event)) {
        if (confirmingDismissId) {
          confirmingDismissId = null;
          rebuild();
          return true;
        }
        options.callbacks.onClose();
        return true;
      }
      return false;
    },
    onDismiss: () => options.callbacks.onClose(),
    onDispose() {
      live = false;
    },
  });

  function applyViewportCaps() {
    const maxWidth = uiFixed(Math.max(268, viewportWidth - 8));
    if (viewportHeight !== undefined) {
      root.setStyle({ maxWidth, maxHeight: uiFixed(Math.max(200, viewportHeight - 8)) });
    } else {
      root.setStyle({ maxWidth });
    }
  }

  function resetScroll() {
    if (scrollHost) {
      scrollHost.scroll.x = 0;
      scrollHost.scroll.y = 0;
    }
  }

  function ensureDraftSelections() {
    if (!model.machines.some((m) => m.id === selectedMachineId)) {
      selectedMachineId = model.machines.find((m) => !m.staffedBy)?.id ?? model.machines[0]?.id ?? 0;
    }
    if (!model.shiftPresets.some((p) => p.id === selectedPresetId)) {
      selectedPresetId = model.shiftPresets.at(-1)?.id ?? model.shiftPresets[0]?.id ?? '';
    }
  }

  function metricChip(id: string, heading: string, bronze: number) {
    return uiFlex({ id, direction: 'column', gap: 2, padding: { left: 4, right: 4, top: 2, bottom: 2 } }, [
      uiText(heading, { role: 'caption' }),
      uiCurrency({ id: `${id}.coin`, bronze }),
    ]);
  }

  function buildTreasuryCard(): UiElement {
    const capRatio = model.totalSpendCapBronze > 0 ? model.spentBronze / model.totalSpendCapBronze : 1;
    const capTone: UiTone = model.mandateExpired ? 'danger' : capRatio >= 0.8 ? 'warning' : 'success';
    const businessStateText = model.paused
      ? 'PAUSED - NEW SHIFTS HALTED'
      : model.mandateExpired
        ? 'MANDATE EXPIRED - RENEW TO RESUME'
        : `ACTIVE - ${model.mandateRemainingLabel}`;

    const locked = mutationsLocked();
    const canFund10 = !locked && model.walletBronze >= 10;
    const canFund25 = !locked && model.walletBronze >= 25;
    const canWithdraw10 = !locked && model.availableBronze >= 10;
    const committedBronze = model.spentBronze + model.reservedBronze;
    const remainingCap = model.totalSpendCapBronze - committedBronze;
    const canRenewMandate = Boolean(options.callbacks.onSetMandate && model.mandateExpired);
    const canRaiseCap = Boolean(
      options.callbacks.onSetMandate &&
        !model.mandateExpired &&
        remainingCap <= 50 &&
        model.totalSpendCapBronze < MAX_SPEND_CAP_BRONZE,
    );

    const mandateButtons: UiElement[] = [];
    if (canRenewMandate) {
      const targetCap = Math.min(
        MAX_SPEND_CAP_BRONZE,
        Math.max(model.totalSpendCapBronze, committedBronze + SPEND_CAP_STEP_BRONZE),
      );
      mandateButtons.push(
        button({
          id: 'enterprise.mandate.renew',
          label: 'Renew Mandate',
          tone: 'primary',
          disabled: locked,
          onPress: () => options.callbacks.onSetMandate?.(targetCap, MANDATE_RENEWAL_TICKS, model.revision),
        }),
      );
    } else if (canRaiseCap) {
      const nextCap = Math.min(MAX_SPEND_CAP_BRONZE, model.totalSpendCapBronze + SPEND_CAP_STEP_BRONZE);
      mandateButtons.push(
        button({
          id: 'enterprise.mandate.cap',
          label: `Cap +${SPEND_CAP_STEP_BRONZE}b`,
          tone: 'neutral',
          disabled: locked,
          onPress: () => options.callbacks.onSetMandate?.(nextCap, MANDATE_RENEWAL_TICKS, model.revision),
        }),
      );
    }

    return uiFrame({
      id: 'enterprise.treasury',
      style: 'thin',
      tone: model.paused || model.mandateExpired ? 'warning' : 'primary',
      padding: 8,
      layout: { direction: 'column', gap: 6, width: 'grow' },
      children: [
        uiFlex({ direction: 'row', wrap: true, gap: 8, align: 'center', justify: 'space_between', width: 'grow' }, [
          uiText(businessStateText, { id: 'enterprise.state.badge', role: 'label', wrap: true }),
          button({
            id: 'enterprise.business.toggle',
            label: model.paused ? 'Resume Business' : 'Pause Business',
            tone: model.paused ? 'success' : 'warning',
            disabled: locked,
            onPress: () =>
              model.paused
                ? options.callbacks.onResumeBusiness(model.revision)
                : options.callbacks.onPauseBusiness(model.revision),
          }),
        ]),
        uiFlex({ direction: 'row', wrap: true, gap: isCompact() ? 8 : 12, align: 'center', width: 'grow' }, [
          metricChip('enterprise.metric.wallet', 'WALLET', model.walletBronze),
          metricChip('enterprise.metric.operating', 'OPERATING', model.operatingBronze),
          metricChip('enterprise.metric.reserved', 'RESERVED', model.reservedBronze),
          metricChip('enterprise.metric.available', 'AVAILABLE', model.availableBronze),
        ]),
        uiFlex({ direction: 'column', gap: 2, width: 'grow' }, [
          uiText(
            `Spend Cap: ${uiCurrencyLabel(model.spentBronze)} / ${uiCurrencyLabel(model.totalSpendCapBronze)}`,
            { id: 'enterprise.cap.label', role: 'caption', wrap: true },
          ),
          uiMeter({
            id: 'enterprise.cap.meter',
            label: 'Spend cap used',
            value: capRatio,
            tone: capTone,
            variant: 'pill',
          }),
        ]),
        uiFlex({ direction: 'row', wrap: true, gap: 6, align: 'center', width: 'grow' }, [
          button({
            id: 'enterprise.fund.10',
            label: 'Fund +10b',
            tone: 'success',
            disabled: !canFund10,
            onPress: () => options.callbacks.onFund(10, model.revision),
          }),
          button({
            id: 'enterprise.fund.25',
            label: 'Fund +25b',
            tone: 'success',
            disabled: !canFund25,
            onPress: () => options.callbacks.onFund(25, model.revision),
          }),
          button({
            id: 'enterprise.withdraw.10',
            label: 'Withdraw 10b',
            tone: 'neutral',
            disabled: !canWithdraw10,
            onPress: () => options.callbacks.onWithdraw(10, model.revision),
          }),
          ...mandateButtons,
        ]),
      ],
    });
  }

  function buildTabStrip(): UiElement {
    const activeCount = model.contracts.filter((c) => c.status !== 'dismissed').length;
    const tabs: readonly { readonly id: EnterpriseUiTab; readonly label: string }[] = [
      { id: 'staff', label: `Staff (${activeCount})` },
      { id: 'hire', label: `Hire (${model.candidates.length})` },
      { id: 'ledger', label: `Ledger (${model.receipts.length})` },
    ];
    return uiTabStrip(
      { height: uiFixed(UI_TAB_HEIGHT) },
      tabs.map((tab) =>
        button({
          id: `enterprise.tab.${tab.id}`,
          label: tab.label,
          face: uiTabFace(() => activeTab === tab.id),
          layout: { width: uiFixed(uiTabWidth({ label: tab.label })), height: uiFixed(UI_TAB_HEIGHT), minWidth: uiFixed(0), padding: 0, shrink: 0 },
          onPress: () => {
            if (activeTab !== tab.id) resetScroll();
            activeTab = tab.id;
            confirmingDismissId = null;
            rebuild();
          },
        }),
      ),
    );
  }

  function buildStaffSection(): UiElement {
    const visible = model.contracts.filter((c) => c.status !== 'dismissed');
    if (!visible.length) {
      return uiFrame({
        id: 'enterprise.staff.empty',
        style: 'parchment',
        padding: 8,
        layout: { direction: 'column', gap: 8, align: 'center', width: 'grow' },
        children: [
          uiText(
            'No residents employed yet. Fund the operating treasury, choose a workshop machine, and offer a shift outside village duty hours.',
            { wrap: true, align: 'center' },
          ),
          button({
            id: 'enterprise.staff.go_hire',
            label: 'Browse Willing Residents',
            tone: 'primary',
            onPress: () => {
              activeTab = 'hire';
              rebuild();
            },
          }),
        ],
      });
    }

    return uiFlex(
      { id: 'enterprise.staff.list', direction: 'column', gap: 8, width: 'grow' },
      visible.map((contract) => {
        const progress = contract.targetWorkUnits > 0 ? contract.workUnits / contract.targetWorkUnits : 0;
        const isConfirming = confirmingDismissId === contract.id;
        const cardTone: UiTone = contract.blockerLabel
          ? 'warning'
          : contract.status === 'paused'
            ? 'neutral'
            : 'success';

        const locked = mutationsLocked();
        const actionRow = isConfirming
          ? uiFlex({ direction: 'row', wrap: true, gap: 8, align: 'center', width: 'grow' }, [
              uiText('Settle earned pay and end contract?', { role: 'caption', wrap: true }),
              button({
                id: `enterprise.contract.${contract.id}.dismiss.confirm`,
                label: 'Confirm Dismiss',
                tone: 'danger',
                disabled: locked,
                onPress: () => {
                  confirmingDismissId = null;
                  options.callbacks.onDismissWorker(contract.id, model.revision);
                },
              }),
              button({
                id: `enterprise.contract.${contract.id}.dismiss.cancel`,
                label: 'Keep',
                tone: 'neutral',
                onPress: () => {
                  confirmingDismissId = null;
                  rebuild();
                },
              }),
            ])
          : uiFlex({ direction: 'row', wrap: true, gap: 8, align: 'center', width: 'grow' }, [
              button({
                id: `enterprise.contract.${contract.id}.toggle`,
                label: contract.status === 'paused' ? 'Resume Shift' : 'Pause Shift',
                tone: contract.status === 'paused' ? 'success' : 'warning',
                disabled: locked,
                onPress: () =>
                  contract.status === 'paused'
                    ? options.callbacks.onResumeContract(contract.id, model.revision)
                    : options.callbacks.onPauseContract(contract.id, model.revision),
              }),
              button({
                id: `enterprise.contract.${contract.id}.dismiss`,
                label: 'Dismiss',
                tone: 'danger',
                disabled: locked,
                onPress: () => {
                  confirmingDismissId = contract.id;
                  rebuild();
                },
              }),
            ]);

        return uiFrame({
          id: `enterprise.contract.${contract.id}`,
          style: 'thin',
          tone: cardTone,
          padding: 8,
          layout: { direction: 'column', gap: 6, width: 'grow' },
          children: [
            uiFlex({ direction: 'row', wrap: true, gap: 6, justify: 'space_between', align: 'center', width: 'grow' }, [
              uiText(`${contract.residentName} (${contract.roleLabel})`, { role: 'label' }),
              uiText(`${contract.shiftWindowLabel} | ${contract.attendanceLabel}`, { role: 'caption' }),
            ]),
            uiText(`Station: ${contract.machineLabel}`, { role: 'caption', wrap: true }),
            ...(contract.blockerLabel
              ? [uiText(`Blocker: ${contract.blockerLabel}`, { id: `enterprise.contract.${contract.id}.blocker`, wrap: true })]
              : []),
            uiFlex({ direction: 'column', gap: 2, width: 'grow' }, [
              uiText(
                `Shift work: ${contract.workUnits}/${contract.targetWorkUnits} | Accrued ${uiCurrencyLabel(contract.accruedBronze)} / ${uiCurrencyLabel(contract.reservedBronze)}`,
                { role: 'caption', wrap: true },
              ),
              uiMeter({
                id: `enterprise.contract.${contract.id}.meter`,
                label: `${contract.residentName} shift progress`,
                value: progress,
                tone: contract.blockerLabel ? 'warning' : 'success',
                variant: 'pill',
              }),
            ]),
            uiText(
              `Lifetime: ${uiCurrencyLabel(contract.totalPaidBronze)} paid | ${contract.totalItemsProduced} goods produced`,
              { role: 'caption', wrap: true },
            ),
            actionRow,
          ],
        });
      }),
    );
  }

  function buildHireSection(): UiElement {
    ensureDraftSelections();
    const activePreset = model.shiftPresets.find((p) => p.id === selectedPresetId) ?? model.shiftPresets[0];

    const machineStrip = uiFlex(
      { direction: 'row', wrap: true, gap: 6, width: 'grow' },
      model.machines.length
        ? model.machines.map((m) =>
            button({
              id: `enterprise.hire.machine.${m.id}`,
              label: `${m.label}${m.staffedBy ? ' (Staffed)' : ''}`,
              tone: m.id === selectedMachineId ? 'warning' : 'muted',
              onPress: () => {
                selectedMachineId = m.id;
                rebuild();
              },
            }),
          )
        : [uiText('Place a hand mill or station in your workshop first.', { wrap: true })],
    );

    const presetStrip = uiFlex(
      { direction: 'row', wrap: true, gap: 6, width: 'grow' },
      model.shiftPresets.map((preset) =>
        button({
          id: `enterprise.hire.preset.${preset.id}`,
          label: preset.label,
          tone: preset.id === selectedPresetId ? 'warning' : 'muted',
          onPress: () => {
            selectedPresetId = preset.id;
            rebuild();
          },
        }),
      ),
    );

    const termsCard = uiFrame({
      id: 'enterprise.hire.terms',
      style: 'thin',
      tone: 'primary',
      padding: 8,
      layout: { direction: 'column', gap: 6, width: 'grow' },
      children: [
        uiHeading('OFFER TERMS', { icon: 'list' }),
        machineStrip,
        presetStrip,
        uiFlex({ direction: 'row', wrap: true, gap: 8, align: 'center', width: 'grow' }, [
          uiText('Wage:', { role: 'caption' }),
          button({
            id: 'enterprise.hire.wage.dec',
            label: '-2b',
            disabled: draftWageBronze <= 2,
            onPress: () => {
              draftWageBronze = Math.max(2, draftWageBronze - 2);
              rebuild();
            },
          }),
          uiCurrency({ id: 'enterprise.hire.wage.value', bronze: draftWageBronze }),
          button({
            id: 'enterprise.hire.wage.inc',
            label: '+2b',
            onPress: () => {
              draftWageBronze = Math.min(200, draftWageBronze + 2);
              rebuild();
            },
          }),
          uiText(`Work: ${draftTargetUnits}`, { id: 'enterprise.hire.target.value', role: 'caption' }),
          button({
            id: 'enterprise.hire.target.dec',
            label: '-4',
            disabled: draftTargetUnits <= 4,
            onPress: () => {
              draftTargetUnits = Math.max(4, draftTargetUnits - 4);
              rebuild();
            },
          }),
          button({
            id: 'enterprise.hire.target.inc',
            label: '+4',
            disabled: draftTargetUnits >= 32,
            onPress: () => {
              draftTargetUnits = Math.min(32, draftTargetUnits + 4);
              rebuild();
            },
          }),
        ]),
      ],
    });

    const candidateCards = model.candidates.map((cand) => {
      const draft: EnterpriseUiOfferDraft | null =
        selectedMachineId > 0 && activePreset
          ? {
              residentId: cand.residentId,
              machineId: selectedMachineId,
              shiftStartTick: activePreset.shiftStartTick,
              shiftEndTick: activePreset.shiftEndTick,
              wageBronze: draftWageBronze,
              targetWorkUnits: draftTargetUnits,
            }
          : null;
      const preview = draft && model.previewOffer ? model.previewOffer(draft) : null;
      const willing = preview ? preview.accepted : !cand.alreadyEmployed;

      const locked = mutationsLocked();
      return uiFrame({
        id: `enterprise.candidate.${cand.residentId}`,
        style: 'thin',
        tone: willing ? 'success' : 'neutral',
        padding: 8,
        layout: { direction: 'column', gap: 4, width: 'grow' },
        children: [
          uiFlex({ direction: 'row', wrap: true, gap: 6, justify: 'space_between', align: 'center', width: 'grow' }, [
            uiText(`${cand.name} (${cand.roleLabel})`, { role: 'label' }),
            uiText(`Duty ${cand.villageDutyLabel} | Floor ${uiCurrencyLabel(cand.wageFloorBronze)}`, { role: 'caption' }),
          ]),
          uiText(
            preview ? preview.explanation : cand.alreadyEmployed ? 'Already contracted.' : `Craft fit ${cand.craftFit}%`,
            { id: `enterprise.candidate.${cand.residentId}.preview`, wrap: true },
          ),
          uiFlex({ direction: 'row', gap: 6, align: 'center', width: 'grow' }, [
            button({
              id: `enterprise.candidate.${cand.residentId}.offer`,
              label: willing ? `Offer ${uiCurrencyLabel(draftWageBronze)}` : 'Send Offer Anyway',
              tone: willing ? 'success' : 'neutral',
              disabled: locked || !draft,
              onPress: () => {
                if (draft) options.callbacks.onOfferShift(draft, model.revision);
              },
            }),
          ]),
        ],
      });
    });

    return uiFlex(
      { id: 'enterprise.hire.section', direction: 'column', gap: 8, width: 'grow' },
      [termsCard, ...candidateCards],
    );
  }

  function buildLedgerSection(): UiElement {
    const receiptNodes = model.receipts.length
      ? [...model.receipts].reverse().slice(0, 8).map((rcpt) =>
          uiFrame({
            id: `enterprise.receipt.${rcpt.receiptId}`,
            style: 'thin',
            tone: 'primary',
            padding: 6,
            layout: { direction: 'column', gap: 2, width: 'grow' },
            children: [
              uiFlex({ direction: 'row', wrap: true, gap: 6, justify: 'space_between', align: 'center', width: 'grow' }, [
                uiText(`${rcpt.residentName} - ${rcpt.reasonLabel}`, { role: 'label' }),
                uiCurrency({ bronze: rcpt.paidBronze }),
              ]),
              uiText(`${rcpt.workSummary} | ${rcpt.stockSummary}`, { role: 'caption', wrap: true }),
              ...(rcpt.releasedReserveBronze > 0
                ? [uiText(`Unused reserve returned: ${uiCurrencyLabel(rcpt.releasedReserveBronze)}`, { role: 'caption' })]
                : []),
            ],
          }),
        )
      : [uiText('No settled wage receipts yet.', { role: 'caption', wrap: true })];

    const activityNodes = [...model.activity]
      .reverse()
      .slice(0, 6)
      .map((entry, idx) =>
        uiText(`- ${entry.summary}`, { id: `enterprise.activity.${idx}`, role: 'caption', wrap: true }),
      );

    return uiFlex({ id: 'enterprise.ledger.section', direction: 'column', gap: 8, width: 'grow' }, [
      uiHeading('SETTLEMENT RECEIPTS', { icon: 'list' }),
      ...receiptNodes,
      uiWindowDivider(),
      uiHeading('RECENT DECISIONS & EVENTS', { icon: 'clock' }),
      ...(activityNodes.length ? activityNodes : [uiText('No activity recorded yet.', { role: 'caption' })]),
    ]);
  }

  function rebuild() {
    applyViewportCaps();
    bodyHost.setStyle({ width: uiFixed(contentWidth()) });
    const section =
      activeTab === 'staff'
        ? buildStaffSection()
        : activeTab === 'hire'
          ? buildHireSection()
          : buildLedgerSection();

    const staleBanner = model.stale
      ? [
          uiFrame({
            id: 'enterprise.stale.banner',
            style: 'thin',
            tone: 'warning',
            padding: 6,
            layout: { width: 'grow' },
            children: [
              uiText(model.staleReason ?? 'Connection refreshed - waiting for latest workshop business state...', {
                id: 'enterprise.stale.text',
                wrap: true,
              }),
            ],
          }),
        ]
      : [];

    const notice = model.statusMessage
      ? [
          uiFrame({
            id: 'enterprise.notice',
            style: 'thin',
            tone: model.statusTone ?? 'info',
            padding: 6,
            layout: { width: 'grow' },
            children: [uiText(model.statusMessage, { id: 'enterprise.notice.text', wrap: true })],
          }),
        ]
      : [];

    bodyHost.replaceChildren([buildTreasuryCard(), buildTabStrip(), ...staleBanner, ...notice, section]);
    const footerText = model.stale
      ? 'Stale snapshot - controls paused until server syncs'
      : model.busy
        ? (model.busyLabel ?? 'Sending command...')
        : `Rev #${model.revision} - Escrow protects personal wallet`;
    footerHost.replaceChildren([uiText(footerText, { id: 'enterprise.footer.status', role: 'caption', wrap: true })]);
    root.invalidateRoot?.(true);
  }

  rebuild();

  const element = Object.assign(root, {
    updateEnterprise(next: EnterpriseUiModel) {
      const spaceChanged = next.spaceId !== model.spaceId;
      model = next;
      if (
        spaceChanged ||
        model.stale ||
        (confirmingDismissId && !model.contracts.some((c) => c.id === confirmingDismissId && c.status !== 'dismissed'))
      ) {
        confirmingDismissId = null;
      }
      if (spaceChanged) {
        selectedMachineId = model.machines.find((m) => !m.staffedBy)?.id ?? model.machines[0]?.id ?? 0;
        resetScroll();
      }
      rebuild();
    },
    setEnterpriseViewport(width: number, height?: number) {
      const widthSame = Math.abs(width - viewportWidth) < 1;
      const heightSame =
        height === undefined
          ? viewportHeight === undefined
          : viewportHeight !== undefined && Math.abs(height - viewportHeight) < 1;
      if (widthSame && heightSame) return;
      viewportWidth = width;
      viewportHeight = height;
      rebuild();
    },
    setEnterpriseTab(tab: EnterpriseUiTab) {
      if (activeTab === tab) return;
      activeTab = tab;
      confirmingDismissId = null;
      resetScroll();
      rebuild();
    },
    selectEnterpriseMachine(machineId: number) {
      if (!model.machines.some((m) => m.id === machineId)) return;
      if (selectedMachineId === machineId) return;
      selectedMachineId = machineId;
      rebuild();
    },
  }) as UiEnterpriseWindowElement;
  Object.defineProperty(element, 'activeTab', { get: () => activeTab, enumerable: true });
  return element;
}

/** Hit-test helper verifying touch ergonomics in tests (non-overlapping >= minHeight controls). */
export function enterpriseControlHitBounds(root: UiElement): readonly {
  readonly id: string;
  readonly width: number;
  readonly height: number;
  readonly x: number;
  readonly y: number;
}[] {
  const results: { id: string; width: number; height: number; x: number; y: number }[] = [];
  const visit = (el: UiElement) => {
    if (el.kind === 'button' && !el.disabled && el.rect.width > 0 && el.rect.height > 0) {
      results.push({
        id: el.id ?? el.label ?? 'button',
        x: el.rect.x,
        y: el.rect.y,
        width: el.rect.width,
        height: el.rect.height,
      });
    }
    for (const child of el.children) visit(child);
  };
  visit(root);
  return results;
}

export function pointInsideControl(
  bounds: { readonly x: number; readonly y: number; readonly width: number; readonly height: number },
  x: number,
  y: number,
): boolean {
  return containsPoint(bounds, { x, y });
}

/** Centred modal backdrop wrapping `uiEnterpriseWindow` for standalone canvas or overlay hosting.
 * Clicking outside the wood frame or pressing Escape dismisses cleanly. */
export function uiEnterpriseModalHost(
  windowElement: UiEnterpriseWindowElement,
  onClose: () => void,
): UiElement {
  return new UiElement({
    id: 'game.enterprise.modal',
    kind: 'modal',
    label: 'Workshop Business dialog',
    style: {
      display: 'flex',
      justify: 'center',
      align: 'center',
      width: 'grow',
      height: 'grow',
      zLayer: 'modal',
    },
    props: { singlePointer: true, touchScroll: true },
    children: [windowElement],
    paint(element, { context }) {
      const r = element.rect;
      context.save();
      context.globalAlpha = 0.42;
      context.fillStyle = '#18100c';
      context.fillRect(r.x, r.y, r.width, r.height);
      context.restore();
    },
    onPointer(event) {
      if (event.type === 'down' && !containsPoint(windowElement.rect, event.point)) {
        onClose();
        return true;
      }
      return event.type === 'down';
    },
    onKeyCapture(event) {
      if (event.key === 'Escape' && !repeated(event)) {
        const handledByWindow = windowElement.hooks.onKeyCapture?.(event, windowElement) ?? false;
        if (!handledByWindow) onClose();
        return true;
      }
      return false;
    },
  });
}
