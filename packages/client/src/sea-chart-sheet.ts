import { seaHash, seaNoise } from '@orchard/engine/sea-field';
import type { SeaKnown } from '@orchard/sim/sea-chart';

/**
 * The sheet of the Sea Chart (wiki Roadmap/Instruments): torn parchment, the sea in water colour where one has sailed, land with a drawn coast where one has
 * seen it, and the wind streams as light roads with arrows. What one does not know stays bare paper. Everything is counted in pixels of the sheet.
 */
export const NOT_SEEN = 0, WATER_SEEN = 1, LAND_SEEN = 2;
export interface ChartFrame {
  readonly width: number; readonly height: number;
  /** The tile at the upper left, and how many tiles a pixel is wide. */ readonly left: number; readonly top: number; readonly tiles: number;
}
export interface ChartKnown extends Pick<SeaKnown, 'water' | 'streams'> {
  /** What one remembers of a tile, by eye. */ readonly seen: (tileX: number, tileY: number) => number;
}
type Ink = readonly [number, number, number];
const ink = (hex: string): Ink => [parseInt(hex.slice(0, 2), 16), parseInt(hex.slice(2, 4), 16), parseInt(hex.slice(4), 16)];
const SEA = ink('9fc0b8'), DEEP = ink('8fb3b0'), WASH = ink('b7c6ae'), LAND = ink('dcb877'), HIGH = ink('cfa765'), LINE = ink('5a3a34'), PAPER = ink('f0d9a8'), SPOT = ink('ead09c'), EDGE = ink('d9b67c'), TORN = ink('a87a4c');
const COAST = ink('5d8f92'), SHALLOW = ink('7ea8a6'), ROAD = ink('f7efd2'), ROAD_EDGE = ink('2f5f78'), FOLD = ink('e3c890'), RAY = ink('dfc085');
/** The rim of the paper round the drawing, with the checked frame in it. */
export const CHART_RIM = 16;
const FRAME = 3, CHECK = 24, ROSE = 24;
/** Thin lines run from the rose over the bare paper, sixteen of them, as on old charts. */
const RAYS = Array.from({ length: 8 }, (_, at) => [Math.cos(at * Math.PI / 8), Math.sin(at * Math.PI / 8)] as const);

export const chartPlace = ({ left, top, tiles }: ChartFrame, tileX: number, tileY: number): readonly [number, number] => [(tileX - left) / tiles, (tileY - top) / tiles];

/** The part of the world a sheet shows: all that one knows, with some room round it. */
export function chartFrame(width: number, height: number, known: Pick<SeaKnown, 'bounds' | 'streams'>, me: { readonly x: number; readonly y: number } | null, close: { readonly x: number; readonly y: number } | null): ChartFrame {
  const room = { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity }, add = (x: number, y: number): void => {
    room.left = Math.min(room.left, x); room.right = Math.max(room.right, x); room.top = Math.min(room.top, y); room.bottom = Math.max(room.bottom, y);
  };
  if (known.bounds !== null) { add(known.bounds.left, known.bounds.top); add(known.bounds.right, known.bounds.bottom); }
  for (const { line } of known.streams) for (const [x, y] of line) add(x, y);
  if (me !== null) add(me.x, me.y);
  if (room.left === Infinity) add(0, 0);
  const inWidth = width - CHART_RIM * 2, inHeight = height - CHART_RIM * 2, all = Math.max(.25, (room.right - room.left + 90) / inWidth, (room.bottom - room.top + 90) / inHeight, 280 / Math.min(inWidth, inHeight));
  const tiles = close === null ? all : Math.max(.2, all / 3), middle = close ?? { x: (room.left + room.right) / 2, y: (room.top + room.bottom) / 2 };
  return { width, height, tiles, left: middle.x - width / 2 * tiles, top: middle.y - height / 2 * tiles };
}

/** A smooth line through the corners of a stream, in pixels of the sheet, about one a pixel. */
function smooth(line: readonly (readonly [number, number])[], frame: ChartFrame): readonly (readonly [number, number])[] {
  const at = (index: number): readonly [number, number] => line[Math.max(0, Math.min(line.length - 1, index))]!, points: [number, number][] = [];
  for (let leg = 0; leg < line.length - 1; leg += 1) {
    const [a, b, c, d] = [at(leg - 1), at(leg), at(leg + 1), at(leg + 2)], steps = Math.max(4, Math.ceil(Math.hypot(c[0] - b[0], c[1] - b[1]) / frame.tiles));
    for (let step = 0; step < steps; step += 1) {
      const t = step / steps, on = (way: 0 | 1): number => .5 * (2 * b[way] + (c[way] - a[way]) * t + (2 * a[way] - 5 * b[way] + 4 * c[way] - d[way]) * t * t + (3 * b[way] - a[way] - 3 * c[way] + d[way]) * t ** 3);
      points.push([...chartPlace(frame, on(0), on(1))]);
    }
  }
  points.push([...chartPlace(frame, ...at(line.length - 1))]);
  return points;
}

export function paintSeaChart(frame: ChartFrame, known: ChartKnown, data = new Uint8ClampedArray(frame.width * frame.height * 4)): Uint8ClampedArray {
  const { width: w, height: h } = frame, open = (x: number, y: number): boolean => x >= CHART_RIM && y >= CHART_RIM && x < w - CHART_RIM && y < h - CHART_RIM;
  const put = (x: number, y: number, [r, g, b]: Ink): void => { const at = (y * w + x) * 4; data[at] = r; data[at + 1] = g; data[at + 2] = b; data[at + 3] = 255; };
  data.fill(0);
  // What lies under each pixel. The edge of the water one has sailed runs out like a wash, not in the squares it is remembered in.
  const under = new Uint8Array(w * h), side = Math.ceil(w / 4) + 2, wash = new Uint8Array(side * (Math.ceil(h / 4) + 2));
  for (let y = 0; y * 4 < h + 4; y += 1) for (let x = 0; x < side; x += 1) {
    let sailed = 0;
    for (const [right, down] of [[0, 0], [-6, 0], [6, 0], [0, -6], [0, 6], [-4, -4], [4, -4], [-4, 4], [4, 4]] as const) if (known.water(Math.floor(frame.left + x * 4 * frame.tiles + right), Math.floor(frame.top + y * 4 * frame.tiles + down))) sailed += 1;
    wash[y * side + x] = sailed;
  }
  for (let y = CHART_RIM; y < h - CHART_RIM; y += 1) for (let x = CHART_RIM; x < w - CHART_RIM; x += 1) {
    const seen = known.seen(Math.floor(frame.left + (x + .5) * frame.tiles), Math.floor(frame.top + (y + .5) * frame.tiles));
    if (seen === LAND_SEEN) { under[y * w + x] = seen; continue; }
    // The far edge of what one saw is drawn by hand, not with a ruler.
    if (seen === WATER_SEEN && known.seen(Math.floor(frame.left + (x + seaNoise(x, y, 19, 31) * 26 - 13) * frame.tiles), Math.floor(frame.top + (y + seaNoise(x, y, 19, 32) * 26 - 13) * frame.tiles)) !== NOT_SEEN) { under[y * w + x] = seen; continue; }
    const at = (y >> 2) * side + (x >> 2), a = (x & 3) / 4, b = (y & 3) / 4, sailed = (wash[at]! * (1 - a) + wash[at + 1]! * a) * (1 - b) + (wash[at + side]! * (1 - a) + wash[at + side + 1]! * a) * b;
    if (sailed > 2 + seaNoise(x, y, 11, 21) * 5) under[y * w + x] = WATER_SEEN;
  }
  // How far a pixel of water is from land, and from bare paper.
  const near = (from: (value: number) => boolean): Uint8Array => {
    const away = new Uint8Array(w * h).fill(99), queue: number[] = [];
    for (let at = 0; at < away.length; at += 1) if (from(under[at]!)) { away[at] = 0; queue.push(at); }
    for (let next = 0; next < queue.length; next += 1) {
      const at = queue[next]!, x = at % w, far = away[at]! + 1;
      if (far > 8) continue;
      for (const beside of [x > 0 ? at - 1 : -1, x < w - 1 ? at + 1 : -1, at - w, at + w]) if (beside >= 0 && beside < away.length && away[beside]! > far) { away[beside] = far; queue.push(beside); }
    }
    return away;
  };
  const [roseX, roseY] = [w - CHART_RIM - 36, h - CHART_RIM - 38];
  const ray = (x: number, y: number): boolean => Math.hypot(x - roseX, y - roseY) > 30 && RAYS.some(([right, down]) => Math.abs((x - roseX) * down - (y - roseY) * right) < .5);
  const land = near(value => value === LAND_SEEN), bare = near(value => value === NOT_SEEN);
  for (let y = 0; y < h; y += 1) for (let x = 0; x < w; x += 1) {
    const rim = Math.min(x, y, w - 1 - x, h - 1 - y), torn = rim > 24 ? rim : rim - (seaNoise(x, y, 9, 5) > .62 ? 2 : 0) - (seaNoise(x, y, 23, 6) > .7 ? 2 : 0);
    if (torn < 0) continue;
    const at = y * w + x, value = under[at]!;
    const paper = Math.abs(x - Math.round(w / 3)) < 1 || Math.abs(x - Math.round(w * 2 / 3)) < 1 || Math.abs(y - Math.round(h / 2)) < 1 ? FOLD : seaNoise(x, y, 34, 7) > .7 ? SPOT : PAPER;
    if (open(x, y)) {
      // Drawn on squares of the world, so that the patches stay where they are when one looks closer.
      const tileX = frame.left + x * frame.tiles, tileY = frame.top + y * frame.tiles;
      put(x, y, value === LAND_SEEN ? land[at + 1]! + land[at - 1]! + land[at + w]! + land[at - w]! > 0 && [at + 1, at - 1, at + w, at - w].some(beside => under[beside] === WATER_SEEN) ? LINE : seaNoise(tileX, tileY, 11, 8) > .62 ? HIGH : LAND
        : value === NOT_SEEN ? ray(x, y) ? RAY : seaHash(x, y, 3) > .994 ? SPOT : paper
          : land[at] === 3 ? COAST : land[at] === 7 ? SHALLOW : bare[at] === 1 ? COAST : bare[at]! < 6 && seaNoise(x, y, 7, 14) > bare[at]! / 7 ? WASH : seaNoise(tileX, tileY, 34, 9) > .64 ? DEEP : SEA);
      continue;
    }
    const inner = x >= CHART_RIM - FRAME && x < w - CHART_RIM + FRAME && y >= CHART_RIM - FRAME && y < h - CHART_RIM + FRAME;
    const line = inner && (x === CHART_RIM - FRAME || x === w - CHART_RIM + FRAME - 1 || y === CHART_RIM - FRAME || y === h - CHART_RIM + FRAME - 1);
    const check = inner && Math.floor((x < CHART_RIM || x >= w - CHART_RIM ? y : x) / CHECK) % 2 === 1;
    put(x, y, line || check || torn < 1 ? LINE : torn < 3 ? TORN : torn < 6 && (x > w / 2 || y > h / 2) ? EDGE : paper);
  }
  // The streams: a light band with a dark edge, and arrows along it the way the wind blows.
  const roads = known.streams.map(({ line }) => smooth(line, frame)), dot = (points: typeof roads[number], reach: number, colour: Ink): void => {
    for (const [px, py] of points) for (let down = -5; down <= 5; down += 1) for (let right = -5; right <= 5; right += 1) {
      const x = Math.round(px + right), y = Math.round(py + down);
      if (Math.hypot(right, down) < reach && open(x, y) && under[y * w + x] !== LAND_SEEN) put(x, y, colour);
    }
  };
  for (const road of roads) dot(road, 4.2, ROAD_EDGE);
  for (const road of roads) dot(road, 3.2, ROAD);
  for (const road of roads) {
    let run = 14;
    for (let at = 1; at < road.length; at += 1) {
      const end = at === road.length - 4, [x, y] = road[at]!;
      run += Math.hypot(x - road[at - 1]![0], y - road[at - 1]![1]);
      if (at > road.length - 4) break;
      if (!end && (run < 26 || at > road.length - 14)) continue;
      run = 0;
      const [toX, toY] = road[Math.min(at + 3, road.length - 1)]!, long = Math.hypot(toX - x, toY - y) || 1, wayX = (toX - x) / long, wayY = (toY - y) / long;
      for (let down = -8; down <= 8; down += 1) for (let right = -8; right <= 8; right += 1) {
        const along = right * wayX + down * wayY, off = Math.abs(down * wayX - right * wayY), px = Math.round(x + right), py = Math.round(y + down);
        if (open(px, py) && (end ? along > -3 && off < 7 - (along + 3) * .8 : along > -2 && along < 3.4 && Math.abs(off - (2.6 - along) * .8) < .85 && off < 3.4)) put(px, py, ROAD_EDGE);
      }
    }
  }
  for (let down = -ROSE; down <= ROSE; down += 1) for (let right = -ROSE; right <= ROSE; right += 1) {
    const a = Math.abs(right), b = Math.abs(down), most = Math.max(a, b), least = Math.min(a, b), long = Math.hypot(right, down);
    if (!open(roseX + right, roseY + down)) continue;
    if (least * 5 + most < ROSE - 1) put(roseX + right, roseY + down, (right > 0) === (down > 0) ? LINE : ROAD);
    else if (Math.abs(long - 14) < .6) put(roseX + right, roseY + down, LINE);
  }
  return data;
}

/** Where the name of a stream stands: beside its middle, on the side that has more room. */
export function streamNamePlace({ line }: { readonly line: readonly (readonly [number, number])[] }, frame: ChartFrame): readonly [number, number] {
  const points = smooth(line, frame), [x, y] = points[Math.floor(points.length / 2)]!, [aheadX, aheadY] = points[Math.min(points.length - 1, Math.floor(points.length / 2) + 4)]!;
  const upright = Math.abs(aheadY - y) > Math.abs(aheadX - x);
  return upright ? [x + (x > frame.width / 2 ? -14 : 14), y] : [x, y + (y > frame.height / 2 ? -16 : 16)];
}
