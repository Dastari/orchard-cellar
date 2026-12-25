import { onInterfaceSize } from '@orchard/ui/interface-size';
import type { OverworldArt } from '@orchard/engine/overworld-art';
import type { ItemStack } from '@orchard/sim';
import { byHand, machineView, roomFor, strokeTime, type Command } from '@orchard/sim/automation';
import {
  GameMachineWindow, UI_POWERED_ACTIONS, gameMachinePane, loadUiKitArt, uiPoweredCommand,
  type GameMachinePane, type UiKitArt, type UiPoweredMachineFacts,
} from '@orchard/ui/game';
import type { enterpriseMachineStaffSummary } from './enterprise.js';
import { windowUiScale } from './interface-scale.js';
import { VISITOR_NOTE } from './workshop-panel.js';
import { machineLook, type WorkshopArt } from './workshop-render.js';
import type { Workshop } from './workshop.js';

const KIT_FAMILIES = ['frame', 'button', 'icon', 'meter', 'feedback', 'slot', 'selector', 'cursor', 'kit'] as const;
/** For somebody who can look at a belt or a bin and no more. */
const LOOK_NOTE = 'Only the people who work here use it.';

type StaffSummary = ReturnType<typeof enterpriseMachineStaffSummary>;

/** The selected machine as its window needs it, or null when none is selected. */
export function selectedMachineFacts(workshop: Workshop, art?: WorkshopArt, staff?: StaffSummary | null, clock = true): UiPoweredMachineFacts | null {
  const { machine } = workshop;
  if (!machine) return null;
  const { works, site: { machines }, available, bag, skills, may, mayLoad } = workshop.read();
  const view = machineView(works, machine.id, machines), spec = machines.machines.get(machine.kind);
  if (!view) return null;
  const helps = may?.('withdraw') !== false, look = art && machineLook(works, machine, machines, art);
  const makes = view.type === 'process' && !byHand(spec);
  const boost = machine.boostUntil !== undefined && machine.boostUntil > works.tick ? 'on' as const
    : makes && skills?.engineer && view.enabled && may?.('boost') !== false ? 'ready' as const : null;
  return {
    view, tick: works.tick, clock, name: (kind) => machines.itemName(kind), carried: (kind) => available?.(kind) ?? 0,
    ...(may ? { may } : {}),
    mayLoad: (kind, store) => roomFor(machine, kind, machines, store) !== null && mayLoad?.(machine.id, kind, store) !== false,
    ...(helps ? {} : { note: view.type === 'process' || view.type === 'boiler' ? VISITOR_NOTE : LOOK_NOTE }),
    ...(look ? { look } : {}),
    groupOf: (kind) => machines.groupOf(kind),
    ...((view.type === 'store' && !view.pipes || view.pick) && helps && bag ? { bag: bag() } : {}),
    ...(boost ? { boost } : {}),
    ...(staff?.supported ? { staff: { label: staff.buttonLabel, ...(staff.detailLine ? { line: staff.detailLine } : {}) } } : {}),
  };
}

/** What a window is about: how it looks now, or null once it is gone, and what its buttons do. */
export interface MachineSubject {
  read(): GameMachinePane | null;
  act(action: string, of?: ItemStack | null): void;
}

export interface WorkshopSubjectHooks {
  /** Settles when the world has answered, whatever it said. */
  readonly send: (command: Command) => Promise<void>;
  readonly art: () => WorkshopArt | undefined;
  readonly staff: () => StaffSummary | null;
  /** Whether the player can tell the time: only then the window says how long something still takes. */
  readonly clock?: () => boolean;
  readonly openStaff: (staffed: boolean) => void;
  /** The page behind the wrench was opened or closed. */
  readonly tools: (open: boolean) => void;
}
/** The machine that is selected in the workshop. */
export function workshopSubject(workshop: Workshop, hooks: WorkshopSubjectHooks): MachineSubject {
  const id = workshop.machine?.id;
  let tools = false, turning = false, again = false;
  const facts = () => {
    if (workshop.machine?.id !== id) return null;
    const now = selectedMachineFacts(workshop, hooks.art(), hooks.staff(), hooks.clock?.());
    return now && { ...now, tools };
  };
  /** One stroke at a time, each as long as a hand takes. A press during a stroke asks for one more. */
  const crank = async () => {
    again = true;
    if (turning) return;
    turning = true;
    while (again) {
      again = false;
      const now = facts(), command = now && uiPoweredCommand(UI_POWERED_ACTIONS.crank, now);
      if (!command) break;
      const { machines } = workshop.read().site, takes = strokeTime(machines.machines.get(now.view.kind));
      await Promise.all([hooks.send(command), new Promise((done) => setTimeout(done, takes))]);
    }
    turning = false;
  };
  return {
    read: () => { const now = facts(); return now && gameMachinePane(now); },
    act(action, of) {
      if (action === UI_POWERED_ACTIONS.tools) { hooks.tools(tools = !tools); return; }
      if (action === UI_POWERED_ACTIONS.staff) { hooks.openStaff(hooks.staff()?.staffed === true); return; }
      if (action === UI_POWERED_ACTIONS.crank) { void crank(); return; }
      const now = facts(), command = now && uiPoweredCommand(action, now, of);
      if (!command) return;
      if (action === UI_POWERED_ACTIONS.boost) tools = false;
      void hooks.send(command);
    },
  };
}

/** Opens the machine window of the UI kit over the game, for whatever has one. */
export class MachineWindowHost {
  private readonly overlay = document.createElement('div');
  private readonly canvas = document.createElement('canvas');
  private art: UiKitArt | undefined;
  private icons: OverworldArt['itemIcons'] | undefined;
  private subject: MachineSubject | null = null;
  private window: GameMachineWindow | null = null;
  private release: (() => void) | null = null;
  /** `sortBag` puts the backpack in order that stands beside a bin or a freight car. */
  constructor(host: HTMLElement, private readonly sortBag?: () => void) {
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
  open(subject: MachineSubject): boolean {
    this.close();
    const pane = subject.read();
    if (!pane) return false;
    this.subject = subject;
    const window = this.window = new GameMachineWindow({
      pane, art: this.art, artwork: this.icons, onClose: () => this.close(), onAction: (id, of) => subject.act(id, of),
      ...(this.sortBag ? { onSortBag: this.sortBag } : {}),
    });
    this.overlay.setAttribute('aria-label', pane.model.title);
    this.overlay.hidden = false;
    const unbind = window.root.bindCanvas(this.canvas);
    const fit = () => {
      const width = Math.max(320, globalThis.innerWidth), height = Math.max(240, globalThis.innerHeight);
      window.resize(width, height, globalThis.devicePixelRatio || 1, windowUiScale(width, height), matchMedia('(pointer: coarse)').matches);
    };
    globalThis.addEventListener('resize', fit);
    const stop = onInterfaceSize(fit);
    this.release = () => { globalThis.removeEventListener('resize', fit); stop(); unbind(); };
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
  /** Follows the world. The window goes when what it is about does. */
  refresh() {
    if (!this.window || !this.subject) return;
    const pane = this.subject.read();
    if (pane) this.window.update(pane);
    else this.close();
  }
  /** One step back: the backpack that lies over the window first, then the window. */
  back() {
    if (!this.window?.back()) this.close();
  }
  close() {
    this.release?.();
    this.release = null;
    this.window?.dispose();
    this.window = this.subject = null;
    this.overlay.hidden = true;
  }
}
