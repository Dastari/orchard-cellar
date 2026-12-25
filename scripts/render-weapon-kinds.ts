/**
 * Every kind of weapon at work, as moving pictures: a figure, the blow with its trail, and a practice dummy, looking to all four sides.
 * Drawn by the painter of the game with the times of the content (wiki: Systems/Weapon Kinds).
 *
 *   npx tsx scripts/render-weapon-kinds.ts [kind | kind=item ...]
 *
 * Writes `output/weapon-kinds/<kind>.gif` and a film strip `<kind>.png` of the sides right and down (git-ignored). `--strip` makes only the strip.
 */
import { createCanvas, ImageData, loadImage } from '@napi-rs/canvas';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { drawOverworldArrow, drawOverworldStone, type OverworldArt } from '@orchard/engine/overworld-art';
import { drawThrownKnife } from '@orchard/engine/thrown-knife';
import { bootstrapContentRegistry, type Direction } from '@orchard/sim';
import type { WeaponBlow } from '@orchard/sim/blows';
import { blowAction, type SeenMove } from '@orchard/sim/weapon-kinds';
import { actorPose, carriedLook, composeFigure, FIGURE_FOOT, FIGURE_SIZE, facesLeft, figureLayers, wornItemLook, type ActorMotion, type WardrobeLook } from '@orchard/ui/wardrobe';
import { localWardrobe } from '@orchard/ui/wardrobe/testing';
import { blowView, drawBlowTrail, drawHitSparks, drawReadyGlint } from '../packages/client/src/blow-trails.js';
import { encodeGif } from './gif.js';

Object.assign(globalThis, { ImageData, document: { createElement: () => createCanvas(1, 1) } });
const output = new URL('../output/weapon-kinds/', import.meta.url); await mkdir(output, { recursive: true });
const registry = bootstrapContentRegistry(), art = await localWardrobe(256 * 1024 * 1024), wardrobe = art.wardrobe!;
const dummy = await loadImage(await readFile(new URL('../packages/assets/detail/old-house/prop_old_house_practice_dummy.hd2.png', import.meta.url)));

/** Kind, what it is shown with, and what is worn beside it. */
const SHOWN: Readonly<Record<string, { readonly weapon: string; readonly shield?: string; readonly body: string; readonly head: string }>> = {
  sword: { weapon: 'dawn_sword', shield: 'hearth_rare_shield', body: 'hearth_rare_body', head: 'hearth_rare_head' }, thin_sword: { weapon: 'smallsword', body: 'tunic', head: 'tricorn' },
  great_sword: { weapon: 'iron_great_sword', body: 'hearth_rare_body', head: 'hearth_rare_head' }, axe: { weapon: 'winged_axe', shield: 'oak_buckler', body: 'hearth_common_body', head: 'hearth_common_head' },
  great_axe: { weapon: 'bronze_great_axe', body: 'hearth_uncommon_body', head: 'hearth_uncommon_head' }, mace: { weapon: 'winged_mace', shield: 'tall_iron_shield', body: 'hearth_epic_body', head: 'hearth_epic_head' },
  great_hammer: { weapon: 'iron_sledge', body: 'hearth_rare_body', head: 'hearth_rare_head' }, spear: { weapon: 'steel_spear', body: 'hearth_uncommon_body', head: 'hearth_uncommon_head' },
  halberd: { weapon: 'halberd', body: 'hearth_rare_body', head: 'hearth_rare_head' }, dagger: { weapon: 'moon_dagger', body: 'hearth_common_body', head: 'hearth_common_head' },
  dagger_pair: { weapon: 'steel_daggers', body: 'hearth_common_body', head: 'hearth_common_head' }, staff: { weapon: 'iron_shod_staff', body: 'hearth_uncommon_body', head: 'hearth_uncommon_head' },
  whip: { weapon: 'leather_whip', body: 'hearth_common_body', head: 'tricorn' }, bow: { weapon: 'bow', body: 'hearth_uncommon_body', head: 'hearth_uncommon_head' },
  short_bow: { weapon: 'rider_bow', body: 'hearth_common_body', head: 'hearth_common_head' }, long_bow: { weapon: 'long_ash_bow', body: 'hearth_uncommon_body', head: 'hearth_uncommon_head' },
  crossbow: { weapon: 'crossbow_heavy', body: 'hearth_rare_body', head: 'hearth_rare_head' }, throwing_knives: { weapon: 'knife_belt', body: 'hearth_common_body', head: 'hearth_common_head' },
};
const FACINGS: readonly (readonly [Direction, number, number])[] = [['down', 0, 1], ['right', 1, 0], ['up', 0, -1], ['left', -1, 0]];
const TICK = 50, STEP = 50, ZOOM = 4;

type Moment = { readonly motion: Partial<ActorMotion>; readonly action?: string; readonly ageMs?: number; readonly hits: readonly { readonly ageMs: number; readonly push: number; readonly strong: boolean; readonly far: number }[]; readonly leap?: number; readonly shots?: readonly { readonly ageMs: number; readonly turn: number }[] };
/** What is to be seen at a time, for a weapon that strikes. */
function melee(kind: string): { readonly length: number; readonly at: (ms: number) => Moment } {
  const { blows } = registry.weaponKinds.get(`weapon_kind:${kind}`)!;
  const plan: { readonly move: SeenMove; readonly blow: WeaponBlow; readonly from: number }[] = []; let from = 450;
  const add = (move: SeenMove, blow: WeaponBlow, rest: number): void => { plan.push({ move, blow, from }); from += (blow.windup + blow.strike * (blow.strikes ?? 1) + blow.recovery) * TICK + rest; };
  add('light', blows!.light, 0); add('second', blows!.second, 550); add('heavy', blows!.heavy, 600); add('special', blows!.special, 650);
  return { length: from, at: ms => {
    const hits = plan.flatMap(({ move, blow, from }) => blow.damage === 0 ? [] : Array.from({ length: blow.strikes ?? 1 }, (_, n) => ({ ageMs: ms - from - (blow.windup + blow.strike * n) * TICK, push: blow.push ?? 0, strong: move === 'heavy' || move === 'special', far: blow.leap ?? 0 }))).filter(hit => hit.ageMs >= 0 && hit.ageMs < 700);
    const now = plan.find(({ blow, from }) => ms >= from && ms < from + (blow.windup + blow.strike * (blow.strikes ?? 1) + blow.recovery) * TICK);
    // A leap ends where the blow falls; afterwards the figure is set back for the next round.
    const leaping = plan.find(({ blow, from }) => blow.leap && ms >= from + blow.windup * TICK - 120), leap = leaping ? Math.min(1, (ms - leaping.from - leaping.blow.windup * TICK + 120) / 120) * leaping.blow.leap! * 1.6 : 0;
    if (now === undefined) return { motion: { hold: 'ready' }, hits, leap };
    const struck = ms - now.from - now.blow.windup * TICK;
    return { motion: { hold: 'ready' }, action: blowAction(now.move, struck >= 0), ageMs: struck >= 0 ? struck : ms - now.from, hits, leap };
  } };
}
/** Of an arrow, in pixels a tick. */
const SPEED = 10;
/** For a weapon that shoots: a full draw, a shot, a full draw, the special shot. */
function ranged(kind: string, distance: number): { readonly length: number; readonly at: (ms: number) => Moment } {
  const { draw } = registry.weaponKinds.get(`weapon_kind:${kind}`)!, { drawMs, special } = draw!; const first = 350 + drawMs, second = first + 1000 + drawMs, turns = 'volley' in special ? Array.from({ length: special.volley!.count }, (_, n) => (n - (special.volley!.count - 1) / 2) * special.volley!.degrees) : [0];
  return { length: second + 1500, at: ms => {
    const shots = [{ from: first, turns: [0] }, { from: second, turns }].flatMap(({ from, turns }) => ms < from ? [] : turns.map(turn => ({ ageMs: ms - from, turn }))), arrive = distance / SPEED * TICK;
    const hits = [first, second].map((from, n) => ({ ageMs: ms - from - arrive, push: n === 1 && 'push' in special ? special.push! : 1, strong: n === 1, far: 0 })).filter(hit => hit.ageMs >= 0 && hit.ageMs < 700);
    const drawing = [first, second].find(at => ms >= at - drawMs && ms < at), loosed = [second, first].find(at => ms >= at && ms < at + 450);
    if (drawing !== undefined) return { motion: { hold: 'ready', action: { kind: 'ranged_weapon', frame: Math.min(2, Math.floor((ms - drawing + drawMs) / drawMs * 3)), drawing: true } }, hits, shots };
    if (loosed !== undefined) return { motion: { hold: 'ready', action: { kind: 'ranged_weapon', frame: ms - loosed < 260 ? 0 : 5 } }, hits, shots };
    return { motion: { hold: 'ready' }, hits, shots };
  } };
}

const asked = process.argv.slice(2).filter(word => word !== '--strip'), stripOnly = process.argv.includes('--strip');
for (const wish of asked.length > 0 ? asked : Object.keys(SHOWN)) {
  const [kind, item] = wish.split('=') as [string, string?], shown = { ...SHOWN[kind]!, ...(item === undefined ? {} : { weapon: item }) }, definition = registry.weaponKinds.get(`weapon_kind:${kind}`)!, shoots = definition.draw !== undefined, held = carriedLook(shown.weapon)!;
  const worn = Object.fromEntries([shown.body, shown.head, 'hearth_common_legs', 'hearth_common_feet', ...(shown.shield ? [shown.shield] : [])].flatMap(item => { const look = wornItemLook(item); return look ? [look] : []; }));
  const look: WardrobeLook = { skin: 'tan', hair: { style: 'short', colour: 'brown' }, beard: null, shirt: wardrobe.starters.shirt[0]!, pants: wardrobe.starters.pants[0]!, shoes: wardrobe.starters.shoes[0]!, worn, held } as unknown as WardrobeLook;
  const reach = shoots ? 74 : definition.blows!.light.shape.reach / 16, away = shoots ? 74 : Math.max(21, reach * .9), wide = Math.ceil((shoots ? 152 : Math.max(84, away * 2 + 56)) / 4) * 4, high = Math.ceil((shoots ? 136 : Math.max(84, away * 1.6 + 56)) / 4) * 4;
  const columns = wide > 100 ? 2 : 4, zoom = ZOOM, canvas = createCanvas(columns * wide * zoom, 4 / columns * high * zoom), context = canvas.getContext('2d') as unknown as CanvasRenderingContext2D;
  context.imageSmoothingEnabled = false;
  const { length, at } = shoots ? ranged(kind, away - 6) : melee(kind), frames: Uint8ClampedArray[] = [];
  const figures = new Map<string, ReturnType<typeof createCanvas>>();
  const figure = async (motion: ActorMotion): Promise<ReturnType<typeof createCanvas>> => {
    const pose = actorPose(look, motion, wardrobe), key = JSON.stringify(pose), known = figures.get(key); if (known) return known;
    let layers = figureLayers(look, pose.group, pose.index, wardrobe, () => true)!; await Promise.all(layers.flatMap(({ sheet }) => [art.request(sheet), art.request(sheet, 2)]));
    layers = figureLayers(look, pose.group, pose.index, wardrobe, () => true)!; const side = FIGURE_SIZE * 2, image = createCanvas(side, side);
    image.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(composeFigure(layers, pose.group, pose.index, 2, art.reader(2), pose).buffer as ArrayBuffer), side, side), 0, 0);
    figures.set(key, image); return image;
  };
  const STRIP = 16, strip = createCanvas(STRIP / 2 * wide * 2, 4 * high * 2), stripContext = strip.getContext('2d'); stripContext.imageSmoothingEnabled = false;
  // The strip shows the times in which something moves.
  const times = Array.from({ length: Math.ceil(length / STEP) }, (_, n) => n * STEP), moving = times.filter(ms => { const now = at(ms); return now.action !== undefined || now.motion.action !== undefined || now.hits.some(({ ageMs }) => ageMs < 200); }), kept = Array.from({ length: STRIP }, (_, n) => moving[Math.floor(n * moving.length / STRIP)]!);
  for (const ms of stripOnly ? kept : times) {
    const now = at(ms); context.setTransform(1, 0, 0, 1, 0, 0);
    for (let y = 0; y < canvas.height / zoom / 8; y += 1) for (let x = 0; x < canvas.width / zoom / 8; x += 1) { context.fillStyle = (x + y) % 2 ? '#76a352' : '#7bab56'; context.fillRect(x * 8 * zoom, y * 8 * zoom, 8 * zoom, 8 * zoom); }
    for (const [cell, [facing, dx, dy]] of FACINGS.entries()) {
      const left = cell % columns * wide, top = Math.floor(cell / columns) * high;
      context.save(); context.beginPath(); context.rect(left * zoom, top * zoom, wide * zoom, high * zoom); context.clip();
      const x = left + wide / 2 - dx * away * .45 + dx * (now.leap ?? 0), y = top + high / 2 + 12 - dy * away * .45 + dy * (now.leap ?? 0);
      const view = now.action ? blowView(registry, now.action, shown.weapon, now.ageMs!) : null;
      const shape = await figure({ facing, moving: false, frame: 0, ...now.motion, ...(view ? { action: view.action } : {}) } as ActorMotion);
      const paintFigure = (): void => {
        if (view && dy < 0) drawBlowTrail(context, view, facing, x, y, 0, 0, zoom);
        context.save(); const flip = facesLeft(facing); context.translate(Math.round(x * zoom), Math.round(y * zoom)); if (flip) context.scale(-1, 1);
        context.drawImage(shape as unknown as CanvasImageSource, -FIGURE_FOOT[0] * zoom, -FIGURE_FOOT[1] * zoom, FIGURE_SIZE * zoom, FIGURE_SIZE * zoom); context.restore();
        if (view && dy >= 0) drawBlowTrail(context, view, facing, x, y, 0, 0, zoom);
        if (view) drawReadyGlint(context, view, facing, x, y, 0, 0, zoom);
      };
      // Pushed back, shaken, and upright again for the next blow.
      const hit = now.hits.at(-1), pushed = hit ? Math.sign(hit.push) * Math.min(12, Math.abs(hit.push) * 1.6) * Math.min(1, hit.ageMs / 90) * Math.max(0, 1 - Math.max(0, hit.ageMs - 380) / 300) : 0, shake = hit && hit.ageMs < 220 ? (Math.floor(hit.ageMs / 50) % 2 ? 1 : -1) * (hit.strong ? 1 : .5) : 0;
      const home = [left + wide / 2 + dx * away * .55, top + high / 2 + 12 + dy * away * .55] as const, there = [home[0] + dx * pushed + shake, home[1] + dy * pushed] as const;
      const paintDummy = (): void => { context.drawImage(dummy as unknown as CanvasImageSource, Math.round((there[0] - 16.5) * zoom), Math.round((there[1] - 38) * zoom), 33 * zoom, 42 * zoom); };
      if (dy > 0) { paintFigure(); paintDummy(); } else { paintDummy(); paintFigure(); }
      for (const { ageMs, strong } of now.hits) if (ageMs < 190) drawHitSparks(context, cell * 7 + 3, ageMs, strong, there[0], there[1] - 14, 0, 0, zoom);
      for (const { ageMs, turn } of now.shots ?? []) {
        const angle = Math.atan2(dy, dx) + turn * Math.PI / 180, far = turn === 0 ? away - 6 : away + 18, gone = Math.min(far, 8 + ageMs / TICK * SPEED), stuck = gone >= far; if (ageMs > 1400) continue;
        const sx = x + Math.cos(angle) * gone + (stuck && turn === 0 ? pushed * dx : 0), sy = y - (turn === 0 || !stuck ? 14 : 3) + Math.sin(angle) * gone + (stuck && turn === 0 ? pushed * dy : 0), velocityX = Math.cos(angle), velocityY = Math.sin(angle);
        if (kind === 'throwing_knives') drawThrownKnife(context, { x: sx, y: sy, velocityX, velocityY, progress: gone / far, stuck }, 0, 0, zoom);
        else if (kind === 'sling') drawOverworldStone(context, sx, sy, 0, 0, zoom);
        else drawOverworldArrow(context, { itemArrow: { metadata: { animations: {} }, anchor: [8, 8] } } as unknown as OverworldArt, sx, sy, velocityX, velocityY, 0, 0, zoom, stuck);
      }
      context.restore();
    }
    for (const [n, time] of kept.entries()) if (time === ms) for (const [row, cell] of [[0, 1], [1, 0]] as const)
      stripContext.drawImage(canvas, cell % columns * wide * zoom, Math.floor(cell / columns) * high * zoom, wide * zoom, high * zoom, n % (STRIP / 2) * wide * 2, (Math.floor(n / (STRIP / 2)) * 2 + row) * high * 2, wide * 2, high * 2);
    if (!stripOnly) frames.push(new Uint8ClampedArray(canvas.data()));
  }
  if (!stripOnly) await writeFile(new URL(`${kind}.gif`, output), encodeGif(canvas.width, canvas.height, frames, STEP));
  await writeFile(new URL(`${kind}.png`, output), strip.toBuffer('image/png'));
  console.log(`${kind}: ${times.length} pictures, ${canvas.width}x${canvas.height}`);
}
