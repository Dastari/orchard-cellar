import { headingBetween, HEADING_TURN } from '@orchard/sim/sailing';
import type { SeaStream, StreamHere } from '@orchard/sim/sea-streams';
import { seaHash, SEA_FOAM, SEA_TURN_MS } from './sea-field.js';

/**
 * How one sees a wind stream without any instrument (wiki: Roadmap/Oceans): brighter water in long patches, bright streaks that all run one way, and short
 * choppy waves along its edge. Nothing is stored: what lies where follows from the place, and where it is now from the time. It is drawn with the ground,
 * after the sea, so night and lamps fall on it as on the water.
 */
const NATIVE = 16, DENSE = 2, SLANT = .8, TURNS = 48, POSES = 5, LENGTHS = 3;
const LIFT = [0x23, 0x7f, 0xb4] as const, DEEP = [0x0f, 0x3f, 0x6b] as const;
type Colour = readonly [number, number, number];
/** Tiles between two streaks, two waves at the edge, two patches of bright water. */
const STREAK = 1.4, CHOP = .95, PATCH = 3.2;
/** How far a streak runs while one sees it, in world pixels. */
const RUN = 45, WIDEST = 76;

interface Picture { readonly canvas: HTMLCanvasElement; readonly half: number }
interface Pixels { readonly side: number; readonly half: number; readonly data: Uint8ClampedArray; put(x: number, y: number, colour: Colour, strength: number): void }
function pixels(half: number): Pixels {
  const side = half * 2, data = new Uint8ClampedArray(side * side * 4);
  return { side, half, data, put(x, y, colour, strength) {
    const i = Math.round(x) + half, j = Math.round(y) + half;
    if (i < 0 || j < 0 || i >= side || j >= side || strength <= 0) return;
    const at = (j * side + i) * 4;
    if (strength * 255 <= data[at + 3]!) return;
    data.set(colour, at); data[at + 3] = strength * 255;
  } };
}
const angleOf = (turn: number): number => turn / TURNS * Math.PI * 2 - Math.PI / 2;

/** A streak at one moment of its life. Exported for tests. */
export function streakPicture(turn: number, length: number, pose: number): Pixels {
  const swell = Math.sin((pose + .5) / POSES * Math.PI), n = (22 + length * 20) * (.5 + .5 * swell), angle = angleOf(turn), ca = Math.cos(angle), sa = Math.sin(angle) * SLANT, out = pixels(76), [, thin] = SEA_FOAM[0]!;
  for (let k = -n; k <= n; k += .5) {
    const u = k / n, bend = Math.sin(k * .05 + length * 2.1) * 2.4, x = ca * k - sa * bend, y = sa * k + ca * bend;
    out.put(x, y, thin, (.24 + .34 * swell) * (1 - u * u) + .07);
    if (Math.abs(u) < .55) out.put(x - sa * 1.2, y + ca * 1.2, thin, .28 * swell);
  }
  return out;
}
/** A short wave at the edge, where two winds meet. Exported for tests. */
export function chopPicture(turn: number, white: boolean, pose: number): Pixels {
  const swell = Math.sin((pose + .5) / POSES * Math.PI), angle = angleOf(turn), ca = Math.cos(angle), sa = Math.sin(angle), n = 5 + 5 * swell, high = 2 + 3.4 * swell, out = pixels(16), [bright, thin] = SEA_FOAM[0]!;
  for (let j = -15; j < 16; j += 1) for (let i = -15; i < 16; i += 1) {
    const u = (-sa * i + ca * j / SLANT) / n, v = ca * i + sa * j / SLANT + n * .62 * u * u + Math.sin(i * 1.7 + j) * .5, m = high * (1 - u * u) ** .6;
    if (Math.abs(u) > 1 || v > 1 || v < -m) continue;
    out.put(i, j, white && v > -1.6 && Math.abs(u) < .6 ? bright : thin, white && v > -1.6 && Math.abs(u) < .6 ? .5 + .4 * swell : .18 + .2 * swell);
  }
  return out;
}
/** A long patch of brighter or darker water, in two flat steps. Exported for tests. */
export function patchPicture(turn: number, kind: number): Pixels {
  const angle = angleOf(turn), ca = Math.cos(angle), sa = Math.sin(angle), out = pixels(150), long = 144 - kind % 2 * 34, wide = 15 + kind % 3 * 6, dark = kind === 3;
  for (let j = -150; j < 150; j += 1) for (let i = -150; i < 150; i += 1) {
    const u = (ca * i + sa * j / SLANT) / long, v = (-sa * i + ca * j / SLANT + Math.sin(u * 5 + kind) * 7 + Math.sin(u * 13 + kind * 2) * 2) / wide, d = u * u + v * v;
    if (d < 1) out.put(i, j, dark ? DEEP : LIFT, (d < .45 ? .2 : .11) * (dark ? .9 : 1));
  }
  return out;
}

export interface StreamMark { readonly kind: 'patch' | 'streak' | 'chop'; readonly x: number; readonly y: number; readonly turn: number; readonly size: number; readonly phase: number }
/** What lies in one cell, or null. `streamAt` is asked once for each cell; the answer never changes while the streams are the same. Exported for tests. */
export function streamMark(kind: StreamMark['kind'], cellX: number, cellY: number, at: (tileX: number, tileY: number) => Pick<StreamHere, 'heading' | 'part'> | null, dayWind: number): StreamMark | null {
  const [cell, seed] = kind === 'streak' ? [STREAK, 1031] : kind === 'chop' ? [CHOP, 1061] : [PATCH, 1091];
  const x = (cellX + seaHash(cellX, cellY, seed)) * cell, y = (cellY + seaHash(cellX, cellY, seed + 1)) * cell, here = at(x, y), q = seaHash(cellX, cellY, seed + 2), r = seaHash(cellX, cellY, seed + 3);
  if (here === null) return null;
  const { part, heading } = here;
  if (kind === 'streak' ? part < 350 || q >= .55 : kind === 'chop' ? part > 620 || q >= .6 : part < 500 || q >= .92) return null;
  // At the edge half of the waves still go with the wind of the day.
  const way = kind === 'chop' && q >= .3 ? dayWind : heading, turn = ((Math.round((way / HEADING_TURN + (kind === 'patch' ? 0 : (r - .5) * .02)) * TURNS) % TURNS) + TURNS) % TURNS;
  return { kind, x: x * NATIVE, y: y * NATIVE, turn, size: kind === 'streak' ? Math.floor(r * LENGTHS) : kind === 'chop' ? q > .13 && q < .4 ? 1 : 0 : Math.floor(r * 4), phase: seaHash(cellX, cellY, seed + 4) };
}

const KEPT = 6_000;
/** All pictures together would take 130 MB. What was not drawn for longest goes first; a view needs a small part of this. */
const MOST_BYTES = 48 * 1024 * 1024;
export class StreamWater {
  readonly #marks = new Map<string, StreamMark | null>();
  readonly #pictures = new Map<string, Picture | null>();
  #streams: readonly SeaStream[] | null = null;
  #wind = 0;
  constructor(private readonly createCanvas: () => HTMLCanvasElement = () => document.createElement('canvas')) {}
  #bytes = 0;
  get bytes(): number { return this.#bytes; }

  /** Streams at `streams`, asked by `at` with map tiles. `dayWind` is a heading. `still`: for people who want less movement. Returns the number of pictures drawn. */
  draw(context: CanvasRenderingContext2D, streams: readonly SeaStream[], at: (tileX: number, tileY: number) => Pick<StreamHere, 'heading' | 'part'> | null, dayWind: number,
    cameraX: number, cameraY: number, scale: number, viewportWidth: number, viewportHeight: number, nowMs: number, still = false): number {
    if (streams !== this.#streams || Math.abs(headingBetween(this.#wind, dayWind)) > HEADING_TURN / 64) { this.#streams = streams; this.#wind = dayWind; this.#marks.clear(); }
    const unit = 256, seen = streams.some(({ left, top, right, bottom }) => right / unit * NATIVE > cameraX && left / unit * NATIVE < cameraX + viewportWidth && bottom / unit * NATIVE > cameraY && top / unit * NATIVE < cameraY + viewportHeight);
    if (!seen) return 0;
    const time = still ? .3 : nowMs / SEA_TURN_MS, smooth = context.imageSmoothingEnabled, margin = RUN + WIDEST;
    let drawn = 0, made = 0;
    context.imageSmoothingEnabled = scale < DENSE;
    for (const [kind, cell] of [['patch', PATCH], ['streak', STREAK], ['chop', CHOP]] as const) {
      const step = cell * NATIVE;
      for (let cellY = Math.floor((cameraY - margin) / step); cellY * step < cameraY + viewportHeight + margin; cellY += 1) for (let cellX = Math.floor((cameraX - margin) / step); cellX * step < cameraX + viewportWidth + margin; cellX += 1) {
        const key = `${kind}${cellX},${cellY}`;
        let mark = this.#marks.get(key);
        if (mark === undefined) { if (this.#marks.size >= KEPT) this.#marks.clear(); this.#marks.set(key, mark = streamMark(kind, cellX, cellY, at, dayWind)); }
        if (mark === null) continue;
        const life = (time + mark.phase) % 1, pose = kind === 'patch' ? 0 : Math.min(POSES - 1, Math.floor(life * POSES)), run = kind === 'patch' ? 0 : (life - .5) * (kind === 'streak' ? RUN : 5), angle = angleOf(mark.turn);
        const name = `${kind}${mark.turn},${mark.size},${pose}`;
        let picture = this.#pictures.get(name);
        if (picture === undefined) {
          // A few new pictures a frame; until then the mark is left out.
          if (made >= 6) continue;
          made += 1;
          picture = this.#make(kind === 'streak' ? streakPicture(mark.turn, mark.size, pose) : kind === 'chop' ? chopPicture(mark.turn, mark.size === 1, pose) : patchPicture(mark.turn, mark.size));
          this.#bytes += picture === null ? 0 : (picture.half * 2) ** 2 * 4;
          for (const [oldest, one] of this.#pictures) {
            if (this.#bytes <= MOST_BYTES) break;
            this.#pictures.delete(oldest); this.#bytes -= one === null ? 0 : (one.half * 2) ** 2 * 4;
          }
        } else this.#pictures.delete(name);
        this.#pictures.set(name, picture);
        if (picture === null) continue;
        const half = picture.half / DENSE, x = mark.x + Math.cos(angle) * run - half, y = mark.y + Math.sin(angle) * SLANT * run - half;
        if (x > cameraX + viewportWidth || y > cameraY + viewportHeight || x + half * 2 < cameraX || y + half * 2 < cameraY) continue;
        context.drawImage(picture.canvas, Math.round(x * scale) - Math.round(cameraX * scale), Math.round(y * scale) - Math.round(cameraY * scale), half * 2 * scale, half * 2 * scale);
        drawn += 1;
      }
    }
    context.imageSmoothingEnabled = smooth;
    return drawn;
  }

  #make({ side, half, data }: Pixels): Picture | null {
    const canvas = this.createCanvas(); canvas.width = side; canvas.height = side;
    const context = canvas.getContext('2d');
    if (context === null) return null;
    const image = context.createImageData(side, side);
    image.data.set(data); context.putImageData(image, 0, 0);
    return { canvas, half };
  }
}
