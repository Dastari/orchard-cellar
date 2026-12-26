import { CHUNK_MANIFEST_MAX_LENGTH } from '../../packages/sim/src/chunk-runtime.js';

/** The share of the limit from which on the line warns, so that the limit is raised a release early. */
export const MANIFEST_WARNING_SHARE = 0.75;

/** The size of a chunk manifest in one line. Throws where the world would refuse the publication, so that an offline run says it first. */
export function manifestRoom(manifestJson: string, limit = CHUNK_MANIFEST_MAX_LENGTH): string {
  const size = manifestJson.length, line = `the chunk manifest has ${size} of ${limit} characters (${Math.floor(100 * size / limit)} %)`;
  if (size > limit) throw new Error(`chunk_manifest_too_large: ${line}; raise CHUNK_MANIFEST_MAX_LENGTH and publish the module first`);
  return size >= limit * MANIFEST_WARNING_SHARE ? `WARNING: ${line}; raise CHUNK_MANIFEST_MAX_LENGTH soon` : line;
}
