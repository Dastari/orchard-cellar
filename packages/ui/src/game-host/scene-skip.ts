import type { UiKitArt } from '../kit/components/art.js';
import { uiButton } from '../kit/components/button.js';
import { uiFixed } from '../kit/layout/box.js';
import { UiElement } from '../kit/runtime/element.js';
import { UiRoot } from '../kit/runtime/root.js';

/** Plain UI-kit skip button shown only on a second viewing of a scene. */
export class GameSceneSkip {
  readonly root: UiRoot;
  private mounted: UiElement | null = null;
  private shown = false;
  private width = 0;
  private height = 0;

  constructor(art: UiKitArt, private readonly onSkip: () => void) {
    this.root = new UiRoot({ art, scale: 1, label: 'Scene controls' });
  }

  get active(): boolean { return this.shown; }

  update(visible: boolean, width: number, height: number): void {
    const resized = width !== this.width || height !== this.height;
    this.width = width;
    this.height = height;
    this.root.resize(width, height);
    if (visible === this.shown && !resized) return;
    this.shown = visible;
    if (!visible) {
      if (this.mounted !== null) {
        this.root.input.cancelPointers();
        this.root.focus.set(null);
        this.root.unmount(this.mounted);
        this.mounted.dispose();
        this.mounted = null;
      }
      return;
    }
    if (this.mounted === null) {
      const button = uiButton({
        id: 'scene.skip',
        label: 'Skip scene',
        ariaLabel: 'Skip scene',
        icon: 'right',
        tone: 'primary',
        size: 'sm',
        onPress: () => this.onSkip(),
      });
      this.mounted = this.root.mount(new UiElement({
        id: 'scene.skip-host',
        pointerMode: 'passthrough',
        style: {
          position: 'absolute',
          inset: { right: uiFixed(10), top: uiFixed(10) },
          zLayer: 'floating',
        },
        children: [button],
      }));
    }
    this.root.arrange();
  }

  draw(context: CanvasRenderingContext2D): void {
    if (this.shown) this.root.drawInContext(context);
  }

  dispose(): void {
    this.root.dispose();
    this.mounted = null;
    this.shown = false;
  }
}
