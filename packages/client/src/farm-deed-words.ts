import type { FarmFeature, FarmPlotNotes, FarmSide } from '@orchard/sim/farm-land-notes';
import type { FarmPlotRefusal } from '@orchard/sim/farm-land-plots';

/** The words of the deed while the player looks for a place. */
const WHERE: Readonly<Record<FarmSide, string>> = {
  north: 'in the north', north_east: 'in the north-east', east: 'in the east', south_east: 'in the south-east', south: 'in the south', south_west: 'in the south-west',
  west: 'in the west', north_west: 'in the north-west', middle: 'in the middle', scattered: 'here and there', everywhere: 'all over',
};
const WHAT: Readonly<Record<Exclude<FarmFeature, 'stair'>, string>> = { river: 'River', lake: 'Lake', sea: 'Sea', lava: 'Lava', wood: 'Woods', cliff: 'Cliff' };
const NO: Readonly<Record<FarmPlotRefusal, string>> = {
  road: 'A road or a bridge lies here.', place: 'Too near to a house, a door or a special place.', taken: 'Another farm lies here.', wet: 'Too much water. Three fifths must be dry land.',
  ways: 'Too many paths of other people cross here.', no_way_in: 'Nobody can walk to this place.',
};
export const farmRefusalWords = (refusal: FarmPlotRefusal): string => NO[refusal];

/** Short lines, the most telling first. */
export function farmPlotWords({ notes, free, most, soil, lane }: FarmPlotNotes): readonly string[] {
  const lines: string[] = [], stair = notes.some(({ feature }) => feature === 'stair');
  for (const { feature, side } of notes) if (feature !== 'stair') lines.push(`${WHAT[feature]} ${WHERE[side]}${feature === 'cliff' && stair ? ', with a stair' : ''}`);
  if (lines.length === 0) lines.push('Open land');
  lines.push(free === most ? 'Room to build everywhere' : `Room to build: ${Math.floor(free * 100 / most)}%`);
  const good = free === 0 ? 0 : soil / free;
  if (good < .05) lines.push('Crops need a garden bed here');
  else if (good < .95) lines.push(`Good soil: ${Math.round(good * 100)}%`);
  if (lane !== null) lines.push(`Others may pass on foot or by boat ${WHERE[lane]}`);
  return lines;
}
