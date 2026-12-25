import type { UiKitArt } from '../kit/components/art.js';
import { uiButton } from '../kit/components/button.js';
import { uiNameplate } from '../kit/components/feedback-game.js';
import { uiFlex, uiScrollArea } from '../kit/components/layout.js';
import { uiText } from '../kit/components/text.js';
import { uiWindow } from '../kit/components/window.js';
import { uiFixed } from '../kit/layout/box.js';
import { UiElement } from '../kit/runtime/element.js';
import { UiRoot } from '../kit/runtime/root.js';
import { WINDOW_SAID_HEIGHT, WindowSaid } from './window-said.js';

export interface GameCompanyAction {
  readonly id: string; readonly label: string; readonly tone?: 'success' | 'neutral' | 'danger';
  /** Asks once more before it is done. */
  readonly sure?: boolean;
}
export interface GameCompanyRow {
  readonly id: string; readonly name: string; readonly self?: boolean; readonly caption: string;
  /** Plays now, or not; left out where it is not known. */
  readonly online?: boolean;
  readonly actions: readonly GameCompanyAction[];
}
export interface GameCompanyGroup { readonly id: string; readonly title: string; readonly note?: string; readonly rows: readonly GameCompanyRow[]; readonly action?: GameCompanyAction }
export interface GameCompanyOptions {
  /** Settles when the world has answered. */
  readonly onAction: (group: string, row: string | null, action: string) => Promise<void>;
  readonly onClose: () => void;
}
const WIDE = 352;

/** Friends and party: who is with you, who asks, and everybody who plays now. */
export class GameCompany {
  readonly root: UiRoot;
  private groups: readonly GameCompanyGroup[] | null = null;
  private shown = '';
  private waiting = false;
  private asked: string | null = null;
  private readonly list = uiScrollArea({ id: 'company:list', width: 'grow', height: 'fit', gap: 6, maxHeight: uiFixed(240) });
  private readonly said = new WindowSaid('company:said');
  private readonly window;
  constructor(art: UiKitArt, private readonly options: GameCompanyOptions) {
    this.root = new UiRoot({ art, scale: 1, label: 'Friends and party' });
    this.window = uiWindow({ id: 'company', title: 'Friends and party', onClose: () => options.onClose(), layout: { direction: 'column' },
      children: [uiFlex({ direction: 'column', width: uiFixed(WIDE), maxWidth: { mode: 'percent', fraction: 1 } }, [this.list, this.said.element])] });
    this.window.focusable = true;
    this.window.setStyle({ visible: false, zLayer: 'modal' });
    this.root.mount(new UiElement({ id: 'company.stage', style: { display: 'flex', justify: 'center', align: 'center', width: 'grow', height: 'grow' }, children: [this.window],
      onKeyCapture: (event) => {
        if (this.groups === null) return false;
        if (event.key === 'Escape') { if (!event.repeat) options.onClose(); return true; }
        return event.repeat === true && (event.key === 'Enter' || event.key === ' ');
      } }));
  }
  get open(): boolean { return this.groups !== null; }
  /** `null` closes the window. `said` is what the game says now: the window lies over the place where it says it. */
  update(groups: readonly GameCompanyGroup[] | null, view: { readonly width: number; readonly height: number }, said: string | null = null): void {
    const opened = this.groups === null && groups !== null;
    if (groups === null && this.groups !== null) { this.root.input.cancelPointers(); this.root.focus.set(null); this.shown = ''; this.asked = null; }
    this.groups = groups;
    this.window.setStyle({ visible: groups !== null });
    if (groups === null) return;
    this.root.resize(view.width, view.height);
    this.window.setStyle({ maxWidth: uiFixed(Math.max(0, view.width - 8)), maxHeight: uiFixed(Math.max(0, view.height - 8)) });
    this.list.setStyle({ maxHeight: uiFixed(Math.max(48, Math.min(280, view.height - 64 - WINDOW_SAID_HEIGHT))) });
    const told = this.said.say(said);
    this.show(); if (told) this.root.arrange();
    if (opened) this.root.focus.set(this.window);
  }
  draw(context: CanvasRenderingContext2D): void { if (this.groups !== null) this.root.drawInContext(context); }
  dispose(): void { this.groups = null; this.root.dispose(); }

  private show(): void {
    const groups = this.groups!, now = JSON.stringify([groups, this.waiting, this.asked]);
    if (now === this.shown) return;
    this.shown = now;
    const focused = this.root.focus.current?.id, scrolled = this.list.scroll.y;
    for (const child of [...this.list.children]) child.dispose();
    this.list.replaceChildren(groups.flatMap((group) => [
      uiFlex({ direction: 'row', gap: 6, width: 'grow', align: 'center', shrink: 0, padding: { left: 2, right: 2 } }, [
        uiText(group.title, { role: 'header', layout: { grow: 1 } }), ...(group.action === undefined ? [] : [this.button(group.id, null, group.action, group.title)])]),
      ...(group.note === undefined ? [] : [uiText(group.note, { wrap: true, layout: { width: 'grow', padding: { left: 2, right: 2 } } })]),
      ...group.rows.map((row) => this.row(group.id, row)),
    ]));
    this.root.arrange(); this.list.scroll.y = Math.min(scrolled, this.list.scroll.maxY);
    // Buttons are made anew: the keys stay on the same one, or in the window when it is gone.
    if (focused?.startsWith('company:do:')) this.root.focus.set(this.root.entries().find(({ element }) => element.id === focused && !element.disabled)?.element ?? this.window);
  }
  private row(group: string, row: GameCompanyRow): UiElement {
    return uiFlex({ direction: 'row', gap: 6, width: 'grow', align: 'center', shrink: 0, padding: { left: 6, right: 2 } }, [
      ...(row.online === undefined ? [] : [new UiElement({ kind: 'online-status', label: row.online ? 'Plays now' : 'Away', style: { width: uiFixed(4), height: uiFixed(10), shrink: 0 },
        paint(node, { context }) { context.fillStyle = row.online ? '#4f8f42' : '#8a7a68'; context.fillRect(node.rect.x, node.rect.y + 3, 4, 4); } })]),
      uiNameplate({ name: row.name, kind: row.self ? 'self' : 'player' }),
      uiText(row.caption, { overflow: 'ellipsis', layout: { grow: 1, shrink: 1, minWidth: uiFixed(0) } }),
      ...row.actions.map((action) => this.button(group, row.id, action, row.name)),
    ]);
  }
  private button(group: string, row: string | null, action: GameCompanyAction, about: string): UiElement {
    const id = `company:do:${group}:${row ?? ''}:${action.id}`, asks = this.asked === id;
    return uiButton({ id, size: 'sm', tone: asks ? 'danger' : action.tone ?? 'neutral', label: asks ? 'Sure?' : action.label, ariaLabel: `${asks ? 'Sure? ' : ''}${action.label}: ${about}`,
      disabled: this.waiting, layout: { shrink: 0 }, onPress: () => this.press(id, group, row, action) });
  }
  private press(id: string, group: string, row: string | null, action: GameCompanyAction): void {
    if (this.waiting || this.groups === null) return;
    if (action.sure === true && this.asked !== id) { this.asked = id; this.show(); return; }
    this.asked = null; this.waiting = true; this.show();
    const settled = () => { this.waiting = false; if (this.groups !== null) this.show(); };
    void this.options.onAction(group, row, action.id).then(settled, settled);
  }
}
