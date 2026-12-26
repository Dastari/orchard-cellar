import { createCanvas } from '@napi-rs/canvas';
import { expect, it, vi } from 'vitest';
import { itemDefinition } from '@orchard/sim/item-containers';
import { uiTestArt, uiTestAsset } from '../lab/testing/art.js';
import type { UiElement } from '../runtime/element.js';
import { UiRoot } from '../runtime/root.js';
import { uiRecipeList, type UiRecipeListModel, type UiRecipeRow } from './recipe-list.js';

const GROUPS = [{ id: 'wood', label: 'Woodwork', itemKind: 'plank' }, { id: 'leather', label: 'Leather', itemKind: 'leather' }];
const row = (id: string, state: UiRecipeRow['state'] = 'ready', group = 'wood'): UiRecipeRow => ({ id, name: id, itemKind: 'wood', state, group });
function list(rows: readonly UiRecipeRow[], selected: string | null = null, touch = false) {
  const calls = { onChoose: vi.fn(), onPick: vi.fn(), onActivate: vi.fn(), onQuery: vi.fn() }, model: UiRecipeListModel = { rows, groups: GROUPS, selected };
  const root = new UiRoot({ scale: 1 }); root.resize(320, 300); const element = uiRecipeList({ id: 'book', label: 'Recipes', ...model, ...calls }); root.mount(element); element.arrangeRecipeList(156, 244, touch); root.arrange();
  const node = (id: string) => { root.arrange(); return root.entries().find(({ element }) => element.id === id)?.element; };
  const shown = () => { root.arrange(); return root.entries().filter(({ element }) => element.kind === 'recipe-row').map(({ element }) => element.label.split('.')[0]); };
  const press = (id: string) => { root.focus.set(node(id)!, 'keyboard'); root.key({ key: 'Enter' }); root.arrange(); };
  return { root, element, model, node, shown, press, ...calls };
}

it('never lays out a line that the search hides, and says so when nothing is left', () => {
  const book = list([row('Fence'), row('Gate')], 'Gate');
  book.root.focus.set(book.node('book.search')!, 'keyboard'); book.root.text('fence'); expect(book.shown()).toEqual(['Fence']); expect(book.onQuery).toHaveBeenLastCalledWith('fence');
  book.root.focus.set(book.node('book.pieces')!, 'keyboard'); book.root.key({ key: 'ArrowDown' }); book.root.key({ key: 'Enter' });
  for (const [id] of book.onActivate.mock.calls) expect(id).toBe('Fence');
  book.root.focus.set(book.node('book.search')!, 'keyboard'); book.root.text('zzz'); expect(book.shown()).toEqual([]);
  expect(book.root.entries().some(({ element }) => element.label.startsWith('Nothing like that'))).toBe(true);
  book.root.dispose();
});

it('narrows to one trade by its picture and to what can be made now, and counts only what is known', () => {
  const book = list([row('Fence'), row('Gate', 'missing'), row('Cap', 'ready', 'leather'), row('Unknown boots', 'unknown', 'leather')]);
  expect(book.shown()).toEqual(['Fence', 'Gate', 'Cap', 'Unknown boots']);
  book.press('book.group.leather'); expect(book.shown()).toEqual(['Cap', 'Unknown boots']);
  book.press('book.ready'); expect(book.shown()).toEqual(['Cap']);
  book.press('book.group.all'); expect(book.shown()).toEqual(['Fence', 'Cap']);
  book.root.focus.set(book.node('book.pieces')!, 'keyboard'); book.root.key({ key: 'PageDown' }); expect(book.shown()).toEqual(['Fence']);
  book.root.dispose();
});

it('leaves every line in its place while goods come and go', () => {
  const book = list([row('Fence'), row('Gate', 'missing'), row('Post')]);
  expect(book.shown()).toEqual(['Fence', 'Post', 'Gate']);
  book.element.updateRecipeList({ ...book.model, rows: [row('Fence', 'missing'), row('Gate'), row('Post')] });
  expect(book.shown()).toEqual(['Fence', 'Post', 'Gate']);
  // Another look at the list, by its trade, puts what can be made on top again.
  book.press('book.ready'); book.press('book.ready'); expect(book.shown()).toEqual(['Gate', 'Post', 'Fence']);
  book.root.dispose();
});

/** The first and last painted column and row of an element, painted alone and without the clip a page gives it. */
async function painted(element: UiElement) {
  const { x, y, width, height } = element.rect, margin = 24, canvas = createCanvas(width + margin * 2, height + margin * 2), context = canvas.getContext('2d');
  context.translate(margin - x, margin - y);
  element.hooks.paint!(element, { context: context as unknown as CanvasRenderingContext2D, art: await uiTestArt(), now: 0, focused: false, hovered: false, reducedMotion: true });
  const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
  let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
  for (let row = 0; row < canvas.height; row++) for (let column = 0; column < canvas.width; column++) if (data[(row * canvas.width + column) * 4 + 3]) {
    left = Math.min(left, column); right = Math.max(right, column); top = Math.min(top, row); bottom = Math.max(bottom, row);
  }
  return { left: left - margin, top: top - margin, right: width - 1 - (right - margin), bottom: height - 1 - (bottom - margin) };
}

it('paints every part of a line inside the line, with air between the pictures of two lines', async () => {
  // A picture that fills its whole frame, as the tightest case.
  const wood = uiTestAsset(itemDefinition('wood')!.iconKey!, 'props'), sheet = wood.image as unknown as { readonly width: number; readonly height: number }, image = createCanvas(sheet.width, sheet.height), full = image.getContext('2d');
  full.fillRect(0, 0, image.width, image.height); const artwork = { wood: { ...wood, image: image as unknown as typeof wood.image } };
  for (const touch of [false, true]) {
    const root = new UiRoot({ scale: 1 }); root.resize(320, 300);
    const states = ['ready', 'missing', 'locked', 'unknown'] as const, element = uiRecipeList({ id: 'book', label: 'Recipes', groups: GROUPS, selected: null, artwork, onChoose: vi.fn(), onActivate: vi.fn(),
      rows: Array.from({ length: 9 }, (_, index) => ({ ...row(String(index), states[index % 4]), name: 'A recipe with quite a long name' })) });
    root.mount(element); element.arrangeRecipeList(156, 244, touch); root.arrange();
    const rows = root.entries().map(entry => entry.element).filter(each => each.kind === 'recipe-row'); expect(rows.length).toBeGreaterThan(6);
    for (const line of rows) { const edge = await painted(line); expect(Math.min(edge.left, edge.top, edge.right, edge.bottom)).toBeGreaterThanOrEqual(0); }
    const first = await painted(rows[0]!), next = await painted(rows[1]!);
    expect(first.bottom + next.top + rows[1]!.rect.y - (rows[0]!.rect.y + rows[0]!.rect.height)).toBeGreaterThanOrEqual(2);
    // Search, lines and the count below them all fit.
    for (const id of ['book.search', 'book.ready']) { const each = root.entries().find(entry => entry.element.id === id)!.element; expect(each.clip).toEqual(each.rect); }
    root.dispose();
  }
});
