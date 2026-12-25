import type { UiKitArt } from './kit/components/art.js';
import { uiTouchControls } from './kit/components/touch-controls.js';
import { uiTouchHelmAction, uiTouchTiller, type UiHelmModel, type UiHelmThumb } from './kit/components/helm-game.js';
import { uiFixed } from './kit/layout/box.js';
import { UiElement } from './kit/runtime/element.js';
import { UiRoot } from './kit/runtime/root.js';
import { browserPrefersTouchControls, DEFAULT_TOUCH_CONTROL_PREFERENCES, normalizeTouchControlPreferences, touchHelmLayout,
  type TouchControlPreferences, type TouchControlAction, type TouchDirection } from './touch-control-layout.js';
export * from './touch-control-layout.js';

/** Production uses the shared composition and one multi-pointer gesture model.
 * The client owns DOM capture, action transport, defense polling and its frame loop. */
export class TouchControls {
  readonly root: UiRoot;
  private readonly view: ReturnType<typeof uiTouchControls>;
  /** What stands there instead while the player steers a ship. */
  private readonly helm: ReturnType<typeof touchHelm>;
  private helmModel: UiHelmModel | null = null;
  /** One press for more sail (up) or less of it (down). */ onSail: (direction: 'up' | 'down') => void = () => undefined;
  private enabled: boolean;
  private blocked = false;
  private preferences = DEFAULT_TOUCH_CONTROL_PREFERENCES;
  private width = 0;
  private height = 0;
  /** The thumb pad was touched and let go without a direction: the low walk, on and off. */
  onPadTap: () => void = () => undefined;
  constructor(art: UiKitArt, onAction: (action: Exclude<TouchControlAction, 'movement'>) => void,
    enabled = browserPrefersTouchControls()) {
    this.enabled = enabled;
    this.root = new UiRoot({ art, scale: 1, label: 'Touch controls' });
    this.view = uiTouchControls({ id: 'game.touch-controls', placement: 'hud', keyboard: false,
      preferences: this.preferences, onAction: action => { if (this.visible) onAction(action); },
      onPadTap: () => { if (this.visible) this.onPadTap(); } });
    this.helm = touchHelm(() => this.helmModel, () => this.preferences, what => {
      if (this.visible) { if (what === 'more' || what === 'less') this.onSail(what === 'more' ? 'up' : 'down'); else onAction(what === 'anchor' ? 'dodge' : 'interact'); }
    });
    this.root.mount(new UiElement({ style: { display: 'stack', width: 'grow', height: 'grow' }, children: [this.view, this.helm.root] })); this.show();
  }
  get visible(): boolean { return this.enabled && !this.blocked; }
  get available(): boolean { return this.enabled; }
  get direction(): TouchDirection { return !this.visible ? 'idle' : this.helmModel === null ? this.view.direction : this.helm.direction; }
  /** The helm of the ship this player steers, or null for the controls of the land. */
  setHelm(model: UiHelmModel | null): void {
    const changes = (model === null) !== (this.helmModel === null);
    this.helmModel = model;
    if (changes) { this.reset(); this.show(); this.root.arrange(); }
  }
  private show(): void { this.view.setStyle({ visible: this.visible && this.helmModel === null }); this.helm.root.setStyle({ visible: this.visible && this.helmModel !== null }); }
  get blockHeld(): boolean { return this.visible && this.view.isHeld('block'); }
  /** A thumb rests on the attack button: a blow is gathered. */
  get attackHeld(): boolean { return this.visible && this.view.isHeld('secondary'); }
  setPreferences(preferences: TouchControlPreferences): void {
    const next = normalizeTouchControlPreferences(preferences);
    if (next.swapped === this.preferences.swapped
      && next.bottomOffset === this.preferences.bottomOffset
      && next.shortcuts === this.preferences.shortcuts) return;
    this.reset(); this.preferences = next; this.view.setPreferences(next); this.helm.root.invalidate(); this.root.arrange();
  }
  setBlocked(blocked: boolean): void {
    if (blocked === this.blocked) return;
    this.blocked = blocked; if (blocked) this.reset(); this.show(); this.root.arrange();
  }
  notePointerType(pointerType: string): void {
    if (!['touch', 'mouse', 'pen'].includes(pointerType)) return;
    const enabled = pointerType === 'touch'; if (enabled === this.enabled) return;
    this.enabled = enabled; if (!enabled) this.reset(); this.show(); this.root.arrange();
  }
  /** Leaves the stick and one button, for a while when the others would do nothing; null brings them back. */
  showOnly(action: Exclude<TouchControlAction, 'movement'> | null): void { if (this.view.showOnly(action)) this.root.arrange(); }
  setBounds(width: number, height: number): void {
    if (this.width !== width || this.height !== height) { this.reset(); this.width = width; this.height = height; }
    this.root.resize(width, height); this.root.arrange();
  }
  reset(): void { this.root.input.cancelPointers(); this.root.focus.set(null); this.view.reset(); this.helm.release(); }
  draw(context: CanvasRenderingContext2D): void { if (this.visible) this.root.drawInContext(context); }
  dispose(): void { this.reset(); this.enabled = false; this.root.dispose(); }
}

/** Tiller and discs of the helm, in the corners the stick and the actions have on land. */
function touchHelm(model: () => UiHelmModel | null, preferences: () => TouchControlPreferences, onDown: (what: UiHelmThumb) => void) {
  const thumb = (what: UiHelmThumb, label: string) => uiTouchHelmAction({ what, label, model, onDown: () => onDown(what) });
  const tiller = uiTouchTiller({}), more = thumb('more', 'More sail'), less = thumb('less', 'Less sail'), anchor = thumb('anchor', 'Anchor'), leave = thumb('leave', 'Tie up');
  const root = new UiElement({ id: 'game.touch-helm', kind: 'touch-helm', style: { display: 'stack', width: 'grow', height: 'grow' }, children: [tiller, more, less, anchor, leave],
    measure(_element, available) {
      const layout = touchHelmLayout(available.width, available.height, preferences());
      for (const [node, rect] of [[tiller, layout.tiller], [more, layout.more], [less, layout.less], [anchor, layout.anchor], [leave, layout.leave]] as const)
        node.setStyle({ position: 'absolute', width: uiFixed(rect.width), height: uiFixed(rect.height), inset: { left: uiFixed(Math.max(0, rect.x)), top: uiFixed(Math.max(0, rect.y)) } });
      return { min: { width: 0, height: 0 }, preferred: available };
    } });
  return { root,
    /** The same eight ways as the stick, so a ship takes orders from thumbs as it does from keys. Holding a sail button counts as holding the key. */
    get direction(): TouchDirection {
      const side = tiller.pull < -.25 ? 'left' : tiller.pull > .25 ? 'right' : null, sail = more.held ? 'up' : less.held ? 'down' : null;
      return side === null ? sail ?? 'idle' : sail === null ? side : `${sail}${side === 'left' ? 'Left' : 'Right'}`;
    },
    release: () => { for (const part of [tiller, more, less, anchor, leave]) part.release(); } };
}
