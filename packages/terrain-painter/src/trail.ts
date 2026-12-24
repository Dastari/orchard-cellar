import { REACH, trodden, VERSION } from './cliffs/trodden.mjs';
import { once } from './near.js';

/** What a map tells a ground painter about its trodden trails. */
export interface TrailInput {
  /**
   * True on a map tile with a trodden trail. Marked tiles side by side become one soft line, 1 to 1.6 tiles wide, in the colours of
   * the ground they lie on. It climbs with ramps and slopes, one step at a time. Asked up to four tiles round the square.
   */
  readonly trail?: (x: number, y: number) => boolean;
}

export interface SquareTrail {
  /** Its part of the picture's name. */
  readonly name: readonly number[];
  /** Lays the trail on the finished ground. */
  readonly lay: (data: Uint8ClampedArray) => void;
}

/** The trail in and near one square, null where there is none: such a square keeps the name and the picture it has without this file. */
export function squareTrail(x0: number, y0: number, { trail }: TrailInput, side: number, groundAt: (x: number, y: number) => string, levelAt: (x: number, y: number) => number): SquareTrail | null {
  if (trail === undefined) return null;
  const on = once(trail);
  // The outermost tiles only say how the trail goes on.
  let any = false;
  for (let y = y0 - REACH + 1; y < y0 + side + REACH - 1 && !any; y++) for (let x = x0 - REACH + 1; x < x0 + side + REACH - 1 && !any; x++) any = on(x, y);
  if (!any) return null;
  const name = [VERSION];
  for (let y = y0 - REACH; y < y0 + side + REACH; y++) for (let x = x0 - REACH; x < x0 + side + REACH; x++) {
    name.push(on(x, y) ? 1 : 0, levelAt(x, y), ...[...groundAt(x, y)].map(letter => letter.charCodeAt(0)));
  }
  return { name, lay: data => { trodden(data, { x0, y0, on, ground: groundAt, level: levelAt }); } };
}
