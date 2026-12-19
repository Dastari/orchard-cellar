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
  // Keep the mounted form and its text bridge intact while typing.
  function revealEditingField(node: UiElement) {
    const editor = node.props['editor'];
    if (editor instanceof CanvasTextEditor && editor.snapshot().focused) node.requestReveal();
    else for (const child of node.children) revealEditingField(child);
  }
  let action: UiElement | undefined;
  function onFieldsChanged() {
    if (!action) return;
    const visible = pending();
    if (action.visible === visible) return;
    action.setStyle({ visible });
    if (visible && action.parent) revealEditingField(action.parent);
  }
  function inspector(editor: UiElement) {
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
    const button = ui.button({
      id, label: 'Discard', ariaLabel: 'Discard unapplied edits', tone: 'danger', layout,
      onPress: () => { dialog.open(button); keep.requestFocus(); },
    });
    action = button;
    onFieldsChanged();
    return ui.flex({ width: 'grow', height: 'grow', gap: 4 }, [button, editor, dialog]);
  }
  return { pending, canLeave, inspector, onFieldsChanged };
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
