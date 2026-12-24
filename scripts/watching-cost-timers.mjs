// Timers and one lever for `watching-cost-run.sh`. Changes only the disposable copy of the module it is pointed at.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import process from 'node:process';

function once(source, from, to) {
  assert.equal(source.split(from).length, 2, `watching_cost_seam_unexpected: ${from}`);
  return source.replace(from, () => to);
}
export function timedWatching(source) {
  return `${once(source, 'export function watchTick(', 'function untimedWatchTick(')}
export function watchTick(...given: Parameters<typeof untimedWatchTick>): Watch {
  const watch = untimedWatchTick(...given);
  const timed = <Asked extends unknown[], Told>(label: string, step: (...asked: Asked) => Told) => (...asked: Asked): Told => {
    console.time(label);
    try { return step(...asked); } finally { console.timeEnd(label); }
  };
  return { ...watch, settleCovers: timed('watching.covers', watch.settleCovers), look: timed('watching.look', watch.look) };
}
`;
}
export function timedTick(source, owner) {
  let out = once(source, 'const telemetryTimingSample = (clock.authorityTick + 1n) % TICK_TELEMETRY_LOG_TICKS === 0n;', 'const telemetryTimingSample = true;');
  // What a timer itself costs: once each tick.
  out = once(out, '    watch.settleCovers();\n', `    console.time('watching.empty'); console.timeEnd('watching.empty');
    console.info('watching.people ' + outdoorPlayers.length);
    watch.settleCovers();
`);
  out = once(out, "  if (productionAuthEnabled()\n", '  if (true\n');
  assert.match(owner, /^[0-9a-f]{64}$/u);
  return `${out}
// ---- only in the disposable copy that scripts/watching-cost-run.sh publishes ----
export const watchingTrial = spacetimedb.reducer({ tileX: t.u32(), tileY: t.u32() }, (ctx, { tileX, tileY }) => {
  const environment = ctx.db.world_environment.id.find(0)!, clock = ctx.db.world_clock.id.find(0)!;
  // An hour before midnight, so that every lamp counts and shy animals of the night are about.
  if (tileX === 0) { ctx.db.world_environment.id.update({ ...environment, cropCalendarOffset: BigInt(Math.floor(AUTHORITY_TICKS_PER_DAY * 17 / 24)) - clock.authorityTick }); return; }
  const player = ctx.db.player_position.identity.find(ctx.sender); if (player === null) throw new SenderError('watching_trial_nobody');
  teleportPlayer(ctx, player, TOPSIDE_SPACE_ID, (tileX + .5) * TILE_SIZE_FIXED, (tileY + .5) * TILE_SIZE_FIXED);
});
`;
}
export function openSignIn(source, owner) {
  const out = once(source, "export const OIDC_CLIENT_IDS: readonly string[] = ['orchard-web', 'orchard-studio'];", 'export const OIDC_CLIENT_IDS: readonly string[] = [];');
  return once(out, 'export const BOOTSTRAP_OWNER_IDENTITIES: readonly string[] = [\n', `export const BOOTSTRAP_OWNER_IDENTITIES: readonly string[] = ['${owner}',\n`);
}
if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  assert(process.cwd().startsWith('/tmp/orchard-watching-cost.'), 'watching_cost_only_in_its_own_directory');
  const [directory, owner] = process.argv.slice(2), change = (name, how) => writeFileSync(`${directory}/${name}`, how(readFileSync(`${directory}/${name}`, 'utf8'), owner));
  change('watching.ts', timedWatching); change('index.ts', timedTick); change('auth-policy.ts', openSignIn);
}
