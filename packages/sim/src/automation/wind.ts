/**
 * How hard the wind blows on windmills. It is the same everywhere, holds for a while and then changes, and follows from
 * the tick alone, so that a workshop that was left makes up for the time with the wind there really was.
 */
export const WIND_HOLDS_TICKS = 2_400; // two minutes
function gust(n: number): number {
  let h = Math.imul(n ^ 0x9e3779b9, 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) % 1001;
}
/** From 0, a breeze, to 1000, a gale. Two neighbouring times never differ by more than about a third. */
export function windStrength(tick: number): number {
  const at = Math.floor(tick / WIND_HOLDS_TICKS);
  return Math.round((gust(at - 1) + gust(at) + gust(at + 1)) / 3);
}
/** The tick at which it changes next. */
export const nextWind = (tick: number): number => (Math.floor(tick / WIND_HOLDS_TICKS) + 1) * WIND_HOLDS_TICKS;
