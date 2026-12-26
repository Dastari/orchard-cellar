import { createCanvas, loadImage } from '@napi-rs/canvas';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ItemStack, SlotRestriction } from '@orchard/sim';
import { bootstrapContentRegistry } from '@orchard/sim/content/bootstrap-registry';
import { frameRestrictions } from '@orchard/sim/content/frame-runtime';
import { EQUIPMENT_SLOT_RESTRICTIONS } from '@orchard/sim/inventory-layout';
import { BOOTSTRAP_ITEM_CONTAINER_CONTENT, itemDefinition, itemPolicyResolver, slotAcceptsItem } from '@orchard/sim/item-containers';
import { UiRoot } from '../runtime/root.js';
import { UiElement } from '../runtime/element.js';
import { uiFixed } from '../layout/box.js';
import { scrollUiElement } from '../layout/scroll.js';
import type { LoadedAsset } from '../../assets.js';
import { uiDurabilityFraction } from '../../item-durability.js';
import { uiInventorySlotTone } from '../../design-system/inventory.js';
import { lookPictures } from './look-pen.js';
import { LOOK_CALM_SILHOUETTE, LOOK_SILHOUETTE, LOOK_SPILL, paintLookSlotFace, paintLookSlotOver, slotCountText, slotRestText, type LookSlot } from './slot-look.js';
import { UiInventoryController, type UiInventoryModel } from '../runtime/inventory.js';
import { uiTestArt, uiTestAsset } from '../lab/testing/art.js';
import { uiAdoptSlot, uiItemFrame, uiRest, uiSetSlotState, uiSlot, uiSlotIconRect, uiSlotView, uiInventoryGrid, type UiSlotOptions, type UiSlotState } from './inventory.js';
import { uiSlotArt, uiSlotArtPolicy } from './slot-art.js';
import { uiSlotAcceptsItem, uiSlotRestrictionFromRules, uiSlotRulesFromRestriction, type UiSlotRules } from './slot-rules.js';

const registry = bootstrapContentRegistry();
const policy = itemPolicyResolver(registry);
const itemKinds = [...registry.items.values()].map(({ id }) => id.slice('item:'.length));

describe('slot rules mirror the authority', () => {
  const restrictions: SlotRestriction[] = [
    ...[...registry.frames.values()].flatMap((frame) => Object.values(frameRestrictions(frame, registry))),
    ...Object.values(EQUIPMENT_SLOT_RESTRICTIONS),
    { rejectedKinds: ['wood'] }, { rejectedTags: ['item.tool'] },
    { acceptedKinds: ['wood', 'coal'], rejectedKinds: ['coal'] },
    { requiredTags: ['item.tool'], rejectedTags: ['tool.farming.cultivate'] },
  ];

  it('round-trips every authored restriction', () => {
    for (const restriction of restrictions) {
      expect(uiSlotRestrictionFromRules(uiSlotRulesFromRestriction(restriction)!)).toEqual(restriction);
    }
    expect(uiSlotRulesFromRestriction(undefined)).toBeUndefined();
  });

  it('accepts exactly what the server rule accepts, for every restriction and every item', () => {
    for (const restriction of [undefined, ...restrictions]) {
      const container = { id: 'slot', capacity: 1, slots: [null], ...(restriction ? { restrictions: { 0: restriction } } : {}) };
      const rules = uiSlotRulesFromRestriction(restriction);
      for (const itemKind of [...itemKinds, 'not_an_item']) {
        expect(uiSlotAcceptsItem(rules, itemKind, policy), `${JSON.stringify(restriction)} ${itemKind}`)
          .toBe(slotAcceptsItem(container, 0, itemKind, policy));
      }
    }
  });

  it('lets deny lists win, by item and by item type', () => {
    const rules: UiSlotRules = { allowItems: ['wood', 'coal', 'hoe'], denyItems: ['coal'], denyTags: ['tool.farming.cultivate'] };
    expect(uiSlotAcceptsItem(rules, 'wood', policy)).toBe(true);
    expect(uiSlotAcceptsItem(rules, 'coal', policy)).toBe(false);
    expect(uiSlotAcceptsItem(rules, 'hoe', policy)).toBe(false);
    expect(uiSlotAcceptsItem({ readOnly: true }, 'wood', policy)).toBe(false);
  });
});

describe('slot component art and unpainted state', () => {
  const stack: ItemStack = { itemKind: 'wood', quantity: 7 };
  const artwork = { wood: uiTestAsset('item_cf_wood', 'props') };
  const render = async (options: UiSlotOptions, change?: UiSlotState) => {
    const root = new UiRoot({ art: await uiTestArt(), scale: 1 }); root.resize(28, 31);
    const slot = uiSlot(options); root.mount(slot); if (change) uiSetSlotState(slot, change);
    const canvas = createCanvas(28, 31); root.draw(canvas.getContext('2d') as unknown as CanvasRenderingContext2D, 0);
    const pixels = canvas.toBuffer('image/png'); root.dispose(); return pixels;
  };

  it('draws the same icon through a UiSlotArt as through the artwork shorthand', async () => {
    const baseline = await render({ stack, artwork });
    expect(await render({ stack: { itemKind: 'blank', quantity: 1 } })).not.toEqual(baseline);
    expect(await render({ stack, art: uiSlotArt({ artwork }) })).toEqual(baseline);
    expect(await render({ stack, art: uiSlotArt({ artwork: () => artwork }) })).toEqual(baseline);
    expect(await render({ stack, art: uiSlotArt({ artwork, iconAnimation: () => 'base', contentRegistry: () => registry }) }))
      .toEqual(await render({ stack, artwork, iconAnimation: () => 'base', contentRegistry: () => registry }));
  });

  it('keeps the look for rules, drag and pending, which have no approved paint', async () => {
    const baseline = await render({ stack, artwork });
    expect(await render({ stack, artwork, rules: { denyItems: ['wood'] }, drag: { source: true, target: false }, state: { pending: true } })).toEqual(baseline);
    expect(await render({ placeholder: { icon: { lucide: 'lock' } } })).toEqual(await render({}));
    // A state change repaints: re-enabling a disabled slot restores the ordinary face, and selected is the classic corners.
    expect(await render({ stack, artwork, state: { enabled: false } }, { pending: true })).toEqual(baseline);
    expect(await render({ stack, artwork }, { enabled: false })).toEqual(await render({ stack, artwork, state: { enabled: false } }));
    expect(await render({ stack, artwork, state: { selected: true } })).toEqual(await render({ stack, artwork, selected: true }));
    expect(await render({ stack, artwork, state: { selected: true } })).not.toEqual(baseline);
  });

  it('refuses the variants whose looks await approval', () => {
    expect(() => uiSlot({ variant: 'inline' })).toThrow('awaits owner approval');
    expect(() => uiSlot({ variant: 'well' })).toThrow('awaits owner approval');
    expect(() => uiSlot({ variant: 'slot' })).not.toThrow();
  });
});

// The approved look (owner decision 2026-12-26, wiki Roadmap/Slots and Bar New Look, option B). Each oracle paints the
// state that the sheet shows with the slot painter itself, so these tests hold which state a slot asks for; the pictures
// of the sheet are pinned by the screenshots of the kit.
describe('approved slot states', () => {
  const r = { x: 0, y: 0, width: 28, height: 31 };
  const tea: ItemStack = { itemKind: 'orchard_tea', quantity: 3 };
  // Item art as the approval render loaded it: props for ground sprites, ui for icons.
  const asset = (kind: string) => { const name = itemDefinition(kind)!.iconKey!; return uiTestAsset(name, name.startsWith('item_') || name.startsWith('prop_') ? 'props' : 'ui'); };
  const art = { iron_ore: asset('iron_ore'), pickaxe: asset('pickaxe'), wood: asset('wood'), orchard_tea: asset('orchard_tea') };
  const paintRoot = async (element: UiElement, size = { width: 28, height: 31 }) => {
    const root = new UiRoot({ art: await uiTestArt(), scale: 1 }); root.resize(size.width, size.height); root.mount(element);
    const canvas = createCanvas(size.width, size.height); root.draw(canvas.getContext('2d') as unknown as CanvasRenderingContext2D, 0);
    const pixels = canvas.toBuffer('image/png'); root.dispose(); return pixels;
  };
  const slotPixels = (options: UiSlotOptions) => paintRoot(uiSlot(options));
  const oracle = (paint: (context: CanvasRenderingContext2D) => void) => paintRoot(new UiElement({ kind: 'oracle', style: { width: uiFixed(28), height: uiFixed(31) },
    paint(_element, { context }) { paint(context); } }));
  const icon = (context: CanvasRenderingContext2D, asset: LoadedAsset, alpha: number) => {
    const source = uiItemFrame(asset)!, well = uiSlotIconRect(r), fit = Math.min(well.width / source.width, well.height / source.height);
    const width = Math.max(1, Math.round(source.width * fit)), height = Math.max(1, Math.round(source.height * fit));
    context.save(); context.imageSmoothingEnabled = false; context.globalAlpha *= alpha;
    context.drawImage(asset.image, source.x, source.y, source.width, source.height, well.x + Math.round((well.width - width) / 2), well.y + Math.round((well.height - height) / 2), width, height); context.restore();
  };
  const look = (context: CanvasRenderingContext2D, view: Partial<LookSlot>, item?: LoadedAsset, alpha = 1) => {
    const slot: LookSlot = { quality: 'common', hasItem: item !== undefined, ...view };
    paintLookSlotFace(context, r, slot); if (item) icon(context, item, alpha); paintLookSlotOver(context, r, slot);
  };

  it('paints disabled in iron with the item at 50% and its count', async () => {
    const empty = await oracle(context => look(context, { grey: true }));
    expect(await slotPixels({ state: { enabled: false } })).toEqual(empty);
    const withItem = await oracle(context => look(context, { grey: true, count: 5 }, art.iron_ore, .5));
    expect(await slotPixels({ artwork: art, stack: { itemKind: 'iron_ore', quantity: 5 }, state: { enabled: false } })).toEqual(withItem);
    // Every way a slot is disabled paints the one approved face: the legacy option, the cell flag and setDisabled.
    expect(await slotPixels({ artwork: art, stack: { itemKind: 'iron_ore', quantity: 5 }, disabled: true })).toEqual(withItem);
    const external = uiSlot({ artwork: art, stack: { itemKind: 'iron_ore', quantity: 5 } }); external.setDisabled(true);
    expect(await paintRoot(external)).toEqual(withItem);
    // Iron replaces the item's quality, and a disabled tool still shows its wear.
    const worn = uiDurabilityFraction('pickaxe', 10)!;
    expect(worn).toBeGreaterThan(0); expect(worn).toBeLessThan(.2);
    expect(await slotPixels({ artwork: art, stack: { itemKind: 'pickaxe', quantity: 1, durability: 10 }, state: { enabled: false } }))
      .toEqual(await oracle(context => look(context, { grey: true, wear: worn }, art.pickaxe, .5)));
  });

  it('paints locked in iron with a lock, in the corner over an item', async () => {
    expect(await slotPixels({ state: { locked: { reason: 'Needs Smithing 3' } } })).toEqual(await oracle(context => look(context, { grey: true, locked: true })));
    expect(await slotPixels({ artwork: art, stack: { itemKind: 'pickaxe', quantity: 1 }, state: { locked: { reason: 'Needs Mining 2' } } }))
      .toEqual(await oracle(context => look(context, { grey: true, locked: true, wear: uiDurabilityFraction('pickaxe', undefined)! }, art.pickaxe, .5)));
    // A locked slot hides any placeholder under its mark.
    expect(await slotPixels({ placeholder: 'main_hand', state: { locked: { reason: 'Needs a level' } } })).toEqual(await slotPixels({ state: { locked: { reason: 'Needs a level' } } }));
    // Under the pointer it shows the red ring and the cross (S4: a locked slot is hovered although it takes no input).
    const onPress = vi.fn(), locked = uiSlot({ state: { locked: { reason: 'Needs a pack' } }, onPress });
    const root = new UiRoot({ art: await uiTestArt(), scale: 1 }); root.resize(28, 31); root.mount(locked); root.arrange();
    root.pointer({ type: 'move', point: { x: 14, y: 15 }, pointerId: 1, button: -1 });
    expect(root.input.hovered).toBe(locked);
    const canvas = createCanvas(28, 31); root.draw(canvas.getContext('2d') as unknown as CanvasRenderingContext2D, 0);
    expect(canvas.toBuffer('image/png')).toEqual(await oracle(context => look(context, { grey: true, locked: true, mark: 'refuse' })));
    root.pointer({ type: 'down', point: { x: 14, y: 15 }, pointerId: 1, button: 0 }); root.pointer({ type: 'up', point: { x: 14, y: 15 }, pointerId: 1, button: 0 });
    expect(onPress).not.toHaveBeenCalled();
    // Unlocked, it is hovered and pressed as usual; a merely disabled slot is not hovered (no approved hover look).
    uiSetSlotState(locked, { enabled: false }); root.arrange(); root.pointer({ type: 'move', point: { x: 13, y: 15 }, pointerId: 1, button: -1 });
    expect(root.input.hovered).not.toBe(locked);
    uiSetSlotState(locked, undefined); root.arrange(); root.pointer({ type: 'move', point: { x: 14, y: 15 }, pointerId: 1, button: -1 });
    expect(root.input.hovered).toBe(locked);
    root.dispose();
  });

  it('paints an item placeholder as a flat silhouette of that item\'s art, only while the slot is empty (03 A)', async () => {
    const silhouette = (asset: LoadedAsset) => oracle(context => {
      look(context, {});
      const source = uiItemFrame(asset)!, well = uiSlotIconRect(r), fit = Math.min(well.width / source.width, well.height / source.height);
      const width = Math.max(1, Math.round(source.width * fit)), height = Math.max(1, Math.round(source.height * fit));
      const tmp = createCanvas(width, height), t = tmp.getContext('2d');
      t.imageSmoothingEnabled = false; t.drawImage(asset.image as never, source.x, source.y, source.width, source.height, 0, 0, width, height);
      t.globalCompositeOperation = 'source-in'; t.fillStyle = LOOK_SILHOUETTE.ink; t.fillRect(0, 0, width, height);
      context.save(); context.globalAlpha *= LOOK_SILHOUETTE.alpha; context.drawImage(tmp as never, well.x + Math.round((well.width - width) / 2), well.y + Math.round((well.height - height) / 2)); context.restore();
    });
    expect(await slotPixels({ artwork: art, placeholder: { item: 'iron_ore' } })).toEqual(await silhouette(art.iron_ore));
    expect(await slotPixels({ art: uiSlotArt({ artwork: art }), placeholder: { item: 'wood' } })).toEqual(await silhouette(art.wood));
    expect(await slotPixels({ artwork: art, placeholder: { item: 'wood' }, stack: { itemKind: 'iron_ore', quantity: 2 } })).toEqual(await slotPixels({ artwork: art, stack: { itemKind: 'iron_ore', quantity: 2 } }));
    // No art for the item: nothing to cut, so the slot stays plain.
    expect(await slotPixels({ placeholder: { item: 'iron_ore' } })).toEqual(await slotPixels({}));
  });

  it('shows on a drawing the piece it teaches, in brown ink on the sheet', async () => {
    const sheets = { drawing_uncommon: asset('drawing_uncommon'), travellers_pack: asset('travellers_pack'), apple: asset('apple') }, contentRegistry = () => registry;
    const sheet = (label?: string, artwork: Readonly<Record<string, LoadedAsset>> = sheets, itemKind = 'drawing_uncommon') => slotPixels({ artwork, contentRegistry, stack: { itemKind, quantity: 1, ...(label === undefined ? {} : { label }) } });
    const plain = await sheet(), drawn = await sheet('recipe:travellers_pack');
    expect(drawn).not.toEqual(plain);
    const pixels = async (png: typeof plain) => { const context = createCanvas(28, 31).getContext('2d'); context.drawImage(await loadImage(png), 0, 0); return context.getImageData(0, 0, 28, 31).data; };
    const paper = await pixels(plain), inked = await pixels(drawn), well = uiSlotIconRect(r), tones = new Set<number>(); let ink = 0;
    for (let y = 0; y < 31; y += 1) for (let x = 0; x < 28; x += 1) {
      const at = (y * 28 + x) * 4, [red, green, blue] = inked.subarray(at, at + 3) as unknown as [number, number, number];
      if (red === paper[at] && green === paper[at + 1] && blue === paper[at + 2]) continue;
      ink += 1; tones.add(red);
      // Only in its place above the measuring line, only darker than the paper, and always brown, whatever the colours of the piece are.
      expect(x >= well.x + 3 && x < well.x + 13 && y >= well.y + 2 && y < well.y + 12, `${x},${y}`).toBe(true);
      expect(red <= paper[at]! && green <= paper[at + 1]! && blue <= paper[at + 2]!, `${x},${y}`).toBe(true); expect(red >= green && green >= blue, `${x},${y}`).toBe(true);
    }
    // The light and dark of the piece are kept: it is a drawing, not a blot.
    expect(ink).toBeGreaterThan(40); expect(tones.size).toBeGreaterThan(4);
    // Nothing is drawn for a recipe that is gone, a picture that is not there yet, or anything that is no drawing.
    expect(await sheet('recipe:no_such_thing')).toEqual(plain); expect(await sheet('recipe:travellers_pack', { drawing_uncommon: sheets.drawing_uncommon })).toEqual(plain);
    expect(await sheet('recipe:travellers_pack', sheets, 'apple')).toEqual(await sheet(undefined, sheets, 'apple'));
  });

  it('paints a rest as a line that sinks through the glass with the time left, and nothing once it is over', async () => {
    const resting = (rest: LookSlot['rest']) => oracle(context => look(context, { quality: uiInventorySlotTone('orchard_tea'), count: 3, rest }, art.orchard_tea));
    const shade = (fraction: number) => resting(fraction > 0 ? { fraction } : null);
    for (const fraction of [.75, .3]) expect(await slotPixels({ artwork: art, stack: tea, cooldown: () => ({ fraction }) }), String(fraction)).toEqual(await shade(fraction));
    // The count stays in its corner beside the number of the seconds.
    const eight = await slotPixels({ artwork: art, stack: tea, cooldown: () => ({ fraction: .75, seconds: 7.2 }) });
    expect(eight).toEqual(await resting({ fraction: .75, seconds: 8 })); expect(eight).not.toEqual(await shade(.75));
    const ready = await slotPixels({ artwork: art, stack: tea });
    expect(ready).toEqual(await shade(0));
    for (const cooldown of [null, { fraction: 0 }, { fraction: -1 }]) expect(await slotPixels({ artwork: art, stack: tea, cooldown: () => cooldown })).toEqual(ready);
    expect(await slotPixels({ artwork: art, stack: tea, cooldown: () => ({ fraction: 4 }) })).toEqual(await shade(1));
    // An empty slot has no icon to shade.
    expect(await slotPixels({ cooldown: () => ({ fraction: .5 }) })).toEqual(await slotPixels({}));
  });

  it('keeps the 60% dimming, not the iron, for a busy slot that asks for it', async () => {
    const stack: ItemStack = { itemKind: 'iron_ore', quantity: 5 };
    const busy = uiSlot({ artwork: art, stack, disabledLook: 'dim' }); busy.setDisabled(true);
    const enabled = uiSlot({ artwork: art, stack });
    const dimmed = new UiElement({ kind: 'dimmed', style: { width: uiFixed(28), height: uiFixed(31) }, paint(element, paint) {
      paint.context.save(); paint.context.globalAlpha *= .6; enabled.hooks.paint!(element, paint); paint.context.restore(); } });
    expect(await paintRoot(busy)).toEqual(await paintRoot(dimmed));
    expect(busy.disabled).toBe(true);
    // The approved states still paint grey whatever the busy look.
    expect(await slotPixels({ artwork: art, stack, disabledLook: 'dim', state: { enabled: false } })).toEqual(await slotPixels({ artwork: art, stack, state: { enabled: false } }));
    expect(await slotPixels({ artwork: art, stack, disabledLook: 'dim', state: { locked: { reason: 'Locked' } } })).toEqual(await slotPixels({ artwork: art, stack, state: { locked: { reason: 'Locked' } } }));
  });

  it('scales the iron, the lock and the silhouette with larger slots', async () => {
    const md = { width: 56, height: 62 };
    const big = (options: UiSlotOptions) => paintRoot(uiSlot({ ...options, layout: { width: uiFixed(56), height: uiFixed(62) } }), md);
    const locked = await big({ state: { locked: { reason: 'Locked' } } });
    expect(locked).not.toEqual(await big({ state: { enabled: false } }));
    expect(await big({ artwork: art, placeholder: { item: 'iron_ore' } })).not.toEqual(await big({}));
  });
});

describe('the words and the clock of a slot', () => {
  it('writes counts in full up to 999 and short from there', () => {
    expect([2, 99, 999, 1000, 1240, 9999, 10_000, 123_456, 2_000_000].map(slotCountText)).toEqual(['2', '99', '999', '1k', '1.2k', '9.9k', '10k', '123k', '2M']);
  });
  it('rounds the time left up, so that 1 is the last second, and writes minutes from the second one on', () => {
    expect([.05, 1, 1.05, 7.2, 60, 60.05, 1200].map(slotRestText)).toEqual(['1', '1', '2', '8', '60', '2m', '20m']);
  });
  it('reads a rest from the clock of the world, without a number for a short pause', () => {
    expect(uiRest(100n, 100n, 40)).toBeNull(); expect(uiRest(120n, 100n, 40)).toBeNull();
    expect(uiRest(100n, 110n, 40)).toEqual({ fraction: .25, seconds: .5 });
    expect(uiRest(100n, 103n, 5)).toEqual({ fraction: .6 });
    // A rest longer than its own number of ticks (someone slowed it) starts full.
    expect(uiRest(100n, 180n, 40)).toEqual({ fraction: 1, seconds: 4 });
  });
});

describe('light and dark ground', () => {
  const scene = async (dark: boolean, options: UiSlotOptions) => {
    const slot = uiSlot(options), pane = new UiElement({ kind: 'pane', props: { ground: dark ? 'smoked' : 'paper' }, style: { width: uiFixed(28), height: uiFixed(31) }, children: [slot] });
    const root = new UiRoot({ art: await uiTestArt(), scale: 1 }); root.resize(28, 31); root.mount(pane);
    const canvas = createCanvas(28, 31); root.draw(canvas.getContext('2d') as unknown as CanvasRenderingContext2D, 0);
    const pixels = canvas.toBuffer('image/png'); root.dispose(); return pixels;
  };
  it('calms only the empty slots of a light window', async () => {
    expect(await scene(false, {})).not.toEqual(await scene(true, {}));
    const stack = { itemKind: 'wood', quantity: 7 }, artwork = { wood: uiTestAsset('item_cf_wood', 'props') };
    expect(await scene(false, { stack, artwork })).toEqual(await scene(true, { stack, artwork }));
    expect(await scene(false, { state: { enabled: false } })).toEqual(await scene(true, { state: { enabled: false } }));
    expect(LOOK_CALM_SILHOUETTE).not.toEqual(LOOK_SILHOUETTE);
  });
});

describe('a slot kept as a finished picture', () => {
  afterEach(() => { vi.unstubAllGlobals(); });
  const artwork = { wood: uiTestAsset('item_cf_wood', 'props'), pickaxe: uiTestAsset(itemDefinition('pickaxe')!.iconKey!, 'ui') };
  const states: Readonly<Record<string, UiSlotOptions>> = {
    empty: {}, stack: { stack: { itemKind: 'wood', quantity: 240 }, artwork, hotkey: '3' }, selected: { stack: { itemKind: 'wood', quantity: 7 }, artwork, selected: true, hotkey: '10' },
    worn: { stack: { itemKind: 'pickaxe', quantity: 1, durability: 10 }, artwork }, locked: { state: { locked: { reason: 'Locked' } } },
    resting: { stack: { itemKind: 'wood', quantity: 7 }, artwork, cooldown: () => ({ fraction: .6, seconds: 8 }) }, waiting: { stack: { itemKind: 'wood', quantity: 7 }, artwork, status: () => ({ lack: 'mana' }) },
  };
  it.each([1, 2, 3, 4, 6] as const)('is the same to the pixel at interface size %i as drawing it fresh', async scale => {
    const art = await uiTestArt();
    const paint = async (options: UiSlotOptions, twice: boolean) => {
      const root = new UiRoot({ art, scale }); root.resize(40 * scale, 44 * scale); root.mount(new UiElement({ style: { width: uiFixed(40), height: uiFixed(44), padding: 6 }, children: [uiSlot(options)] }));
      const canvas = createCanvas(40 * scale, 44 * scale), context = canvas.getContext('2d') as unknown as CanvasRenderingContext2D;
      if (twice) { root.draw(context, 0); context.clearRect(0, 0, 40 * scale, 44 * scale); }
      root.draw(context, 0); const data = Buffer.from(context.getImageData(0, 0, 40 * scale, 44 * scale).data); root.dispose(); return data;
    };
    // Without a canvas to keep them on, the pictures are drawn straight onto the screen.
    vi.stubGlobal('OffscreenCanvas', class { getContext() { return null; } });
    const fresh: Record<string, Buffer> = {}; for (const [name, options] of Object.entries(states)) fresh[name] = await paint(options, false);
    vi.stubGlobal('OffscreenCanvas', class { constructor(width: number, height: number) { return createCanvas(width, height) as never; } });
    const before = lookPictures().pictures;
    for (const [name, options] of Object.entries(states)) expect((await paint(options, true)).equals(fresh[name]!), name).toBe(true);
    expect(lookPictures().pictures).toBeGreaterThan(before);
  });
});

describe('the seal of the key above a slot', () => {
  const alphaAbove = async (offset: number) => {
    const list = new UiElement({ kind: 'list', style: { position: 'absolute', inset: { left: uiFixed(4), top: uiFixed(10) }, width: uiFixed(36), height: uiFixed(31), overflow: 'scroll-y', display: 'flex', direction: 'column' },
      children: [uiSlot({ hotkey: '1', selected: true }), uiSlot({ hotkey: '2', selected: true }), uiSlot({ hotkey: '3', selected: true })] });
    const root = new UiRoot({ art: await uiTestArt(), scale: 1 }); root.resize(44, 60); root.mount(new UiElement({ style: { width: uiFixed(44), height: uiFixed(60) }, children: [list] })); root.arrange();
    scrollUiElement(list, 0, offset); root.arrange(); expect(list.scroll.y).toBe(offset);
    const canvas = createCanvas(44, 60), context = canvas.getContext('2d'); root.draw(context as unknown as CanvasRenderingContext2D, 0);
    const seen = (y: number) => context.getImageData(0, y, 44, 1).data.some((value, index) => index % 4 === 3 && value > 0);
    const rows = Array.from({ length: 60 }, (_, y) => y).filter(seen); root.dispose(); return { first: rows[0]!, last: rows.at(-1)! };
  };
  it('stands above the first slot of a list, and nothing slips out of a list that is scrolled', async () => {
    const still = await alphaAbove(0), scrolled = await alphaAbove(12);
    expect(still.first).toBeLessThan(10); expect(still.first).toBeGreaterThanOrEqual(10 - LOOK_SPILL.seal);
    expect(scrolled.first).toBe(10);
    expect(scrolled.last).toBe(10 + 31 - 1);
  });
});

describe('slot state model', () => {
  const model = (cursor: ItemStack | null, accepts = true): UiInventoryModel => ({
    cursor, status: '', dragging: cursor !== null, stack: () => null, displayedCursor: () => cursor, canAccept: () => accepts,
    pointerDown: () => ({ type: 'none' }) as never, pointerEnter: () => false, pointerUp: () => ({ type: 'none' }) as never, cancel: () => undefined,
  });
  const binding = { container: 'chest', index: 0 };

  it('derives the drop target from the controller and the slot rules', () => {
    const view = (cursor: ItemStack | null, rules?: UiSlotRules, accepts = true) => uiSlotView(uiSlot({
      binding, controller: new UiInventoryController(model(cursor, accepts)), ...(rules ? { rules } : {}), art: uiSlotArt({ contentRegistry: () => registry }),
    }))!.dropTarget;
    expect(view(null)).toBeNull();
    expect(view({ itemKind: 'coal', quantity: 1 })).toBe('accept');
    expect(view({ itemKind: 'coal', quantity: 1 }, undefined, false)).toBe('refuse');
    expect(view({ itemKind: 'coal', quantity: 1 }, { denyItems: ['coal'] })).toBe('refuse');
    expect(view({ itemKind: 'axe', quantity: 1 }, { denyTags: ['item.tool'] })).toBe('refuse');
    expect(view({ itemKind: 'coal', quantity: 1 }, { allowItems: ['coal'] })).toBe('accept');
    // The rules narrow the controller's verdict; they never overrule a refusal.
    expect(view({ itemKind: 'coal', quantity: 1 }, { allowItems: ['coal'] }, false)).toBe('refuse');
    // A disabled or locked slot takes nothing (S4), whatever the controller says.
    for (const state of [{ enabled: false }, { locked: { reason: 'Needs a pack' } }]) expect(uiSlotView(uiSlot({ binding, state,
      controller: new UiInventoryController(model({ itemKind: 'coal', quantity: 1 })) }))!.dropTarget).toBe('refuse');
  });

  it('reports state, cooldown, placeholder, rules and drag, and blocks input as soon as the state changes', () => {
    const slot = uiSlot({ state: { pending: true },
      cooldown: () => ({ fraction: 1.4 }), placeholder: { item: 'wood' }, rules: { readOnly: true }, drag: { split: false } });
    expect(uiSlotView(slot)).toMatchObject({ variant: 'slot', enabled: true, locked: null, pending: true, selected: false,
      cooldown: { fraction: 1 }, placeholder: { item: 'wood' }, rules: { readOnly: true }, drag: { split: false }, dropTarget: null });
    uiSetSlotState(slot, { locked: { reason: 'Needs Smithing 3' } });
    // Hit-testing reads element.disabled: it changes with the state, without a paint.
    expect(slot.disabled).toBe(true);
    expect(uiSlotView(slot)).toMatchObject({ enabled: false, locked: { reason: 'Needs Smithing 3' }, pending: false });
    uiSetSlotState(slot, undefined);
    expect(slot.disabled).toBe(false);
    // A state change that leaves blocking alone does not override an external setDisabled.
    slot.setDisabled(true); uiSetSlotState(slot, { pending: true });
    expect(slot.disabled).toBe(true);
    expect(() => uiSetSlotState(uiInventoryGrid({ container: 'chest', count: 1 }), {})).toThrow('needs a slot');
    expect(uiSlotView(uiSlot({ state: { enabled: false } }))?.enabled).toBe(false);
    expect(uiSlotView(uiSlot({}))).toMatchObject({ enabled: true, cooldown: null, placeholder: null, rules: null, drag: null });
  });

  it('passes per-cell rules and state through the grid, and blocks input on locked cells', () => {
    const grid = uiInventoryGrid({ container: 'chest', count: 3, art: uiSlotArt({ contentRegistry: () => registry }), cells: [
      { id: '0', index: 0, rules: { denyItems: ['coal'] } },
      { id: '1', index: 1, state: { locked: { reason: 'Locked' } } },
      { id: '2', index: 2 },
    ] });
    const [first, second, third] = grid.children.map((child) => uiSlotView(child)!);
    expect(first?.rules).toEqual({ denyItems: ['coal'] });
    expect(second).toMatchObject({ enabled: false, locked: { reason: 'Locked' } });
    expect(grid.children[1]?.disabled).toBe(true);
    expect(third).toMatchObject({ enabled: true, rules: null });
  });

  // Refusers dim while a stack is held (S3, render 02 B), so every slot needs its verdict then. It is kept until the
  // held item, the slot's own stack or the rules revision changes: refreshes and idle frames re-check nothing (#226).
  it('checks drop rules only while a stack is held, once per slot until what the verdict depends on changes, with one cached policy per registry', async () => {
    const canAccept = vi.fn(() => true);
    let held: ItemStack | null = null;
    const own: (ItemStack | null)[] = Array.from({ length: 6 }, () => null);
    const controller = new UiInventoryController({ ...model(null), get cursor() { return held; }, displayedCursor: () => held, canAccept, stack: ref => own[ref.index] ?? null });
    const root = new UiRoot({ art: await uiTestArt(), scale: 1 }); root.resize(200, 40);
    const grid = root.mount(uiInventoryGrid({ container: 'chest', count: 6, controller, art: uiSlotArt({ contentRegistry: () => registry }),
      cells: Array.from({ length: 6 }, (_, index) => ({ id: String(index), index, rules: { denyItems: ['wood'] } })) }));
    root.arrange(); const canvas = createCanvas(200, 40), context = canvas.getContext('2d') as unknown as CanvasRenderingContext2D;
    root.focus.set(grid.children[2]!, 'keyboard'); root.draw(context, 0); expect(canAccept).not.toHaveBeenCalled();
    held = { itemKind: 'coal', quantity: 5 }; controller.refresh(); root.draw(context, 0);
    expect(canAccept).toHaveBeenCalledTimes(6); expect(canAccept).toHaveBeenCalledWith({ container: 'chest', index: 2 }, held);
    // Idle frames, refreshes, focus moves and a new held quantity (a spread preview) re-check nothing.
    for (let frame = 0; frame < 5; frame++) { controller.refresh(); root.draw(context, frame); }
    root.focus.set(grid.children[3]!, 'keyboard'); held = { itemKind: 'coal', quantity: 2 }; root.draw(context, 0);
    expect(canAccept).toHaveBeenCalledTimes(6);
    // A slot whose own stack changes re-checks alone; a new held item or a rules change re-checks every slot.
    own[4] = { itemKind: 'coal', quantity: 3 }; root.draw(context, 0); expect(canAccept).toHaveBeenCalledTimes(7);
    held = { itemKind: 'stone', quantity: 1 }; root.draw(context, 0); expect(canAccept).toHaveBeenCalledTimes(13);
    controller.invalidateRules(); root.draw(context, 0); expect(canAccept).toHaveBeenCalledTimes(19);
    root.dispose(); controller.dispose();
    const policy = uiSlotArtPolicy(uiSlotArt({ contentRegistry: () => registry }));
    expect(uiSlotArtPolicy(uiSlotArt({ contentRegistry: () => registry }))).toBe(policy);
    const published = { ...registry };
    expect(uiSlotArtPolicy(uiSlotArt({ contentRegistry: () => published }))).not.toBe(policy);
  });

  it('checks rules with the live registry the art carries, and skips them without one', () => {
    const retired = { ...registry, items: new Map([...registry.items].map(([id, item]) => [id, id === 'item:coal' ? { ...item, retired: true } : item])) };
    const target = (rules: UiSlotRules, art?: ReturnType<typeof uiSlotArt>, accepts = true) => uiSlotView(uiSlot({ binding, rules, ...(art ? { art } : {}),
      controller: new UiInventoryController(model({ itemKind: 'coal', quantity: 1 }, accepts)) }))!.dropTarget;
    expect(target({}, uiSlotArt({ contentRegistry: () => registry }))).toBe('accept');
    expect(target({ denyItems: ['coal'] }, uiSlotArt({ contentRegistry: () => registry }))).toBe('refuse');
    // A retired item is unknown to the live policy, which refuses it exactly as the server does.
    expect(target({}, uiSlotArt({ contentRegistry: () => retired }))).toBe('refuse');
    // Without a live registry the rules are never checked against bootstrap content: the controller's verdict stands.
    expect(target({ denyItems: ['coal'] })).toBe('accept');
    expect(target({ denyItems: ['coal'] }, uiSlotArt({ contentRegistry: () => undefined }))).toBe('accept');
    expect(target({ readOnly: true }, undefined, false)).toBe('refuse');
    expect(uiSlotArtPolicy(uiSlotArt())).toBeUndefined();
    expect(uiSlotArtPolicy(uiSlotArt({ contentRegistry: () => registry }))?.maxStackFor('coal')).toBe(BOOTSTRAP_ITEM_CONTAINER_CONTENT.maxStackFor('coal'));
  });
});

describe('uiAdoptSlot (review of #234, finding 8)', () => {
  it('hands a slot\'s state, view and input blocking to the live element that replaced it', () => {
    const original = uiSlot({}), replacement = new UiElement({ ...original.hooks });
    uiAdoptSlot(original, replacement);
    uiSetSlotState(replacement, { enabled: false });
    expect(replacement.disabled).toBe(true); expect(uiSlotView(replacement)?.enabled).toBe(false);
    uiSetSlotState(replacement, undefined);
    expect(replacement.disabled).toBe(false); expect(uiSlotView(replacement)?.enabled).toBe(true);
    // Not a slot: a no-op.
    const plain = new UiElement({}); uiAdoptSlot(plain, new UiElement({})); expect(uiSlotView(plain)).toBeUndefined();
  });
});
