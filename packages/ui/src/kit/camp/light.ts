/** Firelight, moonlight and the low sun on people and things. Light comes in a few flat steps, never as a gradient:
 * every pixel gets one step and each step is one fixed change of colour. Plain arrays in, plain arrays out. */
export interface CampImage { readonly width: number; readonly height: number; readonly data: Uint8ClampedArray }
export type CampHour = 'night' | 'dawn';
export interface CampLight {
  /** 1 when the light stands to the right, -1 to the left. */
  readonly side: number;
  /** 0 to 1, falling with the distance. */
  readonly power: number;
  /** How much of the light reaches the side we see. */
  readonly front: number;
  readonly hour: CampHour;
}
type Step = readonly [number, number, number, string, number];
const GRADE: Readonly<Record<CampHour, readonly Step[]>> = {
  // deep shadow, dark, moonlit edge, low fire, full fire, edge by the fire
  night: [[.30, .40, .66, '101a48', .16], [.52, .56, .80, '1c2860', .10], [.62, .80, 1.06, '9fd0ff', .42],
    [.80, .67, .66, '4a2440', .06], [1.12, .94, .72, 'ff9a3c', .06], [1.2, 1.0, .7, 'ffc46a', .62]],
  dawn: [[.60, .56, .74, '4a3a78', .16], [.78, .72, .84, '6a4c88', .12], [.86, .82, .96, 'b8b4e8', .3],
    [.98, .88, .84, 'f0a090', .08], [1.10, 1.0, .88, 'ffd0a0', .10], [1.2, 1.08, .9, 'ffe2a8', .62]],
};
const table = (steps: readonly Step[]) => steps.map(([r, g, b, colour, mix]) => {
  const [cr, cg, cb] = [0, 2, 4].map(i => parseInt(colour.slice(i, i + 2), 16)) as [number, number, number];
  return [r * (1 - mix), g * (1 - mix), b * (1 - mix), cr * mix, cg * mix, cb * mix] as const;
});
const TABLES = { night: table(GRADE.night), dawn: table(GRADE.dawn) };

/** The smallest box round what is there: left, top, right, bottom. */
export function solidBounds({ width, height, data }: CampImage): readonly [number, number, number, number] {
  let left = width, top = height, right = 0, bottom = 0;
  for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) {
    if (data[(y * width + x) * 4 + 3] !== 255) continue;
    left = Math.min(left, x); right = Math.max(right, x + 1); top = Math.min(top, y); bottom = Math.max(bottom, y + 1);
  }
  return [left, top, right, bottom];
}

/** The same picture in the light of its place. Half-clear pixels, such as a painted shadow, are left out. */
export function lightCampFigure(image: CampImage, { side, power, front, hour }: CampLight, rim = 2): Uint8ClampedArray {
  const { width, height, data } = image, out = new Uint8ClampedArray(data.length), steps = TABLES[hour];
  const [left, top, right, bottom] = solidBounds(image);
  const there = (x: number, y: number) => x >= 0 && y >= 0 && x < width && y < height && data[(y * width + x) * 4 + 3] === 255;
  const edge = (x: number, y: number, dx: number, dy: number, reach: number): boolean => {
    for (let k = 1; k <= reach; k += 1) if (!there(x + dx * k, y + dy * k)) return true;
    return false;
  };
  for (let y = top; y < bottom; y += 1) for (let x = left; x < right; x += 1) {
    if (!there(x, y)) continue;
    const at = (y * width + x) * 4, r = data[at]!, g = data[at + 1]!, b = data[at + 2]!;
    const u = (x + .5 - (left + right) / 2) / Math.max(4, (right - left) / 2) * side;
    const v = (y + .5 - (top + bottom) / 2) / Math.max(4, (bottom - top) / 2);
    const lightness = (.3 * r + .59 * g + .11 * b) / 255;
    const fire = power * (front * .60 + .32 + .46 * (u * .92 + (v + .2) * .16) + (lightness - .45) * .12);
    let step = fire > .56 ? 4 : fire > .30 ? 3 : fire > .02 ? 1 : 0;
    if (power > .22 && u > -.35 && (edge(x, y, side, 0, rim) || edge(x, y, side, -1, rim - 1))) step = 5;
    else if (step < 3 && (edge(x, y, -side, 0, 1) || edge(x, y, 0, -1, 1))) step = 2;
    const t = steps[step]!;
    out[at] = r * t[0] + t[3]; out[at + 1] = g * t[1] + t[4]; out[at + 2] = b * t[2] + t[5]; out[at + 3] = 255;
  }
  return out;
}
