/**
 * Lands that meet by themselves. A map says for each tile which land it is; this says what lies there. No pair of lands is mentioned anywhere.
 * Between two lands lies a belt, 0 to 8 tiles wide (0 = a hard edge). In it each land thins out into the other: patches, first large, then few and small, of the grounds the table lets run ahead.
 * No land lies alone on a single tile there, and what follows the ground (rock, trees) asks tile(x, y).land or pick.mjs.
 * Only pictures change in a belt. What is closed stays closed and what is open stays open: water is where the map has water.
 */
import { TABLE, LAND_NAMES, OWN_BANK } from './table.mjs'; import { choose, drift, seedOf, settledLand } from './pick.mjs';
/** Widest belt, and how far round a tile the answer looks: half a belt and the ground beside water. */
export const WIDEST = 8, USUAL = 6, REACH = 5;
const NEAR = []; for (let b = -4; b <= 4; b++) for (let a = -4; a <= 4; a++) NEAR.push([a, b, Math.max(0, Math.sqrt(a * a + b * b) - .5)]); NEAR.sort((p, q) => p[2] - q[2]);
const RING = [[0, -1], [1, 0], [0, 1], [-1, 0], [1, -1], [1, 1], [-1, 1], [-1, -1]], once = f => { const M = new Map(); return (x, y) => { const k = (x + 1048576) * 2097152 + y + 1048576; let v = M.get(k); if (v === undefined) M.set(k, v = f(x, y)); return v; }; };
/**
 * M: { land(x, y): a name of the table; belt?(x, y): 0 .. 8; ground?(x, y): a ground set by hand, or null; water?(x, y): a water, 'own' = the land's first one, or null; path?(x, y): 'green.cobble', or only 'cobble' = as the land there makes it, or null }.
 * mix(x, y): [{ land, share }], largest first, shares add to 1; for trees, plants and small things: let as many of a land stand there as its share says.
 * tile(x, y): { land, ground, water, path }: land is the one whose ground shows there. Pass ground, water and path on to layers.mjs or layer-square.mjs.
 */
export function meet(M) {
  const land = once((x, y) => { const k = M.land(x, y); if (!TABLE[k]) throw new Error('unknown_land:' + k); return k; }), wetAt = (x, y) => M.water?.(x, y) ?? null, only = new Map(LAND_NAMES.map(k => [k, Object.freeze([{ land: k, share: 1 }])]));
  const mix = once((x, y) => { const own = land(x, y), w = Math.min(WIDEST, Math.max(0, M.belt?.(x, y) ?? TABLE[own].belt ?? USUAL)); if (w <= 0) return only.get(own); const far = new Map(); let edge = 99;
    for (const [a, b, d] of NEAR) { if (d >= w / 2) break; const k = land(x + a, y + b); if (k !== own) { if (edge > 98) edge = d; if (!far.has(k)) far.set(k, d); } } if (!far.size) return only.get(own);
    const L = [{ land: own, share: .5 + edge / w }]; for (const [k, d] of far) L.push({ land: k, share: .5 - d / w }); const sum = L.reduce((s, e) => s + e.share, 0); for (const e of L) e.share /= sum; return L.sort((p, q) => q.share - p.share || LAND_NAMES.indexOf(p.land) - LAND_NAMES.indexOf(q.land)); });
  const first = once((x, y) => choose(mix(x, y), x, y).land), pick = (x, y) => { const k = settledLand(mix, x, y, first); return mix(x, y).find(e => e.land === k); }, /** A path changes its stones once and not in crumbs. */ along = once((x, y) => choose(mix(x, y), x, y, .7, 5).land);
  const mainOf = (k, x, y) => { const G = TABLE[k].grounds; let best = G[0][0], top = -9; G.forEach(([n, , share], i) => { if (!share) return; const v = share + (drift(x, y, 6, seedOf(k) + 300 + i) - .5) * 1.5; if (v > top) { top = v; best = n; } }); return best; };
  const waterOf = (x, y) => { const w = wetAt(x, y); return w === 'own' ? TABLE[land(x, y)].waters[0][0] : w; };
  return { mix, tile: once((x, y) => { const e = pick(x, y), own = land(x, y), K = TABLE[e.land], water = waterOf(x, y), p = M.path?.(x, y) ?? null, road = p && !p.includes('.') ? along(x, y) : null; let ground = e.land === own ? M.ground?.(x, y) ?? null : null;
    if (M.water) { ground = OWN_BANK[water] ?? ground; for (const [a, b] of RING) ground = OWN_BANK[waterOf(x + a, y + b)] ?? ground; }
    if (!ground && M.water) for (const [a, b] of RING) { const w = waterOf(x + a, y + b); if (w) { ground = K.bank[w] ?? K.bank.any ?? null; if (ground) break; } }
    if (!ground && e.land !== own && M.ground) for (const [a, b] of NEAR) if (land(x + a, y + b) === e.land) { ground = M.ground(x + a, y + b); break; } // where a map sets the ground, that one runs over the border: savanna thins out as savanna
    if (!ground && e.share < .5 && K.first.length) ground = K.first[Math.min(K.first.length - 1, Math.floor(e.share * 2 * K.first.length))]; ground ??= mainOf(e.land, x, y);
    return { land: e.land, ground, water, path: road ? (TABLE[road].looks ?? road) + '.' + p : p }; }) };
}
