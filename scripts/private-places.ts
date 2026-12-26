import { lstat, readdir, readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { bootstrapContentRegistry, buildContentRegistry, contentDefinitionsHash, type ContentDefinitionRow, type ContentRegistry } from '@orchard/sim';
import type { SpaceContentDefinition } from '@orchard/sim/content/world-definition';
import { parsePrivatePlace, privatePlaceProblems } from '@orchard/sim/private-places';
import type { DbConnection } from '@orchard/world-bindings';
import { git, privateFolder } from './quest-letters.js';

// Diagnostics never identify a file or quote the words around a mistake.
export async function readPlaceFolder(folder: string): Promise<readonly SpaceContentDefinition[]> {
  const files = (await readdir(await privateFolder(folder), { withFileTypes: true })).filter(file => file.name.endsWith('.json')).sort((a, b) => a.name.localeCompare(b.name));
  if (files.some(file => !file.isFile())) throw new Error('private_place_unreadable');
  return Promise.all(files.map(async ({ name }) => {
    try { return parsePrivatePlace(await readFile(join(folder, name), 'utf8')); } catch { throw new Error('private_place_unreadable'); }
  }));
}

/** The places of the folder, as they were pushed: what the world gets must not exist on one computer only. */
export async function placesToSend(given: string, registry: ContentRegistry): Promise<readonly SpaceContentDefinition[]> {
  const folder = await privateFolder(given);
  if ((await git(folder, 'status', '--porcelain', '--ignored', '--untracked-files=all', '--', '.')).trim() !== '') throw new Error('private_places_have_changes_that_are_not_committed');
  const pushed = await git(folder, 'rev-parse', '--verify', '--quiet', '@{upstream}').catch(() => { throw new Error('private_places_are_not_pushed_anywhere'); });
  if ((await git(folder, 'diff', '--name-only', pushed.trim(), 'HEAD', '--', '.')).trim() !== '') throw new Error('private_places_are_not_pushed');
  if (!(await git(folder, 'ls-files', '--', '.')).trim()) throw new Error('private_places_have_changes_that_are_not_committed');
  const places = await readPlaceFolder(folder);
  checkPlaces(registry, places);
  return places;
}

function checkPlaces(registry: ContentRegistry, places: readonly SpaceContentDefinition[]): void {
  const problems = privatePlaceProblems(registry, places);
  if (problems.includes('no way in') || problems.includes('no way out')) {
    throw new Error('Every ready room needs a way in from the open world and a way back. Keep unfinished plans in drafts/.');
  }
  if (problems.length > 0) throw new Error('private_places_do_not_fit');
}

// No sibling folder leaves the world alone. Only a deliberately empty folder clears it.
export async function placesBeside(quests: string | undefined, rows: readonly ContentDefinitionRow[]): Promise<readonly SpaceContentDefinition[] | null> {
  if (!quests) return null;
  const folder = join(dirname(await privateFolder(quests)), 'rooms');
  const exists = await lstat(folder).catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') return null;
    throw new Error('private_place_unreadable');
  });
  if (exists === null) return null;
  return placesToSend(folder, registryOfRows(rows));
}

export const registryOfRows = (rows: readonly ContentDefinitionRow[]): ContentRegistry => {
  const built = buildContentRegistry(rows);
  if (!built.report.valid) throw new Error('private_places_content_invalid');
  return built.registry;
};

type World = { readonly procedures: Pick<DbConnection['procedures'], 'readPrivatePlacesHash' | 'publishPrivatePlaces'> };
/** Sends the places only when the world has others, and looks again afterwards. */
export async function sendPlaces(world: World, places: readonly SpaceContentDefinition[]): Promise<'same' | 'sent'> {
  const wanted = contentDefinitionsHash(places);
  if (await world.procedures.readPrivatePlacesHash({}) === wanted) return 'same';
  try { await world.procedures.publishPrivatePlaces({ places: JSON.stringify(places) }); }
  catch { throw new Error('private_places_publication_failed'); }
  if (await world.procedures.readPrivatePlacesHash({}) !== wanted) throw new Error('private_places_differ_after_sending');
  return 'sent';
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [mode, folder] = process.argv.slice(2);
  if (mode !== 'check' || !folder) throw new Error('usage: private-places check FOLDER');
  const places = await readPlaceFolder(folder);
  checkPlaces(bootstrapContentRegistry(), places);
  console.log('The places fit.');
}
