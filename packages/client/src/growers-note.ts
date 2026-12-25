import type { StarForecast, StarPoint } from '@orchard/sim/stars';
import type { ContentRegistry } from '@orchard/sim';

/** What a Grower's Notebook in the bag tells about a crop or a tree (every help on the screen comes from something one
 * owns): the stars it will have, and what it still lacks. Without the notebook one sees the stars after picking. */
const LACKS: Readonly<Record<StarPoint['id'], string>> = {
  soil: 'the soil it likes', season: 'its season', water: 'steady water', ripe: 'picking in time',
  food: 'compost', prune: 'pruning', skill: 'your practice', slope: 'a slope beside it',
};
export const GROWERS_NOTEBOOK_TAG = 'utility.stars';

export const hasGrowersNotebook = (registry: ContentRegistry, carried: readonly { readonly itemKind: string; readonly quantity: number }[]): boolean =>
  carried.some(({ itemKind, quantity }) => quantity > 0 && registry.items.get(`item:${itemKind}`)?.tags.includes(GROWERS_NOTEBOOK_TAG) === true);

/** The two that cost most stars come first; the prompt has room for no more. */
export function growersNote({ stars, parts }: StarForecast): string {
  const lacks = parts.filter(({ points, most }) => points < most).sort((one, two) => (two.most - two.points) - (one.most - one.points)).slice(0, 2).map(({ id }) => LACKS[id]);
  return `${stars === 0 ? 'No stars' : `${stars} of 5 stars`}${lacks.length === 0 ? '' : `, lacks ${lacks.join(' and ')}`}`;
}
/** Set behind a prompt: `[E] Harvest Tomato (3 of 5 stars, lacks compost)`. */
export const withGrowersNote = (prompt: string | null, forecast: StarForecast | null): string | null =>
  prompt === null || forecast === null || forecast.parts.length === 0 ? prompt : `${prompt} (${growersNote(forecast)})`;
