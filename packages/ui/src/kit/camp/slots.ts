import { uiSlot } from '../components/inventory.js';
import { uiSlotArtByNeed } from '../components/slot-art.js';
import type { CampArt } from './figure.js';
import type { CampSlotMaker } from './host.js';

/** What a character wears and carries, in the game's own item slots. Fetched for the screens that show characters. */
export function campSlots(art: CampArt): CampSlotMaker {
  const items = uiSlotArtByNeed(art);
  return ({ id, label, stack, placeholder }) => uiSlot({ id, label, stack, art: items, ...(placeholder && { placeholder }), layout: { position: 'absolute' } });
}
