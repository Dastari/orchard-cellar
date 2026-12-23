/**
 * Blink, Hearth Recall, Mark and Recall in a real place, without a browser: single moments or the frames of a film.
 *   node --import tsx packages/client/magic-lab/ways-film.ts <places> <out folder> moments|frames blink|down|hearth|home|mark|recall [day|night] [land]
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { createCanvas } from '@napi-rs/canvas';
import { drawOverworldAvatar, type OverworldArt } from '@orchard/engine/overworld-art';
import { BLINK_PASSAGE, HEARTH_DOOR, HEARTH_SPELL, HEARTH_TICKS, homeEffect } from '@orchard/engine/travel-ways';
import { MARK_SPELL, MARK_TICKS, RECALL_SPELL, RECALL_TICKS, recallEffect } from '@orchard/engine/travel-memory';
import { passageEffect, type TravelLand } from '@orchard/engine/travel-effects';
import type { Direction } from '@orchard/sim';
import { SOLES, TravelStage, type TravelAir, type TravelShift } from '../src/travel-stage.js';
import { DAY, loadPlace, NIGHT, ready, Scene, type Actor } from './review.js';

const [places, out, kind, what, when = 'night', land = 'sand'] = process.argv.slice(2) as [string, string, 'moments' | 'frames', 'blink' | 'down' | 'hearth' | 'home' | 'mark' | 'recall', 'day' | 'night' | undefined, TravelLand | undefined];
const place = await loadPlace(places, 'farm', when === 'day' ? DAY : { r: NIGHT.r + 6, g: NIGHT.g + 6, b: NIGHT.b + 8 }), look = { hairKind: 'hair_2_black', shirtKind: 'farmer_blue', shoesKind: 'brown', pantsKind: 'farmer_blue' };
const AT = 20, x = 150, y = 140, blinks = what === 'blink' || what === 'down', dx = what === 'blink' ? 48 : 0, dy = what === 'down' ? 48 : 0, facing: Direction = what === 'down' || what === 'mark' || what === 'recall' ? 'down' : 'right', gone = what === 'hearth' ? AT + HEARTH_TICKS : what === 'recall' ? AT + RECALL_TICKS : AT, stage = new TravelStage();
const later = (tick: number): boolean => what === 'home' ? tick >= AT + 14 : blinks && tick >= AT + 9;
const mage: Actor = { id: 'mage', x, y, facing, look, held: 'ash_staff', at: tick => ({ x: x + (later(tick) ? dx : 0), y: y + (later(tick) ? dy : 0), facing, moving: false }), alpha: tick => (what === 'mark' || what !== 'home' && tick < (blinks ? AT : gone - 12) || later(tick) ? 1 : 0) } as never;
const scene = new Scene(place, [mage], [], undefined, 'classic');
const shift = (id: string, more: Partial<TravelShift>): TravelShift => ({ id, kind: 'blink', coming: false, start: AT, ticks: 8, side: 1, x, y, draw: (context, sx, sy, scale) => { drawOverworldAvatar(context, {} as OverworldArt, sx, sy + SOLES, facing, false, 0, 0, 0, scale, null, null, look as never, 'ash_staff', 0); }, ...more });
let begun = false;
const airs = (tick: number): TravelAir[] => {
  const soles = { soleX: x, soleY: y - SOLES, own: true } as const;
  if (blinks) return tick < AT ? [] : [{ key: 'b', effect: BLINK_PASSAGE, ...soles, x: x + dx, y: y + dy - SOLES, start: AT, done: AT }];
  if (what === 'mark') return tick < AT ? [] : [{ key: 'm', effect: MARK_SPELL, ...soles, x, y: y - SOLES, start: AT, done: tick < AT + MARK_TICKS ? -1 : AT + MARK_TICKS }];
  if (what === 'recall') return tick < AT ? [] : tick < gone ? [RECALL_SPELL, recallEffect(land)].map((effect, i) => ({ key: `r${i}`, effect, ...soles, x, y: y - SOLES, start: AT, done: -1 })) : [{ key: 'p', effect: passageEffect('grass', false), ...soles, x, y: y - SOLES, start: gone, done: gone }];
  const list: TravelAir[] = []; if (what === 'hearth' && tick < gone) list.push({ key: 'c', effect: HEARTH_SPELL, ...soles, x: x + HEARTH_DOOR / 2, y: y - SOLES, start: AT, done: -1 });
  if (tick >= gone) list.push({ key: 'p', effect: homeEffect(what === 'home'), ...soles, x: x + HEARTH_DOOR / 2, y: y - SOLES, start: gone, done: gone }); return list;
};
scene.more = { update: (tick, view) => {
  if (what !== 'mark' && !begun && tick >= (what === 'hearth' || what === 'recall' ? gone - 12 : AT)) {
    begun = true;
    if (blinks) { const side = Math.sign(dx), down = Math.sign(dy); stage.shift(shift('0', { side, down })); for (const i of [1, 2]) stage.shift(shift(`${i}`, { kind: 'ghost', x: x + dx * i / 3, y: y + dy * i / 3, start: AT + i - 1, ticks: 12, side, down })); stage.shift(shift('mage', { coming: true, ticks: 9, x: x + dx, y: y + dy, side: -side, down: -down })); }
    else if (what === 'recall') stage.shift(shift('mage', { kind: 'rise', start: gone - 12, ticks: 12 })); else if (what === 'hearth') stage.shift(shift('mage', { start: gone - 12, ticks: 12, warm: true })); else stage.shift(shift('mage', { coming: true, ticks: 14, warm: true }));
  }
  stage.update({ tick, doors: [], airs: airs(tick), viewerX: x, viewerY: y, centreX: view.x + view.width / 2, centreY: view.y + view.height / 2, calm: false, ambient: place.ambient, project: () => 0 });
}, enqueue: stage.enqueue.bind(stage), pushLights: stage.pushLights.bind(stage), compose: stage.compose.bind(stage) };
await ready(scene.actors);
const wide = what === 'mark' || what === 'recall', view = { x: x - (wide ? 72 : 44), y: y - (wide ? 76 : 62), width: wide ? 144 : 124, height: what === 'down' || wide ? 120 : 84 }; mkdirSync(out, { recursive: true });
if (kind === 'moments') {
  const wanted = (what === 'mark' ? [2, 10, 20, 34, 48, 58, 60, 62, 65, 70, 78, 90] : what === 'recall' ? [3, 20, 45, 70, 95, 108, 113, 117, 120, 122, 126, 136] : blinks ? [-4, 1, 2, 3, 4, 5, 6, 8, 10, 14, 18, 24] : what === 'home' ? [0, 2, 4, 6, 8, 11, 14, 17, 20, 24, 32, 40] : [4, 30, 70, 110, 140, 150, 154, 157, 160, 163, 168, 180]).map(t => t + AT), cols = 4, sheet = createCanvas(cols * (view.width * 3 + 6), Math.ceil(wanted.length / cols) * (view.height * 3 + 6)), g = sheet.getContext('2d'); g.imageSmoothingEnabled = false;
  let tick = 0; wanted.forEach((want, n) => { for (; tick < want; tick += 1) scene.draw(tick, view, 1); const canvas = scene.draw(want + .001, view, 2), px = n % cols * (view.width * 3 + 6), py = Math.floor(n / cols) * (view.height * 3 + 6); g.drawImage(canvas, px, py, view.width * 3, view.height * 3); g.fillStyle = '#fff'; g.font = '14px sans-serif'; g.fillText(`${((want - AT) / 20).toFixed(2)} s`, px + 6, py + 16); });
  writeFileSync(`${out}/${what}-${when}.png`, sheet.toBuffer('image/png'));
} else for (let i = 0; i < (gone + 60) * 1.5; i += 1) { const canvas = scene.draw(i * 2 / 3, view, 2), big = createCanvas(view.width * 6, view.height * 6), g = big.getContext('2d'); g.imageSmoothingEnabled = false; g.drawImage(canvas, 0, 0, big.width, big.height); writeFileSync(`${out}/${String(i).padStart(5, '0')}.png`, await big.encode('png')); }
