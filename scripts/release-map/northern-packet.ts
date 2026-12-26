/** Optional step on the disposable copy of the disconnected land. No connection to a world.
 * LAND_CROSSING=1 bash scripts/large-lands/look.sh make LAND
 * LAND_LOOK_DIR=... node --import tsx scripts/release-map/northern-packet.ts undo
 */
import { existsSync, readFileSync, realpathSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { crossingRows, joinSeas } from '../large-lands/crossing.js';

type Change = { file: string; before: string; after: string };
export function selectPacket(copy: string, mode: 'apply' | 'undo'): void {
  const root = realpathSync(copy);
  if (root !== copy || root.startsWith(realpathSync('.')) || existsSync(join(root, '.git'))) throw Error('Expected the disposable copy');
  const folder = join(root, 'packages/assets/content'), back = join(root, 'before-northern-packet.json');
  const path = (file: string) => {
    const name = join(folder, file + '.json');
    if (!(file === 'spaces' || Object.hasOwn(crossingRows, file)) || realpathSync(name) !== name) throw Error('Unexpected content file');
    return name;
  };
  const read = (file: string) => readFileSync(path(file), 'utf8');
  if (mode === 'undo') {
    const changes = JSON.parse(readFileSync(back, 'utf8')) as Change[];
    if (changes.some(({ file, after, before }) => ![after, before].includes(read(file)))) throw Error('Content changed since crossing');
    for (const { file, before } of changes) writeFileSync(path(file), before);
    unlinkSync(back);
    return;
  }
  const rowsOf = (file: string) => JSON.parse(read(file)) as { id: string; seaJoin?: unknown }[];
  const land = rowsOf('spaces').find(row => row.id === 'space:northern_lands');
  if (!land || land.seaJoin || !rowsOf('places').some(row => row.id === 'place:shore_quay')) throw Error('Build the disconnected quay first');
  const changes = Object.entries({ ...crossingRows, spaces: [...crossingRows.spaces, { ...land, seaJoin: joinSeas }] }).map(([file, rows]) => {
    const keep = rowsOf(file).filter(row => !rows.some(add => add.id === row.id));
    const after = JSON.stringify([...keep, ...rows].sort((a, b) => a.id < b.id ? -1 : a.id === b.id ? 0 : 1));
    return { file, before: read(file), after };
  });
  writeFileSync(back, JSON.stringify(changes), { flag: 'wx', mode: 0o600 });
  for (const { file, after } of changes) writeFileSync(path(file), after);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const mode = process.argv[2], copy = process.env['LAND_LOOK_DIR'];
  if (!copy || (mode !== 'apply' && mode !== 'undo')) throw Error('LAND_LOOK_DIR required, followed by apply or undo');
  selectPacket(copy, mode);
}
