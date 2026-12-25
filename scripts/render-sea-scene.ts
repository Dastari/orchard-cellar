/** Open water with streams, high waves and ships, drawn by the game's own code on a plain sea.
 * npx tsx scripts/render-sea-scene.ts out.png [kind=stream|swell] [ms] */
import { writeFileSync } from 'node:fs';
import { createCanvas } from '@napi-rs/canvas';
import { StreamWater } from '../packages/engine/src/stream-water.js';
import { buildSeaStreams, streamAt } from '../packages/sim/src/sea-streams.js';
import { HEADING_TURN } from '../packages/sim/src/sailing.js';

const [out = 'sea.png', , ms = '9000'] = process.argv.slice(2), width = 800, height = 450, scale = 2;
const page = createCanvas(width * scale, height * scale), context = page.getContext('2d') as unknown as CanvasRenderingContext2D;
context.fillStyle = '#154c7d'; context.fillRect(0, 0, width * scale, height * scale);
const roads = buildSeaStreams([{ id: 'a', name: 'A', open: true, halfWidth: 8, gain: 300, line: [[-10, 20], [24, 15], [60, 4]] }]);
const water = new StreamWater(() => createCanvas(1, 1) as unknown as HTMLCanvasElement);
const at = (x: number, y: number) => streamAt(roads, { x: Math.round(x * 256), y: Math.round(y * 256) });
// New pictures come a few a frame.
let drawn = 0;
for (let frame = 0; frame < 120; frame += 1) { context.fillRect(0, 0, width * scale, height * scale); drawn = water.draw(context, roads, at, HEADING_TURN * 5 / 8, 0, 0, scale, width, height, Number(ms)); }
console.log({ drawn, kb: Math.round(water.bytes / 1024) });
writeFileSync(out, page.toBuffer('image/png'));
