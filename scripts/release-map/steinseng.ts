/** An optional, offline step. Never reads an island map or connects to a world.
 * Run from the repository root with node --import tsx scripts/release-map/steinseng.ts
 * build <private plans root> <new folder>, then select <release folder> <built folder>
 * or undo <release folder>. Only the disconnected land bundle changes. */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, lstatSync, mkdirSync, readFileSync, readlinkSync, renameSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { QUAY } from '../large-lands/north-quay.js';
import { settlements } from '../large-lands/shore-places.js';
import { manifestRoom } from './manifest-room.js';
import { readPlan } from '../large-lands/plan.js';
import type { WorldChunkManifest } from '@orchard/sim/world-chunk';

const SOURCE = '586c3986bcc6b769f3e4655bb61412f82d9c09c69f5d82464c20749310cf9857';
const step = (script: string, ...args: string[]) => execFileSync(process.execPath,
  ['--max-old-space-size=8704', '--import', 'tsx', `scripts/${script}.ts`, ...args], { stdio: 'inherit' });

function build(root: string, folder: string) {
  const plan = join(root, 'north-plan/zones.json'), keep = join(root, 'north-plan/keep-free.json');
  const source = join(root, 'north-hubs/hubs.json'), zones = readPlan(plan).zones;
  const files = zones.map(({ id }) => join(root, 'north-plan/ground', id.slice(5).replaceAll('_', '-') + '.json'));
  const digest = createHash('sha256');
  for (const file of [plan, ...files, keep, source]) digest.update(readFileSync(file));
  if (digest.digest('hex') !== SOURCE) throw new Error('Expected the reviewed eleven-zone plan');
  mkdirSync(folder);
  const draft = join(folder, 'draft'), planted = join(folder, 'planted'), land = join(folder, 'land');
  const hubs = join(folder, 'hubs.json'), layout = JSON.parse(readFileSync(source, 'utf8')) as {
    zones: { hubs: { id: string; at: number[]; radius: number }[] }[] };
  const harbour = layout.zones.flatMap(zone => zone.hubs).find(hub => hub.id === 'hub:sh_quay')!;
  harbour.at = [QUAY.tileX, QUAY.tileY];
  harbour.radius = QUAY.radius - 4;
  for (const hub of layout.zones.flatMap(zone => zone.hubs)) {
    const site = Object.entries(settlements).find(([name]) => hub.id === `hub:sh_${name}`)?.[1];
    if (site) { hub.at = [site[0], site[1]]; hub.radius = site[2]; }
  }
  writeFileSync(hubs, JSON.stringify(layout));
  step('large-lands/make', plan, draft, '--steinseng', ...zones.map(({ id }, index) => `${id}=${files[index]}`));
  step('large-lands/stand', plan, draft, planted, '--hubs', hubs, '--keep', keep, '--steinseng');
  const pictures = join(land, 'pictures'), closed = join(folder, 'closed');
  mkdirSync(closed);
  copyFileSync(join(planted, 'draft.json'), join(closed, 'draft.json'));
  // All eleven zones have terrain. Paint the South Shore and its coastal fringe now.
  step('ground-pictures/paint', '--map', join(planted, 'map.json'), '--space', '1', '--out', pictures, '--cliffs', '--sea', '--only', '368,784,976,1072', '--close', join(closed, 'map.json'), '--jobs', '2');
  step('large-lands/chunks', plan, land, '1', closed, '--hubs', hubs, '--pictures', pictures, '--steinseng');
  const raw = readFileSync(join(land, 'manifest.json'), 'utf8');
  console.log(manifestRoom(raw));
  const manifest = JSON.parse(raw) as WorldChunkManifest;
  const bytes = manifest.chunks.reduce((total, chunk) => total + chunk.byteLength, 0);
  if (manifest.chunks.length !== 378 || bytes > 192 * 1024 ** 2) throw new Error('Incomplete or over staging quota');
  writeFileSync(join(folder, 'complete.json'), JSON.stringify({ source: SOURCE, bytes }));
}

/** Save the previous selection, including the absence of a land on the first release. */
export function selectLand(release: string, folder?: string): void {
  const link = join(release, 'steinseng'), back = join(release, 'steinseng-before.json');
  const previous = lstatSync(link, { throwIfNoEntry: false });
  if (previous && !previous.isSymbolicLink()) throw new Error('Expected a Steinseng symlink');
  const current = previous ? readlinkSync(link) : null;
  const pointTo = (target: string) => {
    symlinkSync(target, link + '.new');
    try { renameSync(link + '.new', link); }
    catch (error) { unlinkSync(link + '.new'); throw error; }
  };
  if (folder !== undefined) {
    const target = join(resolve(folder), 'land');
    if (!existsSync(join(folder, 'complete.json')) || !existsSync(join(target, 'manifest.json'))) throw new Error('Incomplete Steinseng build');
    if (previous && !existsSync(link)) throw new Error('Broken previous selection');
    writeFileSync(back, JSON.stringify({ current, target }), { flag: 'wx' });
    try { pointTo(target); }
    catch (error) { unlinkSync(back); throw error; }
    return;
  }
  const saved = JSON.parse(readFileSync(back, 'utf8')) as { current: string | null; target: string };
  if (current !== saved.target) throw new Error('Selection changed since release');
  if (saved.current === null) unlinkSync(link);
  else {
    if (!existsSync(resolve(release, saved.current))) throw new Error('Missing previous build');
    pointTo(saved.current);
  }
  unlinkSync(back);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [mode, root, folder] = process.argv.slice(2);
  if (mode === 'build' && root && folder) build(resolve(root), resolve(folder));
  else if (mode === 'select' && root && folder) selectLand(root, folder);
  else if (mode === 'undo' && root && !folder) selectLand(root);
  else throw new Error('steinseng.ts build PLANS NEW_FOLDER | select RELEASE BUILT_FOLDER | undo RELEASE');
}
