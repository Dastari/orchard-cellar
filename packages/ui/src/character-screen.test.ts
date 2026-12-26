import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { createCanvas } from '@napi-rs/canvas';
import { EQUIPMENT_SLOTS, bootstrapContentRegistry, runtimePlayerAppearanceCatalog } from '@orchard/sim';
import { CharacterScreen, characterUnspentSkillPoints, progressionWindowRect, type CharacterChapter, type CharacterScreenModel } from './character-screen.js';
import { uiTestArt } from './kit/lab/testing/art.js';
import type { UiKitArt } from './kit/components/art.js';
import { UI_TEXT_METRICS } from './kit/tokens.js';
import { uiSlot, uiSlotIconRect } from './kit/components/inventory.js';
import { UiRoot } from './kit/runtime/root.js';
import { paintLookSlotOver } from './kit/components/slot-look.js';

let art: UiKitArt;
beforeAll(async () => { art = await uiTestArt(); });
const screens: CharacterScreen[] = [];
afterEach(() => { screens.splice(0).forEach(screen => screen.dispose()); vi.unstubAllGlobals(); });
const appearance = { hairKind: 'mop', shirtKind: 'farmer_green', pantsKind: 'farmer_white_brown', shoesKind: 'brown', hairColour: 'brown', skin: 'light', eyes: 'natural', beard: 'none' } as const;
const catalog = runtimePlayerAppearanceCatalog(bootstrapContentRegistry())!;
function model(): CharacterScreenModel {
  return { playerId: 'self', displayName: 'Mara', appearance, appearanceCatalog: catalog,
    baseAttributes: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 }, resolvedAttributes: { str: 12, dex: 10, con: 10, int: 10, wis: 10, cha: 10 },
    health: 8000, maxHealth: 10000, mana: 5000, maxMana: 10000, vigour: 9000, maxVigour: 10000,
    tracks: [{ track: 'combat', experience: 9007199254740993n }], effects: [{ kind: 'rested', name: 'Rested', seconds: 372 }],
    equipment: EQUIPMENT_SLOTS.map(slot => ({ slot: slot.index, itemKind: 'wood', quantity: 3, durability: 17, lit: false })) };
}
function fixture(setAppearance = vi.fn<(_: CharacterScreenModel['appearance']) => void | Promise<void>>(), width = 640, height = 400, chapter: CharacterChapter = 'look') {
  const drawDoll = vi.fn(), drawItem = vi.fn(), navigate = vi.fn(), openSkills = vi.fn(), close = vi.fn();
  const screen = new CharacterScreen(art, { setAppearance }, drawDoll, drawItem, { onNavigate: navigate, onOpenSkills: openSkills, onClose: close }); screens.push(screen);
  screen.open(chapter); screen.update(model()); screen.setBounds(progressionWindowRect(width, height), width, height); screen.focus();
  const node = (id: string) => { screen.root.arrange(); return screen.root.entries().find(entry => entry.element.id === id)!.element; };
  const press = (id: string) => { screen.root.focus.set(node(id)); screen.root.key({ key: 'Enter' }); };
  const point = (id: string) => { const element = node(id); screen.root.focus.set(element); screen.root.arrange(); return { x: element.clip.x + element.clip.width / 2, y: element.clip.y + element.clip.height / 2 }; };
  return { screen, node, press, point, drawDoll, drawItem, navigate, openSkills, close, setAppearance };
}
type Registry = ReturnType<typeof bootstrapContentRegistry>;
/** The registry with one item more or changed; without a maximum the item never wears. */
function registryWith(id: string, max: number | undefined): Registry {
  const bootstrap = bootstrapContentRegistry(), source = bootstrap.items.get('item:iron_axe')!, items = new Map(bootstrap.items);
  items.set(id, { ...source, id, durability: max === undefined ? undefined : { ...source.durability!, max } } as typeof source);
  return { ...bootstrap, items };
}
const pixels = (context: ReturnType<ReturnType<typeof createCanvas>['getContext']>, width: number, height: number) => Buffer.from(context.getImageData(0, 0, width, height).data);
/** The wear bar as the one slot painter draws it, laid once over a picture of the same thing without wear. A bar that is
 * missing or stands elsewhere gives another picture; one painted twice in the same place shows in `strokes` only. */
const withBar = (context: unknown, rect: { x: number; y: number; width: number; height: number }, wear: number, count: number | null = null) =>
  paintLookSlotOver(context as CanvasRenderingContext2D, rect, { quality: 'common', hasItem: true, wear, count });
/** Counts how often something is painted on a picture. */
const strokes = (context: ReturnType<ReturnType<typeof createCanvas>['getContext']>) => {
  const spies = [vi.spyOn(context, 'drawImage'), vi.spyOn(context, 'fillRect')]; return () => spies.reduce((sum, spy) => sum + spy.mock.calls.length, 0);
};
const hair = (kind: string) => `look.hairKind.${kind}`, nextHair = hair('quiff'), black = 'look.hairColour.black';
describe('production retained character adapter', () => {
  it('keeps full frame bounds inside compact and wide viewports', () => {
    expect(progressionWindowRect(800, 500)).toEqual({ x: 60, y: 55, width: 680, height: 390 });
    for (const [width, height] of [[320, 180], [360, 270], [800, 500]]) { const r = progressionWindowRect(width!, height!); expect(r.x).toBeGreaterThanOrEqual(0); expect(r.y).toBeGreaterThanOrEqual(0); expect(r.x + r.width).toBeLessThanOrEqual(width!); expect(r.y + r.height).toBeLessThanOrEqual(height!); }
  });
  it('bounds the progression frame at viewport edges and keeps normal layouts byte-for-byte equivalent', () => {
    for (const [width, height] of [[0, 0], [8, 8], [12, 12], [320, 180], [340, 250], [352, 262], [1280, 720]]) {
      const frame = progressionWindowRect(width!, height!);
      expect(frame.width).toBeGreaterThanOrEqual(0); expect(frame.height).toBeGreaterThanOrEqual(0);
      expect(frame.x).toBeGreaterThanOrEqual(0); expect(frame.y).toBeGreaterThanOrEqual(0);
      expect(frame.x + frame.width).toBeLessThanOrEqual(width!); expect(frame.y + frame.height).toBeLessThanOrEqual(height!);
    }
    for (const width of [352, 360, 480, 680, 800]) for (const height of [262, 270, 390, 500]) {
      const windowWidth = Math.min(680, Math.max(340, width - 12)), windowHeight = Math.min(390, Math.max(250, height - 12));
      expect(progressionWindowRect(width, height)).toEqual({ x: Math.round((width - windowWidth) / 2), y: Math.round((height - windowHeight) / 2), width: windowWidth, height: windowHeight });
    }
  });
  it('issues one appearance command on release and keeps focus/draft across authority updates and resize', () => {
    const f = fixture(), root = f.screen.root, button = f.node(nextHair), p = f.point(nextHair);
    root.pointer({ type: 'down', point: p, pointerId: 1, button: 0 }); expect(f.setAppearance).not.toHaveBeenCalled();
    root.pointer({ type: 'up', point: p, pointerId: 1, button: 0 }); expect(f.setAppearance).toHaveBeenCalledExactlyOnceWith({ ...appearance, hairKind: 'quiff' });
    f.screen.update({ ...model(), health: 9000 }); f.screen.setBounds(progressionWindowRect(360, 270), 360, 270);
    expect(f.node(nextHair)).toBe(button); expect(root.focus.current).toBe(button); expect(root.scale).toBe(1);
    expect(f.node('look.heading.Hair').label).toBe('Hair: Quiff');
    root.pointer({ type: 'down', point: f.point(nextHair), pointerId: 2, button: 0 }); root.pointer({ type: 'cancel', point: f.point(nextHair), pointerId: 2, button: 0 }); expect(f.setAppearance).toHaveBeenCalledOnce();
  });
  it('rolls back a rejected current preview to latest authority, while ignoring superseded rejections', async () => {
    const rejects: ((reason: Error) => void)[] = [];
    const set = vi.fn<(_: CharacterScreenModel['appearance']) => Promise<void>>(() => new Promise<void>((_resolve, reject) => rejects.push(reject)));
    const f = fixture(set); f.press(nextHair); f.press(hair('crest'));
    rejects[0]!(new Error('older rejected')); await Promise.resolve();
    expect(f.node('look.heading.Hair').label).toBe('Hair: Crest');
    f.screen.update({ ...model(), appearance: { ...appearance, hairKind: 'twin_braids' } });
    rejects[1]!(new Error('latest rejected')); await Promise.resolve();
    expect(f.node('look.heading.Hair').label).toBe('Hair: Twin braids');
    f.press(hair('mop')); expect(set).toHaveBeenLastCalledWith(appearance);
  });
  it('follows external appearance authority when no preview is pending', () => {
    const f = fixture();
    const next = { ...appearance, hairKind: 'crest' };
    f.screen.update({ ...model(), appearance: next });
    f.press(black);
    expect(f.setAppearance).toHaveBeenLastCalledWith({ ...next, hairColour: 'black' });
  });
  it('follows later authority after rejecting the latest preview even when an older request succeeds', async () => {
    const requests: { resolve: () => void; reject: (error: Error) => void }[] = [];
    const set = vi.fn<(_: CharacterScreenModel['appearance']) => Promise<void>>(() => new Promise<void>((resolve, reject) => requests.push({ resolve, reject })));
    const f = fixture(set); f.press(nextHair); f.press(hair('crest'));
    requests[1]!.reject(new Error('latest refused')); await Promise.resolve();
    requests[0]!.resolve(); await Promise.resolve();
    const accepted = set.mock.calls[0]![0];
    f.screen.update({ ...model(), appearance: accepted }); f.press(black);
    expect(set).toHaveBeenLastCalledWith({ ...accepted, hairColour: 'black' });
  });
  it('preserves pending intent through old acceptance and echoes, then follows later settled authority', async () => {
    const requests: { resolve: () => void; reject: (error: Error) => void }[] = [];
    const set = vi.fn<(_: CharacterScreenModel['appearance']) => Promise<void>>(() => new Promise<void>((resolve, reject) => requests.push({ resolve, reject })));
    const f = fixture(set); f.press(nextHair); f.press(hair('crest'));
    const newest = set.mock.calls[1]![0];
    requests[0]!.resolve(); await Promise.resolve();
    f.screen.update({ ...model(), appearance: set.mock.calls[0]![0] });
    vi.stubGlobal('document', { createElement: () => createCanvas(1, 1) });
    const paint = () => { f.drawDoll.mockClear(); f.screen.draw(createCanvas(640,400).getContext('2d') as unknown as CanvasRenderingContext2D); return f.drawDoll.mock.calls[0]![1]; };
    expect(paint()).toEqual(newest);
    requests[1]!.resolve(); await Promise.resolve();
    f.screen.update({ ...model(), health: 9000 }); expect(paint()).toEqual(newest);
    f.screen.update({ ...model(), appearance: newest }); expect(paint()).toEqual(newest);
    const external = { ...appearance, hairKind: 'twin_braids' };
    f.screen.update({ ...model(), appearance: external }); expect(paint()).toEqual(external);
  });
  it('reconciles a settled request with a differing authoritative result', async () => {
    let resolve!: () => void;
    const f = fixture(vi.fn(() => new Promise<void>(accept => { resolve = accept; })));
    f.press(nextHair); resolve(); await Promise.resolve();
    const authoritative = { ...appearance, hairKind: 'twin_braids' };
    f.screen.update({ ...model(), appearance: authoritative }); f.press(black);
    expect(f.setAppearance).toHaveBeenLastCalledWith({ ...authoritative, hairColour: 'black' });
  });
  it('ignores previous-player completions while the new player has pending intent', async () => {
    const requests: { resolve: () => void; reject: (error: Error) => void }[] = [];
    const set = vi.fn<(_: CharacterScreenModel['appearance']) => Promise<void>>(() => new Promise<void>((resolve,reject) => requests.push({resolve,reject})));
    const f = fixture(set); f.press(nextHair);
    const other = { ...model(), playerId: 'other', appearance: { ...appearance, hairKind: 'unknown_hair' } };
    f.screen.update(other); f.press(nextHair); const pending = set.mock.calls[1]![0];
    requests[0]!.reject(new Error('previous player')); await Promise.resolve();
    f.screen.update({ ...other, health: 9000 }); f.press(black);
    expect(set).toHaveBeenLastCalledWith({ ...pending, hairColour: 'black' });
  });
  it('ignores a stale failure after authority acknowledges a newer request', async () => {
    const rejects: ((error: Error) => void)[] = [];
    const set = vi.fn<(_: CharacterScreenModel['appearance']) => Promise<void>>(() => new Promise<void>((_resolve,reject) => rejects.push(reject)));
    const f = fixture(set); f.press(nextHair); f.press(hair('crest'));
    const accepted = set.mock.calls[1]![0];
    f.screen.update({ ...model(), appearance: accepted });
    rejects[0]!(new Error('old refused')); rejects[1]!(new Error('late transport failure after snapshot')); await Promise.resolve();
    const external = { ...appearance, hairKind: 'twin_braids' };
    f.screen.update({ ...model(), appearance: external }); f.press(black);
    expect(set).toHaveBeenLastCalledWith({ ...external, hairColour: 'black' });
  });
  it('preserves the default slot durability renderer when content is not overridden', () => {
    vi.stubGlobal('document', { createElement: () => createCanvas(1, 1) });
    const slotOf = (registry?: Registry) => {
      const root = new UiRoot({ art, scale: 1 }), slot = uiSlot({ stack: { itemKind: 'axe', quantity: 1 }, ...(registry ? { contentRegistry: () => registry } : {}) });
      root.mount(slot); root.resize(28, 31); root.arrange();
      const context = createCanvas(28, 31).getContext('2d');
      try { root.drawInContext(context as unknown as CanvasRenderingContext2D); return { context, rect: { ...slot.rect } }; } finally { root.dispose(); }
    };
    // An unused axe has a full bar: exactly what the slot of an axe that never wears is short of.
    const drawn = pixels(slotOf().context, 28, 31), bare = slotOf(registryWith('item:axe', undefined));
    expect(pixels(bare.context, 28, 31).equals(drawn)).toBe(false);
    withBar(bare.context, bare.rect, 1); expect(pixels(bare.context, 28, 31).equals(drawn)).toBe(true);
  });
  it('paints worn equipment content once through the authoritative renderer', () => {
    vi.stubGlobal('document', { createElement: () => createCanvas(1, 1) });
    const paint = (quantity: number, registry?: Registry) => {
      const drawItem = vi.fn(), screen = new CharacterScreen(art, { setAppearance: vi.fn() }, vi.fn(), drawItem, {}, registry && (() => registry)); screens.push(screen);
      screen.open('character'); screen.update({ ...model(), equipment: [{ slot: 0, itemKind: 'axe', quantity, durability: 17, lit: false }] });
      screen.setBounds(progressionWindowRect(640, 400), 640, 400); screen.root.focus.set(null); screen.root.arrange();
      const context = createCanvas(640, 400).getContext('2d'), painted = strokes(context); screen.draw(context as unknown as CanvasRenderingContext2D);
      return { context, drawItem, strokes: painted(), bounds: screen.root.entries().find(entry => entry.element.id === 'character.equipment.slot.0')!.element.rect };
    };
    const worn = paint(3), { context, drawItem, bounds } = worn, bare = paint(1, registryWith('item:axe', undefined));
    // The custom renderer draws only the icon, into the slot's icon well; the slot draws the one wear bar and the count.
    expect(pixels(bare.context, 640, 400).equals(pixels(context, 640, 400))).toBe(false);
    // Bar and count are one finished picture, painted once.
    expect(worn.strokes).toBe(bare.strokes + 1);
    withBar(bare.context, bounds, 17 / bootstrapContentRegistry().items.get('item:axe')!.durability!.max, 3);
    expect(pixels(bare.context, 640, 400).equals(pixels(context, 640, 400))).toBe(true);
    expect(drawItem).toHaveBeenCalledExactlyOnceWith(expect.anything(), uiSlotIconRect(bounds), expect.objectContaining({ itemKind: 'axe', quantity: 3, durability: 17, lit: false }));
  });
  it('reads equipment wear from the live registry for items only published or Studio content defines', () => {
    expect(bootstrapContentRegistry().items.has('item:studio_blade')).toBe(false);
    vi.stubGlobal('document', { createElement: () => createCanvas(1, 1) });
    const paint = (registry?: Registry) => {
      const screen = new CharacterScreen(art, { setAppearance: vi.fn() }, vi.fn(), vi.fn(), {}, registry && (() => registry)); screens.push(screen);
      screen.open('character'); screen.update({ ...model(), equipment: [{ slot: 0, itemKind: 'studio_blade', quantity: 1, durability: 25, lit: true }] });
      screen.setBounds(progressionWindowRect(640, 400), 640, 400); screen.root.arrange();
      const context = createCanvas(640, 400).getContext('2d'); screen.draw(context as unknown as CanvasRenderingContext2D);
      return { context, bounds: screen.root.entries().find(entry => entry.element.id === 'character.equipment.slot.0')!.element.rect };
    };
    // The bootstrap fallback knows nothing of the Studio-only blade; the live registry gives it a wear bar.
    const unknown = paint(), live = pixels(paint(registryWith('item:studio_blade', 100)).context, 640, 400);
    expect(pixels(unknown.context, 640, 400).equals(pixels(paint(registryWith('item:studio_blade', undefined)).context, 640, 400))).toBe(true);
    expect(pixels(unknown.context, 640, 400).equals(live)).toBe(false);
    withBar(unknown.context, unknown.bounds, .25); expect(pixels(unknown.context, 640, 400).equals(live)).toBe(true);
  });
  it('cancels stale player gestures and clears pending preview across disconnect/reconnect', async () => {
    let reject!: (error: Error) => void;
    const f = fixture(vi.fn(() => new Promise<void>((_resolve, fail) => { reject = fail; })));
    f.press(nextHair); const p = f.point(nextHair); f.screen.root.pointer({ type: 'down', point: p, pointerId: 2, button: 0 });
    f.screen.update(null); expect(f.screen.active).toBe(false); const root = f.screen.root;
    f.screen.update({ ...model(), playerId: 'new' }); f.screen.setBounds(progressionWindowRect(640, 400), 640, 400); f.screen.open('look'); f.screen.focus();
    f.screen.root.pointer({ type: 'up', point: p, pointerId: 2, button: 0 }); expect(f.setAppearance).toHaveBeenCalledOnce();
    reject(new Error('old connection')); await Promise.resolve(); expect(f.screen.root).toBe(root); expect(f.screen.active).toBe(true);
    f.press(nextHair); expect(f.setAppearance).toHaveBeenLastCalledWith({ ...appearance, hairKind: 'quiff' });
  });
  it('paints authoritative equipment through the existing read-only renderer and real portrait callback', () => {
    const f = fixture(undefined, 640, 400, 'character'); f.screen.root.focus.set(null); f.screen.root.arrange();
    vi.stubGlobal('document', { createElement: () => createCanvas(1, 1) });
    f.screen.draw(createCanvas(640, 400).getContext('2d') as unknown as CanvasRenderingContext2D);
    expect(f.drawDoll).toHaveBeenCalled(); expect(f.drawDoll.mock.calls[0]![1]).toEqual(appearance);
    expect(f.drawItem).toHaveBeenCalledTimes(11); expect(f.drawItem.mock.calls.map(call => call[2].slot).sort()).toEqual(EQUIPMENT_SLOTS.map(slot => slot.index).sort());
    expect(f.drawItem.mock.calls[0]![2]).toMatchObject({ quantity: 3, durability: 17, lit: false });
    const slots = f.screen.root.entries().filter(entry => entry.element.kind === 'slot'); expect(slots).toHaveLength(11);
    expect(slots.every(entry => !entry.element.focusable)).toBe(true);
  });
  it('delegates navigation/close and preserves compact scrolling and long labels', () => {
    const f = fixture(undefined, 320, 180, 'character'); f.screen.update({ ...model(), displayName: 'A very long character name '.repeat(3), effects: [{ kind: 'long', name: 'A long effect '.repeat(10), seconds: 9 }] }); f.screen.root.arrange();
    expect(f.node('character.content').scroll.maxY).toBeGreaterThan(0);
    expect(f.screen.root.entries().filter(entry => entry.element.kind === 'tab').map(entry => entry.element.id)).toEqual(['book.tab.character', 'book.tab.look', 'book.tab.skills', 'book.tab.quests', 'book.tab.statistics', 'book.tab.standing']);
    f.press('book.tab.skills'); expect(f.navigate).toHaveBeenCalledExactlyOnceWith('skills'); f.press('character.profession.magic'); expect(f.openSkills).toHaveBeenCalledExactlyOnceWith('magic');
    expect(characterUnspentSkillPoints({ tracks: [{ track: 'farming', experience: 1200n, spentPoints: 2, bonusPoints: 1 }] })).toBe(3);
    f.press('book.tab.statistics'); expect(f.navigate).toHaveBeenLastCalledWith('statistics');
    f.screen.root.key({ key: 'Escape' }); expect(f.close).toHaveBeenCalledOnce();
  });
  it('ignores key auto-repeat and gives a primary touch sole ownership of an appearance gesture', () => {
    const f = fixture(undefined, 390, 797), root = f.screen.root;
    f.press(nextHair); root.key({ key: 'Enter', repeat: true }); expect(f.setAppearance).toHaveBeenCalledOnce();
    const point = f.point(hair('crest')), focused = root.focus.current;
    root.pointer({ type: 'down', point, pointerId: 1, button: 0, pointerType: 'touch', isPrimary: true });
    const close = root.entries().find(entry => entry.element.label === 'Close book')!.element;
    const other = { x: close.clip.x + 5, y: close.clip.y + 5 };
    root.pointer({ type: 'down', point: other, pointerId: 2, button: 0, pointerType: 'touch', isPrimary: false });
    expect(root.focus.current).toBe(focused);
    root.pointer({ type: 'up', point: other, pointerId: 2, button: 0, pointerType: 'touch', isPrimary: false }); expect(f.close).not.toHaveBeenCalled();
    // Nothing scrolls here: a finger that slides off the picture chooses nothing.
    const moved = { x: point.x, y: point.y - 60 };
    root.pointer({ type: 'move', point: moved, pointerId: 1, button: 0, pointerType: 'touch', isPrimary: true });
    root.pointer({ type: 'up', point: moved, pointerId: 1, button: 0, pointerType: 'touch', isPrimary: true });
    expect(f.setAppearance).toHaveBeenCalledOnce();
  });
  it.each([1, 2, 3])('renders compact/wide layouts at UI scale %s and fractional DPR', scale => {
    vi.stubGlobal('document', { createElement: () => createCanvas(1, 1) });
    for (const [width, height] of [[480, 270], [640, 400]]) {
      const f = fixture(undefined, width!, height!);
      const canvas = createCanvas(Math.round(width! * scale * 1.25), Math.round(height! * scale * 1.25)), context = canvas.getContext('2d');
      context.scale(scale * 1.25, scale * 1.25); f.screen.draw(context as unknown as CanvasRenderingContext2D);
      const button = f.node(nextHair); expect(button.clip.height).toBe(button.rect.height); expect(button.clip.width).toBe(button.rect.width);
      for (const { element } of f.screen.root.entries()) if (element.kind === 'text') {
        expect(UI_TEXT_METRICS[element.props['role'] as keyof typeof UI_TEXT_METRICS].font).toBe('body');
      }
    }
  });
  it('keeps the latest rapid click even if the final request settles while an intermediate echo is still in the snapshot', async () => {
    const requests: { resolve: () => void; reject: (error: Error) => void }[] = [];
    const set = vi.fn<(_: CharacterScreenModel['appearance']) => Promise<void>>(() => new Promise<void>((resolve, reject) => requests.push({ resolve, reject })));
    const f = fixture(set);
    f.press(nextHair);
    f.press(hair('crest'));
    const first = set.mock.calls[0]![0];
    const second = set.mock.calls[1]![0];
    requests[0]!.resolve();
    f.screen.update({ ...model(), appearance: first });
    requests[1]!.resolve();
    await Promise.resolve();
    // Snapshot still carries the intermediate echo `first` on the tick after request 2 settled.
    f.screen.update({ ...model(), appearance: first, health: 8500 });
    vi.stubGlobal('document', { createElement: () => createCanvas(1, 1) });
    f.drawDoll.mockClear();
    f.screen.draw(createCanvas(640, 400).getContext('2d') as unknown as CanvasRenderingContext2D);
    expect(f.drawDoll.mock.calls[0]![1]).toEqual(second);
  });
});
