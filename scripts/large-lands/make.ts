/**
 * Drafts the ground of one or more zones together, checks it, and writes it as a map file for a trial world. Nothing goes live from here.
 *   npx tsx scripts/large-lands/make.ts <zones.json> <out directory> <zone id>=<ground of the zone.json> …
 * Writes map.json (its corner in the land is in draft.json), draft.json with the faults, and plain.png: one colour a tile, to see the shape at a glance.
 * Exit code 3 when a fault other than `drawing` is left.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createCanvas } from '@napi-rs/canvas';
import { serializeMapDocumentV3 } from '@orchard/sim';
import { checkDraft } from './check.js';
import { draftLand } from './draft.js';
import { steinsengWaters } from './steinseng.js';
import { readPlan, readZoneGround } from './plan.js';

const [planFile, outArg, ...zoneArgs] = process.argv.slice(2), grounds = new Map(zoneArgs.filter(arg => arg !== '--steinseng').map((arg) => { const [id = '', file = ''] = arg.split('='); return [id, readZoneGround(file)] as const; })), zoneIds = [...grounds.keys()], out = resolve(outArg!), plan = readPlan(planFile!); mkdirSync(out, { recursive: true });
let began = Date.now(); const lap = () => { const ms = Date.now() - began; began = Date.now(); return ms; };
const draft = draftLand(plan, grounds, undefined, zoneArgs.includes('--steinseng') ? steinsengWaters : undefined), drafted = lap(), { faults, reached, walkable } = checkDraft(plan, zoneIds, draft), checked = lap(), { document, box } = draft, { width, height } = document;
writeFileSync(join(out, 'map.json'), serializeMapDocumentV3(document));
writeFileSync(join(out, 'draft.json'), JSON.stringify({ zones: zoneIds, box, walkable, notes: draft.notes, faults, crossings: Object.fromEntries(draft.crossings) }));
const COLOURS: Readonly<Record<string, readonly number[]>> = { desert: [215, 165, 95], swamp: [95, 115, 70], jungle: [50, 130, 60], mushroom: [130, 100, 160], volcanic: [90, 75, 75], snow: [205, 215, 230], ethereal: [150, 170, 200], desolate: [150, 140, 120] };
const family = (cell: { readonly parts?: readonly object[] }): string => String((cell.parts?.[0] as { family?: string } | undefined)?.family);
const SIZE = width > 900 ? 1 : 2, canvas = createCanvas(width * SIZE, height * SIZE), context = canvas.getContext('2d'); context.fillStyle = '#1d4f7a'; context.fillRect(0, 0, canvas.width, canvas.height);
for (const [key, cell] of Object.entries(document.cells)) {
  const [x, y] = key.split(',').map(Number) as [number, number], has = (slot: string) => cell.parts?.some((part) => part.slot.startsWith(slot)) === true, level = cell.elevation ?? 0;
  const [r, g, b] = has('path:boards') ? [150, 90, 40] : cell.biome === 'waterfall' ? [255, 255, 255] : cell.surface === 'water' ? [60, 140, 190] : has('path:') ? [205, 170, 110] : has('forest') ? [25, 70, 35] : cell.biome === 'beach' ? [225, 210, 150] : COLOURS[family(cell)] ?? [100, 150, 70];
  const light = 1 + (level - 2) * .07, dim = cell.surface !== 'water' && !has('forest') && reached[y * width + x] !== 1 ? .72 : 1; context.fillStyle = `rgb(${[r, g, b].map((v) => Math.min(255, Math.round(v! * light * dim))).join()})`; context.fillRect(x * SIZE, y * SIZE, SIZE, SIZE);
}
context.fillStyle = '#ff2222'; for (const { lowerTileX, lowerTileY } of document.transitions) context.fillRect(lowerTileX * SIZE, lowerTileY * SIZE, SIZE, SIZE);
context.strokeStyle = '#ff00ff'; for (const { kind, tileX, tileY } of faults) if (kind !== 'drawing') context.strokeRect((tileX - box.left) * SIZE - 4, (tileY - box.top) * SIZE - 4, 10, 10);
writeFileSync(join(out, 'plain.png'), canvas.toBuffer('image/png'));
const count = new Map<string, number>(); for (const { kind, what } of faults) { const name = `${kind}: ${what}`; count.set(name, (count.get(name) ?? 0) + 1); }
console.log(JSON.stringify({ box, cells: Object.keys(document.cells).length, walkable, draftMs: drafted, checkMs: checked, notes: draft.notes })); for (const [name, times] of count) console.log(`${times} x ${name}`);
process.exitCode = faults.some(({ kind }) => kind !== 'drawing') ? 3 : 0;
