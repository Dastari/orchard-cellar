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
  readonly touch?: boolean; readonly rows?: number;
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
        if (options.usable!(item)) paintUiSelector(context, art.skin.cursor, 'confirm', { x: r.x, y: r.y, width: r.width, height: r.height - 2 });
        else { context.fillStyle = 'rgba(33, 19, 23, 0.62)'; context.fillRect(r.x + 4, r.y + 4, r.width - 8, r.height - 10); }
        context.restore();
      };
      visit(element);
    } });
}
/** The backpack is a window of its own beside a machine: search and sort, the bag in rows of five, then the belt. */
export function uiMachineBackpack(options: UiMachineBackpackOptions): UiWindowElement {
  const cells = options.backpack.cells?.length ?? options.backpack.count ?? 0, scrolls = cells > 20, wide = scrolls ? 164 : 148;
  const panel = uiInventoryPanel({ ...options.backpack, columns: 5, fixedColumns: true, visibleRows: options.rows ?? 4, filterPlaceholder: 'Find in the bag', gutter: scrolls ? 16 : 0, layout: { width: uiFixed(wide) } });
  const foot = new UiElement({ kind: 'bag-count', style: { height: uiFixed(9), width: uiFixed(148), shrink: 0 },
    paint(element, { context, art, now }) {
      if (!art) return; const r = element.rect, p = { context, art, ground: UI_GROUNDS.paper, groundName: 'paper', now, still: true }, used = options.used?.(), count = used ? `${used.count} / ${used.capacity}` : '';
      if (count) text(p, r.x + r.width, r.y + 1, count, { font: 'bold', align: 'right' }); text(p, r.x, r.y + 1, options.hint?.() ?? '', { ink: UI_GROUNDS.paper.muted, width: r.width - (count ? measurePixelText(count, 1, 'bold') + 6 : 0) });
    } });
  return uiWindow({ id: options.id, title: 'Backpack', frame: 'window', onClose: options.onClose, closeLabel: 'Close the backpack', flush: true, children: [
    uiFlex({ direction: 'column', gap: 4, padding: { left: 16, right: scrolls ? 12 : 16, top: 24, bottom: 16 } }, [
      usableMarks(options, uiFlex({ direction: 'column', gap: 4 }, [panel,
        ...(options.belt ? [uiHeading('Belt', { layout: { width: uiFixed(148) } }), uiFlex({ width: uiFixed(148) }, [uiPlayerHotbar({ ...options.belt })])] : [])])),
      foot,
    ])], ...(options.layout ? { layout: options.layout } : {}) });
}
