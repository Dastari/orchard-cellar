import { sentenceCase } from './wording.js';
import type { UiPoint, UiRect } from './geometry.js';

export type TouchDirection =
  | 'idle'
  | 'up'
  | 'down'
  | 'left'
  | 'right'
  | 'upLeft'
  | 'upRight'
  | 'downLeft'
  | 'downRight';

export type TouchControlAction = 'movement' | 'interact' | 'secondary' | 'jump' | 'dodge' | 'block';

export interface TouchControlPreferences {
  readonly swapped: boolean;
  /** Additional clearance in logical UI pixels, independent of device DPR. */
  readonly bottomOffset: number;
  /** How many shortcut discs can stand in the corner under the controls, when that is more than the usual four. The game says it; it is never saved. */
  readonly shortcuts?: number;
}

/** Keyboard codes behind the touch actions: the world's key handler and the thumb discs' labels share them. */
export const TOUCH_ACTION_KEY_CODES = { interact: 'KeyE', secondary: 'KeyF', jump: 'Space', dodge: 'KeyR' } as const;
/** The printed key for a code: "KeyR" reads R, "Space" reads Space. */
export function touchActionKeyLabel(code: string): string { return code.startsWith('Key') ? code.slice(3) : sentenceCase(code); }
export const MAX_TOUCH_BOTTOM_OFFSET = 120;
export const DEFAULT_TOUCH_CONTROL_PREFERENCES: TouchControlPreferences = { swapped: false, bottomOffset: 0 };

export function normalizeTouchControlPreferences(value: Partial<TouchControlPreferences>): TouchControlPreferences {
  return {
    swapped: value.swapped === true,
    bottomOffset: Number.isFinite(value.bottomOffset)
      ? Math.round(Math.max(0, Math.min(MAX_TOUCH_BOTTOM_OFFSET, value.bottomOffset!))) : 0,
    ...(value.shortcuts !== undefined && value.shortcuts > HUD_SHORTCUTS ? { shortcuts: value.shortcuts } : {}),
  };
}

export interface TouchControlLayout {
  readonly joystickCenter: UiPoint;
  readonly joystickRadius: number;
  readonly interactButton: UiRect;
  readonly secondaryButton: UiRect;
  readonly jumpButton: UiRect;
  readonly dodgeButton: UiRect;
  readonly blockButton: UiRect;
}

const JOYSTICK_RADIUS = 30;
const JOYSTICK_DEAD_ZONE = 8;
const BUTTON_WIDTH = 38;
const BUTTON_HEIGHT = 30;

/** Dense landscape layouts share a reserved bottom bar and top chrome strip. */
/** The HUD hotbar's footprint: one row of ten, or two rows of five on narrow screens (under 420 logical px, as
 * the classic HUD did; the short-screen compact touch layout keeps one row down to 306px). */
export function hudHotbarSize(width: number, compactTouch = false): { readonly width: number; readonly height: number } {
  return width >= (compactTouch ? 306 : 420) ? { width: 298, height: 31 } : { width: 148, height: 64 };
}

/** The HUD's round shortcut buttons (menu, build, crafting, main hand) always sit in the bottom-left corner:
 * one row when it clears the centred hotbar, otherwise two columns. The thumb controls stand above them.
 * Where a workshop adds more of them the hotbar moves aside for the row, as long as a short purse fits beside it. */
export const HUD_SHORTCUTS = 4;
/** The purse with its smallest coins, and the space around it. */
const SHORT_PURSE = 40 + 4 + 6;
export const HUD_SHORTCUT = Object.freeze({ width: 25, height: 28, pitch: 27, rowPitch: 30, margin: 6 });
export function hudShortcutGrid(width: number, count: number, compactTouch = false): { readonly docked: boolean; readonly columns: number; readonly rows: number; readonly right: number; readonly height: number } {
  const bar = hudHotbarSize(width, compactTouch), centredBar = Math.max(4, Math.floor((width - bar.width) / 2));
  const row = HUD_SHORTCUT.margin + count * HUD_SHORTCUT.pitch + HUD_SHORTCUT.margin;
  const oneRow = row <= centredBar || (count > HUD_SHORTCUTS && row - 2 + bar.width + SHORT_PURSE <= width);
  // The short-screen compact touch HUD has no corner to spare beside a full-width hotbar: there the shortcuts
  // live on its YOU page instead.
  if (compactTouch && !oneRow) return { docked: false, columns: 0, rows: 0, right: 0, height: 0 };
  const columns = Math.max(1, oneRow ? count : Math.min(2, count)), rows = count ? Math.ceil(count / columns) : 0;
  return { docked: true, columns, rows, right: count ? HUD_SHORTCUT.margin + columns * HUD_SHORTCUT.pitch - 2 : 0, height: rows ? rows * HUD_SHORTCUT.rowPitch - 2 : 0 };
}
/** Top edge of the bottom-left shortcut block plus a 4px gap: thumb controls over those columns stay above it. */
function shortcutCeiling(width: number, height: number, compactTouch: boolean, shortcuts = HUD_SHORTCUTS): { readonly right: number; readonly top: number } {
  const grid = hudShortcutGrid(width, Math.max(HUD_SHORTCUTS, shortcuts), compactTouch);
  return grid.docked ? { right: grid.right, top: height - HUD_SHORTCUT.margin - grid.height - 4 } : { right: 0, top: height };
}

export function touchControlsUseCompactLayout(width: number, height: number): boolean {
  // A full status row, readable tracker and top chrome need 295px. Below
  // 382px wide the two 96px status panels stack and need another 60px.
  return height < (width < 382 ? 355 : 295) || (width < 640 && height < 330);
}

/**
 * Keep the controls clear of the centred hotbar on narrow/portrait screens.
 * On landscape screens they sit in the otherwise-unused thumb corners.
 */
export function touchControlLayout(
  width: number, height: number,
  preferences: TouchControlPreferences = DEFAULT_TOUCH_CONTROL_PREFERENCES,
): TouchControlLayout {
  if (touchControlsUseCompactLayout(width, height)) {
    const { swapped, bottomOffset, shortcuts } = normalizeTouchControlPreferences(preferences);
    const hotbarHeight = hudHotbarSize(width, true).height;
    const bottom = height - 6 - hotbarHeight - 4;
    const top = 40;
    // The joystick's capture radius is eight pixels larger than its artwork.
    // Preserve the saved preference, but fit its applied offset between chrome.
    const bankHeight = BUTTON_HEIGHT * 2 + 37;
    const offset = Math.min(bottomOffset, Math.max(0, bottom - bankHeight - top));
    // The bottom-left shortcuts stay below whichever control bank sits on the left.
    const end = Math.min(bottom, shortcutCeiling(width, height, true, shortcuts).top) - offset;
    const right = width - 10;
    const mirror = (rect: UiRect): UiRect => ({ ...rect, x: swapped ? width - rect.x - rect.width : rect.x });
    return {
      joystickCenter: { x: swapped ? width - 42 : 42, y: end - JOYSTICK_RADIUS - 8 },
      joystickRadius: JOYSTICK_RADIUS,
      interactButton: mirror({ x: right - 38, y: end - 30, width: 38, height: 30 }),
      dodgeButton: mirror({ x: right - 84, y: end - 30, width: 38, height: 30 }),
      jumpButton: mirror({ x: right - 38, y: end - 63, width: 38, height: 30 }),
      secondaryButton: mirror({ x: right - 84, y: end - 63, width: 38, height: 30 }),
      blockButton: mirror({ x: right - 38, y: end - 97, width: 38, height: 30 }),
    };
  }
  const portrait = height > width;
  const bottomClearance = portrait ? 44 : 10;
  const { swapped, bottomOffset, shortcuts } = normalizeTouchControlPreferences(preferences);
  const centerY = Math.max(JOYSTICK_RADIUS + 8, Math.min(
    height - bottomClearance - JOYSTICK_RADIUS,
    swapped ? height - 70 : height,
  ));
  const desiredButtonCenterY = portrait
    ? Math.min(height - BUTTON_HEIGHT / 2 - 2, centerY + 8)
    : centerY;
  // The bottom-right mobile purse/inventory button occupies the final 32 UI
  // pixels. Keep E immediately above it instead of allowing the hit targets to
  // overlap, while leaving the joystick itself at its established position.
  const right = Math.max(BUTTON_WIDTH + 8, width - 10);
  const { width: barWidth, height: barHeight } = hudHotbarSize(width);
  const ceiling = shortcutCeiling(width, height, false, shortcuts);
  // A longer row of shortcuts pushes the hotbar aside, under the thumb on the other side.
  const barX = Math.max(4, Math.floor((width - barWidth) / 2), shortcuts === undefined ? 0 : ceiling.right + 6);
  // When the button bank shares columns with the (two-row) hotbar, it stands above the hotbar instead.
  const bankLeft = swapped ? width - right : right - BUTTON_WIDTH * 2 - 8, bankRight = bankLeft + BUTTON_WIDTH * 2 + 8;
  const bankOverBar = bankRight > barX && bankLeft < barX + barWidth;
  // A left-hand (swapped) button bank stands above the bottom-left shortcuts.
  const buttonCenterY = Math.min(desiredButtonCenterY, height - 47, bankOverBar ? height - 6 - barHeight - 4 - BUTTON_HEIGHT / 2 : Infinity,
    swapped && bankLeft < ceiling.right ? ceiling.top - 1 - BUTTON_HEIGHT / 2 : Infinity);
  const offset = Math.min(bottomOffset, Math.max(0, Math.min(centerY - 38, buttonCenterY - (BUTTON_HEIGHT * 2 + 22) - 100)));
  const mirror = (rect: UiRect): UiRect => ({
    ...rect, x: swapped ? width - rect.x - rect.width : rect.x, y: rect.y - offset,
  });
  const joystickX = swapped ? width - JOYSTICK_RADIUS - 12 : JOYSTICK_RADIUS + 12;
  const captureRadius = JOYSTICK_RADIUS + 8;
  const intersectsBarColumns = joystickX + captureRadius > barX && joystickX - captureRadius < barX + barWidth;
  const joystickY = Math.min(intersectsBarColumns ? Math.min(centerY - offset, height - 6 - barHeight - 4 - captureRadius) : centerY - offset,
    // A left-hand joystick stands above the bottom-left shortcuts.
    !swapped && joystickX - captureRadius < ceiling.right ? ceiling.top - captureRadius - offset : Infinity);
  return {
    joystickCenter: { x: joystickX, y: joystickY },
    joystickRadius: JOYSTICK_RADIUS,
    interactButton: mirror({
      x: right - BUTTON_WIDTH,
      y: buttonCenterY - BUTTON_HEIGHT / 2,
      width: BUTTON_WIDTH,
      height: BUTTON_HEIGHT,
    }),
    secondaryButton: mirror({
      x: right - BUTTON_WIDTH * 2 - 8,
      y: buttonCenterY - BUTTON_HEIGHT - 18,
      width: BUTTON_WIDTH,
      height: BUTTON_HEIGHT,
    }),
    dodgeButton: mirror({x: right-BUTTON_WIDTH*2-8, y: buttonCenterY-BUTTON_HEIGHT/2, width:BUTTON_WIDTH, height:BUTTON_HEIGHT}),
    blockButton: mirror({x: right-BUTTON_WIDTH, y: buttonCenterY-BUTTON_HEIGHT*2-22, width:BUTTON_WIDTH, height:BUTTON_HEIGHT}),
    jumpButton: mirror({
      x: right - BUTTON_WIDTH,
      y: buttonCenterY - BUTTON_HEIGHT - 18,
      width: BUTTON_WIDTH,
      height: BUTTON_HEIGHT,
    }),
  };
}

/** At the helm of a ship other controls stand in the same corners: the tiller for the stick, four larger discs for the five actions. */
export interface TouchHelmLayout { readonly tiller: UiRect; readonly more: UiRect; readonly less: UiRect; readonly anchor: UiRect; readonly leave: UiRect }
/** The four discs as drawn for a screen with room, from the outer bottom corner: right, bottom, size. */
const HELM_BANK = { width: 92, height: 92, leave: [0, 0, 44], less: [48, 0, 42], more: [48, 48, 42], anchor: [4, 52, 38] } as const;
export function touchHelmLayout(width: number, height: number, preferences: TouchControlPreferences = DEFAULT_TOUCH_CONTROL_PREFERENCES): TouchHelmLayout {
  const { joystickCenter, joystickRadius, interactButton, dodgeButton } = touchControlLayout(width, height, preferences), swapped = preferences.swapped === true;
  const compact = touchControlsUseCompactLayout(width, height), reach = joystickRadius + 8, tillerWidth = compact ? reach * 2 : 104;
  const edge = compact ? joystickCenter.x : swapped ? width - 14 - tillerWidth / 2 : 14 + tillerWidth / 2;
  // Upright phones have two rows of slots with the switch of the bars beside them, as wide as the thumbs leave: everything stands above those.
  const slots = hudHotbarSize(width), upright = !compact && slots.width < 200, floor = upright ? height - 6 - slots.height - 4 : height;
  const bottom = Math.min(floor, Math.max(interactButton.y + interactButton.height, dodgeButton.y + dodgeButton.height));
  // Small screens get smaller discs, never ones that reach into the strip at the top.
  const scale = Math.min(1, (compact ? 84 : HELM_BANK.width) / HELM_BANK.width, Math.max(.5, (bottom - 32) / HELM_BANK.height));
  const disc = ([right, up, size]: readonly [number, number, number]): UiRect => {
    const side = Math.floor(size * scale), x = width - (upright ? 4 : 10) - Math.floor(right * scale) - side;
    return { x: swapped ? width - x - side : x, y: bottom - Math.floor(up * scale) - side, width: side, height: side };
  };
  return { tiller: { x: Math.round(edge - tillerWidth / 2), y: Math.min(floor - 48, Math.round(joystickCenter.y - 24)), width: tillerWidth, height: 48 },
    more: disc(HELM_BANK.more), less: disc(HELM_BANK.less), anchor: disc(HELM_BANK.anchor), leave: disc(HELM_BANK.leave) };
}

export function touchDirectionFromDelta(
  deltaX: number,
  deltaY: number,
  deadZone = JOYSTICK_DEAD_ZONE,
): TouchDirection {
  const magnitude = Math.hypot(deltaX, deltaY);
  if (magnitude < deadZone) return 'idle';
  const angle = Math.atan2(deltaY, deltaX);
  const octant = Math.round(angle / (Math.PI / 4));
  switch (octant) {
    case -4:
    case 4: return 'left';
    case -3: return 'upLeft';
    case -2: return 'up';
    case -1: return 'upRight';
    case 0: return 'right';
    case 1: return 'downRight';
    case 2: return 'down';
    case 3: return 'downLeft';
    default: return 'idle';
  }
}

export function prefersTouchControls(
  maximumTouchPoints: number,
  coarsePrimaryPointer: boolean,
  finePrimaryPointer: boolean,
): boolean {
  if (coarsePrimaryPointer) return true;
  if (finePrimaryPointer) return false;
  return maximumTouchPoints > 0;
}

export function browserPrefersTouchControls(): boolean {
  const maximumTouchPoints = typeof navigator === 'undefined' ? 0 : navigator.maxTouchPoints;
  const coarsePrimaryPointer = typeof matchMedia === 'function'
    && matchMedia('(pointer: coarse)').matches;
  const finePrimaryPointer = typeof matchMedia === 'function'
    && matchMedia('(pointer: fine)').matches;
  return prefersTouchControls(maximumTouchPoints, coarsePrimaryPointer, finePrimaryPointer);
}
