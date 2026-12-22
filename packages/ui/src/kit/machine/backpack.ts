import type { ItemStack } from '@orchard/sim';
import { measurePixelText } from '../../pixel-ui.js';
import { UiElement } from '../runtime/element.js';
import { uiFixed, type UiStyle } from '../layout/box.js';
import { uiFlex } from '../components/layout.js';
import { uiInventoryPanel, uiPlayerHotbar, type UiInventoryControls } from '../components/inventory-panel.js';
import type { UiInventoryGridOptions } from '../components/inventory.js';
import { uiHeading } from '../components/parts.js';
import { paintUiSelector, uiWindow, type UiWindowElement } from '../components/window.js';
import { text } from './paint.js';
import { UI_GROUNDS } from '../skin/grounds.js';

export interface UiMachineBackpackOptions {
  readonly id: string;
  readonly backpack: UiInventoryGridOptions & UiInventoryControls;
  /** The ten places of the belt; without it the window has only the bag. */
  readonly belt?: UiInventoryGridOptions & { readonly selected: () => number };
  /** Which items the machine beside it can use now. They get green corners and everything else goes dark. */
  readonly usable?: (item: ItemStack) => boolean;
  /** What a click does, in a few words. */ readonly hint?: () => string;
  readonly used?: () => { readonly count: number; readonly capacity: number };
  readonly touch?: boolean; readonly rows?: number; /** Slots in a row: five, or ten on a low screen. */ readonly columns?: number;
  /** What a tap does (Stack, Split, Move): above the search, or in the last line of the low window. */ readonly actions?: UiElement;
  readonly onClose?: () => void; readonly layout?: UiStyle;
}
/** Shows what the machine can use over the slots, without touching a slot: corners for these, dusk over the others. */
function usableMarks(options: UiMachineBackpackOptions, slots: UiElement): UiElement {
  return new UiElement({ kind: 'usable-marks', style: { display: 'flex', direction: 'column', shrink: 0 }, children: [slots],
    paintOverlay(element, { context, art }) {
      if (!options.usable || !art || art.missingArt) return;
      const visit = (node: UiElement): void => {
        const binding = node.props['binding'] as { readonly container: string; readonly index: number } | undefined;
        if (!binding) { for (const child of node.children) if (child.visible) visit(child); return; }
        const grid = binding.container === options.belt?.container ? options.belt : options.backpack, item = grid.controller ? grid.controller.model.stack(binding) : grid.stack?.(binding.index);
        if (!item || node.clip.width <= 0 || node.clip.height <= 0) return; const r = node.rect;
        context.save(); context.beginPath(); context.rect(node.clip.x - 3, node.clip.y - 3, node.clip.width + 6, node.clip.height + 6); context.clip();
        if (options.usable!(item)) paintUiSelector(context, art.skin.selector, 'confirm', { x: r.x, y: r.y, width: r.width, height: r.height - 2 });
        else { context.fillStyle = 'rgba(43, 25, 29, 0.66)'; context.fillRect(r.x + 3, r.y + 3, r.width - 6, r.height - 9); }
        context.restore();
      };
      visit(element);
    } });
}
/** The backpack is a window of its own beside a machine: search and sort, the bag in rows of five, then the belt. */
export function uiMachineBackpack(options: UiMachineBackpackOptions): UiWindowElement {
  const cells = options.backpack.cells?.length ?? options.backpack.count ?? 0, columns = options.columns ?? 5, row = columns * 30 - 2, scrolls = cells > columns * (options.rows ?? 4), wide = scrolls ? row + 16 : row;
  const panel = uiInventoryPanel({ ...options.backpack, columns, fixedColumns: true, visibleRows: options.rows ?? 4, filterPlaceholder: 'Find in the bag', gutter: scrolls ? 16 : 0, layout: { width: uiFixed(wide) } });
  // The low window with ten in a row saves two lines: the belt's numbers name it, and the last line holds the tap modes.
  const low = columns >= 10, modes = options.actions ? [options.actions] : [];
  const foot = new UiElement({ kind: 'bag-count', style: { height: uiFixed(9), shrink: 1, grow: 1, ...(low ? {} : { width: uiFixed(row), shrink: 0, grow: 0 }) },
    paint(element, { context, art, now }) {
      if (!art) return; const r = element.rect, p = { context, art, ground: UI_GROUNDS.paper, groundName: 'paper', now, still: true }, used = options.used?.(), count = used ? `${used.count} / ${used.capacity}` : '';
      if (count) text(p, r.x + r.width, r.y + 1, count, { font: 'bold', align: 'right' }); text(p, r.x, r.y + 1, options.hint?.() ?? '', { ink: UI_GROUNDS.paper.muted, width: r.width - (count ? measurePixelText(count, 1, 'bold') + 6 : 0) });
    } });
  return uiWindow({ id: options.id, title: 'Backpack', frame: 'window', onClose: options.onClose, closeLabel: 'Close the backpack', flush: true, children: [
    uiFlex({ direction: 'column', gap: 4, grow: 1, padding: { left: 16, right: scrolls ? 12 : 16, top: 24, bottom: 16 } }, [
      usableMarks(options, uiFlex({ direction: 'column', gap: 4 }, [...(low ? [] : modes), panel,
        ...(options.belt ? [...(low ? [] : [uiHeading('Belt', { layout: { width: uiFixed(row) } })]), uiFlex({ width: uiFixed(row) }, [uiPlayerHotbar({ ...options.belt })])] : [])])),
      new UiElement({ kind: 'spacer', style: { grow: 1 } }), low && modes.length ? uiFlex({ direction: 'row', gap: 8, align: 'center', width: uiFixed(row), shrink: 0 }, [...modes, foot]) : foot,
    ])], layout: { alignSelf: 'stretch', ...options.layout } });
}
