/**
 * What a boat does to the sea (wiki: Roadmap/Oceans): foam round the hull, shade, a mirror picture, crests that run off from the bow, and a wake. All of it
 * lies flat on the water, so it is drawn with the ground, before anything that stands or floats. The wake lies where the boat has been, so it bends when
 * the boat turns. Nothing is read from the art: the shape comes from the outline of the hull at the water line.
 */
type Point = readonly [number, number];
type Colour = readonly [number, number, number];
/** Picture pixels for each pixel of the world. */
const DENSE = 2;
/** The world is seen from above at a slant: ways up and down look this much shorter. */
const SLANT = .8;
const HEADINGS = 16, FRAMES = 4, TURN_MS = 4_000;
const WHITE: Colour = [0xf4, 0xfb, 0xf5], THIN: Colour = [0xcd, 0xea, 0xe6], LIGHT: Colour = [0x4f, 0xab, 0xc9], DARK: Colour = [0x0d, 0x33, 0x5c];
/** The hull upside down, from the water line on: red below, planks, a green strake, planks. */
const MIRROR: readonly (readonly [rows: number, colour: Colour])[] = [[3, [0xb8, 0x3a, 0x3f]], [11, [0x84, 0x4a, 0x30]], [14, [0x3c, 0x94, 0x54]], [20, [0x9c, 0x60, 0x3c]]];

/** 0..1, the same for the same three numbers. */
function hash(x: number, y: number, seed: number): number {
  let h = Math.imul(x, 374_761_393) ^ Math.imul(y, 668_265_263) ^ Math.imul(seed, 1_274_126_177);
  h = Math.imul(h ^ (h >>> 13), 1_103_515_245);
  return ((h ^ (h >>> 16)) >>> 0) / 4_294_967_296;
}
/** Soft noise, 0..1. With `every` it comes again after so many cells along x. */
function noise(x: number, y: number, cell: number, seed: number, every = 0, high = cell): number {
  const u = x / cell, v = y / high, i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j, p = a * a * (3 - 2 * a), q = b * b * (3 - 2 * b);
  const from = every === 0 ? i : ((i % every) + every) % every, to = every === 0 ? i + 1 : (from + 1) % every;
  const top = hash(from, j, seed) * (1 - p) + hash(to, j, seed) * p, low = hash(from, j + 1, seed) * (1 - p) + hash(to, j + 1, seed) * p;
  return top * (1 - q) + low * q;
}

export interface Picture { readonly width: number; readonly height: number; readonly data: Uint8ClampedArray; /** The place it belongs to. */ readonly left: number; readonly top: number }
function sheet(left: number, top: number, right: number, bottom: number): Picture & { put(x: number, y: number, colour: Colour, strength: number): void } {
  const width = right - left, height = bottom - top, data = new Uint8ClampedArray(width * height * 4);
  return { width, height, data, left, top, put(x, y, colour, strength) {
    if (x < left || y < top || x >= right || y >= bottom || strength <= 0) return;
    const at = ((y - top) * width + x - left) * 4, under = data[at + 3]! / 255, all = strength + under * (1 - strength);
    for (let c = 0; c < 3; c += 1) data[at + c] = (colour[c]! * strength + data[at + c]! * under * (1 - strength)) / all;
    data[at + 3] = all * 255;
  } };
}
const angleOf = (picture: number, of = HEADINGS): number => picture / of * Math.PI * 2 - Math.PI / 2;

/** How far a place lies outside an outline, below zero inside. */
function outside(outline: readonly Point[], x: number, y: number): number {
  let within = false, least = Infinity;
  for (let i = 0, j = outline.length - 1; i < outline.length; j = i, i += 1) {
    const [ax, ay] = outline[j]!, [bx, by] = outline[i]!, ux = bx - ax, uy = by - ay;
    if (by > y !== ay > y && x < (ax - bx) * (y - by) / (ay - by) + bx) within = !within;
    const along = Math.max(0, Math.min(1, ((x - ax) * ux + (y - ay) * uy) / (ux * ux + uy * uy || 1)));
    const dx = x - ax - ux * along, dy = y - ay - uy * along;
    least = Math.min(least, dx * dx + dy * dy);
  }
  return within ? -Math.sqrt(least) : Math.sqrt(least);
}

export interface Hull {
  /** Corners at the water line in world pixels from the turning point, for each of the sixteen headings. */ readonly footprints: readonly (readonly Point[])[];
  /** World pixels a second at full sail. */ readonly speed: number;
}
interface Shape { readonly outline: readonly Point[]; readonly long: number; readonly half: number; readonly box: readonly [number, number, number, number]; readonly way: Float32Array }
const MARGIN = 26, SHADE = 44, MAST = 190;
/** The outline of the ships lies a little below the lowest planks that are drawn. */
const RAISE = 4;
const shapes = new WeakMap<readonly Point[], Shape>();
function shapeOf(footprint: readonly Point[], heading: number): Shape {
  let shape = shapes.get(footprint);
  if (shape === undefined) {
    const outline = footprint.map(([x, y]) => [x * DENSE, y * DENSE - RAISE] as const), angle = angleOf(heading), ca = Math.cos(angle), sa = Math.sin(angle), xs = outline.map(([x]) => x), ys = outline.map(([, y]) => y);
    const box = [Math.floor(Math.min(...xs)) - MARGIN, Math.floor(Math.min(...ys)) - MARGIN, Math.ceil(Math.max(...xs)) + MARGIN + SHADE, Math.ceil(Math.max(...ys)) + MARGIN] as const;
    const width = box[2] - box[0], way = new Float32Array(width * (box[3] - box[1]));
    // Exact near the edge, where the foam is; elsewhere one value for four by four pixels will do.
    for (let y = 0; y < box[3] - box[1]; y += 4) for (let x = 0; x < width; x += 4) {
      const middle = outside(outline, x + box[0] + 2, y + box[1] + 2);
      for (let b = y; b < Math.min(y + 4, box[3] - box[1]); b += 1) for (let a = x; a < Math.min(x + 4, width); a += 1) way[b * width + a] = middle > 14 || middle < -18 ? middle : outside(outline, a + box[0], b + box[1]);
    }
    shape = { outline, box, way, long: Math.max(...outline.map(([x, y]) => x * ca + y * sa / SLANT)), half: Math.max(...outline.map(([x, y]) => Math.abs(y * ca / SLANT - x * sa))) };
    shapes.set(footprint, shape);
  }
  return shape;
}

/** The water right at a hull. `go`: 0 at rest to 1 at full speed. `sails` throw a longer shade. Exported for tests. */
export function hullPicture(footprint: readonly Point[], heading: number, sails: number, go: number, frame: number): Picture {
  const { box: [left, top, right, bottom], way, outline, long } = shapeOf(footprint, heading), a = angleOf(heading), ca = Math.cos(a), sa = Math.sin(a), turn = frame / FRAMES * Math.PI * 2;
  const to = sheet(left, top, right, bottom), width = right - left, far = (x: number, y: number): number => x < left || y < top || x >= right || y >= bottom ? 99 : way[(y - top) * width + x - left]!;
  const sway = (x: number, y: number): number => Math.round((noise(x * .5 + 900, y + 900, 6, 1021) - .5) * 7 + Math.sin(y * .9 + turn) * 1.2);
  // Light falls from the upper left, so the shade of the hull lies on the lower right, and that of the sails runs out beyond it.
  const mast = [long * .28 * ca, long * .28 * sa * SLANT] as const;
  for (let y = top; y < bottom; y += 1) for (let x = left; x < right; x += 1) {
    const e = far(x, y);
    // Under the hull, and further out than any shade reaches.
    if (e < -3 || (e > 20 && (sails === 0 || x < mast[0]))) continue;
    const at = x - sway(x, y) * .5, up = (at - mast[0] - 6) / .34, high = MAST * (.4 + sails * .3);
    const shaded = (sails > 0 && up > 0 && up < high && Math.abs(y - mast[1] - 9 + up * .16) < (1 - up / high) * (7 + 15 * Math.abs(sa)) + 1)
      || far(Math.round(at - 7), y - 8) < 0 || far(Math.round(at - 11), y - 6) < 0 || far(Math.round(at - 16), y - 3) < 0;
    if (shaded) to.put(x, y, DARK, .36);
  }
  // Mirror picture: from the lowest edge of the hull down, torn into level strips.
  for (let x = left; x < right; x += 1) {
    let edge = bottom;
    while (edge > top && far(x, edge - 1) > 0) edge -= 1;
    if (edge <= top) continue;
    for (let row = 1; row < 20; row += 1) {
      const y = edge + row, to_ = x + Math.round(sway(x * .1, y) * Math.min(1, row / 8));
      if (noise(to_ * .35 + 900, y * 2 + 900, 7, 1022 + (go < .05 ? 0 : frame * 7)) > .3 + row * .018 + go * .12) to.put(to_, y, MIRROR.find(([rows]) => row <= rows)![1], .4 - row * .013);
    }
  }
  for (let y = top; y < bottom; y += 1) for (let x = left; x < right; x += 1) {
    const e = far(x, y);
    if (go <= .05) { if (e > -.6 && e < .7 && noise(x + 900, y + 900, 13, 1030) > .4) to.put(x, y, THIN, .6); continue; }
    if (e < -13 || e > 9) continue;
    const u = x * ca + y * sa / SLANT, v = y * ca / SLANT - x * sa, run = u + frame * 9, bow = Math.max(0, Math.min(1, (u + long * .1) / long)) * go, wide = 1.2 + bow * 3.6 + noise(run, v + 300, 6, 1025) * 1.8 * (.4 + go);
    if (e < -2.6) { if (e < -3.4 || noise(run, v + 60, 8, 1026) > .5) to.put(x, y, LIGHT, .5 * (.3 + go)); }
    else if (e < wide) to.put(x, y, WHITE, .94);
    else if (e < wide + 1.6) to.put(x, y, THIN, .55);
  }
  return outline.length === 0 ? sheet(0, 0, 1, 1) : to;
}

/** The wake is a strip of `KINDS` pieces, one after the other without a seam, that begins anew after the last. */
const STAGES = 8, KINDS = 6, GAP = 10, PIECE = GAP * DENSE, STRIP = KINDS * PIECE, WAKE_HEADINGS = 32;
/** A piece of the wake, white and thick at first, then only lighter water. `stage` counts its age. Exported for tests. */
export function wakePiece(heading: number, half: number, kind: number, stage: number): Picture {
  const a = angleOf(heading, WAKE_HEADINGS), ca = Math.cos(a), sa = Math.sin(a), age = (stage + .5) / STAGES, near = 1 - age / .62, wide = half * (.62 + age * .4), reach = Math.ceil(wide + PIECE / 2) + 1, to = sheet(-reach, -reach, reach, reach);
  for (let y = -reach; y < reach; y += 1) for (let x = -reach; x < reach; x += 1) {
    const u = x * ca + y * sa / SLANT, v = y * ca / SLANT - x * sa, rim = Math.abs(v) / wide;
    if (rim >= 1 || Math.abs(u) > PIECE / 2 + .1) continue;
    const run = u + kind * PIECE, fine = noise(run, v + 700, STRIP / 8, 1023, 8, 7) * .75 + noise(run, v + 30, STRIP / 24, 1028, 24, 3) * .25;
    if (near > 0 && rim < .5 + near * .5 && fine < .3 + near * .3) to.put(x, y, WHITE, .55 + .4 * near);
    else if (noise(run, v + 500, STRIP / 3, 1024, 3, 9) * .7 + fine * .3 > .4 + age * .2 + rim * .12) to.put(x, y, LIGHT, .46 * (1 - age) + .06);
    else if (noise(run, v < 0 ? 40 : 90, STRIP / 4, 1027, 4) > .5 + Math.abs(rim - .86) * 2.4) to.put(x, y, THIN, .42 * (1 - age));
  }
  return to;
}
const FADES = 4, CREST = 22;
/** One short crest that runs off to a side of the bow. `fade` 0 is new. Exported for tests. */
export function bowCrest(heading: number, side: -1 | 1, fade: number): Picture {
  const q = 1 - (fade + .5) / FADES, a = angleOf(heading, WAKE_HEADINGS) + side * .8, da = Math.cos(a), db = Math.sin(a), long = 8 + (1 - q) * 8, thick = 1.6 + q * 3, to = sheet(-CREST, -CREST, CREST, CREST);
  for (let y = -CREST; y < CREST; y += 1) for (let x = -CREST; x < CREST; x += 1) {
    const r = (-db * x + da * y / SLANT) / long, z = da * x + db * y / SLANT + r * r * long * .3;
    if (Math.abs(r) > 1 || z > 1.6 || z < -thick * (1 - r * r)) continue;
    if (z > 0) to.put(x, y, DARK, .22 * q); else to.put(x, y, z > -1.4 && q > .45 && Math.abs(r) < .7 ? WHITE : THIN, .18 + .6 * q);
  }
  return to;
}

/** A place on the way of a boat, in world pixels. */
interface Step { readonly x: number; readonly y: number; readonly at: number; /** The whole way so far. */ readonly way: number; readonly go: number }
interface Track { steps: Step[]; seen: number; boat: BoatOnWater }
export interface BoatOnWater {
  readonly id: string;
  /** Turning point in world pixels. */ readonly x: number; readonly y: number;
  /** 0 to 15, clockwise from north. */ readonly heading: number;
  /** 0 furled to 2 full. */ readonly sails: number;
  readonly hull: Hull;
}
const LIFE_MS = 1_200, KEEP_MS = 3_500, STEP = 5, JUMP = 64;
/** A boat that makes no step for so long lies still. The slowest one that has a wake makes one in less. */
const REST_MS = 450;

/** How the boat has moved: its speed 0..1, and where it was some way back. Exported for tests. */
export class BoatTracks {
  readonly #tracks = new Map<string, Track>();
  get size(): number { return this.#tracks.size; }
  note(boat: BoatOnWater, now: number): void {
    const track = this.#tracks.get(boat.id), last = track?.steps.at(-1), moved = last === undefined ? 0 : Math.hypot(boat.x - last.x, (boat.y - last.y) / SLANT);
    // Boats that come into sight or are set down elsewhere leave no line across the sea.
    if (track === undefined || last === undefined || moved > JUMP || now - track.seen > 500) { this.#tracks.set(boat.id, { boat, seen: now, steps: [{ x: boat.x, y: boat.y, at: now, way: 0, go: 0 }] }); return; }
    track.boat = boat; track.seen = now;
    if (moved < STEP) return;
    const early = track.steps.find(({ at }) => now - at < 300) ?? last, time = Math.max(1, now - early.at);
    track.steps.push({ x: boat.x, y: boat.y, at: now, way: last.way + moved, go: Math.min(1, (last.way + moved - early.way) / time * 1_000 / boat.hull.speed) });
    while (track.steps.length > 2 && now - track.steps[1]!.at > KEEP_MS) track.steps.shift();
  }
  /** Tracks of boats that are gone stay until their wake has faded. */
  *all(now: number): IterableIterator<{ readonly boat: BoatOnWater; readonly here: boolean; readonly go: number; readonly steps: readonly Step[] }> {
    for (const [id, track] of this.#tracks) {
      if (now - track.seen > LIFE_MS) { this.#tracks.delete(id); continue; }
      const last = track.steps.at(-1)!;
      yield { boat: track.boat, here: now === track.seen, go: now - last.at > REST_MS ? 0 : last.go, steps: track.steps };
    }
  }
}
/** Where the boat was `back` world pixels of way ago, or null before the track begins. */
export function placeBack(steps: readonly Step[], way: number): (Step & { /** Of `WAKE_HEADINGS`. */ readonly heading: number }) | null {
  for (let at = steps.length - 1; at > 0; at -= 1) {
    const from = steps[at - 1]!, to = steps[at]!;
    if (way > to.way || way < from.way) continue;
    const part = (way - from.way) / (to.way - from.way || 1), angle = Math.atan2((to.y - from.y) / SLANT, to.x - from.x), heading = ((Math.round((angle + Math.PI / 2) / (Math.PI * 2) * WAKE_HEADINGS) % WAKE_HEADINGS) + WAKE_HEADINGS) % WAKE_HEADINGS;
    return { x: from.x + (to.x - from.x) * part, y: from.y + (to.y - from.y) * part, at: from.at + (to.at - from.at) * part, way, go: to.go, heading };
  }
  return null;
}

interface Made { readonly canvas: HTMLCanvasElement; readonly left: number; readonly top: number; readonly width: number; readonly height: number }
/** So many pictures of hulls and of pieces of wake stay in memory: about 130 KB and 10 KB each. */
const HULLS = 32, PIECES = 400;

export class ShipWater {
  readonly #tracks = new BoatTracks();
  readonly #pictures = new Map<string, Made | null>();
  readonly #hulls = new Map<string, Made | null>();
  readonly #shown = new Map<string, Made>();
  /** How many small pictures and how many hulls this frame may still make. */
  #few = 0;
  #large = 0;
  constructor(private readonly createCanvas: () => HTMLCanvasElement = () => document.createElement('canvas')) {}
  get bytes(): number { let sum = 0; for (const made of [...this.#pictures.values(), ...this.#hulls.values()]) if (made !== null) sum += made.width * made.height * 4; return sum; }

  /** Every boat in sight, once a frame. */
  note(boat: BoatOnWater, now: number): void { this.#tracks.note(boat, now); }

  /** With the ground, after the sea. `isWater` keeps it off quays and shores. `still`: for people who want less movement. Returns the number of pictures drawn. */
  draw(context: CanvasRenderingContext2D, cameraX: number, cameraY: number, scale: number, viewportWidth: number, viewportHeight: number, now: number, isWater: (tileX: number, tileY: number) => boolean, still = false): number {
    // New pictures come one or two a frame; until then the last one of this boat stands in.
    this.#few = 6; this.#large = 1;
    const turn = still ? 0 : now / TURN_MS, smooth = context.imageSmoothingEnabled;
    let drawn = 0;
    context.imageSmoothingEnabled = scale < DENSE;
    const lay = (made: Made | undefined, x: number, y: number): void => {
      if (made === undefined) return;
      const left = Math.round((x + made.left / DENSE) * scale) - Math.round(cameraX * scale), top = Math.round((y + made.top / DENSE) * scale) - Math.round(cameraY * scale), size = scale / DENSE;
      if (left >= viewportWidth * scale || top >= viewportHeight * scale || left + made.width * size <= 0 || top + made.height * size <= 0) return;
      // Beside a quay or a shore only the tiles of water take their part.
      const worldX = (left + Math.round(cameraX * scale)) / scale, worldY = (top + Math.round(cameraY * scale)) / scale, tiles: [number, number][] = [];
      let dry = false;
      for (let tileY = Math.floor(worldY / 16); tileY * 16 < worldY + made.height / DENSE; tileY += 1) for (let tileX = Math.floor(worldX / 16); tileX * 16 < worldX + made.width / DENSE; tileX += 1) if (isWater(tileX, tileY)) tiles.push([tileX, tileY]); else dry = true;
      if (!dry) { context.drawImage(made.canvas, 0, 0, made.width, made.height, left, top, made.width * size, made.height * size); drawn += 1; return; }
      for (const [tileX, tileY] of tiles) {
        const fromX = Math.max(0, (tileX * 16 - worldX) * DENSE), fromY = Math.max(0, (tileY * 16 - worldY) * DENSE), wide = Math.min(made.width, ((tileX + 1) * 16 - worldX) * DENSE) - fromX, high = Math.min(made.height, ((tileY + 1) * 16 - worldY) * DENSE) - fromY;
        context.drawImage(made.canvas, fromX, fromY, wide, high, left + fromX * size, top + fromY * size, wide * size, high * size); drawn += 1;
      }
    };
    for (const { boat, here, go, steps } of this.#tracks.all(now)) {
      const { x, y, heading, sails, hull } = boat, known = shapes.has(hull.footprints[heading]!), { long, half } = shapeOf(hull.footprints[heading]!, heading), thick = Math.round(half), last = steps.at(-1)!, ahead = Math.hypot(x - last.x, (y - last.y) / SLANT), way = last.way + ahead;
      if (!known) this.#large = 0;
      // A boat at rest does not reach the end of its way again and again: its wake grows old from where it stopped.
      const line = [...steps, { x, y, at: go === 0 ? last.at : now, way, go: last.go }], stern = long * .8 / DENSE;
      for (let piece = Math.floor((way - stern) / GAP); piece * GAP > steps[0]!.way; piece -= 1) {
        const place = placeBack(line, piece * GAP), passed = placeBack(line, Math.min(way, piece * GAP + stern));
        if (place === null || passed === null || place.go < .05) continue;
        // Its age counts from when the stern was there, not the turning point: a slow boat needs long for that way, and its wake would be old before it shows.
        const age = (now - passed.at) / (LIFE_MS * (.6 + .4 * place.go));
        if (age >= 1) break;
        const kind = piece % KINDS, stage = Math.floor(age * STAGES);
        lay(this.#small(`w${place.heading},${thick},${kind},${stage}`, () => wakePiece(place.heading, half, kind, stage)), place.x, place.y);
      }
      if (!here) continue;
      if (go > .05) for (let n = 0; n < 9; n += 1) {
        const back = long * .55 + (n + turn * 2 % 1) * 33 * (.6 + .4 * go), q = 1 - back / (330 * go + 30), out = half * .7 + back * .33;
        if (q <= 0) break;
        // Counted from the bow, which lies ahead of the turning point.
        const from = (back - long) / DENSE, place = from <= 0 ? { x: x - Math.cos(angleOf(heading)) * from, y: y - Math.sin(angleOf(heading)) * SLANT * from, heading: heading * 2 } : placeBack(line, way - from);
        if (place === null) break;
        const a = angleOf(place.heading, WAKE_HEADINGS), fade = Math.min(FADES - 1, Math.floor((1 - q) * FADES));
        for (const side of [-1, 1] as const) lay(this.#small(`b${place.heading},${side},${fade}`, () => bowCrest(place.heading, side, fade)), place.x - Math.sin(a) * side * out / DENSE, place.y + Math.cos(a) * side * out * SLANT / DENSE);
      }
      const speed = go <= .05 ? 0 : go < .6 ? .5 : 1, frame = still ? 0 : Math.floor(turn * (speed === 0 ? 1 : 4) % 1 * FRAMES);
      const picture = (of: number, at: number): Made | undefined => this.#hull(`${thick},${of},${sails},${speed},${at}`, () => hullPicture(hull.footprints[of]!, of, sails, speed, at));
      const made = picture(heading, frame) ?? this.#shown.get(boat.id);
      // The next moments, and the headings a turn goes through next, are made before they are needed.
      for (const ahead of [picture.bind(null, heading, (frame + 1) % FRAMES), picture.bind(null, (heading + 1) % HEADINGS, frame), picture.bind(null, (heading + 15) % HEADINGS, frame)]) if (this.#large > 0 && !still) ahead();
      if (made !== undefined) { this.#shown.set(boat.id, made); lay(made, x, y); }
    }
    context.imageSmoothingEnabled = smooth;
    if (this.#shown.size > this.#tracks.size + 8) this.#shown.clear();
    return drawn;
  }

  #make(picture: Picture): Made | null {
    const canvas = this.createCanvas(); canvas.width = picture.width; canvas.height = picture.height;
    const context = canvas.getContext('2d');
    if (context === null) return null;
    const image = context.createImageData(picture.width, picture.height);
    image.data.set(picture.data); context.putImageData(image, 0, 0);
    return { canvas, left: picture.left, top: picture.top, width: picture.width, height: picture.height };
  }
  #small(key: string, paint: () => Picture): Made | undefined {
    let made = this.#pictures.get(key);
    if (made === undefined) { if (this.#few <= 0) return undefined; this.#few -= 1; made = this.#make(paint()); if (this.#pictures.size >= PIECES) this.#pictures.delete(this.#pictures.keys().next().value!); } else this.#pictures.delete(key);
    this.#pictures.set(key, made);
    return made ?? undefined;
  }
  #hull(key: string, paint: () => Picture): Made | undefined {
    let made = this.#hulls.get(key);
    if (made === undefined) {
      if (this.#large <= 0) return undefined;
      this.#large -= 1; made = this.#make(paint());
      if (this.#hulls.size >= HULLS) this.#hulls.delete(this.#hulls.keys().next().value!);
    } else this.#hulls.delete(key);
    this.#hulls.set(key, made);
    return made ?? undefined;
  }
}
