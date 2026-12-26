import type { Recording, WorldSound } from './recorded.js';

export const spellSounds = {
  fire: 'fire', flame_wall: 'fire', flame_burst: 'fire', kindle: 'fire', ember_storm: 'fire',
  chain_lightning: 'storm', spark: 'storm', thunderhead: 'storm', thunderclap: 'storm', charge: 'storm', taunt: 'light',
  rain: 'rain', frost_shard: 'ice', ice_path: 'ice', root_snare: 'earth', snare_trap: 'earth', quicken: 'earth', quicken_growth: 'earth',
  daybreak: 'light', mend: 'light', ward: 'light', wisp: 'light', harvest_moon: 'light',
  blink: 'ways', hearth: 'ways', hearth_recall: 'ways', lodestone: 'ways', portal: 'ways', mark: 'ways', recall: 'ways',
  warm_breeze: 'ways', fair_wind: 'ways', lift: 'ways', mist_veil: 'ways', spirit_friend: 'ways', root_bridge: 'earth', stone_skin: 'earth', quake: 'earth',
  calm: 'light', hanging_lantern: 'light', chain_of_light: 'light', arrow_shell: 'light', starfall: 'light', mirror: 'ice',
  ichor_bolt: 'ichor', bone_armour: 'death', wraith_step: 'death', raise_dead: 'death', ichor: 'ichor',
} as const;
type School = typeof spellSounds[keyof typeof spellSounds];
export const spellPhases = ['aim', 'charge', 'release', 'flight', 'impact', 'linger', 'end', 'cancel', 'mana'] as const;
export type SoundPhase = typeof spellPhases[number];

// Recorded accents sit below the pitched content cues. Each list follows spellPhases.
const colours: Record<School, readonly [Recording, Recording, Recording, Recording, Recording, Recording, Recording, Recording, Recording]> = {
  fire: ['pop', 'coals', 'blade', 'sweep', 'pop', 'coals', 'steam', 'steam', 'click'],
  storm: ['click', 'gust', 'wood_cracking', 'sweep', 'thunder', 'gust', 'river', 'keys', 'click'],
  rain: ['drip', 'river', 'splash', 'sweep', 'splash', 'rain', 'drip', 'drip', 'click'],
  ice: ['click', 'chime', 'sweep', 'gust', 'wood_cracking', 'drip', 'keys', 'drip', 'click'],
  earth: ['leaves', 'cloth', 'leaves', 'sweep', 'bough', 'leaves', 'sand', 'leaves', 'click'],
  light: ['click', 'cloth', 'chime', 'sweep', 'bell', 'chime', 'cloth', 'sweep', 'click'],
  ways: ['keys', 'gust', 'sweep', 'cloth', 'chime', 'gust', 'door', 'cloth', 'click'],
  ichor: ['drip', 'river', 'pop', 'sweep', 'splash', 'drip', 'steam', 'cloth', 'click'],
  death: ['keys', 'gust', 'bough', 'cloth', 'stone', 'howl', 'sand', 'leaves', 'click'],
};

export function spellAccent(id: string, phase: SoundPhase, material?: string): WorldSound {
  const key = id.replace(/^spell:/u, '');
  const school = Object.hasOwn(spellSounds, key) ? spellSounds[key as keyof typeof spellSounds] : 'light';
  const voice = colours[school][spellPhases.indexOf(phase)];
  const large = ['thunderclap', 'ember_storm', 'portal', 'raise_dead', 'daybreak', 'quake', 'starfall'].includes(key);
  const gain = phase === 'impact' ? (large ? 0.47 : 0.31) : phase === 'release' ? 0.27 : phase === 'mana' ? 0.34 : 0.17;
  if (phase === 'impact' && material) return { action: 'strike', gain: gain * 0.68, material };
  const pitch = phase === 'mana' || phase === 'cancel' ? 0.65
    : school === 'ichor' || school === 'death' ? 0.69 : school === 'ice' ? 1.34 : large ? 0.84 : 1;
  return { action: 'spell', recording: voice!, gain, pitch };
}

export const machines: Readonly<Record<string, Recording>> = {
  belt_bridge: 'keys', belt_corner: 'keys', belt_straight: 'keys', bin: 'wood_hit', boiler: 'steam', bucket_lift: 'bucket_lift', chute: 'wood_hit', crusher: 'hammer',
  gearbox: 'metal_hit', hand_mill: 'stone', hopper: 'metal_hit', loader: 'wood_hit', merger: 'keys',
  mill: 'wood_cracking', press: 'hammer', rope_drive: 'rope_drive', sawmill: 'wood_cracking', shaft: 'bough', shaft_trestle: 'bough', splitter: 'click', storm_jar: 'chime',
  steam_engine: 'steam', waterwheel: 'river', furnace: 'coals', crane: 'keys', train: 'steam',
  windmill: 'sailcloth', horse_walk: 'hooves', hand_crank: 'keys', power_joint: 'metal_hit', clutch: 'click', power_gauge: 'click', millstone: 'stone', packing_table: 'hammer',
  sorter: 'click', crane_arm: 'rope_pull', water_pump: 'splash', pipe: 'drip', liquid_tank: 'drip', juice_press: 'splash', essence_still: 'steam', barrel_filler: 'splash',
  spinning_frame: 'rope_pull', power_loom: 'wood_hit', paper_mill: 'splash', power_lathe: 'rope_pull', power_mixer: 'splash', fed_furnace: 'coals', drum_tannery: 'splash', foundry: 'coals', tunnel_kiln: 'coals', trip_hammer: 'metal_hit',
};

export const toolVoices: readonly (readonly [RegExp, Recording])[] = [
  // Staves to fight with: wood in the air, no spell.
  [/quarterstaff|shod_staff|serpent_staff|moon_silver_staff|storm_pole/u, 'sweep'],
  // A whip hisses, whatever it is plaited from.
  [/_whip$/u, 'sweep'], [/_sledge$/u, 'metal_hit'], [/_maul$/u, 'wood_hit'], [/_bill$/u, 'blade'],
  [/torch/u, 'coals'], [/book|scroll|paper/u, 'page'], [/wand|staff|orb/u, 'chime'], [/shear|scissor/u, 'click'],
  [/pry_bar$/u, 'pry_bar'],
  [/water|fishing|bucket|rod_reel|can_copper/u, 'splash'], [/pick|hammer|mace|morning_star|ladle|frying_pan/u, 'metal_hit'],
  [/sword|blade|sabre|dagger|scythe|sickle|dirk|rapier|kris|knife|stiletto|flamberge|halberd/u, 'blade'],
  [/bow|arrow|sling/u, 'bough'], [/hoe|shovel|spade|pitchfork/u, 'sand'], [/broom/u, 'leaves'],
  [/armour|armor|cloth|boot|glove|leather|lantern/u, 'cloth'], [/axe|hatchet|tomahawk|club|spear|trident|pike/u, 'sweep'],
];

export function toolVoice(id: string): Recording | undefined {
  return toolVoices.find(([test]) => test.test(id))?.[1];
}

// Selecting a plan or a piece of fruit should never play the tool named in its ID.
export function heldVoice(kind: string, tags: readonly string[]): Recording {
  if (tags.includes('item.document')) return 'page';
  if (tags.includes('item.tool') || tags.includes('item.weapon')) return toolVoice(kind) ?? 'sweep';
  if (tags.includes('item.seed') || tags.includes('material.earth')) return 'sand';
  if (tags.includes('item.crop') || tags.includes('item.food') || tags.includes('material.herb')) return 'flower';
  if (tags.includes('material.wood') || tags.includes('material.bark')) return 'wood_hit';
  if (tags.includes('material.stone') || tags.includes('material.ore')) return 'stone';
  if (tags.includes('material.metal') || tags.includes('material.metalwork')) return 'keys';
  return 'cloth';
}

/** What a spell's landing sounds like on this ground. */
export function impactGround(biome: string, indoors: boolean): string {
  if (/water/u.test(biome)) return 'water';
  if (/paving|ridge|volcan/u.test(biome)) return 'stone';
  return indoors ? 'wood' : 'soil';
}
