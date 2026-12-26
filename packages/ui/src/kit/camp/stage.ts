import { loadGeneratedAsset, type LoadedAsset } from '../../assets.js';
import { loadUiKitArt, type UiKitArt } from '../components/art.js';
import type { Backdrop } from './choose.js';
import { warmWardrobe } from '../../wardrobe/index.js';
import { bindCampCanvas, CampHost, type CampScreen, type CampSlotMaker } from './host.js';
import { campShape } from './model.js';
import { CampPictures, type CampPictureName } from './pictures.js';
import { campPicturesFor } from './scene.js';
import { CampSettings, type CampSound } from './settings.js';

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
  /** The settings change while the camp stands, so this one can be written here. */
  readonly back: { -readonly [key in keyof Backdrop]: Backdrop[key] };
  private make: MakeCampScreen | null = null;
  private binding: ReturnType<typeof bindCampCanvas> | null = null;
  private readonly art = new Map<string, LoadedAsset | null>();
  private kit: UiKitArt | undefined;
  private slots: CampSlotMaker | undefined;
  private kitAsked: Promise<void> | null = null;
  private waiting = false;
  constructor(private readonly options: CampStageOptions = {}) {
    const pictures = options.pictures ?? new CampPictures(() => this.soon()), art = (name: string) => this.asset(name);
    this.host = new CampHost({ art, pictures, kitArt: () => this.kit, slots: () => this.slots, touch: options.touch ?? coarse,
      reducedMotion: options.reducedMotion, onWrite: () => this.refresh(), onInvalidate: () => this.binding?.request() });
    this.back = { scene: this.host.scene, pictures };
  }
  get bound(): boolean { return this.binding !== null; }
  /** Shows this screen, and makes it anew whenever art arrives. */
  show(make: MakeCampScreen): void { this.make = make; this.refresh(); }
  refresh(): void {
    if (!this.make) return;
    const { host, back: { settings } } = this, screen = this.make(this.back);
    host.show(settings?.over(screen) ?? screen);
  }
  /** Puts the button for settings on every screen, or takes it away on the way into the world. */
  offerSettings(sound: CampSound | null): void {
    let open = false;
    const settings = sound === null ? undefined : new CampSettings(sound, () => this.host.sizes(), () => {
      const { host } = this, keys = host.root.focus.inputSource === 'keyboard';
      this.refresh();
      // with the keyboard the hand goes into the panel and comes back to the button
      if (settings!.open !== open) { open = settings!.open; if (keys) host.focus(open ? 'settings-close' : 'cog'); }
    });
    this.back.settings = settings; this.refresh();
  }
  /** Takes the canvas of the page: its size, pointer, keys and letters. */
  bind(canvas: HTMLCanvasElement, hooks: Parameters<typeof bindCampCanvas>[2] = {}): void {
    this.unbind();
    this.binding = bindCampCanvas(this.host, canvas, hooks); this.host.fade = true;
  }
  unbind(): void { this.binding?.stop(); this.binding = null; this.host.fade = false; }
  /** The pictures a window of this size needs, so that the first camp anybody sees is a whole one. */
  async prepare(width: number, height: number, names: { readonly hour: 'night' | 'dawn'; readonly low?: boolean; readonly nobodyYet?: boolean; readonly empty?: boolean }): Promise<void> {
    const shape = campShape(width, height);
    const wanted: readonly CampPictureName[] = [...campPicturesFor(shape, names.hour, names), 'wordmark'];
    // Without anybody at the fire nothing has to be dressed.
    await Promise.all([this.back.pictures.prepare(wanted), names.empty === true ? undefined : (this.options.wardrobe ?? warmWardrobe)()]);
  }
  /** Item slots need the kit's own frames and the game's items; no other camp screen does. */
  wantSlots(): Promise<void> {
    return this.kitAsked ??= Promise.all([import('./slots.js'), (this.options.loadKit ?? loadUiKitArt)()]).then(([{ campSlots }, kit]) => { this.slots = campSlots(name => this.asset(name)); this.kit = kit; this.soon(); }, () => { this.kitAsked = null; });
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
