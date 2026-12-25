import type { WallFall } from './square.mjs';
type Colour = readonly [number, number, number];
export const FRAMES: number;
export const FPS: number;
/** How many px above the lip and below the foot a fall changes its river. */
export const ABOVE: number;
export const BELOW: number;
/** Eight steps from the bank to the deep and the light on them, as in sea/fresh.mjs. */
export const RIVERS: Readonly<Record<'temperate' | 'cold' | 'warm' | 'swamp', readonly Colour[]>>;
/** The nine colours of a fall, dark to light. water: a name of `LAND_WATERS`. */
export function rampOf(water: string): readonly Colour[];
type Wet = (x: number, y: number) => boolean;
export function falling(put: (x: number, y: number, colour: Colour, share: number) => void, fall: WallFall, frame: number, wet?: Wet, brook?: Wet, long?: number): void;
