/**
 * Sheets and films of every spell, in the real places, by day and by night. `new` = the books of charms, `old` = the 24 before them.
 *   node --import tsx packages/client/magic-lab/charms.ts <art/hd> <places> <out folder> <strip|film|gif|best|faces> <spell,spell,...|new|old|all> [day|night]
 * gif: all of them moving side by side, three in a row, ten pictures a second. strip: five moments of each. best: one moment of each, side by side. faces: gathering and release in all facings.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { createCanvas, GifEncoder, loadImage, type Canvas } from '@napi-rs/canvas';
import { SPELL_EFFECTS, SPELL_STATE_EFFECTS } from '@orchard/engine/spell-effect-catalogue';
import { writeStrikes } from '@orchard/sim/pixel-magic';
import { FIXED_UNITS_PER_PIXEL as U } from '@orchard/sim';
import { labBook } from './book.js';
import { creature, DAY, enlarge, loadPlace, NIGHT, ready, Scene, type Actor, type CastPlan, type LabState } from './review.js';

const [art, places, out, kind, wanted, light = 'night'] = process.argv.slice(2) as [string, string, string, 'strip' | 'film' | 'gif' | 'best' | 'faces', string, ('day' | 'night')?];
const place = await loadPlace(places, 'farm', light === 'day' ? DAY : { r: NIGHT.r + 6, g: NIGHT.g + 6, b: NIGHT.b + 8 });
const sword = await creature(art, 'enemy_cf_skeleton_swordman'), bow = await creature(art, 'enemy_cf_skeleton_bowman'), sheep = await creature(art, 'wildlife_cf_sheep_01');
type Spot = { x: number; y: number };
/** A cold campfire for Kindle, with its flame of the game once it is lit. */
const pit = await loadImage(new URL('../../assets/detail/machines/prop_cf_campfire.hd2.png', import.meta.url).pathname);
const campfire = (at: Spot, lit: number): Actor => ({ id: 'pit', ...at, facing: 'down', paint: (context, actor, tick, { x, y, scale }) => { const frame = tick < lit ? 0 : 1 + Math.floor(tick / 3) % (pit.width / 50 - 1);
  context.drawImage(pit as never, frame * 50, 0, 50, 68, Math.round((actor.x - 12 - x) * scale), Math.round((actor.y - 31 - y) * scale), 25 * scale, 34 * scale); } });
/** Tall grass as it stands on the island, half behind whoever is in it and half in front. */
const blades = await Promise.all((['back', 'front'] as const).map(half => loadImage(new URL(`../../assets/detail/nature/prop_hide_grass_green_${half}.hd2.png`, import.meta.url).pathname)));
const tallGrass = (at: Spot): Actor[] => [-1, 0, 1].flatMap(row => blades.map((image, half): Actor => { const x = Math.floor(at.x / 16) * 16 + 8, foot = (Math.floor(at.y / 16) + row + 1) * 16;
  return { id: `grass${row}:${half}`, x, y: half === 0 ? foot - 15 : foot, facing: 'down', paint: (context, _actor, _tick, camera) => context.drawImage(image as never, 0, 0, image.width, image.height, Math.round((x - 30 - camera.x) * camera.scale), Math.round((foot - 32 - camera.y) * camera.scale), image.width / 2 * camera.scale, image.height / 2 * camera.scale) }; }));
/** Whole tiles by which a scene moves in the place: to the field, or to the water. */
const MOVED: Record<string, Spot> = { quicken_growth: { x: 112, y: -32 }, ice_path: { x: 240, y: -32 }, root_bridge: { x: 240, y: -32 } };
const across = (id: string, count = 5): string => Array.from({ length: count }, (_, i) => `${Math.floor((M.x + MOVED[id]!.x) / 16) + 2 + i}:${Math.floor((M.y + MOVED[id]!.y) / 16)}`).join(',');
interface Act { readonly name: string; readonly length: number; readonly ticks: readonly number[]; readonly set: () => { actors: Actor[]; cast: Partial<CastPlan> & { aim: Spot }; states?: LabState[]; me?: Spot; subject?: string; follow?: (tick: number, row: Spot & { cells: number }) => Spot & { cells: number; target?: string } } }
const M: Spot = { x: 140, y: 172 }, near = (dx: number, dy = 0): Spot => ({ x: M.x + dx, y: M.y + dy });
const foe = (id: string, at: Spot, paint = sword, flip = true): Actor => ({ id, ...at, facing: 'left', target: true, paint: (context, actor, tick, camera) => paint(context, actor.x, actor.y, Math.floor(tick / 4) % 6, camera, { flip }) });
const friend = (id: string, at: Spot, look: string, facing: Actor['facing'] = 'left'): Actor => ({ id, ...at, facing, look: { hairKind: look, shirtKind: 'farmer_blue' } as never });
const charge = (spell: string): number => labBook.spells.get(spell)!.castTicks;
const S = 4;
const one = (spell: string, name: string, ticks: readonly number[], length: number, aim: Spot, cast: Partial<CastPlan> = {}, states: LabState[] = [], actors: Actor[] = [foe('2', aim)], subject?: string): [string, Act] =>
  [spell, { name, ticks: ticks.map(tick => tick + S), length, set: () => ({ actors, cast: { aim, ...cast }, states, ...(subject === undefined ? {} : { subject }) }) }];
const on = (id: string, kind: string, from: number, to: number, blows?: number[]): LabState => ({ subject: id === 'me' ? 'player:me' : `npc:${id}`, kind, from: from + S, to: to + S, ...(blows ? { blows: blows.map(tick => tick + S) } : {}) });
const storm = (...falls: [number, number, number][]): string => writeStrikes(falls.map(([tick, dx, dy], i) => ({ tick, x: near(dx, dy).x, y: near(dx, dy).y, npc: String(i + 2) })) as never);
const pack = (): Actor[] => [foe('2', near(48, -8)), foe('3', near(78, 12), bow), foe('4', near(100, -14))];
const old: Record<string, Act> = Object.fromEntries([
  one('fire', 'Firebolt', [4, 9, 13, 17, 34], 70, near(70, 0)), one('flame_burst', 'Flame Burst', [9, 15, 19, 25, 50], 90, near(62, 0), { flight: 5 }), one('flame_wall', 'Wall of Fire', [9, 15, 20, 50, 126], 150, near(56, 0), { flight: 2, lasts: 100 }),
  one('ember_storm', 'Ember Storm', [14, 30, 42, 60, 94], 130, near(68, 0), { flight: 5, lasts: 90 }, [], pack(), storm([5, 48, -8], [16, 78, 12], [27, 100, -14], [38, 60, 16], [49, 84, -4])), one('kindle', 'Kindle', [4, 9, 12, 18, 30], 50, near(40, 0), {}, [], [campfire(near(40, 6), 12 + S)]),
  one('spark', 'Spark', [3, 5, 7, 10, 20], 40, near(66, 0), { flight: 1 }), one('thunderclap', 'Thunderclap', [3, 5, 8, 12, 30], 60, M, { flight: 0 }, ['2', '3'].map(id => on(id, 'felled', 6, 26)), [foe('2', near(34, -10)), foe('3', near(-28, 12), sword, false)]),
  one('charge', 'Charge', [10, 22, 32, 38, 52], 70, near(48, 0), { flight: 1 }, [], []), one('chain_lightning', 'Chain Lightning', [9, 13, 16, 20, 30], 50, near(48, -8), { flight: 1, target: '2' }, [], pack(), '2,3,4'),
  one('thunderhead', 'Storm Call', [12, 30, 46, 66, 100], 130, near(72, -2), { flight: 1, lasts: 100 }, [], pack(), storm([14, 48, -8], [32, 78, 12], [50, 100, -14], [68, 62, 8])),
  one('rain', 'Summon Rain', [4, 12, 24, 40, 60], 90, near(60, 0), { cells: 511 }, [], []), one('frost_shard', 'Frost Shard', [4, 10, 14, 24, 60], 90, near(70, 0), {}, [on('2', 'slowed', 13, 70)]),
  one('root_snare', 'Root Snare', [9, 15, 22, 50, 88], 110, near(62, 0), { flight: 1 }, [on('2', 'held', 14, 86)]), one('ice_path', 'Path of Ice', [9, 16, 26, 60, 122], 140, near(60, 0), { flight: 1, lasts: 100 }, [], [], across('ice_path')),
  one('quicken_growth', 'Quicken Growth', [12, 21, 28, 40, 64], 90, near(48, 0), { flight: 1, cells: 511 }, [], []), one('harvest_moon', 'Harvest Moon', [40, 74, 86, 110, 150], 190, near(50, 0), { flight: 4, lasts: 90 }, [], []),
  one('wisp', 'Wisp Light', [4, 8, 14, 40, 70], 90, M, { flight: 0, lasts: 80 }, [], []), one('mend', 'Mend', [9, 14, 20, 34, 54], 80, near(48, 2), { flight: 4 }, [], [friend('b', near(48, 2), 'hair_2_black')]),
  one('ward', 'Ward', [4, 8, 20, 41, 82], 100, M, { flight: 0 }, [on('me', 'warded', 6, 80, [40])], []), one('daybreak', 'Daybreak', [9, 14, 20, 32, 60], 90, near(50, 0), { flight: 1 }),
  one('blink', 'Blink', [1, 3, 6, 10, 16], 30, near(64, 0), { flight: 5 }, [], []), one('mark', 'Mark a Memory Stone', [16, 40, 58, 64, 80], 110, M, { flight: 0 }, [], []),
  one('recall', 'Recall', [20, 60, 110, 124, 140], 170, M, { flight: 0 }, [], []), one('hearth_recall', 'Hearth Recall', [20, 80, 150, 164, 180], 200, M, { flight: 0 }, [], []),
]);
const acts: Record<string, Act> = { ...old,
  warm_breeze: { name: 'Warm Breeze', length: 80, ticks: [10, 20, 30, 44, 60], set: () => ({ actors: [friend('b', near(30, 14), 'hair_2_black')], cast: { aim: M, flight: 1 } }) },
  calm: { name: 'Calm', length: 110, ticks: [14, 26, 36, 52, 80], set: () => ({ actors: [{ ...foe('2', near(62, 2), sheep) }], cast: { aim: near(62, 2), flight: 4 }, states: [{ subject: 'npc:2', kind: 'calmed', from: 24, to: 100 }] }) },
  hanging_lantern: { name: 'Hanging Lantern', length: 90, ticks: [8, 14, 19, 30, 60], set: () => ({ actors: [], cast: { aim: near(50, -4), lasts: 60 } }) },
  lift: { name: 'Lifting Hand', length: 80, ticks: [12, 24, 30, 40, 60], set: () => ({ actors: [foe('2', near(60, 2))], cast: { aim: near(60, 2), flight: 4, lasts: 24 }, states: [{ subject: 'npc:2', kind: 'lifted', from: 24, to: 66 }] }) },
  root_bridge: { name: 'Root Bridge', length: 130, ticks: [22, 40, 50, 60, 116], set: () => ({ actors: [], cast: { aim: near(60, 0), flight: 1, lasts: 74 }, subject: across('root_bridge') }) },
  fair_wind: { name: 'Fair Wind', length: 120, ticks: [20, 38, 48, 64, 90], set: () => ({ actors: [friend('b', near(34, 10), 'hair_2_black')], cast: { aim: M, flight: 1 } }) },
  arrow_shell: { name: 'Arrow Shell', length: 110, ticks: [12, 21, 28, 50, 96], set: () => ({ actors: [foe('2', near(86, -4), bow)], cast: { aim: near(6, 2), lasts: 70 } }) },
  mist_veil: { name: 'Mist Veil', length: 120, ticks: [16, 28, 34, 60, 90], set: () => ({ actors: [friend('b', near(38, -2), 'hair_2_black')], cast: { aim: near(26, -2), lasts: 80 } }) },
  stone_skin: { name: 'Stone Skin', length: 110, ticks: [18, 31, 36, 60, 98], set: () => ({ actors: [], cast: { aim: M, flight: 0 }, states: [{ subject: 'player:me', kind: 'stoneskin', from: 28, to: 94 }] }) },
  chain_of_light: { name: 'Chain of Light', length: 90, ticks: [12, 21, 26, 32, 50], set: () => ({ actors: [friend('b', near(42, -8), 'hair_2_black'), friend('c', near(74, 16), 'hair_1_blonde'), friend('d', near(30, 34), 'hair_4_ginger')], cast: { aim: near(42, -8), flight: 2 }, subject: 'b,c,d' }) },
  mirror: { name: 'Mirror', length: 100, ticks: [10, 18, 24, 44, 68], set: () => ({ actors: [foe('2', near(82, -4), bow)], cast: { aim: M, flight: 0 }, states: [{ subject: 'player:me', kind: 'mirrored', from: 16, to: 90, blows: [64] }, { subject: 'npc:2', kind: 'reflected', from: 65, to: 77 }] }) },
  spirit_friend: { name: 'Spirit Friend', length: 150, ticks: [30, 52, 62, 78, 96], set: () => ({ actors: [foe('2', near(88, 6))], cast: { aim: M, flight: 10, lasts: 100 },
    follow: tick => { const t = Math.floor(Math.max(0, tick - 54) / 4) * 4; const p = Math.min(1, Math.max(0, t - 12) / 24); return { x: M.x - 20 + (88 - 14 + 20) * p, y: M.y + 6, cells: t >= 40 ? t >= 70 ? 2 : 1 : 0, target: '2' }; } }) },
  quake: { name: 'Quake', length: 130, ticks: [36, 50, 53, 58, 84], set: () => ({ actors: [foe('2', near(46, -18)), foe('3', near(56, 22), bow), foe('4', near(-40, 12), sword, false)], cast: { aim: M, flight: 1 }, states: ['2', '3', '4'].map(id => ({ subject: `npc:${id}`, kind: 'felled', from: 50, to: 80 })) }) },
  starfall: { name: 'Starfall', length: 190, ticks: [40, 63, 66, 74, 110], set: () => ({ actors: [foe('2', near(56, -14)), foe('3', near(84, 14), bow)], cast: { aim: near(66, 0), lasts: 90 },
    subject: writeStrikes([[56, -14], [84, 14], [40, 18], [96, -20], [62, 24], [70, -30], [50, 2]].map(([dx, dy], i) => ({ tick: 14 + i * 9, x: near(dx!, dy!).x, y: near(dx!, dy!).y }))) }) },
  freeze: { name: 'Cold on wet', length: 80, ticks: [2, 18, 24, 40, 60], set: () => ({ actors: [foe('2', near(60, 0))], cast: { spell: 'frost_shard', aim: near(60, 0) }, states: [{ subject: 'npc:2', kind: 'wet', from: -30, to: 90 }, { subject: 'npc:2', kind: 'frozen', from: 16, to: 52 }] }) },
  jolt: { name: 'Lightning in wet', length: 60, ticks: [2, 12, 16, 22, 34], set: () => ({ actors: [foe('2', near(60, 0))], cast: { spell: 'spark', aim: near(60, 0), flight: 0 }, states: [{ subject: 'npc:2', kind: 'wet', from: -30, to: 90 }, { subject: 'npc:2', kind: 'jolted', from: 10, to: 30 }] }) },
  grass_fire: { name: 'Fire in tall grass', length: 120, ticks: [8, 18, 24, 60, 100], set: () => ({ actors: [foe('2', near(60, 0)), ...tallGrass(near(60, 0))], cast: { spell: 'firebolt', aim: near(60, 0) }, states: [-1, 0, 1].flatMap(x => [-1, 0, 1].map(y => ({ subject: `grass:1:${Math.floor((M.x + 60) / 16) + x}:${Math.floor(M.y / 16) + y}`, kind: 'ablaze', from: 15 + Math.abs(x) * 2 + Math.abs(y), to: 95 }))) }) },
};
/** Which of its five moments shows a spell best. */
const HERO: Record<string, number> = { flame_wall: 3, quicken_growth: 3, harvest_moon: 3, quake: 3, spirit_friend: 3, mend: 3, mist_veil: 3, charge: 2 };
const W = 208, H = 128, VIEW = { x: M.x - 66, y: M.y - 86, width: W, height: H };
const every = Object.keys(acts), fresh = every.filter(id => !Object.hasOwn(old, id)), list = wanted === 'all' ? every : wanted === 'old' ? Object.keys(old) : wanted === 'new' ? fresh : wanted.split(',');
async function scene(id: string, facing: Actor['facing'] = 'right'): Promise<(tick: number, scale?: number) => Canvas> {
  const act = acts[id]!, { actors, cast, states = [], subject, follow } = act.set(), by = MOVED[id] ?? { x: 0, y: 0 }, turned = (dx: number, dy: number): Spot => facing === 'left' ? { x: -dx, y: dy } : facing === 'down' ? { x: -dy, y: dx } : facing === 'up' ? { x: dy, y: -dx } : { x: dx, y: dy },
    // What it is cast at stands where the caster looks.
    move = <T extends Spot>(spot: T): T => { const { x, y } = turned(spot.x - M.x, spot.y - M.y); return { ...spot, x: M.x + x + by.x, y: M.y + y + by.y }; }, view = { ...VIEW, x: Math.min(VIEW.x + by.x, place.width - W), y: VIEW.y + by.y }, me: Actor = { id: 'me', ...move(M), facing, held: cast.focus ?? 'staff_orb' }, spell = cast.spell ?? id;
  const all = [me, ...actors.map(move)]; await ready(all);
  const stage = new Scene(place, all, [{ id: 77, owner: 'me', spell, start: S, from: move(M), charge: charge(spell), lasts: 32, focus: 'staff_orb', ...cast, aim: move(cast.aim), ...(subject === undefined ? {} : { subject }), ...(follow ? { follow } : {}) }], SPELL_EFFECTS);
  stage.states = states; return (tick, scale = 2) => stage.draw(tick, view, scale);
}
void SPELL_STATE_EFFECTS; void U;
mkdirSync(out, { recursive: true });
if (kind === 'film') {
  for (const id of list) { const draw = await scene(id), folder = `${out}/${id}-${light}`; mkdirSync(folder, { recursive: true }); let n = 0;
    for (let tick = 0; tick < acts[id]!.length; tick += 1) { const canvas = draw(tick); writeFileSync(`${folder}/${String(n).padStart(4, '0')}.png`, await canvas.encode('png')); n += 1; } console.log(id, n); }
} else if (kind === 'gif') {
  // Each starts again when it is over; the film lasts as long as the longest of them.
  const cols = Math.min(3, list.length), w = W * 2, h = H * 2, sheet = createCanvas(cols * (w + 4) - 4, Math.ceil(list.length / cols) * (h + 20)), g = sheet.getContext('2d'), length = Math.max(...list.map(id => acts[id]!.length));
  const film = new GifEncoder(sheet.width, sheet.height, { repeat: 0, quality: 12 }), draws = await Promise.all(list.map(id => scene(id)));
  g.fillStyle = '#12100f'; g.fillRect(0, 0, sheet.width, sheet.height); g.font = '14px "DejaVu Sans"'; g.fillStyle = '#ffe2a8';
  for (const [n, id] of list.entries()) g.fillText(acts[id]!.name, n % cols * (w + 4) + 5, Math.floor(n / cols) * (h + 20) + 15);
  for (let tick = 0; tick < length; tick += 1) {
    for (const [n, id] of list.entries()) { const at = tick % acts[id]!.length; if (at === 0 && tick > 0) draws[n] = await scene(id); const canvas = draws[n]!(at); if (tick % 2 === 0) g.drawImage(canvas, n % cols * (w + 4), Math.floor(n / cols) * (h + 20) + 20); }
    if (tick % 2 === 0) film.addFrame(new Uint8Array(g.getImageData(0, 0, sheet.width, sheet.height).data.buffer), sheet.width, sheet.height, { delay: 100 });
    if (tick === 26 || tick === 56) writeFileSync(`${out}/film-${light}-${list[0]}-${tick}.png`, sheet.toBuffer('image/png'));
  }
  writeFileSync(`${out}/film-${light}-${list[0]}.gif`, film.finish());
} else if (kind === 'best' || kind === 'faces') {
  const faces = ['down', 'right', 'up', 'left'] as const, cols = kind === 'best' ? 5 : 8, cut = kind === 'best' ? { x: 24, y: 0, width: 156, height: 124 } : { x: 34, y: 34, width: 64, height: 72 }, zoom = kind === 'best' ? 1 : 1.5, w = cut.width * 2 * zoom, h = cut.height * 2 * zoom;
  const sheet = createCanvas(cols * (w + 4), Math.ceil(list.length / (kind === 'best' ? cols : 1)) * (h + 22)), g = sheet.getContext('2d'); g.fillStyle = '#12100f'; g.fillRect(0, 0, sheet.width, sheet.height); g.font = '13px "DejaVu Sans"'; g.imageSmoothingEnabled = false;
  const put = (canvas: Canvas, col: number, row: number, text: string): void => { g.drawImage(canvas, cut.x * 2, cut.y * 2, cut.width * 2, cut.height * 2, col * (w + 4), row * (h + 22) + 20, w, h); g.fillStyle = '#ffe2a8'; g.fillText(text, col * (w + 4) + 4, row * (h + 22) + 15); };
  for (const [n, id] of list.entries()) if (kind === 'best') { const act = acts[id]!, draw = await scene(id), hero = act.ticks[HERO[id] ?? 2]!; let canvas = draw(0); for (let tick = 1; tick <= hero; tick += 1) canvas = draw(tick); put(canvas, n % cols, Math.floor(n / cols), act.name); }
    else for (const [f, facing] of faces.entries()) { const draw = await scene(id, facing), end = S + charge(id); for (let tick = 0; tick <= end + 2; tick += 1) { const canvas = draw(tick); if (tick === end - 2) put(canvas, f * 2, n, `${acts[id]!.name}, ${facing}`); if (tick === end + 2) put(canvas, f * 2 + 1, n, 'released'); } }
  writeFileSync(`${out}/${kind}-${light}-${wanted.replaceAll(',', '-').slice(0, 40)}.png`, sheet.toBuffer('image/png'));
} else {
  const cols = 5, w = W * 2, h = H * 2, zoom = 1, sheet = createCanvas(cols * (w + 4), list.length * (h + 22)), g = sheet.getContext('2d'); g.fillStyle = '#12100f'; g.fillRect(0, 0, sheet.width, sheet.height);
  for (const [row, id] of list.entries()) {
    const draw = await scene(id), { ticks, name } = acts[id]!; let tick = 0;
    for (const [k, at] of ticks.entries()) { while (tick < at) { draw(tick); tick += 1; } g.drawImage(enlarge(draw(at), zoom), k * (w + 4), row * (h + 22) + 20); tick = at + 1; }
    g.fillStyle = '#ffe2a8'; g.font = '14px "DejaVu Sans"'; g.fillText(`${name}, ${light}. Ticks ${ticks.map(t => t - S).join(', ')}`, 6, row * (h + 22) + 15);
  }
  writeFileSync(`${out}/${kind}-${light}-${/^(all|old|new)$/.test(wanted) ? wanted : list.slice(0, 3).join('-')}.png`, sheet.toBuffer('image/png'));
}
