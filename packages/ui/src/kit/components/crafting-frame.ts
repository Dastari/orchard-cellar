import type { ItemStack } from '@orchard/sim';
import { UiElement } from '../runtime/element.js';
import { type UiContentFrameElement, type UiContentFrameOptions } from './content-frame.js';
import { uiStationFrame } from './machine/station-frame.js';
import { uiSlot } from './inventory.js';
import { uiRecipeBook, type UiRecipeBookElement, type UiRecipeBookEntry, type UiRecipeStatus } from './recipe-book.js';
import { uiTooltip } from './tooltip.js';
import { measureUiElement } from '../layout/measure.js';

export interface UiCraftingRecipe {
  readonly id: string; readonly label: string; readonly detail?: string; readonly pattern?: readonly (string | null)[];
  /** Recipe-book presentation: what it makes, whether it can be made here and what it needs. */
  readonly output?: ItemStack; readonly status?: UiRecipeStatus;
  /** Why the recipe cannot be placed (skill rank or missing station), shown visibly in the book. */
  readonly reason?: string;
  readonly ingredients?: readonly { readonly itemKind: string; readonly name: string; readonly need: number; readonly have: number }[];
}
export interface UiCraftingSnapshot {
  readonly recipes: readonly UiCraftingRecipe[]; readonly selected: string | null;
  readonly pattern: readonly (string | null)[]; readonly output: ItemStack | null;
  /** What making it once takes. The pattern alone cannot tell: two wheat may lie in one place. */
  readonly needs?: readonly { readonly itemKind: string; readonly quantity: number }[];
  readonly requirement?: string;
  /** No workbench is near: the window shows work by hand and does not speak of a bench. */
  readonly byHand?: boolean;
  /** Journeyman experience for making it once, and whether it includes the first-piece bonus. */
  readonly experience?: number;
  readonly firstBonus?: number;
  readonly firstFactor?: number;
}
export interface UiCraftingFrameOptions extends UiContentFrameOptions {
  readonly crafting: UiCraftingSnapshot; readonly recipeFilter?: string;
  readonly onRecipe: (id: string) => void; readonly onRecipeFilter: (query: string) => void;
  readonly onCraft: (all: boolean) => void;
  /** Start with the recipe book open (for example when a recipe link opened the bench). */
  readonly bookOpen?: boolean;
}
export interface UiCraftingFrameElement extends UiContentFrameElement {
  updateCrafting(snapshot: UiCraftingSnapshot): void;
  /** Open or close the recipe book beside the bench. */
  setRecipeBook(open: boolean): void;
  /** Tell the bench how much room it has; the open book replaces the bench when both cannot fit. */
  setCraftingViewport(width: number, height: number, touch?: boolean): void;
}

const RESULT_HINT = 'Take the result. Shift-click to craft as many as you can.';

/** Approved crafting: the bench is a machine window with the 3×3 pattern, what it makes and the backpack beside it.
 * Recipes live in a separate two-page recipe book opened from the bench's Recipes button; placing a recipe
 * ghost-fills the pattern. The book and bench share one host root and one input scope. */
export function uiCraftingFrame(options: UiCraftingFrameOptions): UiCraftingFrameElement {
  let snapshot = options.crafting, query = options.recipeFilter ?? '', open = options.bookOpen ?? false, selected = snapshot.selected ?? snapshot.recipes[0]?.id ?? null;
  // The bench is a machine window: its nine places, what they make, and the backpack beside it.
  const result = uiSlot({ label: 'Craft result', activateOn: 'up', artwork: options.artwork, iconAnimation: options.iconAnimation, contentRegistry: options.contentRegistry, stack: () => snapshot.output,
    onPress: event => { if (snapshot.output && !snapshot.requirement) options.onCraft(event.shiftKey === true); } });
  const hinted = uiTooltip(() => snapshot.requirement ?? RESULT_HINT, result);
  const frame = uiStationFrame({ ...options, bench: { crafting: () => snapshot, result: hinted, craft: all => { if (snapshot.output && !snapshot.requirement) options.onCraft(all); }, recipes: () => setRecipeBook(!open) } });
  const entries = (): UiRecipeBookEntry[] => snapshot.recipes.map(recipe => ({ id: recipe.id, name: recipe.label,
    output: recipe.output ?? { itemKind: recipe.id, quantity: 1 }, status: recipe.status ?? 'ready',
    ...(recipe.status === 'station' && recipe.detail ? { station: recipe.detail } : {}), ...(recipe.reason ? { reason: recipe.reason } : {}), ingredients: recipe.ingredients ?? [] }));
  let book: UiRecipeBookElement | null = null;
  const compactHeight = (width: number, height: number) => width < 312 ? Math.max(0, Math.min(368, height - 24)) : undefined;
  const createBook = () => uiRecipeBook({ id: 'crafting.recipes', recipes: entries(), selected, compactHeight: compactHeight(viewport.width, viewport.height), artwork: options.artwork, query,
    onSelect: id => { selected = id; },
    // Every press asks the authority to place the pattern, so a refusal (a grid holding other items) is
    // reported each time rather than swallowed as "already selected" (BUG-037).
    onPlace: id => { options.onRecipe(id); selected = id; if (crowded) setRecipeBook(false); },
    onQuery: value => { query = value; options.onRecipeFilter(value); },
    onClose: () => setRecipeBook(false) });
  // Desktop sets the book beside the bench; tall narrow screens stack it above. When neither fits (the
  // game's small logical viewports), the open book takes the bench's place and placing a recipe returns to it.
  let crowded = false, viewport = { width: Infinity, height: Infinity };
  const host = new UiElement({ id: 'crafting.host', kind: 'crafting-bench', label: 'Crafting', style: { display: 'flex', direction: 'row', wrap: true, gap: 8, align: 'center', justify: 'center', alignSelf: 'center' }, children: [frame] });
  const applyCrowding = () => {
    let next = false; if (!book) frame.setBeside(false);
    if (book && Number.isFinite(viewport.width + viewport.height)) {
      frame.setBeside(false); frame.setStyle({ visible: true });
      const b = measureUiElement(book, viewport).preferred; let f = measureUiElement(frame, viewport).preferred;
      // The open book lies where the backpack is, unless the screen has room for all three.
      if (b.width + 8 + f.width > viewport.width) { frame.setBeside(true); f = measureUiElement(frame, viewport).preferred; }
      next = b.width + 8 + f.width > viewport.width && b.height + 8 + f.height > viewport.height;
    }
    crowded = next; frame.setStyle({ visible: !crowded });
  };
  const rebuild = () => {
    const current = book;
    book = open ? createBook() : null;
    host.replaceChildren(book ? [book, frame] : [frame]);
    current?.dispose();
    applyCrowding();
  };
  /** The host's viewport, so the open book can take the bench's place when neither fits beside or above it. */
  const setCraftingViewport = (width: number, height: number, touch = false) => {
    frame.setStationViewport(width, height, touch);
    if (viewport.width === width && viewport.height === height) return;
    const reflow = compactHeight(viewport.width, viewport.height) !== compactHeight(width, height);
    viewport = { width, height };
    if (book && reflow) rebuild();
    else applyCrowding();
  };
  function setRecipeBook(next: boolean): void { if (next === open) return; open = next; rebuild(); }
  const updateCrafting = (next: UiCraftingSnapshot): void => {
    const changed = snapshot.recipes.length !== next.recipes.length || snapshot.recipes.some((row, index) => { const other = next.recipes[index]!;
      return row.id !== other.id || row.label !== other.label || row.status !== other.status
        || row.reason !== other.reason || row.detail !== other.detail || row.output?.quantity !== other.output?.quantity
        || row.output?.itemKind !== other.output?.itemKind || JSON.stringify(row.ingredients) !== JSON.stringify(other.ingredients); });
    snapshot = next; if (next.selected) selected = next.selected;
    result.setDisabled(!next.output || Boolean(next.requirement)); result.invalidate(); frame.refreshStation();
    if (changed) book?.updateRecipeBook(entries());
  };
  rebuild(); updateCrafting(snapshot);
  return Object.assign(host, { updateCrafting, setRecipeBook, setCraftingViewport, setStationViewport: frame.setStationViewport, updateState: frame.updateState, updateTiming: frame.updateTiming });
}
