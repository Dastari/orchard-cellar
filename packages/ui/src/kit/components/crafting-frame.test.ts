import { expect, it, vi } from 'vitest';
import { bootstrapContentDefinitions, type FrameContentDefinition } from '@orchard/sim';
import { UiRoot } from '../runtime/root.js';
import { uiCraftingFrame, type UiCraftingSnapshot } from './crafting-frame.js';
import { uiLabInventory } from '../lab/inventory-mock.js';
import { createCanvas } from '@napi-rs/canvas';
import { itemDefinition, type ContainerSnapshot } from '@orchard/sim';
import type { UiElement } from '../runtime/element.js';
import type { UiRect } from '../../geometry.js';
import { uiTestArt, uiTestAsset } from '../lab/testing/art.js';
import { uiItemFrame, uiSlotIconRect } from './inventory.js';
import { uiNeedNameLines } from './trade-bench.js';
import { measurePixelText } from '../../pixel-ui.js';
import { paintLookSlotFace, paintLookSlotOver } from './slot-look.js';

it('retains recipe search while updating locks, forwards Shift craft and keeps ghosts out of authority', () => {
  const definition = bootstrapContentDefinitions().find((entry): entry is FrameContentDefinition => entry.id === 'frame:crafting')!;
  const { controller } = uiLabInventory({ activate: vi.fn() }), craft = vi.fn(), select = vi.fn(), filter = vi.fn();
  const initial: UiCraftingSnapshot = { recipes: [{ id: 'planks', label: '4 Wooden planks', detail: 'Ready' }], selected: null, pattern: ['wood'], output: { itemKind: 'plank', quantity: 4 }, requirement: 'Skill required' };
  const frame = uiCraftingFrame({ definition, aliases: { crafting: 'crafting', backpack: 'backpack', hotbar: 'hotbar' }, registry: { items: new Map(), processes: new Map() }, controller,
    crafting: initial, onRecipe: select, onRecipeFilter: filter, onCraft: craft,
  });
  const root = new UiRoot({ scale: 1 }); root.resize(1280,720); root.mount(frame); root.arrange(); root.arrange();
  const result = root.entries().find(e => e.element.label === 'Craft result')!.element;
  expect(result.disabled).toBe(true); expect(controller.model.stack({ container: 'crafting', index: 0 })).toBeNull();
  const input = root.entries().find(e => e.element.label === 'Search recipes')!.element;
  root.focus.set(input, 'keyboard'); root.text('plank'); root.key({ key: 'ArrowLeft' });
  frame.updateCrafting({ ...initial, requirement: undefined }); root.arrange();
  expect(result.disabled).toBe(false); expect(root.focus.current).toBe(input);
  root.text('X'); expect(filter).toHaveBeenLastCalledWith('planXk');
  root.key({ key: 'a', ctrlKey: true }); root.key({ key: 'Backspace' }); root.arrange();
  root.focus.set(result, 'keyboard'); root.key({ key: 'Enter', shiftKey: true }); expect(craft).toHaveBeenCalledWith(true);
  // The list keeps its line, and Place lays out what is chosen there.
  frame.updateCrafting({ ...initial, requirement: undefined, selected: 'planks' }); root.arrange();
  const place = root.entries().find(e => e.element.id === 'crafting.place')!.element;
  root.focus.set(place, 'keyboard'); root.key({ key: 'Enter' }); expect(select).toHaveBeenCalledWith('planks');
  // Placing the recipe that is already selected asks the authority again (BUG-037): a refused first
  // placement must not turn every later press into a silent no-op.
  frame.updateCrafting({ ...initial, requirement: undefined, selected: 'planks' }); root.arrange();
  const again = root.entries().find(e => e.element.id === 'crafting.place')!.element;
  root.focus.set(again, 'keyboard'); root.key({ key: 'Enter' }); expect(select).toHaveBeenCalledTimes(2);
  expect(select).toHaveBeenLastCalledWith('planks');
  root.dispose(); controller.dispose();
});

const definition = bootstrapContentDefinitions().find((entry): entry is FrameContentDefinition => entry.id === 'frame:crafting')!;
/** The bench window on a screen, with the lab's backpack. */
function bench(snapshot: UiCraftingSnapshot, [width, height, touch = false]: readonly [number, number, boolean?], more: { readonly recipeFilter?: string } = {}) {
  const { controller, model } = uiLabInventory({ activate: vi.fn() }), calls = { onRecipe: vi.fn(), onRecipeFilter: vi.fn(), onCraft: vi.fn(), onMake: vi.fn(), onLook: vi.fn(), onTry: vi.fn(), onClose: vi.fn() };
  const frame = uiCraftingFrame({ definition, aliases: { crafting: 'crafting', backpack: 'backpack', hotbar: 'hotbar' }, registry: { items: new Map(), processes: new Map() }, controller, crafting: snapshot, ...calls, ...more });
  const root = new UiRoot({ scale: 1 }); root.resize(width, height); root.mount(frame); frame.setCraftingViewport(width, height, touch); root.arrange(); root.arrange();
  const node = (id: string) => { root.arrange(); return root.entries().find(({ element }) => element.id === id)?.element; }, labels = () => { root.arrange(); return root.entries().map(({ element }) => element.label); };
  const press = (id: string, shiftKey = false) => { root.focus.set(node(id)!, 'keyboard'); root.key({ key: 'Enter', shiftKey }); root.arrange(); };
  return { frame, root, controller, model, ...calls, node, labels, press, dispose: () => { root.dispose(); controller.dispose(); } };
}
const PLANKS = { id: 'planks', label: 'Wooden Planks', status: 'ready' as const, output: { itemKind: 'plank', quantity: 4 }, pattern: ['wood'], ingredients: [{ itemKind: 'wood', name: 'Wood', need: 1, have: 13 }] };

it('has a page for the list and one for the piece on a phone, and stands whole on every screen', () => {
  const phone = bench({ recipes: [PLANKS, { ...PLANKS, id: 'chest', label: 'Chest', status: 'missing', ingredients: [{ itemKind: 'plank', name: 'Planks', need: 8, have: 4 }] }], selected: null, pattern: [], output: null }, [195, 390, true]);
  expect(phone.node('crafting.pieces')).toBeDefined(); expect(phone.node('crafting.make')).toBeUndefined();
  // Work without a recipe has its own way to the nine places.
  phone.press('crafting.by-hand'); expect(phone.node('crafting.by-hand')).toBeUndefined(); expect(phone.root.entries().filter(({ element }) => (element.props['binding'] as { container?: string } | undefined)?.container === 'crafting')).toHaveLength(9);
  phone.press('crafting.back');
  const line = phone.root.entries().find(({ element }) => element.kind === 'recipe-row')!.element.rect, point = { x: line.x + 30, y: line.y + 8 };
  for (const type of ['down', 'up'] as const) phone.root.pointer({ type, point, button: 0, pointerId: 1, pointerType: 'touch' });
  expect(phone.node('crafting.make')).toBeDefined(); expect(phone.node('crafting.pieces')).toBeUndefined();
  expect(phone.onLook).toHaveBeenCalledWith('planks'); phone.press('crafting.place'); expect(phone.onRecipe).toHaveBeenCalledWith('planks');
  phone.press('crafting.back'); expect(phone.node('crafting.pieces')).toBeDefined();
  phone.dispose();
  for (const [width, height, touch] of [[195, 390, true], [422, 195, true], [480, 270, false], [640, 360, false], [1280, 720, false]] as const) {
    const one = bench({ recipes: [PLANKS], selected: 'planks', pattern: ['wood'], output: null }, [width, height, touch]);
    for (const id of ['crafting', 'crafting.make', 'crafting.place', 'crafting.close']) {
      const element = one.node(id)!; expect(element, `${id} at ${width}`).toBeDefined(); const { rect } = element;
      expect(rect.x, `${id} at ${width}`).toBeGreaterThanOrEqual(0); expect(rect.y).toBeGreaterThanOrEqual(0); expect(rect.x + rect.width, `${id} at ${width}`).toBeLessThanOrEqual(width); expect(rect.y + rect.height, `${id} at ${width}`).toBeLessThanOrEqual(height);
      expect(element.clip, `${id} at ${width}`).toEqual(rect);
    }
    // Where there is room the backpack stands beside the bench, and else a button brings it.
    expect(one.node('frame:crafting.backpack') !== undefined, `the bag at ${width}`).toBe(width >= 640);
    if (width < 640) { one.press('crafting.bag'); expect(one.node('frame:crafting.backpack'), `the bag at ${width}`).toBeDefined(); }
    one.dispose();
  }
});

it('says why a locked recipe cannot be made, on its page and in the status line, and lays nothing out', () => {
  const locked = bench({ recipes: [
    { id: 'lantern', label: 'Lantern', status: 'locked', reason: 'Requires Tinkering rank 2', output: { itemKind: 'lantern', quantity: 1 }, ingredients: [] },
    { id: 'chest', label: 'Chest', status: 'station', detail: 'Workbench', reason: 'Requires a workbench within 2 tiles', output: { itemKind: 'chest', quantity: 1 }, ingredients: [] }],
  selected: 'lantern', pattern: [], output: { itemKind: 'lantern', quantity: 1 }, requirement: 'Requires Tinkering rank 2' }, [1280, 720]);
  const said = (reason: string) => locked.root.entries().filter(({ element }) => element.label === reason).map(({ element }) => element.kind);
  expect(said('Requires Tinkering rank 2')).toContain('bench-status'); expect(said('Requires Tinkering rank 2').length).toBeGreaterThan(1);
  for (const id of ['crafting.place', 'crafting.make']) expect(locked.node(id)!.disabled).toBe(true);
  locked.root.focus.set(locked.node('crafting.pieces')!, 'keyboard'); locked.root.key({ key: 'ArrowDown' }); locked.root.arrange();
  expect(locked.onLook).toHaveBeenCalledWith('chest'); expect(said('Requires a workbench within 2 tiles')).toContain('bench-status');
  locked.dispose();
});

it('makes a chosen recipe straight from the bag, and what lies in the nine places first', () => {
  const one = bench({ recipes: [PLANKS], selected: 'planks', pattern: ['wood'], output: null }, [1280, 720]);
  one.press('crafting.make'); expect(one.onMake).toHaveBeenLastCalledWith('planks', 1);
  one.press('crafting.make-all'); expect(one.onMake).toHaveBeenLastCalledWith('planks', 13);
  const result = one.root.entries().find(({ element }) => element.label === 'Craft result')!.element, take = (shiftKey = false) => { one.root.focus.set(result, 'keyboard'); one.root.key({ key: 'Enter', shiftKey }); };
  expect(result.disabled).toBe(false); take(); expect(one.onMake).toHaveBeenLastCalledWith('planks', 1); expect(one.onCraft).not.toHaveBeenCalled();
  one.frame.updateCrafting({ recipes: [PLANKS], selected: 'planks', pattern: ['wood'], output: { itemKind: 'plank', quantity: 4 }, making: 'planks' });
  one.onMake.mockClear(); take(true); expect(one.onCraft).toHaveBeenCalledWith(true); expect(one.onMake).not.toHaveBeenCalled();
  one.dispose();
});

it('shows only what kind of thing an unknown recipe makes and where to look, and offers nothing to make', () => {
  const unknown = bench({ recipes: [PLANKS, { id: 'secret', label: 'Unknown boots', status: 'locked', output: { itemKind: 'leather_cap', quantity: 1 }, unknown: ['Read a plan, sold by the pedlar.'] }], selected: 'secret', pattern: ['leather'], output: null }, [1280, 720]);
  const labels = unknown.labels();
  expect(labels).toContain('Unknown boots'); expect(labels).toContain('Read a plan, sold by the pedlar.');
  // Neither the real name nor the pattern of what it makes stands anywhere.
  expect(labels.filter(label => /leather cap/iu.test(label))).toEqual([]);
  for (const id of ['crafting.make', 'crafting.make-all', 'crafting.place']) expect(unknown.node(id), id).toBeUndefined();
  expect(unknown.root.entries().filter(({ element }) => (element.props['binding'] as { container?: string } | undefined)?.container === 'crafting')).toHaveLength(0);
  unknown.dispose();
});

it('says how much one piece takes, and shows the bonus of a first piece only where there is one', () => {
  const cap = { ...PLANKS, id: 'leather_cap', label: 'Leather Cap', output: { itemKind: 'leather_cap', quantity: 1 }, status: 'ready' as const, ingredients: [{ itemKind: 'leather', name: 'Leather', need: 2, have: 3 }] };
  const facts = (recipe: UiCraftingSnapshot['recipes'][number]) => { const one = bench({ recipes: [recipe], selected: recipe.id, pattern: [], output: null }, [1280, 720]), labels = one.labels(), needs = one.root.entries().filter(({ element }) => element.kind === 'bench-need').map(({ element }) => element.label); one.dispose(); return { needs, gain: labels.filter(label => /^(?:First of its kind|Experience)/u.test(label)) }; };
  expect(facts({ ...cap, experience: 125, firstBonus: 100, firstPieceFactor: 5 })).toEqual({ needs: ['2 leather, you have 3'], gain: [expect.stringMatching(/^First of its kind.*\+125 \(×5\)/u)] });
  expect(facts({ ...cap, experience: 25 }).gain).toEqual([expect.stringMatching(/^Experience.*\+25/u)]);
  expect(facts({ ...cap, experience: 0 }).gain).toEqual([]);
});

// #219 review: a result whose recipe needs a skill the player lacks is a disabled slot, painted with the approved
// disabled look: iron with the item at 50% and its count (owner decision 2026-09-27, render 01 B).
it('paints a craft result with an unmet requirement in iron with the item at 50%', async () => {
  const definition = bootstrapContentDefinitions().find((entry): entry is FrameContentDefinition => entry.id === 'frame:crafting')!;
  const name = itemDefinition('plank')!.iconKey!, plank = uiTestAsset(name, name.startsWith('item_') || name.startsWith('prop_') ? 'props' : 'ui');
  const art = await uiTestArt(), crafting: UiCraftingSnapshot = { recipes: [], selected: null, pattern: [], output: { itemKind: 'plank', quantity: 4 }, requirement: 'Needs Woodworking 2' };
  const frame = uiCraftingFrame({ definition, aliases: { crafting: 'crafting', backpack: 'backpack', hotbar: 'hotbar' }, registry: { items: new Map(), processes: new Map() },
    artwork: { plank }, crafting, onRecipe: vi.fn(), onRecipeFilter: vi.fn(), onCraft: vi.fn() });
  const root = new UiRoot({ scale: 1, art }); root.resize(1280, 720); root.mount(frame); root.arrange(); root.arrange();
  const result = root.entries().find(entry => entry.element.label === 'Craft result')!.element;
  const paint = (draw: (context: CanvasRenderingContext2D, r: UiRect) => void) => {
    const canvas = createCanvas(28, 31), context = canvas.getContext('2d') as unknown as CanvasRenderingContext2D;
    draw(context, { x: 0, y: 0, width: 28, height: 31 }); return canvas.toBuffer('image/png');
  };
  const slot = (element: UiElement) => paint((context, rect) => element.hooks.paint!(Object.assign(Object.create(element) as UiElement, { rect }),
    { context, art, now: 0, focused: false, hovered: false, reducedMotion: false }));
  const approved = paint((context, r) => {
    const view = { quality: 'common', grey: true, hasItem: true, count: 4 } as const; paintLookSlotFace(context, r, view);
    const source = uiItemFrame(plank)!, well = uiSlotIconRect(r), fit = Math.min(well.width / source.width, well.height / source.height);
    const width = Math.max(1, Math.round(source.width * fit)), height = Math.max(1, Math.round(source.height * fit));
    context.save(); context.imageSmoothingEnabled = false; context.globalAlpha *= .5;
    context.drawImage(plank.image, source.x, source.y, source.width, source.height, well.x + Math.round((well.width - width) / 2), well.y + Math.round((well.height - height) / 2), width, height); context.restore();
    paintLookSlotOver(context, r, view);
  });
  expect(result.disabled).toBe(true);
  expect(slot(result)).toEqual(approved);
  // Once the requirement is met the result is the ordinary, pressable slot again.
  frame.updateCrafting({ ...crafting, requirement: undefined }); root.arrange();
  expect(result.disabled).toBe(false); expect(slot(result)).not.toEqual(approved);
  root.dispose();
});
it.each([480, 640, 1280])('keeps the bench width stable when a workbench warning appears at viewport %s', width => {
  const definition = bootstrapContentDefinitions().find((entry): entry is FrameContentDefinition => entry.id === 'frame:crafting')!;
  const snapshot: UiCraftingSnapshot = { recipes: [], selected: null, pattern: [], output: { itemKind: 'chest', quantity: 1 } };
  const frame = uiCraftingFrame({ definition, aliases: { crafting: 'crafting', backpack: 'backpack', hotbar: 'hotbar' }, registry: { items: new Map(), processes: new Map() },
    crafting: snapshot, onRecipe: vi.fn(), onRecipeFilter: vi.fn(), onCraft: vi.fn() });
  const root = new UiRoot({ scale: 1 }); root.resize(width, 400); root.mount(frame); frame.setCraftingViewport(width, 400); root.arrange(); root.arrange();
  const window = root.entries().find(({ element }) => element.id === 'crafting')!.element;
  const before = window.rect.width;
  frame.updateCrafting({ ...snapshot, requirement: 'Requires a workbench within 2 tiles of where you stand, with a clear path to it' }); root.arrange(); root.arrange();
  expect(window.rect.width).toBe(before);
  expect(root.entries().some(entry => entry.element.label.includes('Requires a workbench within 2 tiles of where you stand, with a clear path to it'))).toBe(true);
  frame.updateCrafting(snapshot); root.arrange(); root.arrange(); expect(window.rect.width).toBe(before);
  root.dispose();
});

it('shortens only the list to the search word (BUG-181)', () => {
  const definition = bootstrapContentDefinitions().find((entry): entry is FrameContentDefinition => entry.id === 'frame:crafting')!, { controller } = uiLabInventory({ activate: vi.fn() });
  const recipes = ['Wooden Planks', 'Stick', 'Workbench'].map(label => ({ id: label, label, status: 'ready' as const, output: { itemKind: 'plank', quantity: 1 } }));
  const frame = uiCraftingFrame({ definition, aliases: { crafting: 'crafting', backpack: 'backpack', hotbar: 'hotbar' }, registry: { items: new Map(), processes: new Map() }, controller,
    crafting: { recipes, selected: null, pattern: [], output: null }, recipeFilter: 'stick', onRecipe: vi.fn(), onRecipeFilter: vi.fn(), onCraft: vi.fn() });
  const root = new UiRoot({ scale: 1 }); root.resize(1280, 720); root.mount(frame); root.arrange(); root.arrange();
  expect(root.entries().filter(({ element }) => element.kind === 'recipe-row').map(({ element }) => element.label.split('.')[0])).toEqual(['Stick']);
  root.dispose(); controller.dispose();
});

it('shows what the laid out things make, until the player picks a line, and makes that', () => {
  const axe = { id: 'axe', label: 'Wooden Axe', status: 'missing' as const, output: { itemKind: 'wooden_axe', quantity: 1 }, pattern: ['plank'], ingredients: [{ itemKind: 'stick', name: 'Stick', need: 2, have: 0 }] };
  const chosen: UiCraftingSnapshot = { recipes: [axe, PLANKS], selected: 'axe', pattern: ['plank'], output: null };
  const one = bench(chosen, [1280, 720]), says = () => one.root.entries().find(({ element }) => element.kind === 'bench-status')!.element.label;
  expect(says()).toBe('Missing 2 sticks');
  // A backpack nobody has told about: its name comes from the goods, and Make takes what lies there.
  const laid: UiCraftingSnapshot = { ...chosen, output: { itemKind: 'backpack', quantity: 1 }, making: 'backpack' };
  one.frame.updateCrafting(laid); expect(says()).toMatch(/^Ready: .*Backpack$/u); expect(one.labels()).not.toContain('Missing 2 sticks');
  expect(one.node('crafting.make')!.disabled).toBe(false); one.press('crafting.make'); expect(one.onCraft).toHaveBeenLastCalledWith(false); expect(one.onMake).not.toHaveBeenCalled();
  expect(one.node('crafting.place')!.label).toBe('Clear');
  // Picking a line shows that line again, although the things still lie there.
  const { rect } = one.root.entries().find(({ element }) => element.kind === 'recipe-row' && element.label.startsWith('Wooden Planks'))!.element;
  for (const type of ['down', 'up'] as const) one.root.pointer({ type, point: { x: rect.x + 30, y: rect.y + 8 }, button: 0, pointerId: 1 }); one.root.arrange();
  expect(one.onLook).toHaveBeenLastCalledWith('planks'); expect(says()).toBe('Enough for 13'); one.onCraft.mockClear();
  one.press('crafting.make'); expect(one.onMake).toHaveBeenLastCalledWith('planks', 1); expect(one.onCraft).not.toHaveBeenCalled();
  // Whatever lies there is what it needs, one of each place, and a short reason stands on the strip only.
  (one.model.containers as Record<string, ContainerSnapshot>)['crafting'] = { id: 'crafting', capacity: 10, slots: [{ itemKind: 'string', quantity: 3 }, { itemKind: 'leather', quantity: 1 }, { itemKind: 'string', quantity: 2 }] };
  one.frame.updateCrafting({ ...laid, selected: 'planks', making: 'pouch', output: { itemKind: 'string_pouch', quantity: 1 }, requirement: 'Needs a Workbench' });
  expect(one.root.entries().filter(({ element }) => element.kind === 'bench-need').map(({ element }) => element.label)).toEqual(['2 strings, you have 5', '1 leather, you have 1']);
  expect(says()).toBe('Needs a Workbench'); expect(one.labels().filter(label => label === 'Needs a Workbench')).toHaveLength(1);
  // As soon as something else is laid out, that comes first again.
  one.frame.updateCrafting({ ...laid, selected: 'planks', making: 'sticks', output: { itemKind: 'stick', quantity: 4 } }); expect(says()).toMatch(/^Ready: .*Stick$/u);
  one.dispose();
});

it('makes one piece from what Place has laid out, and many from the bag as well', () => {
  const one = bench({ recipes: [PLANKS], selected: 'planks', pattern: ['wood'], output: { itemKind: 'plank', quantity: 4 }, making: 'planks' }, [1280, 720]);
  one.press('crafting.make'); expect(one.onCraft).toHaveBeenLastCalledWith(false); expect(one.onMake).not.toHaveBeenCalled();
  one.press('crafting.make-all'); expect(one.onMake).toHaveBeenLastCalledWith('planks', 13); one.dispose();
});

it('writes the name of a need on two lines where one would cut it', () => {
  const room = measurePixelText('Wooden', 1, 'body') + 4;
  expect(uiNeedNameLines('Stick', room)).toEqual(['Stick']); expect(uiNeedNameLines('Wooden Planks', room)).toEqual(['Wooden', 'Planks']);
  expect(uiNeedNameLines('Wooden Planks', 200)).toEqual(['Wooden Planks']); expect(uiNeedNameLines('Block of Rough Old Stone', room)).toHaveLength(2);
});

it('offers to try goods that fit nothing one knows, says no more than that, and asks only then', () => {
  const chosen: UiCraftingSnapshot = { recipes: [PLANKS], selected: 'planks', pattern: ['wood'], output: null }, one = bench(chosen, [1280, 720]);
  const lay = (itemKind: string | null) => { (one.model.containers as Record<string, ContainerSnapshot>)['crafting'] = { id: 'crafting', capacity: 10, slots: itemKind ? [{ itemKind, quantity: 1 }] : [] }; one.frame.updateCrafting({ ...chosen }); };
  const button = () => one.node('crafting.make')!, says = () => one.root.entries().find(({ element }) => element.kind === 'bench-status')!.element.label;
  lay(null); expect(button().label).toBe('Make'); one.press('crafting.make'); expect(one.onMake).toHaveBeenLastCalledWith('planks', 1); expect(one.onTry).not.toHaveBeenCalled();
  // The beginning of the chosen pattern is no riddle.
  lay('wood'); expect(button().label).toBe('Make');
  lay('stone'); expect(button().label).toBe('Try it'); expect(button().disabled).toBe(false); expect(says()).toBe('It fits nothing you know'); one.onMake.mockClear();
  one.press('crafting.make'); expect(one.onTry).toHaveBeenCalledOnce(); expect(one.onMake).not.toHaveBeenCalled();
  // Whoever picks a line of the list sees that line and makes it from the bag.
  const { rect } = one.root.entries().find(({ element }) => element.kind === 'recipe-row')!.element;
  for (const type of ['down', 'up'] as const) one.root.pointer({ type, point: { x: rect.x + 30, y: rect.y + 8 }, button: 0, pointerId: 1 }); one.root.arrange();
  expect(button().label).toBe('Make'); lay('stick'); expect(button().label).toBe('Try it');
  one.dispose();
});
