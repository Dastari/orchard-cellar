import type { ItemStack } from '@orchard/sim';
import { itemDefinition } from '@orchard/sim/item-containers';
import { resolveFramePaneSlots } from '../../content-frame.js';
import type { UiStatusState } from '../skin/grounds.js';
import { type UiContentFrameElement, type UiContentFrameOptions } from './content-frame.js';
import { frameCapacities, uiFramePaneCells } from './frame-cells.js';
import { uiInventoryGrid, uiSlot } from './inventory.js';
import { uiMachineBackpack } from './machine/backpack.js';
import type { UiRecipeGroup } from './recipe-list.js';
import { uiTooltip } from './tooltip.js';
import { uiTradeBench, type UiTradeBenchModel, type UiTradeBenchPiece } from './trade-bench.js';

export type UiRecipeStatus = 'ready' | 'missing' | 'station' | 'locked';
export interface UiCraftingRecipe extends Partial<Pick<UiTradeBenchPiece, 'group' | 'line' | 'gives' | 'quality' | 'pieces' | 'experience' | 'firstBonus' | 'firstPieceFactor' | 'tradeBook' | 'unknown'>> {
  readonly id: string; readonly label: string; readonly detail?: string; readonly pattern?: readonly (string | null)[];
  /** What it makes, whether it can be made here and what it needs. */
  readonly output?: ItemStack; readonly status?: UiRecipeStatus;
  /** Why it cannot be made here (a skill, or a station out of reach), shown on its page. */
  readonly reason?: string;
  readonly ingredients?: readonly { readonly itemKind: string; readonly name: string; readonly need: number; readonly have: number }[];
}
export interface UiCraftingSnapshot {
  readonly recipes: readonly UiCraftingRecipe[]; readonly selected: string | null;
  /** The kinds of goods the list can be narrowed to. */ readonly groups?: readonly UiRecipeGroup[];
  readonly pattern: readonly (string | null)[];
  /** What lies in the nine places makes this, and by which recipe. */ readonly output: ItemStack | null; readonly making?: string | null;
  readonly requirement?: string;
  /** No workbench is near: the window shows work by hand and does not speak of a bench. */
  readonly byHand?: boolean;
}
export interface UiCraftingFrameOptions extends UiContentFrameOptions {
  readonly crafting: UiCraftingSnapshot; readonly recipeFilter?: string;
  /** The player looks at a recipe: its pattern stands in the nine places as a faint picture, and nothing moves. */
  readonly onLook?: (id: string) => void;
  /** Lays the goods of a recipe out. */ readonly onRecipe: (id: string) => void;
  readonly onRecipeFilter: (query: string) => void;
  /** Takes what the nine places make. */ readonly onCraft: (all: boolean) => void;
  /** Makes a recipe straight from the bag, without laying it out. */ readonly onMake?: (id: string, pieces: number) => void;
  /** Sees whether something comes of goods that fit nothing one knows. */ readonly onTry?: () => void;
}
export interface UiCraftingFrameElement extends UiContentFrameElement {
  updateCrafting(snapshot: UiCraftingSnapshot): void;
  /** Tell the bench how much room it has. */
  setCraftingViewport(width: number, height: number, touch?: boolean): void;
}
const RESULT_HINT = 'Take the result. Shift-click to craft as many as you can.', PLACES = 9;

/** The workbench, and work by hand: the one bench window with the nine places to lay things out in (wiki:
 * Decisions/Craft-D7). Looking at a recipe shows its pattern, Place lays the goods out, and Make takes them from the bag. */
export function uiCraftingFrame(options: UiCraftingFrameOptions): UiCraftingFrameElement {
  const { definition, controller } = options, common = { controller, artwork: options.artwork, iconAnimation: options.iconAnimation, contentRegistry: options.contentRegistry };
  let snapshot = options.crafting;
  const paneOf = (container: string) => definition.panes.find(pane => 'self' in pane.bind && pane.bind.self === container);
  const bindings = (pane: UiContentFrameOptions['definition']['panes'][number] | undefined) => pane ? resolveFramePaneSlots(pane, options.aliases, options.registry, frameCapacities(options)) : [];
  const grid = paneOf('crafting'), places = bindings(grid).slice(0, PLACES), bagPane = paneOf('backpack'), bagSlots = bindings(bagPane), bag = bagSlots[0]?.containerId ?? 'backpack', belt = definition.hotbar ? options.aliases.hotbar : undefined;
  const at = places[0]?.containerId ?? 'crafting', laid = (index: number) => controller?.model.stack({ container: at, index }) ?? null;
  const any = () => places.some(({ index }) => laid(index) !== null);
  /** Something lies where the chosen pattern wants something else. */
  const blocked = () => snapshot.pattern.some(Boolean) && places.some(({ index }) => { const stack = laid(index); return stack !== null && stack.itemKind !== snapshot.pattern[index]; });

  /** Whoever lays things out sees what comes of it, until they pick a line of the list. */
  let follow = true;
  /** What lies there makes something else than the chosen piece, and that is what the page shows. */
  const byHand = () => !!snapshot.output && follow && (snapshot.making ? snapshot.making !== snapshot.selected : snapshot.selected === null);
  /** What lies there makes nothing one knows, and it is not the beginning of the chosen pattern. */
  const loose = () => follow && !snapshot.output && any() && (snapshot.selected === null || blocked() || chosen()?.unknown !== undefined);
  /** What the nine places make, unless the page shows another piece. */
  const lying = () => snapshot.output && (byHand() || !snapshot.making || snapshot.making === snapshot.selected) ? snapshot.output : null;

  // What lies in the nine places comes out here. While they are empty the place shows the chosen piece, which a press makes.
  const chosen = () => snapshot.recipes.find(({ id }) => id === snapshot.selected) ?? null;
  const straight = () => { const recipe = chosen(); return !lying() && options.onMake && recipe && !recipe.unknown && (recipe.status ?? 'ready') === 'ready' && recipe.output ? recipe : null; };
  const result = uiSlot({ label: 'Craft result', activateOn: 'up', ...common, controller: undefined, stack: () => lying() ?? straight()?.output ?? null, ghost: () => { const recipe = chosen(); return recipe && !recipe.unknown ? recipe.output ?? null : null; },
    onPress: event => { if (snapshot.requirement && lying()) return; const recipe = straight(); if (lying()) options.onCraft(event.shiftKey === true); else if (recipe) options.onMake!(recipe.id, event.shiftKey === true ? piecesOf(recipe) : 1); } });
  const slots = uiInventoryGrid({ ...common, id: `${definition.id}.pane.${grid?.id ?? 'grid'}`, container: at, columns: 3, fixedColumns: true, layout: { width: 'fit', shrink: 0 },
    ...(grid ? { cells: uiFramePaneCells(definition, grid, bindings(grid)).slice(0, PLACES) } : { count: PLACES }),
    // Under goods that do not fit it the pattern would only confuse.
    ghost: index => { const itemKind = blocked() ? null : snapshot.pattern[index]; return itemKind ? { itemKind, quantity: 1 } : null; } });

  const piecesOf = (recipe: UiCraftingRecipe) => recipe.pieces ?? (recipe.ingredients?.length ? Math.min(...recipe.ingredients.map(({ need, have }) => Math.floor(have / need))) : (recipe.status ?? 'ready') === 'ready' ? 1 : 0);
  const pieceOf = (recipe: UiCraftingRecipe): UiTradeBenchPiece => { const { id, label, detail, status = 'ready', reason, output = { itemKind: id, quantity: 1 }, ingredients = [], group = '', line = '', gives = [], experience = 0, firstBonus = 0, unknown } = recipe;
    return { id, name: label, output, group, line, gives, experience, firstBonus, pieces: status === 'ready' || status === 'missing' ? piecesOf(recipe) : 0, needs: ingredients.map(({ itemKind, name, need, have }) => ({ itemKind, name, needed: need, carried: have })),
      ...(recipe.quality ? { quality: recipe.quality } : {}), ...(recipe.firstPieceFactor === undefined ? {} : { firstPieceFactor: recipe.firstPieceFactor }), ...(recipe.tradeBook ? { tradeBook: recipe.tradeBook } : {}), ...(unknown ? { unknown } : {}),
      ...(status === 'locked' || status === 'station' ? { locked: reason ?? (detail ? `Needs: ${detail}` : 'Not yet') } : {}) }; };
  let pieces: readonly UiTradeBenchPiece[] = [], from: readonly UiCraftingRecipe[] | null = null;
  const nameOf = (stack: ItemStack) => snapshot.recipes.find(({ output, unknown }) => !unknown && output?.itemKind === stack.itemKind)?.label ?? options.contentRegistry?.()?.items.get(`item:${stack.itemKind}`)?.displayName ?? itemDefinition(stack.itemKind)?.displayName ?? stack.itemKind;
  const notice = (): { readonly state: UiStatusState; readonly text: string } => snapshot.requirement ? { state: 'locked', text: snapshot.requirement } : snapshot.output ? { state: 'ready', text: `Ready: ${nameOf(snapshot.output)}` }
    : any() ? { state: 'needs', text: options.onTry ? 'It fits nothing you know' : 'This makes nothing yet' } : { state: 'needs', text: 'Pick a recipe' };
  const laidPiece = (): UiTradeBenchPiece | null => {
    if (!byHand()) return null; const output = snapshot.output!, recipe = snapshot.recipes.find(({ id, unknown }) => id === snapshot.making && !unknown);
    const stacks = places.flatMap(({ index }) => laid(index) ?? []), pieces = stacks.length ? Math.min(...stacks.map(({ quantity }) => quantity)) : 1;
    const base: UiTradeBenchPiece = recipe ? pieceOf(recipe) : { id: snapshot.making ?? output.itemKind, name: nameOf(output), output, group: '', line: '', gives: [], experience: 0, firstBonus: 0, pieces, needs: [] };
    // What lies there is what it needs, whether or not anybody knows the recipe.
    const kinds = [...new Set(stacks.map(({ itemKind }) => itemKind))].map(itemKind => ({ itemKind, own: stacks.filter(stack => stack.itemKind === itemKind) }));
    const needs = kinds.map(({ itemKind, own }) => ({ itemKind, name: nameOf(own[0]!), needed: own.length, carried: own.reduce((sum, { quantity }) => sum + quantity, 0) }));
    return { ...base, output, pieces, needs: needs.length ? needs : base.needs, locked: snapshot.requirement ?? '' };
  };
  const model = (): UiTradeBenchModel => { if (from !== snapshot.recipes) { from = snapshot.recipes; pieces = snapshot.recipes.map(pieceOf); }
    return { id: 'crafting', title: snapshot.byHand ? 'By Hand' : 'Workbench', pieces, selected: byHand() || options.onTry && loose() ? null : snapshot.selected, laid: laidPiece(), ...(snapshot.groups ? { groups: snapshot.groups } : {}), notice: notice() }; };

  const controls = options.inventoryControls?.[bag], capacity = () => Math.min(bagSlots.length, controls?.capacity?.() ?? Infinity);
  const used = () => { let count = 0; for (let index = 0, end = capacity(); index < end; index++) if (controller?.model.stack({ container: bag, index })) count++; return count; };
  const bench = uiTradeBench({ model: model(), artwork: options.artwork, iconAnimation: options.iconAnimation, result: uiTooltip(() => snapshot.requirement ?? RESULT_HINT, result), query: options.recipeFilter, onQuery: options.onRecipeFilter, onClose: options.onClose,
    pattern: { slots, any, blocked, place: id => options.onRecipe(id), clear: () => { for (const { index } of places) if (laid(index)) controller?.quickMove({ container: at, index }); }, loose, ...(options.onTry ? { attempt: options.onTry } : {}) },
    onSelect: id => { follow = false; snapshot = { ...snapshot, selected: id, pattern: chosenPattern(id) }; options.onLook?.(id); refresh(); },
    // One piece comes from what lies there. More of a known piece come from the bag as well, and what lies there goes last.
    onMake: (id, count) => { if (lying() && (count === 1 || byHand() || !options.onMake)) options.onCraft(count > 1); else options.onMake?.(id, count); },
    ...(bagPane ? { bagCapacity: capacity, ...(options.slotActions ? { bagActions: options.slotActions } : {}), bag: ({ rows, columns, touch, onClose }) => uiMachineBackpack({ id: `${definition.id}.backpack`, rows, columns, touch, usable: item => bench.benchUses(item.itemKind), hint: () => touch ? 'Tap lays a stack out.' : 'Shift-click lays a stack out.',
      used: () => ({ count: used(), capacity: capacity() }), ...(options.slotActions ? { actions: options.slotActions } : {}), backpack: { ...common, ...controls, id: `${definition.id}.pane.${bagPane.id}`, container: bag, cells: uiFramePaneCells(definition, bagPane, bagSlots) },
      ...(belt ? { belt: { ...common, container: belt, selected: options.hotbarSelected ?? (() => -1), ...(options.hotbarStatus ? { cellStatus: options.hotbarStatus } : {}) } } : {}), ...(onClose ? { onClose } : {}) }) } : {}) });
  const chosenPattern = (id: string) => snapshot.recipes.find(recipe => recipe.id === id)?.pattern ?? [];
  let bagSize = capacity();
  const refresh = () => {
    result.setDisabled(!lying() && !straight() || Boolean(snapshot.requirement && lying())); result.invalidate(); slots.invalidate(); bench.updateBench(model());
    if (capacity() !== bagSize) { bagSize = capacity(); bench.invalidate(); }
  };
  const kinds = () => places.map(({ index }) => laid(index)?.itemKind ?? '').join();
  let lies = kinds();
  const updateCrafting = (next: UiCraftingSnapshot): void => { const now = kinds(); if (now !== lies || next.making !== snapshot.making || next.output?.itemKind !== snapshot.output?.itemKind) follow = true; lies = now; snapshot = next; refresh(); };
  refresh();
  return Object.assign(bench, { updateCrafting, setCraftingViewport: (width: number, height: number, touch = false) => bench.arrangeBench(width, height, touch), updateState: () => {}, updateTiming: () => {} });
}
