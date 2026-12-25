import type { FrameContentDefinition, ShipCargo } from '@orchard/sim';
import { isCartHold } from '@orchard/sim/ship-cargo';

/** Keep the definition stable while stacks change so filtering, focus and drag gestures survive updates. */
export function shipInventoryFrame() {
  let previous: { source: FrameContentDefinition; id: bigint; capacity: number; frame: FrameContentDefinition } | undefined;
  return (source: FrameContentDefinition, hold: ShipCargo): FrameContentDefinition => {
    if (previous?.source === source && previous.id === hold.id && previous.capacity === hold.capacity) return previous.frame;
    // A larger hold is wider where the screen has room for it.
    const columns = hold.capacity > 16 ? 6 : 4;
    const cart = isCartHold(hold), frame: FrameContentDefinition = {
      ...source,
      title: cart ? 'Cart' : 'Ship inventory',
      panes: [...source.panes, {
        id: 'cargo', kind: 'slots', label: cart ? 'Load' : 'Cargo hold', columns, rows: Math.min(4, Math.ceil(hold.capacity / columns)),
        bind: { entitySlots: Array.from({ length: hold.capacity }, (_, i) => i) },
      }],
    };
    previous = { source, id: hold.id, capacity: hold.capacity, frame };
    return frame;
  };
}
