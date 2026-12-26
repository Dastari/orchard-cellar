/**
 * What does a signed-in client receive? Starts an empty world of its own on this computer, lets three players in, and asks for
 * everything public as one of them. Fails when that is not what `packages/world/client-receives.json` lists, or when something
 * two of them share in private reaches the third.
 *
 *   npm run build -w @orchard/world && tsx scripts/client-receives.ts [--write] [--module packages/world/dist/bundle.js]
 *
 * Before you add a line to the list, answer for every column: who may know it, from when, until when? What only the owner may
 * know belongs in a view of the caller; what nobody may know stays in a private table.
 */
import { spawn, spawnSync } from 'node:child_process';
import { closeSync, mkdtempSync, openSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { changesOf, clientReceives, written, type ClientReceives } from './client-receives-list.js';

const LIST = new URL('../packages/world/client-receives.json', import.meta.url);
const DATABASE = 'orchard-client-receives-local';
const modulePath = process.argv.includes('--module') ? process.argv[process.argv.indexOf('--module') + 1]! : 'packages/world/dist/bundle.js';
const freePort = (): Promise<number> => new Promise((done, failed) => {
  const server = createServer().once('error', failed).listen(0, '127.0.0.1', () => { const { port } = server.address() as AddressInfo; server.close(() => { done(port); }); });
});
const pause = (milliseconds: number): Promise<void> => new Promise(done => { setTimeout(done, milliseconds); });

interface Player { readonly identity: string; readonly token: string }
interface TableRows { readonly table_name: string; readonly updates: readonly { readonly inserts: readonly string[] }[] }
interface Answer { readonly InitialSubscription?: { readonly database_update: { readonly tables: readonly TableRows[] } }; readonly SubscriptionError?: unknown }

const folder = mkdtempSync(join(tmpdir(), 'orchard-client-receives-')), log = openSync(join(folder, 'host.log'), 'w');
const host = `http://127.0.0.1:${await freePort()}`;
const world = spawn('spacetime', ['start', '--listen-addr', host.slice('http://'.length), '--data-dir', join(folder, 'data'), '--in-memory', '--non-interactive'], { stdio: ['ignore', log, log] });
try {
  for (let turn = 0; ; turn += 1) {
    if (await fetch(`${host}/v1/ping`).then(answer => answer.ok, () => false)) break;
    if (turn >= 150 || world.exitCode !== null) throw new Error(`The world did not start:\n${readFileSync(join(folder, 'host.log'), 'utf8').slice(-2000)}`);
    await pause(200);
  }
  // Nobody can sign in with the account server here, so this copy of the module lets anybody in.
  const source = readFileSync(modulePath, 'utf8'), gate = /(OIDC_CLIENT_IDS\s*=\s*)\["orchard-web", "orchard-studio"\]/gu;
  if (source.match(gate)?.length !== 1) throw new Error('The sign-in of the built module does not look as expected');
  const open = join(folder, 'module.js'); writeFileSync(open, source.replace(gate, '$1[]'));
  const published = spawnSync('spacetime', ['publish', DATABASE, '--server', host, '--js-path', open, '--no-config', '--yes'], { encoding: 'utf8' });
  if (published.status !== 0) throw new Error(`The module could not be published:\n${published.stdout}${published.stderr}`);

  const at = `${host}/v1/database/${DATABASE}`;
  const listedNow = clientReceives(await (await fetch(`${at}/schema?version=9`)).json() as Parameters<typeof clientReceives>[0]);
  const enter = async (name: string): Promise<Player & { readonly line: WebSocket; call(reducer: string, args: readonly unknown[]): Promise<void> }> => {
    const player = await (await fetch(`${host}/v1/identity`, { method: 'POST' })).json() as Player;
    const line = new WebSocket(`${at.replace('http', 'ws')}/subscribe?token=${player.token}&compression=None`, ['v1.json.spacetimedb']);
    await new Promise<void>((done, failed) => { line.onopen = () => { done(); }; line.onerror = () => { failed(new Error(`${name} could not connect`)); }; });
    const call = async (reducer: string, args: readonly unknown[]): Promise<void> => {
      const answer = await fetch(`${at}/call/${reducer}`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${player.token}` }, body: JSON.stringify(args) });
      if (!answer.ok) throw new Error(`${name} could not ${reducer}: ${await answer.text()}`);
    };
    await call('set_display_name', [name]);
    return { ...player, line, call };
  };
  const receive = async (line: WebSocket, queries = [...Object.keys(listedNow.tables), ...Object.keys(listedNow.views)].map(name => `SELECT * FROM ${name}`)): Promise<ReadonlyMap<string, readonly string[]>> => {
    const tables = await new Promise<readonly TableRows[]>((done, failed) => {
      const late = setTimeout(() => { failed(new Error('No answer to the question for everything')); }, 60_000);
      line.addEventListener('message', event => {
        const answer = JSON.parse(String(event.data)) as Answer;
        if (answer.InitialSubscription !== undefined) { clearTimeout(late); done(answer.InitialSubscription.database_update.tables); }
        if (answer.SubscriptionError !== undefined) { clearTimeout(late); failed(new Error(`Refused: ${JSON.stringify(answer.SubscriptionError)}`)); }
      });
      line.send(JSON.stringify({ Subscribe: { query_strings: queries, request_id: 1 } }));
    });
    // The server can send a separate batch per query, including an empty
    // region batch for the same table as the player's own row.
    const received = new Map<string, string[]>();
    for (const table of tables) {
      const rows = received.get(table.table_name) ?? [];
      for (const update of table.updates) for (const row of update.inserts) rows.push(row);
      received.set(table.table_name, rows);
    }
    return received;
  };

  const one = await enter('Resident One'), friend = await enter('Resident Friend'), other = await enter('Somebody Else');
  const words = `between-us-${crypto.randomUUID()}`;
  await one.call('send_whisper', [{ __identity__: `0x${friend.identity.replace(/^0x/u, '')}` }, words]);
  // Exercise the keyed self query and a region change as well as whole-table reads.
  const local = await receive(one.line, [
    `SELECT * FROM player_position WHERE identity = 0x${one.identity.replace(/^0x/u, '')}`,
    'SELECT * FROM player_position WHERE space_id = 0 AND chunk_x >= 0 AND chunk_x <= 2 AND chunk_y >= 0 AND chunk_y <= 2',
  ]);
  if (!local.get('player_position')?.some(row => row.includes(one.identity))) throw new Error('Missing the player in their own position subscription');
  const mine = await receive(other.line), theirs = await receive(friend.line);
  const holding = (rows: ReadonlyMap<string, readonly string[]>, text: string): string[] => [...rows].filter(([, list]) => list.some(row => row.includes(text))).map(([name]) => name).sort();
  // A search that finds nothing proves something only when it can find what is there.
  if (holding(theirs, words).length === 0) throw new Error('The friend did not get the words either: this check sees nothing');
  if (holding(mine, other.identity).length === 0) throw new Error('The player does not find themself: this check sees nothing');
  const leaked = holding(mine, words);
  if (leaked.length > 0) throw new Error(`Words between two players reach a third in ${leaked.join(', ')}`);

  const now: ClientReceives = { ...listedNow, showOthers: holding(mine, one.identity) };
  if (process.argv.includes('--write')) { writeFileSync(LIST, written(now)); console.log('Written: packages/world/client-receives.json'); }
  const changes = changesOf(JSON.parse(readFileSync(LIST, 'utf8')) as ClientReceives, now);
  if (changes.length > 0) {
    console.error(`What a client receives has changed:\n${changes.map(change => `- ${change}`).join('\n')}\n\nFor each: who may know it, from when, until when? Then run this with --write and commit packages/world/client-receives.json.`);
    process.exitCode = 1;
  } else console.log(`A client receives what the list says: ${Object.keys(now.tables).length} public tables, ${Object.keys(now.views).length} views; one player shows in ${now.showOthers.length} of them to another.`);
  for (const { line } of [one, friend, other]) line.close();
} finally {
  world.kill(); closeSync(log);
  rmSync(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
