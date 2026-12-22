import { loadGeneratedAsset, type LoadedAsset } from '../../assets.js';
import { loadUiKitArt, type UiKitArt } from '../components/art.js';
import { uiSlotArtByNeed } from '../components/slot-art.js';
import type { Backdrop } from './choose.js';
import { warmWardrobe } from '../../wardrobe/index.js';
import { bindCampCanvas, CampHost, type CampScreen } from './host.js';
import { campShape } from './model.js';
import { CampPictures, type CampPictureName } from './pictures.js';
import { campPicturesFor } from './scene.js';

export interface CampStageOptions {
  readonly loadAsset?: (name: string) => Promise<LoadedAsset>;
  readonly loadKit?: () => Promise<UiKitArt>;
  readonly pictures?: CampPictures;
  readonly wardrobe?: () => Promise<void>;
  readonly touch?: () => boolean; readonly reducedMotion?: boolean;
}
export type MakeCampScreen = (back: Backdrop) => CampScreen;
const coarse = (): boolean => globalThis.matchMedia?.('(pointer: coarse)').matches ?? false;
/** Art that failed is asked for again after this long. */
const AGAIN_MS = 5_000;

/** The one camp of a page. The loading, sign-in and character screens follow each other on it, so the fire keeps
 * burning and nothing is fetched or built twice. It fetches every piece of art when a screen first draws it. */
export class CampStage {
  readonly host: CampHost;
  readonly back: Backdrop;
  private make: MakeCampScreen | null = null;
  private binding: ReturnType<typeof bindCampCanvas> | null = null;
  private readonly art = new Map<string, LoadedAsset | null>();
  private kit: UiKitArt | undefined;
  private kitAsked = false;
  private waiting = false;
  constructor(private readonly options: CampStageOptions = {}) {
    const pictures = options.pictures ?? new CampPictures(() => this.soon()), art = (name: string) => this.asset(name);
    this.host = new CampHost({ art, pictures, kitArt: () => this.kit, slotArt: uiSlotArtByNeed(art), touch: options.touch ?? coarse,
      reducedMotion: options.reducedMotion, onWrite: () => this.refresh(), onInvalidate: () => this.binding?.request() });
    this.back = { scene: this.host.scene, pictures };
  }
  get bound(): boolean { return this.binding !== null; }
  /** Shows this screen, and makes it anew whenever art arrives. */
  show(make: MakeCampScreen): void { this.make = make; this.refresh(); }
  refresh(): void { if (this.make) this.host.show(this.make(this.back)); }
  /** Takes the canvas of the page: its size, pointer, keys and letters. */
  bind(canvas: HTMLCanvasElement, hooks: Parameters<typeof bindCampCanvas>[2] = {}): void {
    this.unbind();
    this.binding = bindCampCanvas(this.host, canvas, hooks);
  }
  unbind(): void { this.binding?.stop(); this.binding = null; }
  /** The pictures a window of this size needs, so that the first camp anybody sees is a whole one. */
  async prepare(width: number, height: number, names: 'signin' | { readonly hour: 'night' | 'dawn'; readonly low?: boolean; readonly nobodyYet?: boolean }): Promise<void> {
    const shape = campShape(width, height);
    const signIn = { desk: 'signin-wide', upright: 'signin-tall', flat: 'signin-low' } as const;
    const wanted: readonly CampPictureName[] = names === 'signin' ? [signIn[shape], 'wordmark'] : [...campPicturesFor(shape, names.hour, names), 'wordmark'];
    // The people of the sign-in picture are painted into it; everybody else is dressed from the wardrobe.
    await Promise.all([this.back.pictures.prepare(wanted), names === 'signin' ? undefined : (this.options.wardrobe ?? warmWardrobe)()]);
  }
  /** Item slots need the kit's own frames; no other camp screen does. */
  wantSlots(): void {
    if (this.kitAsked) return;
    this.kitAsked = true;
    void (this.options.loadKit ?? loadUiKitArt)().then(kit => { this.kit = kit; this.soon(); }, () => { this.kitAsked = false; });
  }
  dispose(): void { this.unbind(); this.host.dispose(); this.make = null; }

  private asset(name: string): LoadedAsset | undefined {
    const known = this.art.get(name);
    if (known === undefined) {
      this.art.set(name, null);
      void (this.options.loadAsset ?? loadGeneratedAsset)(name).then(asset => { this.art.set(name, asset); this.soon(); }, () => { setTimeout(() => this.art.delete(name), AGAIN_MS); });
    }
    return known ?? undefined;
  }
  /** Many pieces arrive together, so the screen is made once for all of them. */
  private soon(): void {
    if (this.waiting) return;
    this.waiting = true;
    queueMicrotask(() => { this.waiting = false; if (!this.host.root.disposed) this.refresh(); });
  }
}
