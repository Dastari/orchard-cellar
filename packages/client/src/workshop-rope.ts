/**
 * The rope of a Rope Drive. Nothing of it is baked, because it may run at any angle and length. All measures here are
 * art pixels, two to a world pixel, from the upper left corner of the first wheel's tile.
 *
 * Each strand leaves its wheel where a straight line touches the rim and hangs through a little, the slack one lower.
 * The rope is cut into pieces of one tile, each sorted by the ground below it like a thing that stands there, so that
 * people and trees in front of it cover it. Marks on it travel with the rims.
 */
const TILE = 32;
/** Half axes of the groove, and how high above the middle of its tile it lies. From the drawing of the wheel. */
const RIM = { a: 28, b: 13.2 }, LIFT = 48;
/** How far the marks go in one loop of the wheel's four frames. */
const MARK = 22;
export const ROPE_FRAMES = 4;
const EDGE = 0xff1c1a2b, LOW = 0xff345a8a, MID = 0xff5a93c8, TOP = 0xff94cff0, DYED = 0xff2a3a6a; // ABGR
const SHADOW = 0x47000000;

interface RopePart {
  /** World pixels below the upper edge of the first wheel's tile: where the piece sorts. */
  readonly line: number;
  readonly pixels: readonly (readonly [x: number, y: number, colour: number])[];
}
export interface Rope { readonly parts: readonly RopePart[]; readonly shadow: readonly (readonly [x: number, y: number])[] }

/** Never so low that a person does not fit below. */
const sag = (length: number, slack: boolean) => Math.min(slack ? 14 : 9, length * (slack ? 0.035 : 0.022));

/** `frame` null is a rope that stands still. */
export function ropeOf(tilesX: number, tilesY: number, frame: number | null): Rope {
  const dx = tilesX * TILE, dy = tilesY * TILE, length = Math.hypot(dx, dy), steep = Math.abs(dy) > Math.abs(dx);
  const across = [-dy / length, dx / length] as const, reach = Math.hypot(RIM.a * across[0], RIM.b * across[1]);
  const rows = new Map<number, [number, number, number][]>(), shadow = new Map<string, readonly [number, number]>();
  for (const side of [-1, 1]) {
    const startX = TILE / 2 + side * RIM.a ** 2 * across[0] / reach, startY = TILE / 2 + side * RIM.b ** 2 * across[1] / reach;
    const low = sag(length, side > 0), steps = Math.ceil(Math.max(Math.abs(dx), Math.abs(dy)) * 1.4);
    let last: number | null = null;
    for (let step = 0; step <= steps; step++) {
      const t = step / steps, groundX = startX + dx * t, groundY = startY + dy * t;
      const x = Math.round(groundX), y = Math.round(groundY - LIFT + 4 * low * t * (1 - t)), along = steep ? y : x;
      if (along === last) continue;
      last = along;
      const run = t * length * side - (frame ?? 0) * MARK / ROPE_FRAMES;
      const dyed = ((run % MARK) + MARK) % MARK < 4, body = dyed ? DYED : ((run % 4) + 4) % 4 >= 2 ? MID : TOP;
      const row = (Math.floor((groundY + (t < 0.5 ? 0.5 : -0.5)) / TILE) + 1) * TILE / 2;
      if (!rows.has(row)) rows.set(row, []);
      [EDGE, body, dyed ? DYED : LOW, EDGE].forEach((colour, i) => rows.get(row)!.push(steep ? [x + i - 1, y, colour] : [x, y + i - 1, colour]));
      if (t > 0.03 && t < 0.97) {
        const spot = [Math.round((groundX + 6) / 2), Math.round((groundY + 2) / 2)] as const;
        shadow.set(spot.join(), spot);
      }
    }
  }
  const parts: RopePart[] = [...rows].map(([line, pixels]) => ({ line, pixels }));
  // Round each wheel, on the half that looks away from the other one: seen only on the near side of the rim.
  for (const [far, away] of [[0, -1], [1, 1]] as const) {
    const pixels: [number, number, number][] = [];
    for (let i = 0; i < 400; i++) {
      const angle = i / 400 * Math.PI * 2, c = Math.cos(angle), s = Math.sin(angle);
      if (s < -0.05 || (c * RIM.a * dx + s * RIM.b * dy) * away < -RIM.a * length * 0.06) continue;
      const x = Math.round(TILE / 2 + dx * far + c * RIM.a), y = Math.round(TILE / 2 + dy * far - LIFT + s * RIM.b);
      pixels.push([x, y, Math.floor(i / 5) % 2 ? MID : TOP], [x, y + 1, LOW]);
    }
    parts.push({ line: (dy * far + TILE) / 2 + 0.25, pixels });
  }
  return { parts, shadow: [...shadow.values()].map(([x, y]) => [x * 2, y * 2]) };
}

interface Picture { readonly left: number; readonly top: number; readonly width: number; readonly height: number }
interface RopePicture {
  readonly sheet: HTMLCanvasElement;
  readonly parts: readonly (Picture & { readonly line: number; readonly sheetX: number })[];
  /** The shadow lies on the ground, before everything that stands there. */
  readonly shadow: Picture & { readonly sheetX: number };
}
/** The pieces of one rope in one frame, side by side on one sheet. */
function paint(rope: Rope): RopePicture {
  const spots = rope.shadow.flatMap(([x, y]) => [[x, y], [x + 1, y], [x, y + 1], [x + 1, y + 1]].map(([px, py]) => [px!, py!, SHADOW] as const));
  let sheetX = 0;
  const laid = [...rope.parts.map(({ pixels }) => pixels), spots].map((pixels) => {
    let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
    for (const [x, y] of pixels) { left = Math.min(left, x); top = Math.min(top, y); right = Math.max(right, x + 1); bottom = Math.max(bottom, y + 1); }
    // Whole world pixels, so that pieces that meet stay together at every size of the screen.
    left -= left & 1; top -= top & 1; right += right & 1; bottom += bottom & 1;
    const picture = pixels.length === 0 ? { left: 0, top: 0, width: 0, height: 0, sheetX } : { left, top, width: right - left, height: bottom - top, sheetX };
    // The gap keeps a neighbour from showing at the edge.
    sheetX += picture.width + 2;
    return { picture, pixels };
  });
  const sheet = document.createElement('canvas');
  sheet.width = Math.max(1, sheetX);
  sheet.height = Math.max(1, ...laid.map(({ picture }) => picture.height));
  const context = sheet.getContext('2d')!, image = context.createImageData(sheet.width, sheet.height), data = new Uint32Array(image.data.buffer);
  for (const { picture, pixels } of laid) for (const [x, y, colour] of pixels) data[(y - picture.top) * sheet.width + x - picture.left + picture.sheetX] = colour;
  context.putImageData(image, 0, 0);
  return { sheet, parts: rope.parts.map(({ line }, i) => ({ ...laid[i]!.picture, line })), shadow: laid.at(-1)!.picture };
}

/** Enough for every frame of a few dozen ropes. Someone who drags a new one about pushes the oldest out. */
const KEPT = 160;
const painted = new Map<string, RopePicture>();
export function ropePicture(tilesX: number, tilesY: number, frame: number | null): RopePicture {
  const name = `${tilesX},${tilesY},${frame}`, known = painted.get(name);
  if (known) {
    painted.delete(name);
    painted.set(name, known);
    return known;
  }
  const made = paint(ropeOf(tilesX, tilesY, frame));
  painted.set(name, made);
  if (painted.size > KEPT) painted.delete(painted.keys().next().value!);
  return made;
}
