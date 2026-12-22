import { fileURLToPath } from 'node:url';
import { cp, mkdir } from 'node:fs/promises';
import { workspaceRoot } from './assets/load.js';

type Frontend = 'client' | 'studio';
/** `lucide`: line icons; `skills`: the painted lands and small pictures of the skill window; `travel`: what is seen through a door of light. */
const UI_PUBLIC_FOLDERS = ['lucide', 'skills', 'travel'] as const;

/** Build copies preserve the /ui/<folder> URLs; only this package owns the source. */
export async function copyUiPublic(
  apps: readonly Frontend[] = ['client', 'studio'],
  root = workspaceRoot,
): Promise<void> {
  for (const app of apps) for (const folder of UI_PUBLIC_FOLDERS) {
    const target = new URL(`packages/${app}/public/ui/${folder}/`, root);
    await mkdir(target, { recursive: true });
    await cp(new URL(`packages/ui/public/ui/${folder}/`, root), target, { recursive: true });
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const app = process.argv[2];
  if (app !== undefined && app !== 'client' && app !== 'studio') throw new Error('Unknown frontend');
  await copyUiPublic(app === undefined ? undefined : [app]);
}
