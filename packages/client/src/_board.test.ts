import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { createCanvas, ImageData, loadImage } from '@napi-rs/canvas';
import { it, vi } from 'vitest';
import { bootstrapContentRegistry, itemDefinition, TILE_SIZE_FIXED } from '@orchard/sim';
import type { LoadedAsset } from '../../ui/src/assets.js';
import { uiTestArt, uiTestAsset, useUiTestDetailArt } from '../../ui/src/kit/lab/testing/art.js';
import { GameWorkBoard } from '../../ui/src/game-host/work-board.js';
import { encodeInnServiceNotice } from '../../sim/src/living/inn-service.js';
import { contractMarker, type Offer } from '../../sim/src/living/shortage-contracts.js';
import { WorkDesk } from './inn-orders.js';
import { sampleProjection } from './inn-service.fixture.js';
const OUT = '/tmp/claude-1000/mage/yard/workdone', reg = bootstrapContentRegistry();
const icons = new Map<string, LoadedAsset | null>();
function picture(name: string): LoadedAsset | undefined { if (!icons.has(name)) { let found: LoadedAsset | null = null; for (const category of ['ui', 'props', 'items', 'icons', 'characters']) if (existsSync(new URL(`../../assets/${category}/${name}.sprite.json`, import.meta.url))) { try { found = uiTestAsset(name, category); break; } catch { /* next */ } } icons.set(name, found); } return icons.get(name) ?? undefined; }
const artwork = new Proxy({}, { get: (_t, kind) => typeof kind === 'string' ? picture(itemDefinition(kind)?.iconKey ?? kind) : undefined, has: () => true }) as Record<string, LoadedAsset>;
it('draws the board', async () => {
  vi.stubGlobal('ImageData', ImageData); const art = await uiTestArt(); useUiTestDetailArt(); mkdirSync(OUT, { recursive: true });
  const world = await loadImage(readFileSync('/tmp/claude-1000/mage/yard/homeworld/shots/marlow-outside-day.png'));
  const offer = (more: Partial<Offer>): Offer => ({ shortageId: 'a', town: 'willowharbour', revision: 7, issuer: 'npc:willow_cook', business: 'inn', item: 'raw_fish', quantity: 3, deadlineTick: 12_000, budgetBronze: 30, kind: 'delivery', destination: 'kitchen', pickupSite: 'landing', status: 'open', actions: ['accept'], unlock: null, ...more } as Offer);
  const offers = [offer({ status: 'yours', actions: ['pickup', 'cancel'] }), offer({ shortageId: 'b', issuer: 'npc:willow_storekeeper', business: 'merchant', item: 'carrot_seeds', quantity: 2, budgetBronze: 10, kind: 'gathering', destination: 'farm', pickupSite: undefined, unlock: { kind: 'recipe', id: 'pantry_lunch' } }),
    offer({ shortageId: 'c', issuer: 'npc:willow_storekeeper', business: 'merchant', item: 'potato_seeds', quantity: 1, budgetBronze: 105, kind: 'gathering', destination: 'farm', pickupSite: undefined }), offer({ shortageId: 'd', issuer: 'npc:willow_resident_farmer', business: 'farm', item: 'apple', quantity: 4, budgetBronze: 24, kind: 'gathering', destination: 'farm', pickupSite: undefined, status: 'taken', actions: [] })];
  const plain = readFileSync(OUT + '/plain.txt', 'utf8');
  const make = (inn: boolean, late = false, shipment: unknown = null, at: [number, number] = [204, 400]) => { const notice = plain + (inn ? encodeInnServiceNotice(sampleProjection(late ? 'late_missed' : 'active')) : '') + contractMarker + JSON.stringify({ offers, reputation: 2 });
    return new WorkDesk({ innBoard: { position: { spaceId: inn ? 65520 : 0, x: at[0] * TILE_SIZE_FIXED, y: at[1] * TILE_SIZE_FIXED }, board: { revision: 7, notice } }, shipment, innOrder: async () => {}, shipFreight: async () => {}, view: () => ({ clock: { authorityTick: 100n }, content: { registry: reg } }) } as never); };
  const shot = async (name: string, w: number, h: number, touch: boolean, desk: WorkDesk, tab: 'jobs' | 'supper' | 'cart' | 'places', scroll = 0) => {
    const px = 2, out = createCanvas(w * px, h * px), c = out.getContext('2d') as unknown as CanvasRenderingContext2D; c.imageSmoothingEnabled = false;
    const board = new GameWorkBoard(art, { artwork, contentRegistry: () => reg, dish: picture, onAction: () => {}, onClose: () => {} });
    for (let pass = 0; pass < 6; pass++) { c.setTransform(px, 0, 0, px, 0, 0); const s = Math.max(w / 800, h / 450, .5); c.drawImage(world as never, (w - 800 * s) / 2, (h - 450 * s) / 2, 800 * s, 450 * s); board.update(desk.model(), { width: w, height: h, touch }, tab); const page = board.root.entries().find(({ element }) => element.id === 'work.page')?.element; if (page && scroll) page.scroll.y = Math.min(scroll, page.scroll.maxY); board.draw(c); await new Promise(done => setTimeout(done, 40)); }
    writeFileSync(`${OUT}/${name}.png`, out.toBuffer('image/png')); board.dispose(); };
  await shot('desk-jobs', 640, 360, false, make(false), 'jobs'); await shot('desk-supper', 640, 360, false, make(true), 'supper'); await shot('desk-supper-2', 640, 360, false, make(true), 'supper', 190); await shot('desk-places', 640, 360, false, make(false), 'places'); await shot('desk-places-2', 640, 360, false, make(false), 'places', 999);
  await shot('desk-cart', 640, 360, false, make(false, false, { lotId: 'x', status: 'staged_at_quay', destination: 'cinderwake' }), 'cart'); await shot('small-jobs', 480, 270, false, make(false), 'jobs'); await shot('phone-jobs', 390, 797, true, make(false), 'jobs'); await shot('phone-supper', 390, 797, true, make(true, true), 'supper'); await shot('phone-places', 390, 797, true, make(false), 'places'); await shot('lying-jobs', 844, 390, true, make(false), 'jobs');
}, 280_000);
