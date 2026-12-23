import { maxStackFor } from '../item-containers.js';
import type { Port } from './track.js';
export interface Stack {
  kind: string;
  count: number;
}
export interface Stock {
  slots: number;
  stacks: Stack[];
}
export interface Transfer {
  id: string;
  train: string;
  car: number;
  port: Port;
  flow: 'load' | 'unload';
  stack: Stack;
}
/** What somebody beside a freight car can load or take out by hand. */
export const FREIGHT_GOODS: readonly string[] = ['plank', 'apple', 'must', 'pomace', 'wood', 'stone', 'coal', 'iron_ore', 'copper_ore', 'iron_bar', 'copper_bar'];
/** Places for goods in a freight car. */
export const FREIGHT_PLACES = 8;
function plain(s: Stack) {
  const max = maxStackFor(s.kind);
  return (
    Object.keys(s).length === 2 &&
    Number.isSafeInteger(s.count) &&
    s.count > 0 &&
    max !== null &&
    max > 1 &&
    s.count <= max
  );
}
// Work on copies so a full or stale destination cannot consume the source.
// The caller persists both snapshots and the receipt in one authority transaction.
export function move(source: Stock, target: Stock, s: Stack) {
  if (source === target || source.stacks === target.stacks || !plain(s)) return false;
  for (const stock of [source, target]) {
    if (!Number.isSafeInteger(stock.slots) || stock.slots < stock.stacks.length || !stock.stacks.every(plain))
      return false;
  }
  const from = source.stacks.map((x) => ({ ...x }));
  const to = target.stacks.map((x) => ({ ...x }));
  let need = s.count;
  for (const x of from)
    if (x.kind === s.kind) {
      const take = Math.min(need, x.count);
      x.count -= take;
      need -= take;
    }
  if (need) return false;
  let left = s.count;
  for (const x of to)
    if (x.kind === s.kind) {
      const add = Math.min(left, maxStackFor(s.kind)! - x.count);
      x.count += add;
      left -= add;
    }
  if (left) to.push({ kind: s.kind, count: left });
  if (to.length > target.slots) return false;
  source.stacks = from.filter((x) => x.count);
  target.stacks = to;
  return true;
}
