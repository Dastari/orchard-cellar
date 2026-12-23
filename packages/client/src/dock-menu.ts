import { onInterfaceSize } from '@orchard/ui/interface-size';
import type { OverworldArt } from '@orchard/engine/overworld-art';
import { GameDockMenu, loadUiKitArt, type GameDockModel, type UiKitArt } from '@orchard/ui/game';
import { windowUiScale } from './interface-scale.js';

const KIT_FAMILIES = ['frame', 'button', 'icon', 'slot', 'cursor', 'kit'] as const;

/** A menu beside the world: what it shows now, and what its buttons do. */
export interface DockSubject {
  readonly id: 'workshop' | 'railway';
  read(): GameDockModel;
  act(id: string): void;
  close(): void;
}

/** The room of a docked menu in CSS pixels. `bottom` is what it leaves free under itself. */
export function dockRoom(width: number, height: number, touch: boolean, free: number): { readonly width: number; readonly height: number; readonly bottom: number } {
  // On a phone it lies over the thumbs, as one builds with a finger on the world; what stands around the player stays in sight.
  const bottom = touch ? 4 : free;
  const room = !touch ? Math.min(height * 0.64, height - bottom - 48) : height > width ? height * 0.42 : height - 8;
  return { width: Math.min(width - 16, height > width ? width : width * 0.5), height: Math.max(120, room), bottom };
}

/** Puts one docked menu of the UI kit on a canvas of its own, as large as the menu, over a corner of the world. */
export class DockMenuHost {
  private readonly canvas = document.createElement('canvas');
  private art: UiKitArt | undefined;
  private icons: OverworldArt['itemIcons'] | undefined;
  private menu: GameDockMenu | null = null;
  private subject: DockSubject | null = null;
  private release: (() => void) | null = null;
  constructor(host: HTMLElement, private readonly free: () => number = () => 0) {
    this.canvas.className = 'industry-dock';
    this.canvas.hidden = true;
    host.append(this.canvas);
  }
  get shown(): DockSubject['id'] | null {
    return this.subject?.id ?? null;
  }
  useIcons(icons: OverworldArt['itemIcons']) {
    this.icons = icons;
  }
  /** Shows this menu, or none. The one that is open already only takes up what is new. */
  show(subject: DockSubject | null) {
    if (subject?.id !== this.subject?.id) {
      this.close();
      if (subject) this.open(subject);
    } else if (subject && this.menu?.update(subject.read())) this.fit();
  }
  private open(subject: DockSubject) {
    this.subject = subject;
    const menu = this.menu = new GameDockMenu({
      id: `industry.${subject.id}`, model: subject.read(), art: this.art, artwork: () => this.icons,
      onAction: (id) => subject.act(id), onClose: () => subject.close(),
    });
    this.canvas.hidden = false;
    this.fit();
    const unbind = menu.root.bindCanvas(this.canvas), fit = () => this.fit();
    globalThis.addEventListener('resize', fit);
    const stop = onInterfaceSize(fit);
    this.release = () => { globalThis.removeEventListener('resize', fit); stop(); unbind(); };
    this.fit();
    if (!this.art) void loadUiKitArt({ families: [...KIT_FAMILIES], icons: [] }).then((art) => {
      this.art = art;
      if (this.menu && !this.menu.root.disposed) {
        this.menu.root.art = art;
        this.fit();
        this.menu.root.invalidate(true);
      }
    }).catch(() => subject.close());
  }
  private fit() {
    if (!this.menu) return;
    const { innerWidth, innerHeight } = globalThis, touch = matchMedia('(pointer: coarse)').matches;
    const room = dockRoom(innerWidth, innerHeight, touch, this.free());
    const { width, height } = this.menu.resize(room, { width: innerWidth, height: innerHeight }, globalThis.devicePixelRatio || 1,
      windowUiScale(Math.max(320, innerWidth), Math.max(240, innerHeight)), touch);
    // A canvas of another size is empty, so it is painted before anybody sees it.
    const context = this.canvas.getContext('2d');
    if (context && this.art) this.menu.root.draw(context);
    Object.assign(this.canvas.style, { width: `${width}px`, height: `${height}px`, bottom: `calc(${room.bottom}px + env(safe-area-inset-bottom))` });
  }
  private close() {
    this.release?.();
    this.release = null;
    this.menu?.dispose();
    this.menu = this.subject = null;
    // The keys go back to the game.
    this.canvas.blur?.();
    this.canvas.hidden = true;
  }
}
