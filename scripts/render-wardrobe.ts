/**
 * Proof pictures of the wardrobe, made with the painter the game itself uses:
 *
 *   npm run render:wardrobe                       (all of them)
 *   npm run render:wardrobe -- climbing low-walk  (only the boards with these names)
 *
 * Writes PNG files to `output/wardrobe/` (git-ignored). The outfits are drawn by lot from a fixed seed, so two runs give the same people.
 */
import { createCanvas, ImageData } from '@napi-rs/canvas';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { boatRiderLayerMaximumRows, drawOverworldAvatar, horseFrameForDirection, drawPlayerHeadPortrait, drawPlayerPaperDoll, type ActionVisual, type OverworldArt } from '@orchard/engine/overworld-art';
import { carriedLook, FIGURE_SIZE, type FigurePose, riderPose, type HoldState, heldItemLook, lookSheets, quiverItemLook, wardrobeArt, wardrobeFigures, type Wardrobe, type WardrobeLook, type WornChoice, type WornSlot, wornItemLook } from '@orchard/ui/wardrobe';
import { drawArt } from '@orchard/ui/wardrobe/testing';
import { installCanvasDetail, removeCanvasDetail, worldDetailScale } from '@orchard/engine/world-detail';
import { characterSheetFacing } from '@orchard/sim/character-animation';
import { withPlayerArt } from '@orchard/engine/player-figure';
import { bootstrapContentRegistry, type Direction } from '@orchard/sim';
import { publishWardrobe } from '../packages/tools/src/wardrobe/publish.js';

const output = new URL('../output/wardrobe/', import.meta.url), published = new URL('published/', output);
await mkdir(published, { recursive: true });
await publishWardrobe(published);
// The page's own wardrobe, also with the pictures of seeds and furniture, but without the pace of its download queue.
Object.assign(wardrobeArt, { source: { index: async () => JSON.parse(await readFile(new URL('wardrobe.json', published), 'utf8')) as unknown, picture: async (file: string) => new Uint8Array(await readFile(new URL(file, published))) } });
Object.assign(globalThis, { ImageData, document: { createElement: () => createCanvas(1, 1) } });
const wardrobe: Wardrobe = await wardrobeArt.load();

let seed = 20261222;
const random = (): number => { seed = Math.imul(seed ^ seed >>> 15, 1 | seed) + 0x6d2b79f5 | 0; return ((seed ^ seed >>> 14) >>> 0) / 4294967296; };
const pick = <T>(list: readonly T[]): T => list[Math.floor(random() * list.length)]!;
const { colours } = wardrobe;
/** The same materials, other colours. */
const recolour = (way: string | undefined): string | undefined => way?.split('/').map(entry => { const kind = entry.split('.')[0]!; return entry === '-' ? entry : `${kind}.${pick(Object.keys(colours.ramps[kind]!))}`; }).join('/');
const choose = (slot: WornSlot, chance: number): Partial<Record<WornSlot, WornChoice>> => {
  if (random() > chance) return {};
  const [piece, design] = pick(Object.entries(wardrobe.pieces).filter(([, entry]) => entry.slot === slot && !entry.people)), way = random() < .6 ? recolour(design.way) : undefined;
  return { [slot]: { piece, ...(way ? { way } : {}) } };
};
const tones = Object.keys(colours.skin.tones), held = (group: string): string[] => Object.entries(wardrobe.held).filter(([, design]) => wardrobe.sheets.get(design.sheet)!.groups.has(group)).map(([id]) => id);
function person(index: number): WardrobeLook {
  const colour = pick(Object.keys(colours.hair));
  return { skin: tones[index % tones.length]!, ...(random() < .4 ? { eyes: pick(Object.keys(colours.eyes.colours)) } : {}), hair: random() < .05 ? null : { style: pick(wardrobe.hair), colour, tie: `cloth.${pick(Object.keys(colours.ramps['cloth']!))}` },
    beard: random() < .35 ? { style: pick(wardrobe.beards), colour } : null, shirt: pick(wardrobe.starters.shirt), pants: pick(wardrobe.starters.pants), shoes: pick(wardrobe.starters.shoes),
    worn: { ...choose('head', .75), ...choose('body', .85), ...choose('cloak', .45), ...choose('legs', .8), ...choose('feet', .8), ...choose('hands', .5), ...choose('shield', .35) } };
}
const people = Array.from({ length: 30 }, (_, index) => person(index));
const appearance = (wardrobeLook: WardrobeLook): { hairKind: string; shirtKind: string; pantsKind: string; shoesKind: string; wardrobe: WardrobeLook } => ({ hairKind: '', shirtKind: '', pantsKind: '', shoesKind: '', wardrobe: wardrobeLook });
const ready = async (look: WardrobeLook): Promise<void> => { await Promise.all(lookSheets(look, wardrobe).flatMap(sheet => [wardrobeArt.request(sheet), wardrobeArt.request(sheet, 2)])); };

interface Shot { readonly look: WardrobeLook; readonly facing: Direction; readonly moving?: boolean; readonly frame?: number; readonly action?: string; readonly hold?: HoldState; readonly drawing?: boolean; readonly cast?: 'thrust' | 'released' | 'call'; readonly climbing?: boolean; readonly low?: boolean }
type Paint = (context: CanvasRenderingContext2D, x: number, y: number, zoom: number) => Promise<void> | void;
const CELL = 56, wanted = process.argv.slice(2);
/** One picture; `density` 1 is the world as it is drawn now, 2 its detail copy. */
async function board(name: string, columns: number, cells: readonly Paint[], zoom = 3, cell = CELL): Promise<void> {
  if (wanted.length > 0 && !wanted.some(part => name.startsWith(part))) return;
  const canvas = createCanvas(columns * cell * zoom, Math.ceil(cells.length / columns) * cell * zoom), context = canvas.getContext('2d') as unknown as CanvasRenderingContext2D;
  for (let y = 0; y < canvas.height / zoom / 8; y += 1) for (let x = 0; x < canvas.width / zoom / 8; x += 1) { context.fillStyle = (x + y) % 2 ? '#76a352' : '#7bab56'; context.fillRect(x * 8 * zoom, y * 8 * zoom, 8 * zoom, 8 * zoom); }
  context.imageSmoothingEnabled = false;
  for (const [index, paint] of cells.entries()) await paint(context, index % columns * cell + cell / 2, Math.floor(index / columns) * cell + cell - 1, zoom);
  await writeFile(new URL(name, output), canvas.toBuffer('image/png'));
}
const shot = ({ look, facing, moving = false, frame = 0, action, hold = 'rest', drawing = false, cast, climbing = false, low = false }: Shot): Paint => async (context, x, y, zoom) => {
  await ready(look); const missing = lookSheets(look, wardrobe).filter(sheet => !wardrobeArt.has(sheet)); if (missing.length > 0) throw new Error(`Not loaded: ${missing.join()}`);
  const visual = action === undefined ? null : { asset: {}, animation: `${action}_${characterSheetFacing(facing)}`, toolAnimation: '', drawTool: false } as unknown as ActionVisual;
  if (drawOverworldAvatar(context, {} as OverworldArt, x, y, facing, moving, frame, 0, 0, zoom, visual ? frame : null, visual, appearance(look), 'empty', frame, true, 'normal',
    cast === undefined ? null : { gesture: cast === 'call' ? 'call' : 'thrust', released: cast !== 'thrust' }, { hold, drawing, climbing, low }) === undefined) throw new Error('The figure was not drawn');
};
/** The same figure at 2x, as `art-density` hands it out. */
const detail = (look: WardrobeLook, group: string, index: number, flip = false, waist?: number): Paint => async (context, x, y, zoom) => {
  await posed(look, { group, index, ...(waist === undefined ? {} : { waist }) }, flip)(context, x, y, zoom);
};
const posed = (look: WardrobeLook, pose: FigurePose, flip = false): Paint => async (context, x, y, zoom) => {
  await ready(look); const box = { x: (x - 32) * zoom, y: (y - 47) * zoom };
  const figure = wardrobeFigures.figure(look, pose)!;
  const draw = (): void => { context.save(); if (flip) { context.translate(2 * box.x + 63 * zoom, 0); context.scale(-1, 1); } drawArt(context, figure.image, 0, 0, FIGURE_SIZE, FIGURE_SIZE, box.x, box.y, FIGURE_SIZE * zoom, FIGURE_SIZE * zoom); context.restore(); };
  const probe = createCanvas(FIGURE_SIZE * 2, FIGURE_SIZE * 2).getContext('2d') as unknown as CanvasRenderingContext2D;
  drawArt(probe, figure.image, 0, 0, FIGURE_SIZE, FIGURE_SIZE, 0, 0, FIGURE_SIZE * 2, FIGURE_SIZE * 2); await new Promise(resolve => { setTimeout(resolve, 5); }); draw();
};
/** Through the world pass itself, as an enlarged window shows it. */
const enlarged = (from: Shot): Paint => async (context, x, y, zoom) => {
  await ready(from.look); installCanvasDetail(context, zoom); if (!withPlayerArt(context, from.look, () => worldDetailScale(context) > 1)) throw new Error('Not at 2x');
  await shot(from)(context, x, y, zoom); removeCanvasDetail(context);
};
const faces: readonly Direction[] = ['down', 'right', 'up', 'left'];
const carrying = people.map((look, index) => index % 2 ? { ...look, held: { design: pick(held('idle_down')) } } : look);
await board('outfits-four-directions-1x.png', 12, carrying.flatMap(look => faces.map(facing => shot({ look, facing }))));
await board('outfits-four-directions-2x.png', 12, carrying.flatMap(look => faces.map(facing => detail(look, `idle_${facing === 'left' ? 'right' : facing}`, 0, facing === 'left'))), 4);
await board('walking.png', 12, carrying.slice(0, 24).map((look, index) => detail(look, `walk_${['down', 'right', 'up'][index % 3]}`, index % 6)).concat(carrying.slice(0, 24).map((look, index) => detail(look, `walk_${['down', 'right', 'up'][index % 3]}`, (index + 3) % 6))), 4);
await board('world-pass-2x.png', 8, carrying.slice(0, 16).map((look, index) => enlarged({ look, facing: faces[index % 4]!, moving: index % 2 > 0, frame: index % 6 })), 4, 48);
const work = (group: string, frames: readonly number[], from: number): Paint[] => faces.slice(0, 3).flatMap((face, side) => frames.map((frame, step) => {
  const look = { ...people[(from + side * frames.length + step) % people.length]!, held: { design: pick(held(`${group}_down`)) } }; return detail(look, `${group}_${face}`, frame);
}));
await board('tools-and-weapons.png', 12, [...work('swing_sword', [0, 1, 2, 3], 0), ...work('swing_axe', [0, 1, 3, 5], 4), ...work('swing_pickaxe', [0, 1, 3, 5], 8), ...work('swing_hoe', [0, 1, 3, 5], 12), ...work('water', [0, 2, 3, 5], 16), ...work('fish_cast', [1, 4, 12, 30], 20)], 4, 64);
const archers = people.map(look => ({ ...look, worn: { ...look.worn, shield: undefined }, quiver: { piece: pick(Object.keys(wardrobe.quivers)) }, held: { design: pick(held('idle_bow_down')) } })) as unknown as WardrobeLook[];
const compass: readonly Direction[] = ['right', 'upRight', 'up', 'upLeft', 'left', 'downLeft', 'down', 'downRight'];
await board('bow.png', 9, compass.flatMap((facing, index) => { const look = archers[index]!, by = (more: Partial<Shot>): Paint => enlarged({ look, facing, hold: 'ready', ...more });
  return [by({ hold: 'rest' }), by({ hold: 'reach' }), by({}), ...[0, 1, 2].map(frame => by({ action: 'ranged_weapon', drawing: true, frame })), by({ action: 'ranged_weapon', frame: 4 }), by({ action: 'ranged_weapon', frame: 5 }), by({ action: 'ranged_weapon', drawing: true, frame: 2, moving: true })]; }), 4, 64);
/** One of every way to carry: at rest, on the way to the hand, in the hand, walking. */
const kinds = ['iron_hoe', 'hunting_spear', 'flamberge', 'war_hammer', 'sword', 'dirk', 'club', 'ash_wand', 'sling', 'spell_book', 'bow_long', 'crossbow_light', 'lantern', 'torch', 'watering_can', 'bucket', 'wheat_seeds', 'apple', 'chest', 'archery_target'];
await board('holding.png', 16, kinds.flatMap((kind, index) => { const look = { ...people[index]!, held: carriedLook(kind)! }; return ([['rest', false], ['ready', false], ['rest', true], ['ready', true]] as const).flatMap(([hold, moving]) => faces.map(facing => enlarged({ look, facing, hold, moving, frame: 1 }))); }), 3, 56);
/** Taking out a hoe, one blow, and putting it back; the same on the move; a spell with a staff, a wand and a sling. */
const hoer = { ...people[3]!, held: carriedLook('iron_hoe')! };
await board('hoeing.png', 12, faces.flatMap(facing => [enlarged({ look: hoer, facing }), enlarged({ look: hoer, facing, hold: 'reach', action: 'swing_hoe' }), ...[1, 2, 3, 4, 5].map(frame => enlarged({ look: hoer, facing, hold: 'ready', action: 'swing_hoe', frame })), enlarged({ look: hoer, facing, hold: 'ready' }), enlarged({ look: hoer, facing, hold: 'ready', moving: true, frame: 1 }), enlarged({ look: hoer, facing, hold: 'ready', moving: true, frame: 4 }), enlarged({ look: hoer, facing, hold: 'reach' }), enlarged({ look: hoer, facing, moving: true, frame: 2 })]), 4, 64);
await board('casting.png', 12, ['ash_staff', 'ash_wand', 'spell_book', 'lantern'].flatMap((kind, index) => { const look = { ...people[index + 4]!, held: carriedLook(kind)! }; return faces.flatMap(facing => (['thrust', 'released', 'call'] as const).map(cast => enlarged({ look, facing, hold: 'ready', cast }))); })
  .concat(faces.flatMap(facing => { const look = { ...people[8]!, held: carriedLook('sling')! }; return [{ drawing: true, frame: 1 }, { frame: 4 }, { frame: 5 }].map(more => enlarged({ look, facing, hold: 'ready', action: 'ranged_weapon', ...more })); })), 4, 64);
/** Climbing from behind and from the side, and the low walk: with what is on the back, at the belt and in the hand. */
const travellers = ['iron_hoe', 'sword', 'bow_long', 'lantern', 'ash_staff', 'empty'].map((kind, index): WardrobeLook => { const held = carriedLook(kind); return { ...people[index + 10]!, ...(held ? { held } : {}) }; });
await board('climbing.png', 12, travellers.flatMap(look => (['up', 'right'] as const).flatMap(facing => [0, 1, 2, 3, 4, 5].map(frame => enlarged({ look, facing, moving: true, frame, climbing: true })))), 4, 56);
await board('low-walk.png', 12, travellers.flatMap(look => [...faces.map(facing => enlarged({ look, facing })), ...faces.map(facing => enlarged({ look, facing, low: true })), ...faces.map((facing, index) => enlarged({ look, facing, low: true, moving: true, frame: index }))]), 4, 56);
/** Bows, a crossbow and a spear in use by somebody who walks low: ready, half drawn, drawn, loosed. */
await board('low-walk-in-use.png', 16, ['bow_long', 'bow', 'bow_horn', 'crossbow_light', 'hunting_spear'].flatMap((kind, index) => { const look = { ...people[index + 12]!, held: carriedLook(kind)! };
  return (['right', 'down', 'up', 'upLeft', 'downLeft'] as const).flatMap((facing, side) => [0, 1, 2, 3].slice(side > 2 ? 2 : 0).map(step => enlarged({ look, facing, low: true, hold: 'ready', moving: kind === 'hunting_spear' && step > 1, frame: step === 3 ? 4 : step, ...(step === 0 || kind === 'hunting_spear' ? {} : { action: 'ranged_weapon', drawing: step < 3 }) }))); }), 4, 56);
/** The blow out of the low walk, step by step: low, gathered, into it, through, down again. */
await board('low-blow.png', 15, ['sword_iron', 'arming_sword', 'stiletto', 'short_sword'].filter(kind => wardrobe.held[kind] !== undefined).flatMap((kind, index) => { const look = { ...people[index + 12]!, held: { design: kind } };
  return (['right', 'down', 'up'] as const).flatMap(facing => [enlarged({ look, facing, low: true, hold: 'ready' }), ...[0, 1, 2, 3].map(frame => enlarged({ look, facing, low: true, hold: 'ready', action: 'swing_sword', frame }))]); }), 3, 56);
await board('sleeping.png', 12, people.slice(0, 24).map((look, index) => detail({ ...look, worn: { ...look.worn, ...(index % 2 ? { head: undefined } : {}) } } as WardrobeLook, index % 2 ? 'lying_right' : 'lying_down', index % 2)), 4);
await board('lights.png', 12, people.slice(0, 24).map((look, index) => enlarged({ look: { ...look, held: { design: pick(['torch_rag', 'torch_cage', 'lantern_barn', 'lantern_paper']), lit: index % 4 !== 3 } }, facing: faces[index % 4]!, moving: index >= 12, frame: index % 6 })), 4, 64);
await board('sitting-riding-jumping.png', 12, people.slice(0, 12).map((look, index) => detail(look, `sitting_${faces[index % 3]}`, 0)).concat(people.slice(12, 24).map((look, index) => detail(look, 'mount', index * 2 % 24)), carrying.slice(0, 12).map((look, index) => detail(look, `jump_${faces[index % 3]}`, index % 6)),
  // In a boat the legs are below deck: the same crop as the boat painter asks for.
  people.map(look => detail(look, 'mount', horseFrameForDirection('down', false, 0, true), false, boatRiderLayerMaximumRows('down', false, 0))).filter((_, index) => index % 3 !== 1).slice(0, 12)), 4);
const mounts = [['down', 0], ['right', 2], ['up', 4]] as const;
await board('riders.png', 12, [['hoe_plate', false], ['bow_wooden', false], ['bow_wooden', true], ['crossbow_light', true], ['sword_iron', false], ['torch_rag', false]].flatMap(([design, quiver], row) => { const look: WardrobeLook = { ...people[row + 9]!, held: { design: design as string }, ...(quiver ? { quiver: { piece: 'quiver_hunter' } } : {}) };
  return mounts.flatMap(([facing, index]) => [posed(look, riderPose(look, { facing, hold: 'rest' }, index, wardrobe)), posed(look, riderPose(look, { facing, hold: 'ready' }, index, wardrobe)), posed(look, riderPose(look, { facing, action: { kind: 'ranged_weapon', frame: 2, drawing: true } }, index, wardrobe)),
    posed(look, { ...riderPose(look, { facing, action: { kind: 'ranged_weapon', frame: 4 } }, index, wardrobe), waist: 18 })]); }), 4, 64);
await board('all-tones-and-hair.png', 10, Object.keys(wardrobe.hair).map((_, index) => index).flatMap(index => { const look: WardrobeLook = { skin: tones[index % 6]!, hair: { style: wardrobe.hair[index]!, colour: Object.keys(colours.hair)[index % 10]! }, beard: null, shirt: 'farmer_white_brown', pants: 'farmer_blue', shoes: 'brown' };
  return [detail(look, 'idle_down', 0), detail(look, 'idle_right', 0), detail(look, 'idle_up', 0), detail({ ...look, worn: { head: { piece: 'head_straw_hat' } } }, 'idle_down', 0), detail({ ...look, worn: { head: { piece: 'head_cloth_hood' } } }, 'idle_down', 0)]; }), 4, 44);
await board('portraits-and-paper-dolls.png', 10, people.slice(0, 20).flatMap((look, index): Paint[] => [async (context, x, y, zoom) => { await ready(look); drawPlayerHeadPortrait(context, {} as OverworldArt, appearance(look), { x: (x - 20) * zoom, y: (y - 44) * zoom, width: 40 * zoom, height: 40 * zoom }); },
  async (context, x, y, zoom) => { await ready(look); drawPlayerPaperDoll(context, {} as OverworldArt, appearance(look), faces[index % 4]!, { x: (x - 16) * zoom, y: (y - 44) * zoom, width: 32 * zoom, height: 44 * zoom }); }]), 4);
// Every item with an item level, on people who took the next one of each slot: what a player can make and wear.
const gear = [...bootstrapContentRegistry().items.values()].flatMap(({ id, equip }) => equip?.itemLevel === undefined ? [] : [id.slice('item:'.length)]);
const pieces = Map.groupBy(gear.flatMap(kind => { const piece = wornItemLook(kind); return piece ? [piece] : []; }), ([slot]) => slot), hands = gear.filter(kind => heldItemLook(kind)), quivers = gear.filter(kind => quiverItemLook(kind));
const dressed = hands.map((kind, index): WardrobeLook => ({ ...person(index), worn: Object.fromEntries([...pieces].flatMap(([slot, list]) => slot === 'cloak' && index % 2 ? [] : [list[index % list.length]!])),
  held: heldItemLook(kind)!, ...(/bow|sling/.test(kind) ? { quiver: quiverItemLook(quivers[index % quivers.length]!)! } : {}) }));
await board('gear-items.png', 16, dressed.map((look, index) => enlarged({ look, facing: faces[Math.floor(index / 2) % 4]!, hold: index % 2 ? 'ready' : 'rest' })), 4, 56);
console.log(`Proof pictures are in ${output.pathname}`);
