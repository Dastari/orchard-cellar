import type { ItemStack } from '@orchard/sim';
import { itemDefinition } from '@orchard/sim/item-containers';
import type { LoadedAsset } from '../assets.js';
import type { UiKitArt } from '../kit/components/art.js';
import { uiSlot } from '../kit/components/inventory.js';
import { UiInventoryFilter } from '../kit/components/inventory-panel.js';
import { uiFlex } from '../kit/components/layout.js';
import { uiMachineBackpack } from '../kit/components/machine/backpack.js';
import { uiFreightCommand, uiFreightModel, uiFreightRoom, uiMachineHold, type UiFreightFacts } from '../kit/components/machine/carriers.js';
import { UI_MACHINE_BAG, UI_MACHINE_WIDTHS, type UiMachineArrangement } from '../kit/components/machine/layout.js';
import { UI_STORE_SEARCH, type UiMachineAction, type UiMachineModel } from '../kit/components/machine/model.js';
import { UI_POWERED_ACTIONS, UI_POWERED_FUEL, uiMachineTakes, uiPoweredMachineModel, type UiPoweredMachineFacts } from '../kit/components/machine/powered.js';
import { uiStoreSearch, type UiStoreSearch } from '../kit/components/machine/store-search.js';
import { uiMachineWindow, type UiMachineWindowElement } from '../kit/components/machine/window.js';
import { UI_STORE_LOOK_FOOT, uiStoreLook, type UiStoreLook } from '../kit/components/store-look.js';
import { uiWindow, type UiWindowElement } from '../kit/components/window.js';
import { uiFixed } from '../kit/layout/box.js';
import { measurePixelText } from '../pixel-ui.js';
import { UiElement } from '../kit/runtime/element.js';
import { UiRoot } from '../kit/runtime/root.js';
import { inventoryMenuZoom } from './inventory-menus.js';

export { UI_POWERED_ACTIONS, uiPoweredCommand, type UiPoweredMachineFacts } from '../kit/components/machine/powered.js';
export { uiFreightCommand, type UiFreightCommand, type UiFreightFacts } from '../kit/components/machine/carriers.js';
export type { UiMachineWorldPicture } from '../kit/components/machine/model.js';

/** What the window shows, whatever it belongs to: a machine of the workshop or a freight car. */
export interface GameMachinePane {
  readonly model: UiMachineModel; readonly fuel: ItemStack | null;
  /** What lies in the places of a store. */ readonly hold: readonly (ItemStack | null)[];
  /** The filled chest in it that is open, to look inside. */ readonly inside?: GameLookInside;
  /** What the player carries, where goods go in from the backpack. */ readonly bag: readonly (ItemStack | null)[] | undefined;
  readonly takes: (item: ItemStack) => boolean;
  readonly name: (itemKind: string) => string;
  /** The places can be put in order. A bin keeps its goods in order by itself. */ readonly sort?: { readonly disabled: boolean };
}
/** A filled chest in a freight car, opened to look into it. It stands in the place of the backpack. */
export interface GameLookInside {
  /** Another one builds the window anew. */ readonly key: string; readonly title: string; readonly look: UiStoreLook;
  readonly capacity: number; readonly columns: number; readonly rows: number; readonly cells: readonly (ItemStack & { readonly index: number })[];
  /** Nobody beside the car, or it moves. */ readonly takeDisabled: boolean;
}
/** Closes the chest that is open, and takes it into the arms. */
export const UI_LOOK_ACTIONS = { close: 'look:close', take: 'look:take' } as const;
/** Puts the goods of a freight car in order. */
export const UI_FREIGHT_SORT = 'sort';
/** Whether there is something to put in order, and somebody beside the car who may. */
export const uiFreightSorts = (facts: UiFreightFacts): boolean => facts.standing && facts.near && facts.cargo.length > 1;
export function gameMachinePane(facts: UiPoweredMachineFacts): GameMachinePane {
  const waiting = facts.view.fuel?.stock[0];
  return { model: uiPoweredMachineModel(facts), fuel: waiting ? { itemKind: waiting.kind, quantity: waiting.count } : null, hold: uiMachineHold(facts.view), bag: facts.bag, takes: item => uiMachineTakes(facts, item), name: facts.name };
}
export function gameFreightPane(facts: UiFreightFacts, inside?: GameLookInside | null): GameMachinePane {
  const { cargo, stowed = [], places } = facts;
  return { ...(inside ? { inside } : {}), model: uiFreightModel(facts), fuel: null, hold: [...cargo, ...Array<null>(Math.max(0, places - cargo.length - stowed.length)).fill(null), ...stowed], bag: facts.bag, takes: item => uiFreightCommand('put', facts, item) !== null && uiFreightRoom(facts, item) > 0, name: facts.name, sort: { disabled: !uiFreightSorts(facts) } };
}
export interface GameMachineWindowOptions {
  readonly pane: GameMachinePane; readonly art?: UiKitArt; readonly artwork?: Readonly<Record<string, LoadedAsset>>;
  /** `of` is the stack that was pressed, in the machine or in the backpack. */
  readonly onAction: (id: string, of?: ItemStack | null) => void; readonly onClose: () => void;
  /** Puts the backpack beside the machine in order. */ readonly onSortBag?: () => void;
}
const BAG_WIDTH = 195, GAP = 6;
/** The window of one machine over the whole screen, with the backpack beside it where goods go in from there. The host
 * gives it what to show and a canvas. */
export class GameMachineWindow {
  readonly root: UiRoot;
  private readonly window: UiMachineWindowElement;
  private readonly host: UiElement;
  private pane: GameMachinePane;
  private backpack: UiWindowElement | null = null;
  private bagOpen = false;
  private touch = false;
  private arranged = '';
  private readonly bagFilter = new UiInventoryFilter();
  /** Search in the places of a bin or a freight car. */ private readonly search: UiStoreSearch | null;
  constructor(private readonly options: GameMachineWindowOptions) {
    this.pane = options.pane;
    const label = (item: ItemStack) => this.pane.name(item.itemKind);
    this.search = this.pane.model.grid?.[0]?.startsWith('hold:') ? uiStoreSearch({ id: 'machine.search', label, onChange: () => { this.window.updateMachine(this.model()); this.root.invalidate(true); } }) : null;
    this.window = uiMachineWindow({ model: this.model(), dims: key => key.startsWith('hold:') && this.search?.hides(this.held(key)) === true, artwork: options.artwork, iconAnimation: animation, onClose: options.onClose,
      onAction: id => { if (id === UI_MACHINE_BAG.id) { this.bagOpen = !this.bagOpen; this.place(); } else if (id === UI_STORE_SEARCH) this.search?.toggle(); else options.onAction(id); },
      slot: key => {
        if (key === UI_STORE_SEARCH) return this.search?.field;
        if (key.startsWith('hold:')) { const held = () => this.held(key); return uiSlot({ id: `machine.${key}`, label: 'In it', artwork: options.artwork, iconAnimation: animation, stack: held, activateOn: 'up', onPress: () => { const stack = held(); if (stack) options.onAction(UI_POWERED_ACTIONS.take, stack); } }); }
        if (key !== UI_POWERED_FUEL) return undefined;
        // It shows what waits to burn. Fuel goes in with the button, or along a belt.
        const slot = uiSlot({ label: 'Fuel', artwork: options.artwork, iconAnimation: animation, stack: () => this.pane.fuel });
        slot.focusable = false; slot.pointerMode = 'passthrough'; return slot;
      } });
    this.root = new UiRoot({ art: options.art, label: this.pane.model.title });
    this.host = new UiElement({ id: 'machine.host', kind: 'station', label: this.pane.model.title, style: { display: 'flex', shrink: 0 }, children: [this.window] });
    this.root.mount(uiFlex({ width: 'grow', height: 'grow', align: 'center', justify: 'center' }, [this.host]));
  }
  update(pane: GameMachinePane): void { this.pane = pane; this.bagFilter.refresh(); this.window.updateMachine(this.model()); this.place(); this.root.invalidate(true); }
  /** Chooses the drawn layout that fits: beside each other on a desktop, one column on a phone, two on its side. */
  resize(width: number, height: number, dpr: number, scale: number, touch: boolean): void {
    const { root } = this; this.touch = touch;
    root.setScale(scale); root.setZoom(inventoryMenuZoom(touch, Math.floor(width / scale), Math.floor(height / scale), true)); root.resize(width, height, dpr);
    this.place(); root.arrange();
  }
  /** Puts away the backpack that was opened over the machine. False when there is none. */
  back(): boolean { if (this.pane.inside) { this.options.onAction(UI_LOOK_ACTIONS.close); return true; } if (!this.bagOpen) return false; this.bagOpen = false; this.place(); return true; }
  dispose(): void { this.root.dispose(); }
  /** What lies in a place. A bin may keep more kinds than its window has places: while the player searches, what matches comes first. */
  private held(key: string): ItemStack | null {
    const { hold, sort } = this.pane, { search } = this, at = Number(key.slice(5));
    return (sort || !search?.open ? hold : [...hold.filter(stack => !search.hides(stack)), ...hold.filter(stack => search.hides(stack))])[at] ?? null;
  }
  /** The model with the two small buttons every store has. */
  private model(): UiMachineModel {
    const { pane: { model, sort }, search } = this; if (!search) return model;
    const tools: UiMachineAction[] = [search.action, ...(sort ? [{ id: UI_FREIGHT_SORT, label: 'Sort', icon: 'sort', round: true, disabled: sort.disabled } as const] : [])];
    return { ...model, ...(search.open ? { searching: true } : {}), tools };
  }
  private place(): void {
    const { root, host, window, pane } = this, { inside } = pane, { width, height } = root.viewport, own = pane.model.size === 'full' ? 'full' : 'belts', bag = pane.bag !== undefined;
    const arrangement: UiMachineArrangement = width >= UI_MACHINE_WIDTHS[own] && height >= 292 ? own : width >= UI_MACHINE_WIDTHS.wide ? 'wide' : 'phone';
    const beside = bag && width >= UI_MACHINE_WIDTHS[arrangement] + GAP + BAG_WIDTH && height >= 230;
    window.arrange(arrangement, { width, height, bag: bag && !beside });
    const shown = inside !== undefined || bag && (beside || this.bagOpen), low = !beside && height < 300 && width >= 344, columns = low ? 10 : 5, cells = pane.bag?.length ?? 0;
    const rows = Math.max(1, Math.min(low ? 3 : 4, Math.floor((height - (low ? 98 : 116)) / 33), Math.ceil(cells / columns))), key = `${shown}:${beside}:${low}:${rows}:${cells}:${inside ? `${inside.key}:${inside.capacity}:${inside.takeDisabled}:${height}` : ''}`;
    if (key === this.arranged) return; this.arranged = key;
    // A phone's keyboard makes the screen lower: the search stays under the player's typing.
    const typing = this.bagFilter.editor.snapshot().focused; this.backpack?.dispose(); this.backpack = inside ? this.lookInside(inside, width, height, low) : shown ? this.bag(rows, columns, !beside, cells) : null;
    // Where there is no room beside the machine the backpack lies over it, as it does over a furnace.
    host.setStyle(beside ? { display: 'flex', direction: 'row', gap: GAP, align: 'stretch' } : { display: 'stack' });
    for (const child of [...host.children]) if (child !== window) host.remove(child);
    if (this.backpack) host.append(beside ? this.backpack : new UiElement({ kind: 'station-bag', pointerMode: 'passthrough', style: { display: 'flex', position: 'absolute', inset: { right: uiFixed(0), bottom: uiFixed(0) } }, children: [this.backpack] }));
    if (typing && this.backpack) find(this.backpack, 'machine.bag.filter')?.requestFocus();
    root.invalidate(true);
  }
  private lookInside({ title, look, capacity, columns, rows, takeDisabled }: GameLookInside, width: number, height: number, low: boolean): UiWindowElement {
    const { options } = this, close = () => options.onAction(UI_LOOK_ACTIONS.close);
    return uiWindow({ id: 'machine.look', title, onClose: close, closeLabel: `Close ${title}`, layout: { direction: 'column', align: 'center', minWidth: uiFixed(measurePixelText(title, 1, 'bold') + 60) }, children: [
      uiStoreLook({ id: 'machine.look.in', container: 'inside', label: 'In it', count: capacity, columns: low ? Math.max(8, columns) : columns, fixedColumns: true, rows, maxWidth: width - 66, maxRows: Math.max(1, Math.floor((height - 116 - UI_STORE_LOOK_FOOT) / 33)),
        look, takeDisabled, onTake: () => options.onAction(UI_LOOK_ACTIONS.take), itemLabel: item => this.pane.name(item.itemKind), artwork: options.artwork, iconAnimation: animation,
        stack: index => this.pane.inside?.cells.find(cell => cell.index === index) ?? null }),
    ] });
  }
  private bag(rows: number, columns: number, closable: boolean, count: number): UiWindowElement {
    const { options } = this, at = (index: number) => this.pane.bag?.[index] ?? null;
    return uiMachineBackpack({ id: 'machine.backpack', rows, columns, touch: this.touch, usable: item => this.pane.takes(item), hint: () => this.touch ? 'Tap puts a stack in.' : 'Press puts a stack in.',
      used: () => ({ count: this.pane.bag?.filter(Boolean).length ?? 0, capacity: count }),
      backpack: { id: 'machine.bag', container: 'backpack', count, filterModel: this.bagFilter, itemLabel: item => this.pane.name(item.itemKind), ...(options.onSortBag ? { onSort: options.onSortBag } : {}), stack: at, artwork: options.artwork, iconAnimation: animation, activateOn: 'up', onActivate: index => { const stack = at(index); if (stack && this.pane.takes(stack)) options.onAction(UI_POWERED_ACTIONS.put, stack); } },
      ...(closable ? { onClose: () => { this.bagOpen = false; this.place(); } } : {}) });
  }
}
const find = (node: UiElement, id: string): UiElement | undefined => node.id === id ? node : node.children.map(child => find(child, id)).find(Boolean);
const animation = ({ itemKind }: { readonly itemKind: string }) => itemDefinition(itemKind)?.iconAnimation ?? 'idle';
