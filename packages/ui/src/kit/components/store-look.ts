import { uiFixed } from '../layout/box.js';
import type { UiElement } from '../runtime/element.js';
import { uiButton } from './button.js';
import { uiPlayerInventoryPane, uiStoreArrangement, type UiPlayerInventoryPaneOptions } from './inventory-panel.js';
import { uiFlex } from './layout.js';
import { uiText } from './text.js';

/** A store that is only looked into, such as a filled chest in a ship or a freight car: its places, why nothing can be
 * changed there, and the button that takes it away. */
export interface UiStoreLook {
  readonly note: string;
  /** The words on the button; without them the player moves it like any other item. */ readonly take?: string;
}
/** The room the words and the button need under the places. */
export const UI_STORE_LOOK_FOOT = 62;
const LEAST_WIDTH = 138;
export function uiStoreLook(options: UiPlayerInventoryPaneOptions & { readonly look: UiStoreLook; readonly onTake?: () => void; readonly takeDisabled?: boolean }): UiElement {
  const { look, onTake, takeDisabled, ...pane } = options;
  const { width: slots } = uiStoreArrangement(pane.cells?.length ?? pane.count ?? 0, pane.columns, Math.min(pane.rows ?? 4, pane.maxRows ?? Infinity), pane.maxWidth);
  const width = Math.min(pane.maxWidth ?? Infinity, Math.max(LEAST_WIDTH, slots));
  return uiFlex({ direction: 'column', gap: 6, align: 'center', shrink: 0, width: uiFixed(width) }, [
    uiPlayerInventoryPane(pane),
    uiText(look.note, { layout: { width: uiFixed(width) } }),
    ...(look.take !== undefined && onTake ? [uiButton({ id: pane.id ? `${pane.id}.take` : undefined, label: look.take, tone: 'primary', size: 'md', disabled: takeDisabled, onPress: onTake })] : []),
  ]);
}
