import { shelterShare, type AbilityCast } from './combat-ability.js';
import type { CombatPoint } from './combat-actions.js';
import type { CombatAbilityFields } from './content/combat-ability-definition.js';
import { firstProjectileBlock, groundContact } from './ranged.js';
import { TILE_SIZE_FIXED as T, type CollisionMap } from './state.js';

/** How far apart the ways lie along which the ground is asked. */
const APART = T / 5;
/** Where nothing stops a blow its outline has room for the line drawn around it. */
const ROOM = T / 4;
const FORMS: readonly CombatAbilityFields['form'][] = ['line', 'shot', 'ring', 'arc', 'cone', 'volley'];
/**
 * The ground a blow gets to, as one outline, or null when nothing stands in its way. It asks along the ways the blow is
 * judged by (`blowSource`), so whoever stands outside is safe: a wave ends at a rock, and behind it the ground stays free.
 * What falls from above has no cover, and a charge ends where its body does.
 */
export function groundReached(ability: CombatAbilityFields, cast: AbilityCast, things: readonly (CombatPoint & { readonly radius: number })[], collision: CollisionMap): readonly CombatPoint[] | null {
  if (!FORMS.includes(ability.form)) return null;
  const origin = { x: cast.originX, y: cast.originY }, ahead = Math.atan2(cast.targetY - origin.y, cast.targetX - origin.x);
  const beside = ability.form === 'line' || ability.form === 'shot', half = (ability.widthTiles ?? 0) * T / 2;
  const long = (beside ? Math.hypot(cast.targetX - origin.x, cast.targetY - origin.y) : ability.reachTiles * T) + half;
  const far = long + half + T;
  const about: CollisionMap = { ...collision, obstacles: (collision.obstacles ?? []).filter(({ left, right, top, bottom }) =>
    right > origin.x - far && left < origin.x + far && bottom > origin.y - far && top < origin.y + far) };
  const at = (from: CombatPoint, angle: number, away: number): CombatPoint => ({ x: from.x + Math.cos(angle) * away, y: from.y + Math.sin(angle) * away });
  let stopped = false;
  const reach = (from: CombatPoint, angle: number): number => {
    const to = at(from, angle, long);
    const share = Math.min(firstProjectileBlock(groundContact(from), groundContact(to), about)?.fraction ?? 1, ...things.map(thing => shelterShare(thing, from, to) ?? 1));
    if (share >= 1) return long + ROOM;
    stopped = true;
    return share * long;
  };
  /** Never shown shorter than it is: between two ways the longer one counts. */
  const longest = (reaches: readonly number[], round: boolean): number[] => reaches.map((own, index) => Math.max(own,
    reaches[index - 1] ?? (round ? reaches[reaches.length - 1]! : 0), reaches[index + 1] ?? (round ? reaches[0]! : 0)));
  if (beside) {
    const count = Math.max(2, Math.ceil(half * 2 / APART)), side = ahead + Math.PI / 2;
    const reaches = longest(Array.from({ length: count + 1 }, (_, index) => reach(at(origin, side, half * (index * 2 / count - 1)), ahead)), false);
    const starts = reaches.map((_, index) => at(origin, side, half * (index * 2 / count - 1) + (index === 0 ? -ROOM : index === count ? ROOM : 0)));
    return !stopped ? null : [at(starts[0]!, ahead, -half - ROOM), ...starts.map((start, index) => at(start, ahead, reaches[index]!)), at(starts[count]!, ahead, -half - ROOM)];
  }
  const fan = ability.form === 'arc' || ability.form === 'cone' ? (ability.degrees ?? 90) * Math.PI / 180 + 2 * APART / long : Math.PI * 2, round = fan >= Math.PI * 2;
  const wide = Math.min(fan, Math.PI * 2), count = Math.max(8, Math.ceil(wide * long / APART));
  const turns = Array.from({ length: round ? count : count + 1 }, (_, index) => ahead - wide / 2 + wide * index / count);
  const reaches = longest(turns.map(turn => reach(origin, turn)), round), edge = turns.map((turn, index) => at(origin, turn, reaches[index]!));
  return !stopped ? null : round ? edge : [origin, ...edge];
}
