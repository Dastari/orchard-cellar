/**
 * Pictures of every object's collision area and walk-behind line.
 *
 *   npx tsx scripts/object-bounds-sheet.ts --map=<live-map.json> --out=<folder> [--group=map-props,...] [--only=<part of id>]
 *   ... --save=<file.json>      writes the boxes and lines, to compare with later
 *   ... --compare=<file.json>   draws only what differs from that file, old and new side by side
 *   npx tsx scripts/object-bounds-sheet.ts --assets=<name>,<name>,... --out=<folder> [--title=...] [--row=<cells in a row>] [--names=<label>,...]
 *                              the check picture of a set (wiki: Art/Art Bible/Where You Stand); needs no map
 *
 * One cell shows the object (red: blocked; yellow: the line at which an actor changes from behind to in front; cross:
 * anchor), then a player at the nearest reachable place north, south, west and east, then at the four corners. The check
 * picture shows players who walked as far as they can from every side, one deep behind, then the ground: red what the
 * footprint blocks, blue the free ground the picture covers, green free ground under an arch, white the back edge by its height. Whoever is covered shows
 * through a round hole, about as in the game.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Canvas, createCanvas, type SKRSContext2D } from '@napi-rs/canvas';
import { objectBounds, playerHitboxBounds, FIXED_UNITS_PER_PIXEL as U } from '@orchard/sim';
import { backEdges, coveredShare } from '../packages/tools/src/bounds/hiding.js';
import { SpritePixels, drawnFoot, type FramePixels } from '../packages/tools/src/bounds/pixels.js';
import { objectBoundsSubjects, type Box, type Picture, type Subject } from './object-bounds-subjects.js';

const option = (name: string) => process.argv.find(arg => arg.startsWith(`--${name}=`))?.slice(name.length + 3);
const out = resolve(option('out') ?? 'output/object-bounds'), zoom = Number(option('zoom') ?? 3), width = Number(option('width') ?? 1800), maxHeight = Number(option('height') ?? 1500);
const map = option('map'), assets = option('assets')?.split(','), names = option('names')?.split(','), perRow = Number(option('row') ?? Infinity);
if (map === undefined && assets === undefined) throw new Error('--map=<live-map.json> or --assets=<name>,... is needed');
mkdirSync(out, { recursive: true });
type Shape = Pick<Subject, 'boxes' | 'depth'>;
const sprites = new SpritePixels(), canvases = new Map<string, { canvas: Canvas; frame: FramePixels } | null>();
function sprite(ref: Pick<Picture, 'asset' | 'animation' | 'frame'>) {
  const key = `${ref.asset}/${ref.animation}/${ref.frame}`;
  let entry = canvases.get(key);
  if (entry === undefined) {
    const frame = sprites.frame(ref);
    if (frame === null) entry = null;
    else {
      const canvas = createCanvas(frame.width, frame.height), context = canvas.getContext('2d'), image = context.createImageData(frame.width, frame.height);
      image.data.set(frame.rgba); context.putImageData(image, 0, 0);
      entry = { canvas, frame };
    }
    canvases.set(key, entry);
  }
  return entry;
}
/** The free ground a drawing covers: its outline, laid flat. */
function shadowed(frame: FramePixels): Canvas {
  const canvas = createCanvas(frame.width, frame.height), context = canvas.getContext('2d'), image = context.createImageData(frame.width, frame.height);
  for (let at = 0; at < frame.rgba.length; at += 4) if (frame.rgba[at + 3]! >= 200) image.data.set([60, 130, 255, 190], at);
  context.putImageData(image, 0, 0);
  return canvas;
}
function drawPicture(context: SKRSContext2D, p: Picture, x: number, y: number, look: { readonly ground?: boolean; readonly holes?: readonly (readonly [number, number])[] } = {}) {
  const entry = sprite(p);
  if (!entry) return;
  const { frame } = entry, s = zoom * p.scale, canvas = look.ground === true ? shadowed(frame) : entry.canvas;
  context.save(); context.translate(x + p.x * zoom, y + p.y * zoom); context.rotate((p.turns ?? 0) * Math.PI / 2); context.scale(p.flipX ? -1 : 1, 1);
  const put = (): void => context.drawImage(canvas, -frame.anchor[0] * s, -frame.anchor[1] * s, frame.width / frame.density * s, frame.height / frame.density * s);
  const holes = (look.holes ?? []).filter(([hx, hy]) => coveredShare([frame], hx, hy) > 1 / 3);
  if (holes.length > 0) {
    const ring = () => { context.beginPath(); for (const [hx, hy] of holes) { context.moveTo((hx + 15) * s, (hy - 17) * s); context.arc(hx * s, (hy - 17) * s, 15 * s, 0, Math.PI * 2); } };
    context.save(); ring(); context.clip(); context.globalAlpha = 0.25; put(); context.restore();
    ring(); context.rect(-4000, -4000, 8000, 8000); context.clip('evenodd');
  }
  put();
  context.restore();
}
// The player's own rig: its shoes end seven pixels above the anchor, so another figure would not show the true contact.
const PLAYER: readonly Picture[] = ['base', 'pants_farmer_blue', 'shirt_farmer_red', 'shoes_black', 'hair_2_black', 'hands'].map(part => (
  { asset: `player_cf_${part}`, animation: 'idle_down', frame: 0, x: 0, y: 0, scale: 1 }));
const hit = playerHitboxBounds({ x: 0, y: 0 }), HIT: Box = [hit.left / U, hit.top / U, (hit.right + 1) / U, (hit.bottom + 1) / U];
const touches = (boxes: readonly Box[], x: number, y: number) => boxes.some(([l, t, r, b]) => x + HIT[0] < r && x + HIT[2] > l && y + HIT[1] < b && y + HIT[3] > t);
/** Walks from outside towards the object and stops at the last free step. */
function standing(boxes: readonly Box[], reach: Box, dx: number, dy: number): readonly [number, number] {
  const cx = Math.round((reach[0] + reach[2]) / 2), cy = Math.round((reach[1] + reach[3]) / 2);
  const target = [dx === 0 ? cx : dx < 0 ? reach[0] : reach[2], (dy === 0 ? cy : dy < 0 ? reach[1] : reach[3]) + 9] as const;
  for (let step = 64; step > 0; step -= 1) if (touches(boxes, target[0] + dx * (step - 1), target[1] + dy * (step - 1))) return [target[0] + dx * step, target[1] + dy * step];
  return target;
}
/** Half as far behind as the picture reaches: hidden, on free ground. */
function deep(subject: Subject, shape: Shape): readonly [number, number] {
  const near = standing(shape.boxes, shape.boxes[0] ?? [-6, -8, 6, 0], 0, -1), picture = subject.pictures.at(-1)!, frame = sprite(picture)?.frame, top = (frame && drawnFoot(frame)?.body.top) ?? 0;
  return [near[0], Math.min(near[1], Math.round((near[1] + top + 24) / 2))];
}
function extent(subject: Subject, shapes: readonly Shape[]): Box {
  const box = [-10, -20, 10, 4];
  for (const p of subject.pictures) {
    const entry = sprite(p); if (!entry) continue;
    const { frame } = entry, w = frame.width / frame.density * p.scale, h = frame.height / frame.density * p.scale, l = p.x - frame.anchor[0] * p.scale, t = p.y - frame.anchor[1] * p.scale;
    box[0] = Math.min(box[0]!, l); box[1] = Math.min(box[1]!, t); box[2] = Math.max(box[2]!, l + w); box[3] = Math.max(box[3]!, t + h);
  }
  for (const { boxes } of shapes) for (const [l, t, r, b] of boxes) { box[0] = Math.min(box[0]!, l); box[1] = Math.min(box[1]!, t); box[2] = Math.max(box[2]!, r); box[3] = Math.max(box[3]!, b); }
  return [box[0]! - 14, Math.min(box[1]! - 4, -44), box[2]! + 14, box[3]! + 16];
}
function panel(context: SKRSContext2D, subject: Subject, shape: Shape, x: number, y: number, places: readonly (readonly [number, number])[] | null) {
  const depth = shape.depth, foot: Box = shape.boxes.length === 0 ? [-6, -8, 6, 0] : [Math.min(...shape.boxes.map(b => b[0])), Math.min(...shape.boxes.map(b => b[1])), Math.max(...shape.boxes.map(b => b[2])), Math.max(...shape.boxes.map(b => b[3]))];
  const actors = (places ?? []).map(([dx, dy]) => (dx === 0 && dy === 0 ? deep(subject, shape) : standing(shape.boxes, foot, dx, dy))).sort((a, b) => a[1] - b[1]);
  const actor = ([ax, ay]: readonly [number, number]) => { for (const part of PLAYER) drawPicture(context, part, x + ax * zoom, y + ay * zoom); };
  // Equal lines: an object's name sorts before `player:`, so the player is drawn over it.
  for (const a of actors) if (depth !== null && a[1] < depth) actor(a);
  for (const p of subject.pictures) {
    drawPicture(context, p, x, y, places === null ? { ground: assets !== undefined } : { holes: actors.filter(a => depth !== null && a[1] < depth).map(([ax, ay]) => [ax - p.x, ay - p.y] as const) });
  }
  for (const a of actors) if (depth === null || a[1] >= depth) actor(a);
  if (places !== null) return;
  // The way under an arch: the ground between its posts.
  context.fillStyle = 'rgba(40,220,90,0.8)';
  for (const [l, , r] of assets === undefined ? [] : objectBounds(subject.pictures.at(-1)!.asset)?.under ?? []) context.fillRect(x + l * zoom, y + foot[1] * zoom, (r - l) * zoom, (foot[3] - foot[1]) * zoom);
  context.fillStyle = 'rgba(255,0,0,0.45)'; context.strokeStyle = '#ff2020'; context.lineWidth = 1;
  for (const [l, t, r, b] of shape.boxes) { context.fillRect(x + l * zoom, y + t * zoom, (r - l) * zoom, (b - t) * zoom); context.strokeRect(x + l * zoom + 0.5, y + t * zoom + 0.5, (r - l) * zoom - 1, (b - t) * zoom - 1); }
  // White: where the back edge stands by the height of the thing.
  const subjectBounds = assets === undefined ? null : objectBounds(subject.pictures.at(-1)!.asset), drawing = subjectBounds && sprite(subject.pictures.at(-1)!)?.frame;
  context.fillStyle = '#ffffff';
  if (subjectBounds && drawing) for (const { real, from, to } of backEdges(subjectBounds, [drawing])) context.fillRect(x + from * zoom, y + real * zoom - 1, (to - from) * zoom, 2);
  if (depth !== null) { context.fillStyle = '#ffe14d'; context.fillRect(x - Math.max(12, foot[2] + 4) * zoom, y + depth * zoom, Math.max(12, foot[2] + 4) * 2 * zoom, 1); }
  context.fillStyle = '#39c6ff'; context.fillRect(x - 4, y, 9, 1); context.fillRect(x, y - 4, 1, 9);
}
const SIDES = [[0, -1], [0, 1], [-1, 0], [1, 0]] as const, CORNERS = [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const;
// The check picture of a set: as far as one can walk from every side, deep behind (0, 0), the ground.
const PANELS: readonly (readonly (readonly [number, number])[] | null)[] = assets === undefined ? [null, SIDES, CORNERS] : [SIDES, [[0, 0]], null];

const groups = option('group')?.split(','), only = option('only');
const listed = (assets ?? []).map((asset, index): Subject => {
  const bounds = objectBounds(asset);
  return { id: asset, group: option('title') ?? 'assets', label: names?.[index] ?? asset, pictures: [{ asset, animation: 'base', frame: 0, x: 0, y: 0, scale: 1 }], boxes: bounds?.feet ?? [], depth: bounds?.line ?? 0 };
});
const subjects = (assets === undefined ? objectBoundsSubjects(map!) : listed).filter(s => (groups === undefined || groups.includes(s.group)) && (only === undefined || new RegExp(only).test(s.id)));
const save = option('save');
if (save !== undefined) writeFileSync(save, `${JSON.stringify(Object.fromEntries(subjects.map(s => [s.id, { boxes: s.boxes, depth: s.depth }])), null, 0)}\n`);
const compare = option('compare') === undefined ? null : JSON.parse(readFileSync(option('compare')!, 'utf8')) as Readonly<Record<string, Shape>>;

interface Cell { readonly subject: Subject; readonly shapes: readonly (readonly [string, Shape])[]; readonly box: Box; readonly w: number; readonly h: number }
const byGroup = new Map<string, Cell[]>();
for (const subject of subjects) {
  const old = compare?.[subject.id];
  if (compare !== null && old !== undefined && JSON.stringify(old.boxes) === JSON.stringify(subject.boxes) && old.depth === subject.depth) continue;
  const shapes: [string, Shape][] = compare === null || old === undefined ? [['', subject]] : [['before', old], ['after', subject]];
  const box = extent(subject, shapes.map(([, s]) => s));
  const cell = { subject, shapes, box, w: Math.ceil((box[2] - box[0]) * PANELS.length * zoom) + 8, h: Math.ceil((box[3] - box[1]) * zoom) * shapes.length + 18 };
  byGroup.set(subject.group, [...(byGroup.get(subject.group) ?? []), cell]);
}
for (const [group, cells] of byGroup) {
  const pages: { cell: Cell; x: number; y: number }[][] = [[]];
  let x = 0, y = 0, row = 0;
  for (const [at, cell] of cells.entries()) {
    if (x > 0 && (x + cell.w > width || at % perRow === 0)) { x = 0; y += row + 6; row = 0; }
    if (y > 0 && y + cell.h > maxHeight) { pages.push([]); x = 0; y = 0; row = 0; }
    pages.at(-1)!.push({ cell, x, y }); x += cell.w + 6; row = Math.max(row, cell.h);
  }
  for (const [index, page] of pages.entries()) {
    const canvas = createCanvas(Math.max(...page.map(p => p.x + p.cell.w)), Math.max(...page.map(p => p.y + p.cell.h))), context = canvas.getContext('2d');
    context.fillStyle = '#2b2b33'; context.fillRect(0, 0, canvas.width, canvas.height); context.imageSmoothingEnabled = false;
    for (const { cell, x: cx, y: cy } of page) {
      const w = (cell.box[2] - cell.box[0]) * zoom, h = (cell.h - 18) / cell.shapes.length;
      for (const [shapeIndex, [name, shape]] of cell.shapes.entries()) for (const [panelIndex, places] of PANELS.entries()) {
        const px = cx + Math.round(panelIndex * w) + panelIndex * 2, py = cy + 18 + Math.round(shapeIndex * h);
        context.save(); context.beginPath(); context.rect(px, py, w, h - 2); context.clip();
        context.fillStyle = '#7f9a5c'; context.fillRect(px, py, w, h);
        if (cell.w > 200 && assets !== undefined) { context.fillStyle = '#e8f0d8'; context.font = '11px sans-serif'; context.fillText(['as far as one can walk', 'deep behind', 'the ground'][panelIndex]!, px + 4, py + 13); }
        panel(context, cell.subject, shape, px - cell.box[0] * zoom, py - cell.box[1] * zoom, places);
        if (name !== '' && panelIndex === 0) { context.fillStyle = '#ffffff'; context.font = '12px sans-serif'; context.fillText(name, px + 4, py + 13); }
        context.restore();
      }
      context.fillStyle = '#ffffff'; context.font = '14px sans-serif'; context.fillText(cell.subject.label, cx + 2, cy + 13);
    }
    const file = resolve(out, `${group}${pages.length > 1 ? `-${index + 1}` : ''}.png`);
    writeFileSync(file, canvas.toBuffer('image/png')); process.stdout.write(`${file}: ${page.map(({ cell }) => cell.subject.label).join(", ")}\n`);
  }
}
