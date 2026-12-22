import { parseWardrobe, type Wardrobe, type WardrobeDensity, type WardrobeSheet } from './catalogue.js';
import { tintPalette } from './colours.js';
import type { SheetPixels, SheetReader } from './compose.js';
import { decodeSheetPng } from './png.js';

export interface WardrobeSource {
  /** `generated/wardrobe.json`, parsed. */
  readonly index: () => Promise<unknown>;
  /** The bytes of one generated picture. */
  readonly picture: (file: string) => Promise<Uint8Array>;
}
const RETRY_MS = 30_000, TINTS = 512;

/**
 * The sheets of the wardrobe, fetched when a look first needs them. Memory is bounded twice: decoded sheets by
 * bytes, recoloured palettes by number. The least recently used go first.
 */
export class WardrobeArt {
  #wardrobe: Wardrobe | undefined;
  #index: Promise<Wardrobe> | undefined;
  #bytes = 0;
  readonly #sheets = new Map<string, SheetPixels>();
  readonly #pending = new Map<string, Promise<void>>();
  readonly #failed = new Map<string, number>();
  readonly #tints = new Map<string, Uint32Array>();
  readonly #listeners = new Set<() => void>();
  constructor(readonly source: WardrobeSource, readonly budget = 48 * 1024 * 1024, readonly now: () => number = Date.now) {}

  get wardrobe(): Wardrobe | undefined { return this.#wardrobe; }
  get bytes(): number { return this.#bytes; }
  get tints(): number { return this.#tints.size; }
  /** Called when a sheet or the index arrives, so a retained surface can repaint. */
  onChange(listener: () => void): () => void { this.#listeners.add(listener); return () => { this.#listeners.delete(listener); }; }

  load(): Promise<Wardrobe> {
    return this.#index ??= this.source.index().then(value => {
      this.#wardrobe = parseWardrobe(value); this.#notify(); return this.#wardrobe;
    }).catch((error: unknown) => {
      // Allow another try later; until then characters are drawn from the old atlas.
      setTimeout(() => { this.#index = undefined; }, RETRY_MS); throw error;
    });
  }
  /** Whether a sheet can be drawn now. Asking for one that is not here fetches it. */
  has(name: string, density: WardrobeDensity = 1): boolean {
    if (this.#touch(`${density}:${name}`)) return true;
    void this.request(name, density); return false;
  }
  /** Marks a loaded sheet as just used. */
  #touch(key: string): boolean {
    const sheet = this.#sheets.get(key); if (sheet === undefined) return false;
    this.#sheets.delete(key); this.#sheets.set(key, sheet); return true;
  }
  /** Resolves when the sheet is here, or when it could not be fetched. */
  request(name: string, density: WardrobeDensity = 1): Promise<void> {
    const key = `${density}:${name}`, waiting = this.#pending.get(key);
    if (waiting !== undefined) return waiting;
    const file = this.#wardrobe?.files[name]?.[density - 1];
    if (file === undefined || this.#touch(key) || this.now() - (this.#failed.get(key) ?? -Infinity) < RETRY_MS) return Promise.resolve();
    const promise = this.source.picture(file).then(decodeSheetPng).then(sheet => {
      const info = this.#wardrobe!.sheets.get(name)!;
      if (sheet.width < info.size * density || sheet.indices.length < info.cells * (info.size * density) ** 2) throw new Error('its size does not match the index');
      this.#failed.delete(key); this.#sheets.set(key, sheet); this.#bytes += sheet.indices.length; this.#trim(key); this.#notify();
    }).catch((error: unknown) => { this.#failed.set(key, this.now()); console.warn(`Wardrobe sheet ${name} failed to load`, error); })
      .finally(() => { this.#pending.delete(key); });
    this.#pending.set(key, promise); return promise;
  }
  /** Reads loaded sheets. Every sheet must have answered `has` with true. */
  reader(density: WardrobeDensity): SheetReader {
    const wardrobe = this.#wardrobe!;
    const pixels = (name: string): SheetPixels => {
      const sheet = this.#sheets.get(`${density}:${name}`); if (sheet === undefined) throw new Error(`Wardrobe sheet ${name} is not loaded`); return sheet;
    };
    return { info: (name): WardrobeSheet => wardrobe.sheets.get(name)!, pixels, tinted: (name, tint) => {
      const key = `${density}:${name}|${tint}`; let palette = this.#tints.get(key);
      if (palette === undefined) palette = tintPalette(pixels(name).palette, tint, wardrobe.colours); else this.#tints.delete(key);
      this.#tints.set(key, palette);
      if (this.#tints.size > TINTS) this.#tints.delete(this.#tints.keys().next().value!);
      return palette;
    } };
  }
  #trim(keep: string): void {
    for (const [key, sheet] of this.#sheets) {
      if (this.#bytes <= this.budget) return;
      if (key === keep) continue;
      this.#sheets.delete(key); this.#bytes -= sheet.indices.length;
    }
  }
  #notify(): void { for (const listener of [...this.#listeners]) listener(); }
}
