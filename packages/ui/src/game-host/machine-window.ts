import type { LoadedAsset } from '../assets.js';
import type { UiKitArt } from '../kit/components/art.js';
import { uiSlot } from '../kit/components/inventory.js';
import { uiFlex } from '../kit/components/layout.js';
import { UI_MACHINE_WIDTHS, type UiMachineArrangement } from '../kit/components/machine/layout.js';
import { UI_POWERED_FUEL, uiPoweredMachineModel, type UiPoweredMachineFacts } from '../kit/components/machine/powered.js';
import { uiMachineWindow, type UiMachineWindowElement } from '../kit/components/machine/window.js';
import { itemDefinition } from '@orchard/sim/item-containers';
import { UiRoot } from '../kit/runtime/root.js';
import { inventoryMenuZoom } from './inventory-menus.js';

export { uiHasPoweredWindow, uiPoweredCommand, type UiPoweredMachineFacts } from '../kit/components/machine/powered.js';
export interface GameMachineWindowOptions {
  readonly facts: UiPoweredMachineFacts; readonly art?: UiKitArt; readonly artwork?: Readonly<Record<string, LoadedAsset>>;
  readonly onAction: (id: string) => void; readonly onClose: () => void;
}
/** The window of one powered machine over the whole screen. The host gives it the simulation's view and a canvas. */
export class GameMachineWindow {
  readonly root: UiRoot;
  private readonly window: UiMachineWindowElement;
  private facts: UiPoweredMachineFacts;
  constructor(options: GameMachineWindowOptions) {
    this.facts = options.facts;
    const animation = ({ itemKind }: { readonly itemKind: string }) => itemDefinition(itemKind)?.iconAnimation ?? 'idle';
    this.window = uiMachineWindow({ model: uiPoweredMachineModel(options.facts), artwork: options.artwork, iconAnimation: animation, onAction: options.onAction, onClose: options.onClose,
      slot: key => {
        if (key !== UI_POWERED_FUEL) return undefined;
        // It shows what waits to burn. Fuel goes in with the button, or along a belt.
        const slot = uiSlot({ label: 'Fuel', artwork: options.artwork, iconAnimation: animation, stack: () => { const waiting = this.facts.view.fuel?.stock[0]; return waiting ? { itemKind: waiting.kind, quantity: waiting.count } : null; } });
        slot.focusable = false; slot.pointerMode = 'passthrough'; return slot;
      } });
    this.root = new UiRoot({ art: options.art, label: options.facts.view.name });
    this.root.mount(uiFlex({ width: 'grow', height: 'grow', align: 'center', justify: 'center' }, [this.window]));
  }
  update(facts: UiPoweredMachineFacts): void { this.facts = facts; this.window.updateMachine(uiPoweredMachineModel(facts)); this.root.invalidate(true); }
  /** Chooses the drawn layout that fits: beside each other on a desktop, one column on a phone, two on its side. */
  resize(width: number, height: number, dpr: number, scale: 1 | 2 | 3, touch: boolean): void {
    const { root } = this;
    root.setScale(scale); root.setZoom(inventoryMenuZoom(touch, Math.floor(width / scale), Math.floor(height / scale), true)); root.resize(width, height, dpr);
    const room = root.viewport, arrangement: UiMachineArrangement = room.width >= UI_MACHINE_WIDTHS.belts && room.height >= 292 ? 'belts' : room.width >= UI_MACHINE_WIDTHS.wide ? 'wide' : 'phone';
    this.window.arrange(arrangement, { width: room.width, height: room.height, bag: false }); root.arrange();
  }
  dispose(): void { this.root.dispose(); }
}
