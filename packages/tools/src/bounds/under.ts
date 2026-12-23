/** The part of every tall drawing above people's heads, written into object-bounds.json.
 *
 *   npx tsx src/bounds/under.ts <asset> [<asset>...]   prints the area measured from the drawing
 */
import { drawnFoot, SpritePixels } from './pixels.js';
import { everyFrame } from './hiding.js';

/** Rows above the anchor that stay solid: the trunk or the foot of a wall. */
const SOLID_ROWS = 14;
const pictures = new SpritePixels();
for (const asset of process.argv.slice(2)) {
  const bodies = everyFrame(pictures, asset).flatMap(frame => drawnFoot(frame)?.body ?? []);
  if (bodies.length === 0) { console.error(`${asset}: there is no such drawing`); process.exitCode = 1; continue; }
  const area = [Math.floor(Math.min(...bodies.map(b => b.left))), Math.floor(Math.min(...bodies.map(b => b.top))), Math.ceil(Math.max(...bodies.map(b => b.right))), -SOLID_ROWS];
  console.log(`${asset} ${JSON.stringify(area)}`);
}
