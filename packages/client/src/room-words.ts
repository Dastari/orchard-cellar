import { FIXED_UNITS_PER_PIXEL, type RoomPlan } from '@orchard/sim';
import type { WorldInteraction } from './world-interactions.js';

/** How near one stands to read what a thing of a room says, in pixels from the middle of its foot. */
const REACH = 24;

/** Things of a room with words of their own. Looking at one changes nothing in the world. */
export const roomWords = (plan: RoomPlan | undefined, read: (words: string) => void): readonly WorldInteraction<never>[] => (plan?.things ?? []).flatMap(({ object, at: [x, y], words }) => words === undefined ? [] : [{
  kind: 'room-words', stableId: `room-words:${object}:${x}:${y}`, x: x * FIXED_UNITS_PER_PIXEL, y: y * FIXED_UNITS_PER_PIXEL, reachFixed: REACH * FIXED_UNITS_PER_PIXEL, last: true,
  prompt: '[E] Look', activate: () => read(words),
}]);
