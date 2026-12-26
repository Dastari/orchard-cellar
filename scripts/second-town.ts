import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  bootstrapContentRows,
  buildContentRegistry,
  parseMapDocumentV3,
  serializeMapDocumentV3,
  type MapDocumentV3,
  type MapObjectInstance,
  type MapSurfaceKind,
} from '@orchard/sim';
import definitions from './fixtures/second-town.json' with { type: 'json' };
import { secondTownCandidate } from '../packages/sim/src/living/second-town.js';
import { decode } from '../packages/studio/src/tools/living-world/model.js';
import { reviewTown } from '../packages/studio/src/tools/living-world/publication.js';

export const YARROW_ARCHIVE_SHA256 =
  '07797343820a6ed1550967bdf0da2449be1c2db94ff9ebb98dff183704739f0d';

// Bounded footprint for all Yarrow Fold terrain, prop, and suppression edits.
export const YARROW_EDIT_BOUNDS = {
  minX: 428,
  maxX: 513,
  minY: 348,
  maxY: 377,
} as const;

// Surgical suppressions for Yarrow Fold buildings, door stoops, main lane, and east trailhead.
// Keeps surrounding mature oak, spruce, birch, pear, and apple woodland intact.
export const YARROW_GENERATED_SUPPRESSIONS = [
  // Barn foundation & roof-clipping trees (297486/298316 required by BUG-108)
  'resource-295819',
  'resource-296654',
  'resource-297486',
  'resource-298316',
  // General store doorway, facade-clipping birch, and doorstep iron boulder (300827 required by BUG-108)
  'resource-300827',
  'resource-300830',
  'resource-2000000036',
  // Main connecting lane, store forecourt, and east Delve trailhead clearance
  'resource-301654',
  'resource-301656',
  'resource-303325',
  'resource-304164',
  // Stumps, stoop mushroom, grass poking through cobble stoops, and under-roof flowers
  'decoration-20000000360',
  'decoration-20000000361',
  'decoration-20000000362',
  'decoration-2004826304',
  'decoration-2004826336',
  'decoration-2004826563',
] as const;

type Tile = readonly [tileX: number, tileY: number];

interface YarrowPropPlacement {
  readonly id: string;
  readonly prefabId: string;
  readonly tileX: number;
  readonly tileY: number;
  readonly layer?: 'ground' | 'objects';
}

function rect(x0: number, y0: number, x1: number, y1: number): Tile[] {
  const tiles: Tile[] = [];
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) tiles.push([x, y]);
  }
  return tiles;
}

// Warm packed-dirt village lanes, door aprons, and natural trails curving cleanly around mature trees and water.
const YARROW_DIRT_TILES: readonly Tile[] = [
  // Packhouse doorway threshold & loading apron (east of the winding brook)
  ...rect(459, 361, 461, 361),
  ...rect(458, 362, 463, 363),
  ...rect(460, 364, 465, 364),
  // South spur to trail junction (464, 365) (leaves loose stone at 463,365 on grass verge)
  [464, 365],
  [465, 365],
  // Main village lane linking Packhouse, central green, and Trail Stores
  ...rect(464, 363, 478, 364),
  // Central village green apron north of the lane
  ...rect(466, 361, 471, 362),
  // Trail Stores doorway threshold & forecourt
  ...rect(473, 361, 475, 361),
  ...rect(472, 362, 479, 364),
  // East Delve trailhead across the grassy neck (through 485,365), skirting birch 304175 (494,365) & spruce 308352 (511,370)
  ...rect(479, 364, 489, 365),
  ...rect(490, 365, 492, 366),
  ...rect(493, 366, 501, 367),
  ...rect(502, 367, 508, 368),
  ...rect(508, 368, 510, 369),
  ...rect(509, 370, 510, 372),
  ...rect(510, 372, 512, 373),
  ...rect(511, 374, 512, 375),
  // North-west trail spur linking the village green toward Orchard / Lake (429,351), skirting oaks & birches
  ...rect(467, 355, 468, 360),
  ...rect(465, 353, 468, 354),
  ...rect(452, 352, 464, 353),
  ...rect(443, 352, 451, 352),
  ...rect(441, 351, 444, 351),
  ...rect(431, 350, 442, 350),
  [429, 351],
  [430, 350],
  [430, 351],
];

// Walkable cobble flagstones anchoring both doorways, the central green pad, and weathered trail stepping stones.
const YARROW_COBBLE_TILES: readonly Tile[] = [
  // Packhouse doorway & stoop flagstones
  [459, 361],
  [460, 361],
  [461, 361],
  [459, 362],
  [460, 362],
  [461, 362],
  [460, 363],
  // Central village green cobble pad & connecting stepping stones
  [463, 363],
  [465, 364],
  [467, 362],
  [468, 362],
  [469, 362],
  [467, 363],
  [468, 363],
  [469, 363],
  [471, 363],
  // Trail Stores doorway & stoop flagstones
  [473, 361],
  [474, 361],
  [475, 361],
  [473, 362],
  [474, 362],
  [475, 362],
  [474, 363],
  // East & south trailhead accent stones
  [477, 364],
  [481, 364],
  [485, 365],
  [464, 365],
];

const YARROW_PROPS: readonly YarrowPropPlacement[] = [
  // Night lighting: native town streetlamps positioned with bulbs (offsetY=-37) clear of building wall occluders
  { id: 'yarrow-lamp-barn-front', prefabId: 'hearth-prop-cf-hearth-streetlamp', tileX: 461, tileY: 365 },
  { id: 'yarrow-lamp-green', prefabId: 'hearth-prop-cf-hearth-streetlamp', tileX: 467, tileY: 361 },
  { id: 'yarrow-lamp-trail-south', prefabId: 'hearth-prop-cf-hearth-streetlamp', tileX: 466, tileY: 365 },
  { id: 'yarrow-lamp-store-west', prefabId: 'hearth-prop-cf-hearth-streetlamp', tileX: 472, tileY: 365 },
  { id: 'yarrow-lamp-store-east', prefabId: 'hearth-prop-cf-hearth-streetlamp', tileX: 477, tileY: 365 },
  { id: 'yarrow-lamp-delve-trail', prefabId: 'hearth-prop-cf-hearth-streetlamp', tileX: 484, tileY: 363 },
  { id: 'yarrow-lamp-west-trail', prefabId: 'hearth-prop-cf-hearth-streetlamp', tileX: 455, tileY: 353 },
  { id: 'yarrow-lamp-delve-bend', prefabId: 'hearth-prop-cf-hearth-streetlamp', tileX: 497, tileY: 365 },

  // Packhouse character: fruit barrels, packing chest, hay yard, watering trough, rustic wood fence
  { id: 'yarrow-barn-apples-west', prefabId: 'hearth-prop-cf-barrel-apples', tileX: 456, tileY: 360 },
  { id: 'yarrow-barn-barrel-west', prefabId: 'hearth-prop-cf-barrel', tileX: 455, tileY: 360 },
  { id: 'yarrow-barn-apples-east', prefabId: 'hearth-prop-cf-barrel-apples', tileX: 464, tileY: 360 },
  { id: 'yarrow-barn-barrel-east', prefabId: 'hearth-prop-cf-barrel', tileX: 464, tileY: 359 },
  { id: 'yarrow-barn-crate-east', prefabId: 'hearth-prop-cf-chest', tileX: 464, tileY: 361 },
  { id: 'yarrow-barn-hay-stack', prefabId: 'hearth-prop-cf-farm-hay-stack', tileX: 455, tileY: 357 },
  { id: 'yarrow-barn-hay-bale', prefabId: 'hearth-prop-cf-farm-hay-bale', tileX: 455, tileY: 358 },
  { id: 'yarrow-barn-trough', prefabId: 'hearth-prop-cf-hearth-trough', tileX: 455, tileY: 359 },
  { id: 'yarrow-barn-fence-nw', prefabId: 'hearth-prop-cf-willow-boundary-wood-6', tileX: 453, tileY: 356 },
  { id: 'yarrow-barn-fence-n1', prefabId: 'hearth-prop-cf-willow-boundary-wood-10', tileX: 454, tileY: 356 },
  { id: 'yarrow-barn-fence-ne', prefabId: 'hearth-prop-cf-willow-boundary-wood-8', tileX: 455, tileY: 356 },
  { id: 'yarrow-barn-fence-w1', prefabId: 'hearth-prop-cf-willow-boundary-wood-5', tileX: 453, tileY: 357 },
  { id: 'yarrow-barn-fence-sw', prefabId: 'hearth-prop-cf-willow-boundary-wood-1', tileX: 453, tileY: 358 },

  // Central village green: well, trimmed backdrop hedge, traveller bench & stool along the south rail fence
  { id: 'yarrow-green-well', prefabId: 'hearth-prop-cf-hearth-well', tileX: 470, tileY: 360 },
  { id: 'yarrow-green-hedge-w', prefabId: 'hearth-prop-cf-willow-boundary-hedge-2', tileX: 469, tileY: 357 },
  { id: 'yarrow-green-hedge-m', prefabId: 'hearth-prop-cf-willow-boundary-hedge-10', tileX: 470, tileY: 357 },
  { id: 'yarrow-green-hedge-e', prefabId: 'hearth-prop-cf-willow-boundary-hedge-8', tileX: 471, tileY: 357 },
  { id: 'yarrow-green-bench', prefabId: 'hearth-prop-cf-hearth-bench', tileX: 474, tileY: 365 },
  { id: 'yarrow-green-stool', prefabId: 'hearth-prop-cf-camp-round-stool', tileX: 471, tileY: 365 },

  // Trail Stores character: window bench, outfitter barrels/chest, clear east trailhead signpost, south rail fence
  { id: 'yarrow-store-bench', prefabId: 'hearth-prop-cf-hearth-bench', tileX: 478, tileY: 361 },
  { id: 'yarrow-store-barrel', prefabId: 'hearth-prop-cf-barrel', tileX: 479, tileY: 361 },
  { id: 'yarrow-store-chest', prefabId: 'hearth-prop-cf-chest', tileX: 480, tileY: 361 },
  { id: 'yarrow-store-sign', prefabId: 'hearth-prop-cf-hearth-harbour-sign', tileX: 485, tileY: 363 },
  { id: 'yarrow-store-fence-w', prefabId: 'hearth-prop-cf-willow-boundary-wood-2', tileX: 472, tileY: 366 },
  { id: 'yarrow-store-fence-m1', prefabId: 'hearth-prop-cf-willow-boundary-wood-10', tileX: 473, tileY: 366 },
  { id: 'yarrow-store-fence-m2', prefabId: 'hearth-prop-cf-willow-boundary-wood-10', tileX: 474, tileY: 366 },
  { id: 'yarrow-store-fence-e', prefabId: 'hearth-prop-cf-willow-boundary-wood-8', tileX: 475, tileY: 366 },

  // Foliage & village garden accents (potted blooms, wildflowers, soft grass, young framing trees)
  { id: 'yarrow-store-pot-west', prefabId: 'hearth-prop-cf-farm-potted-flowers', tileX: 472, tileY: 361 },
  { id: 'yarrow-store-pot-east', prefabId: 'hearth-prop-cf-farm-potted-flowers', tileX: 476, tileY: 361 },
  { id: 'yarrow-barn-pot-west', prefabId: 'hearth-prop-cf-farm-potted-flowers', tileX: 458, tileY: 361 },
  { id: 'yarrow-barn-pot-east', prefabId: 'hearth-prop-cf-farm-potted-flowers', tileX: 462, tileY: 361 },
  { id: 'yarrow-green-pot', prefabId: 'hearth-prop-cf-farm-potted-flowers', tileX: 471, tileY: 361 },
  { id: 'yarrow-flower-barn-1', prefabId: 'hearth-prop-cf-flowers-gold', tileX: 454, tileY: 358 },
  { id: 'yarrow-flower-barn-2', prefabId: 'hearth-prop-cf-flowers-pink', tileX: 465, tileY: 361 },
  { id: 'yarrow-flower-green-1', prefabId: 'hearth-prop-cf-flowers-gold', tileX: 468, tileY: 360 },
  { id: 'yarrow-flower-green-2', prefabId: 'hearth-prop-cf-flowers-pink', tileX: 468, tileY: 365 },
  { id: 'yarrow-flower-green-3', prefabId: 'hearth-prop-cf-flowers-gold', tileX: 465, tileY: 366 },
  { id: 'yarrow-flower-store-1', prefabId: 'hearth-prop-cf-flowers-pink', tileX: 476, tileY: 365 },
  { id: 'yarrow-flower-store-2', prefabId: 'hearth-prop-cf-flowers-gold', tileX: 475, tileY: 365 },
  { id: 'yarrow-flower-store-3', prefabId: 'hearth-prop-cf-flowers-pink', tileX: 482, tileY: 362 },
  { id: 'yarrow-flower-trail-1', prefabId: 'hearth-prop-cf-flowers-gold', tileX: 483, tileY: 362 },
  { id: 'yarrow-flower-trail-2', prefabId: 'hearth-prop-cf-flowers-pink', tileX: 486, tileY: 363 },
  { id: 'yarrow-grass-1', prefabId: 'hearth-nature-cf-grass-01', tileX: 456, tileY: 362 },
  { id: 'yarrow-grass-2', prefabId: 'hearth-nature-cf-grass-02', tileX: 466, tileY: 362 },
  { id: 'yarrow-grass-3', prefabId: 'hearth-nature-cf-grass-01', tileX: 476, tileY: 366 },
  { id: 'yarrow-grass-4', prefabId: 'hearth-nature-cf-grass-02', tileX: 480, tileY: 366 },
  { id: 'yarrow-grass-5', prefabId: 'hearth-nature-cf-grass-01', tileX: 487, tileY: 364 },
  { id: 'yarrow-oak-east', prefabId: 'hearth-tree-cf-oak-young', tileX: 479, tileY: 366 },
  { id: 'yarrow-fruit-west', prefabId: 'hearth-tree-cf-fruit-small', tileX: 455, tileY: 355 },
];

export function candidateRegistry() {
  const built = buildContentRegistry([
    ...bootstrapContentRows().filter(row => !row.id.split(':')[1]?.startsWith('yarrow_')),
    ...definitions.map((json) => ({ id: json.id, kind: json.kind, json })),
  ]);
  if (!built.report.valid) throw Error(JSON.stringify(built.report));
  return built.registry;
}

function buildYarrowCells(doc: MapDocumentV3): Record<string, MapDocumentV3['cells'][string]> {
  const cells: Record<string, MapDocumentV3['cells'][string]> = { ...doc.cells };
  const paint = (tiles: readonly Tile[], surface: MapSurfaceKind) => {
    for (const [tileX, tileY] of tiles) {
      if (
        tileX < YARROW_EDIT_BOUNDS.minX ||
        tileX > YARROW_EDIT_BOUNDS.maxX ||
        tileY < YARROW_EDIT_BOUNDS.minY ||
        tileY > YARROW_EDIT_BOUNDS.maxY
      ) {
        throw Error(`Yarrow cell (${tileX},${tileY}) outside bounded edit zone`);
      }
      const key = `${tileX},${tileY}`;
      cells[key] = { ...cells[key], surface, biome: 'paving' };
    }
  };
  paint(YARROW_DIRT_TILES, 'dirt');
  return cells;
}

function buildYarrowObjects(doc: MapDocumentV3): MapObjectInstance[] {
  const prefabs = new Map(doc.prefabs.map((p) => [p.id, p]));
  const buildings: MapObjectInstance[] = definitions
    .filter((d) => d.kind === 'space')
    .map((space) => {
      const entry = space.portals!.find((p) => p.toSpace === space.id)!;
      const style = space.id.slice('space:yarrow_'.length).replaceAll('_', '-');
      const source = doc.objects.find((o) => o.id === 'hearth-village-' + style);
      if (!source) throw Error('Missing building ' + style);
      return {
        ...source,
        id: 'yarrow-' + style,
        tileX: entry.fromTileX,
        tileY: entry.fromTileY - 1,
      };
    });

  const instantiate = (spec: YarrowPropPlacement): MapObjectInstance => {
    const prefab = prefabs.get(spec.prefabId);
    if (!prefab) throw Error(`Missing prefab ${spec.prefabId} for ${spec.id}`);
    return {
      id: spec.id,
      prefabId: prefab.id,
      prefabRevision: prefab.revision,
      tileX: spec.tileX,
      tileY: spec.tileY,
      elevation: 0,
      layer: spec.layer ?? 'objects',
      quarterTurns: 0,
      flipX: false,
      enabled: true,
    };
  };

  const cobbles = YARROW_COBBLE_TILES.map(([tileX, tileY]) =>
    instantiate({
      id: `yarrow-cobble-${tileX}-${tileY}`,
      prefabId: 'hearth-prop-cf-willow-cobble',
      tileX,
      tileY,
      layer: 'ground',
    }),
  );

  const props = YARROW_PROPS.map(instantiate);
  return [...buildings, ...cobbles, ...props];
}

export function candidateMap(raw: string) {
  if (createHash('sha256').update(raw).digest('hex') !== YARROW_ARCHIVE_SHA256)
    throw Error('Expected the reviewed 20261218-bca1d920 map archive');
  const doc = parseMapDocumentV3(raw);
  const cells = buildYarrowCells(doc);
  const additions = buildYarrowObjects(doc);
  const generatedSuppressions = [...doc.generatedSuppressions, ...YARROW_GENERATED_SUPPRESSIONS];
  return parseMapDocumentV3(
    serializeMapDocumentV3({
      ...doc,
      cells,
      generatedSuppressions,
      objects: [...doc.objects, ...additions],
    }),
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [input, output] = process.argv.slice(2);
  if (!input || !output) throw Error('Usage: tsx scripts/second-town.ts ARCHIVED_MAP NEW_DIRECTORY');
  const registry = candidateRegistry();
  const draft = decode(JSON.stringify(secondTownCandidate(registry)));
  const review = reviewTown(registry, draft, 0, null);
  const map = candidateMap(readFileSync(input, 'utf8'));
  mkdirSync(output);
  writeFileSync(join(output, 'map.json'), serializeMapDocumentV3(map), {
    flag: 'wx',
  });
  writeFileSync(join(output, 'yarrow-fold.json'), review.raw, { flag: 'wx' });
  console.log(registry.contentHash, review.notes);
}
