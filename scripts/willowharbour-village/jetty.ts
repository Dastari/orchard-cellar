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

const OLD_LAMP = 'village-prop-village-lamp-quay-218-403', PARTS = [{ slot: 'surface', family: 'village_deck' }] as const;
export const PLANKS = { surface: 'stone', biome: 'paving', parts: PARTS } as const;
/** Planks on a beach: the cell stays sand, so sand and no grass shows round their edge. */
export const PLANKS_ON_SAND = { elevation: 0, surface: 'sand', biome: 'beach', parts: PARTS } as const;
/** A jetty from the land on its left out to the right: planks over all its tiles, piles in front from `wet` on, where the water begins, and what stands on it.
 * `beam`: a beam closes the end on land, where no other planks go on. */
export interface Jetty { readonly name: string; readonly left: number; readonly wet: number; readonly right: number; readonly top: number; readonly bottom: number; readonly beam?: true; readonly lamp: readonly [number, number]; readonly posts: readonly (readonly [number, number])[] }
const QUAY_ARM: Jetty = { name: 'village-jetty', left: 212, wet: 212, right: 219, top: 399, bottom: 402, lamp: [219, 401], posts: [[215, 402], [215, 399]] };

export function layJetty(map: MapDocumentV3, { name, left, wet, right, top, bottom, beam, lamp, posts }: Jetty): MapDocumentV3 {
  const cells = { ...map.cells }, added: MapObjectInstance[] = [], prefabs = [...map.prefabs], put = (id: string, prefabId: string, tileX: number, tileY: number, layer: 'ground' | 'objects' = 'ground') => {
    const prefabRevision = prefabs.find(({ id }) => id === prefabId)?.revision; if (prefabRevision === undefined) throw new Error(`the map does not know ${prefabId}`); added.push({ elevation: 0, quarterTurns: 0, flipX: false, enabled: true, id: `${name}-${id}-${tileX}-${tileY}`, prefabId, prefabRevision, tileX, tileY, layer }); };
  // The edge pieces are named by their open sides: 1 north, 2 east, 4 south, 8 west. One that no quay has used yet is made after another.
  const cap = (x: number, y: number, piece: number) => {
    const id = `village-tile-quay-cap-timber-${piece}`, like = prefabs.find(({ id: known }) => known === 'village-tile-quay-cap-timber-1');
    if (like && !prefabs.some(prefab => prefab.id === id)) prefabs.push({ ...like, id, placements: like.placements.map(placement => ({ ...placement, visual: { ...placement.visual, frameIndex: piece } })) }); put('cap', id, x, y); };
  const open = (x: number) => (x === right ? 2 : 0) + (beam && x === left ? 8 : 0);
  for (let x = left; x <= right; x += 1) {
    for (let y = top; y <= bottom; y += 1) cells[`${x},${y}`] = cells[`${x},${y}`]?.biome === 'beach' ? PLANKS_ON_SAND : PLANKS;
    cap(x, top, 1 + open(x)); cap(x, bottom, 4 + open(x)); if (x >= wet) put('front', `village-tile-quay-front-timber${x === wet ? '-l' : x === right ? '-r' : ''}`, x, bottom + 1);
  }
  for (let y = top + 1; y < bottom; y += 1) { cap(right, y, 2); if (beam) cap(left, y, 8); }
  put('quay-lamp', 'village-willow-quay-lamp', ...lamp, 'objects'); for (const post of posts) put('dolphin', 'village-willow-dolphin', ...post, 'objects');
  return { ...map, cells, prefabs, objects: [...map.objects, ...added] };
}
export function buildJetty(map: MapDocumentV3): { readonly document: MapDocumentV3; readonly taken: number } {
  const { maxX, minY, maxY } = HEARTH_ISLANDS.willowharbour;
  const gone = new Set(map.objects.filter(({ prefabId, tileX, tileY }) => OLD.test(prefabId) && tileX >= RIVER_EAST && tileX <= maxX && tileY >= minY && tileY <= maxY).map(({ id }) => id));
  if (!gone.has('hearth-scenery-212-401') || !map.objects.some(({ id }) => id === OLD_LAMP)) throw new Error('the quay arm is not as it was drawn'); gone.add(OLD_LAMP);
  const document = layJetty({ ...map, objects: map.objects.filter(({ id }) => !gone.has(id)) }, QUAY_ARM), used = new Set(document.objects.map(({ prefabId }) => prefabId));
  return { document: { ...document, prefabs: document.prefabs.filter(({ id }) => used.has(id) || !OLD.test(id)) }, taken: gone.size };
}

export function main(words: readonly string[]): void {
  let taken = 0;
  makeMapChange(words, { island: HEARTH_ISLANDS.willowharbour, survey: { minX: 195, minY: 385, maxX: 230, maxY: 415 }, reaches: [[213, 400], [218, 400], [217, 402]],
    change: map => { const made = buildJetty(map); taken = made.taken; return made.document; }, says: () => `the timber jetty in the north, ${taken} old pieces are taken away` });
}
if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) main(process.argv.slice(2));
