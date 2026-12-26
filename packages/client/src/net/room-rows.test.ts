import { expect, it } from 'vitest';
import type { EventContext } from '@orchard/world-bindings';
import { pairedRows } from './room-rows.js';

type Row = { id: bigint; spaceId: number };
type Change = (ctx: EventContext, row: Row) => void;
type Update = (ctx: EventContext, old: Row, row: Row) => void;
const event = {} as EventContext;
function source() {
  const cache = new Map<bigint, Row>();
  let insert: Change, remove: Change, update: Update;
  return {
    cache, iter: () => cache.values(),
    onInsert(fn: Change) { insert = fn; },
    onUpdate(fn: Update) { update = fn; },
    onDelete(fn: Change) { remove = fn; },
    add(row: Row) { insert(event, row); },
    drop(row: Row) { remove(event, row); },
    move(old: Row, row: Row) { update(event, old, row); },
  };
}

it.each(['delete', 'insert'])('keeps one player and animation on both crossings with %s first', order => {
  const open = source(), room = source(), rows = pairedRows(open, room);
  const outside = { id: 1n, spaceId: 0 }, inside = { id: 1n, spaceId: 64000 };
  const changes: string[] = [];
  let player: Row | undefined;
  rows.onInsert((_, row) => { changes.push('start'); player = row; });
  rows.onUpdate((_, old, row) => { expect(old).toBe(player); changes.push('move'); player = row; });
  rows.onDelete(() => { changes.push('stop'); player = undefined; });
  open.cache.set(outside.id, outside);
  open.add(outside);
  function cross(from: ReturnType<typeof source>, to: ReturnType<typeof source>, old: Row, next: Row) {
    from.cache.delete(old.id);
    to.cache.set(next.id, next);
    const callbacks = [() => from.drop(old), () => to.add(next)];
    for (const callback of order === 'delete' ? callbacks : callbacks.reverse()) {
      callback();
      expect(player).toBeDefined();
      expect([...rows.iter()]).toEqual([next]);
    }
    expect(player).toBe(next);
  }
  cross(open, room, outside, inside);
  const moved = { ...inside };
  room.cache.set(moved.id, moved);
  room.move(inside, moved);
  cross(room, open, moved, outside);
  expect(changes).toEqual(['start', 'move', 'move', 'move']);
  open.cache.clear();
  open.drop(outside);
  expect(player).toBeUndefined();
  expect(changes.at(-1)).toBe('stop');
});
