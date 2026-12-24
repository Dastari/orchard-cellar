import '../src/shell/shell.css';
import { bootstrapContentDefinitions, generateSurvivalProceduralDecorations, contentDefinitionRowsHash, contentDefinitionTransportValue, definitionSlug, mapDocumentV3Hash, normalizeMapDocumentV3, parseMapDocumentV3, parseMapRegions } from '@orchard/sim';
import type { StudioConnectionView, StudioLiveAdapter } from '../src/shell/studio-connection.js';
import { StudioFrameApp } from '../src/tools/paint/index.js';
import { StudioShellController } from '../src/shell/index.js';
import { paintedSquares } from '../src/world-chunks/painted-parts.js';
import { isWoodPicture } from '@orchard/engine/wood-pictures';
import type { TerrainPicture } from '@orchard/sim/terrain-pictures';

/** Development only: the whole frame on a map from a file and the content of this checkout. No world and no sign-in; its adapter cannot publish. */
if (!import.meta.env.DEV) throw new Error('map_trial_is_for_development');
const query = new URLSearchParams(location.search), scale = Number(query.get('scale')), canvas = document.querySelector<HTMLCanvasElement>('#studio')!;
const read = async (name: string): Promise<string> => { const answer = await fetch(name); if (!answer.ok) throw new Error(`no ${name}`); return answer.text(); };
const plain = parseMapDocumentV3(await read('/trial-map.json'));
const map = query.has('regions') ? normalizeMapDocumentV3({ ...plain, regions: parseMapRegions(JSON.parse(await read('/trial-regions.json')), plain.width, plain.height) }) : plain;
const rows = bootstrapContentDefinitions().map(entry => ({ id: entry.id, kind: entry.kind, slug: definitionSlug(entry.id) ?? undefined, json: contentDefinitionTransportValue(entry) }));
/** Trees, animals and people are rows of a world, not of the map. */
const standing = JSON.parse(await read('/trial-rows.json')) as { resources: { id: string }[]; npcs: { id: string }[] }, withId = <Row extends { id: string }>(row: Row) => ({ ...row, id: BigInt(row.id) });
/** What players see painted: the pictures of a folder that `scripts/ground-pictures/paint.ts` wrote for this map, or with ?painted all of it. */
const pictures = JSON.parse(await read('/trial-pictures.json')) as TerrainPicture[], whole = Array.from({ length: Math.ceil(map.width / 16) * Math.ceil(map.height / 16) }, (_, i) => ({ squareX: i % Math.ceil(map.width / 16), squareY: Math.floor(i / Math.ceil(map.width / 16)) }));
const painted = paintedSquares(query.has('painted') ? whole.flatMap(place => ['ground', 'wall', 'sea'].map(painter => ({ ...place, painter }))) : pictures);
const terrainPicture = async (hash: string): Promise<Uint8Array> => { const answer = await fetch(`/trial-pictures/${hash}.png`); if (!answer.ok) throw new Error(`no ${hash}`); return new Uint8Array(await answer.arrayBuffer()); };
const view = {
  connected: true, synchronizing: false, identity: 'trial', role: 'owner', contentRevision: 1n, contentHead: { packId: 'trial', revision: 1n, contentHash: contentDefinitionRowsHash(rows), definitionCount: rows.length }, contentDefinitions: rows,
  mapRevision: map.revision, mapDocument: { mapId: 'live-island', revision: map.revision, contentHash: mapDocumentV3Hash(map), documentJson: JSON.stringify(map), painted, forest: pictures.filter(isWoodPicture), plants: generateSurvivalProceduralDecorations() }, publishingMap: false, worldMutating: false, error: null,
  rows: { placeables: [], chests: [], combatTargets: [], resources: standing.resources.map(withId), surfaces: [], npcs: standing.npcs.map(withId), homesteads: [], players: [] },
} as unknown as StudioConnectionView;
const refuse = (): Promise<void> => Promise.reject(new Error('trial_page_cannot_publish'));
let frame: StudioFrameApp | null = null;
const controller = new StudioShellController(async (_environment, changed) => ({ view: () => view, connect: changed, disconnect: () => undefined, terrainPicture, publishContentChangeSet: refuse, restoreContentRevision: refuse }) as StudioLiveAdapter, undefined, () => frame?.render());
frame = new StudioFrameApp(canvas, controller, path => frame!.wake(path), scale === 1 || scale === 2 || scale === 3 ? scale : undefined); frame.wake('/build/map');
controller.chooseEnvironment('local'); void controller.connectExplicit();
Object.assign(window, { mapTrial: { frame, controller } });
