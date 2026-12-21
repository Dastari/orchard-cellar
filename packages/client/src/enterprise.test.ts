import { describe, expect, it, vi } from 'vitest';
import { command as workshopCommand, createWorks, type Site, type Works } from '@orchard/sim/automation';
import type { ContainerSnapshot } from '@orchard/sim/item-containers';
import { AUTHORITY_TICKS_PER_DAY, dayProgressAtClockTime } from '@orchard/sim/time';
import { UiRoot } from '@orchard/ui/game';
import {
  applyEnterpriseCommand,
  createEnterprise,
  parseEnterpriseCommand,
  stepEnterprise,
  type EnterpriseCandidate,
} from '../../sim/src/living/enterprise.js';
import { initialWellbeing } from '../../sim/src/living/needs.js';
import {
  EnterpriseController,
  EnterpriseOverlayHost,
  enterpriseMachineStaffSummary,
  enterpriseTriggerSummary,
  mountEnterpriseWindow,
  parseEnterpriseSnapshotJson,
  previewEnterpriseOffer,
  type EnterpriseClientCandidate,
} from './enterprise.js';

const atHour = (hour: number, minute = 0) =>
  Math.round(dayProgressAtClockTime(hour, minute) * AUTHORITY_TICKS_PER_DAY);

function press(root: UiRoot, id: string) {
  const target = root.entries().map((e) => e.element).find((el) => el.id === id);
  expect(target, `expected control ${id}`).toBeDefined();
  root.focus.set(target!, 'keyboard');
  root.key({ key: 'Enter' });
  root.arrange();
}

describe('client workshop enterprise controller and native UI round-trip', () => {
  it('drives funding, refusal preview, hiring, real plank production, pause settlement and dismissal from the native UI', () => {
    const owner = 'player-1';
    const spaceId = 10000;
    const claim = { type: 'plot' as const, owner, id: String(spaceId) };
    const site: Site = {
      actor: owner,
      automated: true,
      loaded: (id) => id === spaceId,
      claim: (t) => (t.spaceId === spaceId ? claim : null),
      terrain: () => 'floor',
      reachable: (t) => t.spaceId === spaceId,
    };

    const bag: ContainerSnapshot = {
      id: 'carried',
      capacity: 4,
      slots: [{ itemKind: 'wood', quantity: 10 }, null, null, null],
    };
    let works: Works = createWorks(owner);
    const placed = workshopCommand(works, works.revision, site, bag, {
      op: 'place',
      plan: { spaceId, kind: 'hand_mill', tileX: 3, tileY: 3, direction: 'east' },
    });
    if (!placed.ok) throw new Error(placed.error);
    const stocked = workshopCommand(placed.works, placed.works.revision, site, placed.inventory, {
      op: 'deposit',
      id: 1,
      stack: { kind: 'wood', count: 3 },
    });
    if (!stocked.ok) throw new Error(stocked.error);
    works = stocked.works;

    const rowan: EnterpriseCandidate = {
      residentId: '1009',
      definitionId: 'npc:willow_carpenter',
      name: 'Rowan',
      role: 'carpenter',
      householdId: 'npc:willow_carpenter',
      villageDuty: { startTick: atHour(8), endTick: atHour(18) },
      wageFloorBronze: 10,
      craftFit: 88,
      commuteTicks: 10,
      routeReachable: true,
      alreadyEmployedElsewhere: false,
      wellbeing: initialWellbeing(),
      seed: 1009,
    };

    let state = createEnterprise(owner, spaceId, { tick: 10 });
    let walletBronze = 100;
    let residentBronze = 0;
    let tick = 10;
    let lastNotice: string | null = null;
    const sent: string[] = [];

    const onClose = vi.fn();
    let refreshMounted: (() => void) | null = null;

    const controller = new EnterpriseController(
      () => ({
        state,
        works,
        walletBronze,
        tick,
        candidates: [rowan],
        statusMessage: lastNotice,
      }),
      (json) => {
        sent.push(json);
        const cmd = parseEnterpriseCommand(json);
        const res = applyEnterpriseCommand(state, cmd, {
          actor: owner,
          tick,
          walletBronze,
          works,
          candidates: [rowan],
        });
        state = res.state;
        walletBronze += res.walletDeltaBronze;
        for (const s of res.settlements) residentBronze += s.paidBronze;
        lastNotice = res.decision ? res.decision.explanation : null;
        refreshMounted?.();
      },
      'ui-test',
    );

    const root = new UiRoot({ scale: 1 });
    root.resize(700, 560);
    const mounted = mountEnterpriseWindow(controller, { onClose, viewportWidth: 640 });
    refreshMounted = () => mounted.refresh();
    root.mount(mounted.element);
    root.arrange();

    // 1. Fund +25b from native UI button.
    press(root, 'enterprise.fund.25');
    expect(walletBronze).toBe(75);
    expect(state.operatingBronze).toBe(25);

    // 2. Open Hire tab, verify midday refuses (village duty overlap), switch to evening and hire Rowan.
    press(root, 'enterprise.tab.hire');
    press(root, 'enterprise.hire.preset.midday');
    press(root, 'enterprise.candidate.1009.offer');
    expect(state.contracts).toHaveLength(0);
    expect(lastNotice).toContain('village duty');

    press(root, 'enterprise.hire.preset.evening');
    press(root, 'enterprise.candidate.1009.offer');
    expect(state.contracts).toHaveLength(1);
    expect(state.reservedBronze).toBe(12);

    // 3. Simulate Rowan physically attending for 4 work intervals (consumes 1 wood -> produces 4 planks, accrues 6b).
    const shiftStart = atHour(18, 30);
    for (let i = 0; i < 4; i++) {
      tick += 20;
      const stepped = stepEnterprise(state, works, site, {
        tick,
        calendarTick: shiftStart + i * 20,
        presence: { '1009': { residentId: '1009', atWorkstation: true } },
      });
      state = stepped.state;
      works = stepped.works;
      for (const s of stepped.settlements) residentBronze += s.paidBronze;
    }
    mounted.refresh();
    root.arrange();

    expect(works.machines[0]!.output).toEqual([{ kind: 'plank', count: 4 }]);
    expect(state.contracts[0]!.currentShift?.accruedBronze).toBe(6);

    // 4. Switch to Staff tab and dismiss Rowan via two-step confirmation -> settles 6b, releases 6b!
    press(root, 'enterprise.tab.staff');
    press(root, 'enterprise.contract.emp:1.dismiss');
    press(root, 'enterprise.contract.emp:1.dismiss.confirm');

    expect(residentBronze).toBe(6);
    expect(state.operatingBronze).toBe(19);
    expect(state.reservedBronze).toBe(0);
    expect(walletBronze + state.operatingBronze + residentBronze).toBe(100);

    // 5. Switch to Ledger tab and verify receipt is visible in the UI.
    press(root, 'enterprise.tab.ledger');
    expect(root.entries().some((e) => e.element.id?.startsWith('enterprise.receipt.'))).toBe(true);
    expect(sent.length).toBeGreaterThanOrEqual(4);
    root.dispose();
  });

  it('parses server snapshot JSON with decimal tick/wallet strings and zero private wellbeing dependency', () => {
    const works = createWorks('player-1');
    const state = createEnterprise('player-1', 10000, { tick: 500 });
    const rawJson = JSON.stringify({
      spaceId: 10000,
      owner: 'player-1',
      tick: '540',
      walletBronze: '900719925474099999',
      state,
      candidates: [
        {
          residentId: '1009',
          name: 'Rowan',
          role: 'carpenter',
          villageDuty: { startTick: atHour(8), endTick: atHour(18) },
          wageFloorBronze: 10,
          craftFit: 88,
          commuteTicks: 15,
          routeReachable: true,
          alreadyEmployedElsewhere: false,
        },
      ],
    });

    const parsed = parseEnterpriseSnapshotJson(rawJson, { fallbackWorks: works });
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.snapshot.tick).toBe(540);
    expect(parsed.snapshot.walletBronze).toBe(Number.MAX_SAFE_INTEGER);
    expect(parsed.snapshot.works).toBe(works);
    expect(parsed.snapshot.candidates).toHaveLength(1);
    expect('wellbeing' in parsed.snapshot.candidates[0]!).toBe(false);

    // Public preflight preview works cleanly without private wellbeing.
    const worksWithMill: Works = {
      ...works,
      machines: [
        {
          id: 1,
          kind: 'hand_mill',
          spaceId: 10000,
          tileX: 3,
          tileY: 3,
          direction: 'east',
          enabled: true,
          status: 'idle',
          progress: 0,
          power: 0,
          steam: 0,
          cursor: 0,
          input: [],
          output: [],
        },
      ],
    };
    const fundedState = { ...state, operatingBronze: 40 };
    const cand: EnterpriseClientCandidate = parsed.snapshot.candidates[0]!;
    const conflict = previewEnterpriseOffer(
      fundedState,
      worksWithMill,
      cand,
      {
        residentId: '1009',
        machineId: 1,
        shiftStartTick: atHour(9),
        shiftEndTick: atHour(11),
        wageBronze: 12,
        targetWorkUnits: 8,
      },
      540,
    );
    expect(conflict.accepted).toBe(false);
    expect(conflict.reason).toBe('village_duty_overlap');

    const ok = previewEnterpriseOffer(
      fundedState,
      worksWithMill,
      cand,
      {
        residentId: '1009',
        machineId: 1,
        shiftStartTick: atHour(18, 30),
        shiftEndTick: atHour(20, 30),
        wageBronze: 12,
        targetWorkUnits: 8,
      },
      540,
    );
    expect(ok.accepted).toBe(true);
    expect(ok.reason).toBe('eligible');

    // Rejects malformed / non-decimal tick or wallet cleanly.
    expect(parseEnterpriseSnapshotJson('{bad', { fallbackWorks: works }).ok).toBe(false);
    expect(
      parseEnterpriseSnapshotJson(
        JSON.stringify({ tick: '-1', walletBronze: '10', state, works }),
      ).ok,
    ).toBe(false);
    expect(
      parseEnterpriseSnapshotJson(
        JSON.stringify({ tick: '10', walletBronze: '12.5', state, works }),
      ).ok,
    ).toBe(false);
  });

  it('handles overlay open/close, async command feedback, stale state, and reconnect recovery', async () => {
    const hostChildren: unknown[] = [];
    const makeNode = (tag: string) => {
      const attrs = new Map<string, string>();
      return {
        tagName: tag.toUpperCase(),
        className: '',
        hidden: false,
        textContent: '',
        style: {} as Record<string, string>,
        append(...items: unknown[]) {
          hostChildren.push(...items);
        },
        setAttribute(k: string, v: string) {
          attrs.set(k, v);
        },
        getAttribute(k: string) {
          return attrs.get(k) ?? null;
        },
        focus: vi.fn(),
      };
    };
    const prevDoc = globalThis.document;
    vi.stubGlobal('document', { createElement: (tag: string) => makeNode(tag) });

    try {
      const owner = 'player-1';
      const spaceId = 10000;
      const works: Works = {
        owner,
        revision: 2,
        machines: [
          {
            id: 1,
            kind: 'hand_mill',
            spaceId,
            tileX: 3,
            tileY: 3,
            direction: 'east',
            enabled: true,
            status: 'idle',
            progress: 0,
            power: 0,
            steam: 0,
            cursor: 0,
            input: [{ kind: 'wood', count: 2 }],
            output: [],
          },
        ],
      };
      let state = createEnterprise(owner, spaceId, { tick: 100 });
      let walletBronze = 50;
      const tick = 100;
      const makeSnapshotJson = () =>
        JSON.stringify({
          spaceId,
          owner,
          tick: String(tick),
          walletBronze: String(walletBronze),
          state,
          works,
          candidates: [
            {
              residentId: '1009',
              name: 'Rowan',
              role: 'carpenter',
              villageDuty: { startTick: atHour(8), endTick: atHour(18) },
              wageFloorBronze: 10,
              craftFit: 88,
              commuteTicks: 10,
              routeReachable: true,
              alreadyEmployedElsewhere: false,
            },
          ],
        });

      const pendingResolvers: Array<{ resolve: () => void; reject: (err: Error) => void; json: string }> = [];
      const openEvents: boolean[] = [];
      let vp = { width: 1280, height: 720, dpr: 2 };
      const hostEl = makeNode('div') as unknown as HTMLElement;
      const overlay = new EnterpriseOverlayHost({
        host: hostEl,
        sendCommand: (json) =>
          new Promise<void>((resolve, reject) => {
            pendingResolvers.push({ resolve, reject, json });
          }),
        onOpenChange: (open) => openEvents.push(open),
        loadArt: () => Promise.resolve({ missingArt: true } as never),
        viewportSize: () => vp,
      });

      overlay.sync({
        owner,
        spaceId,
        sessionGeneration: 1,
        snapshotJson: makeSnapshotJson(),
        fallbackWorks: works,
        canManage: true,
        hidden: false,
      });
      expect(overlay.available).toBe(true);
      expect(enterpriseTriggerSummary(overlay.snapshot)).toBe('Staff & Treasury');
      expect(enterpriseMachineStaffSummary(overlay.snapshot, works.machines[0]!).buttonLabel).toBe('Hire Staff');

      expect(overlay.openModal()).toBe(true);
      expect(overlay.open).toBe(true);
      expect(openEvents).toEqual([true]);
      expect(overlay.uiRoot?.scale).toBe(2);

      // Dispatch Fund +25b -> locks controls while pending.
      press(overlay.uiRoot!, 'enterprise.fund.25');
      await Promise.resolve();
      expect(pendingResolvers).toHaveLength(1);
      expect(overlay.statusRegion.textContent).toContain('Funding');
      const fund10 = overlay.uiRoot!.entries().map((e) => e.element).find((el) => el.id === 'enterprise.fund.10');
      expect(fund10?.disabled).toBe(true);

      // Server applies command and updates snapshot -> authoritative summary surfaces.
      const cmd = parseEnterpriseCommand(pendingResolvers[0]!.json);
      const applied = applyEnterpriseCommand(state, cmd, {
        actor: owner,
        tick,
        walletBronze,
        works,
      });
      state = applied.state;
      walletBronze += applied.walletDeltaBronze;
      pendingResolvers[0]!.resolve();
      await Promise.resolve();
      await Promise.resolve();
      overlay.sync({
        owner,
        spaceId,
        sessionGeneration: 1,
        snapshotJson: makeSnapshotJson(),
        fallbackWorks: works,
        canManage: true,
        hidden: false,
      });
      expect(overlay.statusRegion.textContent).toContain('Funded workshop operating treasury with 25b');
      expect(enterpriseTriggerSummary(overlay.snapshot)).toBe('Staff & Treasury · 25b');

      // Server rejects a command with stale revision -> warning feedback surfaces cleanly.
      press(overlay.uiRoot!, 'enterprise.fund.10');
      await Promise.resolve();
      expect(pendingResolvers).toHaveLength(2);
      pendingResolvers[1]!.reject(new Error('Enterprise changed, refresh and retry'));
      await Promise.resolve();
      await Promise.resolve();
      expect(overlay.statusRegion.textContent).toContain('changed on the server');

      // Reconnect while a command is in flight: old session rejection is ignored and stale state recovers.
      press(overlay.uiRoot!, 'enterprise.fund.10');
      await Promise.resolve();
      expect(pendingResolvers).toHaveLength(3);
      overlay.sync({
        owner,
        spaceId,
        sessionGeneration: 2,
        snapshotJson: null,
        fallbackWorks: works,
        canManage: true,
        hidden: false,
      });
      expect(overlay.isStale).toBe(true);
      expect(overlay.statusRegion.textContent).toContain('Reconnecting');
      // Late failure from generation 1 must not clobber generation 2 state.
      pendingResolvers[2]!.reject(new Error('Old session disconnected'));
      await Promise.resolve();
      await Promise.resolve();
      expect(overlay.statusRegion.textContent).toContain('Reconnecting');

      // Fresh snapshot arrives on generation 2 -> stale clears and mobile scale works on resize.
      vp = { width: 360, height: 640, dpr: 2 };
      overlay.sync({
        owner,
        spaceId,
        sessionGeneration: 2,
        snapshotJson: makeSnapshotJson(),
        fallbackWorks: works,
        canManage: true,
        hidden: false,
      });
      expect(overlay.isStale).toBe(false);
      expect(overlay.statusRegion.textContent).toContain('refreshed');

      // Closing cleans up and notifies host.
      overlay.closeModal();
      expect(overlay.open).toBe(false);
      expect(openEvents).toEqual([true, false]);
    } finally {
      if (prevDoc === undefined) vi.unstubAllGlobals();
      else vi.stubGlobal('document', prevDoc);
    }
  });
});
