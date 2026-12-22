/** Proofs for the Willowharbour draft: map rules, other islands untouched, cart roads clear, every place of a resident's day reachable
 *  with the player's own hitbox. Offline only.   npx tsx scripts/willowharbour-village/check.ts [output/village/draft.json] */
import { readFileSync } from 'node:fs';
import { bootstrapContentRegistry, liveMapHeadSource, parseMapDocumentV3, compileMapDocument, terrainDocumentForMapV3, terrainPlacementRefusal, mapObjectCollisionCells, type MapDocumentV3 } from '../../packages/sim/src/index.js';
import { createIslandWalker } from '../native-island-validation.js';
import { assertMapRecordsReach } from '../../packages/studio/src/world-chunks/materialize.js';
import { cartRoad, surveyCart, type Tile } from '../willow-cart.js';
import { serviceStops } from '../redesign-willowharbour.js';

const read = (path: string) => { const file = JSON.parse(readFileSync(path, 'utf8')); return typeof file.document === 'string' ? file.document : JSON.stringify(file.document ?? file); };
const LIVE = '/home/toby/.local/state/orchard-release/20261218-bca1d920/readback/live-map.json';
const base: MapDocumentV3 = parseMapDocumentV3(read(LIVE)), target: MapDocumentV3 = parseMapDocumentV3(read(process.argv[2] ?? 'output/village/draft.json'));
const BOX = [64, 320, 223, 479], inside = (x: number, y: number) => x >= BOX[0]! && x <= BOX[2]! && y >= BOX[1]! && y <= BOX[3]!, faults: string[] = [], say = (name: string, list: string[], ok = '') => { console.log(`${list.length ? 'FAULT' : 'ok   '} ${name}${list.length ? `: ${list.length}  ${list.slice(0, 14).join(' | ')}` : ok && ': ' + ok}`); faults.push(...list); };
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

{ const wrong: string[] = []; for (const k of new Set([...Object.keys(base.cells), ...Object.keys(target.cells)])) { const [x, y] = k.split(',').map(Number); if (!inside(x!, y!) && !same(base.cells[k], target.cells[k])) wrong.push(k); }
  const next = new Map(target.objects.map(o => [o.id, o])); for (const o of base.objects) if (!inside(o.tileX, o.tileY) && !same(o, next.get(o.id))) wrong.push(o.id); for (const p of base.prefabs) if (!same(p, target.prefabs.find(q => q.id === p.id))) wrong.push('prefab ' + p.id);
  for (const f of Object.keys(base) as (keyof MapDocumentV3)[]) if (!['cells', 'objects', 'prefabs', 'transitions', 'anchors'].includes(f) && !same(base[f], target[f])) wrong.push('field ' + String(f)); say('everything outside the island unchanged', wrong); }
{ const refusal = terrainPlacementRefusal(base, target); say('terrain rules of the game', refusal ? [JSON.stringify(refusal).slice(0, 500)] : []); }
{ let reach: string[] = []; try { assertMapRecordsReach({ mapId: target.id, revision: target.revision, ...liveMapHeadSource(target, target.revision) }, bootstrapContentRegistry()); } catch (error) { reach = [String(error)]; } say('no drawing or light reaches past the chunk window', reach); }
const terrain = compileMapDocument(terrainDocumentForMapV3(target));
{ const wrong: string[] = []; for (const o of base.objects) if (/^hearth-village-/.test(o.id) && !same(o, target.objects.find(n => n.id === o.id))) wrong.push(o.id); say('homes, shops and their doors where they were', wrong); }

const roads: Tile[][] = [[[110, 444], [110, 438], [113, 438], [113, 430], [149, 430], [149, 434], [153, 434], [153, 446]], [[153, 443], [153, 434], [149, 434], [149, 423], [152, 423], [152, 420], [155, 420], [155, 415], [197, 415], [197, 407], [201, 407]]];
{ const clear = cartRoad(target), wrong: string[] = []; for (const r of roads) { const result = surveyCart(r, clear); if (result.status === 'blocked') wrong.push(JSON.stringify(result, (k, v) => k === 'poses' || k === 'path' ? undefined : v).slice(0, 300)); } for (let x = 150; x <= 153; x++) for (let y = 440; y <= 446; y++) { const c = clear([x, y]); if (c) wrong.push(`turn ${x},${y} ${c}`); } say('cart roads and turning yard', wrong); }

const { walk, collisionObstacles } = createIslandWalker(target), START = [204, 400], from = new Map<string, string | null>([[START.join(','), null]]), queue: number[][] = [START];
for (const [x, y] of queue as [number, number][]) for (const [a, b] of [[0, -1], [1, 0], [0, 1], [-1, 0]] as const) { const k = `${x + a},${y + b}`; if (from.has(k) || !inside(x + a, y + b) || !walk(x, y, a, b) || !walk(x + a, y + b, -a, -b)) continue; from.set(k, `${x},${y}`); queue.push([x + a, y + b]); }
const DOORS: Record<string, number[]> = { inn: [165, 390], store: [191, 402], carpenter: [149, 405], furnisher: [164, 422], smith: [187, 425], guild: [179, 382], 'garden cottage': [123, 379], 'orchard cottage': [112, 427], barn: [117, 454], greenhouse: [142, 454], 'river hut': [151, 377], 'river cottage': [123, 412], farmhouse: [120, 439] };
const HOME: Record<string, string> = { Nell: 'inn', Mara: 'inn', Pip: 'inn', Ellis: 'inn', Fern: 'garden cottage', Bob: 'river cottage', Wren: 'orchard cottage', Ada: 'furnisher', Iona: 'guild', Marlow: 'guild', Rowan: 'carpenter', Fin: 'river hut', Bram: 'smith', Orrin: 'smith', Tavi: 'store', Otto: 'farmhouse' };
const PLACES: Record<string, number[]> = { ...Object.fromEntries(Object.entries(DOORS).map(([n, [x, y]]) => ['door ' + n, [x!, y! + 1]])), ...Object.fromEntries(Object.entries(serviceStops).map(([n, p]) => ['stop ' + n, [...p]])), 'Pip at work': [207, 397], 'Otto at work': [128, 457], 'Fern at work': [125, 381], 'Wren at work': [114, 429], 'Ellis at work': [175, 387], ferry: [204, 400], 'ferry step': [209, 400], 'cart unloading': [199, 406], 'west lane': [129, 405], 'south bridge': [128, 430], 'farm bridge': [133, 456], fountain: [172, 403], lighthouse: [208, 383], 'old tree': [84, 403], 'hollow giant': [186, 441], 'forester camp': [113, 366], lake: [147, 357], 'standing stone clearing': [167, 350], 'fish pier': [217, 394], 'boat yard': [205, 419], sawmill: [148, 396], 'south cove': [175, 457], 'west cove': [88, 420] };
{ const wrong = Object.entries(PLACES).filter(([, p]) => !from.has(p.join(','))).map(([n, p]) => `${n} (${p})`); say('every place reachable with the player\'s hitbox', wrong, `${from.size} walkable tiles, ${collisionObstacles} obstacles`); console.log(`      ${Object.keys(HOME).length} residents x ${Object.keys(PLACES).length} places: all routes join at the ferry landing, both directions tested`); }
{ // nothing solid on a door step, nothing solid on another solid
  const step: string[] = [], both: string[] = [], held = new Map<string, [string, number]>(), names = new Map(target.prefabs.map(p => [p.id, p.placements[0]?.assetName])); for (const o of target.objects) if (inside(o.tileX, o.tileY)) for (const c of mapObjectCollisionCells(target, o)) { if (!c.collisionMask) continue; const k = `${c.tileX},${c.tileY}`, h = held.get(k), n = names.get(o.prefabId) ?? '';
    for (const [d, [x, y]] of Object.entries(DOORS)) if (c.tileX === x && c.tileY > y! && c.tileY <= y! + 2 && !/gate|garden_arch/.test(n)) step.push(`${d}: ${n} ${k}`);
    if (h && (h[1] & c.collisionMask) && !(/boundary/.test(h[0]) && /boundary/.test(n))) both.push(`${n}+${h[0]} ${k}`); held.set(k, [n, (h?.[1] ?? 0) | c.collisionMask]); const i = c.tileY * target.width + c.tileX; if (target.cells[k]?.biome === 'freshwater' && !/bridge|waterwheel|waterfall|shaft/.test(n)) both.push(`${n} in river ${k}`); if (!/searock|shoal|smack|rowboat|boat|trap|bollard|quay|lifebuoy|bridge|crane|slip/.test(n) && terrain.blocked[i] && target.cells[k]?.biome === 'water') both.push(`${n} in sea ${k}`); }
  say('door steps free', step); say('no two solid things in one place', both); }
{ const ids = new Set<string>(), twice: string[] = []; for (const o of target.objects) { if (ids.has(o.id)) twice.push(o.id); ids.add(o.id); } say('ids unique', twice); }
process.exitCode = faults.length ? 1 : 0;
