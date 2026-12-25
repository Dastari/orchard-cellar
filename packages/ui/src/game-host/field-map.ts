import type { UiKitArt } from '../kit/components/art.js';
import { uiFieldMap, type UiFieldMapElement, type UiFieldMapModel } from '../kit/components/field-map.js';
import { uiFlex } from '../kit/components/layout.js';
import { UiElement } from '../kit/runtime/element.js';
import { UiRoot } from '../kit/runtime/root.js';
import { inventoryMenuZoom } from './inventory-menus.js';

export type { UiFieldMapModel, UiFieldMapName } from '../kit/components/field-map.js';

/** The field map over the whole screen. The client registers its root once and gives it the land one has seen. */
export class GameFieldMap {
  readonly root: UiRoot;
  private map: UiFieldMapElement | null = null;
  constructor(art: UiKitArt, private readonly onClose: () => void) { this.root = new UiRoot({ art, scale: 1, label: 'Field map' }); }
  get open(): boolean { return this.map !== null; }
  /** `null` closes it. */
  update(model: UiFieldMapModel | null, screen: { readonly width: number; readonly height: number; readonly touch: boolean }): void {
    if (model === null) { this.clear(); return; }
    const opened = this.map === null;
    if (this.map === null) {
      const map = this.map = uiFieldMap({ model, onClose: this.onClose });
      this.root.mount(new UiElement({ id: 'field-map.host', style: { display: 'stack', width: 'grow', height: 'grow', zLayer: 'modal' }, pointerMode: 'capture', onPointer: () => true, onWheel: () => true,
        children: [uiFlex({ width: 'grow', height: 'grow', align: 'center', justify: 'center' }, [map])],
        onKeyCapture: (event) => {
          if (event.key === 'Escape' || event.key.toLowerCase() === 'm') { if (event.repeat !== true) this.onClose(); return true; }
          return map.mapKey(event.key) || event.repeat === true && (event.key === 'Enter' || event.key === ' ');
        } }));
    } else this.map.updateMap(model);
    this.root.setZoom(inventoryMenuZoom(screen.touch, screen.width, screen.height, true)); this.root.resize(screen.width, screen.height);
    const { width, height } = this.root.viewport; this.map.arrangeMap(width, height, screen.touch); this.root.arrange();
    if (opened) this.root.focus.set(this.map);
  }
  private clear(): void {
    if (this.map === null) return;
    this.root.input.cancelPointers(); this.root.focus.set(null);
    for (const child of [...this.root.tree.children]) child.dispose();
    this.map = null;
  }
  draw(context: CanvasRenderingContext2D): void { if (this.map !== null) this.root.drawInContext(context); }
  dispose(): void { this.map = null; this.root.dispose(); }
}
