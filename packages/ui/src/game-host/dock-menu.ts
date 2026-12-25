import type { LoadedAsset } from '../assets.js';
import type { UiRect } from '../geometry.js';
import { measurePixelText } from '../pixel-ui.js';
import { uiElementGround, type UiKitArt } from '../kit/components/art.js';
import { uiButton } from '../kit/components/button.js';
import { uiCheckbox } from '../kit/components/forms.js';
import { uiFlex, uiGrid, uiScrollArea } from '../kit/components/layout.js';
import { itemPicture, text, wrap, type UiMachinePaint } from '../kit/components/machine/paint.js';
import { uiHeading, type UiKitIconName } from '../kit/components/parts.js';
import { uiSlotArt, type UiSlotArt } from '../kit/components/slot-art.js';
import { uiText } from '../kit/components/text.js';
import { uiWindow, type UiWindowElement } from '../kit/components/window.js';
import { uiFixed } from '../kit/layout/box.js';
import { UiElement } from '../kit/runtime/element.js';
import { UiRoot } from '../kit/runtime/root.js';
import type { UiFrameStyle } from '../kit/skin/frame-styles.js';
import { UI_GROUNDS } from '../kit/skin/grounds.js';
import type { UiTone } from '../kit/tokens.js';
import { inventoryMenuZoom } from './inventory-menus.js';

export interface GameDockButton { readonly id: string; readonly label: string; readonly icon?: UiKitIconName; readonly tone?: UiTone; readonly disabled?: boolean; readonly selected?: boolean }
export interface GameDockPrice { readonly itemKind: string; readonly count: number; /** The bag holds less. */ readonly short?: boolean }
/** Something to build: its picture, its name and what it costs. */
export interface GameDockTile {
  readonly id: string; readonly name: string; readonly price: readonly GameDockPrice[]; readonly selected?: boolean;
  /** The whole of it in words, for whoever cannot see the pictures. */ readonly words: string;
  readonly picture?: (context: CanvasRenderingContext2D, bounds: UiRect) => void;
}
export type GameDockPart =
  | { readonly kind: 'heading'; readonly text: string; readonly right?: string }
  | { readonly kind: 'text'; readonly text: string; readonly tone?: 'text' | 'muted' | 'warn' }
  | { readonly kind: 'buttons'; readonly buttons: readonly GameDockButton[] }
  | { readonly kind: 'tiles'; readonly tiles: readonly GameDockTile[] }
  /** One of several, with a step back and a step on: `id-` and `id+`. */
  | { readonly kind: 'choice'; readonly id: string; readonly name: string; readonly value: string }
  | { readonly kind: 'check'; readonly id: string; readonly label: string; readonly value: boolean };
export interface GameDockModel {
  readonly title: string;
  /** What stays in sight while the rest scrolls. */ readonly head: readonly GameDockPart[];
  readonly body: readonly GameDockPart[];
}
export interface GameDockMenuOptions {
  readonly id: string; readonly model: GameDockModel; readonly frame?: UiFrameStyle; readonly art?: UiKitArt;
  readonly artwork?: () => Readonly<Record<string, LoadedAsset>> | undefined;
  readonly onAction: (id: string) => void; readonly onClose: () => void;
}
export interface GameDockSize { readonly width: number; readonly height: number }
const WIDTH = 214, TILE_HEIGHT = 34, PRICE_LINE = 11, GAP = 2;
/** Room for the price beside the picture, in a tile of the narrowest menu. */ const PRICE_WIDTH = 60;

/** A menu that stays beside the world while one builds in it. The host gives it the room it may take; it answers with
 * the room it needs, so that its canvas covers no more of the world than the window itself. */
export class GameDockMenu {
  readonly root: UiRoot;
  private readonly window: UiWindowElement;
  private readonly head = uiFlex({ gap: 4, alignSelf: 'stretch', shrink: 0 });
  private readonly body = uiFlex({ gap: 6, alignSelf: 'stretch', shrink: 0 });
  private readonly scroll: UiElement;
  private readonly made = new Map<string, UiElement>();
  private readonly items: UiSlotArt;
  private model: GameDockModel;
  private shown = '';
  private room = { width: 0, height: 0 };
  private dpr = 1;
  constructor(private readonly options: GameDockMenuOptions) {
    this.model = options.model; this.items = uiSlotArt({ artwork: () => options.artwork?.() });
    this.scroll = uiScrollArea({ id: `${options.id}.scroll`, height: 'fit', width: 'grow', shrink: 0, padding: { right: 8 } }, [this.body]);
    this.scroll.setProps({ touchScroll: true, scrollbarWidth: 5 }, false);
    this.window = uiWindow({ id: options.id, title: this.model.title, frame: options.frame ?? 'workshop', onClose: options.onClose, layout: { gap: 6 }, children: [this.head, this.scroll] });
    this.root = new UiRoot({ art: options.art, label: this.model.title });
    this.root.mount(uiFlex({ width: 'grow', height: 'grow', align: 'start', justify: 'end' }, [this.window]));
    this.show();
  }
  /** True when the window needs another size now. */
  update(model: GameDockModel): boolean {
    this.model = model; this.show(); this.root.invalidate(true);
    const next = JSON.stringify(model, (key, value: unknown) => key === 'selected' || key === 'short' ? undefined : value);
    if (next === this.shown) return false;
    this.shown = next; return true;
  }
  /** Fits the window into the room it may take of the screen, all in CSS pixels, and answers how much of it the window needs. */
  resize(room: GameDockSize, screen: GameDockSize, dpr: number, scale: number, touch: boolean): GameDockSize {
    const { root } = this; this.room = room; this.dpr = dpr;
    root.setScale(scale); root.setZoom(inventoryMenuZoom(touch, Math.floor(screen.width / scale), Math.floor(screen.height / scale), true)); return this.fit();
  }
  dispose(): void { this.root.dispose(); }
  private fit(): GameDockSize {
    const { root, room, dpr } = this, unit = root.scale * root.zoom, width = Math.min(room.width, WIDTH * unit), place = this.scroll.scroll.y;
    this.window.setStyle({ width: uiFixed(Math.floor(width / unit)) });
    this.scroll.setStyle({ maxHeight: undefined });
    root.resize(width, room.height, dpr); root.arrange();
    // The head stands still and the list gives way, down to a row and a half of it. Below that everything scrolls.
    const over = this.window.children[0]!.scroll.maxY;
    if (over > 0) { this.scroll.setStyle({ maxHeight: uiFixed(Math.max(TILE_HEIGHT * 1.5, this.scroll.rect.height - over)) }); root.arrange(); }
    const height = Math.min(room.height, Math.ceil(this.window.rect.height * unit));
    root.resize(width, height, dpr); root.arrange();
    // Measured at its full height the list had nothing to scroll and went back to its top.
    if (place > 0 && this.scroll.scroll.y !== place) { this.scroll.scroll.y = Math.min(place, this.scroll.scroll.maxY); root.arrange(); }
    return { width, height };
  }
  private show(): void {
    this.window.setWindowTitle(this.model.title);
    const live = new Set<string>();
    fill(this.head, this.model.head.map((part, at) => this.part(part, `head.${at}`, live)));
    fill(this.body, this.model.body.map((part, at) => this.part(part, `body.${at}`, live)));
    for (const [key, element] of this.made) if (!live.has(key)) { this.made.delete(key); element.dispose(); }
  }
  private keep<T extends UiElement>(key: string, live: Set<string>, make: () => T): T {
    live.add(key); let element = this.made.get(key) as T | undefined;
    if (!element) this.made.set(key, element = make());
    return element;
  }
  private button(value: GameDockButton, live: Set<string>, grow = true): UiElement {
    const id = `${this.options.id}.${value.id}`;
    const button = this.keep(`button.${value.id}`, live, () => uiButton({ id, label: value.label, onPress: () => this.options.onAction(value.id), layout: { minWidth: uiFixed(22), height: uiFixed(22), padding: 0, shrink: 0, ...(grow ? { width: 'grow' } : { width: uiFixed(22) }) } }));
    button.setProps({ label: value.label, icon: value.icon, tone: value.selected ? 'success' : value.tone ?? 'primary' }); button.label = value.label;
    button.setDisabled(value.disabled === true); return button;
  }
  private part(part: GameDockPart, key: string, live: Set<string>): UiElement {
    const name = `${key}.${part.kind}`;
    switch (part.kind) {
      case 'heading': { const heading = this.keep(name, live, () => uiHeading(part.text)); heading.setProps({ text: part.text, right: part.right }); heading.label = part.text; return heading; }
      case 'text': {
        const line = this.keep(name, live, () => uiText(part.text, { wrap: true, layout: { alignSelf: 'stretch' } }));
        line.setProps({ text: part.text, ink: UI_GROUNDS.smoked[part.tone ?? 'text'] }); line.label = part.text; return line;
      }
      case 'buttons': {
        const row = this.keep(name, live, () => uiFlex({ direction: 'row', gap: 4, alignSelf: 'stretch', shrink: 0 }));
        fill(row, part.buttons.map(button => this.button(button, live))); return row;
      }
      case 'choice': {
        const row = this.keep(name, live, () => uiFlex({ direction: 'row', gap: 4, align: 'center', alignSelf: 'stretch', shrink: 0 }));
        const words = this.keep(`${name}.${part.id}`, live, () => new UiElement({ kind: 'choice', props: {}, style: { width: 'grow', height: uiFixed(22) }, paint: (element, { context, art }) => {
          if (!art) return; const r = element.rect, p = painter(context, art, element), value = String(element.props['value']);
          const used = text(p, r.x + r.width - 2, r.y + 8, value, { font: 'bold', align: 'right', width: r.width - 4 });
          text(p, r.x, r.y + 8, String(element.props['name']), { ink: p.ground.muted, width: r.width - used - 8 });
        } }));
        words.setProps({ name: part.name, value: part.value }); words.label = `${part.name}: ${part.value}`;
        fill(row, [words, this.button({ id: `${part.id}-`, label: '', icon: 'left' }, live, false), this.button({ id: `${part.id}+`, label: '', icon: 'right' }, live, false)]);
        row.children[1]!.label = `${part.name}: back`; row.children[2]!.label = `${part.name}: next`; return row;
      }
      case 'check': {
        const box = this.keep(`check.${part.id}`, live, () => uiCheckbox({ id: `${this.options.id}.${part.id}`, label: part.label, value: part.value, layout: { height: uiFixed(22) }, onChange: () => this.options.onAction(part.id) }));
        box.setProps({ value: part.value }); return box;
      }
      case 'tiles': {
        // Two beside each other are as tall as the taller one; other rows keep their own height.
        const list = this.keep(name, live, () => uiFlex({ gap: GAP, alignSelf: 'stretch', shrink: 0 }));
        fill(list, part.tiles.flatMap((_, at) => { if (at % 2) return [];
          const pair = part.tiles.slice(at, at + 2), height = Math.max(...pair.map(tileHeight)), row = this.keep(`${name}.${at}`, live, () => uiGrid({ columns: 2, gap: GAP, alignSelf: 'stretch', shrink: 0 }));
          fill(row, pair.map(tile => this.tile(tile, live, height))); return [row]; }));
        return list;
      }
    }
  }
  private readonly tiles = new WeakMap<UiElement, GameDockTile>();
  private readonly heights = new WeakMap<UiElement, number>();
  private tile(tile: GameDockTile, live: Set<string>, height: number): UiElement {
    const button = this.keep(`tile.${tile.id}`, live, () => {
      const face = new UiElement({ kind: 'dock-tile', pointerMode: 'passthrough', style: { width: 'grow', height: 'grow' }, paint: (element, { context, art }) => {
        const now = this.tiles.get(button), r = element.rect; if (!art || art.missingArt || !now) return;
        const p = { ...painter(context, art, element, this.items), ground: UI_GROUNDS.paper, groundName: 'paper' };
        now.picture?.(context, { x: r.x + 4, y: r.y + Math.floor((r.height - 16) / 2), width: 16, height: 16 });
        const lines = wrap(now.name, r.width - 28, true, 2), prices = priceLines(now.price), used = lines.length * 9 + prices.length * PRICE_LINE;
        const top = r.y + Math.max(3, Math.min(7, Math.floor((r.height - used) / 2)));
        lines.forEach((line, at) => text(p, r.x + 24, top + at * 9, line, { font: 'bold' }));
        prices.forEach((line, at) => { let x = r.x + 23; const y = top + lines.length * 9 - 1 + at * PRICE_LINE;
          for (const { itemKind, count, short } of line) { itemPicture(p, itemKind, x, y, 11); x += 12; x += text(p, x, y + 3, String(count), { ink: short ? p.ground.bad : p.ground.muted }) + 4; } });
      } });
      const button: UiElement = uiButton({ id: `${this.options.id}.${tile.id}`, label: '', ariaLabel: tile.words, children: [face], onPress: () => this.options.onAction(tile.id), layout: { width: 'grow', minWidth: uiFixed(0), height: uiFixed(height), padding: 0 } });
      return button;
    });
    if (this.tiles.has(button) && this.heights.get(button) !== height) button.setStyle({ height: uiFixed(height) });
    this.heights.set(button, height);
    this.tiles.set(button, tile); button.setProps({ selected: tile.selected === true }); button.label = tile.words; return button;
  }
}
/** The whole price, in as many lines as it needs: nobody should find out at the building site that something is missing. */
function priceLines(price: readonly GameDockPrice[]): GameDockPrice[][] {
  const lines: GameDockPrice[][] = []; let used = 0;
  for (const one of price) {
    const width = 12 + measurePixelText(String(one.count)); if (!lines.length || used + width > PRICE_WIDTH) { lines.push([]); used = 0; }
    lines.at(-1)!.push(one); used += width + 4;
  }
  return lines;
}
const tileHeight = ({ name, price }: GameDockTile): number => Math.max(TILE_HEIGHT, wrap(name, PRICE_WIDTH - 3, true, 2).length * 9 + priceLines(price).length * PRICE_LINE + 6);
function painter(context: CanvasRenderingContext2D, art: UiKitArt, element: UiElement, items?: UiSlotArt): UiMachinePaint {
  return { context, art, ground: uiElementGround(element) ?? UI_GROUNDS.smoked, groundName: 'smoked', now: 0, still: true, ...(items ? { items } : {}) };
}
/** Gives a container these children and leaves alone what stays, so a press that is under way goes on. */
function fill(parent: UiElement, live: readonly UiElement[]): void {
  const keep = new Set(live); for (const child of [...parent.children]) if (!keep.has(child)) parent.remove(child);
  const held = new Set(parent.children); for (const child of live) if (!held.has(child)) parent.append(child);
  parent.reorderChildren(live);
}
