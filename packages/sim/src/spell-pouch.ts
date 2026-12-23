import type { SlotRestriction } from './item-containers.js';

/**
 * The Spell Pouch (wiki: Roadmap/Guilds/Ingredients): beside the bag, one cell for each made ingredient and nothing
 * else. The order is stored in the world, a row per line of ingredients from refined to perfect: never change it, only
 * add at the end.
 */
export const SPELL_POUCH_ITEMS: readonly string[] = Object.freeze([
  'fire_salt', 'ember_phial', 'cinder_heart',
  'charged_dust', 'storm_glass', 'bottled_storm',
  'moon_powder', 'moon_oil', 'full_moon_draught',
  'grave_dust', 'ichor_vial', 'black_candle',
]);
export const SPELL_POUCH_ROW = 3;
export const SPELL_POUCH_ITEM = 'spell_pouch';
/** The pouch itself lies in a cell of its own that no window shows. Who has it there wears the pouch. */
export const SPELL_POUCH_CELL = 1000;

export const SPELL_POUCH_RESTRICTIONS: readonly SlotRestriction[] = Object.freeze(
  SPELL_POUCH_ITEMS.map(itemKind => Object.freeze({ acceptedKinds: Object.freeze([itemKind]) })),
);

export function wearsSpellPouch(cells: Iterable<{ readonly container: string; readonly index: number; readonly quantity: number }>): boolean {
  for (const { container, index, quantity } of cells) if (container === 'pouch' && index === SPELL_POUCH_CELL && quantity > 0) return true;
  return false;
}
