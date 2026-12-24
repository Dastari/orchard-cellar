import type { FarmFeature, FarmPlotNotes, FarmSide } from '@orchard/sim/farm-land-notes';
import { FARM_PLOT, type FarmPlotPlace } from '@orchard/sim/farm-land-plots';
import type { FarmPlanRefusal } from '@orchard/sim/farm-site';

/** The words of a deed. A clerk writes the sheet; the small slip on a phone has the same in few words. */
const WHERE: Readonly<Record<FarmSide, string>> = {
  north: 'in the north', north_east: 'in the north-east', east: 'in the east', south_east: 'in the south-east', south: 'in the south', south_west: 'in the south-west',
  west: 'in the west', north_west: 'in the north-west', middle: 'in the middle', scattered: 'here and there', everywhere: 'all over',
};
type Told = Exclude<FarmFeature, 'stair'>;
const WHAT: Readonly<Record<Told, string>> = { river: 'River', lake: 'Lake', sea: 'Sea', lava: 'Lava', wood: 'Woods', cliff: 'Cliff' };
const BOUNDS: Readonly<Record<Exclude<Told, 'wood' | 'cliff'>, readonly [by: string, through: string]>> = {
  river: ['the river', 'The river runs'], lake: ['a lake', 'A lake lies'], sea: ['the sea', 'The sea reaches'], lava: ['lava', 'Lava flows'],
};
const NO: Readonly<Record<FarmPlanRefusal, string>> = {
  road: 'A road or a bridge lies here.', place: 'Too near to a house, a door or a special place.', taken: 'Another farm lies here.', wet: 'Too much water. Three fifths must be dry land.',
  no_way_in: 'Nobody can walk to this place.', no_house: 'No level ground for a house that one can walk to.',
};
const NO_BRIEF: Readonly<Record<FarmPlanRefusal, string>> = { road: 'A road lies here', place: 'Too near to a special place', taken: 'Another farm lies here', wet: 'Too much water', no_way_in: 'Nobody can walk here', no_house: 'No room for a house' };
export const farmRefusalWords = (refusal: FarmPlanRefusal, brief = false): string => (brief ? NO_BRIEF : NO)[refusal];

const spread = (side: FarmSide): boolean => side === 'middle' || side === 'scattered' || side === 'everywhere';
function clause(feature: Told, side: FarmSide, stair: boolean): string {
  if (feature === 'wood') return side === 'everywhere' ? 'Woods on every side.' : side === 'scattered' ? 'Trees here and there.' : `Woods ${WHERE[side]}.`;
  if (feature === 'cliff') return `${side === 'middle' ? 'A cliff runs through the middle' : spread(side) ? 'Cliffs here and there' : `A cliff ${WHERE[side]}`}${stair ? ', with a stair' : ''}.`;
  const [by, through] = BOUNDS[feature];
  return side === 'middle' ? `${through} through the middle.` : spread(side) ? `${through} through it.` : `Bounded ${WHERE[side]} by ${by}.`;
}
/** Lines and brief lines, the most telling first. */
export function farmPlotWords({ notes, free, most, soil }: FarmPlotNotes): { readonly lines: readonly string[]; readonly brief: readonly string[] } {
  const stair = notes.some(({ feature }) => feature === 'stair'), told = notes.flatMap(({ feature, side }) => feature === 'stair' ? [] : [{ feature, side }]);
  const lines = told.map(({ feature, side }) => clause(feature, side, stair)), brief = told.slice(0, 2).map(({ feature, side }) => `${WHAT[feature]} ${side.includes('_') ? WHERE[side].slice('in the '.length) : WHERE[side]}`);
  if (told.length === 0) { lines.push('Open land on every side.'); brief.push('Open land'); }
  const share = Math.floor(free * 100 / most), felled = told.some(({ feature, side }) => feature === 'wood' && side === 'everywhere');
  lines.push(`Fit to build${felled ? ', once felled' : ''}: ${share === 100 ? 'all of it' : `${share} parts in 100`}.`);
  brief.push(`Room to build: ${share}%`);
  const good = free === 0 ? 0 : soil / free;
  if (good < .05) lines.push('Crops grow only in garden beds.');
  else if (good < .95) lines.push(`Good soil: ${Math.round(good * 100)} parts in 100.`);
  return { lines, brief };
}

/** The island a deed names where no region has a name yet. */
export const FARM_DEED_ISLAND = 'Main Island';
/** Parcels are numbered in rows over squares of this many fields, each field as large as a plot. */
const FIELDS = 32;
/**
 * The number of the parcel. It comes from the place alone, so the same land always has the same number, whoever owns it and however a region is painted later.
 * Two farms never share a field, so within 160 tiles no number comes twice. It is a name for people; nothing in the game looks a farm up by it.
 */
export const farmParcel = ({ tileX, tileY }: FarmPlotPlace): number => (Math.floor(tileY / FARM_PLOT) % FIELDS) * FIELDS + Math.floor(tileX / FARM_PLOT) % FIELDS + 1;
export const farmParcelWords = (plot: FarmPlotPlace, region: string | null): string => `${region ?? FARM_DEED_ISLAND}, parcel ${farmParcel(plot)}`;
