import { uiFixed } from '../layout/box.js';
import type { UiElement } from '../runtime/element.js';
import { UI_GROUNDS } from '../skin/grounds.js';
import { uiButton } from './button.js';
import { uiFlex, uiScrollArea } from './layout.js';
import { uiCard, uiHeading } from './parts.js';
import { uiText } from './text.js';
import { uiWindow, type UiWindowElement } from './window.js';

export interface UiFerryModel {
  /** The dock one stands at. Empty when no ferry sails. */ readonly from: string;
  readonly shores: readonly { readonly id: string; readonly name: string; readonly dangerous: boolean }[];
  readonly pending: boolean; readonly error: string;
}
export interface UiFerryWindowOptions { readonly model: UiFerryModel; /** The id of the element with the focus, so that new content gives it back. */ readonly focused?: () => string | undefined; readonly onSail: (index: number) => void; readonly onClose: () => void }
export interface UiFerryWindowElement extends UiWindowElement {
  updateFerry(model: UiFerryModel): void; arrangeFerry(width: number, height: number, touch: boolean): void;
}
const WIDE = 236, FRAME_WIDTH = 34, FRAME_HEIGHT = 52, SAIL = 66, SAIL_TOUCH = 44;

/** The board at a ferry dock: every shore it sails to, with what waits there, and a button to sail. */
export function uiFerryWindow(options: UiFerryWindowOptions): UiFerryWindowElement {
  let model = options.model, shown = '', room = { width: WIDE + FRAME_WIDTH, height: 270, touch: false };
  const inked = (words: string, tone: 'muted' | 'warn' | 'bad' | 'good', ground: 'paper' | 'board'): UiElement => {
    const line = uiText(words, { wrap: true, layout: { alignSelf: 'stretch' } }); line.setProps({ ink: UI_GROUNDS[ground][tone] }); return line;
  };
  const buttons: UiElement[] = [];
  const shore = (entry: UiFerryModel['shores'][number], index: number): UiElement => {
    const button = uiButton({ id: `ferry.sail.${entry.id}`, label: room.touch ? 'Sail' : `[${index + 1}] Sail`, ariaLabel: `${index + 1}. ${entry.name}${entry.dangerous ? ', dangerous' : ''}`, tone: entry.dangerous ? 'danger' : 'success', disabled: model.pending,
      layout: { width: uiFixed(room.touch ? SAIL_TOUCH : SAIL), height: uiFixed(room.touch ? 28 : 22), padding: 0, shrink: 0 }, onPress: () => options.onSail(index) });
    buttons.push(button);
    return uiCard({ kind: 'paper', layout: { direction: 'row', align: 'center', gap: 6 }, children: [
      uiFlex({ direction: 'column', gap: 2, grow: 1, shrink: 1, minWidth: uiFixed(0) }, [uiText(entry.name, { role: 'header', wrap: true, layout: { alignSelf: 'stretch' } }),
        inked(entry.dangerous ? 'Dangerous shore' : 'Safe passage', entry.dangerous ? 'bad' : 'good', 'paper')]), button] });
  };
  const page = uiScrollArea({ id: 'ferry.page', label: 'Shores', width: 'grow', height: 'fit', gap: 4, padding: { right: 8 }, shrink: 1 });
  const body = uiFlex({ direction: 'column', gap: 6, shrink: 0 }, [page]);
  const window = uiWindow({ id: 'ferry-window', title: 'Island ferry', frame: 'notice', onClose: options.onClose, children: [body] });
  const show = (): void => {
    const now = JSON.stringify([model, room]); if (now === shown) return; shown = now;
    // On a phone the name of the dock needs the whole line.
    const low = room.width < WIDE + FRAME_WIDTH;
    const focused = options.focused?.(), held = buttons.findIndex((button) => button.id === focused); buttons.length = 0;
    for (const child of [...page.children]) child.dispose();
    page.replaceChildren(model.from === '' ? [inked('No ferry sails from here now.', 'muted', 'board')] : [uiHeading(`From ${model.from}`, { icon: 'right', ...(low ? {} : { right: 'All trips are free' }) }), ...model.shores.map(shore),
      ...(model.error ? [inked(model.error, 'bad', 'board')] : [inked(model.pending ? 'Casting off...' : low ? 'All trips are free, and so is the way back.' : 'The way back is free too.', 'muted', 'board')])]);
    if (held >= 0) (model.pending ? window : buttons[held] ?? window).requestFocus();
  };
  const arrange = (): void => {
    body.setStyle({ width: uiFixed(Math.min(WIDE, Math.max(120, room.width - FRAME_WIDTH)) + 8) });
    // As high as its words: only what does not fit in the room scrolls.
    page.setStyle({ maxHeight: uiFixed(Math.max(80, room.height - FRAME_HEIGHT)) }); show();
  };
  window.focusable = true; arrange();
  return Object.assign(window, {
    updateFerry(next: UiFerryModel) { model = next; show(); },
    arrangeFerry(width: number, height: number, touch: boolean) { if (width === room.width && height === room.height && touch === room.touch) return; room = { width, height, touch }; arrange(); },
  });
}
