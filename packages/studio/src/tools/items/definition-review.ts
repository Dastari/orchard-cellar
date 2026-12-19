import type { DefinitionDiff } from './contracts.js';
import { CanvasTextEditor, ui, type UiElement } from '@orchard/ui/studio';
import { hasPendingFields } from '../../shell/definition-fields.js';
import type { StudioCanvasToolContext } from '../../shell/canvas-tool.js';

interface Draft {
  definition: CanvasTextEditor;
  syncedId: string | null;
}

export function definitionReview(context: StudioCanvasToolContext, state: Draft, source: () => string, id: string, maxLength = 64_000) {
  const pending = () => state.definition.snapshot().value !== source() || hasPendingFields(state.definition);
  function canLeave() {
    if (!pending()) return true;
    context.controller.notifications.push('info', 'Unapplied edits', 'Apply or discard edits before switching definitions.');
    context.invalidate();
    return false;
  }
  function inspector(editor: UiElement) {
    if (!pending()) return editor;
    const discard = () => {
      // The schema form is keyed by editor. Drop both buffers together.
      state.definition = new CanvasTextEditor({ maxLength, multiline: true, value: source() });
      state.syncedId = null;
      context.invalidate();
    };
    const layout = { width: 'grow', shrink: 0 } as const;
    const keep = ui.button({ id: `${id}:keep`, label: 'Keep editing', layout, onPress: () => dialog.close() });
    const dialog = ui.dialog({ id: `${id}:dialog`, title: 'Discard edits?', children: [
      ui.text('Only unapplied edits will be lost.', { wrap: true, layout }),
      keep,
      ui.button({ id: `${id}:confirm`, label: 'Discard', tone: 'danger', layout, onPress: () => {
        dialog.close();
        discard();
      } }),
    ] });
    const action = ui.button({
      id, label: 'Discard', ariaLabel: 'Discard unapplied edits', tone: 'danger', layout,
      onPress: () => { dialog.open(action); keep.requestFocus(); },
    });
    return ui.flex({ width: 'grow', height: 'grow', gap: 4 }, [action, editor, dialog]);
  }
  return { pending, canLeave, inspector };
}

/** Only records still in the draft can be opened for editing. */
export function changeRows(
  prefix: string,
  changes: readonly DefinitionDiff[],
  open: (id: string) => void,
  canOpen: (change: DefinitionDiff) => boolean = () => true,
): UiElement[] {
  return changes.map(change => {
    const paths = change.changedPaths.map(path => path.replace(/^\$\.?/u, '')).filter(Boolean);
    return ui.flex({ width: 'grow', gap: 2, shrink: 0 }, [
      ui.text(`${change.kind} · ${change.id}`, { wrap: true, layout: { width: 'grow' } }),
      ...(paths.length ? [ui.text(paths.join(', '), { wrap: true, layout: { width: 'grow' } })] : []),
      ...(change.after && canOpen(change) ? [ui.button({
        id: `${prefix}:open:${change.id}`, label: 'Open definition', size: 'sm',
        layout: { width: 'grow' }, onPress: () => open(change.id),
      })] : []),
    ]);
  });
}
