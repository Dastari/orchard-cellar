/** The island of Willowharbour inside the world map, and how its old state is recognised. */
import { createHash } from 'node:crypto';
export const BOX = [64, 320, 223, 479], inIsland = (x, y) => x >= BOX[0] && x <= BOX[2] && y >= BOX[1] && y <= BOX[3];
const sorted = v => Array.isArray(v) ? v.map(sorted) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map(k => [k, sorted(v[k])])) : v;
const hash = v => createHash('sha256').update(JSON.stringify(sorted(v))).digest('hex').slice(0, 10);
/** One mark for each row of ground, each object and the slopes, so a difference can be named. */
export function fingerprint(map) {
  const rows = new Map(); for (const [k, cell] of Object.entries(map.cells)) { const [x, y] = k.split(',').map(Number); if (inIsland(x, y)) (rows.get(y) ?? rows.set(y, []).get(y)).push([x, cell]); }
  return { rows: Object.fromEntries([...rows].sort((a, b) => a[0] - b[0]).map(([y, list]) => [y, hash(list.sort((a, b) => a[0] - b[0]))])),
    objects: Object.fromEntries(map.objects.filter(o => inIsland(o.tileX, o.tileY)).map(o => [o.id, hash(o)]).sort(([a], [b]) => a < b ? -1 : 1)),
    slopes: hash(map.transitions.filter(t => inIsland(t.lowerTileX, t.lowerTileY)).map(t => JSON.stringify(sorted(t))).sort()), anchors: hash(map.anchors.filter(a => inIsland(a.tileX, a.tileY))) };
}
/** What someone changed on the island since the design was drawn; empty when nothing did. */
export function differences(before, now) {
  const list = []; for (const kind of ['rows', 'objects']) for (const k of new Set([...Object.keys(before[kind]), ...Object.keys(now[kind])])) if (before[kind][k] !== now[kind][k])
    list.push(`${kind === 'rows' ? 'ground row' : 'object'} ${k} ${now[kind][k] === undefined ? 'is gone' : before[kind][k] === undefined ? 'is new' : 'changed'}`);
  for (const kind of ['slopes', 'anchors']) if (before[kind] !== now[kind]) list.push(`${kind} changed`); return list;
}
/** The live map with the new island in it. Refuses when the island is not the one the design was drawn on. */
export function withIsland(map, island) {
  const changed = differences(island.base, fingerprint(map)); if (changed.length) throw new Error(`the island changed since the design was drawn, nothing was written: ${changed.length} differences\n  ${changed.slice(0, 40).join('\n  ')}`);
  const outside = o => !inIsland(o.tileX, o.tileY), had = new Set(map.prefabs.map(p => p.id)), taken = new Set(map.objects.filter(outside).map(o => o.id));
  for (const o of island.objects) if (taken.has(o.id)) throw new Error(`object id ${o.id} is already in use elsewhere on the map`);
  for (const p of island.prefabs) if (had.has(p.id)) throw new Error(`prefab id ${p.id} is already in use`);
  return { ...map, cells: { ...Object.fromEntries(Object.entries(map.cells).filter(([k]) => !inIsland(...k.split(',').map(Number)))), ...island.cells },
    transitions: [...map.transitions.filter(t => !inIsland(t.lowerTileX, t.lowerTileY)), ...island.transitions], prefabs: [...map.prefabs, ...island.prefabs],
    objects: [...map.objects.filter(outside), ...island.objects], anchors: [...map.anchors.filter(outside), ...island.anchors] };
}
