/**
 * Sheets and films of the spells of the books of charms, in the real places, by day and by night.
 *   node --import tsx packages/client/magic-lab/charms.ts <art/hd> <places> <out folder> <strip|sheet|film> <spell,spell,...|all> [day|night]
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { createCanvas, type Canvas } from '@napi-rs/canvas';
import { SPELL_EFFECTS, SPELL_STATE_EFFECTS } from '@orchard/engine/spell-effect-catalogue';
import { writeStrikes } from '@orchard/sim/pixel-magic';
import { FIXED_UNITS_PER_PIXEL as U } from '@orchard/sim';
import { labBook } from './book.js';
import { creature, DAY, enlarge, loadPlace, NIGHT, ready, Scene, type Actor, type CastPlan, type LabState } from './review.js';

const [art, places, out, kind, wanted, light = 'night'] = process.argv.slice(2) as [string, string, string, 'strip' | 'sheet' | 'film', string, ('day' | 'night')?];
const place = await loadPlace(places, 'farm', light === 'day' ? DAY : { r: NIGHT.r + 6, g: NIGHT.g + 6, b: NIGHT.b + 8 });
const sword = await creature(art, 'enemy_cf_skeleton_swordman'), bow = await creature(art, 'enemy_cf_skeleton_bowman'), sheep = await creature(art, 'wildlife_cf_sheep_01');
type Spot = { x: number; y: number };
interface Act { readonly name: string; readonly length: number; readonly ticks: readonly number[]; readonly set: () => { actors: Actor[]; cast: Partial<CastPlan> & { aim: Spot }; states?: LabState[]; me?: Spot; subject?: string; follow?: (tick: number, row: Spot & { cells: number }) => Spot & { cells: number; target?: string } } }
const M: Spot = { x: 140, y: 172 }, near = (dx: number, dy = 0): Spot => ({ x: M.x + dx, y: M.y + dy });
const foe = (id: string, at: Spot, paint = sword, flip = true): Actor => ({ id, ...at, facing: 'left', target: true, paint: (context, actor, tick, camera) => paint(context, actor.x, actor.y, Math.floor(tick / 4) % 6, camera, { flip }) });
const friend = (id: string, at: Spot, look: string, facing: Actor['facing'] = 'left'): Actor => ({ id, ...at, facing, look: { hairKind: look, shirtKind: 'farmer_blue' } as never });
const charge = (spell: string): number => labBook.spells.get(spell)!.castTicks;
const S = 4;
const acts: Record<string, Act> = {
  warm_breeze: { name: 'Warm Breeze', length: 80, ticks: [10, 20, 30, 44, 60], set: () => ({ actors: [friend('b', near(30, 14), 'hair_2_black')], cast: { aim: M, flight: 1 } }) },
  calm: { name: 'Calm', length: 110, ticks: [14, 26, 36, 52, 80], set: () => ({ actors: [{ ...foe('2', near(62, 2), sheep) }], cast: { aim: near(62, 2), flight: 4 }, states: [{ subject: 'npc:2', kind: 'calmed', from: 24, to: 100 }] }) },
  hanging_lantern: { name: 'Hanging Lantern', length: 90, ticks: [8, 14, 19, 30, 60], set: () => ({ actors: [], cast: { aim: near(50, -4), lasts: 60 } }) },
  lift: { name: 'Lifting Hand', length: 80, ticks: [12, 24, 30, 40, 60], set: () => ({ actors: [foe('2', near(60, 2))], cast: { aim: near(60, 2), flight: 4, lasts: 24 }, states: [{ subject: 'npc:2', kind: 'lifted', from: 24, to: 66 }] }) },
  root_bridge: { name: 'Root Bridge', length: 130, ticks: [22, 40, 50, 60, 116], set: () => ({ actors: [], cast: { aim: near(60, 0), flight: 1, lasts: 74 }, subject: [2, 3, 4, 5, 6, 7].map(x => `${Math.floor(M.x / 16) + x}:${Math.floor(M.y / 16)}`).join(',') }) },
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
  grass_fire: { name: 'Fire in tall grass', length: 120, ticks: [8, 18, 24, 60, 100], set: () => ({ actors: [foe('2', near(60, 0))], cast: { spell: 'firebolt', aim: near(60, 0) }, states: [-1, 0, 1].flatMap(x => [-1, 0, 1].map(y => ({ subject: `grass:1:${Math.floor((M.x + 60) / 16) + x}:${Math.floor(M.y / 16) + y}`, kind: 'burning', from: 15 + Math.abs(x) * 2 + Math.abs(y), to: 95 }))) }) },
};
const W = 208, H = 128, VIEW = { x: M.x - 66, y: M.y - 86, width: W, height: H };
const list = wanted === 'all' ? Object.keys(acts) : wanted.split(',');
async function scene(id: string): Promise<(tick: number, scale?: number) => Canvas> {
  const act = acts[id]!, { actors, cast, states = [], subject, follow } = act.set(), me: Actor = { id: 'me', ...M, facing: 'right', held: cast.focus ?? 'moon_staff' }, spell = cast.spell ?? id;
  const all = [me, ...actors]; await ready(all);
  const stage = new Scene(place, all, [{ id: 77, owner: 'me', spell, start: S, from: M, charge: charge(spell), lasts: 32, focus: 'moon_staff', ...cast, ...(subject === undefined ? {} : { subject }), ...(follow ? { follow } : {}) }], SPELL_EFFECTS);
  stage.states = states; return (tick, scale = 2) => stage.draw(tick, VIEW, scale);
}
void SPELL_STATE_EFFECTS; void U;
mkdirSync(out, { recursive: true });
if (kind === 'film') {
  for (const id of list) { const draw = await scene(id), folder = `${out}/${id}-${light}`; mkdirSync(folder, { recursive: true }); let n = 0;
    for (let tick = 0; tick < acts[id]!.length; tick += 1) { const canvas = draw(tick); writeFileSync(`${folder}/${String(n).padStart(4, '0')}.png`, await canvas.encode('png')); n += 1; } console.log(id, n); }
} else {
  const cols = 5, w = W * 2, h = H * 2, zoom = kind === 'strip' ? 1 : 1, sheet = createCanvas(cols * (w + 4), list.length * (h + 22)), g = sheet.getContext('2d'); g.fillStyle = '#12100f'; g.fillRect(0, 0, sheet.width, sheet.height);
  for (const [row, id] of list.entries()) {
    const draw = await scene(id), { ticks, name } = acts[id]!; let tick = 0;
    for (const [k, at] of ticks.entries()) { while (tick < at) { draw(tick); tick += 1; } g.drawImage(enlarge(draw(at), zoom), k * (w + 4), row * (h + 22) + 20); tick = at + 1; }
    g.fillStyle = '#ffe2a8'; g.font = '14px "DejaVu Sans"'; g.fillText(`${name}, ${light}. Ticks ${ticks.map(t => t - S).join(', ')}`, 6, row * (h + 22) + 15);
  }
  writeFileSync(`${out}/${kind}-${light}-${list.length === Object.keys(acts).length ? 'all' : list.slice(0, 3).join('-')}.png`, sheet.toBuffer('image/png'));
}
