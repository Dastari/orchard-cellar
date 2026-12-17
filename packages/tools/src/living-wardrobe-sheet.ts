// From repo root: npx tsx packages/tools/src/living-wardrobe-sheet.ts /tmp/wardrobe.png
import { writeFileSync } from 'node:fs';
import { createCanvas } from '@napi-rs/canvas';
import { directions, people, renderIdle, resolveLook, scenarios } from './living-wardrobe.js';

const destination = process.argv[2];
if (!destination) throw new Error('Supply an output PNG path');
const sheet = createCanvas(884, 146 + people.length * scenarios.length * 108);
const ctx = sheet.getContext('2d');
ctx.imageSmoothingEnabled = false;
ctx.fillStyle = '#172530';
ctx.fillRect(0, 0, sheet.width, sheet.height);
function label(text: string, x: number, y: number, size = 15, colour = '#dae8e3') {
  ctx.fillStyle = colour;
  ctx.font = 'bold ' + size + 'px sans-serif';
  ctx.fillText(text, x, y);
}
label('Willowharbour   /   Wardrobe study', 24, 35, 24);
label('IDLE   01    •    4×', 708, 34);
['Identity', 'Portrait', 'Down', 'Right', 'Up', 'Left', '1×'].forEach((title, i) =>
  label(title, [24, 202, 344, 467, 599, 724, 827][i]!, 71),
);
let y = 84;
for (const person of people) {
  for (const scenario of scenarios) {
    const layers = resolveLook(person, scenario);
    ctx.fillStyle = person === people[0] ? '#e1cba9' : '#afcec6';
    ctx.fillRect(12, y, 860, 105);
    label(person.name, 26, y + 44, 20, '#172530');
    label(scenario.label, 26, y + 69, 15, '#354650');
    const front = renderIdle(layers, 'down');
    ctx.fillStyle = '#f7ebcf';
    ctx.fillRect(189, y + 5, 96, 96);
    ctx.drawImage(front, 6, 10, 19, 19, 189, y + 5, 95, 95);
    directions.forEach((direction, i) => {
      const body = direction === 'down' ? front : renderIdle(layers, direction);
      ctx.drawImage(body, 0, 9, 32, 26, 302 + i * 126, y, 128, 104);
    });
    ctx.drawImage(front, 820, y + 31);
    y += 108;
  }
}
label(
  'Sleep uses everyday separates. Dedicated nightwear and a lying pose are missing from this rig.',
  22,
  y + 23,
);
label('Mara retains her authored work sprite. Closed helmets hide hair and face.', 22, y + 46);
writeFileSync(destination, sheet.toBuffer('image/png'), { flag: 'wx' });
