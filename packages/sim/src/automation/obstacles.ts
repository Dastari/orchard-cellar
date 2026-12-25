import { footObstacles, LOW_OBJECTS, objectBounds, tileObstacle, type ObjectBounds } from '../object-bounds.js';
import type { CollisionObstacle } from '../state.js';
import type { MachineCatalogue } from './catalogue.js';
import { feet, type Machine, type Plan } from './model.js';

type Placed = Pick<Plan, 'kind' | 'tileX' | 'tileY' | 'direction'>;

/** The middle of the bottom edge of the tiles a machine stands on, in world pixels. */
export function machineAnchor(p: Placed, catalogue: MachineCatalogue) {
  const cells = catalogue.machines.get(p.kind)?.at[p.direction].cells ?? [{ x: 0, y: 0 }], columns = cells.map((cell) => cell.x);
  return {
    middle: p.tileX * 16 + (Math.min(...columns) + Math.max(...columns) + 1) * 8,
    bottom: (p.tileY + Math.max(...cells.map((cell) => cell.y)) + 1) * 16,
  };
}
/** Where a machine stands on the ground. Null for what lies on it, such as belts, shafts and pipes. */
export function machineBounds(p: Placed, catalogue: MachineCatalogue): ObjectBounds | null {
  const drawing = standingDrawing(p, catalogue);
  return drawing === null ? null : objectBounds(drawing);
}
/** The drawing a machine stands with, if it has a foot area. */
function standingDrawing(p: Placed, catalogue: MachineCatalogue): string | null {
  const look = catalogue.machines.get(p.kind)?.definition.look?.asset;
  return (look !== undefined ? [look] : [`automation_${p.kind}_${p.direction}`, `automation_${p.kind}`]).find((name) => objectBounds(name) !== null) ?? null;
}
/**
 * What the machines of a workshop block, for everybody: the server and the client's prediction both add these boxes to
 * their ground. Belts, shafts, pipes, splitters and mergers are stepped over. Any other machine without an entry in the
 * object bounds blocks its whole floor, so that new content never opens a passage through a machine.
 */
export function machineObstacles(machines: readonly Pick<Machine, 'kind' | 'tileX' | 'tileY' | 'direction' | 'end'>[], catalogue: MachineCatalogue): CollisionObstacle[] {
  // What stands in two places blocks at both, and nothing in between.
  return machines.flatMap((placed) => feet(placed)).flatMap((m): readonly CollisionObstacle[] => {
    const drawing = standingDrawing(m, catalogue);
    if (drawing !== null) {
      const { middle, bottom } = machineAnchor(m, catalogue);
      return footObstacles(objectBounds(drawing)!.feet, (middle - 8) / 16, bottom / 16 - 1, LOW_OBJECTS.has(drawing));
    }
    const spec = catalogue.machines.get(m.kind);
    if (spec && ['belt', 'shaft', 'pipe'].includes(spec.engine.type) && (!spec.span || spec.span.kind === 'bridge')) return [];
    return (spec?.at[m.direction].cells ?? [{ x: 0, y: 0, water: false }]).filter(({ water }) => !water)
      .map(({ x, y }) => tileObstacle(m.tileX + x, m.tileY + y));
  });
}
