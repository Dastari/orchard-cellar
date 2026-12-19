import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  bootstrapContentRows,
  buildContentRegistry,
  parseMapDocumentV3,
  serializeMapDocumentV3,
} from '@orchard/sim';
import definitions from '../packages/assets/content/second-town.json' with { type: 'json' };
import { secondTownCandidate } from '../packages/sim/src/living/second-town.js';
import { decode } from '../packages/studio/src/tools/living-world/model.js';
import { reviewTown } from '../packages/studio/src/tools/living-world/publication.js';

export function candidateRegistry() {
  const built = buildContentRegistry([
    ...bootstrapContentRows(),
    ...definitions.map((json) => ({ id: json.id, kind: json.kind, json })),
  ]);
  if (!built.report.valid) throw Error(JSON.stringify(built.report));
  return built.registry;
}

export function candidateMap(raw: string) {
  if (
    createHash('sha256').update(raw).digest('hex') !==
    '07797343820a6ed1550967bdf0da2449be1c2db94ff9ebb98dff183704739f0d'
  )
    throw Error('Expected the reviewed 20261218-bca1d920 map archive');
  const doc = parseMapDocumentV3(raw);
  const additions = definitions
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
  // Revision 15 has two mature trees in the barn foundation and a birch
  // on the shop threshold. Leave nearby trees and the iron site intact.
  const generatedSuppressions = [
    ...doc.generatedSuppressions,
    'resource-297486',
    'resource-298316',
    'resource-300827',
  ];
  return parseMapDocumentV3(
    serializeMapDocumentV3({ ...doc, generatedSuppressions, objects: [...doc.objects, ...additions] }),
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
