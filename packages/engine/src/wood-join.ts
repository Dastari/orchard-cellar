import type { WorldDepthItem } from './renderer.js';
import { webglWorldBackend } from './webgl/hooks.js';
import { laidOnHills, queued, woodCover, type QueuedWood, type WoodRow } from './wood-pictures.js';
import { finished, WoodSheet } from './wood-sheet.js';
import { canvasDensity } from './world-detail.js';

/**
 * Painted forest in few pieces. A square of forest is some eighty pieces in twenty lines of trees, and on a Canvas without a graphics card every piece
 * costs as much as a tree. So lines with nobody between them are put together and kept. Round somebody who walks among the trees they come from blocks of
 * 2, 4, 8 ... lines, always the same ones: the painter then takes others with every step, but none has to be made again.
 */
interface Block { readonly row: WoodRow; readonly sheet: WoodSheet; readonly pixels: number; used: number }
/** Finished blocks, the ones used last at the end. */
const kept = new Map<string, Block>();
/** As many whole squares of 256 x 256 native pixels, a megabyte each at two pixels per pixel. A window of 1920 x 1080 shows twenty. */
const ROOM = 48 * 256 * 256;
/** So many pieces are put together in one frame, a millisecond or two. Until their turn comes, lines are drawn as they are. */
const PIECES = 160;
/** Lines that stayed together for so many frames get a block of their own. */
const STILL = 6;
/** Fewer pieces are not worth a block. */
const FEW = 3;
/** What an item without a picture of its own is taken to need: a rider, a large animal. */
const WIDE = 48, TALL = 96, LOW = 32;
/** Light and smoke of a thing reach a little beyond its picture. */
const EDGE = 16;
let frame = 0, pixels = 0, names = 0, turns = 0;

interface Box { readonly left: number; readonly top: number; readonly right: number; readonly bottom: number }
const boxOf = (rows: readonly WoodRow[]): Box => ({ left: Math.min(...rows.map(row => row.left)), top: Math.min(...rows.map(row => row.top)), right: Math.max(...rows.map(row => row.right)), bottom: Math.max(...rows.map(row => row.bottom)) });
const meet = (a: Box, b: Box): boolean => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;

/** The lines of trees of one square on one height, from back to front. */
interface Stand { readonly name: number; readonly lines: readonly WoodRow[]; readonly box: Box;
  /** Which lines belonged together in the last frame, and for how many frames. */ still: Map<string, number>; now: Map<string, number> }
const stands = new WeakMap<readonly WoodRow[], Map<number, Stand>>();
function standOf({ rows, row: { level } }: QueuedWood): Stand {
  let levels = stands.get(rows);
  if (levels === undefined) { levels = new Map(); stands.set(rows, levels); }
  let stand = levels.get(level);
  if (stand === undefined) { const lines = rows.filter(row => !row.shade && row.level === level); stand = { name: names, lines, box: boxOf(lines), still: new Map(), now: new Map() }; names += 1; levels.set(level, stand); }
  return stand;
}

/** Everything an item may draw; null when nobody can tell. */
function reachOf({ place, cover, footY }: WorldDepthItem): Box | null {
  if (place === undefined) return null;
  const own = cover?.();
  if (own === undefined) return { left: place.x - WIDE, right: place.x + WIDE, top: footY - TALL, bottom: footY + LOW };
  if ('opaque' in own) return own;
  const top = own.top - place.projection;
  return { left: own.left - EDGE, top: top - EDGE, right: own.left + own.frame.width * own.scale + EDGE, bottom: top + own.frame.height * own.scale + EDGE };
}

const linesAs = (lines: readonly WoodRow[], parts = lines.flatMap(line => line.parts)): WoodRow => ({ ...lines[0]!, ...boxOf(lines), parts, opaque: (x, y) => lines.some(line => line.opaque(x, y)) });

/** The finished block of lines `from` up to `to`. Null when there is none yet and no time or room for it, or when it is not worth it. */
function blockOf(stand: Stand, from: number, to: number, context: CanvasRenderingContext2D): WoodRow | null {
  const first = stand.lines[from]!, density = canvasDensity(first.parts[0]!.sheet.for(context)), name = `${stand.name}:${from}:${to}:${density}`, known = kept.get(name);
  if (known !== undefined) { kept.delete(name); kept.set(name, known); known.used = frame; return known.row; }
  if (turns <= 0) return null;
  const plain = linesAs(stand.lines.slice(from, to)), { left, top, right, bottom, parts } = plain, width = right - left, height = bottom - top;
  if (parts.length < FEW) return null;
  for (const [old, { used, sheet, pixels: size }] of kept) {
    if (pixels + width * height <= ROOM || used >= frame - 1) break;
    kept.delete(old); pixels -= size; sheet.discard();
  }
  if (pixels + width * height > ROOM) return null;
  turns -= parts.length;
  const image = finished(width * density, height * density, density, pen => {
    for (const { sheet, sourceX, sourceY, left: x, top: y, width: w, height: h } of parts) {
      pen.drawImage(sheet.for(context), sourceX * density, sourceY * density, w * density, h * density, (x - left) * density, (y - top) * density, w * density, h * density);
    }
  });
  if (image === null) return null;
  const sheet = new WoodSheet(image, width * density, height * density, density), row: WoodRow = { ...plain, parts: [{ sheet, sourceX: 0, sourceY: 0, left, top, right, bottom, width, height }] };
  kept.set(name, { row, sheet, pixels: width * height, used: frame }); pixels += width * height;
  return row;
}

/** What to draw for lines `from` up to `end`, from back to front. */
function blocksOf(stand: Stand, from: number, end: number, context: CanvasRenderingContext2D): readonly WoodRow[] {
  const { lines } = stand, name = `${from}:${end}`, still = (stand.still.get(name) ?? 0) + 1, blocks: WoodRow[] = [];
  stand.now.set(name, still);
  // All of them together are one of the fixed blocks anyway.
  const own = still >= STILL || (from === 0 && end === lines.length) ? blockOf(stand, from, end, context) : null;
  if (own !== null) return [own];
  for (let at = from; at < end;) {
    let size = 1;
    while (at % (size * 2) === 0 && size < lines.length && Math.min(at + size * 2, lines.length) <= end) size *= 2;
    const to = Math.min(at + size, end);
    blocks.push(blockOf(stand, at, to, context) ?? linesAs(lines.slice(at, to)));
    at = to;
  }
  return blocks;
}

/** Lines with nobody between them. `at`: the place of the first one in the queue. */
interface Group { readonly wood: QueuedWood; readonly stand: Stand; readonly at: number; readonly first: number; last: number }

/** Takes a sorted painter queue and joins the lines of trees in it. The graphics card draws them one by one for next to nothing. */
export function joinWoodPictures(items: WorldDepthItem[]): void {
  const open = new Map<Stand, Group>(), latest = new Map<Stand, Group>(), groups: Group[] = [], next = new Map<Group, Group>();
  for (const [at, item] of items.entries()) {
    const wood = queued.get(item);
    if (wood === undefined) {
      if (open.size === 0) continue;
      const reach = laidOnHills.get(item) ?? reachOf(item);
      for (const stand of open.keys()) if (reach === null || meet(reach, stand.box)) open.delete(stand);
      continue;
    }
    if (groups.length === 0 && webglWorldBackend(wood.pen.view.context) !== undefined) return;
    const stand = standOf(wood), line = stand.lines.indexOf(wood.row), known = open.get(stand);
    // On a hill they go by their row on the map, so trees of two heights take turns where they cover each other.
    for (const other of open.keys()) if (other !== stand && meet(wood.row, other.box)) open.delete(other);
    if (known !== undefined) { known.last = line; continue; }
    const group: Group = { wood, stand, at, first: line, last: line }, before = latest.get(stand);
    if (before !== undefined) next.set(before, group);
    open.set(stand, group); latest.set(stand, group); groups.push(group);
  }
  if (groups.length === 0) return;
  frame += 1; turns = PIECES;
  const joined = new Map<number, WorldDepthItem[]>(), seen = new Set<Stand>();
  for (const group of groups) {
    const { wood: { pen }, stand, at } = group, { lines } = stand, context = pen.view.context;
    // Lines out of view belong to it as well, or other blocks would be taken with every step.
    const from = seen.has(stand) ? group.first : 0, end = next.get(group)?.first ?? lines.length;
    seen.add(stand);
    // At the place of its first line, so that rain keeps falling before the trees.
    joined.set(at, blocksOf(stand, from, end, context).map(row => { const cover = woodCover(row, pen); return { ...items[at]!, cover: () => cover, draw: () => { pen.draw(row); } }; }));
  }
  for (const stand of seen) { stand.still = stand.now; stand.now = new Map(); }
  const others = [...items]; items.length = 0;
  for (const [at, item] of others.entries()) {
    const blocks = joined.get(at);
    if (blocks !== undefined) items.push(...blocks); else if (!queued.has(item)) items.push(item);
  }
}
