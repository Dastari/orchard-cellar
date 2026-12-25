import { readFileSync } from 'node:fs';
import { bootstrapContentRows } from './content/bootstrap-registry.js';
import { buildContentRegistry, type ContentRegistry } from './content/registry.js';
import type { HearthInterior } from './hearth-interiors.js';
import { activeHearthInteriors } from './hearth-interiors.js';

/**
 * The thirteen houses of the village as they were first written, as lists of tiles. The village itself is moving to floor plans, but
 * older content still has such lists, so what reads, draws and blocks them keeps its tests here. Everything else is the content of today.
 */
const LISTS = new Map((JSON.parse(readFileSync(new URL('./listed-houses.fixture.json', import.meta.url), 'utf8')) as readonly { readonly id: string }[]).map(row => [row.id, row]));
export function listedHouseRows() {
  return bootstrapContentRows().map(row => {
    const list = LISTS.get(row.id);
    if (list === undefined) return row;
    const { roomPlan: _plan, ...space } = JSON.parse(String(row.json)) as { readonly roomPlan?: unknown };
    return { ...row, json: JSON.stringify({ ...space, ...list }) };
  });
}
function build(): { readonly registry: ContentRegistry; readonly interiors: readonly HearthInterior[] } {
  const { registry, report } = buildContentRegistry(listedHouseRows());
  if (!report.valid) throw new Error(JSON.stringify(report.errors));
  return { registry, interiors: activeHearthInteriors(registry) };
}
let built: ReturnType<typeof build> | undefined;
export const listedHouses = () => built ??= build();
