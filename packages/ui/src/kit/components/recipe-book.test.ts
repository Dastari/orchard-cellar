import { createCanvas } from '@napi-rs/canvas';
import { expect, it, vi } from 'vitest';
import { uiTestArt, uiTestAsset } from '../lab/testing/art.js';
import { itemDefinition } from '@orchard/sim/item-containers';
import type { UiElement } from '../runtime/element.js';
import { UiRoot } from '../runtime/root.js';
import { uiRecipeBook, type UiRecipeBookEntry } from './recipe-book.js';

it('keeps long recipes actionable and never places a hidden search result', () => {
  const root = new UiRoot({ scale: 1 });
  root.resize(320, 240);
  const onPlace = vi.fn();
  const recipes: UiRecipeBookEntry[] = ['Fence', 'Gate'].map(name => ({
    id: name, name, status: 'ready', output: { itemKind: 'wood', quantity: 1 },
    ingredients: Array.from({ length: 6 }, () => ({ name: 'Wood', itemKind: 'wood', have: 12, need: 1 })),
  }));
  root.mount(uiRecipeBook({ id: 'book', recipes, onSelect: vi.fn(), onPlace }));
  root.arrange();
  const find = (id: string) => root.entries().find(entry => entry.element.id === id)?.element;
  const row = find('book.recipe.Gate')!;
  root.focus.set(row, 'keyboard');
  root.key({ key: 'Enter' });
  root.arrange();
  expect(root.focus.current).toBe(row);
  const search = find('book.search')!;
  root.focus.set(search, 'keyboard');
  root.text('fence');
  root.arrange();
  const place = find('book.place')!;
  root.focus.set(place, 'keyboard');
  root.arrange();
  expect(place.clip).toEqual(place.rect);
  root.key({ key: 'Enter' });
  expect(onPlace).toHaveBeenCalledWith('Fence');
  root.focus.set(search, 'keyboard');
  root.text('zzz');
  root.arrange();
  expect(find('book.place')).toBeUndefined();
  expect(root.entries().some(entry => entry.element.label === 'No matches')).toBe(true);
  root.dispose();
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
  full.fillRect(0, 0, image.width, image.height);
  const root = new UiRoot({ scale: 1 }); root.resize(640, 360);
  const recipes: UiRecipeBookEntry[] = Array.from({ length: 9 }, (_, index) => ({
    id: String(index), name: 'A recipe with quite a long name', status: index % 2 ? 'missing' : 'ready', output: { itemKind: 'wood', quantity: 1 },
    ingredients: [{ name: 'A thing with quite a long name', itemKind: 'wood', have: 128, need: 128 }],
  }));
  root.mount(uiRecipeBook({ id: 'book', recipes, selected: null, artwork: { wood: { ...wood, image: image as unknown as typeof wood.image } }, onSelect: vi.fn(), onPlace: vi.fn() })); root.arrange();
  const elements = root.entries().map(entry => entry.element), rows = elements.filter(element => element.kind === 'recipe-row');
  expect(rows).toHaveLength(7);
  for (const line of [...rows, ...elements.filter(element => element.kind === 'recipe-ingredient')]) {
    const edge = await painted(line);
    expect(Math.min(edge.left, edge.top, edge.right, edge.bottom), line.kind).toBeGreaterThanOrEqual(0);
    // The page itself cuts nothing off either.
    expect(line.clip).toEqual(line.rect);
  }
  const plain = await painted(rows[1]!), next = await painted(rows[2]!);
  expect(plain.bottom + next.top + rows[2]!.rect.y - (rows[1]!.rect.y + rows[1]!.rect.height)).toBeGreaterThanOrEqual(2);
  // Seven lines, the search and the page buttons still fit on the page.
  const pager = elements.find(element => element.label === 'Next page')!;
  expect(pager.clip).toEqual(pager.rect);
  root.dispose();
});
