import { HUNGER_LOW_CENTI, runtimeLandmarkCampfirePlans, TILE_SIZE_FIXED, type ContentRegistry } from '@orchard/sim';

const POINTS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'] as const;
/** Farther than this nobody walks for supper. */
const FAR_TILES = 160;

/** Only for somebody who has never cooked: they are hungry and the game has not told them yet what to do about it. */
export const needsHungerHint = (hungerCenti: number, statistics: Iterable<{ readonly statisticKind: string; readonly value: bigint }>): boolean =>
  hungerCenti <= HUNGER_LOW_CENTI && ![...statistics].some(({ statisticKind, value }) => statisticKind === 'food_cooked' && value > 0n);

/** Where the nearest fire is that anybody may cook on, and that the Camp Pack brings one along. */
export function hungerHint(registry: ContentRegistry, spaceId: number, at: { readonly x: number; readonly y: number }): string {
  const tile = (value: number): number => value / TILE_SIZE_FIXED - 0.5;
  const labels = new Map([...registry.spaces.values()].flatMap(space => space.landmarks ?? []).map(({ id, label }) => [id, label]));
  const [nearest] = runtimeLandmarkCampfirePlans(registry).filter(fire => fire.spaceId === spaceId)
    .map(fire => { const x = fire.tileX - tile(at.x), y = fire.tileY - tile(at.y); return { label: labels.get(fire.landmarkId), x, y, far: Math.hypot(x, y) }; })
    .filter(({ label, far }) => label !== undefined && far <= FAR_TILES).sort((a, b) => a.far - b.far);
  const pack = 'Your Camp Pack has a fire too.';
  if (nearest === undefined) return `You are hungry. Meat and fish cook on any fire. ${pack}`;
  const point = POINTS[(Math.round(Math.atan2(nearest.x, -nearest.y) / (Math.PI / 4)) + 8) % 8]!;
  return `You are hungry. Meat cooks on a fire: ${nearest.far < 4 ? `this is ${nearest.label}` : `the nearest is at ${nearest.label}, to the ${point}`}. ${pack}`;
}
