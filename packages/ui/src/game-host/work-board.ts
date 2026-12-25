import type { ContentRegistry } from '@orchard/sim';
import { drawArt } from '../art-density.js';
import type { LoadedAsset } from '../assets.js';
import type { UiRect } from '../geometry.js';
import type { UiKitArt } from '../kit/components/art.js';
import { uiFlex } from '../kit/components/layout.js';
import { uiSlotArt } from '../kit/components/slot-art.js';
import { uiWorkBoard, type UiWorkBoardElement, type UiWorkBoardModel, type UiWorkTab } from '../kit/components/work-board.js';
import { UiElement } from '../kit/runtime/element.js';
import { UiRoot } from '../kit/runtime/root.js';
import { selectAtlasFrame } from '../sprite.js';
import { inventoryMenuZoom } from './inventory-menus.js';

export type { UiWorkBoardModel, UiWorkTab } from '../kit/components/work-board.js';
export interface GameWorkBoardOptions {
  readonly artwork?: Readonly<Record<string, LoadedAsset>>; readonly contentRegistry?: () => ContentRegistry | undefined;
  /** The picture of a dish, by the name of its sprite. */ readonly dish?: (sprite: string) => LoadedAsset | undefined;
  readonly onAction: (id: string) => void; readonly onClose: () => void;
}
export interface GameWorkBoardScreen { readonly width: number; readonly height: number; readonly touch: boolean }

/** The first frame of a picture as large as it fits. */
function paintDish(context: CanvasRenderingContext2D, asset: LoadedAsset | undefined, { x, y, width, height }: UiRect): void {
  const frame = asset && selectAtlasFrame(asset.metadata, 'base'); if (!asset || !frame) return;
  const size = Math.min(1, width / frame.width, height / frame.height), w = frame.width * size, h = frame.height * size;
  drawArt(context, asset.image, frame.x, frame.y, frame.width, frame.height, x + (width - w) / 2, y + (height - h) / 2, w, h);
}

/** The window with the work of a town. The client registers its root once and gives it what hangs on the board. */
export class GameWorkBoard {
  readonly root: UiRoot;
  private board: UiWorkBoardElement | null = null;
  constructor(art: UiKitArt, private readonly options: GameWorkBoardOptions) { this.root = new UiRoot({ art, scale: 1, label: 'Work' }); }
  get open(): boolean { return this.board !== null; }
  /** `null` closes the window. `tab` is where it opens. */
  update(model: UiWorkBoardModel | null, screen: GameWorkBoardScreen, tab: UiWorkTab = 'jobs'): void {
    if (model === null) { this.clear(); return; }
    const opened = this.board === null;
    if (this.board === null) {
      const picture = this.options.dish;
      this.board = uiWorkBoard({ model, tab, focused: () => this.root.focus.current?.id, onAction: this.options.onAction, onClose: this.options.onClose, slotArt: uiSlotArt({ ...(this.options.artwork ? { artwork: this.options.artwork } : {}), ...(this.options.contentRegistry ? { contentRegistry: this.options.contentRegistry } : {}) }),
        ...(picture ? { dish: (context: CanvasRenderingContext2D, bounds: UiRect, sprite: string) => paintDish(context, picture(sprite), bounds) } : {}) });
      this.root.mount(new UiElement({ id: 'work-board.host', style: { display: 'stack', width: 'grow', height: 'grow', zLayer: 'modal' }, props: { singlePointer: true, touchScroll: true }, pointerMode: 'capture', onPointer: () => true,
        children: [uiFlex({ width: 'grow', height: 'grow', align: 'center', justify: 'center' }, [this.board])],
        onKeyCapture: event => event.repeat === true && (event.key === 'Enter' || event.key === ' '),
        onKey: event => { if (event.key !== 'Escape') return false; if (!event.repeat) this.options.onClose(); return true; } }));
    } else this.board.updateBoard(model);
    this.root.setZoom(inventoryMenuZoom(screen.touch, screen.width, screen.height, true)); this.root.resize(screen.width, screen.height);
    const { width, height } = this.root.viewport;
    this.board.arrangeBoard(width, height, screen.touch, this.root.zoom); this.root.arrange();
    if (opened) this.root.focus.set(this.board);
  }
  openTab(tab: UiWorkTab): void { this.board?.openTab(tab); }
  private clear(): void {
    if (this.board === null) return;
    this.root.input.cancelPointers(); this.root.focus.set(null);
    for (const child of [...this.root.tree.children]) child.dispose();
    this.board = null;
  }
  draw(context: CanvasRenderingContext2D): void { if (this.board !== null) this.root.drawInContext(context); }
  dispose(): void { this.board = null; this.root.dispose(); }
}
