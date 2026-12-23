/* global console, process */
/** How far each paved tile of the lit districts is from a lamp, and how dark the ground between districts stays.   node scripts/willowharbour-village/lamps.mjs [map.json] */
import { readFileSync } from 'node:fs';
const map = JSON.parse(readFileSync(process.argv[2] ?? 'output/village/draft.json', 'utf8')), names = new Map(map.prefabs.map(p => [p.id, p.placements[0]?.assetName ?? '']));
const lamps = map.objects.filter(o => /streetlamp|village_lamp|lighthouse|village_kiln/.test(names.get(o.prefabId)) && o.tileX > 63 && o.tileX < 224 && o.tileY > 319 && o.tileY < 480).map(o => [o.tileX, o.tileY]);
/** Districts that must be readable at night. A lamp lights five tiles; a tile more is still dusk, not dark. */
const DISTRICTS = { square: [161, 394, 183, 407], 'main street': [144, 404, 200, 407], guild: [175, 382, 183, 396], quay: [184, 389, 211, 411], piers: [210, 391, 220, 411], 'inn garden': [155, 387, 174, 393], workshops: [155, 408, 199, 426], sawmill: [143, 388, 154, 400], 'west lane': [122, 379, 131, 406], 'east lane': [147, 377, 155, 404], 'lower homes': [121, 405, 131, 415] }, QUIET = { farm: [110, 430, 122, 457], court: [140, 430, 156, 457] }, REACH = 6.25;
let faults = 0;
for (const [name, [a, b, c, d]] of Object.entries({ ...DISTRICTS, ...QUIET })) { const must = name in DISTRICTS;
  const paved = []; for (let y = b; y <= d; y++) for (let x = a; x <= c; x++) if (map.cells[`${x},${y}`]?.parts?.some(p => p.slot === 'surface')) paved.push([x, y, Math.min(...lamps.map(([p, q]) => Math.hypot(p - x, q - y)))]);
  const dark = paved.filter(p => p[2] > REACH), left = [...dark].sort((p, q) => q[2] - p[2]), spots = []; for (const p of left) if (spots.every(q => Math.hypot(p[0] - q[0], p[1] - q[1]) > 5)) spots.push(p);
  if (must) faults += dark.length; console.log(`${!must ? 'quiet' : dark.length ? 'DARK ' : 'ok   '} ${name}: ${paved.length} paved tiles, ${dark.length} beyond ${REACH} tiles of a lamp${spots.length ? '  e.g. ' + spots.slice(0, 9).map(p => `${p[0]},${p[1]} (${p[2].toFixed(1)})`).join(' ') : ''}`);
}
console.log(`${lamps.length} lamps`); process.exitCode = faults ? 1 : 0;
