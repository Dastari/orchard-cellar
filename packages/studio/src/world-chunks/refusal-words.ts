import { readMapChangeRefusal, type MapChangeRefusal, type MapChangeRowFate } from '@orchard/sim';

/** What a new map would do to a thing, in the words of the map editor. */
export const FATE_WORDS: Readonly<Record<Exclude<MapChangeRowFate, 'stays'>, string>> = {
  blocked: 'would stand in it', ground: 'loses its ground', 'cut-off': 'could not be reached', number: 'has the number of a new lamp',
};
const SHOWN = 5;

/** The other answers of the world and of Studio that a person can do something about. */
const ANSWERS: readonly (readonly [code: string, words: string])[] = [
  ['map_change_unchecked', 'the world could not read the island as it is now, so it cannot say what this map would take away'],
  ['chunk_asset_revision_changed', 'the pictures of the game have changed. The island has to be released with them first'],
  ['island_new_look_not_confirmed', 'a land you painted would change the look of the whole island, and nobody has said yes to that yet'],
  ['island_new_look_not_painted', 'the island gets a new look, but its pictures are not painted yet'],
  ['terrain_picture_missing_wood', 'something changed in or near a painted forest, and its trees have to be painted first'],
  ['revision_conflict', 'somebody else went live first. Nothing of yours is lost'],
  ['map_publish_role_required', 'you may look at the map, but not publish it'],
  ['not_connected', 'the connection to the world is gone. Your changes are kept here'],
  ['live_map_head_unavailable', 'the live map is being read again. Try once more in a moment'],
];
const thing = ({ label, what, tileX, tileY, fate }: MapChangeRefusal['rows'][number]): string =>
  `${what === '' || what === label ? label : `${label} ${what}`} at ${tileX}, ${tileY} ${fate === 'stays' ? '' : FATE_WORDS[fate]}`.trim();

/** Why the world did not take a map, for a person to read. Anything it does not know is passed on as it is. */
export function mapRefusalWords(message: string): string {
  const refusal = readMapChangeRefusal(message);
  if (refusal !== null) {
    const shown = refusal.rows.slice(0, SHOWN).map(thing), more = refusal.total - shown.length;
    return `Not published: ${refusal.total === 1 ? 'one thing is' : `${refusal.total} things are`} in the way. ${shown.join('; ')}${more > 0 ? `; and ${more} more` : ''}.`;
  }
  const tree = /map_resource_destination_blocked:([^\s"]+)/u.exec(message)?.[1];
  if (tree !== undefined) return `Not published: something stands where the wild tree or stone "${tree}" should go.`;
  const answer = ANSWERS.find(([code]) => message.includes(code))?.[1];
  return answer === undefined ? message : `Not published: ${answer}.`;
}
