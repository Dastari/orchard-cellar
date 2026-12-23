/**
 * The door of light in a real place, without a browser: single moments or the frames of a film.
 *   node --import tsx packages/client/magic-lab/portal-film.ts <places> <out folder> moments|frames [day|night|cave] [first second] [last second] [classic|basic|dynamic] [calm]
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import type { PortalPicture } from '@orchard/engine/portal-art';
import { drawOverworldAvatar, type OverworldArt } from '@orchard/engine/overworld-art';
import type { TravelLand } from '@orchard/engine/travel-effects';
import type { Direction } from '@orchard/sim';
import { SOLES, TravelStage, type TravelDoor } from '../src/travel-stage.js';
import { DAY, loadPlace, NIGHT, ready, Scene, type Actor, type LightMode, type Place } from './review.js';

const [places, out, kind, when = 'night', first = '0', last = '40', mode = 'classic', calm] = process.argv.slice(2) as [string, string, 'moments' | 'frames', 'day' | 'night' | 'cave', string?, string?, LightMode?, string?];
const farm = await loadPlace(places, 'farm', when === 'day' ? DAY : { r: NIGHT.r + 6, g: NIGHT.g + 6, b: NIGHT.b + 8 }), cave = await loadPlace(places, 'cave');
/** The far lands of `far-lands.mjs` in the art repository: five with their lodestone, then the same without. */
const strip = await loadImage(`${places}/far-lands.png`), LANDS = ['grass', 'sand', 'fern', 'falls', 'ash'] as const, wide = strip.width / 10;
const window = (land: TravelLand, stone: boolean): PortalPicture => { const canvas = createCanvas(wide, strip.height), g = canvas.getContext('2d'); g.drawImage(strip, -wide * (LANDS.indexOf(land) + (stone ? 0 : 5)), 0); return { width: wide, height: strip.height, x: wide / 2, y: 62, data: g.getImageData(0, 0, wide, strip.height).data as Uint8ClampedArray }; };

/** One door: cast at `cast`, open three seconds later, and people who go or come at their moments. */
export interface Passing { who: string; at: number; look: Actor['look']; from: number; coming?: boolean }
const LIFE = 600, CAST = 60;
function set(place: Place, x: number, y: number, begin: number, passings: Passing[], here: TravelLand, there: TravelLand, picture: PortalPicture, others: Actor[], life = LIFE): Scene {
  const opened = begin + CAST, stage = new TravelStage(), look = (actor: Actor): never => ({ hairKind: 'hair_4_ginger', shirtKind: 'farmer_red', shoesKind: 'brown', pantsKind: 'farmer_blue', ...actor.look }) as never;
  const actors = [...others];
  for (const pass of passings) {
    const go = opened + pass.at, walk = 26, side = Math.sign(pass.from) || 1, startX = x + pass.from, foot = y + SOLES, start = pass.coming ? go : go - walk;
    const actor: Actor = { id: pass.who, x: startX, y: foot + 14, facing: 'up', look: pass.look, at: tick => {
      if (pass.coming) { const p = Math.max(0, Math.min(1, (tick - go - 14) / walk)); return { x: x + pass.from * p, y: foot + 1 + 17 * p, facing: p >= 1 ? 'down' : p > 0 ? (Math.abs(pass.from) > 20 ? side > 0 ? 'right' : 'left' : 'down') as Direction : 'down', moving: p > 0 && p < 1 }; }
      const p = Math.max(0, Math.min(1, (tick - start) / walk)); return { x: startX + (x - startX) * Math.min(1, p * 1.35), y: foot + 15 - 14 * Math.max(0, p - .35) / .65, facing: (p > 0 && p < .74 && Math.abs(pass.from) > 12 ? side > 0 ? 'left' : 'right' : 'up') as Direction, moving: p > 0 && p < 1 };
    }, alpha: tick => pass.coming ? tick >= go + 14 ? 1 : 0 : tick < go ? 1 : 0 };
    actors.push(actor);
    Object.assign(actor, { shift: () => stage.shift({ id: pass.who, kind: 'door', coming: pass.coming === true, start: go, ticks: 14, side: -side, x, y: foot + 1, door: 1,
      draw: (context, sx, sy, scale) => { drawOverworldAvatar(context, {} as OverworldArt, sx, sy + SOLES, pass.coming ? 'down' : 'up', false, 0, 0, 0, scale, null, null, look(actor), 'empty', 0); } }), go });
  }
  const scene = new Scene(place, actors, [], undefined, mode as LightMode);
  const doors = (tick: number): TravelDoor[] => tick < begin || tick >= opened + life ? [] : [{ id: 1, x, y, begun: begin, opened, cast: tick < opened, closes: opened + life, here, there, picture }];
  scene.more = { update: (tick, view) => {
    for (const actor of actors as (Actor & { shift?: () => void; go?: number })[]) if (actor.shift && tick >= actor.go!) { actor.shift(); delete actor.shift; }
    stage.update({ tick, doors: doors(tick), viewerX: actors[0]!.at?.(tick).x ?? actors[0]!.x, viewerY: actors[0]!.y, centreX: view.x + view.width / 2, centreY: view.y + view.height / 2, calm: calm === 'calm', ambient: place.ambient, project: () => 0 });
  }, enqueue: stage.enqueue.bind(stage), pushLights: stage.pushLights.bind(stage), compose: stage.compose.bind(stage) };
  return scene;
}
const LOOKS: Actor['look'][] = [{ hairKind: 'hair_2_black', shirtKind: 'farmer_blue' }, { hairKind: 'hair_4_ginger', shirtKind: 'farmer_green' }, { hairKind: 'hair_1_brown', shirtKind: 'farmer_blue' }, {}] as never;
const there = (process.env.THERE ?? 'ash') as TravelLand, inCave = when === 'cave', place = inCave ? cave : farm, spot = inCave ? { x: 104, y: 96 } : { x: 168, y: 134 };
const mage: Actor = { id: 'mage', x: spot.x - 34, y: spot.y + 22, facing: 'right', held: 'ash_staff', ...(calm === 'walk' ? {} : {}), at: tick => { const t = Math.max(0, Math.min(1, (tick - 330) / 70)), back = Math.max(0, Math.min(1, (tick - 420) / 70)); return { x: spot.x - 34 + 76 * (t - back), y: spot.y + 22, facing: t > 0 && t < 1 || back === 0 && t < 1 ? 'right' : back > 0 && back < 1 ? 'left' : 'right', moving: t > 0 && t < 1 || back > 0 && back < 1 }; } };
const passings: Passing[] = inCave ? [{ who: 'a', at: 70, look: LOOKS[0], from: 30, coming: true }, { who: 'b', at: 130, look: LOOKS[1], from: -34, coming: true }] : [{ who: 'a', at: 70, look: LOOKS[0], from: 40 }, { who: 'b', at: 130, look: LOOKS[1], from: 22 }, { who: 'c', at: 170, look: LOOKS[2], from: -26, coming: true }];
const scene = set(place, spot.x, spot.y, 8, passings, inCave ? 'ash' : 'grass', inCave ? 'grass' : there, window(inCave ? 'grass' : there, !inCave), [mage]);
await ready(scene.actors);
const view = process.env.CLOSE ? { x: spot.x - 46, y: spot.y - 56, width: 92, height: 76 } : { x: spot.x - 84, y: spot.y - 78, width: 168, height: 116 };
mkdirSync(out, { recursive: true });
if (kind === 'moments') {
  // The ticks after the door has opened that tell the whole story.
  const wanted = process.env.AT ? process.env.AT.split(',').map(Number).map(t => t + 68) : [-30, -6, 2, 6, 10, 13, 15, 18, 22, 40, 72, 76, 80, 90, 176, 320, 510, 556, 580, 587, 592, 597, 601, 606, 614, 625].map(t => t + 68), cols = Number(process.env.COLS ?? 5), zoom = Number(process.env.ZOOM ?? 1), sheet = createCanvas(cols * (view.width * 2 * zoom + 6), Math.ceil(wanted.length / cols) * (view.height * 2 * zoom + 6)), g = sheet.getContext('2d');
  let tick = 0, n = 0; for (const want of wanted) { for (; tick < want - .01; tick = Math.min(want, tick + (want - tick > 30 ? 5 : 1))) scene.draw(tick, view, 1); const canvas = scene.draw(want + .001, view, 2); tick = want + .01; const px = n % cols * (view.width * 2 * zoom + 6), py = Math.floor(n / cols) * (view.height * 2 * zoom + 6); g.imageSmoothingEnabled = false; g.drawImage(canvas, px, py, canvas.width * zoom, canvas.height * zoom); g.fillStyle = '#fff'; g.font = '14px sans-serif'; g.fillText(`${((want - 68) / 20).toFixed(2)} s`, px + 6, py + 16); n += 1; }
  writeFileSync(`${out}/portal-${when}-${mode}.png`, sheet.toBuffer('image/png'));
} else {
  const from = Number(first) * 30, to = Number(last) * 30;
  for (let i = 0; i < to; i += 1) { const tick = i * 2 / 3; if (i < from - 45 && i % 6) continue; const canvas = scene.draw(tick, view, i < from ? 1 : 2); if (i < from) continue; const big = createCanvas(view.width * 6, view.height * 6), g = big.getContext('2d'); g.imageSmoothingEnabled = false; g.drawImage(canvas, 0, 0, big.width, big.height); writeFileSync(`${out}/${String(i).padStart(5, '0')}.png`, await big.encode('png')); }
}
