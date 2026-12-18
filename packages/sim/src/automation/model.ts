export const directions = ['north', 'east', 'south', 'west'] as const;
export type Direction = (typeof directions)[number];
export interface Tile {
  spaceId: number;
  tileX: number;
  tileY: number;
}
export interface StockPort extends Tile {
  direction: Direction;
}
export interface Stack {
  kind: string;
  count: number;
}
export const parts = [
  'hand_mill',
  'waterwheel',
  'boiler',
  'steam_engine',
  'shaft',
  'gearbox',
  'mill',
  'press',
  'belt_straight',
  'belt_corner',
  'splitter',
  'merger',
  'hopper',
  'bin',
  'loader',
] as const;
export type Part = (typeof parts)[number];
export interface Plan extends StockPort {
  kind: Part;
}
export interface Machine extends Plan {
  id: number;
  enabled: boolean;
  input: Stack[];
  output: Stack[];
  progress: number;
  cursor: number;
  steam: number;
  power: number;
  status: 'idle' | 'stopped' | 'running' | 'jammed' | 'dry' | 'no_fuel' | 'no_power' | 'invalid';
}
export interface Works {
  owner: string;
  revision: number;
  machines: Machine[];
}
export function createWorks(owner: string): Works {
  return { owner, revision: 0, machines: [] };
}
/** Authority supplies current claims, excavated floor, external blockers and reach.
 * Exclude this installation's own footprints from terrain collision. */
export interface Site {
  loaded(spaceId: number): boolean;
  claim(tile: Tile): { type: 'plot' | 'mine'; owner: string; id: string } | null;
  terrain(tile: Tile): 'floor' | 'water' | 'blocked';
  reachable(tile: Tile): boolean;
  actor: string;
  automated: boolean;
}
export function rotate(d: Direction, turns = 1) {
  return directions[(((directions.indexOf(d) + turns) % 4) + 4) % 4]!;
}
export function offset(t: Tile, d: Direction): Tile {
  return {
    spaceId: t.spaceId,
    tileX: t.tileX + Number(d === 'east') - Number(d === 'west'),
    tileY: t.tileY + Number(d === 'south') - Number(d === 'north'),
  };
}
export function key(t: Tile) {
  return [t.spaceId, t.tileX, t.tileY].join('/');
}
export function footprint(p: Plan): Tile[] {
  const { spaceId, tileX, tileY } = p;
  const tiles = [{ spaceId, tileX, tileY }];
  if (p.kind === 'waterwheel') tiles.push(offset(p, rotate(p.direction, 2)));
  return tiles;
}
export function siteError(owner: string, p: Plan, site: Site) {
  if (
    !parts.includes(p.kind) ||
    !directions.includes(p.direction) ||
    ![p.spaceId, p.tileX, p.tileY].every(Number.isSafeInteger) ||
    p.spaceId < 0 ||
    p.spaceId > 65535
  )
    return 'invalid';
  if (!site.loaded(p.spaceId)) return 'unloaded';
  const root = site.claim(p);
  for (const [i, t] of footprint(p).entries()) {
    const c = site.claim(t);
    if (
      !root ||
      !c ||
      c.owner !== owner ||
      c.type !== root.type ||
      !['plot', 'mine'].includes(c.type) ||
      c.id !== root.id
    )
      return 'outside';
    if (i === 0 ? site.terrain(t) !== 'floor' : site.terrain(t) !== 'water')
      return i === 0 ? 'blocked' : 'dry';
  }
  return null;
}
export function cost(kind: Part): Stack[] {
  if (['boiler', 'steam_engine', 'gearbox', 'mill', 'press'].includes(kind))
    return [
      { kind: 'plank', count: 4 },
      { kind: 'iron_bar', count: 2 },
    ];
  return [{ kind: 'wood', count: kind === 'hand_mill' ? 3 : 1 }];
}
export function preview(w: Works, site: Site, p: Plan, turns = 0) {
  const plan: Plan = {
    kind: p.kind,
    spaceId: p.spaceId,
    tileX: Math.floor(p.tileX),
    tileY: Math.floor(p.tileY),
    direction: directions.includes(p.direction) ? rotate(p.direction, turns) : p.direction,
  };
  const tiles = footprint(plan);
  const occupied = new Set(w.machines.flatMap((m) => footprint(m).map(key)));
  const error =
    siteError(w.owner, plan, site) ??
    (site.actor !== w.owner || !site.reachable(plan)
      ? 'access'
      : plan.kind !== 'hand_mill' && !site.automated
        ? 'locked'
        : tiles.some((t) => occupied.has(key(t)))
          ? 'occupied'
          : null);
  return { plan, tiles, error, cost: cost(plan.kind), outlet: offset(plan, plan.direction) };
}
export function total(items: Stack[]) {
  return items.reduce((n, s) => n + s.count, 0);
}
export function add(items: Stack[], kind: string, count = 1) {
  const existing = items.find((s) => s.kind === kind);
  if (existing) existing.count += count;
  else items.push({ kind, count });
}
export function take(items: Stack[], s: Stack, count = 1) {
  s.count -= count;
  if (!s.count) items.splice(items.indexOf(s), 1);
}
export function belt(m: Machine) {
  return ['belt_straight', 'belt_corner', 'splitter', 'merger'].includes(m.kind);
}
export function accepts(m: Machine, s: Stack) {
  if (total(m.input) + s.count > (belt(m) ? 1 : 32)) return false;
  switch (m.kind) {
    case 'hand_mill':
    case 'mill':
      return s.kind === 'wood';
    case 'press':
      return s.kind === 'apple';
    case 'boiler':
      return s.kind === 'coal';
    default:
      return (
        (belt(m) || ['hopper', 'bin', 'loader'].includes(m.kind)) &&
        ['wood', 'plank', 'apple', 'must', 'pomace', 'coal', 'iron_bar', 'stone', 'iron_ore'].includes(s.kind)
      );
  }
}
