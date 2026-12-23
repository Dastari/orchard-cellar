import { describe, expect, it, vi } from 'vitest';
import { bootstrapMachineCatalogue, createWorks, emptyMachine, shareLayout, shareStates } from '@orchard/sim/automation';
import { TILE_SIZE_FIXED, bootstrapContentRegistry, characterIdentity, type CollisionMap } from '@orchard/sim';
import { createEnterprise } from '../../sim/src/living/enterprise.js';
import { industryHud, pointerInFrame, workshopWire, type IndustryNetwork } from './industry.js';
import type { OverworldView } from './net/overworld-connection.js';
import { workshopTile } from './workshop-render.js';
import { snap } from './railway.js';

// What the canvas of a docked menu shows is tested with the menu itself; here it stands for its words and its buttons.
const docked = vi.hoisted(() => ({ now: null as { id: string; read(): { title: string; head: readonly unknown[] }; act(id: string): void; close(): void } | null }));
vi.mock('./dock-menu.js', () => ({ DockMenuHost: class {
  useIcons() {}
  show(subject: typeof docked.now) { subject?.read(); docked.now = subject; }
} }));

describe('shared industry controls', () => {
  it('keeps belt ports and tracks on the same tile at fractional camera zoom', () => {
    for (const zoom of [1, 1.25, 1.5, 2, 2.75, 4]) {
      const scale = Math.ceil(zoom);
      const camera = { cameraX: 111.25, cameraY: 123.5, scale, spaceId: 10002 };
      const { x, y } = pointerInFrame(
        (16 * 11 + 8 - camera.cameraX) * zoom,
        (16 * 15 + 8 - camera.cameraY) * zoom,
        zoom,
        scale,
      );
      const tile = { spaceId: 10002, tileX: 11, tileY: 15 };
      expect(workshopTile(camera, x, y)).toEqual(tile);
      expect(snap(x / scale, y / scale, { x: camera.cameraX, y: camera.cameraY }, 10002)).toEqual(tile);
    }
  });
  it('sends the exact part and orientation while leaving space and ownership to authority', () => {
    for (const kind of bootstrapMachineCatalogue().machines.keys()) {
      const plan = { kind, direction: 'south' as const, spaceId: 10002, tileX: 512, tileY: 516 };
      expect(JSON.parse(workshopWire({ op: 'place', plan }, 9))).toEqual({
        op: 'place',
        revision: 9,
        kind,
        direction: 'south',
        tileX: 512,
        tileY: 516,
      });
    }
  });
  it('preserves the observed revision and requested stock without sending local inventory', () => {
    for (const op of ['deposit', 'withdraw'] as const) {
      expect(JSON.parse(workshopWire({ op, id: 5, stack: { kind: 'wood', count: 1 } }, 6))).toEqual({
        op,
        id: 5,
        revision: 6,
        kind: 'wood',
        count: 1,
      });
    }
    for (const op of ['crank', 'remove', 'start', 'stop'] as const)
      expect(JSON.parse(workshopWire({ op, id: 5 }, 6))).toEqual({ op, id: 5, revision: 6 });
  });

  it('integrates workshop enterprise controls via IndustryNetwork, blocking canvas pointers while open and recovering across reconnect', () => {
    class FakeElement {
      className = '';
      hidden = false;
      open = false;
      textContent = '';
      type = '';
      children: FakeElement[] = [];
      attrs = new Map<string, string>();
      listeners = new Map<string, Array<(e: unknown) => void>>();
      onclick: (() => void) | null = null;
      style: Record<string, string> = {};
      constructor(readonly tagName: string) {}
      append(...nodes: (FakeElement | string)[]) {
        for (const n of nodes) if (n instanceof FakeElement) this.children.push(n);
      }
      replaceChildren(...nodes: (FakeElement | string)[]) {
        this.children = [];
        this.append(...nodes);
      }
      setAttribute(k: string, v: string) {
        this.attrs.set(k, v);
      }
      getAttribute(k: string) {
        return this.attrs.get(k) ?? null;
      }
      addEventListener(type: string, fn: (e: unknown) => void) {
        const list = this.listeners.get(type) ?? [];
        list.push(fn);
        this.listeners.set(type, list);
      }
      dispatch(type: string, event: Record<string, unknown> = {}) {
        for (const fn of this.listeners.get(type) ?? []) fn(event);
      }
      focus = vi.fn();
      contains(target: unknown): boolean {
        if (target === this) return true;
        return this.children.some((c) => c.contains(target));
      }
      findByClass(name: string): FakeElement | null {
        if (this.className.split(/\s+/).includes(name)) return this;
        for (const child of this.children) {
          const hit = child.findByClass(name);
          if (hit) return hit;
        }
        return null;
      }
    }

    const body = new FakeElement('body');
    const prevDoc = globalThis.document;
    vi.stubGlobal('document', {
      body,
      createElement: (tag: string) => new FakeElement(tag),
    });

    try {
      // a second character of the account that owns the farm
      const owner = `c200${'0'.repeat(59)}7`, played = characterIdentity(BigInt(`0x${owner}`), 1).toString(16).padStart(64, '0');
      const spaceId = 10002;
      const works = createWorks(owner);
      works.machines = [['sawmill', 5, 3], ['belt_straight', 4, 5], ['bin', 40, 5]].map(([kind, tileX, tileY], at) =>
        emptyMachine({ id: at + 1, kind: String(kind), spaceId, tileX: Number(tileX), tileY: Number(tileY), direction: 'east' }));
      const state = createEnterprise(owner, spaceId, { tick: 50 });
      let enterpriseJson: string | null = JSON.stringify({
        spaceId,
        owner,
        tick: '50',
        walletBronze: '120',
        state,
        works,
        candidates: [],
      });
      let sessionGeneration = 1;
      const enterpriseCommand = vi.fn(() => Promise.resolve());

      const network: IndustryNetwork = {
        get sessionGeneration() {
          return sessionGeneration;
        },
        get enterpriseSnapshotJson() {
          return enterpriseJson;
        },
        enterpriseCommand,
        industryRows: (s) =>
          s === spaceId
            ? {
                workshop: { spaceId, revision: works.revision, automated: true, role: 'owner', layoutJson: shareLayout(works) },
                machines: [...shareStates(works, bootstrapMachineCatalogue())].map(([id, stateJson]) => ({ spaceId, id, stateJson })),
                railway: undefined,
              }
            : null,
        railwayAction: vi.fn(() => Promise.resolve()),
        workshopAction: vi.fn(() => Promise.resolve()),
      };

      const suspendPlay = vi.fn();
      const hud = industryHud(network, suspendPlay);
      const home = { spaceId, residenceSpaceId: spaceId, x: 0, y: 0, width: 16, height: 16, owner: { toHexString: () => owner } };
      const snapshot = {
        identityHex: played,
        players: new Map([[played, { spaceId, x: 5 * TILE_SIZE_FIXED, y: 5 * TILE_SIZE_FIXED }]]),
        homesteads: Object.assign(
          new Map([[spaceId, home]]),
          {
            [Symbol.iterator]: function* () {
              yield home;
            },
          },
        ),
        content: { registry: bootstrapContentRegistry() },
        skillNodes: [], cellarExcavations: new Map(),
        playerCells: { carried: () => [] },
      } as unknown as OverworldView;
      const openMap: CollisionMap = {
        width: 32,
        height: 32,
        blocked: new Uint8Array(32 * 32),
      };
      const cam = { spaceId, cameraX: 0, cameraY: 0, scale: 2 };

      hud.sync(snapshot, cam, openMap, openMap, true, false);
      const host = body.children[0]!;
      const overlay = host.findByClass('enterprise-overlay')!;
      const staff = () => JSON.stringify(docked.now?.read().head).match(/"Staff[^"]*"/u)?.[0];

      // Nothing is open until its button in the row of the HUD is pressed.
      expect(hud.menus).toEqual({ workshop: { name: 'Workshop', open: false }, railway: undefined });
      expect([docked.now, hud.targeting]).toEqual([null, false]);
      hud.toggleWorkshop();
      expect(docked.now).toMatchObject({ id: 'workshop' });
      expect(docked.now!.read().title).toBe('Workshop');
      expect(hud.menus.workshop?.open).toBe(true);
      expect(staff()).toBe('"Staff & Treasury"');
      expect(hud.enterpriseOpen).toBe(false);

      // The staff open over the world in place of the menu, and mark targeting active.
      expect(suspendPlay).not.toHaveBeenCalled();
      docked.now!.act('staff');
      expect(suspendPlay).toHaveBeenCalledOnce();
      expect(hud.enterpriseOpen).toBe(true);
      expect(hud.targeting).toBe(true);
      expect(docked.now).toBeNull();
      expect(overlay.hidden).toBe(false);
      // World canvas pointer clicks are blocked from interacting with workshop placement while modal is open.
      expect(hud.pointer(100, 100, 2, 'down', 1)).toBe(false);

      // Reconnect on same plot keeps modal open in stale/syncing state until snapshot arrives.
      sessionGeneration = 2;
      enterpriseJson = null;
      hud.sync(snapshot, cam, openMap, openMap, true, false);
      expect(hud.enterpriseOpen).toBe(true);

      // Fresh snapshot after reconnect restores live label.
      enterpriseJson = JSON.stringify({
        spaceId,
        owner,
        tick: '80',
        walletBronze: '120',
        state: { ...state, operatingBronze: 30, revision: 1 },
        works,
        candidates: [],
      });
      hud.sync(snapshot, cam, openMap, openMap, true, false);
      expect(hud.enterpriseOpen).toBe(true);
      expect(suspendPlay).toHaveBeenCalledOnce();

      // Escape closes the staff. The connection was lost meanwhile, so the menu stays closed.
      host.dispatch('keydown', { key: 'Escape', defaultPrevented: false, stopPropagation: vi.fn() });
      expect(hud.enterpriseOpen).toBe(false);
      expect(overlay.hidden).toBe(true);
      if (!hud.menus.workshop?.open) hud.toggleWorkshop();
      expect(staff()).toBe('"Staff & Treasury · 30b"');

      // Escape closes one panel after the other, wherever the key came from, and only then leaves the key to the game.
      docked.now!.act('staff');
      expect([hud.closeTopmost(), hud.enterpriseOpen, docked.now?.id]).toEqual([true, false, 'workshop']);
      // Beside an open menu one still walks: only the keys that it used stay with it.
      const stopPropagation = vi.fn();
      host.dispatch('keydown', { key: 'w', defaultPrevented: false, stopPropagation });
      expect(stopPropagation).not.toHaveBeenCalled();
      let seen = 0;
      host.dispatch('keydown', { key: 'Enter', get defaultPrevented() { return seen++ > 0; }, stopPropagation });
      expect(stopPropagation).toHaveBeenCalledOnce();
      expect([hud.closeTopmost(), docked.now, hud.menus.workshop?.open]).toEqual([true, null, false]);
      expect(hud.closeTopmost()).toBe(false);
      host.dispatch('keydown', { key: 'Escape', defaultPrevented: false, stopPropagation });
      expect(stopPropagation).toHaveBeenCalledOnce();

      // A part is chosen in the menu, and closing the menu puts it away.
      hud.toggleWorkshop();
      docked.now!.act('part:belt_straight');
      expect(JSON.stringify(docked.now!.read().head)).toContain('Belt · East');
      docked.now!.close();
      hud.toggleWorkshop();
      expect(JSON.stringify(docked.now!.read().head)).toContain('Choose a part to build');
      hud.toggleWorkshop();

      // E knows every machine at hand, by the tile of it that is nearest; belts wait behind everything else.
      const names = () => hud.interactions().map(({ prompt, last, x, y }) => [prompt, last, x / TILE_SIZE_FIXED, y / TILE_SIZE_FIXED]);
      expect(names()).toEqual([['[E] Open Powered Sawmill', false, 5.5, 3.5], ['[E] Open Belt', true, 4.5, 5.5]]);
      hud.sync(snapshot, cam, openMap, openMap, true, true);
      expect(names()).toEqual([]);

      // Clear takes the button away with the menu.
      hud.sync(snapshot, cam, openMap, openMap, true, false);
      hud.toggleWorkshop();
      hud.clear();
      expect([docked.now, hud.menus.workshop]).toEqual([null, undefined]);

      // Network without optional enterprise hooks wired yet stays safe and offers no staff.
      const baseOnlyNetwork: IndustryNetwork = {
        sessionGeneration: 1,
        industryRows: network.industryRows,
        railwayAction: network.railwayAction,
        workshopAction: network.workshopAction,
      };
      const baseHud = industryHud(baseOnlyNetwork);
      baseHud.sync(snapshot, cam, openMap, openMap, true, false);
      baseHud.toggleWorkshop();
      expect(staff()).toBeUndefined();
      expect(baseHud.enterpriseOpen).toBe(false);
    } finally {
      if (prevDoc === undefined) vi.unstubAllGlobals();
      else vi.stubGlobal('document', prevDoc);
    }
  });
});
