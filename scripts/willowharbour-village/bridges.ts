/**
 * The bridges of Willowharbour (wiki: Art/Art Bible/Bridges): stone where a paved road crosses the river, oak where the road is earth, each from bank
 * to bank, with lanterns. The quay arm in the north that is made of bridge pieces is not touched here: jetty.ts.
 * Offline: reads and writes files, talks to no server.
 *   npx tsx scripts/willowharbour-village/bridges.ts <directory with live-state.json> --rows rows.json [--walkers-later]
 * Writes candidate-map.json, candidate-delta.json and way-back-map.json (the map as it was, for an undo) beside it.
 * `publish.ts --change willow-bridges` runs this against a world. The world needs the content that knows the lanterns, and the client the pictures.
 * Refuses when the old bridges are not as they were, when something stands in the way, when the freight cart would stop, and for every reason of
 * scripts/map-change-make.ts.
 */
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { bridgePieces, type BridgePlan } from '@orchard/sim/bridge-set';
import { layBridge, withBridge } from '@orchard/sim/bridge-brush';
import { HEARTH_ISLANDS, type MapDocumentV3, type MapObjectInstance } from '../../packages/sim/src/index.js';
import { makeMapChange } from '../map-change-make.js';
import { cartRoadFaults } from './cart-road.js';

type Tile = readonly [x: number, y: number];
type Cell = MapDocumentV3['cells'][string];
interface Crossing extends BridgePlan { readonly name: string; /** The road on the left and on the right bank. */ readonly roads: readonly [string, string]; /** The first and the last tile of the old bridge. */ readonly old: readonly [number, number]; readonly ruts?: true }
const across = { along: false, width: 2, place: 'village' } as const;
export const CROSSINGS: readonly Crossing[] = [
  { ...across, name: 'the brick road', kind: 'stone', deck: 'brick', tileX: 137, tileY: 379, span: 7, roads: ['village_brick', 'village_brick'], old: [134, 146] },
  { ...across, name: 'the cobbled road', kind: 'stone', deck: 'setts', tileX: 133, tileY: 405, span: 9, roads: ['village_brick', 'village_setts'], old: [131, 143] },
  { ...across, name: 'the road to the field', kind: 'oak', deck: 'oak', tileX: 124, tileY: 430, span: 7, roads: ['village_yard', 'village_yard'], old: [121, 134], ruts: true },
  { ...across, name: 'the road to the greenhouse', kind: 'oak', deck: 'oak', tileX: 129, tileY: 456, span: 9, roads: ['village_yard', 'village_yard'], old: [127, 139] },
];
/** The pieces of the old bridges, and how far east the river goes: beyond it they make the quay arm (jetty.ts). */
export const OLD = /^(?:manual-)?hearth-prop-cf-hearth-bridge-/u, RIVER_EAST = 200; const RUTS = 'village-tile-ruts-mask-10', FRONT_ROWS = 2;
const key = (x: number, y: number): string => `${x},${y}`, river: Cell = { surface: 'water', biome: 'freshwater' };
const road = (family: string): Cell => ({ surface: family === 'village_yard' ? 'dirt' : 'stone', biome: 'paving', parts: [{ slot: 'surface', family }] });
const upright = { elevation: 0, quarterTurns: 0, flipX: false, enabled: true } as const;

interface Art { readonly assetId: number; readonly name: string }
export interface Bridged { readonly document: MapDocumentV3; readonly laid: number; readonly taken: number; readonly moved: number }
export function buildBridges(map: MapDocumentV3, art: readonly Art[], revision: string): Bridged {
  const ids = new Map(art.map(({ assetId, name }) => [name, assetId])), pictures = (name: string) => { const assetId = ids.get(name); if (assetId === undefined) throw new Error(`there is no picture ${name}`); return { assetId, revision }; };
  const { minX, minY, maxY } = HEARTH_ISLANDS.willowharbour, here = ({ tileX, tileY }: { readonly tileX: number; readonly tileY: number }) => tileX >= minX && tileX < RIVER_EAST && tileY >= minY && tileY <= maxY;
  const old = map.objects.filter(object => OLD.test(object.prefabId) && here(object)), gone = new Set(old.map(({ id }) => id)), cells: Record<string, Cell> = { ...map.cells };
  if (old.length === 0) throw new Error('the old bridges are gone already');
  const revisions = new Map(map.prefabs.map(prefab => [prefab.id, prefab.revision])), put = (id: string, prefabId: string, tileX: number, tileY: number, layer: 'ground' | 'objects'): MapObjectInstance => {
    const prefabRevision = revisions.get(prefabId); if (prefabRevision === undefined) throw new Error(`the map does not know ${prefabId}`); return { ...upright, id, prefabId, prefabRevision, tileX, tileY, layer }; };

  // The way of an old bridge goes back to what lies under it: river between the banks, road before them.
  const added: MapObjectInstance[] = [];
  for (const { tileX, tileY, span, width, roads, old: [from, to], ruts, name } of CROSSINGS) for (let y = tileY; y < tileY + width; y += 1) for (let x = from; x <= to; x += 1) {
    if (cells[key(x, y)]?.biome !== 'paving' || !old.some(object => object.tileX === x && Math.abs(object.tileY - y) <= 2)) throw new Error(`the bridge of ${name} is not as it was drawn at ${x},${y}`);
    const left = x < tileX, bank = left || x >= tileX + span; cells[key(x, y)] = bank ? road(roads[left ? 0 : 1]) : river;
    if (ruts && bank && x !== tileX - 1 && x !== tileX + span) added.push(put(`village-ground-f-ruts-${x}-${y}`, RUTS, x, y, 'ground'));
  }
  let document: MapDocumentV3 = { ...map, cells, objects: [...map.objects.filter(({ id }) => !gone.has(id)), ...added] }, laid = 0;
  for (const [index, crossing] of CROSSINGS.entries()) {
    const done = layBridge(document, crossing, pictures, `willow-${index + 1}`); if (!done.ok) throw new Error(`${crossing.name}: ${done.why}`); laid += bridgePieces(crossing).length; document = withBridge(document, done.change);
  }
  const { objects, moved } = clearArches(document);
  // Drawings that no map object uses any more go with the last one.
  const used = new Set(objects.map(({ prefabId }) => prefabId)); return { document: { ...document, objects, prefabs: document.prefabs.filter(({ id }) => used.has(id) || !OLD.test(id)) }, laid, taken: gone.size, moved };
}
/** Reeds and lilies in front of the arches go a little further down the river, to the nearest free water of the same kind: at its bank or away from it. */
function clearArches(map: MapDocumentV3): { readonly objects: readonly MapObjectInstance[]; readonly moved: number } {
  const wet = (x: number, y: number) => map.cells[key(x, y)]?.surface === 'water', bank = (x: number, y: number) => [[1, 0], [-1, 0]].some(([dx, dy]) => !wet(x + dx!, y + dy!));
  const grown = new Set(map.prefabs.filter(({ placements }) => /^nature_cf_(?:water_|cattail|lily_pad)/u.test(placements[0]?.assetName ?? '')).map(({ id }) => id)), taken = new Set(map.objects.filter(({ prefabId }) => grown.has(prefabId)).map(({ tileX, tileY }) => key(tileX, tileY)));
  const covered = ({ tileX, tileY }: { readonly tileX: number; readonly tileY: number }) => CROSSINGS.some(plan => tileX >= plan.tileX - 1 && tileX <= plan.tileX + plan.span && tileY >= plan.tileY - 1 && tileY <= plan.tileY + plan.width + FRONT_ROWS); let moved = 0;
  return { objects: map.objects.map(object => {
    if (!grown.has(object.prefabId) || !covered(object)) return object;
    const own = bank(object.tileX, object.tileY); let best: Tile | null = null, near = Infinity;
    for (let y = object.tileY; y <= object.tileY + 8; y += 1) for (let x = object.tileX - 4; x <= object.tileX + 4; x += 1) {
      const far = Math.hypot(x - object.tileX, y - object.tileY); if (far >= near || !wet(x, y) || bank(x, y) !== own || covered({ tileX: x, tileY: y }) || taken.has(key(x, y))) continue; best = [x, y]; near = far;
    }
    if (best === null) throw new Error(`no room in the river for ${object.id}`); taken.add(key(...best)); moved += 1; return { ...object, tileX: best[0], tileY: best[1] };
  }), moved };
}

export function main(words: readonly string[]): void {
  const art = JSON.parse(readFileSync(new URL('../../packages/assets/generated/asset-registry.json', import.meta.url), 'utf8')) as { revision: string; assets: Art[] }; let made: Bridged | undefined;
  const middle = ({ tileX, tileY, span }: Crossing): Tile[] => [[tileX - 2, tileY], [tileX + (span >> 1), tileY], [tileX + (span >> 1), tileY + 1], [tileX + span + 1, tileY]];
  makeMapChange(words, { island: HEARTH_ISLANDS.willowharbour, survey: { minX: 115, minY: 370, maxX: 230, maxY: 470 }, reaches: [...CROSSINGS.flatMap(middle)],
    change: map => {
      made = buildBridges(map, art.assets, art.revision); const before = new Set(cartRoadFaults(map)), stops = cartRoadFaults(made.document).filter(line => !before.has(line)); if (stops.length > 0) throw new Error(`the freight cart would stop: ${stops.join('; ')}`); return made.document;
    },
    says: () => `the bridges of Willowharbour: ${CROSSINGS.length} bridges of ${made!.laid} pieces, ${made!.taken} old pieces are taken away, ${made!.moved} water plants make room` });
}
if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) main(process.argv.slice(2));
