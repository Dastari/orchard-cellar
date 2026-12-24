/** Six ships in open water, drawn by the game's own code: at rest, slow, fast and in turns. nice npx tsx scripts/render-ship-water.ts out.png */
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { SLOOP_ART, shipLayers, type ShipPose } from '../packages/engine/src/ship-art.js';
import { ShipWater, type Hull } from '../packages/engine/src/ship-water.js';

const hull: Hull = { footprints: SLOOP_ART.headings.map(({ footprint }) => footprint), speed: 180 }, WIDTH = 520, HEIGHT = 400, FRAME = 16, FRAMES = 160;
const shots = [{ go: 0, turn: 0, heading: 5, sails: 0 }, { go: .5, turn: 0, heading: 4, sails: 1 }, { go: 1, turn: 0, heading: 3, sails: 2 }, { go: 1, turn: 0, heading: 9, sails: 2 }, { go: 1, turn: 1.1, heading: 6, sails: 2 }, { go: 1, turn: -1.1, heading: 14, sails: 2 }] as const;
const page = createCanvas(WIDTH * 3, HEIGHT * 2), sheet = page.getContext('2d');
for (const [nth, { go, turn, heading: start, sails }] of shots.entries()) {
  const water = new ShipWater(() => createCanvas(1, 1) as unknown as HTMLCanvasElement), canvas = createCanvas(WIDTH, HEIGHT), context = canvas.getContext('2d');
  let x = 0, y = 0, heading: number = start, angle = start / 16 * Math.PI * 2 - Math.PI / 2 - turn * 2;
  context.fillStyle = '#195a94';
  for (let frame = 0; frame <= FRAMES; frame += 1) {
    const now = 1_000 + frame * FRAME, way = hull.speed * go * FRAME / 1_000;
    angle += turn * 2 / FRAMES; x += Math.cos(angle) * way; y += Math.sin(angle) * .8 * way;
    heading = (Math.round((angle + Math.PI / 2) / (Math.PI * 2) * 16) % 16 + 16) % 16;
    water.note({ id: 'ship', x, y, heading, sails, hull }, now);
    context.fillRect(0, 0, WIDTH, HEIGHT);
    water.draw(context as unknown as CanvasRenderingContext2D, x - WIDTH / 4, y - HEIGHT / 4, 2, WIDTH / 2, HEIGHT / 2, now, () => true);
  }
  const pose: ShipPose = { heading, sails, side: 'starboard', anchor: 'up', moving: go > 0, loaded: true, seconds: 0 };
  const image = await loadImage(fileURLToPath(new URL(`../packages/assets/detail/village/${SLOOP_ART.headings[heading]!.asset}.hd2.png`, import.meta.url)));
  for (const layer of shipLayers(SLOOP_ART, pose, false)) {
    if (layer === 'helm') continue;
    const [left, top, width, height, toX, toY] = layer;
    context.drawImage(image, left * 2, top * 2, width * 2, height * 2, WIDTH / 2 + toX * 2, HEIGHT / 2 + toY * 2, width * 2, height * 2);
  }
  sheet.drawImage(canvas, nth % 3 * WIDTH, Math.floor(nth / 3) * HEIGHT);
}
writeFileSync(process.argv[2] ?? 'ship-water.png', page.toBuffer('image/png'));
