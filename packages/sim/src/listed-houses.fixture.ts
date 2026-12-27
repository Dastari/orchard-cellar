import type { TownLawDefinition } from './content/town-law-definition.js';
import { bootstrapContentRows } from './content/bootstrap-registry.js';
import { buildContentRegistry, type ContentRegistry } from './content/registry.js';
import type { HearthInterior } from './hearth-interiors.js';
import { activeHearthInteriors } from './hearth-interiors.js';
import lists from './listed-houses.fixture.json' with { type: 'json' };

/**
 * The thirteen houses of the village as they were first written, as lists of tiles. The village itself is moving to floor plans, but
 * older content still has such lists, so what reads, draws and blocks them keeps its tests here. Everything else is the content of today.
 */
const LISTS = new Map<string, { readonly id: string }>(lists.map(row => [row.id, row]));
export function listedHouseRows() {
  // Without a plan a house has no rooms that could be private.
  const inARoom = ({ kind, json }: { readonly kind: string; readonly json: unknown }) => kind === 'private_area' && /"room"/u.test(typeof json === 'string' ? json : JSON.stringify(json));
  const rows = bootstrapContentRows().filter(row => !inARoom(row));
  const areas = new Set(rows.filter(row => row.kind === 'private_area').map(row => row.id));
  return rows.map(row => {
    if (row.kind === 'town_law') {
      const law = JSON.parse(String(row.json)) as TownLawDefinition;
      return { ...row, json: JSON.stringify({ ...law, standing: law.standing?.map(rule => ({ ...rule, concerns: rule.concerns.filter(id => areas.has(id)) })) }) };
    }
    const list = LISTS.get(row.id);
    if (list === undefined) return row;
    const space = JSON.parse(String(row.json)) as { roomPlan?: unknown };
    delete space.roomPlan;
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
