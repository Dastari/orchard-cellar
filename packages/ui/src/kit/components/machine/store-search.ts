import type { ItemStack } from '@orchard/sim';
import type { UiElement } from '../../runtime/element.js';
import { uiInput } from '../input.js';
import { UiInventoryFilter, uiInventoryMatches } from '../inventory-panel.js';
import { UI_STORE_SEARCH, type UiMachineAction } from './model.js';

/** Search in the places of a machine window: a barrel, a bin or a freight car. Few places stay where they are and the
 * ones that do not match go dark; a list that scrolls takes `filter` and shows what matches. */
export interface UiStoreSearch {
  readonly filter: UiInventoryFilter; readonly open: boolean;
  readonly action: UiMachineAction; readonly field: UiElement;
  /** Opens the field and puts the keyboard in it, or closes it and ends the search. */ toggle(): void;
  /** Whether what lies in a place is not what the player looks for. */ hides(stack: ItemStack | null): boolean;
}
export function uiStoreSearch(options: { readonly id: string; readonly filter?: UiInventoryFilter; readonly label?: (item: ItemStack) => string; readonly onChange: () => void }): UiStoreSearch {
  const filter = options.filter ?? new UiInventoryFilter(), query = () => filter.editor.snapshot().value.trim().toLowerCase();
  let open = query() !== '';
  const field = uiInput({ id: options.id, label: 'Filter items', placeholder: 'Find', editor: filter.editor, size: 'sm', inputMode: 'search', layout: { padding: { left: 6, right: 4, top: 2, bottom: 4 } }, onChange() { filter.refresh(); options.onChange(); } });
  field.setProps({ skipAutoFocus: true }, false);
  return { filter, field, get open() { return open; },
    get action() { return { id: UI_STORE_SEARCH, label: open ? 'End the search' : 'Search', icon: open ? 'cross' : 'search', round: true } as const; },
    toggle() {
      open = !open; if (!open && filter.editor.snapshot().value) { filter.editor.setValue(''); filter.refresh(); }
      options.onChange(); if (open) field.requestFocus();
    },
    hides: stack => open && stack !== null && query() !== '' && !uiInventoryMatches(stack, query(), options.label) };
}
