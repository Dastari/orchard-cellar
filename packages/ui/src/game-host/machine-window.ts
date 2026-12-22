import type { ItemStack } from '@orchard/sim';
import { itemDefinition } from '@orchard/sim/item-containers';
import type { LoadedAsset } from '../assets.js';
import type { UiKitArt } from '../kit/components/art.js';
import { uiSlot } from '../kit/components/inventory.js';
import { uiFlex } from '../kit/components/layout.js';
import { uiMachineBackpack } from '../kit/components/machine/backpack.js';
import { uiFreightCommand, uiFreightModel, uiFreightRoom, uiMachineHold, type UiFreightFacts } from '../kit/components/machine/carriers.js';
import { UI_MACHINE_BAG, UI_MACHINE_WIDTHS, type UiMachineArrangement } from '../kit/components/machine/layout.js';
import type { UiMachineModel } from '../kit/components/machine/model.js';
import { UI_POWERED_ACTIONS, UI_POWERED_FUEL, uiMachineTakes, uiPoweredMachineModel, type UiPoweredMachineFacts } from '../kit/components/machine/powered.js';
import { uiMachineWindow, type UiMachineWindowElement } from '../kit/components/machine/window.js';
import type { UiWindowElement } from '../kit/components/window.js';
import { uiFixed } from '../kit/layout/box.js';
import { UiElement } from '../kit/runtime/element.js';
import { UiRoot } from '../kit/runtime/root.js';
import { inventoryMenuZoom } from './inventory-menus.js';

export { UI_POWERED_ACTIONS, uiPoweredCommand, type UiPoweredMachineFacts } from '../kit/components/machine/powered.js';
export { uiFreightCommand, type UiFreightCommand, type UiFreightFacts } from '../kit/components/machine/carriers.js';
export type { UiMachineWorldPicture } from '../kit/components/machine/model.js';

/** What the window shows, whatever it belongs to: a machine of the workshop or a freight car. */
export interface GameMachinePane {
  readonly model: UiMachineModel; readonly fuel: ItemStack | null;
  /** What lies in the places of a store. */ readonly hold: readonly ItemStack[];
  /** What the player carries, where goods go in from the backpack. */ readonly bag: readonly (ItemStack | null)[] | undefined;
  readonly takes: (item: ItemStack) => boolean;
}
export function gameMachinePane(facts: UiPoweredMachineFacts): GameMachinePane {
  const waiting = facts.view.fuel?.stock[0];
  return { model: uiPoweredMachineModel(facts), fuel: waiting ? { itemKind: waiting.kind, quantity: waiting.count } : null, hold: uiMachineHold(facts.view), bag: facts.bag, takes: item => uiMachineTakes(facts, item) };
}
export function gameFreightPane(facts: UiFreightFacts): GameMachinePane {
  return { model: uiFreightModel(facts), fuel: null, hold: facts.cargo, bag: facts.bag, takes: item => uiFreightCommand('put', facts, item) !== null && uiFreightRoom(facts, item) > 0 };
}
export interface GameMachineWindowOptions {
  readonly pane: GameMachinePane; readonly art?: UiKitArt; readonly artwork?: Readonly<Record<string, LoadedAsset>>;
  /** `of` is the stack that was pressed, in the machine or in the backpack. */
  readonly onAction: (id: string, of?: ItemStack | null) => void; readonly onClose: () => void;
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
  constructor(private readonly options: GameMachineWindowOptions) {
    this.pane = options.pane;
    this.window = uiMachineWindow({ model: this.pane.model, artwork: options.artwork, iconAnimation: animation, onClose: options.onClose,
      onAction: id => { if (id === UI_MACHINE_BAG.id) { this.bagOpen = !this.bagOpen; this.place(); } else options.onAction(id); },
      slot: key => {
        const [place, index] = key.split(':');
        if (place === 'hold') { const held = () => this.pane.hold[Number(index)] ?? null; return uiSlot({ id: `machine.${key}`, label: 'In it', artwork: options.artwork, iconAnimation: animation, stack: held, activateOn: 'up', onPress: () => { const stack = held(); if (stack) options.onAction(UI_POWERED_ACTIONS.take, stack); } }); }
        if (key !== UI_POWERED_FUEL) return undefined;
        // It shows what waits to burn. Fuel goes in with the button, or along a belt.
        const slot = uiSlot({ label: 'Fuel', artwork: options.artwork, iconAnimation: animation, stack: () => this.pane.fuel });
        slot.focusable = false; slot.pointerMode = 'passthrough'; return slot;
      } });
    this.root = new UiRoot({ art: options.art, label: this.pane.model.title });
    this.host = new UiElement({ id: 'machine.host', kind: 'station', label: this.pane.model.title, style: { display: 'flex', shrink: 0 }, children: [this.window] });
    this.root.mount(uiFlex({ width: 'grow', height: 'grow', align: 'center', justify: 'center' }, [this.host]));
  }
  update(pane: GameMachinePane): void { this.pane = pane; this.window.updateMachine(pane.model); this.place(); this.root.invalidate(true); }
  /** Chooses the drawn layout that fits: beside each other on a desktop, one column on a phone, two on its side. */
  resize(width: number, height: number, dpr: number, scale: 1 | 2 | 3, touch: boolean): void {
    const { root } = this; this.touch = touch;
    root.setScale(scale); root.setZoom(inventoryMenuZoom(touch, Math.floor(width / scale), Math.floor(height / scale), true)); root.resize(width, height, dpr);
    this.place(); root.arrange();
  }
  /** Puts away the backpack that was opened over the machine. False when there is none. */
  back(): boolean { if (!this.bagOpen) return false; this.bagOpen = false; this.place(); return true; }
  dispose(): void { this.root.dispose(); }
  private place(): void {
    const { root, host, window, pane } = this, { width, height } = root.viewport, own = pane.model.size === 'full' ? 'full' : 'belts', bag = pane.bag !== undefined;
    const arrangement: UiMachineArrangement = width >= UI_MACHINE_WIDTHS[own] && height >= 292 ? own : width >= UI_MACHINE_WIDTHS.wide ? 'wide' : 'phone';
    const beside = bag && width >= UI_MACHINE_WIDTHS[arrangement] + GAP + BAG_WIDTH && height >= 230;
    window.arrange(arrangement, { width, height, bag: bag && !beside });
    const shown = bag && (beside || this.bagOpen), low = !beside && height < 300 && width >= 344, columns = low ? 10 : 5, cells = pane.bag?.length ?? 0;
    const rows = Math.max(1, Math.min(low ? 3 : 4, Math.floor((height - (low ? 78 : 96)) / 33), Math.ceil(cells / columns))), key = `${shown}:${beside}:${low}:${rows}:${cells}`;
    if (key === this.arranged) return; this.arranged = key;
    this.backpack?.dispose(); this.backpack = shown ? this.bag(rows, columns, !beside, cells) : null;
    // Where there is no room beside the machine the backpack lies over it, as it does over a furnace.
    host.setStyle(beside ? { display: 'flex', direction: 'row', gap: GAP, align: 'stretch' } : { display: 'stack' });
    for (const child of [...host.children]) if (child !== window) host.remove(child);
    if (this.backpack) host.append(beside ? this.backpack : new UiElement({ kind: 'station-bag', pointerMode: 'passthrough', style: { display: 'flex', position: 'absolute', inset: { right: uiFixed(0), bottom: uiFixed(0) } }, children: [this.backpack] }));
    root.invalidate(true);
  }
  private bag(rows: number, columns: number, closable: boolean, count: number): UiWindowElement {
    const { options } = this, at = (index: number) => this.pane.bag?.[index] ?? null;
    return uiMachineBackpack({ id: 'machine.backpack', rows, columns, touch: this.touch, usable: item => this.pane.takes(item), hint: () => this.touch ? 'Tap puts a stack in.' : 'Press puts a stack in.',
      used: () => ({ count: this.pane.bag?.filter(Boolean).length ?? 0, capacity: count }),
      backpack: { id: 'machine.bag', container: 'backpack', count, showFilter: false, stack: at, artwork: options.artwork, iconAnimation: animation, activateOn: 'up', onActivate: index => { const stack = at(index); if (stack && this.pane.takes(stack)) options.onAction(UI_POWERED_ACTIONS.put, stack); } },
      ...(closable ? { onClose: () => { this.bagOpen = false; this.place(); } } : {}) });
  }
}
const animation = ({ itemKind }: { readonly itemKind: string }) => itemDefinition(itemKind)?.iconAnimation ?? 'idle';
