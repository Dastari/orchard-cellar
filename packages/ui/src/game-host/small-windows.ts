import type { ContentRegistry } from '@orchard/sim';
import type { LoadedAsset } from '../assets.js';
import type { UiKitArt } from '../kit/components/art.js';
import { uiFerryWindow, type UiFerryModel, type UiFerryWindowElement } from '../kit/components/ferry-window.js';
import { uiFlex } from '../kit/components/layout.js';
import { uiRewardsWindow, type UiRewardsModel, type UiRewardsWindowElement } from '../kit/components/rewards-window.js';
import { uiSlotArt } from '../kit/components/slot-art.js';
import { UiElement } from '../kit/runtime/element.js';
import { UiRoot } from '../kit/runtime/root.js';
import { inventoryMenuZoom } from './inventory-menus.js';

/** At most one of the two is open. */
export interface GameSmallWindowsModel { readonly ferry?: UiFerryModel; readonly rewards?: UiRewardsModel }
export interface GameSmallWindowsOptions {
  readonly artwork?: Readonly<Record<string, LoadedAsset>>; readonly contentRegistry?: () => ContentRegistry | undefined;
  readonly onSail: (index: number) => void; readonly onCollect: (id: string) => void; readonly onClose: () => void;
  /** Keys that open another window or choose by number. */ readonly key: (code: string) => boolean;
}

/** The two small windows of the world: the board of a ferry dock and the rewards that wait. The client registers its root once. */
export class GameSmallWindows {
  readonly root: UiRoot;
  private ferry: UiFerryWindowElement | null = null;
  private rewards: UiRewardsWindowElement | null = null;
  constructor(art: UiKitArt, private readonly options: GameSmallWindowsOptions) { this.root = new UiRoot({ art, scale: 1, label: 'Window' }); }
  get active(): boolean { return this.ferry !== null || this.rewards !== null; }
  update({ ferry, rewards }: GameSmallWindowsModel, screen: { readonly width: number; readonly height: number; readonly touch: boolean }): void {
    if ((ferry !== undefined) !== (this.ferry !== null) || (rewards !== undefined) !== (this.rewards !== null)) this.clear();
    if (ferry === undefined && rewards === undefined) return;
    const { options } = this, focused = () => this.root.focus.current?.id, onClose = options.onClose; let opened: UiElement | null = null;
    if (ferry !== undefined) {
      if (this.ferry === null) this.mount(opened = this.ferry = uiFerryWindow({ model: ferry, focused, onSail: options.onSail, onClose })); else this.ferry.updateFerry(ferry);
    } else if (rewards !== undefined) {
      if (this.rewards === null) this.mount(opened = this.rewards = uiRewardsWindow({ model: rewards, focused, onCollect: options.onCollect, onClose,
        slotArt: uiSlotArt({ ...(options.artwork ? { artwork: options.artwork } : {}), ...(options.contentRegistry ? { contentRegistry: options.contentRegistry } : {}) }) })); else this.rewards.updateRewards(rewards);
    }
    this.root.setZoom(inventoryMenuZoom(screen.touch, screen.width, screen.height, true)); this.root.resize(screen.width, screen.height);
    const { width, height } = this.root.viewport;
    this.ferry?.arrangeFerry(width, height, screen.touch); this.rewards?.arrangeRewards(width, height, screen.touch, this.root.zoom); this.root.arrange();
    if (opened !== null) this.root.focus.set(opened);
  }
  private mount(view: UiElement): void {
    this.root.mount(new UiElement({ id: 'small-window.host', style: { display: 'stack', width: 'grow', height: 'grow', zLayer: 'modal' }, props: { singlePointer: true, touchScroll: true }, pointerMode: 'capture', onPointer: () => true,
      children: [uiFlex({ width: 'grow', height: 'grow', align: 'center', justify: 'center' }, [view])],
      onKeyCapture: (event) => {
        if (event.repeat && (event.key === 'Enter' || event.key === ' ')) return true;
        const code = /^[1-9]$/.test(event.key) ? `Digit${event.key}` : /^[a-z]$/i.test(event.key) ? `Key${event.key.toUpperCase()}` : null;
        return code !== null && (event.repeat === true || this.options.key(code));
      },
      onKey: (event) => {
        if (event.key === 'Enter') return !event.repeat && this.options.key('Enter');
        if (event.key !== 'Escape') return false; if (!event.repeat) this.options.onClose(); return true;
      } }));
  }
  private clear(): void {
    if (!this.active) return;
    this.root.input.cancelPointers(); this.root.focus.set(null);
    for (const child of [...this.root.tree.children]) child.dispose();
    this.ferry = null; this.rewards = null;
  }
  draw(context: CanvasRenderingContext2D): void { if (this.active) this.root.drawInContext(context); }
  dispose(): void { this.ferry = null; this.rewards = null; this.root.dispose(); }
}
