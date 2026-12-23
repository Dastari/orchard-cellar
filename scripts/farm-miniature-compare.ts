/**
 * Review picture for the owner: one trial farm, shrunk three ways, on the island at World scale 2x, day and night.
 *   npx tsx scripts/farm-miniature-compare.ts --models=<families/minifarm folder> --out=<file.png>
 */
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createCanvas, type SKRSContext2D } from '@napi-rs/canvas';
import { bootstrapContentRegistry, connectedObjectCatalogue, connectedObjectResolvedFrame } from '@orchard/sim';
import { SpritePixels, type FramePixels } from '../packages/tools/src/bounds/pixels.js';
import { layMiniature, shrinkForMiniature, type MiniaturePicture, type MiniatureRole } from '../packages/engine/src/farm-miniature-pixels.js';
import { GATE_X, SAMPLE_FARMS, TENT } from './farm-miniature-samples.js';
import mapping from '../packages/assets/props/automation_mapping.json' with { type: 'json' };

const option = (name: string) => process.argv.find(arg => arg.startsWith(`--${name}=`))?.slice(name.length + 3);
const things = SAMPLE_FARMS[(option('farm') ?? 'rich') as keyof typeof SAMPLE_FARMS];
const pixels = new SpritePixels(), registry = bootstrapContentRegistry(), catalogue = connectedObjectCatalogue();
const shrunk = new Map<string, MiniaturePicture>();
interface Piece { readonly key: string; readonly frame: FramePixels; readonly ax: number; readonly ay: number; readonly role: MiniatureRole; readonly x: number; readonly y: number; readonly depth: number }
const TREES: Readonly<Record<string, string>> = { tree_oak: 'tree_cf_oak_mature', tree_spruce: 'tree_cf_spruce_mature', tree_birch: 'tree_cf_birch_mature', tree_palm: 'tree_cf_palm_mature' };
const BUILDINGS = new Set(['barn', 'coop', 'silo', 'greenhouse', 'shed']);
const fences = new Set(things.filter(t => /fence/.test(t.look)).map(t => `${t.x},${t.y}`));
for (let i = 0; i < 32; i += 1) { fences.add(`${i},0`); fences.add(`0,${i}`); fences.add(`31,${i}`); fences.add(`${i},31`); }
function fence(x: number, y: number): Piece {
  const mask = [[0, -1], [1, 0], [0, 1], [-1, 0]].reduce((m, [dx, dy], bit) => m | (fences.has(`${x + dx!},${y + dy!}`) ? 1 << bit : 0), 0);
  const definition = registry.objects.get('object:fence')!;
  const family = catalogue.families.find(f => f.kind === 'connect4' && 'members' in f && (f as { members: { definitionIds: string[]; tags: string[] } }).members.definitionIds.includes(definition.id));
  const resolved = family ? connectedObjectResolvedFrame(family.id as never, mask, catalogue) : null;
  return piece(resolved?.assetId ?? definition.components.sprite!.asset, 'base', resolved?.frame ?? mask, 'fence', x, y);
}
function piece(asset: string, animation: string, frame: number, role: MiniatureRole, x: number, y: number, anchor?: readonly number[]): Piece {
  const art = pixels.frame({ asset, animation, frame });
  if (art === null) throw new Error(`no art: ${asset}`);
  return { key: `${asset}/${animation}/${frame}`, frame: art, ax: anchor?.[0] ?? art.anchor[0], ay: anchor?.[1] ?? art.anchor[1] + 1, role, x, y, depth: role === 'flat' ? y - 100 : y };
}
const pieces: Piece[] = [];
for (const { look, x, y } of things) {
  const [kind, rest = ''] = look.split(':') as [string, string?], [name, state = ''] = (rest ?? '').split('/') as [string, string?];
  if (kind === 'soil') continue;
  if (kind === 'crop') pieces.push(piece(`crop_cf_${name}`, 'base', Number(state), 'crop', x, y));
  else if (kind === 'resource') pieces.push(piece(TREES[name] ?? `tree_cf_${name.slice(5)}_fruiting`, 'base', 0, 'tree', x, y));
  else if (kind === 'machine') { const art = (mapping as Record<string, Record<string, { asset: string; idle: string; rootCenter: number[] }>>)[name]![state!]!; pieces.push(piece(art.asset, art.idle, 0, /belt/.test(name) ? 'flat' : 'thing', x, y, [art.rootCenter[0]!, art.rootCenter[1]! + 8])); }
  else if (name === 'fence') pieces.push(fence(x, y));
  else { const sprite = registry.objects.get(`object:${name}`)!.components.sprite!; pieces.push(piece(sprite.asset, Object.values(sprite.animationByState ?? { d: 'base' })[0]!, 0, BUILDINGS.has(name) ? 'building' : name === 'fence_gate' ? 'fence' : 'thing', x, y)); }
}
pieces.push(piece('prop_cf_homestead_tent_large', 'base', 0, 'building', TENT.x, TENT.y - 1));
if (option('boundary') !== 'none') for (let i = 0; i < 32; i += 1) { if (i !== GATE_X) pieces.push(fence(i, 31)); pieces.push(fence(i, 0)); if (i > 0 && i < 31) pieces.push(fence(0, i), fence(31, i)); }
pieces.sort((a, b) => a.depth - b.depth || a.x - b.x);
const isPath = (x: number, y: number) => y >= 28 && x >= 15 && x <= 17, isSoil = new Set(things.filter(t => t.look === 'soil').map(t => `${t.x},${t.y}`));
const image = (frame: { width: number; height: number; rgba: Uint8Array | Uint8ClampedArray }) => { const c = createCanvas(frame.width, frame.height), k = c.getContext('2d'), d = k.createImageData(frame.width, frame.height); d.data.set(frame.rgba); k.putImageData(d, 0, 0); return c; };
const tile = (asset: string, index: number) => image(pixels.frame({ asset, animation: 'base', frame: index })!);
const HEAD = 12, SIZE = 96;

let whole: ReturnType<typeof createCanvas> | undefined;
/** The farm at the island's own detail, before anything is shrunk. */
function trueFarm() {
  if (whole !== undefined) return whole;
  const c = createCanvas(1024, 1024 + 128), k = c.getContext('2d'); k.imageSmoothingEnabled = false;
  const path = tile('tile_cf_path', 46), soil = tile('tile_cf_farmland', 46);
  for (let y = 0; y < 32; y += 1) for (let x = 0; x < 32; x += 1) { const art = isPath(x, y) ? path : isSoil.has(`${x},${y}`) ? soil : null; if (art) k.drawImage(art, x * 32, y * 32 + 128); }
  for (const p of pieces) { const s = 2 / p.frame.density; k.drawImage(image(p.frame), Math.round((p.x * 16 + 8 - p.ax) * 2), Math.round(((p.y + 1) * 16 - p.ay) * 2) + 128, p.frame.width * s, p.frame.height * s); }
  whole = c;
  return c;
}
function plain() {
  const c = createCanvas(SIZE, SIZE + HEAD), k = c.getContext('2d'); k.imageSmoothingEnabled = true; k.imageSmoothingQuality = 'high';
  k.drawImage(trueFarm(), 0, 0, 1024, 1152, 0, 0, SIZE, SIZE + HEAD); return c;
}
const PATH_COLOUR = [184, 121, 79], SOIL_COLOUR = [125, 74, 52];
function helped() {
  const rgba = new Uint8ClampedArray(SIZE * (SIZE + HEAD) * 4);
  const ground = (x: number, y: number, c: readonly number[]) => { const o = ((y + HEAD) * SIZE + x) * 4; rgba.set([...c, 255], o); };
  const mix = (c: readonly number[], f: number) => c.map(v => v * f);
  for (let y = 0; y < 32; y += 1) for (let x = 0; x < 32; x += 1) { const path = isPath(x, y), soil = isSoil.has(`${x},${y}`); if (!path && !soil) continue;
    for (let j = 0; j < 3; j += 1) for (let i = 0; i < 3; i += 1) {
      const rim = path ? (i === 0 && !isPath(x - 1, y)) || (j === 0 && !isPath(x, y - 1) && y > 28) : (i === 0 && !isSoil.has(`${x - 1},${y}`)) || (j === 0 && !isSoil.has(`${x},${y - 1}`));
      const low = !path && ((i === 2 && !isSoil.has(`${x + 1},${y}`)) || (j === 2 && !isSoil.has(`${x},${y + 1}`)));
      ground(x * 3 + i, y * 3 + j, mix(path ? PATH_COLOUR : SOIL_COLOUR, rim ? .62 : low ? .74 : path ? ((x * 7 + i * 3 + y * 5 + j) % 11 === 0 ? 1.12 : 1) : j === 0 ? 1.14 : j === 2 ? .82 : 1)); } }
  for (const p of pieces) {
    let small = shrunk.get(p.key);
    if (small === undefined) shrunk.set(p.key, small = shrinkForMiniature({ ...p.frame, anchorX: p.ax, anchorY: p.ay }, p.role, 3));
    layMiniature(rgba, SIZE, SIZE + HEAD, small, p.x * 3 + 1, (p.y + 1) * 3 + HEAD);
  }
  return image({ width: SIZE, height: SIZE + HEAD, rgba });
}
async function models() {
  const at = option('models'); if (at === undefined) return null;
  const { miniFarm } = await import(pathToFileURL(resolve(at, 'plot.mjs')).href) as { miniFarm: (grid: string[], o: object) => { image(): { width: number; height: number; data: Uint8ClampedArray } } };
  const grid = Array.from({ length: 16 }, () => Array<string>(16).fill('.')), set = (x: number, y: number, c: string) => { if (grid[y >> 1]?.[x >> 1] !== undefined) grid[y >> 1]![x >> 1] = c; };
  const CROP: Record<string, string> = { tomato: 'r', cabbage: 'g', wheat: 'w', pumpkin: 'o', carrot: 'o' }, TREE: Record<string, string> = { tree_oak: 't', tree_spruce: 'n', tree_birch: 'i', tree_apple: 'a', tree_pear: 'a', tree_peach: 'e', tree_cherry: 'b' };
  const BLOCK: Record<string, readonly [string, number, number]> = { barn: ['B', 4, 3], coop: ['C', 2, 2], silo: ['S', 2, 3], greenhouse: ['G', 3, 3], shed: ['D', 3, 2] };
  for (const { look, x, y } of things) { const [kind, rest = ''] = look.split(':') as [string, string?], [name, state] = rest!.split('/') as [string, string?];
    if (kind === 'crop') set(x, y, Number(state) < 2 ? '1' : Number(state) < 3 ? '2' : CROP[name] ?? 'g'); else if (kind === 'soil') { if (grid[y >> 1]![x >> 1] === '.') set(x, y, ':'); }
    else if (kind === 'resource') set(x, y, TREE[name] ?? 't'); else if (kind === 'machine') set(x, y, /belt/.test(name) ? '>' : 'M');
    else if (BLOCK[name]) { const [c, w, h] = BLOCK[name]!; for (let j = 0; j < h; j += 1) for (let i = 0; i < w; i += 1) set(Math.max(0, x - w + 1) + i * 2, y - j * 2, c); }
    else set(x, y, name === 'fence' ? 'f' : name === 'fence_gate' ? '+' : /torch/.test(name) ? 'l' : /chest/.test(name) ? 'x' : /hay/.test(name) ? '%' : /barrel/.test(name) ? 'q' : 'M'); }
  for (const x of [7, 8, 9]) for (const y of [2, 3]) grid[y]![x] = 'T'; for (const y of [14, 15]) grid[y]![8] = '=';
  const art = miniFarm(grid.map(r => r.join('')), { clear: true, edge: 'fence', seed: 3 }).image();
  return image({ width: art.width, height: art.height, rgba: art.data });
}
/** The island as the game shows it now: 32 picture pixels a tile. */
function scene(k: SKRSContext2D, w: number, h: number, farm: ReturnType<typeof createCanvas>, night: boolean) {
  k.imageSmoothingEnabled = false;
  const grass = tile('tile_cf_grass', 0), road = tile('tile_cf_path', 46), T = 32, cols = Math.ceil(w / T), rows = Math.ceil(h / T);
  for (let y = 0; y < rows; y += 1) for (let x = 0; x < cols; x += 1) k.drawImage(y === 7 ? road : grass, x * T, y * T);
  k.fillStyle = '#5d3a2b'; k.fillRect(0, 7 * T, w, 2); k.fillRect(0, 8 * T - 2, w, 2);
  const stand = (asset: string, animation: string, x: number, y: number) => { const f = pixels.frame({ asset, animation, frame: 0 }); if (f) k.drawImage(image(f), x * T + T / 2 - f.anchor[0] * 2, (y + 1) * T - (f.anchor[1] + 1) * 2, f.width * 2 / f.density, f.height * 2 / f.density); };
  stand('tree_cf_oak_mature', 'base', 1, 4); stand('tree_cf_spruce_mature', 'base', 9, 4);
  k.drawImage(farm, 3 * T, 7 * T - 32 - SIZE - (farm.height - SIZE));
  const lead = 3 * T + GATE_X * 3 - 3; k.fillStyle = '#b8794f'; k.fillRect(lead, 7 * T - 32, 9, 32); k.fillStyle = '#734a33'; k.fillRect(lead - 1, 7 * T - 32, 1, 32); k.fillRect(lead + 9, 7 * T - 32, 1, 32);
  for (const part of ['base', 'pants_farmer_blue', 'shirt_farmer_red', 'shoes_black', 'hair_2_black', 'hands']) stand(`player_cf_${part}`, 'idle_down', 7, 6);
  if (!night) return;
  k.save(); k.globalCompositeOperation = 'multiply'; k.fillStyle = '#2b3557'; k.fillRect(0, 0, w, h); k.restore();
  const glow = (x: number, y: number, r: number, a: number) => { const X = 3 * T + x * 3 + 1, Y = 7 * T - 32 - SIZE + (y + 1) * 3 - 3, g = k.createRadialGradient(X, Y, 0, X, Y, r); g.addColorStop(0, `rgba(255,190,90,${a})`); g.addColorStop(1, 'rgba(255,150,60,0)'); k.save(); k.globalCompositeOperation = 'lighter'; k.fillStyle = g; k.fillRect(X - r, Y - r, r * 2, r * 2); k.restore(); k.fillStyle = '#ffe08a'; k.fillRect(X, Y - 2, 2, 2); };
  glow(TENT.x, TENT.y - 1, 22, .55); for (const t of things) if (/torch|campfire/.test(t.look)) glow(t.x, t.y - 1, 16, .6); else if (/barn|coop|greenhouse|shed/.test(t.look)) glow(t.x, t.y - 1, 14, .4);
}
const variants = [['a  plain shrunk render', plain()], ['b  shrunk with help: sharper, dark edge, larger', helped()], ['c  approved small models at the real places', await models()]] as const;
const W = 11 * 32, H = 9 * 32, shown = variants.filter(([, art]) => art !== null), zoom = 4, big = (SIZE + 24) * zoom;
const sheet = createCanvas(shown.length * (big + 12) + 12, 34 + 512 + 30 + big + 30 + H * 2 + 40), k = sheet.getContext('2d');
k.fillStyle = '#1b1a22'; k.fillRect(0, 0, sheet.width, sheet.height); k.fillStyle = '#ffffff'; k.font = '16px sans-serif';
k.fillText('The real farm, as you see it when you stand on it (here at half size)', 12, 22);
const real = createCanvas(1024, 1152), r = real.getContext('2d'), grass = tile('tile_cf_grass', 0); for (let y = 0; y < 36; y += 1) for (let x = 0; x < 32; x += 1) r.drawImage(grass, x * 32, y * 32); r.drawImage(trueFarm(), 0, 0);
k.imageSmoothingEnabled = true; k.drawImage(real, 0, 0, 1024, 1152, 12, 32, 455, 512);
shown.forEach(([label, farm], i) => {
  const x = 12 + i * (big + 12), y = 34 + 512 + 30; k.fillStyle = '#ffffff'; k.fillText(label, x, y - 8);
  const day = createCanvas(W, H), night = createCanvas(W, H); scene(day.getContext('2d'), W, H, farm!, false); scene(night.getContext('2d'), W, H, farm!, true);
  k.imageSmoothingEnabled = false; k.drawImage(day, 3 * 32 - 12, 6 * 32 - 96 - 20, SIZE + 24, SIZE + 24, x, y, big, big);
  k.fillText('World scale 2x, true size', x, y + big + 20);
  k.drawImage(day, x, y + big + 30); k.drawImage(night, x, y + big + 30 + H + 6);
});
const out = resolve(option('out') ?? 'output/mini-farms/compare.png'); writeFileSync(out, sheet.toBuffer('image/png')); process.stdout.write(`${out}\n`);
