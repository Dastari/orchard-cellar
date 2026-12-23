import { readMapChangeRefusal, type MapChangeRefusal, type MapChangeRowFate } from '@orchard/sim';

/** What a new map would do to a thing, in the words of the map editor. */
export const FATE_WORDS: Readonly<Record<Exclude<MapChangeRowFate, 'stays'>, string>> = {
  blocked: 'would stand in it', ground: 'loses its ground', 'cut-off': 'could not be reached', number: 'has the number of a new lamp',
};
const SHOWN = 5;

const thing = ({ label, what, tileX, tileY, fate }: MapChangeRefusal['rows'][number]): string =>
  `${what === '' || what === label ? label : `${label} ${what}`} at ${tileX}, ${tileY} ${fate === 'stays' ? '' : FATE_WORDS[fate]}`.trim();

/** Why the world did not take a map, for a person to read. Anything it does not know is passed on as it is. */
export function mapRefusalWords(message: string): string {
  const refusal = readMapChangeRefusal(message);
  if (refusal !== null) {
    const shown = refusal.rows.slice(0, SHOWN).map(thing), more = refusal.total - shown.length;
    return `Not published: ${refusal.total === 1 ? 'one thing is' : `${refusal.total} things are`} in the way. ${shown.join('; ')}${more > 0 ? `; and ${more} more` : ''}.`;
  }
  if (message.includes('map_change_unchecked')) return 'Not published: the world could not read the island as it is now, so it cannot say what this map would take away.';
  const tree = /map_resource_destination_blocked:([^\s"]+)/u.exec(message)?.[1];
  if (tree !== undefined) return `Not published: something stands where the wild tree or stone "${tree}" should go.`;
  return message;
}
