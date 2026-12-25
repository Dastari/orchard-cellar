import { CombatRegionPolicy, type CombatPosition, type CombatRegion } from './combat-regions.js';
import { StrictReader } from './content/strict-reader.js';

/**
 * A camp that stands on peaceful land brings its own fighting ground: its square and a few tiles more. The regions of
 * the map stay as they are, so a new camp is only content. Whoever is knocked out there wakes at `recovery`.
 */
export interface CampGround {
  readonly marginTiles: number;
  readonly recovery: { readonly tileX: number; readonly tileY: number };
}
export interface CampWithGround {
  readonly id: string;
  /** Left out: the main island. Only there can a camp bring its own ground; other lands have their regions from the plan. */
  readonly spaceId?: number;
  readonly tileX: number;
  readonly tileY: number;
  readonly radiusTiles: number;
  readonly ground?: CampGround;
}
/** Enemies step up to two tiles out of the square of their camp, and their feet reach a little further. */
export const LEAST_GROUND_MARGIN_TILES = 3;
const OVERWORLD_SPACE = 0;
/** The regions that camps bring are named after them. */
export const CAMP_GROUND_PREFIX = 'camp-';

export function parseCampGround(value: unknown): CampGround {
  const row = StrictReader.of(value, '$.ground');
  const ground = {
    marginTiles: row.whole('marginTiles', LEAST_GROUND_MARGIN_TILES, 24),
    recovery: row.part('recovery', at => ({ tileX: at.whole('tileX', 0, 1_000_000), tileY: at.whole('tileY', 0, 1_000_000) })),
  };
  row.end();
  return ground;
}
export function campGroundRegion(camp: CampWithGround): CombatRegion | null {
  if (camp.ground === undefined || (camp.spaceId ?? OVERWORLD_SPACE) !== OVERWORLD_SPACE) return null;
  const reach = camp.radiusTiles + camp.ground.marginTiles;
  return { id: `${CAMP_GROUND_PREFIX}${camp.id}`, spaceId: OVERWORLD_SPACE, policy: 'hostile',
    minX: camp.tileX - reach, minY: camp.tileY - reach, maxX: camp.tileX + reach, maxY: camp.tileY + reach };
}
const covers = ({ minX, minY, maxX, maxY }: CombatRegion, x: number, y: number): boolean => x >= minX && x <= maxX && y >= minY && y <= maxY;
const touch = (a: CombatRegion, b: CombatRegion): boolean => a.spaceId === b.spaceId && a.minX <= b.maxX && b.minX <= a.maxX && a.minY <= b.maxY && b.minY <= a.maxY;

/** The grounds that can be used. One that touches a region of the map, an earlier camp or its own place of recovery is left out: such a camp stays asleep. */
export function campGrounds(regions: readonly CombatRegion[], camps: readonly CampWithGround[]): readonly CombatRegion[] {
  const added: CombatRegion[] = [];
  for (const camp of camps) {
    const region = campGroundRegion(camp);
    if (region === null || region.minX < 0 || region.minY < 0 || covers(region, camp.ground!.recovery.tileX, camp.ground!.recovery.tileY)) continue;
    if (![...regions, ...added].some(other => touch(region, other))) added.push(region);
  }
  return added;
}
const policies = new WeakMap<CombatRegionPolicy, WeakMap<object, CombatRegionPolicy>>();
/** The policy of the map with the camps of the content. The same map and the same content give the same policy. */
export function policyWithCamps(policy: CombatRegionPolicy, content: object, camps: () => readonly CampWithGround[]): CombatRegionPolicy {
  let known = policies.get(policy);
  if (known === undefined) policies.set(policy, known = new WeakMap());
  let joined = known.get(content);
  if (joined === undefined) {
    const added = campGrounds(policy.regions, camps());
    known.set(content, joined = added.length === 0 ? policy : new CombatRegionPolicy([...policy.regions, ...added]));
  }
  return joined;
}
/** Where somebody wakes who is knocked out at this place, or undefined when no camp owns the ground there. */
export function campRecoveryAt(camps: readonly CampWithGround[], at: CombatPosition): CampGround['recovery'] | undefined {
  return at.spaceId !== OVERWORLD_SPACE ? undefined : camps.find(camp => { const region = campGroundRegion(camp); return region !== null && covers(region, Math.floor(at.tileX), Math.floor(at.tileY)); })?.ground?.recovery;
}
