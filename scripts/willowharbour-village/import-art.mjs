/* global URL, console, process */
/**
 * Brings redrawn art of the art worktree into this branch's game assets:
 *   packages/assets/{props,tiles}/village/<name>.{sprite,tile}.json   native drawing made from the redrawn one
 *   packages/assets/detail/village/<name>.hd2.png                     the redrawn frames
 * nice node scripts/willowharbour-village/import-art.mjs [name...]
 */
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { readPng, writePng } from './png.mjs';
const ART = process.env.VILLAGE_ART ?? '/home/toby/projects/orchard-art-revamp/art/hd/out';
const root = new URL('../../packages/assets/', import.meta.url).pathname, only = process.argv.slice(2);
for (const dir of ['props/village', 'tiles/village', 'detail/village']) mkdirSync(root + dir, { recursive: true });
/** Machines and other drawn pieces used as scenery: [source, new id, { group: [layers of source groups] }, footprint, fps]. No state other than "at work" is taken over. */
const M = 'supply/new/';
const TAKE = [
  [M + 'waterwheel', 'waterwheel', { run: ['run_east'] }, [2, 1]], [M + 'sawmill', 'sawmill', { run: ['run'] }, [3, 2]], [M + 'cargo_crane', 'cargo_crane', { run: ['run_east'] }, [2, 2]],
  [M + 'net_winch', 'net_winch', { run: ['run_east'] }, [2, 2]], [M + 'trip_hammer', 'trip_hammer', { run: ['run'] }, [3, 2]], [M + 'steam_engine', 'steam_engine', { run: ['run_east'] }, [1, 1]],
  [M + 'boiler', 'boiler', { run: ['run_east'] }, [1, 1]], [M + 'power_press', 'fruit_press', { run: ['run'] }, [2, 2]], [M + 'millstone', 'millstone', { run: ['run'] }, [2, 2]],
  [M + 'fermenting_vat', 'vats', { run: ['run'] }, [2, 2]], [M + 'windmill', 'windmill', { run: ['run_east'] }, [2, 2]], [M + 'alarm_bell', 'bell', { idle: ['idle'] }, [2, 1]],
  [M + 'bee_hive', 'bee_hive', { run: ['run'] }, [1, 1]], [M + 'compost_bin', 'compost_bin', { idle: ['idle'] }, [1, 1]], [M + 'kiln', 'kiln', { run: ['run'] }, [2, 1]], [M + 'fish_trap', 'fish_trap', { run: ['run'] }, [1, 1]],
  [M + 'site_ship', 'ship_on_slip', { half: ['half'], frame: ['frame'] }, [8, 3]], [M + 'sawbench', 'sawbench', { run: ['run'] }, [2, 1]], [M + 'treadle_lathe', 'lathe', { run: ['run'] }, [2, 1]],
  [M + 'fishing_smack', 'smack', { idle: ['ripple_east', 'idle_east', M + 'fishing_smack_rig:idle_east', M + 'fishing_smack_front:idle_east'] }, [4, 2]],
  [M + 'cargo_sloop', 'sloop', { idle: ['ripple_east', 'idle_east', M + 'cargo_sloop_rig:idle_east', M + 'cargo_sloop_front:idle_east'] }, [6, 2]],
  [M + 'pine_giant', 'pine_giant', { a: ['a_trunk', 'a_crown'], b: ['b_trunk', 'b_crown'], c: ['c_trunk', 'c_crown'] }, [1, 1], 0], [M + 'pine_giant_young', 'pine_young', { small: ['small_trunk', 'small_crown'], tall: ['tall_trunk', 'tall_crown'] }, [1, 1], 0],
  [M + 'pine_giant_log', 'giant_log', { whole: ['whole'], hollow: ['hollow'] }, [6, 1]], [M + 'pine_giant_stump', 'giant_stump', { mossy: ['mossy'] }, [2, 1]], [M + 'hardwood_tree', 'old_hardwood', { a: ['a_trunk', 'a_crown'] }, [2, 1], 0],
  [M + 'shaft', 'shaft', { east: ['run_east'], south: ['run_south'] }, [1, 1]], [M + 'conveyor', 'conveyor', { east: ['run_east'], south: ['run_south'] }, [1, 1]], [M + 'hopper', 'hopper', { run: ['run_east'] }, [1, 1]],
  [M + 'rail', 'rail', { we: ['we'], ns: ['ns'], se: ['se'], ws: ['ws'], en: ['en'], nw: ['nw'], end_e: ['end_e'], end_w: ['end_w'], end_n: ['end_n'], end_s: ['end_s'] }, [1, 1]], [M + 'minecart', 'minecart', { coal: ['coal_east'] }, [1, 1], 0],
  ['structures/new/prop_decor_garden_arch', 'garden_arch', { base: ['base'] }, [2, 1]], ['structures/new/prop_decor_birdbath', 'birdbath', { base: ['base'] }, [1, 1]], ['structures/new/prop_decor_flower_cart', 'flower_cart', { base: ['base'] }, [2, 1]], ['structures/new/structure_stall_fruit', 'stall_fruit', { base: ['base'] }, [3, 1]],
  ['machines/new/fx_steam_puff', 'steam_puff', null, [1, 1]], ['nature/new/nature_cf_rock_mossy', 'rock_mossy', { a: ['base:0'], b: ['base:3'], c: ['base:5'] }, [1, 1]], ['structures/new/building_cf_windmill_sails', 'mill_sails', { turn: ['turn'] }, [1, 1]],
];
const load = path => ({ info: JSON.parse(readFileSync(`${ART}/${path}.json`, 'utf8')), png: readPng(`${ART}/${path}.hd2.png`) });
function frames({ info, png }, group) {
  const [name, pick] = group.split(':'), [w, h] = info.size.map(v => v * 2), groups = Object.fromEntries(Object.entries(info.frames ?? info.groups).map(([g, n]) => [g, typeof n === 'number' ? n : n.frames])); let at = 0;
  for (const [g, count] of Object.entries(groups)) { if (g === name) return [...Array(count).keys()].filter(i => pick === undefined || i === +pick).map(i => { const data = new Uint8ClampedArray(w * h * 4); for (let y = 0; y < h; y++) data.set(png.data.subarray((y * png.width + (at + i) * w) * 4, (y * png.width + (at + i + 1) * w) * 4), y * w * 4); return { width: w, height: h, data }; }); at += count; }
  return null;
}
const over = (a, b) => { const data = a.data.slice(); for (let o = 0; o < data.length; o += 4) if (b.data[o + 3] === 255 || (b.data[o + 3] && !data[o + 3])) data.set(b.data.subarray(o, o + 4), o); return { ...a, data }; };
const CHARS = '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';
/** Native pixel = the most frequent of its four; then the rarest colours join their nearest neighbour until the palette fits. */
function native(list) {
  const grids = list.map(f => { const w = f.width / 2, h = f.height / 2, out = new Array(w * h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const c = new Map(); for (const [a, b] of [[0, 0], [1, 0], [0, 1], [1, 1]]) { const o = ((y * 2 + b) * f.width + x * 2 + a) * 4, al = f.data[o + 3], k = al === 0 ? -1 : al < 255 ? -2 : (f.data[o] << 16) | (f.data[o + 1] << 8) | f.data[o + 2]; c.set(k, (c.get(k) ?? 0) + (k >= 0 ? 1.01 : 1)); } out[y * w + x] = [...c].sort((p, q) => q[1] - p[1])[0][0]; } return { w, h, out }; });
  const count = new Map(); for (const g of grids) for (const k of g.out) if (k >= 0) count.set(k, (count.get(k) ?? 0) + 1);
  const map = new Map([...count.keys()].map(k => [k, k])), far = (a, b) => ((a >> 16) - (b >> 16)) ** 2 + (((a >> 8) & 255) - ((b >> 8) & 255)) ** 2 * 1.4 + ((a & 255) - (b & 255)) ** 2;
  while (count.size > 30) { const [k, n] = [...count].sort((p, q) => p[1] - q[1])[0]; count.delete(k); const near = [...count.keys()].sort((p, q) => far(p, k) - far(q, k))[0]; count.set(near, count.get(near) + n); for (const [a, b] of map) if (b === k) map.set(a, near); }
  const keys = [...count.keys()].sort((a, b) => a - b), char = new Map(keys.map((k, i) => [k, CHARS[i]])), hex = k => '#' + k.toString(16).padStart(6, '0'), shade = grids.some(g => g.out.includes(-2)), S = CHARS[keys.length];
  return { palette: { ...Object.fromEntries(keys.map((k, i) => [CHARS[i], hex(k)])), ...(shade ? { [S]: '#00000064' } : {}) }, shade, rows: grids.map(({ w, h, out }) => Array.from({ length: h }, (_, y) => out.slice(y * w, (y + 1) * w).map(k => k === -1 ? '.' : k === -2 ? S : char.get(map.get(k))).join(''))) };
}
export const footprints = {};
function save(name, size, groups, { fps, footprint, tile = false, note, anchor }) {
  const [fw, fh] = footprint, all = Object.values(groups).flat(), n = native(all); let at = 0;
  // Feet on whole tiles: the pivot tile is floor((width in tiles) / 2) from the left, so nothing stands half a tile beside its collision.
  const pivot = Math.floor((fw - (fw % 2)) / 2), lead = (size[0] - fw * 16) / 2, ax = anchor?.[0] ?? (tile ? 8 : lead + pivot * 16 + 8);
  const kinds = Object.fromEntries(Object.entries(groups).map(([g, f]) => [g, f.length === 1 ? 'state' : fps ? 'animation' : 'variant']));
  const doc = { name, category: tile ? 'tiles' : 'props', size, anchor: [ax, anchor?.[1] ?? size[1] - 1], frameKinds: kinds, ...(fps ? { animationFps: Object.fromEntries(Object.entries(groups).filter(([, f]) => f.length > 1).map(([g]) => [g, fps])) } : {}), ...(tile && groups.blob ? { variantTopologies: { blob: 'blob47', over: 'blob47' } } : {}),
    approved: false, tags: ['village.draft', ...(name.startsWith('scenery_') ? ['scenery'] : [])], placement: { layer: tile ? 'ground' : 'object', footprint: [Math.max(1, fw), Math.max(1, fh)], blocksMovement: !tile && fw > 0, builderAvailable: false }, sourcePath: 'orchard-art-revamp/art/hd', sourcePalette: n.palette, ...(n.shade && !tile ? { bakedShadowColor: '#00000064' } : {}),
    frames: Object.fromEntries(Object.entries(groups).map(([g, f]) => { const rows = n.rows.slice(at, at + f.length); at += f.length; return [g, rows]; })) };
  writeFileSync(`${root}${tile ? 'tiles' : 'props'}/village/${name}.${tile ? 'tile' : 'sprite'}.json`, JSON.stringify(doc) + '\n');
  const W = all[0].width, H = all[0].height, data = new Uint8ClampedArray(W * all.length * H * 4); all.forEach((f, k) => { for (let y = 0; y < H; y++) data.set(f.data.subarray(y * W * 4, (y + 1) * W * 4), (y * W * all.length + k * W) * 4); });
  writePng(`${root}detail/village/${name}.hd2.png`, { width: W * all.length, height: H, data });
  void note;
}
const want = n => !only.length || only.some(o => n.includes(o));
const list = {}; let done = 0;
for (const f of readdirSync(`${ART}/village/new`).filter(f => f.endsWith('.json') && !f.endsWith('.paint.json')).sort()) { const name = f.slice(0, -5), s = load('village/new/' + name), { info } = s, tile = name.startsWith('tile_'), fps = typeof info.fps === 'object' ? info.fps.run : info.fps;
  list[name] = { size: info.size, footprint: info.footprint, facing: info.facing ?? null, note: info.note, groups: info.frames, from: 'drawn for the village' }; if (!want(name)) continue; const groups = Object.fromEntries(Object.keys(info.frames).map(g => [g, frames(s, g)])); save(name, info.size, groups, { fps, footprint: info.footprint, tile }); done++; }
for (const [path, id, take, footprint, speed] of TAKE) { const tile = id === 'rail', name = tile ? 'tile_village_rail' : 'scenery_village_' + id, s = load(path), { info } = s, all = info.groups ?? info.frames, fps = speed ?? (typeof info.fps === 'object' ? info.fps.run ?? info.fps.idle ?? 6 : info.fps ?? 8), groups = {};
  for (const [g, layers] of Object.entries(take ?? Object.fromEntries(Object.keys(all).map(g => [g, [g]])))) {
    const alternatives = !path.includes('tree') && layers.length > 1 && !layers.some(l => l.includes('/')) && !path.includes('pine'), found = alternatives ? [layers.find(l => all[l])] : layers;
    const parts = found.map(l => { const [p, q] = l.includes('/') ? l.split(':') : [null, l]; const v = q && frames(p ? load(p) : s, q); if (!v) throw new Error(`${id}: no group ${l}; there are ${Object.keys(all)}`); return v; });
    groups[g] = parts[0].map((_, i) => parts.slice(1).reduce((a, layer) => over(a, layer[i % layer.length]), parts[0][i])); }
  // The sails hang on the hub, 71 pixels above the foot of the mill: room below them lets both stand on the same tile.
  const sails = path.includes('windmill_sails'), size = sails ? [80, 112] : info.size, anchor = sails ? [40, 111] : undefined;
  if (sails) for (const g in groups) groups[g] = groups[g].map(f => { const data = new Uint8ClampedArray(160 * 224 * 4); data.set(f.data); return { width: 160, height: 224, data }; });
  list[name] = { size, footprint, facing: 'south', note: info.note, groups: Object.fromEntries(Object.entries(groups).map(([k, v]) => [k, v.length])), from: 'art/hd/out/' + path }; if (!want(name)) continue; save(name, size, groups, { fps, footprint, tile, anchor }); done++; }
writeFileSync(new URL('./pieces.json', import.meta.url), JSON.stringify(list, null, 1) + '\n');
console.log(done, 'pieces imported');
