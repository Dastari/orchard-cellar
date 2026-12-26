/**
 * A small timber jetty on the open north coast of the main island (wiki: Decisions/Ship-D2, Roadmap/Sailing), so that whoever comes home in a sloop gets
 * off there. It goes out from the beach south of the berth of the freight sloop, far enough that
 * the largest hull still turns there. Offline: reads and writes files.
 *   npx tsx scripts/main-island/north-jetty.ts <directory with live-state.json> --rows rows.json [--walkers-later]
 * Writes candidate-map.json, candidate-delta.json and way-back-map.json beside it; `publish.ts --change north-jetty` runs this against a world.
 * It needs nothing that the world does not know already.
 */
import { pathToFileURL } from 'node:url';
import type { MapDocumentV3 } from '../../packages/sim/src/index.js';
import { resolvedMapBiomeAt } from '../../packages/sim/src/map-document-v3.js';
import { makeMapChange } from '../map-change-make.js';
import { layJetty, type Jetty } from '../willowharbour-village/jetty.js';
import { MAIN_PLACE } from './ground.js';

export const NORTH_JETTY: Jetty = { name: 'main-island-north-jetty', left: 443, wet: 447, right: 450, top: 295, bottom: 297, beam: true, lamp: [450, 296], posts: [[446, 295], [449, 297]] };
/** The beach below the planks, the tiles where they leave it, and one tile of water that would lie alone between them and the sand. */
const BEACH = ['443,295', '443,296', '443,297', '444,297'], EDGE = ['445,297', '446,297'], CORNER = '446,298', SAND = { elevation: 0, surface: 'sand', biome: 'beach' } as const;
export function buildNorthJetty(map: MapDocumentV3): MapDocumentV3 {
  const { left, right, top, bottom, name } = NORTH_JETTY; if (map.objects.some(({ id }) => id.startsWith(name))) throw new Error('the jetty is there already');
  for (let y = top; y <= bottom; y += 1) for (let x = left; x <= right; x += 1) if (resolvedMapBiomeAt(map, x, y) !== (BEACH.includes(`${x},${y}`) ? 'beach' : 'water') || map.objects.some(({ tileX, tileY }) => tileX === x && tileY === y)) throw new Error(`the north coast is not as it was drawn at ${x},${y}`);
  return layJetty({ ...map, cells: { ...map.cells, ...Object.fromEntries([...BEACH, ...EDGE, CORNER].map(tile => [tile, SAND])) } }, NORTH_JETTY);
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) makeMapChange(process.argv.slice(2), {
  island: MAIN_PLACE, survey: { minX: 425, minY: 280, maxX: 462, maxY: 310 }, reaches: [[441, 295], [443, 296], [448, 295], [450, 295]], change: buildNorthJetty, says: () => 'a small jetty on the north coast of the main island' });
