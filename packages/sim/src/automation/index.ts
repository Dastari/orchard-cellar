import { insertItemStack, isSingleCopy, type ContainerSnapshot } from '../item-containers.js';
import { ENGINEER_BOOST_TICKS } from '../industry-skills.js';
import type { MachineCatalogue, MachineSpec } from './catalogue.js';
import { copyMachine as copy, fullProgress, jobOf, run, stroke } from './step.js';
import { emptyMachine } from './stored.js';
export * from './view.js';
export {
  type MachineCatalogue, type MachineSpec, type SpecCell, type SpecFacing, type SpecPort, type SpecProcess,
  bootstrapMachineCatalogue, machineCatalogue,
} from './catalogue.js';
export {
  type Works,
  type Ground,
  type Site,
  type Machine,
  type Made,
  type Stack,
  type Plan,
  type StockPort,
  type Direction,
  type Tile,
  MADE_PARTS,
  MADE_PART_TICKS,
  STEP_TICKS,
  WORK_PER_TICK,
  createWorks,
  directions,
  preview,
  footprint,
  feet,
  priceOf,
  facingFor,
  byHand,
  STROKES_AT_ONCE,
  nextStroke,
  strokeTime,
  countOf,
  ranksFor,
  staffable,
  rotate,
  offset,
  key,
  cost,
  total,
  accepts,
  roomFor,
} from './model.js';
export { cliffFall, groundAt, landHeights, landLevel, type LandHeights } from './ground.js';
export { machineView } from './machine-view.js';
export { type RunResult, GAUGE_OVER, chargeJar, jobOf, missingFor, run } from './step.js';
export { WIND_HOLDS_TICKS, nextWind, windStrength } from './wind.js';
export { beltTiles } from './long-belt.js';
export { machineAnchor, machineBounds, machineObstacles } from './obstacles.js';
export { WORKSHOP_ROLES, mayLoad, workshopAllows, workshopRefusal, type WorkshopOp, type WorkshopRole } from './rights.js';
export { readShared, shareLayout, shareStates, type SharedWorkshop } from './shared.js';
export { WORKS_VERSION, emptyMachine, readWorks, writeWorks } from './stored.js';
import {
  type Works,
  type Site,
  type Machine,
  type Made,
  type Stack,
  type Plan,
  type StockPort,
  preview,
  siteError,
  priceOf,
  putIn,
  takeOut,
  withinReach,
  byHand,
  add,
  take,
  total,
  key,
  offset,
  ranksFor,
  roomFor,
  rotate,
} from './model.js';
/** The most things one sorter can be told to send straight on. */
export const PICKS = 8;
export type Command =
  | { op: 'place'; plan: Plan }
  | ({ id: number } & (
      | { op: 'deposit'; stack: Stack; store?: 'input' | 'fuel' }
      | { op: 'withdraw'; stack: Stack; store?: 'input' | 'output' | 'fuel' }
      | { op: 'choose'; recipe: string | null }
      | { op: 'pick'; pick: readonly string[] }
      | { op: 'remove' | 'crank' | 'start' | 'stop' | 'boost' }
    ));
function debit(bag: ContainerSnapshot, s: Stack) {
  let left = s.count;
  const slots = bag.slots.map((item, i) => {
    if (
      !item ||
      item.itemKind !== s.kind ||
      isSingleCopy(item) ||
      item.lit !== undefined ||
      item.durability !== undefined ||
      bag.restrictions?.[i]?.readOnly
    )
      return item;
    const n = Math.min(item.quantity, left);
    left -= n;
    return n === item.quantity ? null : { ...item, quantity: item.quantity - n };
  });
  return left ? null : { ...bag, slots };
}
/** Work begun on something that can no longer be made is lost; its goods are still in the machine. */
function settleJob(m: Machine, spec: MachineSpec | undefined) {
  if (spec?.engine.type === 'belt') {
    if (!m.input.length) m.progress = 0;
  } else if (!spec || m.making === null || jobOf(m, spec)?.id !== m.making) {
    m.progress = 0;
    m.making = null;
  }
}
/** Commit both returned snapshots under a single authority transaction. */
export function command(w: Works, revision: number, site: Site, bag: ContainerSnapshot, c: Command) {
  const fail = (error: string) => ({ ok: false as const, error });
  if (revision !== w.revision) return fail('stale');
  if (site.actor !== w.owner) return fail('access');
  const machines = w.machines.map(copy);
  let inventory = bag;
  const made: Made[] = [];
  let pay: Stack[] = [],
    refund: Stack[] = [];
  if (c.op === 'place') {
    const result = preview(w, site, c.plan);
    if (result.error) return fail(result.error);
    pay = result.cost;
    const { span, engine } = site.machines.machines.get(result.plan.kind)!;
    machines.push(emptyMachine({ ...result.plan, id: revision + 1, by: site.character ?? 0 }, span !== undefined && engine.type === 'belt'));
  } else {
    const m = machines.find((x) => x.id === c.id);
    if (!m || !site.loaded(m.spaceId) || !withinReach(site, m) || site.claim(m)?.owner !== w.owner)
      return fail('access');
    const spec = site.machines.machines.get(m.kind);
    // What is in a machine can always be taken out, even when the ground or the content below it changed.
    if (c.op !== 'remove' && c.op !== 'withdraw' && siteError(w.owner, m, site)) return fail('invalid');
    switch (c.op) {
      case 'remove':
        if (!spec) return fail('invalid');
        // What only goes through pipes runs into the ground.
        refund = [...priceOf(m, site.machines), ...[...m.input, ...m.output, ...m.fuel].filter(({ kind }) => !site.machines.liquid(kind))];
        machines.splice(machines.indexOf(m), 1);
        break;
      case 'start':
      case 'stop':
        m.enabled = c.op === 'start';
        m.state = m.enabled ? 'idle' : 'off';
        m.power = 0;
        break;
      case 'crank': {
        // Work by hand counts for whoever does it.
        const by = site.character ?? m.by ?? 0;
        if (!byHand(spec) && spec?.engine.type !== 'hand_crank' || !m.enabled
          || !stroke(m, spec!, w.tick, site.machines, ranksFor(w, { by }), (process) => made.push({ by, process, units: 1 }))) return fail('idle');
        break;
      }
      case 'boost':
        if (!ranksFor(w, { by: site.character ?? 0 }).engineer) return fail('engineer_untrained');
        if (!site.boostReady) return fail('engineer_used_today');
        if (spec?.engine.type !== 'process' || byHand(spec) || !m.enabled) return fail('invalid');
        m.boostUntil = w.tick + ENGINEER_BOOST_TICKS;
        break;
      case 'choose':
        if (c.recipe !== null && !spec?.processes.some(({ id }) => id === c.recipe)) return fail('invalid');
        m.recipe = c.recipe;
        settleJob(m, spec);
        break;
      case 'pick':
        if (spec?.engine.type !== 'belt' || !spec.engine.sorts || c.pick.length > PICKS || !c.pick.every((told) => (told.startsWith('tag:') ? told.length > 4 : site.machines.carries(told)))) return fail('invalid');
        if (c.pick.length > 0) m.pick = [...new Set(c.pick)]; else delete m.pick;
        break;
      case 'deposit': {
        const s = c.stack;
        if (!Number.isSafeInteger(s.count) || s.count <= 0) return fail('quantity');
        if (site.machines.liquid(s.kind)) return fail('needs_pipe');
        const room = s.medium === undefined && s.filled === undefined ? roomFor(m, s.kind, site.machines, c.store) : null;
        if (!room || room.count < s.count) return fail('rejected');
        pay = [s];
        putIn(m, room.store, { kind: s.kind, count: s.count }, s.count);
        break;
      }
      case 'withdraw': {
        const s = c.stack;
        if (!Number.isSafeInteger(s.count) || s.count <= 0) return fail('quantity');
        const held = (x: Stack) => x.kind === s.kind && x.medium === undefined && x.filled === undefined;
        if (site.machines.liquid(s.kind)) return fail('needs_pipe');
        const store = c.store ?? (['output', 'input', 'fuel'] as const).find((role) => m[role].some(held));
        if (!store || !takeOut(m, store, held, s.count)) return fail('missing');
        refund = [{ kind: s.kind, count: s.count }];
        if (store === 'input') settleJob(m, spec);
        break;
      }
      default:
        return fail('invalid');
    }
  }
  for (const s of pay) {
    const next = debit(inventory, s);
    if (!next) return fail('materials');
    inventory = next;
  }
  for (const s of refund) {
    const r = insertItemStack(inventory, { itemKind: s.kind, quantity: s.count });
    if (!r.ok) return fail(r.code);
    inventory = r.container;
  }
  return { ok: true as const, inventory, made, works: { ...w, machines, revision: revision + 1 } };
}
/** One step, as a watched workshop takes them. */
export function step(w: Works, site: Site): Works {
  return run(w, site, 1).works;
}
export interface RailBin {
  port: StockPort;
  owner: string;
  capacity: number;
  stacks: Stack[];
  revision: number;
  receipts: string[];
}
/** Whether it loads freight cars. */
export function loads(m: Machine, catalogue: MachineCatalogue) {
  const engine = catalogue.machines.get(m.kind)?.engine;
  return engine?.type === 'store' && engine.freight === 'load';
}
/** IDs are unique per persistent rail bin. Retry returns the current pair unchanged. */
export function handoff(
  w: Works,
  bin: RailBin,
  site: Site,
  revision: number,
  binRevision: number,
  id: number,
  transferId: string,
  stack: Stack,
) {
  if (!transferId || bin.owner !== w.owner || site.actor !== w.owner) return null;
  if (bin.receipts.includes(transferId)) return { works: w, bin, duplicate: true };
  const m = w.machines.find((x) => x.id === id);
  if (
    !m ||
    revision !== w.revision ||
    binRevision !== bin.revision ||
    !loads(m, site.machines) ||
    !m.enabled ||
    siteError(w.owner, m, site) ||
    key(offset(m, m.direction)) !== key(bin.port) ||
    rotate(m.direction, 2) !== bin.port.direction ||
    site.claim(bin.port)?.owner !== w.owner
  )
    return null;
  const { kind, count } = stack;
  if (!Number.isSafeInteger(count) || count <= 0 || total(bin.stacks) + count > bin.capacity) return null;
  const next = copy(m),
    item = next.input.find((s) => s.kind === kind);
  if (!item || item.count < count) return null;
  take(next.input, item, count);
  const stacks = bin.stacks.map((s) => ({ ...s }));
  add(stacks, kind, count);
  return {
    duplicate: false,
    works: { ...w, revision: revision + 1, machines: w.machines.map((x) => (x === m ? next : x)) },
    bin: { ...bin, revision: binRevision + 1, stacks, receipts: [...bin.receipts, transferId] },
  };
}
/** A machine as it is drawn. */
export function visual(m: Machine, catalogue: MachineCatalogue) {
  const full = fullProgress(m, catalogue);
  return {
    ...m,
    visualKey: m.kind,
    progressFraction: full > 0 ? Math.min(1, m.progress / full) : 0,
    item: catalogue.machines.get(m.kind)?.engine.type === 'belt' && !m.places ? (m.input[0]?.kind ?? null) : null,
  };
}
