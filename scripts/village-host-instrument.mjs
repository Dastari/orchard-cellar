import process from 'node:process';
// Instrument only the disposable archive prepared by village-host-run.sh.
import { readFileSync, writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const file = process.argv[2];
assert(process.cwd().startsWith('/tmp/orchard-village-host.') && file === 'packages/world/src/index.ts');
let src = readFileSync(file, 'utf8');
function patch(from, to, start = 'export const stepWorld =') {
  const i = src.indexOf(start);
  assert(i >= 0);
  const j = src.indexOf(from, i);
  assert(j >= 0, from);
  src = src.slice(0, j) + to + src.slice(j + from.length);
}
function span(label, begin, end, start) {
  patch(begin, `console.time('profile.${label}');\n${begin}`, start);
  patch(end, `console.timeEnd('profile.${label}');\n${end}`, `console.time('profile.${label}');`);
}
patch(
  'const clock =',
  "console.info('profile.begin '+ctx.timestamp.microsSinceUnixEpoch); console.time('profile.full'); const clock =",
);
patch(
  'const telemetryTimingSample = (clock.authorityTick + 1n) % TICK_TELEMETRY_LOG_TICKS === 0n;',
  'const telemetryTimingSample = true;',
);
patch("tickStageTiming(telemetryTimingSample, 'tick');", '');
patch("worldTimers.timeEnd('step_world.tick');", '', 'function finishTickTelemetry');
span('seed', 'reconcileGeneratedSurvivalResources(ctx, tickLiveMapRuntime);', 'const nextWorld =');
span('lamps', 'if(authorityTick%20n', 'recordTickRowTouch(updateCounters);');
span(
  'runtime',
  'const liveMapRuntime = spaceId ===',
  'if (spaceId === TOPSIDE_SPACE_ID) topsideLiveMapRuntime',
);
span('economy', 'const residents = tickResidentEconomy', 'const authoredDuty =');
span('encounters', 'stepOutdoorEncounters(ctx, authorityTick', 'stepHearthResourceRespawns(ctx, authorityTick');
span('respawns', 'stepHearthResourceRespawns(ctx, authorityTick', 'const occupiedNpcs =');
span('ambient', 'for (const snapshotNpc of occupiedNpcs)', 'stepTraversalHazards(ctx, authorityTick');
span('hazards', 'stepTraversalHazards(ctx, authorityTick', "tickStageTiming(telemetryTimingSample, 'npc', true);");
span('environment', 'recordObjectEnvironment(ctx);', 'const tickLifecycleHandlers');
span('handlers', 'const tickLifecycleHandlers', 'const telemetryTimingSample');
span('maintenance', 'runOneHertzTickMaintenance(ctx,', 'const wildlifeRegistry');
span('seedOnce', 'const tickLiveMapRuntime = liveIslandCollisionRuntime(ctx, tickMapHead);', 'const installedWorld =');
span('seedRuntime', 'const tickLiveMapRuntime = liveIslandCollisionRuntime(ctx, tickMapHead);', 'seedTopsideResourcesOnce(ctx, tickLiveMapRuntime);');
span(
  'generate',
  'const generated = runtime.generatedResources();',
  'if (generated.length === 0)',
  'function seedTopsideResourcesOnce',
);
span('backfill', "console.time('profile.seedOnce');", 'let environment =');
for (const anchor of [
  'if (activePresenceCount === 0n)',
  "tickStageTiming(telemetryTimingSample, 'npc', true);",
])
  patch(
    'finishTickTelemetry(authorityTick, updateCounters, obstacleCount);',
    `finishTickTelemetry(authorityTick, updateCounters, obstacleCount);
console.timeEnd('profile.full');
console.info('profile.end '+authorityTick+' '+calendarTick+' '+activePresenceCount);`,
    anchor,
  );
// At 20 Hz the 06:00-based game day has 18,000 ticks. Move the fixture
// to eleven seconds before the shared 18:00 shift end at atomic publication.
// The following ticks run at normal speed.
const pub = 'export const publishLiveMapWithChunks =';
span('prepare', 'const prepared = preparedLiveMapPublication', 'if (prepared !== null)', pub);
span('chunks', 'requireSameChunkAssetRevision', 'committed = true;', pub);
span('commit', 'if (prepared !== null) commitLiveMapSnapshot', 'if (committed) return;', pub);
patch(
  'if (committed) return;',
  `if (committed) {
const env=ctx.db.world_environment.id.find(0)!;
ctx.db.world_environment.id.update({...env,cropCalendarOffset:BigInt(AUTHORITY_TICKS_PER_DAY/2)-220n-ctx.db.world_clock.id.find(0)!.authorityTick});
return;
}`,
  pub,
);
const snapshot = 'function commitLiveMapSnapshot(';
span('plan', 'const existing =', 'const revision = currentRevision', snapshot);
span('head', 'const { document: canonical', 'afterHead?.();', snapshot);
span('history', 'const history = ctx.db.live_map_revision.insert', 'insertLegacyAdminAudit', snapshot);
span('shadow', 'commitWorldChunkShadow(ctx, chunks);', 'requireServableChunkPublication', pub);
span('validate', 'document = parseMapDocumentV3(', 'return document;', 'function validatedLiveMapDocument(');
writeFileSync(file, src);

function instrumentModule(path, spans) {
  src = readFileSync(path, 'utf8');
  for (const [label, begin, end] of spans) span(label, begin, end, 'export function');
  writeFileSync(path, src);
}
instrumentModule('packages/world/src/live-map-chunk-history.ts', [
  ['rebuild', 'const document = rebuildWorldChunkDocument', 'if (document.id'],
  ['historyCompare', 'if (stored.documentJson !== head.documentJson', '\n  }\n  return { ...head, verifyArchive };'],
]);
instrumentModule('packages/world/src/content/chunk-authority-runtime.ts', [
  ['blobRead', 'const bytes = readBlob(head.contentHash);', 'if (bytes === undefined)'],
  ['verify', 'chunk = verifyRuntimeChunk(', '} catch (error)'],
  ['collisionCopy', 'const bad = builder.add(', 'if (bad !== undefined)'],
  ['decode', 'const heads = new Map', 'const complete = issues.length'],
  ['compose', 'const composition = builder.compose', 'const { ground, water }'],
  ['digest', 'const digestIssue = chunkResourceDigestIssue', 'if (digestIssue'],
]);

instrumentModule('packages/sim/src/world-chunk.ts', [
  ['chunkHash', 'const digest = sha256(bytes.subarray(40));', 'const contentHash = hexDigest'],
  ['channelCopy', 'let offset = PREFIX_SIZE + jsonLength;', 'const header = { ...raw }'],
]);
