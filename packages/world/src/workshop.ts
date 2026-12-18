import {
  accepts,
  command,
  createWorks,
  directions,
  duration,
  footprint,
  key,
  parts,
  step,
  total,
  visual,
  type Command,
  type Machine,
  type Site,
  type Works,
  type Stack,
} from '@orchard/sim/automation';
import type { ContainerSnapshot } from '@orchard/sim/item-containers';

import { workshopLimit, type BeltRun } from '@orchard/sim/industrial-layout';
import { buildBelts } from '@orchard/sim/industrial-transfer';

export { workshopLimit };

/** One private row per authoritative claim and space. Retain empty rows as replay fences. */
export interface WorkshopRow {
  stateJson: string;
  receipt: string;
  lastTick: bigint;
  sleeping: boolean;
}
export interface WorkshopScope {
  spaceId: number;
  claim: NonNullable<ReturnType<Site['claim']>>;
  site: Site;
}
export interface WorkshopStore extends WorkshopScope {
  tick: bigint;
  row: WorkshopRow | null;
  /** Synchronous reducer transaction. Any write error must propagate and roll back all writes. */
  commit(row: WorkshopRow, works: Works, inventory?: ContainerSnapshot): void;
}
export interface WorkshopPlayer extends WorkshopStore {
  loadCarried(): ContainerSnapshot;
}

function requireValid(condition: unknown, message = 'Invalid workshop command'): asserts condition {
  if (!condition) throw new Error(message);
}
function parse(json: string, message: string) {
  try {
    return JSON.parse(json) as unknown;
  } catch {
    throw new Error(message);
  }
}
function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
function uint(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}
function coordinate(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && Math.abs(value) <= 2147483647;
}
function member<T extends string>(values: readonly T[], value: unknown): value is T {
  return typeof value === 'string' && values.some((v) => v === value);
}
function stack(value: unknown): value is Stack {
  return (
    record(value) &&
    typeof value.kind === 'string' &&
    /^[a-z][a-z0-9_]{0,63}$/.test(value.kind) &&
    uint(value.count) &&
    value.count > 0 &&
    value.count <= 32
  );
}

/** Flat wire command. No caller-specified actor, claim, space, price or capabilities. */
export function parseWorkshopCommand(json: string, spaceId: number) {
  requireValid(json.length <= 512, 'Workshop command too large');
  const v = parse(json, 'Malformed workshop JSON');
  requireValid(record(v) && uint(v.revision));
  const { revision, op, id, kind, tileX, tileY, direction, count } = v;
  const fields = (...names: string[]) =>
    requireValid(Object.keys(v).every((k) => ['revision', 'op', ...names].includes(k)));
  let action: Command | BeltRun;
  if (op === 'belts') {
    fields('tileX', 'tileY', 'endX', 'endY', 'firstAxis');
    const { endX, endY, firstAxis } = v;
    requireValid(
      coordinate(tileX) &&
        coordinate(tileY) &&
        coordinate(endX) &&
        coordinate(endY) &&
        (firstAxis === 'x' || firstAxis === 'y'),
      'Invalid belt run',
    );
    action = {
      op,
      start: { spaceId, tileX, tileY },
      end: { spaceId, tileX: endX, tileY: endY },
      firstAxis,
    };
  } else if (op === 'place') {
    fields('kind', 'tileX', 'tileY', 'direction');
    requireValid(
      member(parts, kind) && member(directions, direction) && coordinate(tileX) && coordinate(tileY),
      'Invalid workshop placement',
    );
    action = { op, plan: { spaceId, kind, tileX, tileY, direction } };
  } else {
    requireValid(uint(id) && id > 0, 'Invalid machine id');
    if (op === 'deposit' || op === 'withdraw') {
      fields('id', 'kind', 'count');
      const stock = { kind, count };
      requireValid(stack(stock), 'Invalid workshop stock or quantity');
      action = { op, id, stack: stock };
    } else {
      fields('id');
      requireValid(op === 'start' || op === 'stop' || op === 'crank' || op === 'remove');
      action = { op, id };
    }
  }
  return { revision, action };
}

export function workshopSite({ site, spaceId, claim }: WorkshopScope): Site {
  return {
    actor: site.actor,
    automated: site.automated,
    loaded: (id) => id === spaceId && site.loaded(id),
    reachable: (t) => t.spaceId === spaceId && site.reachable(t),
    terrain: (t) => site.terrain(t),
    claim: (t) => {
      const c = t.spaceId === spaceId ? site.claim(t) : null;
      return c && c.owner === claim.owner && c.type === claim.type && c.id === claim.id ? c : null;
    },
  };
}

function validMachine(m: Machine, spaceId: number) {
  if (
    !record(m) ||
    !uint(m.id) ||
    !m.id ||
    m.spaceId !== spaceId ||
    !coordinate(m.tileX) ||
    !coordinate(m.tileY) ||
    !member(parts, m.kind) ||
    !member(directions, m.direction) ||
    typeof m.enabled !== 'boolean' ||
    !uint(m.progress) ||
    m.progress > duration(m) ||
    !uint(m.cursor) ||
    m.cursor >= workshopLimit ||
    !uint(m.power) ||
    m.power > 8 ||
    !uint(m.steam) ||
    m.steam > 64 ||
    !member(['idle', 'running', 'stopped', 'dry', 'invalid', 'jammed', 'no_power', 'no_fuel'], m.status)
  )
    return false;
  for (const stock of [m.input, m.output]) {
    if (
      !Array.isArray(stock) ||
      stock.length > 32 ||
      !stock.every(stack) ||
      total(stock) > 32 ||
      new Set(stock.map((s) => s.kind)).size !== stock.length
    )
      return false;
  }
  return (
    m.input.every((s) => accepts({ ...m, input: [] }, { ...s, count: total(m.input) })) &&
    m.output.every((s) =>
      m.kind === 'press'
        ? ['must', 'pomace'].includes(s.kind)
        : (m.kind === 'mill' || m.kind === 'hand_mill') && s.kind === 'plank',
    )
  );
}

export function loadWorkshop({
  claim,
  spaceId,
  row,
}: Pick<WorkshopStore, 'claim' | 'spaceId' | 'row'>): Works {
  if (!row) return createWorks(claim.owner);
  const error = 'Invalid saved workshop';
  requireValid(row.stateJson.length <= 131072, error);
  const w = parse(row.stateJson, error);
  requireValid(
    record(w) &&
      w.owner === claim.owner &&
      uint(w.revision) &&
      Array.isArray(w.machines) &&
      w.machines.length <= workshopLimit,
    error,
  );
  const ids = new Set<number>(),
    tiles = new Set<string>();
  for (const m of w.machines) {
    requireValid(validMachine(m, spaceId) && m.id <= w.revision && !ids.has(m.id), error);
    ids.add(m.id);
    for (const t of footprint(m)) {
      requireValid(!tiles.has(key(t)), error);
      tiles.add(key(t));
    }
  }
  return { owner: claim.owner, revision: w.revision, machines: w.machines };
}

/** Allowlist public fields. visual() also contains private buffers and routing state. */
export function workshopVisuals(w: Works) {
  return w.machines.map((m) => {
    const {
      id,
      spaceId,
      tileX,
      tileY,
      direction,
      kind,
      enabled,
      power,
      status,
      visualKey,
      item,
      progressFraction,
    } = visual(m);
    return {
      id,
      spaceId,
      tileX,
      tileY,
      direction,
      kind,
      enabled,
      power,
      status,
      visualKey,
      item,
      progressFraction,
    };
  });
}

export function workshopRow(works: Works, tick: bigint, receipt: string, sleeping = false): WorkshopRow {
  requireValid(uint(works.revision) && works.machines.length <= workshopLimit, 'Workshop limit reached');
  return {
    stateJson: JSON.stringify(works),
    lastTick: tick,
    receipt,
    sleeping: sleeping || !works.machines.some((m) => m.enabled),
  };
}

export function applyWorkshopCommand(store: WorkshopPlayer, json: string) {
  const site = workshopSite(store);
  requireValid(site.actor === store.claim.owner && site.loaded(store.spaceId), 'Workshop access denied');
  const request = parseWorkshopCommand(json, store.spaceId);
  const receipt = JSON.stringify(request);
  const works = loadWorkshop(store);
  // Revision fences all older receipts, including after dismantling the last machine.
  if (store.row?.receipt === receipt) return { duplicate: true, works };
  requireValid(request.revision === works.revision, 'Workshop changed, refresh and retry');
  const { action, revision } = request;
  const count =
    action.op === 'belts'
      ? 1 + Math.abs(action.start.tileX - action.end.tileX) + Math.abs(action.start.tileY - action.end.tileY)
      : action.op === 'place'
        ? 1
        : 0;
  requireValid(works.machines.length + count <= workshopLimit, 'Workshop limit reached');
  const bag = store.loadCarried();
  // Each staged placement checks the scoped site, reach, occupancy and carried stock.
  const result =
    action.op === 'belts'
      ? buildBelts(works, revision, bag, site, action, () => null)
      : command(works, revision, site, bag, action);
  if (!result.ok) {
    const reason = 'reason' in result ? result.reason : result.error;
    throw new Error('Workshop ' + action.op + ' failed: ' + reason);
  }
  store.commit(
    workshopRow(result.works, store.tick, receipt),
    result.works,
    result.inventory === bag ? undefined : result.inventory,
  );
  return { duplicate: false, works: result.works };
}

/** At most one step per loaded space per authority tick. No offline catch-up.
 * Wake sleeping rows on terrain, claim, obstruction or external stock changes. */
export function stepWorkshop(store: WorkshopStore, wake = false) {
  const { row, tick, spaceId } = store;
  if (!row || tick <= row.lastTick || (row.sleeping && !wake) || !store.site.loaded(spaceId)) return;
  const before = loadWorkshop(store);
  const after = step(before, workshopSite(store));
  // A fixed point cannot change until the site or stock changes. Keep its revision stable.
  const sleeping = JSON.stringify(before.machines) === JSON.stringify(after.machines);
  if (sleeping && row.sleeping) return;
  const works = sleeping ? before : after;
  store.commit(workshopRow(works, tick, row.receipt, sleeping), works);
}

/** Bind the world's existing carried pickup codec and sparse writer in the same
 * reducer transaction as the private row and its subscription projection. */
export function applyPlayerWorkshopCommand<Context extends { sender: unknown }, Inventory>(
  ctx: Context,
  store: WorkshopStore,
  json: string,
  hooks: {
    requirePersistentInventoryAvailable(ctx: Context, identity: Context['sender']): void;
    loadPlayerInventory(ctx: Context, identity: Context['sender']): Inventory;
    carriedPickupContainer(inventory: Inventory): ContainerSnapshot;
    writeCarriedPickupContainer(
      ctx: Context,
      inventory: Inventory,
      before: ContainerSnapshot,
      after: ContainerSnapshot,
    ): void;
  },
) {
  hooks.requirePersistentInventoryAvailable(ctx, ctx.sender);
  let loaded: { inventory: Inventory; before: ContainerSnapshot } | undefined;
  return applyWorkshopCommand(
    {
      ...store,
      loadCarried() {
        const inventory = hooks.loadPlayerInventory(ctx, ctx.sender);
        const before = hooks.carriedPickupContainer(inventory);
        loaded = { inventory, before };
        // Sparse storage materializes the default lit flag even for raw materials.
        // The simulation accepts plain stock only. Preserve tools, gear and explicit unlit state.
        return {
          ...before,
          slots: before.slots.map(item => item?.lit === true && !item.gear && item.durability === undefined
            && ['wood', 'plank', 'apple', 'must', 'pomace', 'coal', 'iron_bar', 'stone', 'iron_ore'].includes(item.itemKind)
            ? { itemKind: item.itemKind, quantity: item.quantity } : item),
        };
      },
      commit(row, works, after) {
        if (after && loaded) hooks.writeCarriedPickupContainer(ctx, loaded.inventory, loaded.before, after);
        store.commit(row, works);
      },
    },
    json,
  );
}

export function automationUnlocked(previous: boolean, works: Works) {
  return previous || works.machines.some(m =>
    m.kind === 'hand_mill' && m.output.some(s => s.kind === 'plank' && s.count >= 4));
}

export function workshopTerrain(
  track: string | undefined, simulation: boolean, groundBlocked: boolean, water: () => boolean,
): ReturnType<Site['terrain']> {
  // A station supplies boiler water only while stepping. Never support a wheel on a rail.
  if (track) return simulation && track === 'station' ? 'water' : 'blocked';
  return !groundBlocked ? 'floor' : water() ? 'water' : 'blocked';
}
