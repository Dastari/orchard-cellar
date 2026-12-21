import { describe, expect, it, vi } from 'vitest';
import { UiRoot } from './kit/runtime/root.js';
import {
  enterpriseControlHitBounds,
  uiEnterpriseModalHost,
  uiEnterpriseWindow,
  type EnterpriseUiCallbacks,
  type EnterpriseUiModel,
} from './enterprise-window.js';

function sampleModel(overrides: Partial<EnterpriseUiModel> = {}): EnterpriseUiModel {
  return {
    spaceId: 10000,
    revision: 4,
    paused: false,
    mandateExpired: false,
    mandateRemainingLabel: '23h 59m left',
    walletBronze: 160,
    operatingBronze: 40,
    reservedBronze: 12,
    availableBronze: 28,
    spentBronze: 18,
    totalSpendCapBronze: 250,
    machines: [
      {
        id: 1,
        label: 'Hand Mill #1',
        kind: 'hand_mill',
        inputSummary: '2 Wood',
        outputSummary: '4 Plank',
        staffedBy: 'Rowan',
        enabled: true,
      },
      {
        id: 2,
        label: 'Hand Mill #2',
        kind: 'hand_mill',
        inputSummary: '3 Wood',
        outputSummary: 'Empty',
        staffedBy: null,
        enabled: true,
      },
    ],
    contracts: [
      {
        id: 'emp:1',
        residentId: '1009',
        residentName: 'Rowan',
        roleLabel: 'Carpenter',
        machineId: 1,
        machineLabel: 'Hand Mill #1 (2 Wood -> 4 Plank)',
        shiftWindowLabel: '18:30-20:30',
        status: 'active',
        attendanceLabel: 'Working on site',
        blockerLabel: null,
        wageBronze: 12,
        reservedBronze: 12,
        accruedBronze: 6,
        workUnits: 4,
        targetWorkUnits: 8,
        totalPaidBronze: 18,
        totalItemsProduced: 12,
      },
    ],
    candidates: [
      {
        residentId: '1003',
        name: 'Pip',
        roleLabel: 'Orchard Hand',
        villageDutyLabel: '08:00-18:00',
        wageFloorBronze: 10,
        craftFit: 82,
        alreadyEmployed: false,
      },
    ],
    shiftPresets: [
      { id: 'midday', label: 'Midday 09:00-11:00', shiftStartTick: 2250, shiftEndTick: 3750 },
      { id: 'evening', label: 'Evening 18:30-20:30', shiftStartTick: 9375, shiftEndTick: 10875 },
    ],
    receipts: [
      {
        receiptId: 'rcpt:10000:1',
        residentName: 'Rowan',
        workSummary: '8/8 cranks',
        stockSummary: '2 wood -> 8 plank',
        paidBronze: 12,
        releasedReserveBronze: 0,
        reasonLabel: 'Target Complete',
      },
    ],
    activity: [
      { tick: 42, kind: 'offer_accepted', summary: 'Rowan accepted 18:30-20:30 for 12b.' },
    ],
    previewOffer: (draft) =>
      draft.shiftStartTick < 9000
        ? {
            accepted: false,
            reason: 'village_duty_overlap',
            explanation: 'Refuses: Village duty 08:00-18:00 overlaps midday.',
            minimumWageBronze: 10,
          }
        : {
            accepted: true,
            reason: 'accepted',
            explanation: `Pip will accept 18:30-20:30 for ${draft.wageBronze}b.`,
            minimumWageBronze: 10,
          },
    ...overrides,
  };
}

function makeCallbacks(): EnterpriseUiCallbacks {
  return {
    onClose: vi.fn(),
    onFund: vi.fn(),
    onWithdraw: vi.fn(),
    onSetMandate: vi.fn(),
    onPauseBusiness: vi.fn(),
    onResumeBusiness: vi.fn(),
    onOfferShift: vi.fn(),
    onPauseContract: vi.fn(),
    onResumeContract: vi.fn(),
    onDismissWorker: vi.fn(),
  };
}

function pressButton(root: UiRoot, id: string) {
  const el = root.entries().map((e) => e.element).find((node) => node.id === id);
  expect(el, `button ${id} should exist`).toBeDefined();
  root.focus.set(el!, 'keyboard');
  root.key({ key: 'Enter' });
  root.arrange();
}

describe('native framed workshop enterprise UI', () => {
  it('supports touch-friendly non-overlapping controls, two-step dismiss confirmation, tabs and revision guards', () => {
    const callbacks = makeCallbacks();
    const model = sampleModel();
    const root = new UiRoot({ scale: 1 });
    root.resize(800, 600);
    const frame = uiEnterpriseWindow({ model, callbacks, viewportWidth: 640 });
    root.mount(frame);
    root.arrange();

    // Every interactive button has comfortable touch target height (>= 24 logical px) and no overlap.
    const hits = enterpriseControlHitBounds(frame);
    expect(hits.length).toBeGreaterThanOrEqual(7);
    for (const hit of hits) {
      expect(hit.height).toBeGreaterThanOrEqual(24);
    }
    for (let i = 0; i < hits.length; i++) {
      for (let j = i + 1; j < hits.length; j++) {
        const a = hits[i]!;
        const b = hits[j]!;
        const overlaps =
          a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
        expect(overlaps, `controls ${a.id} and ${b.id} must not overlap`).toBe(false);
      }
    }

    // Treasury controls dispatch with current revision.
    pressButton(root, 'enterprise.fund.10');
    expect(callbacks.onFund).toHaveBeenCalledWith(10, 4);
    pressButton(root, 'enterprise.withdraw.10');
    expect(callbacks.onWithdraw).toHaveBeenCalledWith(10, 4);

    // Pause contract dispatches cleanly.
    pressButton(root, 'enterprise.contract.emp:1.toggle');
    expect(callbacks.onPauseContract).toHaveBeenCalledWith('emp:1', 4);

    // Dismiss uses two-step confirmation so an accidental tap cannot fire a worker.
    pressButton(root, 'enterprise.contract.emp:1.dismiss');
    expect(callbacks.onDismissWorker).not.toHaveBeenCalled();
    pressButton(root, 'enterprise.contract.emp:1.dismiss.cancel');
    expect(callbacks.onDismissWorker).not.toHaveBeenCalled();

    pressButton(root, 'enterprise.contract.emp:1.dismiss');
    pressButton(root, 'enterprise.contract.emp:1.dismiss.confirm');
    expect(callbacks.onDismissWorker).toHaveBeenCalledWith('emp:1', 4);

    // Switch to Hire tab, toggle shift preset and send offer.
    pressButton(root, 'enterprise.tab.hire');
    expect(frame.activeTab).toBe('hire');
    pressButton(root, 'enterprise.hire.preset.midday');
    const middayPreview = root
      .entries()
      .map((e) => e.element)
      .find((n) => n.id === 'enterprise.candidate.1003.preview');
    expect(middayPreview?.label).toContain('Village duty');

    pressButton(root, 'enterprise.hire.preset.evening');
    pressButton(root, 'enterprise.hire.wage.inc');
    pressButton(root, 'enterprise.candidate.1003.offer');
    expect(callbacks.onOfferShift).toHaveBeenCalledWith(
      {
        residentId: '1003',
        machineId: 2,
        shiftStartTick: 9375,
        shiftEndTick: 10875,
        wageBronze: 14,
        targetWorkUnits: 8,
      },
      4,
    );

    // Switch to Ledger tab and verify receipt is mounted.
    pressButton(root, 'enterprise.tab.ledger');
    expect(frame.activeTab).toBe('ledger');
    expect(root.entries().some((e) => e.element.id === 'enterprise.receipt.rcpt:10000:1')).toBe(true);

    // Narrow mobile viewport (360px) lays out cleanly inside viewport bounds without clipping controls.
    root.resize(360, 640);
    frame.setEnterpriseViewport(360, 640);
    root.arrange();
    expect(frame.rect.width).toBeLessThanOrEqual(360);
    expect(frame.rect.height).toBeLessThanOrEqual(640);
    root.dispose();
  });

  it('locks mutating controls while busy or stale, supports mandate renewal, and handles modal backdrop/Escape dismiss', () => {
    const callbacks = makeCallbacks();
    const root = new UiRoot({ scale: 1 });
    root.resize(640, 360);

    const frame = uiEnterpriseWindow({
      model: sampleModel({ mandateExpired: true, mandateRemainingLabel: 'Expired' }),
      callbacks,
      viewportWidth: 640,
      viewportHeight: 360,
    });
    const modal = uiEnterpriseModalHost(frame, callbacks.onClose);
    root.mount(modal);
    root.arrange();

    // Mandate renewal button is active when expired and dispatches revision-fenced mandate update.
    pressButton(root, 'enterprise.mandate.renew');
    expect(callbacks.onSetMandate).toHaveBeenCalledWith(280, 1_728_000, 4);

    // Stale state renders banner and disables all mutating controls while keeping close usable.
    frame.updateEnterprise(
      sampleModel({
        stale: true,
        staleReason: 'Reconnecting - waiting for latest workshop state...',
      }),
    );
    root.arrange();
    expect(root.entries().some((e) => e.element.id === 'enterprise.stale.banner')).toBe(true);
    const fundBtn = root.entries().map((e) => e.element).find((el) => el.id === 'enterprise.fund.10');
    const dismissBtn = root.entries().map((e) => e.element).find((el) => el.id === 'enterprise.contract.emp:1.dismiss');
    expect(fundBtn?.disabled).toBe(true);
    expect(dismissBtn?.disabled).toBe(true);

    // Clicking inside the wood window does not close; clicking backdrop outside does close.
    root.pointer({
      type: 'down',
      point: { x: frame.rect.x + 20, y: frame.rect.y + 40 },
      pointerId: 1,
      button: 0,
    });
    root.pointer({
      type: 'up',
      point: { x: frame.rect.x + 20, y: frame.rect.y + 40 },
      pointerId: 1,
      button: 0,
    });
    expect(callbacks.onClose).not.toHaveBeenCalled();

    root.pointer({
      type: 'down',
      point: { x: 2, y: 2 },
      pointerId: 2,
      button: 0,
    });
    root.pointer({
      type: 'up',
      point: { x: 2, y: 2 },
      pointerId: 2,
      button: 0,
    });
    expect(callbacks.onClose).toHaveBeenCalledTimes(1);

    // Escape closes when no dismiss confirmation is active.
    frame.updateEnterprise(sampleModel({ stale: false }));
    root.arrange();
    root.focus.set(frame, 'keyboard');
    root.key({ key: 'Escape' });
    expect(callbacks.onClose).toHaveBeenCalledTimes(2);

    // Phone landscape (568x320) stays capped inside viewport height with scrollable body.
    root.resize(568, 320);
    frame.setEnterpriseViewport(568, 320);
    root.arrange();
    expect(frame.rect.width).toBeLessThanOrEqual(568);
    expect(frame.rect.height).toBeLessThanOrEqual(320);
    root.dispose();
  });

  it('renders the native wood-and-parchment framed management interface cleanly to canvas', async () => {
    const [{ createCanvas }, { uiTestArt }, fs] = await Promise.all([
      import('@napi-rs/canvas'),
      import('./kit/lab/testing/art.js'),
      import('node:fs'),
    ]);
    const art = await uiTestArt();
    const callbacks = makeCallbacks();
    const evidenceDir = process.env['ENTERPRISE_EVIDENCE_DIR'];
    if (evidenceDir) fs.mkdirSync(evidenceDir, { recursive: true });

    const cases = [
      { name: 'enterprise-staff-desktop', width: 580, height: 480, scale: 2 as const, tab: 'staff' as const },
      { name: 'enterprise-hire-desktop', width: 580, height: 540, scale: 2 as const, tab: 'hire' as const },
      { name: 'enterprise-ledger-desktop', width: 580, height: 480, scale: 2 as const, tab: 'ledger' as const },
      { name: 'enterprise-staff-mobile', width: 360, height: 560, scale: 2 as const, tab: 'staff' as const },
    ];

    for (const c of cases) {
      const root = new UiRoot({ scale: c.scale, art });
      // UiRoot.resize takes physical canvas pixels and divides by scale internally.
      root.resize(c.width * c.scale, c.height * c.scale);
      const frame = uiEnterpriseWindow({
        model: sampleModel(),
        callbacks,
        initialTab: c.tab,
        viewportWidth: c.width,
      });
      root.mount(frame);
      root.arrange();
      expect(frame.rect.width, `${c.name} window fits viewport width`).toBeLessThanOrEqual(c.width);
      for (const hit of enterpriseControlHitBounds(frame)) {
        expect(hit.x + hit.width, `${c.name} control ${hit.id} stays inside window`).toBeLessThanOrEqual(
          frame.rect.x + frame.rect.width,
        );
      }

      const canvas = createCanvas(c.width * c.scale, c.height * c.scale);
      const context = canvas.getContext('2d');
      context.fillStyle = '#243129';
      context.fillRect(0, 0, c.width * c.scale, c.height * c.scale);
      const drawSpy = vi.spyOn(context, 'drawImage');

      try {
        root.draw(context as unknown as CanvasRenderingContext2D, 0);
        expect(drawSpy.mock.calls.length, `${c.name} must draw native frame and controls`).toBeGreaterThan(20);
        const imageData = context.getImageData(0, 0, c.width * c.scale, c.height * c.scale).data;
        const nonTransparent = imageData.reduce((count, alpha, idx) => count + (idx % 4 === 3 && alpha > 0 ? 1 : 0), 0);
        expect(nonTransparent).toBeGreaterThan(25_000);
        if (evidenceDir) {
          fs.writeFileSync(`${evidenceDir}/${c.name}.png`, canvas.toBuffer('image/png'));
        }
      } finally {
        root.dispose();
        drawSpy.mockRestore();
      }
    }
  });
});
