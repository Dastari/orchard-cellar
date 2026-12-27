import type { MapDocumentV3CellOverride } from '@orchard/sim';
import type { Box } from './plan.js';

/** At the confluences the plan gives two different heights. Turn the last few tiles
 * south so the water can fall over the lip, with two rows of foam below it. */
const falls = [
  // west edge, east edge, crest row, upper and lower levels, upstream and downstream bends
  [666, 668, 653, 2, 1, 675, 662],
  [729, 731, 619, 4, 1, 734, 727],
  [896, 898, 629, 4, 1, 894, 901],
  [390, 392, 636, 1, 0, 393, 391],
  [420, 422, 405, 2, 1, 417, 425],
  [417, 419, 547, 2, 1, 414, 421],
  [714, 716, 705, 4, 2, 718, 711],
] as const;

export function steinsengWaters(cells: Record<string, MapDocumentV3CellOverride>, box: Box): void {
  const key = (x: number, y: number) => `${x - box.left},${y - box.top}`;
  for (const [west, east, crest, high, low, inlet, outlet] of falls) {
    if (!cells[key(west, crest)]) continue;
    for (let dy = -3; dy <= 4; dy++) {
      const bend = dy < -1 ? inlet : dy > 2 ? outlet : west;
      const start = Math.min(west, bend), end = Math.max(east, bend);
      for (let x = start - 1; x <= end + 1; x++) {
        const at = key(x, crest + dy), cell = cells[at];
        if (!cell) continue;
        if (x < start || x > end) {
          if (dy >= -1 && dy <= 2 || cell.surface === 'water' && cell.elevation !== (dy <= 0 ? high : low)) {
            cells[at] = { elevation: high, surface: 'stone', biome: 'highland', parts: cell.parts!.filter(part => part.slot === 'land') };
          }
          continue;
        }
        cells[at] = { elevation: dy <= 0 ? high : low, surface: 'water',
          biome: dy >= 0 && dy <= 2 ? 'waterfall' : 'freshwater',
          parts: cell.parts!.filter(part => part.slot === 'land') };
      }
    }
  }
  // Below the wood the lower river runs north around the west bank.
  for (let y = 644; y <= 657; y++) for (const x of [662, 663]) {
    const at = key(x, y);
    if (cells[at]) cells[at] = { elevation: 1, surface: 'water', biome: 'freshwater', parts: [{ slot: 'land', family: 'green' }] };
  }
  // Cut the narrow toe off the spur. There is no room for a climber to turn on it.
  for (let y = 546; y <= 547; y++) {
    const at = key(710, y);
    if (cells[at]) cells[at] = { ...cells[at], elevation: 1 };
  }
}
