/** The Sea Chart as somebody sees it who has sailed the given way. Land comes from a module with `cellAt(x, y)`.
 * npx tsx scripts/render-sea-chart.ts out.png land.mjs [width] [height] [new|some|all] */
import { writeFileSync } from 'node:fs';
import { createCanvas } from '@napi-rs/canvas';
import seas from '../packages/assets/content/seas.json' with { type: 'json' };
import { chartFrame, LAND_SEEN, NOT_SEEN, paintSeaChart, WATER_SEEN } from '../packages/client/src/sea-chart-sheet.js';
import { drawStream, seaKnown, streamMark, waterPiece, waterSeen, type SeaMark } from '../packages/sim/src/sea-chart.js';
import { buildSea } from '../packages/sim/src/sea-streams.js';
import { parseSeaFields } from '../packages/sim/src/content/sea-definition.js';

const [out = 'chart.png', landFrom, wide = '760', high = '580', what = 'some'] = process.argv.slice(2), width = Number(wide), height = Number(high);
const { cellAt } = await import(landFrom!) as { cellAt: (x: number, y: number) => string };
const sea = buildSea(parseSeaFields(seas[0] as unknown as Record<string, unknown>)), marks: SeaMark[] = [], way: [number, number][] = [];
const go = (points: readonly (readonly [number, number])[]): void => points.slice(1).forEach(([x, y], at) => { const [fromX, fromY] = points[at]!; for (let step = 0; step <= 100; step += 1) way.push([fromX + (x - fromX) * step / 100, fromY + (y - fromY) * step / 100]); });
go(what === 'new' ? [[232, 390], [238, 380]] : [[232, 390], [240, 420], [246, 360], [256, 318], [260, 285], [330, 264], [428, 261], ...(what === 'all' ? [[510, 250], [612, 230], [596, 196], [420, 228], [276, 242], [226, 356], [240, 520], [400, 590]] as const : [])]);
for (const [x, y] of way) marks.push(...waterSeen(waterPiece({ x: x * 256, y: y * 256 })));
for (const id of what === 'new' ? [] : what === 'all' ? ['north_road', 'cinder_road', 'homeward_road'] : ['north_road']) marks.push({ mark: streamMark(id), bits: drawStream(0n) });
const known = seaKnown(sea, marks), remembered = new Uint8Array(832 * 832);
for (const [px, py] of way) for (let y = -26; y <= 26; y += 1) for (let x = -26; x <= 26; x += 1) if (x * x + y * y < 26 * 26) { const tx = Math.floor(px + x), ty = Math.floor(py + y); if (tx >= 0 && ty >= 0 && tx < 832 && ty < 832) remembered[ty * 832 + tx] = 1; }
const seen = (x: number, y: number): number => x < 0 || y < 0 || x >= 832 || y >= 832 || remembered[y * 832 + x] === 0 ? NOT_SEEN : cellAt(x, y) === 'water' ? WATER_SEEN : LAND_SEEN;
const frame = chartFrame(width, height, known, { x: 232, y: 390 }, null), started = performance.now(), data = paintSeaChart(frame, { ...known, seen });
console.log({ ms: Math.round(performance.now() - started), frame });
const page = createCanvas(width, height), context = page.getContext('2d'), image = context.createImageData(width, height); image.data.set(data); context.putImageData(image, 0, 0);
writeFileSync(out, page.toBuffer('image/png'));
