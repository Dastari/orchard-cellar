import type { SeaSquareInput } from './square.mjs';
import type { WaterWays } from './ways.mjs';
export interface FreshSquareInput extends Pick<SeaSquareInput, 'x0' | 'y0' | 'kind' | 'quiet' | 'depth' | 'climate'>, Pick<WaterWays, 'flow' | 'mouth'> {
  /** A bridge or planks: its shade is no bank. */
  readonly under?: (x: number, y: number) => boolean;
  /** The ground's picture of this square, 512 x 512 px, where another painter than ground.mjs made it. */
  readonly shown?: Uint8ClampedArray | null;
  /** The square painted as if rivers were sea too. Null without sea. */
  readonly sea?: Uint8ClampedArray | null;
}
export const FRESH_VERSION: number;
/** Paints into `data`. `water`: for each px 0 land, 1 fresh water, 2 the sea, 3 fresh water below a bank, reeds or stones of the ground's picture. */
export function freshSquare(input: FreshSquareInput, data: Uint8ClampedArray): { readonly data: Uint8ClampedArray; readonly water: Uint8Array };
type Colour = readonly [number, number, number];
/** The rivers of each climate: eight steps of colour from the bank to the deep, and the light on them. */
export const WATERS: Readonly<Record<'temperate' | 'cold' | 'warm' | 'volcanic' | 'swamp', { readonly c: readonly Colour[]; readonly glint: Colour }>>;
