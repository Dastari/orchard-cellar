import { measurePixelText, pixelTextKey, withPixelTextZoom } from '../../pixel-ui.js';
import type { ItemStack } from '@orchard/sim';
import { sentenceCase } from '../../wording.js';
import { uiFixed } from '../layout/box.js';
import { UiElement } from '../runtime/element.js';
import { UI_GROUNDS } from '../skin/grounds.js';
import { uiButton } from './button.js';
import { uiSlot } from './inventory.js';
import { uiFlex, uiScrollArea } from './layout.js';
import { uiCard, uiHeading } from './parts.js';
import type { UiSlotArt } from './slot-art.js';
import { uiText } from './text.js';
import { uiWindow, type UiWindowElement } from './window.js';

export interface UiReward {
  readonly id: string; readonly title: string; readonly experience: number;
  readonly items: readonly { readonly itemKind: string; readonly label: string; readonly quantity: number }[];
  /** `waiting`: another one is on its way, or one is in the delve. `broken`: the world sent something this game cannot read. */
  readonly state: 'open' | 'pending' | 'collected' | 'waiting' | 'broken';
  readonly trouble?: string;
}
export interface UiRewardsModel { readonly blocked: boolean; readonly rewards: readonly UiReward[] }
export interface UiRewardsWindowOptions {
  readonly model: UiRewardsModel; readonly slotArt?: UiSlotArt; /** The id of the element with the focus, so that new content gives it back. */ readonly focused?: () => string | undefined;
  readonly onCollect: (id: string) => void; readonly onClose: () => void;
}
export interface UiRewardsWindowElement extends UiWindowElement {
  updateRewards(model: UiRewardsModel): void; /** `zoom`: how large the window is shown; the letters, and so the room they need, follow it. */ arrangeRewards(width: number, height: number, touch: boolean, zoom?: number): void;
}
const WIDE = 286, FRAME_WIDTH = 48, FRAME_HEIGHT = 56, TAKE = 70, SLOT = 34;

/** What was won outdoors and waits to be taken: every reward is in sight with its goods, each with its own button. */
export function uiRewardsWindow(options: UiRewardsWindowOptions): UiRewardsWindowElement {
  let model = options.model, shown = '', room = { width: WIDE + FRAME_WIDTH, height: 270, touch: false, zoom: 1 };
  const inked = (words: string, tone: 'muted' | 'bad' | 'good', ground: 'paper' | 'sack' = 'paper'): UiElement => {
    const line = uiText(words, { wrap: true, layout: { alignSelf: 'stretch' } }); line.setProps({ ink: UI_GROUNDS[ground][tone] }); return line;
  };
  const inner = () => Math.min(WIDE, Math.max(120, room.width - FRAME_WIDTH));
  const half = () => Math.floor((inner() - 24) / 2);
  /** Two goods to a row, or one where a word has no room beside its picture. */
  const across = (items: UiReward['items']): number => items.every(({ label }) => label.split(' ').every(word => measurePixelText(word) + SLOT <= half())) ? half() : inner() - 20;
  const goods = ({ itemKind, label, quantity }: UiReward['items'][number], width: number): UiElement => {
    const stack: ItemStack = { itemKind, quantity }, slot = uiSlot({ label: `${quantity} ${label}`, stack, ...(options.slotArt ? { art: options.slotArt } : {}) }); slot.focusable = false; slot.pointerMode = 'passthrough';
    return uiFlex({ direction: 'row', gap: 4, align: 'center', width: uiFixed(width), shrink: 0 }, [slot, uiText(label, { wrap: true, layout: { width: 'grow', shrink: 1 } })]);
  };
  const card = (entry: UiReward): UiElement => uiCard({ kind: 'paper', layout: { gap: 4 }, children: [
    uiFlex({ direction: 'row', gap: 6, align: 'center', alignSelf: 'stretch', shrink: 0 }, [
      uiText(sentenceCase(entry.title), { role: 'header', wrap: true, layout: { width: 'grow', shrink: 1 } }),
      uiButton({ id: `rewards.collect.${entry.id}`, label: entry.state === 'pending' ? 'Collecting' : entry.state === 'collected' ? 'Collected' : entry.items.length === 0 && entry.state !== 'broken' ? 'Dismiss' : 'Collect',
        ariaLabel: `Collect ${sentenceCase(entry.title)}`, tone: 'success', disabled: entry.state !== 'open', layout: { width: uiFixed(TAKE), height: uiFixed(room.touch ? 28 : 20), padding: 0, shrink: 0 }, onPress: () => options.onCollect(entry.id) })]),
    inked(`${entry.experience} combat experience already earned`, 'muted'),
    entry.state === 'broken' ? inked('What lies here cannot be read. It is not lost.', 'bad') : entry.items.length === 0 ? inked('No goods this time.', 'muted')
      : uiFlex({ direction: 'row', gap: 4, wrap: true, alignSelf: 'stretch', shrink: 0 }, entry.items.map(item => goods(item, across(entry.items)))),
    ...(entry.trouble ? [inked(entry.trouble, 'bad')] : [])] });
  const page = uiScrollArea({ id: 'rewards.page', label: 'Rewards', width: 'grow', height: 'fit', gap: 4, padding: { right: 8 }, shrink: 1 });
  const body = uiFlex({ direction: 'column', gap: 6, shrink: 0 }, [page]);
  const window = uiWindow({ id: 'rewards-window', title: 'Expedition rewards', frame: 'crate', onClose: options.onClose, children: [body] });
  const find = (from: UiElement, id: string): UiElement | undefined => { for (const child of from.children) { if (child.id === id && !child.disabled) return child; const found = find(child, id); if (found) return found; } return undefined; };
  const show = (): void => withPixelTextZoom(room.zoom, fill), fill = (): void => {
    const now = JSON.stringify([model, room, pixelTextKey()]); if (now === shown) return; shown = now;
    const held = options.focused?.();
    for (const child of [...page.children]) child.dispose();
    const { rewards } = model;
    page.replaceChildren(rewards.length === 0 ? [uiHeading('Nothing waits for you', { icon: 'box' }), inked('Clear a camp outdoors, and what you win is kept here until you take it.', 'muted', 'sack')]
      : [uiHeading(rewards.length === 1 ? 'One reward waits' : `${rewards.length} rewards wait`, { icon: 'box' }), ...rewards.map(card),
        inked(model.blocked ? 'You can take them when you have left the delve.' : 'They are kept for you until you take them.', 'muted', 'sack')]);
    if (held?.startsWith('rewards.')) (find(window, held) ?? window).requestFocus();
  };
  const arrange = (): void => { body.setStyle({ width: uiFixed(inner() + 8) }); page.setStyle({ maxHeight: uiFixed(Math.max(80, room.height - FRAME_HEIGHT)) }); show(); };
  window.focusable = true; arrange();
  return Object.assign(window, {
    updateRewards(next: UiRewardsModel) { model = next; show(); },
    arrangeRewards(width: number, height: number, touch: boolean, zoom = 1) { if (width === room.width && height === room.height && touch === room.touch && zoom === room.zoom) { show(); return; } room = { width, height, touch, zoom }; arrange(); },
  });
}
