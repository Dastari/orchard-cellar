import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { bootstrapContentRegistry, buildContentRegistry, contentDefinitionsHash, type ContentDefinitionRow, type ContentRegistry } from '@orchard/sim';
import type { SpaceContentDefinition } from '@orchard/sim/content/world-definition';
import { parsePrivatePlace, privatePlaceProblems } from '@orchard/sim/private-places';
import type { DbConnection } from '@orchard/world-bindings';
import { git, privateFolder } from './quest-letters.js';

/**
 * Private places are written in a folder of the private wiki repository, one file for each, and never come here:
 *
 *   npx tsx scripts/private-places.ts check FOLDER                  do they fit the content of this checkout?
 *   WORLD_REJOIN_TOKENS_FILE=<private file> npx tsx scripts/private-places.ts compare|send FOLDER LABEL
 *
 * `compare` says whether the world has what the folder has, `send` makes it so. A release does the same by itself when
 * `PRIVATE_PLACES_DIR` is set. Only `check` says what is wrong in which place, so do not copy what it prints.
 */
export async function readPlaceFolder(folder: string): Promise<readonly SpaceContentDefinition[]> {
  const files = (await readdir(folder)).filter((name) => name.endsWith('.json')).sort();
  return Promise.all(files.map(async (name, at) => {
    // The name of a file and the words around a mistake are private as well.
    try { return parsePrivatePlace(await readFile(join(folder, name), 'utf8')); } catch { throw new Error(`private_place_unreadable:file ${at + 1} of ${files.length}`); }
  }));
}

/** The places of the folder, as they were pushed: what the world gets must not exist on one computer only. */
export async function placesToSend(given: string, registry: ContentRegistry): Promise<readonly SpaceContentDefinition[]> {
  const folder = await privateFolder(given);
  if ((await git(folder, 'status', '--porcelain', '--', '.')).trim() !== '') throw new Error('private_places_have_changes_that_are_not_committed');
  const pushed = await git(folder, 'rev-parse', '--verify', '--quiet', '@{upstream}').catch(() => { throw new Error('private_places_are_not_pushed_anywhere'); });
  if ((await git(folder, 'diff', '--name-only', pushed.trim(), 'HEAD', '--', '.')).trim() !== '') throw new Error('private_places_are_not_pushed');
  const places = await readPlaceFolder(folder), wrong = privatePlaceProblems(registry, places).length;
  if (wrong > 0) throw new Error(`private_places_do_not_fit:${wrong} (scripts/private-places.ts check says what is wrong)`);
  return places;
}

export const registryOfRows = (rows: readonly ContentDefinitionRow[]): ContentRegistry => {
  const built = buildContentRegistry(rows);
  if (!built.report.valid) throw new Error('private_places_content_invalid');
  return built.registry;
};

type World = { readonly procedures: Pick<DbConnection['procedures'], 'readPrivatePlacesHash'>; readonly reducers: Pick<DbConnection['reducers'], 'publishPrivatePlaces'> };
/** Sends the places only when the world has others, and looks again afterwards. */
export async function sendPlaces(world: World, places: readonly SpaceContentDefinition[]): Promise<'same' | 'sent'> {
  const wanted = contentDefinitionsHash(places);
  if (await world.procedures.readPrivatePlacesHash({}) === wanted) return 'same';
  await world.reducers.publishPrivatePlaces({ places: JSON.stringify(places) });
  if (await world.procedures.readPrivatePlacesHash({}) !== wanted) throw new Error('private_places_differ_after_sending');
  return 'sent';
}

async function main(): Promise<void> {
  const [mode, folder, label] = process.argv.slice(2);
  if (folder === undefined || !(mode === 'check' || ((mode === 'compare' || mode === 'send') && label !== undefined))) throw new Error('usage: private-places <check FOLDER|compare FOLDER LABEL|send FOLDER LABEL>');
  const registry = bootstrapContentRegistry();
  if (mode === 'check') {
    const places = await readPlaceFolder(await privateFolder(folder)), problems = privatePlaceProblems(registry, places);
    for (const problem of problems) console.error(problem);
    if (problems.length > 0) throw new Error('private_places_do_not_fit');
    console.log('The places fit.');
    return;
  }
  // The release reads this file too, so this one is read only here.
  const { connect, readCredential } = await import('./content-head-release.js');
  const places = await placesToSend(folder, registry), connection = await connect(await readCredential(label!));
  try {
    if (mode === 'send') { console.log(await sendPlaces(connection, places) === 'same' ? 'The world had them already.' : 'Sent.'); return; }
    if (await connection.procedures.readPrivatePlacesHash({}) !== contentDefinitionsHash(places)) throw new Error('private_places_differ: the world has others than the folder');
    console.log('The world has what the folder has.');
  } finally { connection.disconnect(); }
}
if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
