/**
 * The higher staves, wands and orbs on somebody in a real place: at rest, on foot, gathering and letting go.
 *   node --import tsx packages/client/magic-lab/focus-looks.ts <places> <out folder> [day|night] [film]
 * film: every tick of the gathering, one folder for each tool.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { createCanvas } from '@napi-rs/canvas';
import { SPELL_EFFECTS } from '@orchard/engine/spell-effect-catalogue';
import type { Direction } from '@orchard/sim';
import { carriedLook, personLook } from '@orchard/ui/wardrobe';
import { wornItemLook } from '@orchard/ui/wardrobe/items';
import { labBook } from './book.js';
import { DAY, loadPlace, NIGHT, ready, Scene, type Actor } from './review.js';

const [places, out, light = 'day', film] = process.argv.slice(2) as [string, string, ('day' | 'night')?, string?];
const place = await loadPlace(places, 'farm', light === 'day' ? DAY : { r: NIGHT.r + 6, g: NIGHT.g + 6, b: NIGHT.b + 8 });
const SHOWN: readonly (readonly [name: string, focus: string, orb: string | null, spell: string])[] = [
  ['Ember Wand', 'wand_ember', null, 'fire'], ['Brazier Staff', 'staff_brazier', null, 'flame_burst'], ['Moon Wand', 'wand_moon', null, 'mend'], ['Storm Staff', 'staff_storm', null, 'chain_lightning'],
  ['Star Staff', 'staff_star', null, 'daybreak'], ['Glass Orb, Bone Wand', 'wand_bone', 'orb_glass', 'frost_shard'], ['Ember Orb, Ember Wand', 'wand_ember', 'orb_ember', 'kindle'], ['Storm Orb, Crystal Wand', 'wand_crystal', 'orb_storm', 'spark'], ['Moon Orb, Moon Wand', 'wand_moon', 'orb_moon', 'mend']];
const M = { x: 140, y: 172 }, START = 4, faces = ['down', 'right', 'up', 'left'] as const;
const look = (focus: string, orb: string | null, held: boolean): Actor['look'] => ({ wardrobe: { ...personLook({ hairKind: 'hair_4_ginger', shirtKind: 'farmer_red', shoesKind: 'brown', pantsKind: 'farmer_blue' } as never),
  ...(held ? { held: carriedLook(focus) } : {}), ...(orb === null ? {} : { worn: { shield: wornItemLook(orb)![1] } }) } }) as never;
type Moment = { readonly name: string; readonly facing: Direction; readonly moving?: boolean; readonly at: 'rest' | 'gather' | 'go' };
const MOMENTS: readonly Moment[] = [...faces.slice(0, 3).map(facing => ({ name: `rest, ${facing}`, facing, at: 'rest' as const })), { name: 'on foot', facing: 'right', moving: true, at: 'rest' },
  ...faces.slice(0, 3).map(facing => ({ name: `gathers, ${facing}`, facing, at: 'gather' as const })), { name: 'lets go', facing: 'right', at: 'go' }];
const W = 60, H = 62, Z = 3;
mkdirSync(out, { recursive: true });
const sheet = createCanvas(MOMENTS.length * (W * Z + 4) + 150, SHOWN.length * (H * Z + 4) + 22), g = sheet.getContext('2d');
g.fillStyle = '#12100f'; g.fillRect(0, 0, sheet.width, sheet.height); g.imageSmoothingEnabled = false; g.font = '13px "DejaVu Sans"'; g.fillStyle = '#ffe2a8'; MOMENTS.forEach(({ name }, col) => g.fillText(name, 154 + col * (W * Z + 4), 15));
for (const [row, [name, focus, orb, spell]] of SHOWN.entries()) {
  g.fillStyle = '#ffe2a8'; name.split(', ').forEach((text, line) => g.fillText(text, 6, 22 + row * (H * Z + 4) + 90 + line * 18));
  const charge = Math.max(12, labBook.spells.get(spell)!.castTicks);
  for (const [col, moment] of MOMENTS.entries()) {
    const me: Actor = { id: 'me', ...M, facing: moment.facing, moving: moment.moving === true, held: focus, look: look(focus, orb, true) }; await ready([me]);
    const aim = { down: { x: M.x + 2, y: M.y + 50 }, up: { x: M.x + 2, y: M.y - 60 }, right: { x: M.x + 60, y: M.y }, left: { x: M.x - 60, y: M.y } }[moment.facing];
    const scene = new Scene(place, [me], moment.at === 'rest' ? [] : [{ id: 77, owner: 'me', spell, start: START, from: M, aim, charge, flight: 5, focus }], SPELL_EFFECTS), view = { x: M.x - W / 2, y: M.y - H + 14, width: W, height: H };
    const until = moment.at === 'rest' ? 8 : START + charge + (moment.at === 'go' ? 3 : -2); let canvas = scene.draw(0, view, 2); for (let tick = 1; tick <= until; tick += 1) canvas = scene.draw(tick, view, 2);
    g.drawImage(canvas, 150 + col * (W * Z + 4), 22 + row * (H * Z + 4), W * Z, H * Z);
  }
  if (film !== undefined) {
    const folder = `${out}/film-${orb ?? focus}-${light}`, me: Actor = { id: 'me', ...M, facing: 'right', held: focus, look: look(focus, orb, true) }, view = { x: M.x - 50, y: M.y - 70, width: 150, height: 96 }; mkdirSync(folder, { recursive: true }); await ready([me]);
    const scene = new Scene(place, [me], [{ id: 77, owner: 'me', spell, start: 14, from: M, aim: { x: M.x + 70, y: M.y }, charge, focus }], SPELL_EFFECTS);
    for (let tick = 0; tick < 70 + charge; tick += 1) writeFileSync(`${folder}/${String(tick).padStart(4, '0')}.png`, await scene.draw(tick, view, 2).encode('png'));
  }
}
writeFileSync(`${out}/focus-looks-${light}.png`, sheet.toBuffer('image/png'));
