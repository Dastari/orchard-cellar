/** The published chunks of a world as files, so that an offline publication keeps the painted ground in them (`native-island-publication.ts`). */
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { validateRuntimeManifest, verifyRuntimeChunk } from '@orchard/sim/chunk-runtime';
import type { WorldConnection } from '../chunk-authority-live-rows.js';

/** Reads every chunk of the publication from the world, checks it, and writes `<directory>/published-chunks/<hash>.bin`. Returns how many. */
export async function savePublishedChunks(world: { readonly connection: Pick<WorldConnection['connection'], 'procedures'> }, manifestJson: string, directory: string): Promise<number> {
  const manifest = validateRuntimeManifest(JSON.parse(manifestJson)), folder = join(directory, 'published-chunks');
  await rm(folder, { recursive: true, force: true });
  await mkdir(folder, { recursive: true, mode: 0o700 });
  for (const { cx, cy, contentHash } of manifest.chunks) {
    const bytes = Uint8Array.from(await world.connection.procedures.readWorldChunkBlob({ spaceId: BigInt(manifest.spaceId), cx, cy, contentHash }));
    verifyRuntimeChunk(bytes, manifest, cx, cy);
    await writeFile(join(folder, `${contentHash}.bin`), bytes, { mode: 0o600 });
  }
  return manifest.chunks.length;
}
