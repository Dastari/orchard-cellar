import {
  byHand,
  chargeJar,
  command,
  countOf,
  createWorks,
  directions,
  readWorks,
  run,
  strokeTime,
  visual,
  workshopRefusal,
  writeWorks,
  PICKS,
  STEP_TICKS,
  type Command,
  type Ground,
  type Made,
  type Machine,
  type MachineCatalogue,
  type Site,
  type Works,
  type WorkshopRole,
  type Stack,
  type Plan,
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
  site: Omit<Site, 'machines'>;
  /** The machines of the active content. */
  machines: MachineCatalogue;
}
/** What happened besides the new state: goods finished, machines built, and the daily boost if it was used. */
export interface WorkshopNews {
  readonly made: readonly Made[];
  readonly placed?: readonly string[];
  readonly boosted?: boolean;
  /** Finished by the hand of somebody else than the owner. It counts for them, whoever built the machine. */
  readonly byVisitor?: readonly Made[];
}
export interface WorkshopStore extends WorkshopScope {
  tick: bigint;
  row: WorkshopRow | null;
  /** Who gives a command. Left out, only the owner may. */
  role?: WorkshopRole;
  /** Why the people here do not allow a new machine: somebody stands there, or could not get out any more. */
  inTheWay?(plan: Plan): string | null;
  /** The works with today's skills of whoever gives a command. */
  trained?(works: Works): Works;
  /** Synchronous reducer transaction. Any write error must propagate and roll back all writes. */
  commit(row: WorkshopRow, works: Works, inventory?: ContainerSnapshot, news?: WorkshopNews): void;
}
export interface WorkshopPlayer extends WorkshopStore {
  loadCarried(): ContainerSnapshot;
  /** Whether the hands of whoever turns a crank are free for a stroke that takes so many milliseconds. */
  stroke?(takes: number): boolean;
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
function slug(value: unknown): value is string {
  return typeof value === 'string' && /^[a-z][a-z0-9_]{0,63}$/.test(value);
}
function recipe(value: unknown): value is string | null {
  return value === null || (typeof value === 'string' && value.startsWith('process:') && slug(value.slice(8)));
}
/** What a sorter is told: a kind, or `tag:` and the tag of a group. */
function told(value: unknown): value is string {
  return slug(value) || (typeof value === 'string' && /^tag:[a-z][a-z0-9_.]{0,63}$/.test(value));
}
/** What a machine has room for is content; this only keeps the numbers sane. */
function stack(value: unknown): value is Stack {
  return record(value) && slug(value.kind) && uint(value.count) && value.count > 0 && value.count <= 10_000;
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
    fields('kind', 'tileX', 'tileY', 'direction', 'endX', 'endY');
    const { endX, endY } = v, single = endX === undefined && endY === undefined;
    requireValid(
      slug(kind) && member(directions, direction) && coordinate(tileX) && coordinate(tileY),
      'Invalid workshop placement',
    );
    requireValid(single || (coordinate(endX) && coordinate(endY)), 'Invalid workshop placement');
    // The second place of a rope or a trestle. Both are built together or not at all.
    action = { op, plan: { spaceId, kind, tileX, tileY, direction, ...(coordinate(endX) && coordinate(endY) ? { end: [endX, endY] } : {}) } };
  } else {
    requireValid(uint(id) && id > 0, 'Invalid machine id');
    if (op === 'deposit' || op === 'withdraw') {
      fields('id', 'kind', 'count', 'store');
      const stock = { kind, count };
      const { store } = v;
      requireValid(stack(stock), 'Invalid workshop stock or quantity');
      requireValid(store === undefined || member(['input', 'output', 'fuel'], store), 'Invalid workshop store');
      const from = store === undefined ? {} : { store };
      if (op === 'withdraw') action = { op, id, stack: stock, ...from };
      else {
        requireValid(store !== 'output', 'Invalid workshop store');
        action = { op, id, stack: stock, ...(store === undefined ? {} : { store }) };
      }
    } else if (op === 'choose') {
      fields('id', 'recipe');
      requireValid(recipe(v.recipe), 'Invalid recipe');
      action = { op, id, recipe: v.recipe };
    } else if (op === 'pick') {
      fields('id', 'pick');
      const { pick } = v;
      requireValid(Array.isArray(pick) && pick.length <= PICKS && pick.every(told), 'Invalid sorter choice');
      action = { op, id, pick };
    } else {
      fields('id');
      requireValid(op === 'start' || op === 'stop' || op === 'crank' || op === 'remove' || op === 'boost');
      action = { op, id };
    }
  }
  return { revision, action };
}

export function workshopSite({ site, spaceId, claim, machines }: WorkshopScope): Site {
  return {
    machines,
    actor: site.actor,
    automated: site.automated,
    ...(site.character === undefined ? {} : { character: site.character }),
    ...(site.boostReady === undefined ? {} : { boostReady: site.boostReady }),
    loaded: (id) => id === spaceId && site.loaded(id),
    reachable: (t) => t.spaceId === spaceId && site.reachable(t),
    terrain: (t) => site.terrain(t),
    ...(site.fall ? { fall: (t, side) => site.fall!(t, side) } : {}),
    claim: (t) => {
      const c = t.spaceId === spaceId ? site.claim(t) : null;
      return c && c.owner === claim.owner && c.type === claim.type && c.id === claim.id ? c : null;
    },
  };
}

/** Content may change under a standing machine, so its row is checked for sound numbers, not for what fits it today. */
function validMachine(m: Machine, spaceId: number) {
  const stacks = [m.input, m.output, m.fuel];
  return (
    uint(m.id) && m.id > 0 && m.spaceId === spaceId && coordinate(m.tileX) && coordinate(m.tileY) &&
    (m.end === undefined || (Array.isArray(m.end) && m.end.length === 2 && m.end.every(coordinate))) &&
    (m.drop === undefined || (uint(m.drop) && m.drop > 0)) &&
    slug(m.kind) && member(directions, m.direction) && uint(m.progress) && uint(m.cursor) && recipe(m.recipe) && recipe(m.making) &&
    uint(m.by ?? 0) && (m.by ?? 0) <= 255 && uint(m.steam ?? 0) && (m.places ?? []).every(uint) && uint(m.boostUntil ?? 0) &&
    (m.pick === undefined || (m.pick.length <= PICKS && m.pick.every(told))) && (m.liquid === undefined || slug(m.liquid)) &&
    (m.burning === null || (record(m.burning) && slug(m.burning.kind) && uint(m.burning.left) && m.burning.left > 0)) &&
    stacks.every((held) => held.length <= 64 && held.every(stack))
  );
}

/** A row from before machines were content is taken over as it stands at `tick`. */
export function loadWorkshop({
  claim,
  spaceId,
  row,
  machines,
  tick,
}: Pick<WorkshopStore, 'claim' | 'spaceId' | 'row' | 'machines' | 'tick'>): Works {
  if (!row) return createWorks(claim.owner, Number(tick));
  const error = 'Invalid saved workshop';
  requireValid(row.stateJson.length <= 131072, error);
  let w: Works;
  try {
    w = readWorks(row.stateJson, machines, Number(tick));
  } catch {
    throw new Error(error);
  }
  requireValid(w.owner === claim.owner && uint(w.revision) && w.machines.length <= workshopLimit, error);
  const ids = new Set<number>();
  for (const m of w.machines) {
    requireValid(validMachine(m, spaceId) && m.id <= w.revision && !ids.has(m.id), error);
    ids.add(m.id);
  }
  return w;
}

/** Allowlist public fields. visual() also contains private buffers and routing state. */
export function workshopVisuals(w: Works, machines: MachineCatalogue) {
  return w.machines.map((m) => {
    const {
      id,
      spaceId,
      tileX,
      tileY,
      direction,
      end,
      drop,
      kind,
      enabled,
      power,
      state,
      visualKey,
      item,
      progressFraction,
    } = visual(m, machines);
    return {
      id,
      spaceId,
      tileX,
      tileY,
      direction,
      ...(end ? { end } : {}),
      ...(drop ? { drop } : {}),
      kind,
      enabled,
      power,
      state,
      visualKey,
      item,
      progressFraction,
    };
  });
}

/** `lastTick` says how far the workshop has been worked out. */
export function workshopRow(works: Works, receipt: string, sleeping = false): WorkshopRow {
  requireValid(uint(works.revision) && works.machines.length <= workshopLimit, 'Workshop limit reached');
  return {
    stateJson: writeWorks(works),
    lastTick: BigInt(works.tick),
    receipt,
    sleeping: sleeping || !works.machines.some((m) => m.enabled),
  };
}

/** What a visitor's stroke counts as: the hand of nobody who has learned here. */
const VISITING_HAND = -1;

export function applyWorkshopCommand(store: WorkshopPlayer, json: string) {
  const own = store.site.actor === store.claim.owner, role = store.role ?? (own ? 'owner' : null);
  requireValid(role !== null && (role === 'owner') === own && store.site.loaded(store.spaceId), 'Workshop access denied');
  const request = parseWorkshopCommand(json, store.spaceId);
  const { action, revision } = request;
  // Loading and cranking for somebody else must not make the owner's next command stale, so it leaves the revision
  // alone. Nobody else's receipt can be overwritten by it either.
  const lendsAHand = !own && (action.op === 'crank' || action.op === 'deposit');
  const base = workshopSite(store);
  // From here on somebody who may give this command stands in for the owner.
  const site: Site = own ? base : { ...base, actor: store.claim.owner, boostReady: false, ...(action.op === 'crank' ? { character: VISITING_HAND } : {}) };
  const receipt = own ? JSON.stringify(request) : JSON.stringify([store.site.actor, request]);
  const { works: saved, made } = caughtUp(store), works = store.trained?.(saved) ?? saved;
  if (!own) {
    const refusal = workshopRefusal(role, works, action, store.machines);
    if (refusal !== null) throw new Error('Workshop ' + action.op + ' failed: ' + refusal);
  }
  // Revision fences all older receipts, including after dismantling the last machine.
  if (!lendsAHand && store.row?.receipt === receipt) return { duplicate: true, works };
  requireValid(lendsAHand || request.revision === works.revision, 'Workshop changed, refresh and retry');
  const count =
    action.op === 'belts'
      ? 1 + Math.abs(action.start.tileX - action.end.tileX) + Math.abs(action.start.tileY - action.end.tileY)
      : action.op === 'place'
        ? 1
        : 0;
  requireValid(works.machines.length + count <= workshopLimit, 'Workshop limit reached');
  if (action.op === 'crank') {
    const turned = works.machines.find((m) => m.id === action.id);
    const takes = strokeTime(turned && store.machines.machines.get(turned.kind));
    if (takes > 0 && store.stroke?.(takes) === false) throw new Error('Workshop crank failed: too_fast');
  }
  const bag = store.loadCarried();
  // Each staged placement checks the scoped site, reach, occupancy and carried stock.
  const result =
    action.op === 'belts'
      ? buildBelts(works, revision, bag, site, action, () => null)
      : command(works, lendsAHand ? works.revision : revision, site, bag, action);
  if (!result.ok) {
    const reason = 'reason' in result ? result.reason : result.error;
    throw new Error('Workshop ' + action.op + ' failed: ' + reason);
  }
  const crowd = action.op === 'place' ? store.inTheWay?.(action.plan) ?? null : null;
  if (crowd !== null) throw new Error('Workshop place failed: ' + crowd);
  const done = 'made' in result ? result.made : [];
  const next = lendsAHand ? { ...result.works, revision: works.revision } : result.works;
  store.commit(
    workshopRow(next, lendsAHand ? store.row?.receipt ?? '' : receipt),
    next,
    result.inventory === bag ? undefined : result.inventory,
    {
      made: own ? [...made, ...done] : made,
      ...(own ? {} : { byVisitor: done }),
      placed: action.op === 'place' ? [action.plan.kind] : [],
      boosted: action.op === 'boost',
    },
  );
  return { duplicate: false, works: next };
}

/**
 * The workshop as it is now, for everything that changes it. Goods that are put in now must not count for the time
 * before, so a workshop that is behind catches up first. What one budget cannot make up for is given up then.
 * Time spent asleep has nothing to catch up on. `made` are the goods finished on the way: whoever saves these works
 * passes them on, or nobody earns the experience for them. */
export function caughtUp(store: WorkshopStore): { readonly works: Works; readonly made: readonly Made[] } {
  const works = loadWorkshop(store), now = Number(store.tick);
  if (store.row?.sleeping) return { works: { ...works, tick: now }, made: [] };
  const from = Math.max(works.tick, now - store.machines.awayTicks), steps = Math.floor((now - from) / STEP_TICKS);
  // One step behind is the usual state between two beats.
  if (steps < 2) return { works: works.tick < from ? { ...works, tick: from } : works, made: [] };
  const result = run({ ...works, tick: from }, workshopSite(store), steps, WORKSHOP_BUDGET);
  return { works: result.steps < steps ? { ...result.works, tick: now } : result.works, made: result.made };
}

/** Fills the storm jars nearest to a tile, as a spell does. `standing` counts the jars there are, `filled` names those that
 * took a charge; with `apply` they have it. A full jar takes none. */
export function fillJars(store: WorkshopStore, at: { readonly tileX: number; readonly tileY: number }, { reach, jars, ticks, apply }: {
  readonly reach: number; readonly jars: number; readonly ticks: number; readonly apply: boolean;
}): { readonly standing: number; readonly filled: readonly number[] } {
  if (!store.row || !store.site.loaded(store.spaceId)) return { standing: 0, filled: [] };
  const { works, made } = caughtUp(store), away = (m: Machine) => Math.hypot(m.tileX - at.tileX, m.tileY - at.tileY);
  const near = works.machines.filter((m) => store.machines.machines.get(m.kind)?.engine.type === 'jar' && away(m) <= reach).sort((a, b) => away(a) - away(b));
  let next = works;
  const filled: number[] = [];
  for (const { id } of near) {
    const charged = filled.length < jars ? chargeJar(next, id, ticks, store.machines) : null;
    if (charged) { next = charged; filled.push(id); }
  }
  // Writing the row wakes a workshop that stood still.
  if (apply && filled.length > 0) store.commit(workshopRow(next, store.row.receipt), next, undefined, { made });
  return { standing: near.length, filled };
}

/** Machine updates one beat (100 ms) spends on workshops, about 7 ms. What is left over follows with the next beats. */
export const WORKSHOP_BUDGET = 20_000;
/** Reading, laying out and writing one machine of a workshop costs as much as this many updates. */
const ROW_UPDATES = 16;
/**
 * Works a workshop out up to now and returns the machine updates that cost. Nobody needs to be there: a workshop
 * that was left makes up for the time since then when it is next looked at, with the same result as if somebody had
 * watched, up to the longest absence the content allows. At least one step is taken, whatever the budget.
 * Wake sleeping rows on terrain, claim, obstruction or external stock changes. */
export function stepWorkshop(store: WorkshopStore, wake = false, budget = WORKSHOP_BUDGET): number {
  const { row, tick, spaceId, machines } = store;
  if (!row || tick <= row.lastTick || (row.sleeping && !wake) || !store.site.loaded(spaceId)) return 0;
  // A sleeping workshop, and one from before rows said how far they are, starts with this step.
  const now = Number(tick), saved = loadWorkshop({ ...store, tick: tick - BigInt(STEP_TICKS) });
  const from = Math.max(row.sleeping ? now - STEP_TICKS : saved.tick, now - Math.max(machines.awayTicks, STEP_TICKS));
  const steps = Math.floor((now - from) / STEP_TICKS);
  if (steps < 1) return 0;
  const { works, asleep, work, made } = run({ ...saved, tick: from }, workshopSite(store), steps, Math.max(1, budget));
  if (!asleep || !row.sleeping) store.commit(workshopRow(works, row.receipt, asleep), works, undefined, { made });
  return work + saved.machines.length * ROW_UPDATES;
}
/**
 * One beat of the workshops somebody can see. The one that is furthest behind goes first, and the beat ends when
 * its budget is spent: a workshop that has to wait loses nothing, it makes up for the time at its next turn.
 * Returns the updates used. */
export function stepWorkshops(
  rows: Iterable<WorkshopRow & { spaceId: number }>, storeOf: (spaceId: number) => WorkshopStore | null | undefined, budget = WORKSHOP_BUDGET,
): number {
  let used = 0;
  const waiting = [...rows].filter((row) => !row.sleeping)
    .sort((a, b) => (a.lastTick < b.lastTick ? -1 : a.lastTick > b.lastTick ? 1 : a.spaceId - b.spaceId));
  for (const { spaceId } of waiting) {
    if (used >= budget) break;
    const store = storeOf(spaceId);
    if (store) used += stepWorkshop(store, false, budget - used);
  }
  return used;
}

/** Bind the world's existing carried pickup codec and sparse writer in the same
 * reducer transaction as the private row and its subscription projection. */
export function applyPlayerWorkshopCommand<Context extends { sender: unknown }, Inventory>(
  ctx: Context,
  store: WorkshopStore & Pick<WorkshopPlayer, 'stroke'>,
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
            && store.machines.carries(item.itemKind)
            ? { itemKind: item.itemKind, quantity: item.quantity } : item),
        };
      },
      commit(row, works, after, news) {
        if (after && loaded) hooks.writeCarriedPickupContainer(ctx, loaded.inventory, loaded.before, after);
        store.commit(row, works, undefined, news);
      },
    },
    json,
  );
}

/** Powered machines may be built once a machine worked by hand has made something. */
export function automationUnlocked(previous: boolean, works: Works, machines: MachineCatalogue) {
  return previous || works.machines.some((m) => {
    const spec = machines.machines.get(m.kind);
    return spec !== undefined && byHand(spec)
      && spec.processes.some(({ outputs }) => outputs.every((s) => countOf(m.output, s.kind) >= s.count));
  });
}

export function workshopTerrain(track: string | undefined, simulation: boolean, ground: () => Ground): Ground {
  // A station supplies boiler water only while stepping. Never support a wheel on a rail.
  if (track) return simulation && track === 'station' ? 'water' : 'blocked';
  return ground();
}
