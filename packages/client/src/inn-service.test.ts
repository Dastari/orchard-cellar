import { describe, expect, it, vi } from 'vitest';
import { readFileSync, writeFileSync } from 'node:fs';
import { createCanvas } from '@napi-rs/canvas';
import { bootstrapContentRegistry } from '@orchard/sim';
import { runtimeHearthInteriorForSpace } from '@orchard/sim/hearth-interiors';
import {
  createInnService,
  encodeInnServiceNotice,
  projectInnService,
  type InnPantryStockSnapshot,
  type InnServiceProjection,
} from '../../sim/src/living/inn-service.js';
import {
  createInnServiceWidget,
  drawInnService,
  drawInnServiceScenePreview,
  drawNativeSpriteSheet,
  INN_SERVICE_NATIVE_SPRITES,
  innServiceDepthItems,
  installInnService,
  seatActionForViewer,
} from './inn-service.js';

const registry = bootstrapContentRegistry();
const willowInn = runtimeHearthInteriorForSpace(registry, 65520)!;

function sampleProjection(mode: 'active' | 'late_missed'): InnServiceProjection {
  const service = createInnService({ town: 'willowharbour', interior: willowInn, tick: 6000 });
  const stock: InnPantryStockSnapshot =
    mode === 'active'
      ? {
          cookedFish: 3,
          rawFishAtKitchen: 0,
          rawFishAtLanding: 3,
          fireLit: false,
          pantryLunch: 2,
          stapleMeal: 4,
          orchardTea: 3,
          innBronze: 470,
        }
      : {
          cookedFish: 0,
          rawFishAtKitchen: 0,
          rawFishAtLanding: 6,
          fireLit: false,
          pantryLunch: 2,
          stapleMeal: 1,
          orchardTea: 0,
          innBronze: 500,
        };

  if (mode === 'active') {
    service.delivery = {
      status: 'on_time',
      source: 'npc_only',
      carrierActor: 'resident/npc:willow_resident_orchard',
      carrierLabel: 'Wren',
      receiptId: 'willowharbour/supper/0/1/6536',
      jobId: 'supper/0',
      wageBronze: 30,
      deliveredTick: 6536,
      deliveredQuantity: 3,
      cookedOnTime: 3,
      carryoverTomorrow: 0,
      shortfallUnits: 0,
      reason: null,
    };
    service.seats[0]!.phase = 'eating';
    service.seats[0]!.guestKind = 'player';
    service.seats[0]!.guestId = 'alice';
    service.seats[0]!.guestLabel = 'You';
    service.seats[0]!.dish = 'cooked_fish';
    service.seats[0]!.drink = 'orchard_tea';
    service.seats[0]!.priceBronze = 16;
    service.seats[0]!.drinkBronze = 4;
    service.seats[0]!.eatTicks = 60;

    service.seats[1]!.phase = 'served';
    service.seats[1]!.guestKind = 'npc';
    service.seats[1]!.guestId = 'wren';
    service.seats[1]!.guestLabel = 'Wren';
    service.seats[1]!.dish = 'cooked_fish';
    service.seats[1]!.priceBronze = 16;

    service.seats[2]!.phase = 'paid';
    service.seats[2]!.guestKind = 'npc';
    service.seats[2]!.guestId = 'otto';
    service.seats[2]!.guestLabel = 'Otto';
    service.seats[2]!.dish = 'cooked_fish';
    service.seats[2]!.priceBronze = 16;

    service.seats[3]!.phase = 'dirty';
    service.seats[4]!.phase = 'seated';
    service.seats[4]!.guestKind = 'npc';
    service.seats[4]!.guestId = 'pip';
    service.seats[4]!.guestLabel = 'Pip';
  } else {
    service.pantry.openingReady = 0;
    service.pantry.openingInbound = 0;
    service.delivery = {
      status: 'late',
      source: 'player',
      carrierActor: 'porter/alice',
      carrierLabel: 'a porter',
      receiptId: 'willowharbour/supper/1/1/9400',
      jobId: 'supper/1',
      wageBronze: 30,
      deliveredTick: 9400,
      deliveredQuantity: 3,
      cookedOnTime: 1,
      carryoverTomorrow: 2,
      shortfallUnits: 2,
      reason: 'arrived after hearth cutoff',
    };
    service.seats[0]!.phase = 'eating';
    service.seats[0]!.guestKind = 'npc';
    service.seats[0]!.guestId = 'wren';
    service.seats[0]!.guestLabel = 'Wren';
    service.seats[0]!.dish = 'pantry_lunch';
    service.seats[0]!.eatTicks = 30;
    service.seats[1]!.phase = 'turned_away';
    service.seats[1]!.turnedAwayReason = 'delivery_missed';
    service.seats[2]!.phase = 'dirty';
  }

  return projectInnService(service, stock, 7, 'alice');
}

class DomStub {
  tag: string;
  className = '';
  textContent = '';
  hidden = false;
  open = false;
  disabled = false;
  type = '';
  width = 0;
  height = 0;
  style: Record<string, string> = {};
  attrs = new Map<string, string>();
  children: (DomStub | string)[] = [];
  onclick?: () => void;

  constructor(tag: string) {
    this.tag = tag;
  }

  append(...nodes: (DomStub | string)[]) {
    this.children.push(...nodes);
  }

  replaceChildren(...nodes: (DomStub | string)[]) {
    this.children = [...nodes];
  }

  setAttribute(name: string, value: string) {
    this.attrs.set(name, value);
  }

  remove() {}

  querySelectorAll(selector: string): DomStub[] {
    return this.all().filter((n) => n.tag === selector);
  }

  all(): DomStub[] {
    const out: DomStub[] = [this];
    for (const c of this.children) {
      if (typeof c !== 'string') out.push(...c.all());
    }
    return out;
  }

  text(): string {
    return [
      this.textContent,
      ...this.children.map((c) => (typeof c === 'string' ? c : c.text())),
    ]
      .filter(Boolean)
      .join(' ');
  }
}

describe('client inn-service native visual component and mobile controls', () => {
  it('renders every native sprite sheet and in-world table/pass scene onto a real 2D canvas', () => {
    for (const name of Object.keys(INN_SERVICE_NATIVE_SPRITES)) {
      const canvas = createCanvas(64, 64);
      const ctx = canvas.getContext('2d') as unknown as CanvasRenderingContext2D;
      expect(drawNativeSpriteSheet(ctx, name, 4, 4, 1)).toBe(true);
      const pixels = canvas.getContext('2d').getImageData(0, 0, 64, 64).data;
      let nonTransparent = 0;
      for (let i = 3; i < pixels.length; i += 4) if (pixels[i]! > 0) nonTransparent++;
      expect(nonTransparent, `sprite ${name} should paint visible pixels`).toBeGreaterThan(20);
    }

    const active = sampleProjection('active');
    const late = sampleProjection('late_missed');

    const camera = { spaceId: 65520, cameraX: 60, cameraY: 80, scale: 2 };
    const items = innServiceDepthItems(active, camera, undefined, 500);
    expect(items).toHaveLength(4); // kitchen pass + 3 dining tables
    expect(innServiceDepthItems(active, { ...camera, spaceId: 0 })).toHaveLength(0);

    const previewA = createCanvas(640, 360);
    drawInnServiceScenePreview(
      previewA.getContext('2d') as unknown as CanvasRenderingContext2D,
      active,
      640,
      360,
      2,
      600,
    );
    const previewB = createCanvas(640, 360);
    drawInnServiceScenePreview(
      previewB.getContext('2d') as unknown as CanvasRenderingContext2D,
      late,
      640,
      360,
      2,
      600,
    );

    const bufA = previewA.toBuffer('image/png');
    const bufB = previewB.toBuffer('image/png');
    expect(bufA.byteLength).toBeGreaterThan(1500);
    expect(bufB.byteLength).toBeGreaterThan(1500);
    expect(Buffer.compare(bufA, bufB)).not.toBe(0);
    if (process.env.INN_VISUAL_OUT) {
      writeFileSync(`${process.env.INN_VISUAL_OUT}/willow-lantern-full-service.png`, bufA);
      writeFileSync(`${process.env.INN_VISUAL_OUT}/willow-lantern-late-alternate.png`, bufB);
    }

    // Direct drawInnService check inside active space vs other space
    const overlay = createCanvas(512, 512);
    const octx = overlay.getContext('2d') as unknown as CanvasRenderingContext2D;
    drawInnService(octx, { spaceId: 0, cameraX: 0, cameraY: 0, scale: 1 }, active);
    const emptyAlpha = overlay.getContext('2d').getImageData(0, 0, 512, 512).data.some((v, i) => i % 4 === 3 && v > 0);
    expect(emptyAlpha).toBe(false);

    drawInnService(octx, { spaceId: 65520, cameraX: 0, cameraY: 0, scale: 1 }, active, undefined, 400);
    const drawnAlpha = overlay.getContext('2d').getImageData(0, 0, 512, 512).data.some((v, i) => i % 4 === 3 && v > 0);
    expect(drawnAlpha).toBe(true);
  });

  it('derives accurate viewer actions and wires mobile-friendly controls with busy-guard', async () => {
    const body = new DomStub('body');
    let poll = () => {};
    vi.stubGlobal('document', {
      body,
      createElement: (tag: string) => new DomStub(tag),
    });
    vi.stubGlobal('window', {
      setInterval: (fn: () => void) => {
        poll = fn;
        return 1;
      },
      clearInterval: vi.fn(),
    });

    try {
      const active = sampleProjection('active');
      expect(seatActionForViewer(active.seats[0]!, active)).toEqual({
        label: 'Pay Tab (20b)',
        action: 'service/pay/table-1-seat-1',
      });
      expect(seatActionForViewer(active.seats[3]!, active)).toEqual({
        label: 'Clear Table (+2b)',
        action: 'service/clean/table-2-seat-2',
      });
      expect(seatActionForViewer(active.seats[4]!, active)).toEqual({
        label: 'Serve Meal',
        action: 'service/serve/table-3-seat-1',
      });
      expect(seatActionForViewer(active.seats[5]!, active)).toEqual({
        label: 'Take Seat',
        action: 'service/seat/table-3-seat-2',
      });

      const sent: [string, number][] = [];
      let resolvePending: (() => void) | null = null;
      const widget = createInnServiceWidget({
        container: body as unknown as HTMLElement,
        send: async (action, rev) => {
          sent.push([action, rev]);
          await new Promise<void>((resolve) => {
            resolvePending = resolve;
          });
        },
      });
      widget.render(active, 'npc:willow_cook');
      widget.setVisible(true);

      const text = body.text();
      expect(text).toContain('Full Harbour Supper · Resident Delivery');
      expect(text).toContain('Roast Harbour Fish');
      expect(text).toContain('Wren');

      const payButton = body.all().find((n) => n.tag === 'button' && n.textContent === 'Pay Tab (20b)');
      expect(payButton).toBeDefined();
      payButton!.onclick!();
      // Second rapid tap while in-flight is ignored by busy guard!
      payButton!.onclick!();
      expect(sent).toEqual([['service/pay/table-1-seat-1', 7]]);
      resolvePending!();
      await Promise.resolve();

      // Test installInnService parsing notice and hiding outside the inn
      const network = {
        innBoard: {
          position: { spaceId: 65520, x: 0, y: 0 },
          board: { revision: 7, notice: 'Header' + encodeInnServiceNotice(active) },
        },
        innOrder: vi.fn(async () => {}),
        view: () => ({
          activeDialogue: { npcId: 4294966931n },
          content: {
            registry: {
              npcs: new Map([['npc:willow_cook', { id: 'npc:willow_cook', runtimeId: '4294966931' }]]),
            },
          },
        }),
      };
      const installed = installInnService(network, () => true, body as unknown as HTMLElement);
      poll();
      expect(installed.projection()?.revision).toBe(7);
      expect(installed.widget.element.hidden).toBe(false);

      network.innBoard.position.spaceId = 0;
      poll();
      expect(installed.widget.element.hidden).toBe(true);
      installed.dispose();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('keeps mobile-friendly touch sizing and safe-area insets in inn-service.css', () => {
    const css = readFileSync(new URL('./inn-service.css', import.meta.url), 'utf8');
    expect(css).toContain('min-height: 44px');
    expect(css).toContain('min-width: 44px');
    expect(css).toContain('safe-area-inset-bottom');
    expect(css).toContain('touch-action: manipulation');
  });
});
