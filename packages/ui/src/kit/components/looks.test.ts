import { createCanvas, ImageData } from '@napi-rs/canvas';
import { bootstrapContentRegistry, runtimePlayerAppearanceCatalog } from '@orchard/sim';
import type { PlayerAppearanceSelection } from '@orchard/sim/appearance';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { artDetailReady } from '../../art-density.js';
import type { UiRect } from '../../geometry.js';
import { composeFigure, FigureCache, figureLayers, lookSheets, personLook, wardrobeArt, wardrobeFigures, type WardrobeLook } from '../../wardrobe/index.js';
import { localWardrobe, wardrobeFetch } from '../../wardrobe/testing.js';
import { uiTestArt } from '../lab/testing/art.js';
import { catalogueChoices, LOOKS_TABS, type LooksTabId } from './looks/choices.js';
import { LooksDraft } from './looks/draft.js';
import { standInMirror, standOnTile } from './looks/figure.js';
import { UiRoot } from '../runtime/root.js';
import type { UiKitArt } from './art.js';
import { uiGameBookPage } from './character-book.js';
import { uiLooks, type UiLooksOptions } from './looks.js';

const catalog = runtimePlayerAppearanceCatalog(bootstrapContentRegistry())!, choices = catalogueChoices(catalog);
const mop: PlayerAppearanceSelection = { hairKind: 'mop', shirtKind: 'farmer_green', pantsKind: 'farmer_white_brown', shoesKind: 'brown', hairColour: 'brown', skin: 'light', eyes: 'natural', beard: 'none' };
let art: UiKitArt, open = () => {};
/** One beard stays on its way until the last test lets it through; every page asks for the art of all its choices beforehand. */
const LATE = 'full', gate = new Promise<void>(done => { open = done; });
/** The fine art of one hair, which the test about density lets through. */
const FINE = 'twin_braids'; let openFine = () => {}; const fineGate = new Promise<void>(done => { openFine = done; });
beforeAll(async () => {
  art = await uiTestArt(); const fetch = await wardrobeFetch(), { files } = await (await fetch('wardrobe.json')).json() as { files: Record<string, [string, string]> }, late = files[`beard_${LATE}`]!, fine = files[`hair_${FINE}`]![1];
  vi.stubGlobal('ImageData', ImageData); vi.stubGlobal('document', { createElement: () => createCanvas(64, 64) });
  vi.stubGlobal('fetch', async (url: string) => { if (late.some(file => url.includes(file))) await gate; if (url.includes(fine)) await fineGate; return fetch(url); });
  await wardrobeArt.load();
});
afterAll(() => vi.unstubAllGlobals());
const roots: UiRoot[] = [];
afterEach(() => { roots.splice(0).forEach(root => root.dispose()); });

function fixture(width = 640, height = 360, more: Partial<UiLooksOptions> = {}) {
  const root = new UiRoot({ art, scale: 1 }); roots.push(root); root.resize(width, height);
  const save = vi.fn<(_: PlayerAppearanceSelection) => void>(), close = vi.fn(), navigate = vi.fn();
  const draft = new LooksDraft(mop, save, () => looks.refreshLooks());
  const model = { playerId: 'self', displayName: 'Mara', appearanceCatalog: catalog, equipment: [] };
  const looks = uiLooks({ model, draft, page: uiGameBookPage(width, height), onClose: close, onNavigate: navigate, random: () => .5, ...more });
  root.mount(looks); looks.focusLooks(); root.arrange();
  const all = () => { root.arrange(); return root.entries().map(({ element }) => element); };
  const find = (id: string) => all().find(element => element.id === id), node = (id: string) => { const found = find(id); expect(found, id).toBeDefined(); return found!; };
  const click = (id: string) => { const { rect } = node(id), point = { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 }; for (const type of ['down', 'up'] as const) root.pointer({ type, point, pointerId: 1, button: 0 }); };
  const key = (name: string) => { root.key({ key: name }); root.arrange(); };
  const tab = () => (Object.keys(LOOKS_TABS) as LooksTabId[]).filter(id => node(`look.tab.${id}`).props['selected'] === true);
  return { root, looks, model, draft, save, close, navigate, all, find, node, click, key, tab, focus: () => root.focus.current?.id };
}

describe('the Looks page', () => {
  it('shows what each of its four tabs lets one choose, the chosen one marked', () => {
    const f = fixture(); expect(f.tab()).toEqual(['hair']);
    for (const [id, parts] of Object.entries(LOOKS_TABS)) {
      f.click(`look.tab.${id}`); expect(f.tab()).toEqual([id]);
      const shown = f.all().filter(({ id: own }) => /^look\.(?:hairKind|hairColour|skin|eyes|beard|shirtKind|pantsKind|shoesKind)\./u.test(own)).map(({ id: own }) => own).sort();
      expect(shown).toEqual(parts.flatMap(part => choices[part].map(({ kind }) => `look.${part}.${kind}`)).sort());
      for (const part of parts) for (const { kind } of choices[part]) expect(f.node(`look.${part}.${kind}`).props['selected'], kind).toBe(mop[part] === kind);
    }
    expect(f.save).not.toHaveBeenCalled();
  });
  it('wears and sends a choice at once, and the chosen one again sends nothing', () => {
    const f = fixture(); f.click('look.hairKind.quiff');
    expect(f.save).toHaveBeenCalledExactlyOnceWith({ ...mop, hairKind: 'quiff' });
    expect(f.node('look.mirror').props['appearance']).toEqual({ ...mop, hairKind: 'quiff' }); expect(f.node('look.heading.Hair').label).toBe('Hair: Quiff');
    f.click('look.hairKind.quiff'); expect(f.save).toHaveBeenCalledOnce();
    f.click('look.tab.body'); f.click('look.skin.brown'); expect(f.save).toHaveBeenLastCalledWith({ ...mop, hairKind: 'quiff', skin: 'brown' });
  });
  it('turns the person all the way round both ways and shows what is worn only when asked', () => {
    const f = fixture(), facing = () => f.node('look.mirror').props['facing'];
    const seen = [1, 2, 3, 4].map(() => { f.click('look.turn.right'); return facing(); }); expect(seen).toEqual(['right', 'up', 'left', 'down']);
    f.click('look.turn.left'); expect(facing()).toBe('left');
    expect(f.node('look.gear').props['checked']).toBe(false); f.click('look.gear'); expect(f.node('look.gear').props['checked']).toBe(true); expect(f.node('look.mirror').props['gear']).toBe(true);
    expect(f.save).not.toHaveBeenCalled();
  });
  it('finds a whole look by chance, and undoes everything back to the look at opening', () => {
    const f = fixture(); expect(f.node('look.undo').disabled).toBe(true);
    f.click('look.random'); const [found] = f.save.mock.calls[0]!;
    expect(found).not.toEqual(mop); for (const part of Object.keys(choices) as (keyof typeof choices)[]) expect(choices[part].some(({ kind }) => kind === found[part]), part).toBe(true);
    // The server has it: the way back is still to the look at opening.
    f.draft.update(found); f.click('look.hairColour.black'); expect(f.node('look.undo').disabled).toBe(false);
    f.click('look.undo'); expect(f.save).toHaveBeenLastCalledWith(mop); expect(f.draft.shown).toEqual(mop); expect(f.node('look.undo').disabled).toBe(true);
  });
  it('is walked through with the arrows, Enter, the shoulder buttons and Escape', () => {
    const f = fixture(); expect(f.focus()).toBe('look.hairKind.mop');
    f.key('ArrowRight'); expect(f.focus()).toBe(`look.hairKind.${choices.hairKind[1]!.kind}`);
    f.key('ArrowDown'); expect(f.focus()).toBe(`look.hairKind.${choices.hairKind[8]!.kind}`);
    f.key('Enter'); expect(f.save).toHaveBeenCalledExactlyOnceWith({ ...mop, hairKind: choices.hairKind[8]!.kind });
    f.key('ArrowUp'); f.key('ArrowUp'); expect(f.focus()).toMatch(/^look\.tab\./u);
    f.key('PageDown'); expect(f.tab()).toEqual(['face']); expect(f.focus()).toBe('look.beard.none');
    f.key('PageUp'); f.key('PageUp'); expect(f.tab()).toEqual(['body']); f.key('PageUp'); expect(f.tab()).toEqual(['clothes']);
    // To the other leaf, and up to the tabs of the book.
    const seen = new Set<string | undefined>(); for (let n = 0; n < 12; n++) { f.key('ArrowLeft'); seen.add(f.focus()); } expect([...seen].some(id => id === 'look.turn.right' || id === 'look.random' || id === 'look.undo' || id === 'look.gear')).toBe(true);
    for (let n = 0; n < 12; n++) f.key('ArrowUp'); expect(f.focus()).toMatch(/^book\.tab\./u);
    f.key('Escape'); expect(f.close).toHaveBeenCalledOnce();
  });
  it('reaches every control with the arrows alone', () => {
    for (const [width, height] of [[640, 360], [390, 797]] as const) for (const id of Object.keys(LOOKS_TABS)) {
      const f = fixture(width, height); f.click('look.random'); f.click(`look.tab.${id}`); f.looks.focusLooks();
      const wanted = f.all().filter(element => element.focusable && !element.disabled).length, start = f.root.focus.current!, seen = new Set([start]), queue = [start];
      while (queue.length) { const from = queue.shift()!; for (const arrow of ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown']) { f.root.focus.set(from, 'keyboard'); f.key(arrow); const next = f.root.focus.current!; if (!seen.has(next)) { seen.add(next); queue.push(next); } } }
      expect(seen.size, `${width} ${id}`).toBe(wanted);
    }
  });
  it('keeps its tab, its facing and the focus when the screen is turned', () => {
    const f = fixture(390, 797); f.click('look.tab.clothes'); f.click('look.turn.right'); f.root.focus.set(f.node('look.pantsKind.' + choices.pantsKind[2]!.kind), 'keyboard');
    f.root.resize(844, 390); f.looks.setPage(uiGameBookPage(844, 390)); f.root.arrange();
    expect(f.tab()).toEqual(['clothes']); expect(f.node('look.mirror').props['facing']).toBe('right'); expect(f.focus()).toBe(`look.pantsKind.${choices.pantsKind[2]!.kind}`);
  });
  it('has no tab for a part of which older content knows only one kind', () => {
    const f = fixture(640, 360, { model: { playerId: 'self', displayName: 'Mara', equipment: [], appearanceCatalog: { ...catalog, skins: ['light'] } } });
    expect(f.find('look.tab.body')).toBeUndefined(); expect(f.find('look.tab.hair')).toBeDefined();
  });
});

const over = (a: UiRect, b: UiRect) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
const shrunk = (r: UiRect, by: number): UiRect => ({ x: r.x + by, y: r.y + by, width: r.width - 2 * by, height: r.height - 2 * by });
describe.each([['desktop', 640, 360], ['smallest window', 480, 270], ['lying phone', 844, 390], ['phone', 390, 797], ['low phone', 360, 640]] as const)('the Looks page on a %s', (_, width, height) => {
  it('fits: all is on the page, nothing is cut off, covers another thing or scrolls', () => {
    for (const id of Object.keys(LOOKS_TABS)) {
      const f = fixture(width, height); f.click(`look.tab.${id}`);
      const controls = f.all().filter(element => element.id.startsWith('look.') && (element.focusable || element.kind === 'button')), book = f.node('game.looks').rect;
      expect(book.x).toBeGreaterThanOrEqual(0); expect(book.x + book.width).toBeLessThanOrEqual(width); expect(book.y + book.height).toBeLessThanOrEqual(height);
      for (const control of controls) { expect(control.clip, `${id}: ${control.id} is cut off`).toEqual(control.rect); expect(control.rect.width).toBeGreaterThanOrEqual(18); expect(control.rect.height).toBeGreaterThanOrEqual(18); }
      // A tile keeps two pixels of room around it for its ring; the rooms may touch.
      const tight = controls.map(control => ({ id: control.id, rect: shrunk(control.rect, 2) }));
      for (const [n, a] of tight.entries()) for (const b of tight.slice(n + 1)) expect(over(a.rect, b.rect), `${id}: ${a.id} lies over ${b.id}`).toBe(false);
      for (const element of f.all()) expect(element.scroll.maxY + element.scroll.maxX, element.id).toBe(0);
    }
  });
  if (width < 480) it('has controls a finger can hit', () => {
    const f = fixture(width, height);
    for (const id of ['look.turn.left', 'look.turn.right', 'look.random', 'look.undo']) { const { rect } = f.node(id); expect(Math.min(rect.width, rect.height), id).toBeGreaterThanOrEqual(42); }
    for (const id of ['look.tab.hair', 'look.gear']) expect(f.node(id).rect.height).toBeGreaterThanOrEqual(30);
  });
});

it('shows all pictures of a part coarse or all of them fine, never side by side', async () => {
  const f = fixture(), canvas = createCanvas(640, 360), context = canvas.getContext('2d');
  /** At one screen pixel to a point and two points to a pixel of the figure, a coarse picture is made of blocks of two by two. */
  const coarse = (id: string) => {
    const { x, y, width, height } = shrunk(f.node(id).rect, 4), { data } = context.getImageData(x, y, width, height), pixel = (px: number, py: number) => data.subarray((py * width + px) * 4, (py * width + px) * 4 + 4).join();
    return [0, 1].some(ox => [0, 1].some(oy => { for (let py = oy; py + 1 < height; py += 2) for (let px = ox; px + 1 < width; px += 2) if (new Set([pixel(px, py), pixel(px + 1, py), pixel(px, py + 1), pixel(px + 1, py + 1)]).size > 1) return false; return true; }));
  };
  // The bald have no hair of their own to wait for.
  const grown = choices.hairKind.map(({ kind }) => kind).filter(kind => kind !== 'bald');
  const count = () => { f.root.arrange(); context.clearRect(0, 0, 640, 360); f.root.drawInContext(context as unknown as CanvasRenderingContext2D); return choices.hairKind.filter(({ kind }) => coarse(`look.hairKind.${kind}`)).length; };
  await vi.waitFor(() => { count(); expect(grown.every(kind => wardrobeArt.has(`hair_${kind}`) && (kind === FINE || wardrobeArt.has(`hair_${kind}`, 2)))).toBe(true); }, { timeout: 20_000, interval: 20 });
  for (let n = 0; n < 5; n++) { expect(count()).toBe(choices.hairKind.length); await new Promise(done => setTimeout(done, 5)); }
  openFine(); const seen = new Set<number>(); await vi.waitFor(() => { const now = count(); seen.add(now); expect(now).toBe(0); }, { timeout: 20_000, interval: 5 });
  expect([...seen].filter(n => n !== 0 && n !== choices.hairKind.length)).toEqual([]);
}, 60_000);
/** What is painted of somebody at 1x and at 2x, in their own pixels, measured from the art itself. */
async function painted(look: WardrobeLook, group: string): Promise<readonly UiRect[]> {
  const w = wardrobeArt.wardrobe!; await Promise.all(lookSheets(look, w).flatMap(sheet => ([1, 2] as const).map(density => wardrobeArt.request(sheet, density))));
  const layers = figureLayers(look, group, 0, w, sheet => wardrobeArt.has(sheet))!;
  return ([1, 2] as const).map(density => {
    const side = 64 * density, rgba = new Uint8ClampedArray(composeFigure(layers, group, 0, density, wardrobeArt.reader(density)).buffer as ArrayBuffer); let top = side, bottom = 0, left = side, right = 0;
    for (let y = 0; y < side; y++) for (let x = 0; x < side; x++) if (rgba[(y * side + x) * 4 + 3]! > 0) { top = Math.min(top, y); bottom = y + 1; left = Math.min(left, x); right = Math.max(right, x + 1); }
    return { x: left / density, y: top / density, width: (right - left) / density, height: (bottom - top) / density };
  });
}
it('shows every hair whole in its picture and in the mirror, at every size: no pixel of it is cut off', async () => {
  const drawn = new Map<string, { down: readonly UiRect[]; all: readonly UiRect[] }>();
  for (const { kind } of choices.hairKind) { const look = personLook({ ...mop, hairKind: kind }), down = await painted(look, 'idle_down'); drawn.set(kind, { down, all: [...down, ...await painted(look, 'idle_up'), ...await painted(look, 'idle_right')] }); }
  const cut: string[] = [];
  for (const [width, height] of [[640, 360], [480, 270], [560, 315], [844, 390], [390, 797], [360, 640]] as const) {
    const f = fixture(width, height), edge = ({ x, y, width: w, height: h }: UiRect, room: UiRect, what: string) => { if (x < room.x || y < room.y || x + w > room.x + room.width || y + h > room.y + room.height) cut.push(`${width}x${height} ${what}`); };
    for (const [kind, { down }] of drawn) {
      // The element has two pixels of room round the picture, and the picture an edge of one.
      const { rect } = f.node(`look.hairKind.${kind}`), tile = { x: 2, y: 2, width: rect.width - 4, height: rect.height - 4 }, reach = wardrobeFigures.figure(personLook({ ...mop, hairKind: kind }), { group: 'idle_down', index: 0 })!.reach;
      const { scale, middle, foot } = standOnTile('hairKind', tile, reach); expect(scale, `${width}x${height}`).toBe(width === 480 ? 1 : width === 560 ? scale : 2);
      for (const box of down) edge({ x: middle + (box.x - 32) * scale, y: foot + (box.y - 48) * scale, width: box.width * scale, height: box.height * scale }, shrunk(tile, 1), kind);
    }
    const { rect: mirror, props } = f.node('look.mirror'), { scale, middle, foot } = standInMirror({ x: 0, y: 0, width: mirror.width, height: mirror.height }, props['scale'] as number);
    for (const [kind, { all }] of drawn) for (const box of all) edge({ x: middle + (box.x - 32) * scale, y: foot + (box.y - 48) * scale, width: box.width * scale, height: box.height * scale }, { x: 4, y: 4, width: mirror.width - 8, height: mirror.height - 8 }, `${kind} in the mirror`);
  }
  expect(cut).toEqual([]);
});
it('draws a figure fine in the end, also where memory is too short for all of them at once', async () => {
  // Twenty-one people need about 32 MB at both densities.
  const art = await localWardrobe(16 << 20), figures = new FigureCache(art, false), looks = choices.hairKind.map(({ kind }) => personLook({ ...mop, hairKind: kind }));
  const fine = () => looks.filter(look => { const figure = figures.figure(look, { group: 'idle_down', index: 0 }); return figure !== null && artDetailReady(figure.image); }).length;
  await vi.waitFor(() => { expect(fine()).toBe(looks.length); }, { timeout: 25_000, interval: 50 });
}, 30_000);

it('keeps the old look, in the mirror and in the small pictures, until the new sheets are here (BUG-226)', async () => {
  const f = fixture(), canvas = createCanvas(640, 360), context = canvas.getContext('2d');
  const paint = () => { f.root.arrange(); context.clearRect(0, 0, 640, 360); f.root.drawInContext(context as unknown as CanvasRenderingContext2D); };
  const pixels = (id: string) => { const { x, y, width, height } = shrunk(f.node(id).rect, 4); return Buffer.from(context.getImageData(Math.ceil(x), Math.ceil(y), Math.floor(width), Math.floor(height)).data); };
  const beard = `beard_${LATE}`, places = ['look.mirror', 'look.hairKind.mop', 'look.hairKind.quiff'], shown = () => { paint(); return places.map(pixels); };
  const same = (now: readonly Buffer[], before: readonly Buffer[]) => now.map((bytes, n) => bytes.equals(before[n]!));
  // Until all art of this page that is not held back is here: the picture stays the same for a while.
  let before = shown(), still = 0;
  await vi.waitFor(() => { const now = shown(); still = same(now, before).every(Boolean) ? still + 1 : 0; before = now; expect(wardrobeArt.has('hair_mop', 2) && wardrobeArt.has(`hair_${FINE}`, 2)).toBe(true); expect(still).toBeGreaterThan(10); }, { timeout: 20_000, interval: 20 });
  expect(wardrobeArt.has(beard)).toBe(false);
  f.draft.choose({ ...mop, beard: LATE });
  for (let n = 0; n < 10; n++) { expect(same(shown(), before)).toEqual([true, true, true]); await new Promise(done => setTimeout(done, 5)); }
  open(); await vi.waitFor(() => { expect(same(shown(), before)).toEqual([false, false, false]); }, { timeout: 20_000, interval: 20 });
}, 60_000);
