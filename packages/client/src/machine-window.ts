import { DEFAULT_UI_SCALE, fittedUiScale } from '@orchard/engine/display';
import type { OverworldArt } from '@orchard/engine/overworld-art';
import { machineView, type Command } from '@orchard/sim/automation';
import { GameMachineWindow, loadUiKitArt, uiHasPoweredWindow, uiPoweredCommand, type UiKitArt, type UiPoweredMachineFacts } from '@orchard/ui/game';
import { VISITOR_NOTE } from './workshop-panel.js';
import type { Workshop } from './workshop.js';

const KIT_FAMILIES = ['frame', 'button', 'icon', 'meter', 'feedback', 'slot', 'cursor', 'kit'] as const;

/** The selected machine as its window needs it, or null when it has no window. */
export function selectedMachineFacts(workshop: Workshop): UiPoweredMachineFacts | null {
  const { machine } = workshop;
  if (!machine || !uiHasPoweredWindow(machine.kind)) return null;
  const { works, site, available, may, mayLoad } = workshop.read();
  const view = machineView(works, machine.id, site.machines);
  return view && { view, tick: works.tick, name: (kind) => site.machines.itemName(kind), carried: (kind) => available?.(kind) ?? 0,
    ...(may ? { may } : {}), ...(mayLoad ? { mayLoad: (kind: string, store: 'input' | 'fuel') => mayLoad(machine.id, kind, store) } : {}),
    ...(may?.('withdraw') === false ? { note: VISITOR_NOTE } : {}) };
}

/** Opens the machine window of the UI kit over the game for a machine of the workshop. */
export class MachineWindowHost {
  private readonly overlay = document.createElement('div');
  private readonly canvas = document.createElement('canvas');
  private art: UiKitArt | undefined;
  private icons: OverworldArt['itemIcons'] | undefined;
  private window: GameMachineWindow | null = null;
  private release: (() => void) | null = null;
  constructor(host: HTMLElement, private readonly workshop: Workshop, private readonly send: (command: Command) => void) {
    this.overlay.className = 'machine-overlay';
    this.overlay.setAttribute('role', 'dialog');
    this.overlay.setAttribute('aria-modal', 'true');
    this.overlay.hidden = true;
    this.canvas.className = 'enterprise-canvas';
    this.overlay.append(this.canvas);
    host.append(this.overlay);
  }
  get isOpen() {
    return this.window !== null;
  }
  /** The game's own item pictures, once they are loaded. */
  useIcons(icons: OverworldArt['itemIcons']) {
    this.icons = icons;
  }
  open(): boolean {
    this.close();
    const facts = selectedMachineFacts(this.workshop);
    if (!facts) return false;
    const window = this.window = new GameMachineWindow({
      facts, art: this.art, artwork: this.icons, onClose: () => this.close(),
      onAction: (id) => {
        const now = selectedMachineFacts(this.workshop), command = now && uiPoweredCommand(id, now);
        if (command) this.send(command);
      },
    });
    this.overlay.setAttribute('aria-label', facts.view.name);
    this.overlay.hidden = false;
    const unbind = window.root.bindCanvas(this.canvas);
    const fit = () => {
      const width = Math.max(320, globalThis.innerWidth), height = Math.max(240, globalThis.innerHeight);
      window.resize(width, height, globalThis.devicePixelRatio || 1, fittedUiScale(DEFAULT_UI_SCALE, width, height), matchMedia('(pointer: coarse)').matches);
    };
    globalThis.addEventListener('resize', fit);
    this.release = () => { globalThis.removeEventListener('resize', fit); unbind(); };
    fit();
    this.canvas.focus({ preventScroll: true });
    if (!this.art) void loadUiKitArt({ families: [...KIT_FAMILIES], icons: [] }).then((art) => {
      this.art = art;
      if (this.window && !this.window.root.disposed) {
        this.window.root.art = art;
        this.window.root.invalidate(true);
      }
    }).catch(() => this.close());
    return true;
  }
  /** Follows the workshop. The window goes when its machine does. */
  refresh() {
    if (!this.window) return;
    const facts = selectedMachineFacts(this.workshop);
    if (facts) this.window.update(facts);
    else this.close();
  }
  close() {
    this.release?.();
    this.release = null;
    this.window?.dispose();
    this.window = null;
    this.overlay.hidden = true;
  }
}
