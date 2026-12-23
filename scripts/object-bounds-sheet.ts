/**
 * Pictures of every object's collision area and walk-behind line.
 *
 *   npx tsx scripts/object-bounds-sheet.ts --map=<live-map.json> --out=<folder> [--group=map-props,...] [--only=<part of id>]
 *   ... --save=<file.json>      writes the boxes and lines, to compare with later
 *   ... --compare=<file.json>   draws only what differs from that file, old and new side by side
 *
 * One cell shows the object (red: collision area; blue: the part that covers an actor behind it; blue cross: anchor; yellow:
 * the line at which an actor changes from behind to in front), then a player at the nearest reachable place north, south, west and east, then at the four corners.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Canvas, createCanvas, type SKRSContext2D } from '@napi-rs/canvas';
import { playerHitboxBounds, FIXED_UNITS_PER_PIXEL as U } from '@orchard/sim';
import { SpritePixels, type FramePixels } from '../packages/tools/src/bounds/pixels.js';
import { objectBoundsSubjects, type Box, type Picture, type Subject } from './object-bounds-subjects.js';

const option = (name: string) => process.argv.find(arg => arg.startsWith(`--${name}=`))?.slice(name.length + 3);
const out = resolve(option('out') ?? 'output/object-bounds'), zoom = Number(option('zoom') ?? 3), width = Number(option('width') ?? 1800), maxHeight = Number(option('height') ?? 1500);
const map = option('map');
if (map === undefined) throw new Error('--map=<live-map.json> is needed');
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
function drawPicture(context: SKRSContext2D, p: Picture, x: number, y: number) {
  const entry = sprite(p);
  if (!entry) return;
  const { canvas, frame } = entry, s = zoom * p.scale;
  context.save(); context.translate(x + p.x * zoom, y + p.y * zoom); context.rotate((p.turns ?? 0) * Math.PI / 2); context.scale(p.flipX ? -1 : 1, 1);
  context.drawImage(canvas, -frame.anchor[0] * s, -frame.anchor[1] * s, frame.width / frame.density * s, frame.height / frame.density * s);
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
  const actors = (places ?? []).map(([dx, dy]) => standing(shape.boxes, foot, dx, dy)).sort((a, b) => a[1] - b[1]);
  const actor = ([ax, ay]: readonly [number, number]) => { for (const part of PLAYER) drawPicture(context, part, x + ax * zoom, y + ay * zoom); };
  // Equal lines: an object's name sorts before `player:`, so the player is drawn over it.
  for (const a of actors) if (depth !== null && a[1] < depth) actor(a);
  for (const p of subject.pictures) drawPicture(context, p, x, y);
  for (const a of actors) if (depth === null || a[1] >= depth) actor(a);
  if (places !== null) return;
  if (depth !== null) {
    const cover = createCanvas(context.canvas.width, Math.max(1, Math.ceil(y + depth * zoom))), tint = cover.getContext('2d');
    tint.imageSmoothingEnabled = false;
    for (const p of subject.pictures) drawPicture(tint, p, x, y);
    tint.globalCompositeOperation = 'source-in'; tint.fillStyle = 'rgba(40,90,255,0.45)'; tint.fillRect(0, 0, cover.width, cover.height);
    tint.globalCompositeOperation = 'source-over';
    for (const [l, t, r, b] of shape.boxes) tint.clearRect(x + l * zoom, y + t * zoom, (r - l) * zoom, (b - t) * zoom);
    context.drawImage(cover, 0, 0);
  }
  context.fillStyle = 'rgba(255,0,0,0.38)'; context.strokeStyle = '#ff2020'; context.lineWidth = 1;
  for (const [l, t, r, b] of shape.boxes) { context.fillRect(x + l * zoom, y + t * zoom, (r - l) * zoom, (b - t) * zoom); context.strokeRect(x + l * zoom + 0.5, y + t * zoom + 0.5, (r - l) * zoom - 1, (b - t) * zoom - 1); }
  if (depth !== null) { context.fillStyle = '#ffe14d'; context.fillRect(x - Math.max(12, foot[2] + 4) * zoom, y + depth * zoom, Math.max(12, foot[2] + 4) * 2 * zoom, 1); }
  context.fillStyle = '#39c6ff'; context.fillRect(x - 4, y, 9, 1); context.fillRect(x, y - 4, 1, 9);
}
const SIDES = [[0, -1], [0, 1], [-1, 0], [1, 0]] as const, CORNERS = [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const;

const groups = option('group')?.split(','), only = option('only');
const subjects = objectBoundsSubjects(map).filter(s => (groups === undefined || groups.includes(s.group)) && (only === undefined || new RegExp(only).test(s.id)));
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
  const cell = { subject, shapes, box, w: Math.ceil((box[2] - box[0]) * 3 * zoom) + 8, h: Math.ceil((box[3] - box[1]) * zoom) * shapes.length + 18 };
  byGroup.set(subject.group, [...(byGroup.get(subject.group) ?? []), cell]);
}
for (const [group, cells] of byGroup) {
  const pages: { cell: Cell; x: number; y: number }[][] = [[]];
  let x = 0, y = 0, row = 0;
  for (const cell of cells) {
    if (x > 0 && x + cell.w > width) { x = 0; y += row + 6; row = 0; }
    if (y > 0 && y + cell.h > maxHeight) { pages.push([]); x = 0; y = 0; row = 0; }
    pages.at(-1)!.push({ cell, x, y }); x += cell.w + 6; row = Math.max(row, cell.h);
  }
  for (const [index, page] of pages.entries()) {
    const canvas = createCanvas(Math.max(...page.map(p => p.x + p.cell.w)), Math.max(...page.map(p => p.y + p.cell.h))), context = canvas.getContext('2d');
    context.fillStyle = '#2b2b33'; context.fillRect(0, 0, canvas.width, canvas.height); context.imageSmoothingEnabled = false;
    for (const { cell, x: cx, y: cy } of page) {
      const w = (cell.box[2] - cell.box[0]) * zoom, h = (cell.h - 18) / cell.shapes.length;
      for (const [shapeIndex, [name, shape]] of cell.shapes.entries()) for (const [panelIndex, places] of [null, SIDES, CORNERS].entries()) {
        const px = cx + Math.round(panelIndex * w) + panelIndex * 2, py = cy + 18 + Math.round(shapeIndex * h);
        context.save(); context.beginPath(); context.rect(px, py, w, h - 2); context.clip();
        context.fillStyle = '#7f9a5c'; context.fillRect(px, py, w, h);
        panel(context, cell.subject, shape, px - cell.box[0] * zoom, py - cell.box[1] * zoom, places);
        if (name !== '' && panelIndex === 0) { context.fillStyle = '#ffffff'; context.font = '12px sans-serif'; context.fillText(name, px + 4, py + 13); }
        context.restore();
      }
      context.fillStyle = '#ffffff'; context.font = '12px sans-serif'; context.fillText(cell.subject.label, cx + 2, cy + 13);
    }
    const file = resolve(out, `${group}${pages.length > 1 ? `-${index + 1}` : ''}.png`);
    writeFileSync(file, canvas.toBuffer('image/png')); process.stdout.write(`${file}: ${page.map(({ cell }) => cell.subject.label).join(", ")}\n`);
  }
}
