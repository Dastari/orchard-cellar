import { statelessRoll } from './checks.js';
import type { CombatPoint } from './combat-actions.js';
import type { AbilityUse, CombatAbilityFields } from './content/combat-ability-definition.js';
import type { EnemyPhase } from './content/enemy-fight-definition.js';
import { TILE_SIZE_FIXED as T } from './state.js';

/**
 * The shapes and moments of an ability (`combat_ability` rows), one truth for the server, which decides who is hit, and
 * for the client, which draws the warning. Both work it out from the row and the committed cast, so what is drawn is what
 * is hit. Lengths are fixed units, moments are ticks since the cast began.
 */

/** The warning is full this much before the blow: whoever steps out then is out, also with 150 ms of delay. */
export const WARNING_LEAD_TICKS = 3;

/** One use, frozen when the wind-up begins. */
export interface AbilityCast {
  readonly sequence: bigint;
  readonly startedTick: bigint;
  readonly originX: number; readonly originY: number;
  readonly targetX: number; readonly targetY: number;
  readonly tellTicks: number; readonly activeTicks: number; readonly recoveryTicks: number;
}
export type AbilityShape =
  /** A slice of a circle, or the whole of it with `half` = π; nothing within `inner`. */
  | { readonly kind: 'slice'; readonly at: CombatPoint; readonly radius: number; readonly inner: number; readonly angle: number; readonly half: number }
  /** A straight band with round ends. */
  | { readonly kind: 'band'; readonly from: CombatPoint; readonly to: CombatPoint; readonly half: number };
export interface AbilityArea {
  readonly shape: AbilityShape;
  /** It harms from this moment, up to but not including `until`. */
  readonly from: number;
  readonly until: number;
}

const point = (x: number, y: number): CombatPoint => ({ x: Math.round(x), y: Math.round(y) });
const originOf = (cast: AbilityCast): CombatPoint => ({ x: cast.originX, y: cast.originY });
const targetOf = (cast: AbilityCast): CombatPoint => ({ x: cast.targetX, y: cast.targetY });
const circle = (at: CombatPoint, radius: number, inner = 0): AbilityShape => ({ kind: 'slice', at, radius, inner, angle: 0, half: Math.PI });

/** Freezes the aim. It never follows, so stepping aside always helps. */
export function commitAbility(ability: CombatAbilityFields, sequence: bigint, tick: bigint, origin: CombatPoint, target: CombatPoint): AbilityCast {
  const dx = target.x - origin.x, dy = target.y - origin.y, away = Math.hypot(dx, dy), reach = ability.reachTiles * T;
  const goesAllTheWay = !(['leap', 'lob', 'patch'] as const).some(form => form === ability.form) && !(ability.form === 'charge' && ability.beyond !== true);
  const far = ability.aim === 'self' ? 0 : goesAllTheWay ? reach : Math.min(away, reach);
  const [ux, uy] = away === 0 ? [0, 1] : [dx / away, dy / away];
  // An arc or a cone round itself still has a side it looks to.
  const directed = ability.aim === 'self' && (ability.form === 'arc' || ability.form === 'cone') ? reach : far;
  const at = point(origin.x + ux * directed, origin.y + uy * directed);
  return {
    sequence, startedTick: tick, originX: Math.round(origin.x), originY: Math.round(origin.y), targetX: at.x, targetY: at.y,
    tellTicks: ability.windUpTicks, activeTicks: ability.activeTicks, recoveryTicks: ability.recoveryTicks,
  };
}

/** The places of a `lob` or `patch`: the first where it was aimed, the others about it, the same for everybody. */
export function abilityPlaces(ability: CombatAbilityFields, cast: AbilityCast): readonly CombatPoint[] {
  const spread = (ability.spreadTiles ?? (ability.widthTiles ?? 1) * 2) * T;
  return Array.from({ length: ability.count ?? 1 }, (_, index) => {
    if (index === 0) return targetOf(cast);
    const turn = statelessRoll(['ability_place', cast.sequence, index, 'turn'], 3_600) * Math.PI / 1_800;
    const far = spread * (400 + statelessRoll(['ability_place', cast.sequence, index, 'far'], 601)) / 1_000;
    return point(cast.targetX + Math.cos(turn) * far, cast.targetY + Math.sin(turn) * far);
  });
}
/** The lines along which a charge or missiles go. */
export function abilityLines(ability: CombatAbilityFields, cast: AbilityCast): readonly { readonly from: CombatPoint; readonly to: CombatPoint }[] {
  const from = originOf(cast), count = ability.form === 'volley' ? ability.count ?? 1 : 1;
  if (count === 1) return [{ from, to: targetOf(cast) }];
  const dx = cast.targetX - from.x, dy = cast.targetY - from.y, length = Math.hypot(dx, dy), middle = Math.atan2(dy, dx);
  const fan = (ability.degrees ?? 0) * Math.PI / 180;
  return Array.from({ length: count }, (_, index) => {
    const angle = middle + fan * (index / (count - 1) - 0.5);
    return { from, to: point(from.x + Math.cos(angle) * length, from.y + Math.sin(angle) * length) };
  });
}

/** Everything the blow will touch, for the warning on the ground. */
export function abilityAreas(ability: CombatAbilityFields, cast: AbilityCast): readonly AbilityArea[] {
  const from = cast.tellTicks, until = from + cast.activeTicks, origin = originOf(cast), whole = { from, until };
  const width = (ability.widthTiles ?? 1) * T, reach = ability.reachTiles * T;
  switch (ability.form) {
    case 'self': return [];
    case 'arc': case 'cone': return [{ ...whole, shape: {
      kind: 'slice', at: origin, radius: reach, inner: 0, angle: Math.atan2(cast.targetY - origin.y, cast.targetX - origin.x),
      half: (ability.degrees ?? 90) * Math.PI / 360,
    } }];
    case 'ring': return [{ ...whole, shape: circle(origin, reach, (ability.innerTiles ?? 0) * T) }];
    case 'leap': return [{ from: until - 1, until, shape: circle(targetOf(cast), width) }];
    case 'lob': case 'patch': return abilityPlaces(ability, cast).map((at, index) => {
      const lands = from + index * (ability.everyTicks ?? 0);
      return { from: lands, until: lands + 1, shape: circle(at, width) };
    });
    case 'charge': case 'shot': case 'volley': case 'line':
      return abilityLines(ability, cast).map(line => ({ ...whole, shape: { kind: 'band', ...line, half: width / 2 } }));
  }
}

const isMoving = (ability: CombatAbilityFields): boolean => ability.form === 'charge' || ability.form === 'shot' || ability.form === 'volley';
/** What harms at this one tick. A charge or a missile harms only where it is, a cone as far as it has grown. */
export function abilityAreasAt(ability: CombatAbilityFields, cast: AbilityCast, tick: bigint): readonly AbilityShape[] {
  const elapsed = Number(tick - cast.startedTick), step = elapsed - cast.tellTicks;
  const now = abilityAreas(ability, cast).filter(area => elapsed >= area.from && elapsed < area.until).map(area => area.shape);
  if (ability.form === 'cone') return now.map(shape => shape.kind === 'slice' ? { ...shape, radius: shape.radius * (step + 1) / cast.activeTicks } : shape);
  if (!isMoving(ability)) return now;
  return now.map(shape => shape.kind === 'band' ? { ...shape, from: along(shape, step / cast.activeTicks), to: along(shape, (step + 1) / cast.activeTicks) } : shape);
}
/** A point part of the way along a band. */
export const along = (band: { readonly from: CombatPoint; readonly to: CombatPoint }, share: number): CombatPoint =>
  point(band.from.x + (band.to.x - band.from.x) * share, band.from.y + (band.to.y - band.from.y) * share);

/** Whether feet at `at` stand in the shape. The drawn edge is the edge. */
export function shapeHolds(shape: AbilityShape, at: CombatPoint): boolean {
  if (shape.kind === 'slice') {
    const dx = at.x - shape.at.x, dy = at.y - shape.at.y, away = Math.hypot(dx, dy);
    if (away > shape.radius || away < shape.inner) return false;
    if (shape.half >= Math.PI || away === 0) return true;
    const turn = Math.abs(Math.atan2(dy, dx) - shape.angle) % (2 * Math.PI);
    return Math.min(turn, 2 * Math.PI - turn) <= shape.half;
  }
  const dx = shape.to.x - shape.from.x, dy = shape.to.y - shape.from.y, length = dx * dx + dy * dy;
  const share = length === 0 ? 0 : Math.max(0, Math.min(1, ((at.x - shape.from.x) * dx + (at.y - shape.from.y) * dy) / length));
  return Math.hypot(at.x - shape.from.x - share * dx, at.y - shape.from.y - share * dy) <= shape.half;
}
/** Where a blow comes from for somebody at `at`. A line or a wave runs beside itself over its whole width, so they are
 * safe behind what lies before them, not before its middle. */
export function blowSource(ability: CombatAbilityFields, cast: AbilityCast, at: CombatPoint): CombatPoint {
  const origin = originOf(cast), dx = cast.targetX - origin.x, dy = cast.targetY - origin.y, length = dx * dx + dy * dy;
  if (ability.form !== 'line' && ability.form !== 'shot' || length === 0) return origin;
  const share = Math.max(0, ((at.x - origin.x) * dx + (at.y - origin.y) * dy) / length);
  return point(at.x - dx * share, at.y - dy * share);
}
/** Whether a thing that lies between keeps a blow off. It is no help to stand before it, nor when the blow starts in it. */
export const shelteredBy = (thing: CombatPoint & { readonly radius: number }, from: CombatPoint, at: CombatPoint): boolean => shelterShare(thing, from, at) !== null;
/** How far of the way from `from` to `at` a blow gets before such a thing stops it; null when it does not. */
export function shelterShare(thing: CombatPoint & { readonly radius: number }, from: CombatPoint, at: CombatPoint): number | null {
  const dx = at.x - from.x, dy = at.y - from.y, length = dx * dx + dy * dy;
  if (length === 0 || Math.hypot(thing.x - from.x, thing.y - from.y) <= thing.radius) return null;
  const share = ((thing.x - from.x) * dx + (thing.y - from.y) * dy) / length;
  return share > 0 && share <= 1 && Math.hypot(from.x + dx * share - thing.x, from.y + dy * share - thing.y) <= thing.radius ? share : null;
}
/** How full the warning of an area is, 0 to 1. It is full a moment before the blow. */
export function warningFill(area: AbilityArea, cast: AbilityCast, tick: bigint): number {
  return Math.max(0, Math.min(1, Number(tick - cast.startedTick) / Math.max(1, area.from - WARNING_LEAD_TICKS)));
}
/** Where the body is while it charges or leaps; null while it stands. */
export function abilityBodyAt(ability: CombatAbilityFields, cast: AbilityCast, tick: bigint): CombatPoint | null {
  if (ability.form !== 'charge' && ability.form !== 'leap') return null;
  const step = Number(tick - cast.startedTick) - cast.tellTicks + 1;
  return step < 1 || step > cast.activeTicks ? null : along({ from: originOf(cast), to: targetOf(cast) }, step / cast.activeTicks);
}

/** One that was called into a fight: by the place it is fought at (`add`) or by an ability (`called`). It pays nothing and
 * leaves with its master. */
export const isHelper = (profile: { readonly role?: string }): boolean => profile.role === 'add' || profile.role === 'called';

/** What an enemy knows when it chooses. */
export interface AbilitySituation {
  readonly awayTiles: number;
  readonly healthPermille: number;
  /** Helpers it has called that are alive. */
  readonly adds: number;
  readonly playersWithin: (tiles: number) => number;
  /** The least Health of a friend within so many tiles, 1000 when there is none. */
  readonly friendHealthWithin: (tiles: number) => number;
}
export function abilityUsable(ability: CombatAbilityFields, now: AbilitySituation): boolean {
  const use: AbilityUse = ability.use ?? {}, reach = ability.reachTiles;
  return now.awayTiles >= (use.minTiles ?? 0) && now.awayTiles <= (use.maxTiles ?? reach)
    && now.healthPermille < (use.healthBelowPermille ?? Infinity) && now.healthPermille >= (use.healthAbovePermille ?? 0)
    && now.adds < Math.min(use.addsBelow ?? Infinity, ability.summon?.maximum ?? Infinity)
    && (use.playersWithin === undefined || now.playersWithin(reach) >= use.playersWithin)
    && (use.friendHurtBelowPermille === undefined || now.friendHealthWithin(ability.self?.friendsTiles ?? reach) < use.friendHurtBelowPermille);
}
/** One of those that fit now, by weight. `roll` answers a whole number below its argument. */
export function chooseAbility<A extends CombatAbilityFields>(abilities: readonly A[], now: AbilitySituation, roll: (below: number) => number): A | null {
  const fitting = abilities.filter(ability => abilityUsable(ability, now));
  let left = roll(Math.max(1, fitting.reduce((sum, ability) => sum + (ability.use?.weight ?? 100), 0)));
  for (const ability of fitting) { left -= ability.use?.weight ?? 100; if (left < 0) return ability; }
  return null;
}

/** The phase that follows, or the same. Only ever one step forward, so that no phase is passed over unseen. */
export function nextPhase(phases: readonly EnemyPhase[], current: number, now: { readonly healthPermille: number; readonly ticksInPhase: number; readonly adds: number; readonly calledAdds: boolean }): number {
  const enter = phases[current + 1]?.enter;
  if (enter === undefined || now.healthPermille <= 0) return current;
  const comes = now.healthPermille < (enter.healthBelowPermille ?? 0) || now.ticksInPhase >= (enter.afterTicks ?? Infinity)
    || now.calledAdds && now.adds < (enter.addsBelow ?? 0);
  return comes ? current + 1 : current;
}
