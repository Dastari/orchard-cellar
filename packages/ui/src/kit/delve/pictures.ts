import sheets from './delve-sheets.json' with { type: 'json' };

/** The Delve's painted sheets. Each one is a file of its own that is fetched when a player comes near a delve or a
 * screen first needs it, so nothing of them lies in the start download. A phone only fetches the ones cut for it.
 * `scripts/bake-delve-pictures.mjs` makes them. */
export type DelveSheet = keyof typeof sheets;
export type DelveRect = readonly [x: number, y: number, width: number, height: number, left?: number, top?: number];
export type DelvePictureLoader = (address: string) => Promise<CanvasImageSource>;
export const delveSheetLayers = (sheet: DelveSheet): Readonly<Record<string, DelveRect>> => sheets[sheet] as unknown as Readonly<Record<string, DelveRect>>;
export const delveSheetAddress = (sheet: DelveSheet): string => new URL(`./pictures/${sheet}.png`, import.meta.url).href;

async function loadImage(address: string): Promise<CanvasImageSource> {
  const image = new Image();
  image.src = address;
  await image.decode();
  return image;
}
const AGAIN_MS = 5_000;
export class DelvePictures {
  private readonly ready = new Map<DelveSheet, CanvasImageSource>();
  private readonly loading = new Map<DelveSheet, Promise<void>>();
  private readonly retryAt = new Map<DelveSheet, number>();
  constructor(private readonly load: DelvePictureLoader = loadImage) {}
  /** The sheet when it is there. When it is not, it is on its way. */
  get(sheet: DelveSheet): CanvasImageSource | undefined {
    const known = this.ready.get(sheet);
    if (known === undefined && Date.now() >= (this.retryAt.get(sheet) ?? 0)) void this.fetch(sheet);
    return known;
  }
  has(sheet: DelveSheet): boolean { return this.ready.has(sheet); }
  /** Resolves when every sheet was tried; a missing one never stops a screen from opening. */
  async prepare(names: readonly DelveSheet[]): Promise<void> { await Promise.all(names.map(name => this.fetch(name))); }
  private fetch(sheet: DelveSheet): Promise<void> {
    if (this.ready.has(sheet)) return Promise.resolve();
    let pending = this.loading.get(sheet);
    if (pending === undefined) {
      pending = this.load(delveSheetAddress(sheet)).then(image => { this.ready.set(sheet, image); },
        () => { this.retryAt.set(sheet, Date.now() + AGAIN_MS); }).finally(() => this.loading.delete(sheet));
      this.loading.set(sheet, pending);
    }
    return pending;
  }
}
