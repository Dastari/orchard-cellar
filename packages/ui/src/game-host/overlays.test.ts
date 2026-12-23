import { hearthFaceOfImage } from '../hearth-font.js';
import { mkdirSync, writeFileSync } from 'node:fs';
import { createCanvas } from '@napi-rs/canvas';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { UpdateReadyUi } from './overlays.js';
import { GameUiRuntime } from './runtime.js';
import { uiTestArt } from '../kit/lab/testing/art.js';
import type { UiKitArt } from '../kit/components/art.js';
import type { UiRoot } from '../kit/runtime/root.js';
import { drawPixelText } from '../pixel-ui.js';
let art: UiKitArt;
const hosts: { dispose(): void }[] = [];
let glyphs: string[] = [];
function canvas(width: number, height: number) {
  const image = createCanvas(width, height), context = image.getContext('2d'), draw = context.drawImage.bind(context);
  context.drawImage = ((...args: Parameters<typeof context.drawImage>) => {
    const face = hearthFaceOfImage(args[0] as object); if (face) glyphs.push(face);
    return draw(...args);
  }) as typeof context.drawImage;
  return image;
}
beforeAll(async () => {
  art = await uiTestArt();
  vi.stubGlobal('document', { createElement: () => canvas(1, 1) });
});
afterEach(() => hosts.splice(0).forEach(host => host.dispose()));
afterAll(() => vi.unstubAllGlobals());
function node(root: UiRoot, id: string) { root.arrange(); const result = root.entries().find(entry => entry.element.id === id)?.element; if (!result) throw new Error(`missing ${id}`); return result; }
function focus(root: UiRoot, id: string) { const element = node(root, id); root.focus.set(element, 'keyboard'); root.arrange(); return element; }
function point(root: UiRoot, id: string) { const element = focus(root, id); return { x: element.rect.x + 2, y: element.rect.y + 2 }; }
describe('update lifecycle', () => {
  it('keeps Later during available snapshots and rearms synchronously on a new availability interval', () => {
    const refresh = vi.fn(), later = vi.fn(), ui = new UpdateReadyUi(art, { refresh, later }); hosts.push(ui);
    const model = { width: 320, height: 180, status: 'available' as const }; ui.update(model); expect(ui.active).toBe(true);
    focus(ui.root, 'update-ready.later'); ui.root.key({ key: 'Enter' }); expect(later).toHaveBeenCalledOnce(); expect(refresh).not.toHaveBeenCalled();
    ui.update({ ...model, width: 640 }); expect(ui.active).toBe(false);
    ui.update({ ...model, status: 'checking' }); ui.update(model); expect(ui.active).toBe(true);
    ui.root.key({ key: 'Enter', repeat: true }); expect(refresh).not.toHaveBeenCalled(); ui.root.key({ key: 'Enter' }); ui.root.key({ key: 'Enter' }); expect(refresh).toHaveBeenCalledOnce();
  });
  it('treats Escape as Later', () => {
    const refresh = vi.fn(), later = vi.fn(), update = new UpdateReadyUi(art, { refresh, later }); hosts.push(update);
    update.update({ status: 'available', width: 390, height: 797 });
    const window = node(update.root, 'game.update-ready'); expect(window.rect.width).toBeLessThan(390);
    update.root.key({ key: 'Escape' }); expect(later).toHaveBeenCalledOnce(); expect(refresh).not.toHaveBeenCalled(); expect(update.active).toBe(false);
  });
  it('cancels an obsolete update gesture', () => {
    const refresh = vi.fn(), update = new UpdateReadyUi(art, { refresh }); hosts.push(update);
    const runtime = new GameUiRuntime(); hosts.push(runtime);
    runtime.register({ id: 'update', root: update.root, priority: 1200, active: () => update.active, blocking: () => true });
    update.update({ status: 'available', width: 640, height: 400 }); runtime.reconcile();
    const refreshPoint = point(update.root, 'update-ready.refresh'); runtime.pointer({ type: 'down', point: refreshPoint, pointerId: 2, button: 0 });
    update.update({ status: 'current', width: 640, height: 400 }); runtime.pointer({ type: 'up', point: refreshPoint, pointerId: 2, button: 0 }); expect(refresh).not.toHaveBeenCalled();
  });
});

it('renders real letters and fully reachable actions at compact/wide scales 1–3 and fractional DPR', () => {
  const directory = process.env['ORCHARD_OVERLAYS_EVIDENCE']; if (directory) mkdirSync(directory, { recursive: true });
  for (const [width, height] of [[320, 180], [640, 400]] as const) for (const scale of [1, 2, 3]) for (const dpr of [1, 1.25]) {
    const update = new UpdateReadyUi(art, { refresh: vi.fn() }); hosts.push(update); update.update({ status: 'available', width, height });
    const image = canvas(Math.ceil(width * scale * dpr), Math.ceil(height * scale * dpr)), context = image.getContext('2d') as unknown as CanvasRenderingContext2D;
    context.scale(scale * dpr, scale * dpr); glyphs = []; drawPixelText(context, art.pixel, 'Calibrate', 0, 0, { font: 'header' }); expect(glyphs).toContain('title'); context.clearRect(0, 0, width, height); glyphs = [];
    update.root.drawInContext(context); expect(glyphs).toContain('text');
    for (const id of ['update-ready.refresh', 'update-ready.later']) { const element = focus(update.root, id); expect(element.clip.height).toBe(element.rect.height); expect(element.clip.width).toBe(element.rect.width); expect(element.clip.y).toBeGreaterThanOrEqual(0); expect(element.clip.y + element.clip.height).toBeLessThanOrEqual(height); }
    if (directory && dpr === 1.25) writeFileSync(`${directory}/update-${width}x${height}-scale${scale}-dpr${dpr}.png`, image.toBuffer('image/png'));
  }
});
