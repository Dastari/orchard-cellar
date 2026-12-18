import { insertItemStack, type ContainerSnapshot } from '../item-containers.js';
import { advance, processUnit } from './step.js';
export {
  type Works,
  type Site,
  type Machine,
  type Stack,
  type Plan,
  type StockPort,
  type Direction,
  type Tile,
  type Part,
  createWorks,
  parts,
  directions,
  preview,
  footprint,
  rotate,
  offset,
  key,
  cost,
  total,
  accepts,
} from './model.js';
import {
  type Works,
  type Site,
  type Machine,
  type Stack,
  type Plan,
  type StockPort,
  preview,
  siteError,
  cost,
  accepts,
  add,
  take,
  total,
  key,
  offset,
  rotate,
} from './model.js';
export type Command =
  | { op: 'place'; plan: Plan }
  | ({ id: number } & (
      { op: 'deposit' | 'withdraw'; stack: Stack } | { op: 'remove' | 'crank' | 'start' | 'stop' }
    ));
function debit(bag: ContainerSnapshot, s: Stack) {
  let left = s.count;
  const slots = bag.slots.map((item, i) => {
    if (
      !item ||
      item.itemKind !== s.kind ||
      item.gear ||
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
function copy(m: Machine): Machine {
  return { ...m, input: m.input.map((s) => ({ ...s })), output: m.output.map((s) => ({ ...s })) };
}
/** Commit both returned snapshots under a single authority transaction. */
export function command(w: Works, revision: number, site: Site, bag: ContainerSnapshot, c: Command) {
  const fail = (error: string) => ({ ok: false as const, error });
  if (revision !== w.revision) return fail('stale');
  if (site.actor !== w.owner) return fail('access');
  const machines = w.machines.map(copy);
  let inventory = bag;
  let pay: Stack[] = [],
    refund: Stack[] = [];
  if (c.op === 'place') {
    const result = preview(w, site, c.plan);
    if (result.error) return fail(result.error);
    pay = result.cost;
    machines.push({
      ...result.plan,
      id: revision + 1,
      input: [],
      output: [],
      progress: 0,
      steam: 0,
      cursor: 0,
      enabled: true,
      power: 0,
      status: 'idle',
    });
  } else {
    const m = machines.find((x) => x.id === c.id);
    if (!m || !site.loaded(m.spaceId) || !site.reachable(m) || site.claim(m)?.owner !== w.owner)
      return fail('access');
    if (c.op !== 'remove' && siteError(w.owner, m, site)) return fail('invalid');
    switch (c.op) {
      case 'remove':
        refund = [...cost(m.kind), ...m.input, ...m.output];
        machines.splice(machines.indexOf(m), 1);
        break;
      case 'start':
      case 'stop':
        m.enabled = c.op === 'start';
        m.status = m.enabled ? 'idle' : 'stopped';
        m.power = 0;
        break;
      case 'crank':
        if (m.kind !== 'hand_mill' || !m.enabled || !processUnit(m, 1)) return fail('idle');
        break;
      case 'deposit':
      case 'withdraw': {
        const s = c.stack;
        if (!Number.isSafeInteger(s.count) || s.count <= 0) return fail('quantity');
        if (c.op === 'deposit') {
          if (!accepts(m, s)) return fail('rejected');
          pay = [s];
          add(m.input, s.kind, s.count);
        } else {
          const items = m.output.some((x) => x.kind === s.kind) ? m.output : m.input;
          const item = items.find((x) => x.kind === s.kind);
          if (!item || item.count < s.count) return fail('missing');
          take(items, item, s.count);
          refund = [s];
          if (items === m.input && !items.length) m.progress = 0;
        }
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
  return { ok: true as const, inventory, works: { ...w, machines, revision: revision + 1 } };
}
export function step(w: Works, site: Site): Works {
  const machines = w.machines.map(copy);
  advance(w.owner, machines, site);
  return { ...w, machines, revision: w.revision + 1 };
}
export interface RailBin {
  port: StockPort;
  owner: string;
  capacity: number;
  stacks: Stack[];
  revision: number;
  receipts: string[];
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
    m.kind !== 'loader' ||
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
export { visual, duration } from './step.js';
