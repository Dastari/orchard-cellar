import { containsPoint } from './geometry.js';
import { uiFixed, type UiStyle } from './kit/layout/box.js';
import { UiElement, type UiElementKey } from './kit/runtime/element.js';
import { uiButton, type UiButtonOptions } from './kit/components/button.js';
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
  readonly previewOffer?: (draft: EnterpriseUiOfferDraft) => EnterpriseUiOfferPreview;
}

export interface EnterpriseUiCallbacks {
  readonly onClose: () => void;
  readonly onFund: (amountBronze: number, revision: number) => void;
  readonly onWithdraw: (amountBronze: number, revision: number) => void;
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
  readonly layout?: UiStyle;
}

export interface UiEnterpriseWindowElement extends UiElement {
  updateEnterprise(model: EnterpriseUiModel): void;
  setEnterpriseViewport(width: number): void;
  setEnterpriseTab(tab: EnterpriseUiTab): void;
  readonly activeTab: EnterpriseUiTab;
}

const repeated = (event: UiElementKey): boolean => 'repeat' in event && event.repeat === true;
const NARROW_BREAKPOINT = 480;

/** Native framed, touch-friendly workshop business management window using @orchard/ui kit chrome.
 * Projects authoritative enterprise snapshots and dispatches revision-fenced commands only. */
export function uiEnterpriseWindow(options: UiEnterpriseWindowOptions): UiEnterpriseWindowElement {
  let model = options.model;
  let live = true;
  let activeTab: EnterpriseUiTab = options.initialTab ?? 'staff';
  let viewportWidth = options.viewportWidth ?? 640;
  let confirmingDismissId: string | null = null;

  // Interactive draft state for the Hire tab.
  let selectedMachineId: number = model.machines.find((m) => !m.staffedBy)?.id ?? model.machines[0]?.id ?? 0;
  let selectedPresetId: string = model.shiftPresets.at(-1)?.id ?? model.shiftPresets[0]?.id ?? '';
  let draftWageBronze = 12;
  let draftTargetUnits = 8;

  const revisionKey = () => `${model.spaceId}:${model.revision}:${activeTab}:${confirmingDismissId ?? ''}`;

  const guarded = (base: UiElement, key: () => string = revisionKey): UiElement => {
    let pressedKey: string | null = null;
    return new UiElement({
      ...base.hooks,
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

  const button = (btnOptions: UiButtonOptions) =>
    guarded(
      uiButton({
        size: 'md',
        ...btnOptions,
        layout: { minHeight: uiFixed(26), ...btnOptions.layout },
      }),
    );

  const isCompact = () => viewportWidth < NARROW_BREAKPOINT;
  // uiWindow adds 48px horizontal chrome padding (24 left + 24 right); keep body strictly inside viewport.
  const contentWidth = () => Math.max(240, Math.min(480, viewportWidth - 64));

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
    frame: 'wood',
    accent: 'hearth',
    closeControl: close,
    layout: { direction: 'column', gap: 8 },
    children: [bodyHost],
    footer: footerHost,
  });
  if (options.layout) win.setStyle(options.layout);

  const root = new UiElement({
    ...win.hooks,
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

    const canFund10 = model.walletBronze >= 10;
    const canFund25 = model.walletBronze >= 25;
    const canWithdraw10 = model.availableBronze >= 10;

    return uiFrame({
      id: 'enterprise.treasury',
      style: 'thin',
      tone: model.paused ? 'warning' : 'primary',
      padding: 8,
      layout: { direction: 'column', gap: 6, width: 'grow' },
      children: [
        uiFlex({ direction: 'row', wrap: true, gap: 8, align: 'center', justify: 'space_between', width: 'grow' }, [
          uiText(businessStateText, { id: 'enterprise.state.badge', role: 'label' }),
          button({
            id: 'enterprise.business.toggle',
            label: model.paused ? 'Resume Business' : 'Pause Business',
            tone: model.paused ? 'success' : 'warning',
            onPress: () =>
              model.paused
                ? options.callbacks.onResumeBusiness(model.revision)
                : options.callbacks.onPauseBusiness(model.revision),
          }),
        ]),
        uiFlex({ direction: 'row', wrap: true, gap: 12, align: 'center', width: 'grow' }, [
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
    return uiFlex(
      { id: 'enterprise.tabs', direction: 'row', wrap: isCompact(), gap: 6, width: 'grow' },
      tabs.map((tab) =>
        button({
          id: `enterprise.tab.${tab.id}`,
          label: tab.label,
          tone: activeTab === tab.id ? 'primary' : 'neutral',
          layout: { grow: 1, minWidth: uiFixed(84) },
          onPress: () => {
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

        const actionRow = isConfirming
          ? uiFlex({ direction: 'row', wrap: true, gap: 8, align: 'center', width: 'grow' }, [
              uiText('Settle earned pay and end contract?', { role: 'caption', wrap: true }),
              button({
                id: `enterprise.contract.${contract.id}.dismiss.confirm`,
                label: 'Confirm Dismiss',
                tone: 'danger',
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
                onPress: () =>
                  contract.status === 'paused'
                    ? options.callbacks.onResumeContract(contract.id, model.revision)
                    : options.callbacks.onPauseContract(contract.id, model.revision),
              }),
              button({
                id: `enterprise.contract.${contract.id}.dismiss`,
                label: 'Dismiss',
                tone: 'danger',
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
              tone: m.id === selectedMachineId ? 'primary' : 'neutral',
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
          tone: preset.id === selectedPresetId ? 'primary' : 'neutral',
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
        uiText('OFFER TERMS', { role: 'label' }),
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
              disabled: !draft,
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
      uiText('SETTLEMENT RECEIPTS', { role: 'label' }),
      ...receiptNodes,
      uiWindowDivider(),
      uiText('RECENT DECISIONS & EVENTS', { role: 'label' }),
      ...(activityNodes.length ? activityNodes : [uiText('No activity recorded yet.', { role: 'caption' })]),
    ]);
  }

  function rebuild() {
    bodyHost.setStyle({ width: uiFixed(contentWidth()) });
    const section =
      activeTab === 'staff'
        ? buildStaffSection()
        : activeTab === 'hire'
          ? buildHireSection()
          : buildLedgerSection();

    const notice = model.statusMessage
      ? [
          uiFrame({
            id: 'enterprise.notice',
            style: 'thin',
            tone: 'info',
            padding: 6,
            layout: { width: 'grow' },
            children: [uiText(model.statusMessage, { wrap: true })],
          }),
        ]
      : [];

    bodyHost.replaceChildren([buildTreasuryCard(), buildTabStrip(), ...notice, section]);
    footerHost.replaceChildren([
      uiText(`Rev #${model.revision} - Escrow protects personal wallet`, { role: 'caption' }),
    ]);
    root.invalidateRoot?.(true);
  }

  rebuild();

  const element = Object.assign(root, {
    updateEnterprise(next: EnterpriseUiModel) {
      model = next;
      if (confirmingDismissId && !model.contracts.some((c) => c.id === confirmingDismissId && c.status !== 'dismissed')) {
        confirmingDismissId = null;
      }
      rebuild();
    },
    setEnterpriseViewport(width: number) {
      if (Math.abs(width - viewportWidth) < 1) return;
      viewportWidth = width;
      rebuild();
    },
    setEnterpriseTab(tab: EnterpriseUiTab) {
      if (activeTab === tab) return;
      activeTab = tab;
      confirmingDismissId = null;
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
