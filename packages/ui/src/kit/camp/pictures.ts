/** The camp's painted sheets. Each one is a file of its own that is fetched when a screen first needs it, so nothing of
 * the camp lies in the start bundle. Vite gives every file a name with its content hash; browsers keep those for good.
 * `scripts/bake-camp-pictures.mjs` makes them. */
const ADDRESSES = {
  'desk-night': () => new URL('./pictures/desk-night.png', import.meta.url).href,
  'desk-dawn': () => new URL('./pictures/desk-dawn.png', import.meta.url).href,
  'desk-low': () => new URL('./pictures/desk-low.png', import.meta.url).href,
  'hello-night': () => new URL('./pictures/hello-night.png', import.meta.url).href,
  'upright-night': () => new URL('./pictures/upright-night.png', import.meta.url).href,
  'upright-dawn': () => new URL('./pictures/upright-dawn.png', import.meta.url).href,
  'upright-low': () => new URL('./pictures/upright-low.png', import.meta.url).href,
  'flat-night': () => new URL('./pictures/flat-night.png', import.meta.url).href,
  'flat-dawn': () => new URL('./pictures/flat-dawn.png', import.meta.url).href,
  'flat-low': () => new URL('./pictures/flat-low.png', import.meta.url).href,
  moving: () => new URL('./pictures/moving.png', import.meta.url).href,
  'signin-wide': () => new URL('./pictures/signin-wide.png', import.meta.url).href,
  'signin-tall': () => new URL('./pictures/signin-tall.png', import.meta.url).href,
  'signin-low': () => new URL('./pictures/signin-low.png', import.meta.url).href,
  wordmark: () => new URL('./pictures/wordmark.png', import.meta.url).href,
} as const;
export type CampPictureName = keyof typeof ADDRESSES;
export type CampPictureLoader = (address: string) => Promise<CanvasImageSource>;

async function loadImage(address: string): Promise<CanvasImageSource> {
  const image = new Image();
  image.src = address;
  await image.decode();
  return image;
}

/** The pictures one page has asked for. A picture that failed is asked for again after a while. */
export class CampPictures {
  private readonly ready = new Map<CampPictureName, CanvasImageSource>();
  private readonly loading = new Map<CampPictureName, Promise<void>>();
  private readonly retryAt = new Map<CampPictureName, number>();
  constructor(private readonly onReady: () => void = () => undefined, private readonly load: CampPictureLoader = loadImage) {}
  /** The picture when it is there. When it is not, it is fetched and `onReady` is called once it can be drawn. */
  get(name: CampPictureName): CanvasImageSource | undefined {
    const known = this.ready.get(name);
    if (known === undefined && Date.now() >= (this.retryAt.get(name) ?? 0)) void this.fetch(name);
    return known;
  }
  has(name: CampPictureName): boolean { return this.ready.has(name); }
  /** Resolves when every named picture was tried; a missing one never stops a screen from opening. */
  async prepare(names: readonly CampPictureName[]): Promise<void> { await Promise.all(names.map(name => this.fetch(name))); }
  private fetch(name: CampPictureName): Promise<void> {
    if (this.ready.has(name)) return Promise.resolve();
    let pending = this.loading.get(name);
    if (pending === undefined) {
      pending = this.load(ADDRESSES[name]()).then(image => { this.ready.set(name, image); this.onReady(); },
        () => { this.retryAt.set(name, Date.now() + 5_000); }).finally(() => this.loading.delete(name));
      this.loading.set(name, pending);
    }
    return pending;
  }
}
