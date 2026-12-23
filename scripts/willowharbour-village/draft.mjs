/* global console, process */
/**
 * Draft of the new Willowharbour island. Reads the archived live map, writes a draft map document. Nothing here talks to a server.
 *   nice node scripts/willowharbour-village/draft.mjs [--out=output/village/draft.json]
 * Coordinates are map tiles; an object stands on its pivot tile, feet on the lower edge.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { layout } from './layout.mjs';
const option = (n, f) => process.argv.find(a => a.startsWith(`--${n}=`))?.slice(n.length + 3) ?? f;
const source = option('map', '/home/toby/.local/state/orchard-release/20261218-bca1d920/readback/live-map.json'), out = resolve(option('out', 'output/village/draft.json'));
const file = JSON.parse(readFileSync(source, 'utf8')), map = file.document ?? file;
const registry = JSON.parse(readFileSync('packages/assets/generated/asset-registry.json', 'utf8')), assets = new Map(registry.assets.map(a => [a.name, a])), pieces = JSON.parse(readFileSync('scripts/willowharbour-village/pieces.json', 'utf8'));
const missing = new Set();
export const BOX = [64, 320, 223, 479], inBox = (x, y) => x >= BOX[0] && x <= BOX[2] && y >= BOX[1] && y <= BOX[3];
const key = (x, y) => x + ',' + y, hash = (x, y, s = 0) => { let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(s | 0, 1442695041); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
const noise = (x, y, s) => { const a = Math.floor(x), b = Math.floor(y), u = x - a, v = y - b, q = t => t * t * (3 - 2 * t), L = (p, r, t) => p + (r - p) * t; return L(L(hash(a, b, s), hash(a + 1, b, s), q(u)), L(hash(a, b + 1, s), hash(a + 1, b + 1, s), q(u)), q(v)); };

const old = map.objects.filter(o => inBox(o.tileX, o.tileY)), others = map.objects.filter(o => !inBox(o.tileX, o.tileY)), prefabs = new Map(map.prefabs.map(p => [p.id, p])), placed = [], ids = new Set(others.map(o => o.id)), made = new Map();
const objectOf = o => ({ elevation: 0, layer: 'objects', quarterTurns: 0, flipX: false, enabled: true, ...o });

// ---------- prefabs of the draft ----------
const shipped = new Map(); for (const o of old) { const p = prefabs.get(o.prefabId); if (p?.placements.length === 1 && !shipped.has(p.placements[0].assetName)) shipped.set(p.placements[0].assetName, p); }
const visualOf = (name, state, frame = 0) => { const a = assets.get(name); if (!a) { missing.add(name); return { kind: 'state', name: 'none', frameIndex: 0 }; } const v = state ?? (a.states[0] ?? Object.keys(a.animations)[0] ?? Object.keys(a.variants)[0]); if (a.animations[v]) return { kind: 'animation', name: v, frameIndex: 0 }; if (a.variants[v]) return { kind: 'variant', name: v, frameIndex: frame }; if (a.states.includes(v)) return { kind: 'state', name: v, frameIndex: 0 }; missing.add(`${name} has no ${v}`); return { kind: 'state', name: v, frameIndex: 0 }; };
/** Solid parts of pieces whose picture is not simply a full footprint: [dx, dy, mask] from the pivot. Bits: 4 x 4 subcells, row by row from the top left. */
const FULL = 0xffff, LOW = 0xff00, LOWER = 0xfff0, LEFT = 0x3333, RIGHT = 0xcccc, POST = 0x0660, POSTLOW = 0x6600;
export const SOLID = {
  ...Object.fromEntries([['building_village_river_hut', 2], ['building_village_river_cottage', 3], ['building_village_farmhouse', 2]].map(([n, right]) => [n, Array.from({ length: (right + 2) * 3 }, (_, i) => [i % (right + 2) - 1, -Math.floor(i / (right + 2)), 0xffff])])),
  prop_village_washing_line: [[-2, 0, 0x2200], [1, 0, 0x4400]], prop_village_garden_gate: [[-1, 0, 0x1110], [0, 0, 0x8880]], prop_village_farm_gate: [[-1, 0, 0x1110], [0, 0, 0x8880]], prop_village_fountain: [[-1, -1, 0xccc0], [0, -1, 0xffff], [1, -1, 0x3330], [-1, 0, 0xffff], [0, 0, 0xffff], [1, 0, 0xffff]], prop_village_flower_box: [[-1, 0, LOW], [0, 0, LOW]], prop_village_bean_row: [[-1, 0, LOW], [0, 0, LOW], [1, 0, LOW]],
  prop_village_lifebuoy: [[0, 0, POSTLOW]], prop_village_bollard: [[0, 0, POST]], prop_village_lamp_quay: [[0, 0, POSTLOW]], prop_village_lamp_yard: [[0, 0, POSTLOW]], prop_village_lamp_garden: [[0, 0, POSTLOW]], prop_village_driftwood: [[-1, 0, LOW], [0, 0, LOW]],
  prop_village_bench_north: [[-1, 0, LOWER], [0, 0, LOWER]], prop_village_table_set: [[-1, 0, 0x6600], [0, 0, LOWER], [1, 0, 0x6600]], prop_village_net_rack: [[-1, 0, 0x1100], [0, 0, 0], [1, 0, 0x8800]], prop_village_harbour_board: [[-1, 0, LOW], [0, 0, LOW]], prop_village_notice_board: [[-1, 0, LOW], [0, 0, LOW]],
  scenery_village_garden_arch: [[-1, 0, 0x1110], [0, 0, 0x8880]], scenery_village_pine_giant: [[0, 0, FULL]], scenery_village_pine_young: [[0, 0, POST]], scenery_village_mill_sails: [], nature_village_seaweed: [], prop_village_gull: [], scenery_village_steam_puff: [], tile_village_rail: [],
  // shipped pieces two tiles wide stand half a tile right of their collision today; these draft prefabs put it under the picture
  prop_cf_hearth_bench: [[-1, 0, 0xccc0], [0, 0, 0xfff0], [1, 0, 0x3330]], prop_cf_hearth_fountain: [[-1, -1, 0xcc00], [0, -1, 0xff00], [1, -1, 0x3300], [-1, 0, RIGHT], [0, 0, FULL], [1, 0, LEFT]], prop_cf_hearth_trough: [[-1, 0, RIGHT], [0, 0, FULL], [1, 0, LEFT]], prop_cf_workbench: [[-1, 0, RIGHT], [0, 0, FULL], [1, 0, LEFT]],
  prop_cf_farm_hay_stack: [[-1, 0, RIGHT], [0, 0, FULL], [1, 0, LEFT]], prop_cf_poi_fallen_log: [[-1, 0, 0xcc00], [0, 0, 0xff00], [1, 0, 0x3300]], prop_cf_hearth_well: [[-1, 0, RIGHT], [0, 0, FULL], [1, 0, LEFT]],
};
const SOFT = /^(nature_cf_(grass|flower|mushroom|water_flower|water_grass|lily|cattail)|prop_cf_(flowers|farm_potted)|crop_|tile_|wildlife|prop_cf_furniture_rustic_runner)/;
const solidOf = (name, layer = 'objects') => { const foot = pieces[name]?.footprint ?? assets.get(name)?.placement?.footprint ?? [1, 1], left = Math.floor(foot[0] / 2); if (SOLID[name]) return SOLID[name]; if (layer !== 'ground' && shipped.has(name)) { const p = shipped.get(name); return p.cells.map(c => [c.tileX - p.pivot.tileX, c.tileY - p.pivot.tileY, c.collisionMask]); }
  return name.startsWith('tree_') ? [[0, 0, POST]] : layer === 'ground' || SOFT.test(name) || !foot[0] ? [] : Array.from({ length: foot[0] * foot[1] }, (_, k) => [k % foot[0] - left, -Math.floor(k / foot[0]), FULL]); };
/** Tiles already taken by something solid; wild pieces ask here before they are set down. */
const held = new Map(), hold = (name, x, y, layer) => { for (const [a, b, m] of solidOf(name, layer)) if (m) held.set(key(x + a, y + b), name); };
const free = (name, x, y, ok = () => true) => { const list = solidOf(name).filter(c => c[2]); return (list.length ? list : [[0, 0]]).every(([a, b]) => !held.has(key(x + a, y + b)) && ok(x + a, y + b)); };
function prefab(name, state, frame, layer) {
  if (!SOLID[name] && layer !== 'ground' && !state && shipped.has(name)) return shipped.get(name).id;
  const visual = visualOf(name, state, frame), id = ('village-' + name.replace(/^(prop|scenery|nature|tile|building|structure)_village_/, '$1-').replaceAll('_', '-') + (visual.kind === 'state' && visual.name === 'base' ? '' : '-' + visual.name.replaceAll('_', '-') + (visual.kind === 'variant' ? '-' + visual.frameIndex : ''))).slice(0, 64).replace(/-$/, ''); if (made.has(id)) return id;
  const asset = assets.get(name) ?? { assetId: 0 }, solid = solidOf(name, layer);
  const cells = solid.filter(c => c[2]), x0 = Math.min(0, ...cells.map(c => c[0])), y0 = Math.min(0, ...cells.map(c => c[1])), x1 = Math.max(0, ...cells.map(c => c[0])), pivot = { tileX: -x0, tileY: -y0 };
  made.set(id, { schemaVersion: 2, kind: 'map_prefab', id, title: name, width: x1 - x0 + 1, height: 1 - y0, tileSize: 16, pivot, revision: 1, assetRegistryRevision: registry.revision, tags: [name.startsWith('building_') ? 'authored.building' : 'authored.scenery', 'village'], collection: { id: 'willowharbour-village', label: 'Willowharbour village', color: '#d8b38a' }, behaviors: [{ kind: 'static' }],
    placements: [{ id: 'visual', assetId: asset.assetId, assetName: name, visual, ...pivot, elevation: 0, layer: layer === 'ground' ? 'ground' : name.startsWith('tree_') ? 'canopy' : 'object', quarterTurns: 0, flipX: false }], cells: cells.map(([x, y, collisionMask]) => ({ id: `solid-${x + pivot.tileX}-${y + pivot.tileY}`, tileX: x + pivot.tileX, tileY: y + pivot.tileY, elevation: 0, collisionMask })) });
  return id;
}
const used = new Map(), revisionOf = id => prefabs.get(id)?.revision ?? 1;
/** Place a piece. An object of the old village that shows the same thing is taken over: kept when it already stands there, moved otherwise (settled after the layout). */
function put(name, x, y, { state, frame = 0, layer = SOFT.test(name) && !/^(tile_)/.test(name) ? 'objects' : 'objects', id, why = '', scale, flip = false, dist } = {}) {
  if (layer !== 'ground') hold(name, x, y, layer); const n = used.get(name) ?? 0; used.set(name, n + 1); const prefabId = prefab(name, state, frame, layer), kind = name.startsWith('tree_') ? 'canopy' : layer;
  placed.push({ name, why, dist, object: objectOf({ id: id ?? `village-${name.replaceAll('_', '-')}-${x}-${y}`.slice(0, 95), prefabId, prefabRevision: revisionOf(prefabId), tileX: x, tileY: y, layer: kind, flipX: flip, ...(scale ? { scale } : {}) }) }); return true;
}

const cells = { ...map.cells }, get = (x, y) => cells[key(x, y)], context = { map, cells, old, put, key, hash, noise, get, placed, assets, prefabs, BOX, inBox, held, free, hold };
layout.spots = () => placed.filter(p => p.object.layer !== 'ground').map(p => [p.object.tileX, p.object.tileY, Math.ceil(((pieces[p.name]?.footprint ?? assets.get(p.name)?.placement?.footprint ?? [1])[0]) / 2) + 1]);
const result = layout(context);

// ---------- old objects: kept, moved or removed ----------
const nameOf = o => prefabs.get(o.prefabId)?.placements[0].assetName, keepIds = result.keep, table = [], final = [], pool = new Map();
for (const o of old) { if (keepIds.has(o.id)) { final.push(o); table.push({ id: o.id, name: nameOf(o), from: [o.tileX, o.tileY], to: [o.tileX, o.tileY], verdict: 'keep', why: keepIds.get(o.id) }); } else { const n = nameOf(o); if (!pool.has(n)) pool.set(n, []); pool.get(n).push(o); } }
for (const pass of [0, 1]) for (const p of placed) { if (p.taken || p.object.layer === 'ground') continue; const list = pool.get(p.name); if (!list?.length) continue; let best = -1, far = pass ? 26 : 0; list.forEach((o, i) => { const d = Math.hypot(o.tileX - p.object.tileX, o.tileY - p.object.tileY); if (d <= far) { far = d; best = i; } }); if (best < 0) continue; const [o] = list.splice(best, 1); p.taken = true;
  p.object.id = o.id; table.push({ id: o.id, name: p.name, from: [o.tileX, o.tileY], to: [p.object.tileX, p.object.tileY], verdict: pass ? 'move' : 'keep', why: p.why }); }
for (const list of pool.values()) for (const o of list) table.push({ id: o.id, name: nameOf(o), from: [o.tileX, o.tileY], to: null, verdict: 'remove', why: result.whyRemoved(o, nameOf(o)) });
for (const p of placed) { let id = p.object.id, n = 1; while (ids.has(id)) id = p.object.id.slice(0, 90) + '-' + n++; ids.add(id); p.object.id = id; final.push(p.object); }
const fresh = placed.filter(p => !p.taken), count = v => table.filter(t => t.verdict === v).length;
const needed = new Set([...others, ...final].map(o => o.prefabId));
/** Where the standing stone for travel will stand (wiki: Roadmap/Spellbook). The spot is kept free; the stone itself comes with the spells. */
const LODESTONE = { id: 'village-lodestone', kind: 'poi', tileX: 167, tileY: 348, label: 'Standing stone' };
const target = { ...map, anchors: [...map.anchors.filter(a => a.id !== LODESTONE.id), { ...LODESTONE, elevation: cells[key(LODESTONE.tileX, LODESTONE.tileY)].elevation ?? 0 }], cells, transitions: [...map.transitions, ...result.transitions], prefabs: [...map.prefabs, ...[...made.values()].filter(p => needed.has(p.id))], objects: [...others, ...final] };
mkdirSync(dirname(out), { recursive: true }); writeFileSync(out, JSON.stringify(target));
const kinds = {}; for (const p of fresh) kinds[p.name] = (kinds[p.name] ?? 0) + 1;
writeFileSync(out.replace(/\.json$/, '.table.json'), JSON.stringify({ table, fresh: fresh.map(p => ({ name: p.name, at: [p.object.tileX, p.object.tileY], why: p.why, ground: p.object.layer === 'ground' })), regions: result.regions ?? [] }));
console.log(`old ${old.length}: kept ${count('keep')}, moved ${count('move')}, removed ${count('remove')}; new ${fresh.length} (ground ${fresh.filter(p => p.object.layer === 'ground').length}); trees ${final.filter(o => o.layer === 'canopy').length}; objects in all ${target.objects.length}`);
if (process.argv.includes('--kinds')) console.log(kinds);

if (missing.size) { console.error('MISSING', [...missing].join(', ')); process.exitCode = 1; }
