import { bootstrapContentRegistry, spellBook, type SpellBook, type SpellContentDefinition } from '../../sim/src/index.js';

const game = spellBook(bootstrapContentRegistry()), stand = game.spells.get('fire')!;
/** The game's spells, and for a drawing that has no row yet one that shows the effect of the same name, without sound. */
class LabSpells extends Map<string, SpellContentDefinition> {
  override get(id: string): SpellContentDefinition { const row = super.get(id) ?? { ...stand, effect: id, sounds: {} }; this.set(id, row); return row; }
}
export const labBook: SpellBook = { ...game, spells: new LabSpells(game.spells) };
