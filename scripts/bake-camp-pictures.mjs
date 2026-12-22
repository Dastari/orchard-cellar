/* global Buffer, console, process */
/**
 * Bakes the night camp of the character screens into small picture sheets (wiki: Decisions/UI-D2).
 *
 *   node scripts/bake-camp-pictures.mjs <art checkout>/art/hd [sheet ...]
 *
 * The art checkout is only read. Every sheet is one indexed PNG with whole art pixels in packages/ui/src/kit/camp/pictures,
 * and one entry in packages/ui/src/kit/camp/camp-sheets.json that says where each layer lies. Sheets named on the command
 * line are baked again, the others stay; run them in separate processes to bake several at once, then `join`.
 */
import { mkdirSync, readFileSync, writeFileSync, readdirSync, rmSync } from 'node:fs';
import { deflateSync, crc32 } from 'node:zlib';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const [, , artRoot, ...wanted] = process.argv;
if (!artRoot) throw new Error('Say where the art lies: node scripts/bake-camp-pictures.mjs <art checkout>/art/hd [sheet ...]');
const family = resolve(artRoot, 'families/uinext');
const load = path => import(pathToFileURL(resolve(family, path)).href);
const target = resolve(import.meta.dirname, '../packages/ui/src/kit/camp');
const pictures = resolve(target, 'pictures'), parts = resolve(pictures, '.parts');
mkdirSync(pictures, { recursive: true }); mkdirSync(parts, { recursive: true });

if (wanted[0] === 'join') {
  const file = resolve(target, 'camp-sheets.json');
  let known = {};
  try { known = JSON.parse(readFileSync(file, 'utf8')); } catch { /* the first bake */ }
  for (const name of readdirSync(parts)) known[name.replace('.json', '')] = JSON.parse(readFileSync(resolve(parts, name), 'utf8'));
  const sorted = Object.fromEntries(Object.entries(known).sort(([a], [b]) => a.localeCompare(b)));
  writeFileSync(file, `{\n${Object.entries(sorted).map(([name, sheet]) => `  ${JSON.stringify(name)}: ${JSON.stringify(sheet)}`).join(',\n')}\n}\n`);
  rmSync(parts, { recursive: true });
  process.exit(0);
}

await load('login/stage.mjs');
const { LAYOUTS, HOURS, paint, prop, front } = await load('camp/scene.mjs');
const { image, put, bounds, crop, strip } = await load('camp/light.mjs');
const B = await load('camp/backdrop.mjs'), P = await load('camp/pieces.mjs');
const { PAD } = B, REACH = [1, .985, 1.0, 1.03];

/** Everything of a layout dx to the right and dy down. */
const move = (L, dx, dy) => {
  const point = a => a && [a[0] + dx, a[1] + dy, ...a.slice(2)], points = list => list.map(point);
  const rooted = list => list.map(([kind, ...rest]) => [kind, ...point(rest)]);
  return { ...L, horizon: L.horizon + dy, moon: point(L.moon), farm: point(L.farm), path: [L.path[0] + dx, L.path[1]], fire: point(L.fire),
    clouds: points(L.clouds), moonlight: points(L.moonlight), lamps: points(L.lamps), far: rooted(L.far), mid: rooted(L.mid), near: rooted(L.near),
    wisps: points(L.wisps), mists: L.mists.map(([y, ...rest]) => [y + dy, ...rest]), places: L.places.map(q => ({ ...q, x: q.x + dx, y: q.y + dy })),
    props: L.props.map(([n, x, y, z]) => [n, x + dx, y + dy, ...(z ? [z + dy] : [])]), fireflies: points(L.fireflies), stars: points(L.stars),
    ferns: points(L.ferns), tufts: points(L.tufts) };
};
/** More wood at both ends, for windows wider than the picture the camp was composed for. */
const widen = (L, left, right, W) => {
  const pick = 'atbca', more = (from, to, step, y, size, dark) => {
    const out = [];
    for (let x = from, n = 0; x < to; x += step, n += 1) out.push([pick[n % 5], x + (n * 7 % 5), y + n % 3 * 2, size + n % 2 * size * .08, (n % 2 === 0) !== dark]);
    return out;
  };
  const far = L.far[0][2], mid = L.mid[0][2];
  return { ...L, W, far: [...more(-24, left - 14, 21, far, .95, false), ...more(right + 14, W + 24, 21, far, .95, true), ...L.far],
    mid: [...more(-20, left - 26, 34, mid, 1.42, true), ...more(right + 22, W + 24, 34, mid, 1.42, false), ...L.mid] };
};
const desk = widen(move(LAYOUTS.desk, 80, 60), 80, 720, 800), hello = widen(move(LAYOUTS.hello, 80, 60), 80, 720, 800);
const nearDesk = [['c', 8, 268, 2.6, false, 0], ['b', 796, 276, 3, true, 0]];
const upright = widen(move(LAYOUTS.upright, 28, 60), 28, 223, 252), flat = widen(move(LAYOUTS.flat, 24, 25), 24, 446, 564);
const SCENES = {
  desk: { ...desk, H: 520, near: [...desk.near, ...nearDesk] }, hello: { ...hello, H: 520 },
  upright: { ...upright, H: 440 },
  flat: { ...flat, H: 222, near: [...flat.near, ['a', 500, 142, 2.1, true, 0], ['c', 556, 146, 2, false, 0]], moonlight: [...flat.moonlight, [500, 196, 60, 12]] },
};
/** The fire burns low and waits: the same camp, only the ground is darker. */
const LOW = .62;

const opaque = img => { const [a, b, c, d] = bounds(img); return { ...crop(img, a, b, c - a, d - b), x: a, y: b }; };
/** The picture without its spare edge. */
const trimmed = (img, L) => crop(img, PAD, PAD, L.W, L.H);
const plants = (L, part) => ({ ...L, ferns: L.ferns.filter(part), tufts: L.tufts.filter(part) });

function scene(name, hour) {
  const L = SCENES[name], C = HOURS[hour], night = hour === 'night', S = paint(L, hour), sprites = {}, info = {};
  const add = (key, img, extra = {}) => { const cut = opaque(img); sprites[key] = cut; info[key] = { x: cut.x, y: cut.y, ...extra }; };
  // sky, hills and the furthest wood never move
  const back = image(L.W, L.H);
  for (const layer of ['sky', 'hills', 'far']) put(back, trimmed(S[layer], L), 0, 0);
  add('back', back);
  if (name === 'hello') return { sprites, info, scene: { width: L.W, height: L.H } };
  // the mist drifts and comes back at the other end, so it keeps its full width
  for (const layer of ['mist0', 'mist1']) { const cut = opaque(S[layer]), full = crop(S[layer], 0, cut.y, S[layer].width, cut.height); sprites[layer] = full; info[layer] = { x: -PAD, y: cut.y - PAD }; }
  add('mid', trimmed(S.mid, L)); add('wisps', trimmed(S.wisps, L)); add('near', trimmed(S.near, L));
  const casters = L.props.filter(q => !q[3]).map(([n, x, y]) => [x, y - 3, P[n.split(':')[0]]().width * .42, 60]);
  const grounds = glow => (night ? REACH : [1]).map(reach => { const g = B.ground(glow ? { ...L, glow: L.glow * glow } : L, C, hour, { reach, casters, spot: L.places[0] }); return trimmed(put(g, S.verge, 0, 0), L); });
  const flicker = (key, frames) => {
    add(key, frames[0]);
    frames.slice(1).forEach((frame, n) => { const other = image(L.W, L.H); for (let o = 0; o < frame.data.length; o += 4) if (frame.data[o] !== frames[0].data[o] || frame.data[o + 1] !== frames[0].data[o + 1] || frame.data[o + 2] !== frames[0].data[o + 2]) { other.data.set(frame.data.subarray(o, o + 4), o); }
      if (bounds(other)[2] > 0 && bounds(other)[2] >= bounds(other)[0]) add(`${key}${n + 1}`, other); });
  };
  flicker('ground', grounds());
  // props and seats, lit where they stand
  const things = [];
  for (const [kind, x, y, z = y - 2] of L.props) {
    const count = kind.startsWith('tent') && night ? 4 : 1, key = `prop_${kind.split(':')[0]}`, frames = Array.from({ length: count }, (_, i) => prop(L, kind, x, y, hour, i));
    sprites[key] = strip(frames); things.push({ key, x: x - Math.round(frames[0].width / 2), y: y - frames[0].height, z, frames: count });
  }
  L.places.forEach((p, n) => { if (n === 0) return; const img = prop(L, p.seat, p.x, p.y, hour); sprites[`seat${n}`] = img; info[`seat${n}`] = { x: p.x - Math.round(img.width / 2), y: p.y - img.height }; });
  // plants close to us stand in the two lower corners of the window, so each corner is a picture of its own
  for (const [side, part] of [['left', q => q[0] < L.W / 2], ['right', q => q[0] >= L.W / 2]]) {
    const P4 = [0, 1, 2, 3].map(i => trimmed(front({ ...plants(L, part), name: `${L.name}${side}` }, hour, i), L)), boxes = P4.map(bounds);
    const x0 = Math.min(...boxes.map(b => b[0])), y0 = Math.min(...boxes.map(b => b[1])), x1 = Math.max(...boxes.map(b => b[2])), y1 = Math.max(...boxes.map(b => b[3]));
    if (x1 > x0) { sprites[`plants_${side}`] = strip(P4.map(img => crop(img, x0, y0, x1 - x0, y1 - y0))); info[`plants_${side}`] = { x: x0, y: y0 }; }
  }
  // the ground one step darker, for the shadow a figure throws: from colour to colour
  const G = C.grass, D = C.dirt, dim = {}, foot = {};
  for (const ramp of [G, D]) for (let level = 0; level < 5; level += 1) for (let tone = 0; tone < 4; tone += 1) {
    if (level > 1) dim[ramp[level][tone]] = ramp[night ? Math.max(1, level - 2) : 1][tone];
    foot[ramp[level][tone]] = ramp[Math.max(0, Math.min(level, night ? 2 : 1) - 1)][tone];
  }
  return { sprites, info, scene: { width: L.W, height: L.H, fire: L.fire, flame: L.flame, glow: L.glow, farm: L.farm, places: L.places.map(({ x, y, r = 4, face }) => ({ x, y, r, face })), stars: night ? L.stars : [], fireflies: night ? L.fireflies : [], things, dim, foot } };
}
/** Only the ground of a camp whose fire burns low. */
function embers(name) {
  const L = SCENES[name], S = { verge: B.verge(L, HOURS.night) }, casters = L.props.filter(q => !q[3]).map(([n, x, y]) => [x, y - 3, P[n.split(':')[0]]().width * .42, 60]);
  const img = trimmed(put(B.ground({ ...L, glow: L.glow * LOW }, HOURS.night, 'night', { casters, spot: L.places[0] }), S.verge, 0, 0), L), cut = opaque(img);
  return { sprites: { ground: cut }, info: { ground: { x: cut.x, y: cut.y } }, scene: { width: L.W, height: L.H } };
}
function moving() {
  const run = (n, f) => strip(Array.from({ length: n }, (_, i) => f(i))), sprites = {}, info = {};
  for (const [key, size] of [['fire_large', 1.25], ['fire', 1], ['fire_low', LOW], ['fire_large_low', 1.25 * LOW]]) { sprites[key] = run(8, i => P.campfire(i / 8, true, size)); sprites[`${key}_out`] = P.campfire(0, false, size); }
  sprites.embers = run(16, i => P.embers(i / 16)); for (const hour of ['night', 'dawn']) sprites[`smoke_${hour}`] = run(16, i => P.smoke(i / 16, HOURS[hour].smoke));
  sprites.firefly = run(8, P.firefly); sprites.star = run(4, P.star); sprites.plus = strip([P.plus(), P.plus(true)]);
  for (const key of Object.keys(sprites)) info[key] = {};
  return { sprites, info, scene: { width: 0, height: 0 } };
}

// ---------- packing and writing ----------
/** Shelves: the highest pictures first, each shelf as wide as the widest picture. */
function pack(sprites) {
  const list = Object.entries(sprites).sort(([, a], [, b]) => b.height - a.height || b.width - a.width), width = Math.max(...list.map(([, s]) => s.width));
  const shelves = []; let bottom = 0; const at = {};
  for (const [key, s] of list) {
    let shelf = shelves.find(q => q.x + s.width <= width && q.height >= s.height);
    if (!shelf) { shelf = { x: 0, y: bottom, height: s.height }; shelves.push(shelf); bottom += s.height; }
    at[key] = [shelf.x, shelf.y, s.width, s.height]; shelf.x += s.width;
  }
  const sheet = image(width, bottom);
  for (const [key, s] of list) put(sheet, s, at[key][0], at[key][1]);
  return { sheet, at };
}
/** At most 255 colours: the frequent ones stay exactly, a rare one becomes its nearest neighbour. */
function indexed(img) {
  const count = new Map(), n = img.width * img.height, key = o => img.data[o] << 16 | img.data[o + 1] << 8 | img.data[o + 2];
  for (let p = 0; p < n; p += 1) if (img.data[p * 4 + 3] === 255) count.set(key(p * 4), (count.get(key(p * 4)) ?? 0) + 1);
  const all = [...count].sort((a, b) => b[1] - a[1]), palette = all.slice(0, 255).map(([c]) => c), index = new Map(palette.map((c, i) => [c, i + 1]));
  let moved = 0;
  for (const [c, uses] of all.slice(255)) {
    let best = 1e9, which = 0;
    palette.forEach((q, i) => { const r = (c >> 16) - (q >> 16), g = (c >> 8 & 255) - (q >> 8 & 255), b = (c & 255) - (q & 255), d = 3 * r * r + 4 * g * g + 2 * b * b; if (d < best) { best = d; which = i + 1; } });
    index.set(c, which); moved += uses;
  }
  const bits = palette.length < 16 ? 4 : 8, row = Math.ceil(img.width * bits / 8), raw = Buffer.alloc((row + 1) * img.height);
  for (let y = 0; y < img.height; y += 1) for (let x = 0; x < img.width; x += 1) {
    const p = y * img.width + x, v = img.data[p * 4 + 3] === 255 ? index.get(key(p * 4)) : 0, o = y * (row + 1) + 1;
    if (bits === 8) raw[o + x] = v; else raw[o + (x >> 1)] |= x % 2 ? v : v << 4;
  }
  const chunk = (type, data) => { const head = Buffer.from(type, 'latin1'), body = Buffer.concat([head, data]), size = Buffer.alloc(4), sum = Buffer.alloc(4); size.writeUInt32BE(data.length); sum.writeUInt32BE(crc32(body)); return Buffer.concat([size, body, sum]); };
  const header = Buffer.alloc(13); header.writeUInt32BE(img.width, 0); header.writeUInt32BE(img.height, 4); header[8] = bits; header[9] = 3;
  const png = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', header), chunk('PLTE', Buffer.from([0, 0, 0, ...palette.flatMap(c => [c >> 16, c >> 8 & 255, c & 255])])), chunk('tRNS', Buffer.from([0])), chunk('IDAT', deflateSync(raw, { level: 9, memLevel: 9 })), chunk('IEND', Buffer.alloc(0))]);
  return { png, colours: all.length, moved };
}
const SHEETS = {
  'desk-night': () => scene('desk', 'night'), 'desk-dawn': () => scene('desk', 'dawn'), 'hello-night': () => scene('hello', 'night'),
  'upright-night': () => scene('upright', 'night'), 'upright-dawn': () => scene('upright', 'dawn'),
  'flat-night': () => scene('flat', 'night'), 'flat-dawn': () => scene('flat', 'dawn'),
  'desk-low': () => embers('desk'), 'upright-low': () => embers('upright'), 'flat-low': () => embers('flat'), moving,
};
for (const name of wanted.length > 0 ? wanted : Object.keys(SHEETS)) {
  const { sprites, info, scene: about } = SHEETS[name](), { sheet, at } = pack(sprites), { png, colours, moved } = indexed(sheet);
  writeFileSync(resolve(pictures, `${name}.png`), png);
  const layers = Object.fromEntries(Object.entries(at).map(([key, rect]) => [key, [...rect, info[key]?.x ?? 0, info[key]?.y ?? 0]]));
  writeFileSync(resolve(parts, `${name}.json`), JSON.stringify({ ...about, layers }));
  console.log(name, `${sheet.width}x${sheet.height}`, `${colours} colours (${moved} px moved)`, `${(png.length / 1024).toFixed(1)} KB`);
}
