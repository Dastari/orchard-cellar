import { ui, type UiRoot } from '@orchard/ui/studio';
import type { StudioNotifications } from './notifications.js';

const tones = { error: 'danger', conflict: 'warning', warning: 'warning', info: 'info', success: 'success' } as const;

/** Keep one toast above the workbench. A newer message takes priority without
 * discarding earlier errors, and a shell rebuild can remount the current one. */
export class CanvasNotifications {
  #toast?: ReturnType<typeof ui.toast>;
  persistent?: ReturnType<typeof ui.toast>;

  sync(root: UiRoot, notifications: StudioNotifications): string {
    const item = notifications.latest();
    const id = item && `studio-notice-${item.id}`;
    if (this.#toast?.id === id && this.#toast?.parent === root.tree) return this.#toast.label;
    this.#toast?.dispose();
    this.#toast = this.persistent = undefined;
    if (!item) return '';

    const persistent = item.kind !== 'success' && item.kind !== 'info';
    const guidance = item.kind === 'error' && item.title === 'Content publish failed'
      ? 'Review your draft and rebase if the head changed before retrying.' : '';
    const message = [item.title, item.detail, guidance].filter(Boolean).join('\n');
    const toast = ui.toast({
      id, message, tone: tones[item.kind], duration: persistent ? Infinity : 6000,
      onDismiss: () => notifications.dismiss(item.id),
    });
    root.mount(toast);
    this.#toast = toast.open();
    if (persistent) this.persistent = toast;
    return message;
  }
}
