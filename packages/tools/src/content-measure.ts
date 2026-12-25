import { fileURLToPath } from 'node:url';
import {
  bootstrapContentDefinitions,
  contentDefinitionsHash,
  serializeContentDefinitionForTransport,
} from '@orchard/sim';

// Owner, 2026-09-24: "Raise the cap. It's arbitrary. And we'll optimize later."
// and "600k is tiny in the grand scheme of things." Cap set to 1 MiB; payload
// optimisation is a deferred roadmap follow-up. Materials foundation measured
// 1,021 definitions, 651,943 runtime bytes (rebased on a9c2b232). Raised to 2 MiB
// on 2026-12-23 at 1,804 definitions and 1,067,373 bytes, and to 3 MiB on 2026-12-25
// at 4,072 definitions and 2,359,843 bytes, under the same words, and to 4 MiB on
// 2026-12-26 at 5,195 definitions and 3,167,518 bytes.
export const CONTENT_INITIAL_PAYLOAD_BUDGET_BYTES = 4 * 1024 * 1024;

export interface ContentPackMeasurement {
  readonly definitionCount: number;
  readonly kindCount: number;
  readonly definitionJsonBytes: number;
  readonly rowEnvelopeJsonBytes: number;
  /** Three length-prefixed UTF-8 strings per runtime view row (BSATN), excluding protocol framing. */
  readonly runtimePayloadBytes: number;
  readonly averageRowEnvelopeBytes: number;
  readonly contentHash: string;
  readonly withinInitialPayloadBudget: boolean;
}

function bytes(value: string): number { return new TextEncoder().encode(value).byteLength; }

/** Stable client-subscription envelope estimate. Wire compression/protocol
 * overhead is intentionally measured separately against the disposable host. */
export function measureContentPack(): ContentPackMeasurement {
  const definitions = bootstrapContentDefinitions();
  const rows = definitions.map((definition) => ({
    id: definition.id,
    kind: definition.kind,
    slug: definition.id.slice(definition.id.indexOf(':') + 1),
    revision: '1',
    hash: contentDefinitionsHash([definition]),
    json: serializeContentDefinitionForTransport(definition),
  }));
  const definitionJsonBytes = rows.reduce((sum, row) => sum + bytes(row.json), 0);
  const rowEnvelopeJsonBytes = bytes(JSON.stringify(rows));
  const runtimePayloadBytes = rows.reduce((sum, row) => sum + 12 + bytes(row.id) + bytes(row.kind) + bytes(row.json), 0);
  return Object.freeze({
    definitionCount: definitions.length,
    kindCount: new Set(definitions.map(({ kind }) => kind)).size,
    definitionJsonBytes,
    rowEnvelopeJsonBytes,
    runtimePayloadBytes,
    averageRowEnvelopeBytes: rows.length === 0 ? 0 : Math.ceil(rowEnvelopeJsonBytes / rows.length),
    contentHash: contentDefinitionsHash(definitions),
    withinInitialPayloadBudget: runtimePayloadBytes <= CONTENT_INITIAL_PAYLOAD_BUDGET_BYTES,
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const measurement = measureContentPack();
  console.log(JSON.stringify(measurement, null, 2));
  if (!measurement.withinInitialPayloadBudget) process.exitCode = 1;
}
