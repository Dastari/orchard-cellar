/// <reference types="node" />
// Pictures of the player and target frames and of the spell bars for the owner, painted by the real kit.
// Run: HUD_REVIEW=1 npx vitest run packages/ui/src/kit/lab/hud-review.test.ts   (HUD_REVIEW_OUT=<dir>, HUD_REVIEW_ONLY=<part of a name>,
// HUD_REVIEW_WORLD=<folder of pictures of the world, for the scenes>)
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { itemDefinition, type ItemStack } from '@orchard/sim';
import { createCanvas, ImageData, loadImage } from '@napi-rs/canvas';
import { beforeAll, describe, it, vi } from 'vitest';
import { drawArt, registerArtDetail } from '../../art-density.js';
import type { LoadedAsset } from '../../assets.js';
import type { UiRect } from '../../geometry.js';
import { drawOutlinedPixelText, drawPixelText, measurePixelText, setPixelTextDensity } from '../../pixel-ui.js';
import { selectAtlasFrame } from '../../sprite.js';
import { spellOfKind, spellStack } from '../../spell-bar.js';
import { actorPose, lookSheets, wardrobeArt, wardrobeFigures, type WardrobeLook } from '../../wardrobe/index.js';
import { repositoryWardrobe } from '../../wardrobe/testing.js';
import type { UiKitArt } from '../components/art.js';
import { paintUiBarSwitch, UI_BAR_SWITCH, type UiBarFace, type UiBarSwitchLook } from '../components/bar-switch.js';
import { uiPurse } from '../components/purse.js';
import { uiHudMinimap, uiHudZone } from '../components/hud-game.js';
import { uiHotbar, uiSlot, type UiSlotStatus } from '../components/inventory.js';
import { uiSelect } from '../components/select.js';
import { uiSettingRow } from '../components/social.js';
import { uiFlex } from '../components/layout.js';
import { paintUiSelector, uiWindow } from '../components/window.js';
import { UI_ICON_CATALOG } from '../skin/icon-catalog.js';
import { paintUiTouchDisc, uiTouchAction, uiTouchPad } from '../components/touch-game.js';
import { paintUiUnitEffects, paintUiUnitFrame, uiUnitSize, UI_UNIT_SIZES, type UiUnitDesign, type UiUnitModel, type UiUnitPortrait, type UiUnitSize } from '../components/unit-frame.js';
import { paintUiRoundMap, uiRoundMapSize, type UiRoundMapLand, type UiRoundMapModel, type UiRoundMapSize } from '../components/round-map.js';
import { uiFixed } from '../layout/box.js';
import { UiElement } from '../runtime/element.js';
import { UiRoot } from '../runtime/root.js';
import { creaturePortrait, figurePortrait, FRIENDS, GROUP, HERO, HERO_HELD, HERO_PLAIN, hudEffects, PLAYER_FULL, PLAYER_LOW, PLAYER_WOUNDED, TARGETS } from './hud-review-samples.js';
import { caveAt, houseAt, islandWithFarm, paintLand, townLand, walked, type LandDot, type LandView } from './hud-review-stage.js';
import { uiTestArt, uiTestAsset, useUiTestDetailArt } from './testing/art.js';

const outDir = process.env['HUD_REVIEW_OUT'] ?? new URL('../../../../../output/hud-review/', import.meta.url).pathname, only = process.env['HUD_REVIEW_ONLY'] ?? '', worlds = process.env['HUD_REVIEW_WORLD'] ?? '';
type Context = CanvasRenderingContext2D;
let art: UiKitArt;
const loaded = new Map<string, LoadedAsset>();
const asset = (name: string): LoadedAsset => loaded.get(name)!;
function load(name: string, category: 'ui' | 'characters' | 'props', detail: string): void {
  const made = uiTestAsset(name, category); loaded.set(name, made);
  const page = made.image as unknown as { readonly width: number; readonly height: number }, frames = Object.values(made.metadata.animations).flat();
  const bands = (density: 2 | 4, file: URL) => [{ y: 0, height: page.height, load: async () => {
    const strip = await loadImage(readFileSync(file)), canvas = createCanvas(page.width * density, page.height * density), context = canvas.getContext('2d');
    frames.forEach((frame, index) => { context.drawImage(strip, index * frame.width * density, 0, frame.width * density, frame.height * density, frame.x * density, frame.y * density, frame.width * density, frame.height * density); });
    return canvas as unknown as CanvasImageSource;
  } }];
  const file = (density: number) => new URL(`../../../../assets/detail/${detail}/${name}.hd${density}.png`, import.meta.url);
  if (existsSync(file(2))) registerArtDetail(made.image, { 2: bands(2, file(2)), ...(existsSync(file(4)) ? { 4: bands(4, file(4)) } : {}) });
}
/** The drawn part of a creature's first frame. */
function drawnPart(name: string, animation: string): UiRect {
  const made = asset(name), frame = made.metadata.animations[animation]![0]!, data = (made.image as unknown as ReturnType<typeof createCanvas>).getContext('2d').getImageData(frame.x, frame.y, frame.width, frame.height).data;
  let left = 999, right = 0, top = 999, bottom = 0;
  for (let y = 0; y < frame.height; y++) for (let x = 0; x < frame.width; x++) if (data[(y * frame.width + x) * 4 + 3]! > 40) { left = Math.min(left, x); right = Math.max(right, x + 1); top = Math.min(top, y); bottom = Math.max(bottom, y + 1); }
  return { x: left, y: top, width: right - left, height: bottom - top };
}
const creature = (name: string, animation: string, look: { flip?: boolean; head?: number; down?: number; centre?: number } = {}): UiUnitPortrait => creaturePortrait(asset(name), animation, drawnPart(name, animation), look);

let bound: { readonly pixel: number } = { pixel: 1 };
async function picture(name: string, width: number, height: number, pixel: number, paint: (context: Context) => void): Promise<void> {
  if (only && !only.split(',').some(part => name.includes(part))) return;
  const canvas = createCanvas(Math.round(width * pixel), Math.round(height * pixel)), context = canvas.getContext('2d') as unknown as Context;
  // Detail drawings load when they are first painted enlarged: paint until none is missing.
  for (let pass = 0; pass < 3; pass++) { bound = { pixel }; setPixelTextDensity(pixel === 3 ? 1 : 2, pixel === 3 ? 3 : pixel / 2); context.setTransform(pixel, 0, 0, pixel, 0, 0); context.imageSmoothingEnabled = false; paint(context); await new Promise(resolve => { setTimeout(resolve, 40); }); }
  mkdirSync(outDir, { recursive: true }); writeFileSync(`${outDir}/${name}.png`, canvas.toBuffer('image/png'));
}
/** Paints kit elements at their places. */
function mount(context: Context, width: number, height: number, children: readonly (readonly [UiElement, number, number, ('left' | 'right')?])[]): void {
  const root = new UiRoot({ scale: 1, art }); root.resize(width, height);
  root.mount(uiFlex({ width: 'grow', height: 'grow' }, children.map(([child, x, y, side]) => child.setStyle({ position: 'absolute', inset: { [side === 'right' ? 'right' : 'left']: uiFixed(x), top: uiFixed(y) } }))));
  root.arrange(); root.invalidate(); root.draw(context, 0, false, { scale: bound.pixel, x: 0, y: 0 }); root.dispose(); setPixelTextDensity(bound.pixel === 3 ? 1 : 2, bound.pixel === 3 ? 3 : bound.pixel / 2);
  context.setTransform(bound.pixel, 0, 0, bound.pixel, 0, 0); context.imageSmoothingEnabled = false;
}

const DESIGNS: readonly UiUnitDesign[] = ['plate', 'medallion'];
const TITLES = { plate: 'A  The board', medallion: 'B  The medallion' } as const, LETTER = { plate: 'A', medallion: 'B' } as const;
const ITEMS: Readonly<Record<string, readonly [string, 'ui' | 'props']>> = { ash_staff: ['icon_wardrobe_ash_staff', 'ui'], sword: ['icon_weapon_iron_sword', 'ui'], axe: ['icon_tool_wood_axe', 'ui'], watering_can: ['icon_cf_watering_can', 'ui'], bow: ['icon_weapon_wooden_bow', 'ui'], arrow: ['icon_item_arrow', 'ui'], apple: ['icon_item_apple', 'ui'] };
const SPELLS = { firebolt: 'magic_fire_kindle', burst: 'magic_fire_flame_burst', wall: 'magic_fire_flame_wall', frost: 'magic_rain_frost_shard', snare: 'magic_rain_root_snare', rain: 'magic_rain_quicken', moon: 'magic_rain_harvest_moon', spark: 'magic_storm_spark', chain: 'magic_storm_chain_lightning', clap: 'magic_storm_thunderclap', ward: 'magic_wisp_ward', mend: 'magic_wisp_mend', light: 'magic_wisp_daybreak', blink: 'magic_ways_blink', hearth: 'magic_ways_hearth', portal: 'magic_ways_portal', recall: 'magic_ways_recall', mark: 'magic_ways_mark', storm: 'magic_fire_ember_storm', ice: 'magic_rain_ice_path' } as const;
const item = (itemKind: string, quantity = 1, durability?: number): ItemStack => ({ itemKind, quantity, ...(durability === undefined ? {} : { durability }) }) as ItemStack;
const spell = (name: keyof typeof SPELLS): ItemStack => spellStack(name);
type Cells = readonly (ItemStack | null)[];
const ten = (cells: Cells): Cells => Array.from({ length: 10 }, (_, index) => cells[index] ?? null);
const ITEM_BAR = ten([item('ash_staff', 1, 96), item('sword', 1, 200), item('axe', 1, 60), spell('storm'), item('watering_can', 1, 150), item('apple', 12), spell('ice'), item('bow', 1, 120), item('arrow', 48), null]);
const FIGHT_BAR = ten([spell('firebolt'), spell('burst'), spell('wall'), spell('frost'), spell('snare'), spell('spark'), spell('chain'), spell('clap'), spell('ward'), spell('mend')]);
const TRAVEL_BAR = ten([spell('blink'), spell('hearth'), spell('mark'), spell('recall'), spell('portal'), spell('light'), spell('rain'), spell('moon')]);

describe.skipIf(process.env['HUD_REVIEW'] !== '1')('pictures of the HUD', () => {
  let portraits: Record<string, UiUnitPortrait>, effects: ReturnType<typeof hudEffects>;
  const ground = new Map<string, Awaited<ReturnType<typeof loadImage>>>();
  beforeAll(async () => {
    art = await uiTestArt(); vi.stubGlobal('ImageData', ImageData);
    Object.assign(wardrobeArt, { source: await repositoryWardrobe() }); const wardrobe = await wardrobeArt.load();
    const ready = async (look: WardrobeLook) => { await Promise.all(lookSheets(look, wardrobe).flatMap(sheet => [wardrobeArt.request(sheet), wardrobeArt.request(sheet, 2)])); };
    for (const look of [HERO, HERO_HELD, HERO_PLAIN, ...FRIENDS]) await ready(look);
    for (const name of ['well_rested', 'orchard_tea', 'winded']) load(`icon_cf_effect_${name}`, 'ui', 'ui');
    for (const name of Object.values(SPELLS)) load(`icon_skill_${name}`, 'ui', 'icons');
    for (const [name, category] of Object.values(ITEMS)) load(name, category, 'icons');
    for (const name of ['actor_cf_goblin_spearman', 'npc_cf_fisherman_fin', 'wildlife_cf_cow_01', 'enemy_cf_skeleton_swordman', 'enemy_cf_slime_big_green', 'enemy_cf_skeleton_mage', 'enemy_cf_cowling_02']) load(name, 'characters', 'creatures');
    for (const name of ['icon_craft_field_map', 'icon_craft_compass']) load(name, 'ui', 'icons'); load('icon_skill_cartographer', 'ui', 'icons');
    effects = hudEffects(asset);
    if (worlds) for (const [name, file] of Object.entries({ day: 'bible/trial-after-day.png', night: 'bible/trial-after-night.png', crypt: 'guardians/room-crypt.png', town: 'biomes/desert/town-day.png', island: 'main-island/overview-after.png' })) ground.set(name, await loadImage(readFileSync(`${worlds}/${file}`)));
    const crypt = ground.get('crypt') as unknown as CanvasImageSource | undefined;
    portraits = { hero: figurePortrait(wardrobeFigures, HERO), plain: figurePortrait(wardrobeFigures, HERO_PLAIN), friend0: figurePortrait(wardrobeFigures, FRIENDS[0]!), friend1: figurePortrait(wardrobeFigures, FRIENDS[1]!), friend2: figurePortrait(wardrobeFigures, FRIENDS[2]!),
      goblin: creature('actor_cf_goblin_spearman', 'idle_down', { head: 15 }), elite: creature('enemy_cf_cowling_02', 'idle_down', { head: 17 }), fin: creature('npc_cf_fisherman_fin', 'idle_down', { head: 13 }),
      cow: creature('wildlife_cf_cow_01', 'idle_down'), slime: creature('enemy_cf_slime_big_green', 'idle'), skeleton: creature('enemy_cf_skeleton_swordman', 'idle_down', { head: 17 }), mage: creature('enemy_cf_skeleton_mage', 'idle_down', { head: 17 }),
      king: (context, box) => { if (crypt) context.drawImage(crypt, 396, 87, 53, 55, box.x, box.y, box.width, box.height); } };
  }, 60_000);

  const say = (context: Context, words: string, x: number, y: number, font: 'body' | 'bold' | 'title' = 'body', color = '#ffffff') => drawPixelText(context, art.pixel, words, x, y, { font, color });
  const frame = (context: Context, design: UiUnitDesign, size: UiUnitSize, x: number, y: number, model: UiUnitModel, portrait: UiUnitPortrait, mirrored = false) => {
    const box = uiUnitSize(design, size, model), r = { x: mirrored ? x + UI_UNIT_SIZES[design][size].width - box.width : x, y, ...box }; paintUiUnitFrame(context, art, design, size, r, model, portrait, { mirrored, time: 0 });
    if (model.effects) paintUiUnitEffects(context, art, mirrored ? r.x + r.width - 2 : x + 2, size === 'guardian' ? design === 'plate' ? y + r.height + 5 : y + 34 : y - 31, model.effects, mirrored);
  };
  /** One row of slots. */
  const bar = (cells: Cells, options: { readonly face?: UiBarFace; readonly keys?: boolean; readonly selected?: number; readonly columns?: number; readonly status?: (index: number) => UiSlotStatus | null } = {}) => uiHotbar({
    container: 'hotbar', columns: options.columns ?? 10, stack: index => cells[index] ?? null, selected: options.selected ?? -1, hotkeys: options.keys ?? true, face: options.face ?? 'item', layout: { width: 'fit', shrink: 0 },
    ...(options.status ? { cellStatus: options.status } : {}), renderContent: (context, r, stack) => paintThing(context, r, stack) });
  const paintThing = (context: Context, r: UiRect, stack: ItemStack) => {
    const name = spellOfKind(stack.itemKind), made = asset(name === null ? ITEMS[stack.itemKind]![0] : `icon_skill_${SPELLS[name as keyof typeof SPELLS]}`), at = selectAtlasFrame(made.metadata, name === null ? itemDefinition(stack.itemKind)?.iconAnimation ?? 'base' : 'base', 0) ?? Object.values(made.metadata.animations)[0]![0]!;
    context.save(); context.imageSmoothingEnabled = false; drawArt(context, made.image, at.x, at.y, at.width, at.height, r.x, r.y, r.width, r.height); context.restore();
  };
  const mapPicture = (context: Context, r: UiRect) => { const made = asset('icon_craft_field_map'), at = Object.values(made.metadata.animations)[0]![0]!; context.save(); context.imageSmoothingEnabled = false; drawArt(context, made.image, at.x, at.y, at.width, at.height, r.x, r.y, r.width, r.height); context.restore(); };
  const inHand = (stack: ItemStack) => uiSlot({ label: 'In your hand', stack, selected: true, renderContent: (context, r, held) => paintThing(context, r, held) });

  it('paints the states of both designs', async () => {
    useUiTestDetailArt();
    for (const design of DESIGNS) await picture(`${LETTER[design]}-1-states`, 480, 470, 4, context => {
      context.fillStyle = '#4c7a44'; context.fillRect(0, 0, 480, 470); context.fillStyle = '#231a22'; context.fillRect(240, 26, 240, 444); context.fillStyle = '#1a1318'; context.fillRect(0, 0, 480, 26);
      say(context, TITLES[design], 10, 8, 'title', '#ffe6b0');
      const line = (label: string, x: number, y: number) => say(context, label, x, y);
      line('Full', 14, 34); frame(context, design, 'full', 14, 46, PLAYER_FULL, portraits['hero']!);
      line('Wounded: the pale piece is the last blow', 14, 104); frame(context, design, 'full', 14, 116, PLAYER_WOUNDED, portraits['hero']!);
      line('Low health', 14, 174); frame(context, design, 'full', 14, 186, PLAYER_LOW, portraits['hero']!);
      line('With effects', 14, 244); frame(context, design, 'full', 14, 290, { ...PLAYER_WOUNDED, effects: [effects.rested, effects.fed, effects.ward, effects.winded, effects.burning] }, portraits['plain']!);
      line('Small, for the phone', 14, 350); frame(context, design, 'small', 14, 362, PLAYER_WOUNDED, portraits['hero']!); frame(context, design, 'small', 126, 362, TARGETS.enemy, portraits['goblin']!, true);
      line('Friends in your group', 14, 410); GROUP.slice(0, 2).forEach((model, index) => frame(context, design, 'party', 14 + index * 106, 424, model, portraits[`friend${index}`]!)); frame(context, design, 'party', 14, 447, GROUP[2]!, portraits['friend2']!);
      line('Enemy', 260, 34); frame(context, design, 'full', 260, 46, TARGETS.enemy, portraits['goblin']!, true);
      line('It is about to strike', 260, 104); frame(context, design, 'full', 260, 116, TARGETS.casting, portraits['goblin']!, true);
      line('Elite, with effects', 260, 172); frame(context, design, 'full', 260, 212, { ...TARGETS.elite, effects: [effects.burning, effects.slowed] }, portraits['elite']!, true);
      line('Person', 260, 270); frame(context, design, 'full', 260, 282, TARGETS.person, portraits['fin']!, true);
      line('Animal', 260, 338); frame(context, design, 'full', 260, 350, TARGETS.animal, portraits['cow']!, true);
      line('Thing', 260, 404); frame(context, design, 'full', 260, 416, TARGETS.thing, (c, r) => paintTarget(c, r), true);
    });
  }, 120_000);
  const paintTarget = (context: Context, r: UiRect) => { const cx = r.x + r.width / 2, cy = r.y + r.height / 2 + 1; [['#3a2018', 15], ['#e8c890', 14], ['#b84838', 11], ['#f0dcb0', 8], ['#b84838', 5], ['#ffe890', 2]].forEach(([ink, radius]) => { for (let y = -Number(radius); y < Number(radius); y++) { const half = Math.round(Math.sqrt(Number(radius) ** 2 - (y + .5) ** 2)); context.fillStyle = String(ink); context.fillRect(cx - half, cy + y, half * 2, 1); } }); };

  // The world lies under the interface at two of its pixels to one unit, as in the game.
  const world = (context: Context, name: string, width: number, height: number, left: number, top: number) => {
    const image = ground.get(name); if (!image) { context.fillStyle = name === 'night' ? '#1c2c3c' : '#4c8a48'; context.fillRect(0, 0, width, height); return; }
    context.drawImage(image as unknown as CanvasImageSource, left, top, width * 2, height * 2, 0, 0, width, height);
  };
  const stand = (context: Context, look: WardrobeLook, x: number, y: number, facing: 'down' | 'left' | 'right' | 'up' = 'down') => {
    const pose = actorPose(look, { facing, moving: false, frame: 0 }, wardrobeArt.wardrobe), figure = wardrobeFigures.figure(look, pose); if (!figure) return;
    context.fillStyle = 'rgba(16,20,30,.35)'; context.beginPath(); context.ellipse(x, y, 8, 3, 0, 0, Math.PI * 2); context.fill();
    context.save(); if (facing === 'left') { context.translate(x * 2, 0); context.scale(-1, 1); } drawArt(context, figure.image, 0, 0, 64, 64, x - 32, y - 40, 64, 64); context.restore();
  };
  const beast = (context: Context, name: string, animation: string, x: number, y: number, marked = false) => {
    const made = asset(name), at = made.metadata.animations[animation]![0]!, part = drawnPart(name, animation);
    if (marked) { context.strokeStyle = '#ff6a4c'; context.lineWidth = 1; context.beginPath(); context.ellipse(x, y - 1, part.width / 2 + 4, 5, 0, 0, Math.PI * 2); context.stroke(); }
    drawArt(context, made.image, at.x, at.y, at.width, at.height, x - part.x - Math.round(part.width / 2), y - part.y - part.height, at.width, at.height);
  };
  interface Scene { readonly world: string; readonly at: readonly [number, number]; readonly zone: string; readonly player: UiUnitModel; readonly target?: readonly [UiUnitModel, string]; readonly guardian?: readonly [UiUnitModel, string]; readonly group?: boolean; readonly prompt?: string; readonly round?: { readonly model: UiRoundMapModel; readonly land: UiRoundMapLand; readonly size?: UiRoundMapSize };
    readonly people?: (context: Context, middle: number, floor: number) => void; readonly bars?: { readonly number: number; readonly both?: boolean; readonly cells?: Cells; readonly status?: (index: number) => UiSlotStatus | null } }
  const STEP = 33;
  /** The whole interface over a piece of the world. */
  const scene = (context: Context, design: UiUnitDesign, width: number, height: number, kind: 'desktop' | 'phone' | 'side', made: Scene) => {
    world(context, made.world, width, height, made.at[0], made.at[1]);
    const phone = kind === 'phone', middle = Math.round(width / 2), touch = kind !== 'desktop', number = made.bars?.number ?? 1, both = made.bars?.both === true, spells = number > 1, face: UiBarFace = spells ? 'spell' : 'item';
    made.people?.(context, middle, Math.round(height * (phone ? .69 : .55)));
    const barWidth = phone ? 148 : 298, tall = phone ? 64 : 31, foot = phone ? 12 : 5, x = middle - Math.round(barWidth / 2) - (phone ? 16 : 0), y = height - foot - tall, size: UiUnitSize = phone ? 'small' : 'full';
    const upper = both ? y - STEP : y, sw = phone ? { x: x + barWidth + 3, y, width: UI_BAR_SWITCH.touchWidth, height: 64 } : { x: x + barWidth + 3, y: upper, width: UI_BAR_SWITCH.width, height: 31 };
    const cells = made.bars?.cells ?? (number === 2 ? FIGHT_BAR : number === 3 ? TRAVEL_BAR : ITEM_BAR), columns = phone ? 5 : 10;
    const rows: (readonly [UiElement, number, number, ('left' | 'right')?])[] = both
      ? [[bar(cells, { face: 'spell', ...(made.bars?.status ? { status: made.bars.status } : {}) }), x, upper], [bar(ITEM_BAR, { keys: false, selected: 0 }), x, y]]
      : [[bar(cells, { face, columns, ...(spells ? {} : { selected: 0 }), ...(made.bars?.status ? { status: made.bars.status } : {}) }), x, y], ...(spells && !phone ? [[inHand(item('ash_staff', 1, 96)), x - 36, y] as const] : [])];
    mount(context, width, height, [...rows, [uiPurse({ balance: phone ? 10_205n : 34_673n, onOpen: () => {} }).setStyle({ width: uiFixed(phone ? 99 : 110), height: uiFixed(26) }), 6, height - 35, 'right'], ...(made.round ? [] : [[uiHudZone({ title: () => made.zone, moon: () => 'waxing_crescent', online: () => 3, onPlayers: () => {} }), 6, 6] as const,
      [uiHudMinimap({ render: (pen, r) => { const image = ground.get(made.world); if (image) pen.drawImage(image as unknown as CanvasImageSource, 200, 200, 700, 440, r.x, r.y, r.width, r.height); pen.fillStyle = '#fff6e0'; pen.fillRect(r.x + r.width / 2 - 2, r.y + r.height / 2 - 2, 4, 4); }, zoom: () => 2, onZoom: () => {} }), 6, 6, 'right'] as const]),
      ...(touch ? [[uiTouchPad({ knob: { x: .3, y: -.2 } }), 14, height - (phone ? 104 : 116)] as const, ...([['Hold', 'touch.block', 'danger', 28, 124], ['F', 'touch.tool', 'primary', 74, 84], ['Space', 'touch.jump', 'primary', 28, 84], ['R', 'touch.dodge', 'info', 74, 50], ['E', 'touch.hand', 'success', 28, 50]] as const).map(([key, icon, tone, right, up]) => [uiTouchAction({ label: key, key, icon, tone, size: 30 }), right - 14, height - up - (phone ? 20 : 26), 'right'] as const)] : [])]);
    ['hud.gear', 'hud.hammer', 'hud.wrench'].forEach((icon, index) => paintUiTouchDisc(context, art, { x: 8 + index * 27, y: height - 33, width: 23, height: 25 }, { tone: 'primary', icon, pressed: false, lit: false }));
    paintUiBarSwitch(context, art, sw, { bar: number, face });
    if (made.round) { const round = made.round.size ?? 'full', wide = uiRoundMapSize(design, round, made.round.model); paintUiRoundMap(context, art, design, round, { x: width - wide.width - 6, y: 4, ...wide }, made.round.model, made.round.land, { fieldMap: mapPicture }); }
    const box = UI_UNIT_SIZES[design][size], line = (both ? upper : y) - box.height - 5, out = phone ? 0 : Math.round((114 - (barWidth - box.width * 2)) / 2);
    const left = phone ? middle - 107 : x - out, right = phone ? middle + 107 - box.width : x + barWidth + out - box.width;
    frame(context, design, size, left, line, made.player, portraits['hero']!);
    if (made.target) frame(context, design, size, right, line, made.target[0], portraits[made.target[1]]!, true);
    if (made.guardian) { const big = UI_UNIT_SIZES[design]['guardian']; frame(context, design, 'guardian', middle - big.width / 2, 12, made.guardian[0], portraits[made.guardian[1]]!); }
    if (made.group) GROUP.forEach((model, index) => frame(context, design, 'party', 10, (made.round ? 10 : 40) + index * 25, model, portraits[`friend${index}`]!));
    if (made.prompt) { const wide = measurePixelText(made.prompt) + 14; context.fillStyle = '#120c18'; context.fillRect(middle - wide / 2, line - (phone ? 24 : -30), wide, 15); drawOutlinedPixelText(context, art.pixel, made.prompt, middle, line - (phone ? 20 : -34), { align: 'center', color: '#fff0cf', outlineColor: '#120c18' }); }
  };
  const fight = (context: Context, x: number, y: number) => { stand(context, HERO_HELD, x - 26, y + 8, 'right'); beast(context, 'actor_cf_goblin_spearman', 'idle_down', x + 30, y + 6, true); };
  const SCENES = {
    day: { world: 'day', at: [200, 200], zone: 'Overworld', player: PLAYER_WOUNDED, target: [TARGETS.casting, 'goblin'], people: fight },
    person: { world: 'day', at: [256, 210], zone: 'Overworld', player: PLAYER_FULL, target: [TARGETS.person, 'fin'], people: (context, x, y) => { stand(context, HERO_HELD, x - 22, y + 24, 'right'); beast(context, 'npc_cf_fisherman_fin', 'idle_down', x + 10, y + 22); } },
  } satisfies Record<string, Scene>;
  const night = (): Scene => ({ world: 'night', at: [200, 200], zone: 'Overworld', player: { ...PLAYER_LOW, effects: [effects.fed, effects.winded, effects.burning] }, target: [{ ...TARGETS.elite, effects: [effects.slowed] }, 'elite'], people: (context, x, y) => { stand(context, HERO_HELD, x - 26, y + 8, 'right'); beast(context, 'enemy_cf_cowling_02', 'idle_down', x + 32, y + 8, true); } });
  it('paints the scenes', async () => {
    for (const design of DESIGNS) {
      const name = LETTER[design];
      await picture(`${name}-2-fight-by-day`, 640, 360, 4, context => scene(context, design, 640, 360, 'desktop', SCENES.day));
      await picture(`${name}-3-low-health-elite-night`, 640, 360, 4, context => scene(context, design, 640, 360, 'desktop', night()));
      await picture(`${name}-4-friendly-person`, 640, 360, 4, context => scene(context, design, 640, 360, 'desktop', SCENES.person));
      await picture(`${name}-5-phone`, 390, 800, 3, context => scene(context, design, 390, 800, 'phone', { ...SCENES.day, world: 'town', at: [560, 0] }));
      await picture(`${name}-6-phone-sideways`, 844 * .8, 390 * .8, 3, context => scene(context, design, 675, 312, 'side', { ...night(), at: [120, 260] }));
    }
  }, 180_000);

  it('paints the guardian and the group', async () => {
    for (const design of DESIGNS) await picture(`${LETTER[design]}-7-guardian-and-group`, 405, 232, 4, context => {
      const image = ground.get('crypt') as unknown as CanvasImageSource; context.fillStyle = '#0c0a10'; context.fillRect(0, 0, 445, 232);
      if (image) { context.drawImage(image, 200, 152, 810, 372, 0, 46, 405, 186); context.drawImage(image, 200, 400, 810, 92, 0, 0, 405, 46); }
      const big = UI_UNIT_SIZES[design]['guardian']; frame(context, design, 'guardian', Math.round((405 - big.width) / 2), 8, { ...TARGETS.guardian, effects: [effects.burning, effects.slowed] }, portraits['king']!);
      GROUP.forEach((model, index) => frame(context, design, 'party', 8, 104 + index * 26, model, portraits[`friend${index}`]!));
    });
  }, 60_000);
  it('paints the ultrawide screen', async () => {
    for (const design of DESIGNS) await picture(`${LETTER[design]}-8-ultrawide`, 768, 329, 4, context => scene(context, design, 768, 329, 'desktop', { ...SCENES.day, at: [0, 200], player: { ...PLAYER_WOUNDED, effects: [effects.rested, effects.fed] }, target: [TARGETS.enemy, 'goblin'], group: true }));
  }, 60_000);

  const COOLING = (index: number): UiSlotStatus | null => index === 0 ? { cooldown: { fraction: .35 } } : index === 2 ? { cooldown: { fraction: .8 } } : index === 6 ? { cooldown: { fraction: .55 } } : null;
  const place = (context: Context, x: number, y: number, face: UiBarFace, cells: Cells, options: Parameters<typeof bar>[1], look: UiBarSwitchLook) => {
    mount(context, 480, 520, [[bar(cells, { face, ...options }), x, y]]); paintUiBarSwitch(context, art, { x: x + 301, y, width: UI_BAR_SWITCH.width, height: 31 }, look);
  };
  it('paints the bars', async () => {
    await picture('bars-1-the-four-bars', 480, 236, 4, context => {
      context.fillStyle = '#4c7a44'; context.fillRect(0, 0, 480, 236); context.fillStyle = '#231a22'; context.fillRect(240, 26, 240, 210); context.fillStyle = '#1a1318'; context.fillRect(0, 0, 480, 26); say(context, 'The bars', 10, 8, 'title', '#ffe6b0');
      const rows: readonly (readonly [string, UiBarFace, Cells])[] = [['1  Items, and spells too', 'item', ITEM_BAR], ['2  Spells only: for a fight', 'spell', FIGHT_BAR], ['3  Spells only: for the road', 'spell', TRAVEL_BAR], ['4  Spells only: still empty', 'spell', ten([])]];
      rows.forEach(([label, face, cells], index) => { say(context, label, 80, 32 + index * 51); place(context, 80, 43 + index * 51, face, cells, index === 0 ? { selected: 0 } : {}, { bar: index + 1, face }); if (index > 0) mount(context, 480, 236, [[inHand(item('ash_staff', 1, 96)), 44, 43 + index * 51]]); });
    });
    await picture('bars-2-states', 480, 344, 4, context => {
      context.fillStyle = '#3b5f3a'; context.fillRect(0, 0, 480, 344); context.fillStyle = '#1a1318'; context.fillRect(0, 0, 480, 26); say(context, 'What a spell bar can say', 10, 8, 'title', '#ffe6b0');
      const corner = (x: number, y: number, tone: 'confirm' | 'deny') => paintUiSelector(context, art.skin.selector, tone, { x, y, width: 28, height: 31 });
      say(context, 'Ready. The spell with green corners waits for its aim', 60, 32); place(context, 60, 43, 'spell', FIGHT_BAR, { selected: 0 }, { bar: 2, face: 'spell' });
      say(context, 'Three spells cool down', 60, 83); place(context, 60, 94, 'spell', FIGHT_BAR, { status: COOLING }, { bar: 2, face: 'spell' });
      say(context, 'Too little Mana for the dear ones', 60, 134); place(context, 60, 145, 'spell', FIGHT_BAR, { status: index => [1, 2, 6, 7].includes(index) ? { lack: 'mana' } : null }, { bar: 2, face: 'spell' });
      say(context, 'No staff or wand in hand', 60, 185); place(context, 60, 196, 'spell', FIGHT_BAR, { status: () => ({ lack: 'tool' }) }, { bar: 2, face: 'spell' });
      say(context, 'Spells with an ingredient show the casts that are left; one has none', 60, 236); place(context, 60, 247, 'spell', TRAVEL_BAR, { status: index => index === 1 ? { uses: 7 } : index === 4 ? { uses: 0, lack: 'item' } : index === 5 ? { uses: 24 } : null }, { bar: 3, face: 'spell' });
      say(context, 'A spell may land here', 60, 289); say(context, 'An item is refused and goes back', 212, 289); place(context, 60, 306, 'spell', TRAVEL_BAR.map((cell, index) => index === 2 || index === 7 ? null : cell), {}, { bar: 3, face: 'spell' }); corner(60 + 2 * 30, 306, 'confirm'); corner(60 + 7 * 30, 306, 'deny');
      const held = (stack: ItemStack, x: number, y: number, refused: boolean, face: UiBarFace) => { mount(context, 480, 344, [[uiSlot({ label: 'Held', stack, face, renderContent: (pen, r, thing) => paintThing(pen, r, thing) }), x, y]]);
        if (refused) { const entry = art.skin.icon['icon_catalog.catalog.0']!, at = selectAtlasFrame(entry.asset.metadata, 'catalog', UI_ICON_CATALOG.find(icon => icon.name === 'cross_red_small')!.index)!; drawArt(context, entry.asset.image, at.x, at.y, at.width, at.height, x - 3, y - 3, 12, 12); } };
      held(spell('ward'), 60 + 2 * 30 + 8, 312, false, 'spell'); held(item('axe', 1, 60), 60 + 7 * 30 + 9, 312, true, 'item');
    });
    await picture('bars-3-the-switch', 200, 96, 10, context => {
      context.fillStyle = '#4c7a44'; context.fillRect(0, 0, 200, 96);
      const at = (label: string, x: number, look: UiBarSwitchLook, tall = false) => { say(context, label, x, 6); paintUiBarSwitch(context, art, { x, y: 18, width: tall ? UI_BAR_SWITCH.touchWidth : UI_BAR_SWITCH.width, height: tall ? 64 : 31 }, look); };
      at('Items', 8, { bar: 1, face: 'item' }); at('Spells', 42, { bar: 2, face: 'spell' }); at('Pointed at', 76, { bar: 2, face: 'spell', hot: 'up' }); at('Phone', 134, { bar: 3, face: 'spell', down: 'down' }, true); paintUiBarSwitch(context, art, { x: 164, y: 18, width: 26, height: 64 }, { bar: 1, face: 'item' });
    });
    for (const design of DESIGNS) {
      const letter = LETTER[design], one: Scene = { ...SCENES.day, target: [TARGETS.enemy, 'goblin'], bars: { number: 2, status: COOLING } };
      await picture(`bars-4-in-the-game-${letter}`, 640, 360, 4, context => scene(context, design, 640, 360, 'desktop', one));
      await picture(`bars-5-both-at-once-${letter}`, 640, 360, 4, context => scene(context, design, 640, 360, 'desktop', { ...one, bars: { number: 2, both: true, status: COOLING } }));
      await picture(`bars-6-phone-${letter}`, 390, 800, 3, context => scene(context, design, 390, 800, 'phone', { ...one, world: 'town', at: [560, 0] }));
    }
  }, 180_000);

  it('paints both designs without colour', async () => {
    await picture('AB-9-without-colour', 330, 236, 6, context => {
      context.fillStyle = '#4c7a44'; context.fillRect(0, 0, 330, 236);
      DESIGNS.forEach((design, column) => { const x = 8 + column * 164; say(context, TITLES[design], x, 8, 'bold');
        frame(context, design, 'full', x, 24, PLAYER_WOUNDED, portraits['hero']!); frame(context, design, 'full', x, 80, PLAYER_LOW, portraits['hero']!); frame(context, design, 'full', x, 136, TARGETS.casting, portraits['goblin']!, true); });
      ([['fed', 0], ['ward', 1], ['winded', 2], ['burning', 3]] as const).forEach(([name, index]) => paintUiUnitEffects(context, art, 90 + index * 40, 198, [effects[name]]));
      context.save(); context.globalCompositeOperation = 'saturation'; context.fillStyle = '#808080'; context.fillRect(0, 0, 330, 236); context.restore();
    });
  }, 60_000);
  it('paints the settings for the bars', async () => {
    await picture('bars-7-settings', 344, 162, 4, context => {
      context.fillStyle = '#3c5c3c'; context.fillRect(0, 0, 344, 162);
      const choice = (id: string, value: string, options: readonly (readonly [string, string])[]) => { const made = uiSelect({ id, label: id, options: options.map(([key, label]) => ({ value: key, label })), value, onChange: () => {}, layout: { width: uiFixed(132) } }); return made; };
      const page = uiFlex({ direction: 'column', gap: 4, width: uiFixed(286) }, [
        uiSettingRow('Bars on the screen', choice('bars', 'one', [['one', 'One at a time'], ['both', 'Items and spells']])),
        uiSettingRow('Items to spells and back', choice('swap', 'Backquote', [['Backquote', '`  left of 1'], ['KeyT', 'T'], ['KeyY', 'Y'], ['KeyU', 'U']])),
        uiSettingRow('Ctrl + wheel turns the bars', choice('wheel', 'on', [['on', 'Yes'], ['off', 'No']])),
        uiSettingRow('Numbers on the bars', choice('numbers', 'always', [['always', 'Always'], ['low', 'Only when low']])),
      ]);
      mount(context, 344, 162, [[uiWindow({ id: 'settings', title: 'Settings', onClose: () => {}, children: [page] }), 6, 4]]);
    });
  }, 60_000);

  // The round map (UI-D6). The farm of the scenes lies in the middle of the main island.
  const FARM = [240, 285] as const, HOME = [FARM[0] + 25, FARM[1] + 19] as const;
  let island: ((x: number, y: number) => string) | null = null;
  const pixelsOf = (name: string) => { const image = ground.get(name)!, canvas = createCanvas(image.width, image.height), context = canvas.getContext('2d'); context.drawImage(image, 0, 0); return context.getImageData(0, 0, image.width, image.height) as unknown as { data: Uint8ClampedArray; width: number; height: number }; };
  const landOf = (view: Partial<LandView> & { readonly pixels: number }): UiRoundMapLand => (context, glass) => { island ??= ground.has('island') && ground.has('day') ? islandWithFarm(pixelsOf('island'), pixelsOf('day'), ...FARM) : () => '#3e8948'; paintLand(context, glass, { at: island, x: HOME[0], y: HOME[1], ...view }); };
  let town: ((x: number, y: number) => string) | null = null;
  const townRound: UiRoundMapLand = (context, glass) => { town ??= ground.has('town') ? townLand(pixelsOf('town')) : () => '#e8a261'; paintLand(context, glass, { at: town, x: 28, y: 35, pixels: 1, known: walked([[28, 35], [40, 20], [70, 24]]) }); };
  const KNOWN = walked([[HOME[0] - 60, HOME[1] + 26], [HOME[0] - 31, HOME[1] + 12], [HOME[0] - 18, HOME[1] + 15], [HOME[0], HOME[1]], [HOME[0] + 12, HOME[1] + 6], [HOME[0] + 26, HOME[1] - 5], [HOME[0] + 30, HOME[1] - 22], [HOME[0] + 44, HOME[1] - 60]]), BASE = { zone: 'Overworld', online: 3, compass: false, fieldMap: false } satisfies UiRoundMapModel;
  const MARKS = [{ sign: 'quest', turn: .95 }, { sign: 'home', turn: 4.1 }, { sign: 'friend', turn: 2.5 }] as const;
  const WATCH = { time: '14:20', date: 'Autumn 12', moon: 'waxing_crescent' } as const, COMPASS: UiRoundMapModel = { ...BASE, compass: true, marks: MARKS }, MAP: UiRoundMapModel = { ...BASE, fieldMap: true }, BOTH: UiRoundMapModel = { ...COMPASS, fieldMap: true, watch: WATCH };
  const PEOPLE: readonly LandDot[] = [{ x: HOME[0] + 11, y: HOME[1] + 3, colour: '#f1b34b', size: 3, kind: 'person' }, { x: HOME[0] - 13, y: HOME[1] + 7, colour: '#f1b34b', size: 3, kind: 'person' }, { x: HOME[0] - 5, y: HOME[1] - 11, colour: '#64b7e8', size: 5, kind: 'player' }];
  const THINGS: readonly LandDot[] = [{ x: HOME[0] + 9, y: HOME[1] - 9, colour: '#e8c050', size: 2 }, { x: HOME[0] + 11, y: HOME[1] - 8, colour: '#e8c050', size: 2 }, { x: HOME[0] + 21, y: HOME[1] - 3, colour: '#64b7e8', size: 3 }, { x: HOME[0] - 16, y: HOME[1] - 5, colour: '#f2c66d', size: 5, kind: 'door' }];
  it('paints the round map', async () => {
    for (const design of DESIGNS) {
      const letter = LETTER[design], round = (context: Context, label: string, more: string, x: number, y: number, size: UiRoundMapSize, model: UiRoundMapModel, land: UiRoundMapLand) => {
        say(context, label, x, y, 'bold'); say(context, more, x, y + 11, 'body', '#e4dcd0'); const wide = uiRoundMapSize(design, size, model); paintUiRoundMap(context, art, design, size, { x: x + (size === 'full' ? 4 : 0), y: y + 24, ...wide }, model, land, { fieldMap: mapPicture });
      };
      await picture(`minimap-${letter}-1-what-you-carry`, 480, 398, 4, context => {
        context.fillStyle = '#4c7a44'; context.fillRect(0, 0, 480, 398); context.fillStyle = '#2a2230'; context.fillRect(0, 212, 480, 186); context.fillStyle = '#1a1318'; context.fillRect(0, 0, 480, 26);
        say(context, `${TITLES[design]}: the round map`, 10, 8, 'title', '#ffe6b0');
        round(context, 'Nothing', 'Only the ground you see', 12, 34, 'full', BASE, landOf({ pixels: 2 }));
        round(context, 'Pocket Compass', 'Arrows to what you follow', 168, 34, 'full', COMPASS, landOf({ pixels: 2 }));
        round(context, 'Field Map', 'Known ground, zoom, large map', 324, 34, 'full', { ...MAP, zoomOut: false }, landOf({ pixels: 1, known: KNOWN }));
        round(context, 'Watch, worn', 'Time, date with season, moon', 12, 220, 'full', { ...BASE, watch: WATCH }, landOf({ pixels: 2 }));
        round(context, 'All three', 'Everything together', 168, 220, 'full', BOTH, landOf({ pixels: 1, known: KNOWN }));
        round(context, 'Cartographer, the skill', 'People and players you see', 324, 220, 'full', BASE, landOf({ pixels: 2, dots: PEOPLE }));
      });
      await picture(`minimap-${letter}-2-skills-and-sizes`, 480, 372, 4, context => {
        context.fillStyle = '#4c7a44'; context.fillRect(0, 0, 480, 372); context.fillStyle = '#1a1318'; context.fillRect(0, 0, 480, 26); say(context, `${TITLES[design]}: skills and sizes`, 10, 8, 'title', '#ffe6b0');
        round(context, 'In a cave', 'Compass: the way out', 12, 34, 'full', { ...COMPASS, zone: 'Old Mine', marks: [{ sign: 'door', turn: 5.1 }] }, (pen, glass) => paintLand(pen, glass, { at: caveAt, x: 0, y: 0, pixels: 2 }));
        round(context, 'In a house', 'The rooms, a little larger', 168, 34, 'full', { ...BASE, zone: 'Your House' }, (pen, glass) => paintLand(pen, glass, { at: houseAt, x: 0, y: 1, pixels: 4 }));
        round(context, 'With other skills', 'Ore, fish, doors; closest zoom', 324, 34, 'full', { ...BOTH, zoomIn: false, marks: [{ sign: 'quest', turn: .5, far: 28 }, MARKS[1], MARKS[2]] }, landOf({ pixels: 4, known: KNOWN, dots: [...PEOPLE, ...THINGS] }));
        round(context, 'Small, nothing', 'For the phone', 12, 222, 'small', BASE, landOf({ pixels: 4 / 3 })); round(context, 'Small, all', 'A tap opens the large map', 130, 222, 'small', BOTH, landOf({ pixels: 1, known: KNOWN }));
        round(context, 'Closed', 'Just the name', 262, 222, 'closed', BASE, () => {}); round(context, 'Closed, with a watch', 'The moon', 262, 288, 'closed', { ...BASE, watch: WATCH }, () => {}); round(context, 'Closed, compass', 'An arrow to the quest', 370, 222, 'closed', COMPASS, () => {}); round(context, 'Closed, both', 'Moon and arrow', 370, 288, 'closed', { ...COMPASS, watch: WATCH }, () => {});
      });
      const near = (model: UiRoundMapModel, view: Partial<LandView> & { readonly pixels: number }, size: UiRoundMapSize = 'full') => ({ model, land: landOf(view), size });
      await picture(`minimap-${letter}-3-in-the-game-nothing`, 640, 360, 4, context => scene(context, design, 640, 360, 'desktop', { ...SCENES.day, target: [TARGETS.enemy, 'goblin'], round: near(BASE, { pixels: 2 }) }));
      await picture(`minimap-${letter}-4-in-the-game-all`, 640, 360, 4, context => scene(context, design, 640, 360, 'desktop', { ...SCENES.day, target: [TARGETS.enemy, 'goblin'], group: true, round: near(BOTH, { pixels: 1, known: KNOWN, dots: PEOPLE }) }));
      await picture(`minimap-${letter}-5-phone`, 390, 800, 3, context => scene(context, design, 390, 800, 'phone', { ...SCENES.day, world: 'town', at: [560, 0], round: { model: { ...BOTH, zone: 'Overworld' }, land: townRound, size: 'small' } }));
      await picture(`minimap-${letter}-6-phone-sideways`, 675, 312, 3, context => scene(context, design, 675, 312, 'side', { ...night(), at: [120, 260], round: near(COMPASS, { pixels: 4 / 3 }, 'small') }));
      await picture(`minimap-${letter}-7-ultrawide`, 768, 329, 4, context => scene(context, design, 768, 329, 'desktop', { ...SCENES.day, at: [0, 200], target: [TARGETS.enemy, 'goblin'], group: true, round: near(BOTH, { pixels: 2, known: KNOWN }) }));
    }
  }, 180_000);
});
