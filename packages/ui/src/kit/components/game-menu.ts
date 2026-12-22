import type { UiKitIconName } from './parts.js';
import { pwaUpdateLabel, type PwaUpdateStatus } from '../../pwa-update.js';
import type { UiStyle } from '../layout/box.js';
import type { UiElement } from '../runtime/element.js';
import { uiFixed } from '../layout/box.js';
import { uiChoiceButton } from './social.js';
import { uiWindow } from './window.js';
type UiMenuTone = 'primary' | 'success' | 'danger';
/** The update action in the menu's sentence case (the approved mock reads "Check for update"). */
function menuUpdateLabel(status: PwaUpdateStatus): string {
  return ({ available: 'Update now', checking: 'Checking', updating: 'Updating', current: 'Check for update', error: 'Retry update', unsupported: 'Update unavailable' } as const)[status] ?? pwaUpdateLabel(status);
}

export type UiGameMenuAction = 'resume' | 'skills' | 'quests' | 'character' | 'settings' | 'help' | 'developer' | 'fullscreen'
  | 'check-update' | 'apply-update' | 'exit-delve' | 'change-character' | 'sign-out' | 'quit' | 'outdoor-rewards';
export interface UiGameMenuModel {
  readonly touchControls?: boolean;
  readonly outdoorRewardCount?: number;
  readonly canAdministerWorld?: boolean;
  readonly fullscreen?: boolean;
  readonly fullscreenAvailable?: boolean;
  readonly pwaUpdateStatus?: PwaUpdateStatus;
  readonly delveActive?: boolean;
}
export interface UiGameMenuOptions {
  readonly model: UiGameMenuModel;
  readonly onAction: (action: UiGameMenuAction) => void;
  readonly layout?: UiStyle;
}
export interface UiGameMenuElement extends UiElement { updateGameMenu(model: UiGameMenuModel): void }

/** Approved game menu: a compact MENU window of choice buttons (Resume in green, leaving actions in red).
 * Stable controls read current authority when activated, including after focus changes. */
export function uiGameMenu(options: UiGameMenuOptions): UiGameMenuElement {
  let model = options.model;
  const status = () => model.pwaUpdateStatus ?? 'unsupported';
  const definitions: readonly { id: string; icon?: UiKitIconName; label: () => string; tone: () => UiMenuTone;
    action: () => UiGameMenuAction; visible?: () => boolean; disabled?: () => boolean }[] = [
    { id: 'resume', icon: 'play', label: () => 'Resume', tone: () => 'success', action: () => 'resume' },
    { id: 'skills', icon: 'tools', label: () => 'Skills', tone: () => 'primary', action: () => 'skills', visible: () => model.touchControls === true },
    { id: 'quests', icon: 'list', label: () => 'Quests', tone: () => 'primary', action: () => 'quests', visible: () => model.touchControls === true },
    { id: 'settings', icon: 'gear', label: () => 'Settings', tone: () => 'primary', action: () => 'settings' },
    { id: 'help', icon: 'info', label: () => 'Help', tone: () => 'primary', action: () => 'help' },
    { id: 'developer', icon: 'wrench', label: () => 'Developer', tone: () => 'primary', action: () => 'developer', visible: () => model.canAdministerWorld === true },
    { id: 'fullscreen', icon: 'box', label: () => model.fullscreen && model.fullscreenAvailable !== false ? 'Windowed' : 'Fullscreen', tone: () => 'primary', action: () => 'fullscreen', disabled: () => model.fullscreenAvailable === false },
    { id: 'update', icon: 'load', label: () => menuUpdateLabel(status()), tone: () => status() === 'available' ? 'success' : 'primary', action: () => status() === 'available' ? 'apply-update' : 'check-update', visible: () => status() !== 'unsupported', disabled: () => status() === 'checking' || status() === 'updating' },
    { id: 'exit-delve', icon: 'left', label: () => 'Exit delve', tone: () => 'danger', action: () => 'exit-delve', visible: () => model.delveActive === true },
    { id: 'change-character', icon: 'swap', label: () => 'Change character', tone: () => 'primary', action: () => 'change-character' },
    { id: 'sign-out', icon: 'lock', label: () => 'Sign out', tone: () => 'danger', action: () => 'sign-out' },
    { id: 'quit', icon: 'cross', label: () => 'Quit to title', tone: () => 'danger', action: () => 'quit' },
  ];
  const buttons = definitions.map(definition => uiChoiceButton({ id: `game-menu.${definition.id}`,
    label: definition.label(), icon: definition.icon, tone: definition.tone(), layout: { width: 'grow' },
    onPress: () => {
      if (definition.visible?.() === false || definition.disabled?.()) return;
      options.onAction(definition.action());
    },
  }));
  const frame = uiWindow({ id: 'game.menu', title: 'Menu', closeLabel: 'Resume', onClose: () => options.onAction('resume'),
    layout: { direction: 'column', gap: 4, width: uiFixed(150) }, children: buttons });
  if (options.layout) frame.setStyle(options.layout);
  const updateGameMenu = (next: UiGameMenuModel) => {
    model = next;
    definitions.forEach((definition, index) => {
      buttons[index]!.setStyle({ visible: definition.visible?.() ?? true, height: uiFixed(model.touchControls ? 36 : 20) });
      buttons[index]!.setProps({ label: definition.label(), tone: definition.tone() }).setDisabled(definition.disabled?.() ?? false);
    });
  };
  updateGameMenu(model);
  return Object.assign(frame, { updateGameMenu });
}
