/**
 * The quay arm in the north of Willowharbour was made of bridge pieces that lead nowhere: it becomes a timber jetty like its neighbours, planks with
 * their edge, piles in front, a lamp and posts for boats. Offline: reads and writes files, talks to no server.
 *   npx tsx scripts/willowharbour-village/jetty.ts <directory with live-state.json> --rows rows.json [--walkers-later]
 * Writes candidate-map.json, candidate-delta.json and way-back-map.json beside it; `publish.ts --change willow-jetty` runs this against a world.
 * It needs nothing that the world does not know already. Refuses when the arm is not as it was, and for every reason of scripts/map-change-make.ts.
 */
import { pathToFileURL } from 'node:url';
import { HEARTH_ISLANDS, type MapDocumentV3, type MapObjectInstance } from '../../packages/sim/src/index.js';
import { makeMapChange } from '../map-change-make.js';
import { OLD, RIVER_EAST } from './bridges.js';

const JETTY = { left: 212, right: 219, top: 399, bottom: 402 }, OLD_LAMP = 'village-prop-village-lamp-quay-218-403', PLANKS = { surface: 'stone', biome: 'paving', parts: [{ slot: 'surface', family: 'village_deck' }] } as const;
/** The lamp and the two mooring posts, by the names of the pieces on the map. */
const ON_IT: readonly (readonly [string, number, number])[] = [['village-willow-quay-lamp', 219, 401], ['village-willow-dolphin', 215, 402], ['village-willow-dolphin', 215, 399]];

export function buildJetty(map: MapDocumentV3): { readonly document: MapDocumentV3; readonly taken: number } {
  const { left, right, top, bottom } = JETTY, { maxX, minY, maxY } = HEARTH_ISLANDS.willowharbour, cells = { ...map.cells }, added: MapObjectInstance[] = [];
  const gone = new Set(map.objects.filter(({ prefabId, tileX, tileY }) => OLD.test(prefabId) && tileX >= RIVER_EAST && tileX <= maxX && tileY >= minY && tileY <= maxY).map(({ id }) => id));
  if (!gone.has('hearth-scenery-212-401') || !map.objects.some(({ id }) => id === OLD_LAMP)) throw new Error('the quay arm is not as it was drawn'); gone.add(OLD_LAMP);
  const revisions = new Map(map.prefabs.map(({ id, revision }) => [id, revision])), put = (id: string, prefabId: string, tileX: number, tileY: number, layer: 'ground' | 'objects' = 'ground') => {
    const prefabRevision = revisions.get(prefabId); if (prefabRevision === undefined) throw new Error(`the map does not know ${prefabId}`); added.push({ elevation: 0, quarterTurns: 0, flipX: false, enabled: true, id, prefabId, prefabRevision, tileX, tileY, layer }); };
  const cap = (x: number, y: number, piece: number) => put(`village-jetty-cap-${x}-${y}`, `village-tile-quay-cap-timber-${piece}`, x, y);
  for (let x = left; x <= right; x += 1) {
    for (let y = top + 1; y < bottom; y += 1) cells[`${x},${y}`] = PLANKS;
    cap(x, top, x === right ? 3 : 1); cap(x, bottom, x === right ? 6 : 4); put(`village-jetty-front-${x}-${bottom + 1}`, `village-tile-quay-front-timber${x === left ? '-l' : x === right ? '-r' : ''}`, x, bottom + 1);
  }
  for (let y = top + 1; y < bottom; y += 1) cap(right, y, 2);
  for (const [prefabId, x, y] of ON_IT) put(`village-jetty-${prefabId.replace(/^village-willow-/u, '')}-${x}-${y}`, prefabId, x, y, 'objects');
  const objects = [...map.objects.filter(({ id }) => !gone.has(id)), ...added], used = new Set(objects.map(({ prefabId }) => prefabId));
  return { document: { ...map, cells, objects, prefabs: map.prefabs.filter(({ id }) => used.has(id) || !OLD.test(id)) }, taken: gone.size };
}

export function main(words: readonly string[]): void {
  let taken = 0;
  makeMapChange(words, { island: HEARTH_ISLANDS.willowharbour, survey: { minX: 195, minY: 385, maxX: 230, maxY: 415 }, reaches: [[213, 400], [218, 400], [217, 402]],
    change: map => { const made = buildJetty(map); taken = made.taken; return made.document; }, says: () => `the timber jetty in the north, ${taken} old pieces are taken away` });
}
if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) main(process.argv.slice(2));
