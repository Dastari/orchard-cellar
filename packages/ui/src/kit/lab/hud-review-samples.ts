import { drawArt } from '../../art-density.js';
import type { LoadedAsset } from '../../assets.js';
import type { UiRect } from '../../geometry.js';
import { selectAtlasFrame } from '../../sprite.js';
import { FIGURE_SIZE, type wardrobeFigures, type WardrobeLook } from '../../wardrobe/index.js';
import type { UiUnitEffect, UiUnitModel, UiUnitPortrait } from '../components/unit-frame.js';

/** People, creatures and moments for the pictures of the unit frames. */
export type HudPictures = (name: string) => LoadedAsset | undefined;
type Figures = Pick<typeof wardrobeFigures, 'figure'>;

export const HERO: WardrobeLook = { skin: 'light', hair: { style: 'long_wavy', colour: 'ginger' }, beard: null, shirt: 'farmer_blue', pants: 'farmer_black', shoes: 'brown', worn: { head: { piece: 'head_wizard_hat' }, body: { piece: 'body_long_robe' } } };
export const HERO_HELD: WardrobeLook = { ...HERO, held: { design: 'staff_root' } };
export const HERO_PLAIN: WardrobeLook = { ...HERO, hair: { style: 'mop', colour: 'brown' }, shirt: 'farmer_green', worn: {} };
export const FRIENDS: readonly WardrobeLook[] = [
  { skin: 'deep', hair: { style: 'dreadlocks', colour: 'black' }, beard: { style: 'short', colour: 'black' }, shirt: 'farmer_red', pants: 'farmer_blue', shoes: 'brown', worn: { body: { piece: 'body_breastplate' } } },
  { skin: 'light', hair: { style: 'twin_braids', colour: 'blonde' }, beard: null, shirt: 'farmer_green', pants: 'farmer_blue', shoes: 'brown', worn: { head: { piece: 'head_flower_garland' } } },
  { skin: 'light', hair: { style: 'quiff', colour: 'black' }, beard: null, shirt: 'farmer_purple', pants: 'farmer_blue', shoes: 'brown', worn: { head: { piece: 'head_leather_cap' }, body: { piece: 'body_leather_jerkin' } } },
];

const half = (value: number): number => Math.round(value * 2) / 2;
/** Head and shoulders, cut so that they fill the box. A hat may lose its tip, never its brim. */
export function figurePortrait(figures: Figures, look: WardrobeLook): UiUnitPortrait {
  const bust = { ...look, held: undefined, quiver: undefined, worn: { ...look.worn, shield: undefined } } as WardrobeLook;
  return (context, box) => {
    const figure = figures.figure(bust, { group: 'idle_down', index: 0 }); if (!figure) return;
    // A bare head and its shoulders are 13 of the figure's pixels tall, a hat with them 19: whole steps keep every pixel square.
    const hat = look.worn?.head !== undefined, scale = Math.max(1, half(box.width / (hat ? 19.5 : 13))), wide = box.width / scale, tall = box.height / scale;
    const left = 32 - wide / 2, top = (hat ? 34.5 : 35) - tall;
    context.save(); context.imageSmoothingEnabled = false;
    drawArt(context, figure.image, 0, 0, FIGURE_SIZE, FIGURE_SIZE, box.x - left * scale, box.y - top * scale, FIGURE_SIZE * scale, FIGURE_SIZE * scale); context.restore();
  };
}
/** A creature cut to its head when it stands upright, else shown whole; `at` is the drawn part of its cell. */
export function creaturePortrait(asset: LoadedAsset, animation: string, at: UiRect, look: { readonly flip?: boolean; readonly head?: number; readonly down?: number; readonly centre?: number } = {}): UiUnitPortrait {
  const frame = selectAtlasFrame(asset.metadata, animation, 0)!;
  return (context, box) => {
    const span = look.head ?? Math.max(at.width, at.height) + 1, scale = Math.max(1, half(box.width / span));
    const width = box.width / scale, height = box.height / scale, x = (look.centre ?? (look.head ? frame.width / 2 : at.x + at.width / 2)) - width / 2, y = look.head ? at.y + (look.down ?? 0) - 1.5 : at.y + at.height / 2 - height / 2;
    context.save(); context.imageSmoothingEnabled = false;
    if (look.flip) { context.translate(box.x * 2 + box.width, 0); context.scale(-1, 1); }
    drawArt(context, asset.image, frame.x, frame.y, frame.width, frame.height, box.x - half(x) * scale, box.y - half(y) * scale, frame.width * scale, frame.height * scale); context.restore();
  };
}
const icon = (pictures: HudPictures, name: string): UiUnitEffect['icon'] => (context, box) => {
  const asset = pictures(name), frame = asset && selectAtlasFrame(asset.metadata, 'base', 0); if (!asset || !frame) return;
  context.save(); context.imageSmoothingEnabled = false; drawArt(context, asset.image, frame.x, frame.y, frame.width, frame.height, box.x, box.y, box.width, box.height); context.restore();
};
export const hudEffects = (pictures: HudPictures) => ({
  rested: { id: 'rested', name: 'Well Rested', good: true, seconds: 6600, icon: icon(pictures, 'icon_cf_effect_well_rested') },
  fed: { id: 'fed', name: 'Orchard Tea', good: true, seconds: 252, icon: icon(pictures, 'icon_cf_effect_orchard_tea') },
  winded: { id: 'winded', name: 'Winded', good: false, seconds: 74, icon: icon(pictures, 'icon_cf_effect_winded') },
  burning: { id: 'burning', name: 'Burning', good: false, seconds: 6, icon: icon(pictures, 'icon_skill_magic_fire_kindle') },
  ward: { id: 'ward', name: 'Ward', good: true, seconds: 21, icon: icon(pictures, 'icon_skill_magic_wisp_ward') },
  slowed: { id: 'slowed', name: 'Slowed', good: false, seconds: 4, icon: icon(pictures, 'icon_skill_magic_rain_frost_shard') },
  held: { id: 'held', name: 'Held', good: false, seconds: 3, icon: icon(pictures, 'icon_skill_magic_rain_root_snare') },
} satisfies Record<string, UiUnitEffect>);

export const PLAYER_FULL: UiUnitModel = { name: 'Rosalind', kind: 'player', level: 14, health: { now: 120, full: 120 }, mana: { now: 90, full: 90 }, vigour: { now: 100, full: 100 }, hunger: { now: 92, full: 100 } };
export const PLAYER_WOUNDED: UiUnitModel = { ...PLAYER_FULL, health: { now: 71, full: 120, lost: 16 }, mana: { now: 48, full: 90 }, vigour: { now: 63, full: 100 }, hunger: { now: 58, full: 100 } };
export const PLAYER_LOW: UiUnitModel = { ...PLAYER_FULL, health: { now: 22, full: 120, lost: 9 }, mana: { now: 12, full: 90 }, vigour: { now: 8, full: 100 }, hunger: { now: 18, full: 100 }, vigourDenied: true };
export const TARGETS = {
  enemy: { name: 'Goblin Spearman', kind: 'normal', strength: 2, doing: 'A fair fight', health: { now: 31, full: 48, lost: 7 } },
  casting: { name: 'Goblin Spearman', kind: 'normal', strength: 2, health: { now: 31, full: 48 }, cast: { name: 'Thrust', share: .62 } },
  elite: { name: 'Ember Cowling', kind: 'elite', strength: 4, doing: 'Elite', health: { now: 188, full: 240 } },
  person: { name: 'Fin', kind: 'person', doing: 'Fisherman', offer: { key: 'E', words: 'Talk' } },
  animal: { name: 'Clover', kind: 'animal', doing: 'Cow, content', offer: { key: 'E', words: 'Milk' } },
  thing: { name: 'Practice Target', kind: 'thing', doing: 'For practice', health: { now: 64, full: 100 } },
  guardian: { name: 'Crypt Guardian', kind: 'guardian', doing: 'Second of three', health: { now: 540, full: 900, lost: 40 }, cast: { name: 'Bone Rain', share: .45 } },
} satisfies Record<string, UiUnitModel>;

export const GROUP: readonly UiUnitModel[] = [
  { name: 'Bram', kind: 'player', health: { now: 96, full: 140 } },
  { name: 'Odette', kind: 'player', health: { now: 84, full: 84 } },
  { name: 'Wren', kind: 'player', health: { now: 21, full: 90 } },
];
