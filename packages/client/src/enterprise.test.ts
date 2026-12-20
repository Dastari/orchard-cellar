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
import { EnterpriseController, mountEnterpriseWindow } from './enterprise.js';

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
});
