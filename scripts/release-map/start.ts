/**
 * The start of a rehearsal: a kept map of a world with the content of this checkout, as the world has it once the content of the release is published.
 *   npx tsx scripts/release-map/start.ts <directory> --state live-state.json --rows rows.json
 * Writes live-state.json and rows.json for `make.ts`, and content-rows.json for the painter and a private world. Offline.
 */
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { bootstrapContentRows, buildContentRegistry } from '../../packages/sim/src/index.js';

const { values, positionals } = parseArgs({ args: process.argv.slice(2), options: { state: { type: 'string' }, rows: { type: 'string' } }, allowPositionals: true });
if (positionals.length !== 1 || values.state === undefined || values.rows === undefined) throw new Error('start.ts <directory> --state live-state.json --rows rows.json');
const directory = resolve(positionals[0]!), kept = JSON.parse(readFileSync(values.state, 'utf8')) as { mapRow: { revision: number | string; contentHash: string }; contentRows: { id: string; json: string }[]; contentHead: { revision: string } };
const ours = bootstrapContentRows().map(row => ({ ...row })), names = new Set(ours.map(({ id }) => id)), gone = kept.contentRows.filter(({ id }) => !names.has(id));
if (gone.length > 0) throw new Error(`the world has ${gone.length} content rows that this checkout does not have, such as ${gone.slice(0, 5).map(({ id }) => id).join(', ')}`);
const { registry, report } = buildContentRegistry(ours); if (!report.valid) throw new Error('the content of this checkout is not valid');
mkdirSync(directory, { recursive: true, mode: 0o700 });
const write = (name: string, value: unknown) => writeFileSync(join(directory, name), JSON.stringify(value), { mode: 0o600 });
write('live-state.json', { mapRow: { ...kept.mapRow, revision: Number(kept.mapRow.revision) }, contentRows: ours, contentHead: { revision: String(Number(kept.contentHead.revision) + 1), contentHash: registry.contentHash } });
write('content-rows.json', ours); copyFileSync(values.rows, join(directory, 'rows.json'));
console.log(`map revision ${kept.mapRow.revision} (${kept.mapRow.contentHash}) with ${ours.length} rows of content ${registry.contentHash}`);
