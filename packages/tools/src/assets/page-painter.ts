import { resolveColor } from './pixels.js';
import type { AssetSource, PaletteSource, PixelGrid } from './types.js';

export interface PlacedFrame {
  readonly asset: AssetSource;
  readonly grid: PixelGrid;
  readonly frame: { readonly x: number; readonly y: number };
}
type Remap = Readonly<Record<string, string>>;

/** The colours of one asset in one season, by character code, each worked out when a pixel first asks for it. */
class Colours {
  private readonly packed: number[] = [];

  constructor(private readonly asset: AssetSource, private readonly palette: PaletteSource, private readonly remap: Remap) {}

  /** The bytes r, g, b, a of a pixel, as a page of 32-bit numbers holds them. */
  of(code: number): number {
    return this.packed[code] ??= this.resolve(code);
  }

  private resolve(code: number): number {
    const colour = resolveColor(String.fromCharCode(code), this.palette, this.remap, this.asset.markers ?? {}, this.asset.sourcePalette ?? {});
    return new Uint32Array(Uint8Array.from(colour).buffer)[0]!;
  }

  /** Whether every character that `other` has painted looks the same here. */
  paintsLike(other: Colours): boolean {
    // `Object.keys`, because the list has holes for characters nobody asked for.
    return Object.keys(other.packed).every((code) => this.of(Number(code)) === other.packed[Number(code)]);
  }
}

const NOTHING = '.'.charCodeAt(0);

/** Paints atlas pages from the character drawings of their assets. */
export class PagePainter {
  private readonly colours = new Map<Remap, Map<AssetSource, Colours>>();

  constructor(private readonly palette: PaletteSource) {}

  private coloursOf(asset: AssetSource, remap: Remap): Colours {
    let season = this.colours.get(remap);
    if (season === undefined) this.colours.set(remap, season = new Map());
    let colours = season.get(asset);
    if (colours === undefined) season.set(asset, colours = new Colours(asset, this.palette, remap));
    return colours;
  }

  /** One page in the colours of `remap`. */
  paint(width: number, height: number, placements: readonly PlacedFrame[], remap: Remap): Uint8Array {
    const pixels = new Uint32Array(width * height);
    for (const placement of placements) this.draw(pixels, width, placement, this.coloursOf(placement.asset, remap));
    return new Uint8Array(pixels.buffer);
  }

  /** The page `painted` (which `paint` made with `from`) in the colours of `remap`: only what looks different is drawn. */
  repaint(painted: Uint8Array, width: number, placements: readonly PlacedFrame[], from: Remap, remap: Remap): Uint8Array {
    const rgba = painted.slice(), pixels = new Uint32Array(rgba.buffer);
    for (const placement of placements) {
      const colours = this.coloursOf(placement.asset, remap);
      if (!colours.paintsLike(this.coloursOf(placement.asset, from))) this.draw(pixels, width, placement, colours);
    }
    return rgba;
  }

  private draw(pixels: Uint32Array, width: number, { asset, grid, frame }: PlacedFrame, colours: Colours): void {
    const height = pixels.length / width;
    for (let y = 0; y < asset.size[1]; y += 1) {
      const top = frame.y + y, row = grid[y] ?? '';
      if (top < 0 || top >= height) continue;
      for (let x = 0; x < asset.size[0]; x += 1) {
        const left = frame.x + x;
        if (left < 0 || left >= width) continue;
        pixels[top * width + left] = colours.of(x < row.length ? row.charCodeAt(x) : NOTHING);
      }
    }
  }
}
