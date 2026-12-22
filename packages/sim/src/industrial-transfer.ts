import { accepts, command, key, loads, rotate, total, type Machine, type Site, type Works } from './automation/index.js';
import { add, ranksFor, siteError } from './automation/model.js';
import { stacksPerStop } from './industry-skills.js';
import { maxStackFor, type ContainerSnapshot } from './item-containers.js';
import { planRun, type RunRequest, type SiteBlock, type SiteTile } from './industrial-layout.js';
import {
  Railway,
  toward,
  key as railKey,
  type RailWorld,
  type RailwayState,
  type Stock,
  type Transfer,
} from './railway/index.js';

/** Return the entire paid run or a rejection at the first unavailable tile.
 * Only the caller commits the resulting inventory and workshop pair. */
export function buildBelts(
  works: Works,
  expected: number,
  inventory: ContainerSnapshot,
  site: Site,
  request: RunRequest,
  check: (t: SiteTile) => SiteBlock | null,
) {
  if (expected !== works.revision) return { ok: false as const, reason: 'stale', tile: request.start };
  const result = planRun(request, check);
  if (!result.ok) return result;
  const { straight, corner } = site.machines.belts;
  if (!straight || !corner) return { ok: false as const, reason: 'invalid', tile: request.start };
  for (const piece of result.pieces) {
    const placement = command(works, works.revision, site, inventory, {
      op: 'place',
      plan: {
        spaceId: piece.spaceId,
        tileX: piece.tileX,
        tileY: piece.tileY,
        kind: piece.shape === 'corner' ? corner : straight,
        direction: piece.output,
      },
    });
    if (!placement.ok) return { ok: false as const, reason: placement.error, tile: piece };
    ({ works, inventory } = placement);
  }
  return { ok: true as const, works, inventory };
}

/** Resolve all new links, including changes to neighbouring switches, on a
 * private network. The authority must fund pieceCount before committing it. */
export function previewTracks(
  current: Railway,
  actor: string,
  request: RunRequest,
  check: (t: SiteTile) => SiteBlock | null,
) {
  const run = planRun(request, check);
  if (!run.ok) return run;
  const network = { ...current.state.network };
  const staged = new Railway(current.world, { ...current.state, network });
  const changed = new Set<string>();
  for (const piece of run.pieces) {
    const plan = staged.preview(actor, piece);
    if (!plan.ok) return { ok: false as const, reason: plan.reason, tile: piece };
    for (const track of plan.changes) {
      const id = railKey(track);
      network[id] = track;
      changed.add(id);
    }
  }
  return { ok: true as const, pieceCount: run.pieces.length, changes: [...changed].map((id) => network[id]!) };
}

/** A receiving hopper faces away from the car to feed its belt. A bin takes cargo from every side. */
function unloads(m: Machine, site: Site, port?: { direction: Machine['direction'] }) {
  const engine = site.machines.machines.get(m.kind)?.engine;
  return engine?.type === 'store' && engine.freight === 'unload'
    && (!port || !engine.passesOn || rotate(port.direction, 2) === m.direction);
}
/** The train, receipt and workshop stock must be saved in one transaction.
 * A loader faces the freight car. A receiving hopper faces away to feed its belt.
 * A bin can receive cargo without forwarding it. No intermediate inventory exists. */
export function transferFreight(
  state: RailwayState,
  world: RailWorld,
  works: Works,
  site: Site,
  expectedRevision: number,
  request: Transfer,
) {
  const actor = site.actor;
  if (!site.automated || actor !== works.owner || !site.loaded(request.port.spaceId)) return null;
  // Railway.transfer updates only the addressed car and receipt map.
  const railway = new Railway(world, {
    network: state.network,
    receipts: { ...state.receipts },
    trains: state.trains.map((t) =>
      t.id !== request.train
        ? t
        : {
            ...t,
            cars: t.cars.map((c, i) => (i !== request.car ? c : { ...c, cargo: { ...c.cargo } })),
          },
    ),
  });
  const m = works.machines.find((machine) => key(machine) === key(request.port));
  if (!m || siteError(actor, m, site)) return null;
  const bin: Stock = { slots: 32, stacks: [] };
  const ok = railway.transfer(actor, request, (port, flow) => {
    if (!m.enabled || works.revision !== expectedRevision) return null;
    if (flow === 'load') {
      if (!loads(m, site.machines) || port.direction !== m.direction) return null;
    } else {
      if (!unloads(m, site, port)) return null;
      if (!accepts(m, request.stack, site.machines)) return null;
    }
    // Machine buffers count units. Rail cars count inventory slots.
    for (const item of m.input) {
      if (item.medium !== undefined || item.filled !== undefined) continue;
      const limit = maxStackFor(item.kind);
      if (!limit || limit <= 1) return null;
      for (let count = item.count; count > 0; count -= limit) {
        bin.stacks.push({ kind: item.kind, count: Math.min(limit, count) });
      }
    }
    return bin;
  });
  if (!ok) return null;
  if (Object.hasOwn(state.receipts, '$' + request.id)) return { works, state, duplicate: true };
  // Freight cars take plain goods only; anything else stays where it is.
  const updated = { ...m, input: m.input.filter((s) => s.medium !== undefined || s.filled !== undefined) };
  for (const stack of bin.stacks) add(updated.input, stack.kind, stack.count);
  return {
    duplicate: false,
    state: railway.state,
    works: {
      ...works,
      revision: works.revision + 1,
      machines: works.machines.map((x) => (x === m ? updated : x)),
    },
  };
}

/** Consume the arrival events in the same transaction as the tick. Move at most
 * one stack per wagon (two at the loaders and hoppers of somebody with Timetable), in consist order. If no port accepts it the train retains
 * its load. Only the estate owner's equipment can participate. */
export function serviceFreightStops(
  rail: Railway,
  arrivals: ReturnType<Railway['tick']>,
  works: Works,
  site: Site,
) {
  if (!site.automated || site.actor !== works.owner) return works;
  for (const { train, flow } of arrivals) {
    const vehicle = rail.state.trains.find((t) => t.id === train && t.owner === works.owner);
    if (!vehicle || !vehicle.wait) continue;
    for (const car of vehicle.cars.keys()) {
      // The first port that takes part decides how many stacks this wagon moves here.
      let left = 1, used = false;
      for (const { id: machineId } of works.machines) {
        for (; left > 0; left -= 1) {
          const next = freightMove(rail, train, car, flow, works, site, machineId);
          if (next === null) break;
          if (!used) left = stacksPerStop(ranksFor(works, works.machines.find((m) => m.id === machineId)!));
          used = true;
          works = next;
        }
        if (left <= 0) break;
      }
    }
  }
  return works;
}

/** Moves one stack between a wagon and one machine; null when they have nothing for each other. */
function freightMove(
  rail: Railway, train: string, car: number, flow: Transfer['flow'], works: Works, site: Site, machineId: number,
): Works | null {
  const wagon = rail.state.trains.find((t) => t.id === train)!.cars[car]!;
  const machine = works.machines.find((m) => m.id === machineId);
  if (wagon.kind !== 'freight_car' || !machine
    || !(flow === 'load' ? loads(machine, site.machines) : unloads(machine, site))) return null;
  const direction = toward(machine, wagon.at);
  const source = flow === 'load' ? machine.input[0] : wagon.cargo.stacks[0];
  if (!direction || !source) return null;
  const capacity = flow === 'load' ? source.count : (site.machines.machines.get(machine.kind)?.room.input ?? 0) - total(machine.input);
  const count = Math.min(source.count, maxStackFor(source.kind) ?? 0, capacity);
  if (count <= 0) return null;
  // The arrival edge is the durable replay fence. This reserved ID
  // cannot be sent by a player and is discarded before persistence.
  const id = 'arrival/automatic';
  const { spaceId, tileX, tileY } = machine;
  const next = transferFreight(rail.state, rail.world, works, site, works.revision, {
    train, car, id, flow,
    port: { spaceId, tileX, tileY, direction },
    stack: { kind: source.kind, count },
  });
  if (!next || next.duplicate) return null;
  rail.state.trains = next.state.trains;
  return next.works;
}
