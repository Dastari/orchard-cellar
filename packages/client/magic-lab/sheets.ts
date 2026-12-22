/**
 * Contact sheets and films of the proposed spells, for the owner to choose from before any of them is built.
 *   node --import tsx packages/client/magic-lab/sheets.ts <art/hd> <places> <out folder> <sheet|film> <school[:spell]> [classic|basic|dynamic] [file with the painter to compare with]
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { createCanvas, type Canvas, type SKRSContext2D } from '@napi-rs/canvas';
import { enlarge, ready, Scene, type LightMode } from './review.js';
import { samples, spot, START, type Sample } from './samples.js';

const [art, places, out, kind, wanted, mode = 'classic', earlier] = process.argv.slice(2) as [string, string, string, 'sheet' | 'film', string, LightMode, string?];
const [school, only] = wanted.split(':'), all = await samples(art, places), list = all.samples.filter(sample => sample.school === school && (!only || sample.id === only));
const W = 168, H = 116, GAP = 6, SMALL = { w: W * 2, h: H * 2 }, HERO = { w: W * 4, h: H * 4 }, HEAD = 58, TITLES: Record<string, string> = { 'before-after': 'The three spells in the game: before and after', fire: 'Fire', lightning: 'Lightning', frost: 'Frost', 'mend-ward': 'Mend and Ward', travel: 'Travel', dark: 'Dark (ichor)' };
type Old = NonNullable<Scene['old']>;
const old: Old | undefined = earlier ? (await import(earlier) as { old: Old }).old : undefined;
async function scene(sample: Sample, place: 'farm' | 'cave', before = false): Promise<{ draw: (tick: number, scale?: number) => Canvas }> {
  const at = spot(sample, place), set = sample.set(at, place); await ready(set.actors);
  const view = set.view ?? { x: at.x - 42, y: at.y - 82, width: W, height: H };
  const stage = new Scene(all[place], set.actors, set.casts, new Map(sample.effects.map(effect => [effect.id, effect])), mode, false, before ? old : undefined, set.points);
  return { draw: (tick, scale = 2) => stage.draw(tick, view, scale) };
}
/** Plays up to the last wanted tick, as the game would, and keeps the wanted pictures. */
async function shots(sample: Sample, place: 'farm' | 'cave', ticks: readonly number[], before = false): Promise<Map<number, Canvas>> {
  const { draw } = await scene(sample, place, before), kept = new Map<number, Canvas>(), last = Math.max(...ticks); let tick = 0;
  while (tick <= last) { const next = Math.min(...ticks.filter(t => t > tick - .001 && !kept.has(t))); const now = next < tick + .667 ? next : tick, canvas = draw(now); if (now === next) kept.set(next, canvas); tick = now === next ? now + .001 : tick + .667; if (kept.size === new Set(ticks).size) break; }
  return kept;
}
const say = (g: SKRSContext2D, text: string, x: number, y: number, size: number, colour: string): number => { g.font = `${size > 24 ? 'bold ' : ''}${Math.round(size * .9)}px "DejaVu Sans"`; g.fillStyle = colour; g.fillText(text, x, y); return g.measureText(text).width; };
if (kind === 'sheet') {
  const rows = list.flatMap(sample => old ? [{ sample, before: true }, { sample, before: false }] : [{ sample, before: false }]), width = GAP * 4 + HERO.w * 2 + SMALL.w * 3 + GAP * 2, block = HEAD + HERO.h + 14;
  const sheet = createCanvas(width, 78 + rows.length * block), g = sheet.getContext('2d'); g.fillStyle = '#12100f'; g.fillRect(0, 0, sheet.width, sheet.height);
  const used = say(g, TITLES[school!]!, 14, 46, 36, '#f6e7c1');
  say(g, 'Left and right: enlarged, at night on the farm and in a cave. Middle: six moments at the size of the game.', 40 + used, 44, 20, '#a79a7f');
  for (const [index, { sample, before }] of rows.entries()) {
    const top = 78 + index * block, at = Math.round(sample.hero * 100) / 100, [farm, cave] = await Promise.all([shots(sample, 'farm', [...sample.ticks, at], before), shots(sample, 'cave', [at], before)]);
    g.fillStyle = '#1d1917'; g.fillRect(0, top, width, HEAD - 6);
    let x = 14 + say(g, `${sample.name}${old ? before ? ': before' : ': after' : ''}`, 14, top + 36, 28, before ? '#9a8f7c' : '#ffd98a') + 22;
    if (!before) x += say(g, sample.text, x, top + 35, 20, '#e3d6b8') + 22; if (sample.extra) say(g, '(not in the spellbook list)', x, top + 35, 20, '#c98a5c');
    const y = top + HEAD; g.imageSmoothingEnabled = false; g.drawImage(enlarge(farm.get(at)!, 2), GAP, y);
    sample.ticks.forEach((tick, k) => { const px = GAP * 2 + HERO.w + k % 3 * (SMALL.w + GAP), py = y + Math.floor(k / 3) * (SMALL.h); g.drawImage(farm.get(tick)!, px, py, SMALL.w, SMALL.h - (k > 2 ? 0 : 2)); g.fillStyle = 'rgba(10,8,8,.72)'; g.fillRect(px, py, 58, 20); say(g, `${(Math.max(0, tick - START) / 20).toFixed(2)} s`, px + 6, py + 15, 14, '#e3d6b8'); });
    g.drawImage(enlarge(cave.get(at)!, 2), GAP * 2 + HERO.w + 3 * (SMALL.w + GAP), y);
  }
  mkdirSync(out, { recursive: true }); writeFileSync(`${out}/${only ? `${school}-${only}` : school}.png`, sheet.toBuffer('image/png'));
} else {
  // Real speed: 30 pictures a second, 20 ticks a second. Night and cave side by side.
  const folder = `${out}/frames-${school}`; mkdirSync(folder, { recursive: true }); let n = 0; const wide = W * 4 * 2 + GAP * 3, tall = H * 4 + HEAD + GAP;
  for (const sample of list) for (const before of old ? [true, false] : [false]) {
    const [farm, cave] = await Promise.all([scene(sample, 'farm', before), scene(sample, 'cave', before)]);
    for (let tick = 0; tick < sample.length; tick += 2 / 3) {
      const frame = createCanvas(wide + wide % 2, tall + tall % 2), g = frame.getContext('2d'); g.fillStyle = '#12100f'; g.fillRect(0, 0, frame.width, frame.height); g.imageSmoothingEnabled = false;
      const used = say(g, `${sample.name}${old ? before ? ': before' : ': after' : ''}`, 14, 38, 28, before ? '#9a8f7c' : '#ffd98a'); if (sample.extra) say(g, '(not in the spellbook list)', used + 34, 37, 18, '#c98a5c');
      for (const [k, one] of [farm, cave].entries()) g.drawImage(one.draw(tick), GAP + k * (HERO.w + GAP), HEAD, HERO.w, HERO.h);
      writeFileSync(`${folder}/${String(n).padStart(5, '0')}.png`, await frame.encode('png')); n += 1;
    }
  }
  console.log(`${school}: ${n} frames`);
}
