import {
  type Machine,
  type Site,
  type Direction,
  directions,
  siteError,
  key,
  offset,
  rotate,
  add,
  take,
  total,
  belt,
  accepts,
} from './model.js';

const travel = 4;
export function duration(m: Machine) {
  if (belt(m)) return travel;
  if (m.kind === 'press') return 6000;
  return m.kind === 'hand_mill' ? 4 : 8;
}
export function visual(m: Machine) {
  return {
    ...m,
    visualKey: m.kind,
    progressFraction: m.progress / duration(m),
    item: belt(m) ? (m.input[0]?.kind ?? null) : null,
  };
}
// Ingredients remain in the buffer until the complete batch fits.
export function processUnit(m: Machine, speed: number) {
  const raw = m.input[0];
  if (!raw) return false;
  const fruit = m.kind === 'press';
  if (total(m.output) + (fruit ? 2 : 4) > 32) {
    m.status = 'jammed';
    return false;
  }
  m.status = 'running';
  m.progress += speed;
  if (m.progress >= duration(m)) {
    take(m.input, raw);
    if (fruit) {
      add(m.output, 'must');
      add(m.output, 'pomace');
    } else add(m.output, 'plank', 4);
    m.progress = 0;
  }
  return true;
}
type Grid = Map<string, Machine>;
function neighbour(grid: Grid, m: Machine, d = m.direction) {
  return grid.get(key(offset(m, d)));
}

/** Trace a directed axle. Gearboxes expose the front and both sides.
 * The first gearbox doubles throughput at twice the power cost. */
function drive(grid: Grid, source: Machine, budget: number) {
  const queue = [{ node: source, speed: 1 }];
  const seen = new Set([source]);
  const loads = [];
  for (const { node, speed } of queue) {
    const d = node.direction;
    for (const out of node.kind === 'gearbox' ? [d, rotate(d), rotate(d, -1)] : [d]) {
      const next = neighbour(grid, node, out);
      if (!next || seen.has(next)) continue;
      if (next.kind === 'shaft' || next.kind === 'gearbox') {
        if (next.direction !== out) continue;
        seen.add(next);
        queue.push({ node: next, speed: next.kind === 'gearbox' ? 2 : speed });
      } else if ((next.kind === 'mill' || next.kind === 'press') && next.input.length && !next.power) {
        seen.add(next);
        loads.push({ next, speed });
      }
    }
  }
  let used = 0;
  for (let i = 0; i < loads.length; i++) {
    const { next, speed } = loads[(i + source.cursor) % loads.length]!;
    const demand = speed * 2;
    if (demand + used > budget || !processUnit(next, speed)) continue;
    next.power = demand;
    used += demand;
  }
  if (loads.length) source.cursor = (source.cursor + 1) % loads.length;
  if (used) {
    source.status = 'running';
    source.power = used;
    for (const { node } of queue) {
      node.status = 'running';
      node.power = used;
    }
  }
  return used;
}
function power(grid: Grid, site: Site) {
  for (const m of grid.values()) {
    if ((m.kind === 'mill' || m.kind === 'press') && m.input.length) m.status = 'no_power';
  }
  // One draw per water tile per tick. Wheels have first use under load.
  const drawn = new Set<string>();
  for (const m of grid.values())
    if (m.kind === 'waterwheel' && drive(grid, m, 4)) drawn.add(key(offset(m, rotate(m.direction, 2))));
  for (const m of grid.values()) {
    if (m.kind !== 'steam_engine') continue;
    const boiler = neighbour(grid, m, rotate(m.direction, 2));
    if (boiler?.kind !== 'boiler' || boiler.direction !== m.direction) {
      m.status = 'no_power';
      continue;
    }
    let intake: string | undefined;
    if (!boiler.steam) {
      const claim = site.claim(boiler)!;
      for (const d of directions) {
        const tile = offset(boiler, d);
        const c = site.claim(tile);
        if (
          c?.owner === claim.owner &&
          c.type === claim.type &&
          c.id === claim.id &&
          !drawn.has(key(tile)) &&
          site.terrain(tile) === 'water'
        ) {
          intake = key(tile);
          break;
        }
      }
      if (!intake) {
        boiler.status = m.status = 'dry';
        continue;
      }
      if (!boiler.input.length) {
        boiler.status = m.status = 'no_fuel';
        continue;
      }
    }
    if (drive(grid, m, 8)) {
      if (!boiler.steam) {
        drawn.add(intake!);
        take(boiler.input, boiler.input[0]!);
        boiler.steam = 64;
      }
      boiler.steam--;
      boiler.status = 'running';
    }
  }
}
function inlet(target: Machine, d: Direction) {
  if (target.kind === 'belt_corner')
    return rotate(target.direction, 1) === d || rotate(target.direction, -1) === d;
  if (target.kind === 'merger') return rotate(target.direction, 2) !== d;
  return !belt(target) || target.direction === d;
}
function transport(grid: Grid) {
  // Snapshot senders before any delivery. A new parcel cannot move twice.
  const ready = [];
  for (const m of grid.values()) {
    const buffer = belt(m) || m.kind === 'hopper' ? m.input : m.output;
    const item = buffer[0];
    if (!item) continue;
    if (belt(m)) {
      m.status = 'running';
      m.progress = Math.min(travel, m.progress + 1);
      if (m.progress < travel) continue;
    }
    ready.push({ m, buffer, item });
  }
  // Reserve merger inputs by rotating their preferred incoming direction.
  const outlets = (m: Machine) =>
    m.kind === 'splitter' ? [rotate(m.direction, -1), rotate(m.direction, 1)] : [m.direction];
  const winners = new Map<Machine, { sender: Machine; priority: number }>();
  for (const { m } of ready) {
    for (const d of outlets(m)) {
      const target = neighbour(grid, m, d);
      if (target?.kind !== 'merger' || !inlet(target, d)) continue;
      const current = winners.get(target);
      const priority = (directions.indexOf(d) + 4 - target.cursor) % 4;
      if (!current || priority < current.priority) winners.set(target, { sender: m, priority });
    }
  }
  for (const { m, buffer, item } of ready) {
    const outputs = outlets(m);
    let moved = false;
    for (let i = 0; i < outputs.length; i++) {
      const index = (m.cursor + i) % outputs.length;
      const d = outputs[index]!;
      const target = neighbour(grid, m, d);
      if (!target || !inlet(target, d) || !accepts(target, { kind: item.kind, count: 1 })) continue;
      if (target.kind === 'merger' && winners.has(target) && winners.get(target)?.sender !== m) continue;
      add(target.input, item.kind);
      take(buffer, item);
      if (target.kind === 'merger') target.cursor = (directions.indexOf(d) + 1) % 4;
      if (m.kind === 'splitter') m.cursor = 1 - index;
      if (belt(m)) m.progress = 0;
      m.status = 'running';
      moved = true;
      break;
    }
    if (!moved && (belt(m) || m.kind === 'hopper')) m.status = 'jammed';
  }
}
export function advance(owner: string, machines: Machine[], site: Site) {
  const grid: Grid = new Map();
  for (const m of machines) {
    if (!site.loaded(m.spaceId)) continue;
    m.power = 0;
    const error = siteError(owner, m, site);
    if (error || !m.enabled) {
      m.status = !m.enabled ? 'stopped' : error === 'dry' ? 'dry' : 'invalid';
      continue;
    }
    m.status = 'idle';
    grid.set(key(m), m);
  }
  power(grid, site);
  transport(grid);
}
