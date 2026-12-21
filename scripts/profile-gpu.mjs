/* global window, Blob */
/**
 * Reproducible GPU verification & gameplay benchmark runner for Orchard & Cellar's
 * island lighting, culling, scrolling, and exploration fog stack.
 *
 * Examples:
 *   # 1. Probe local graphics capability & browser renderer only:
 *   node scripts/profile-gpu.mjs --probe-only
 *
 *   # 2. Explicit hardware verification (refuses software fallback; exits 2 if unsupported):
 *   node scripts/profile-gpu.mjs --mode=hardware --out=/tmp/orchard-gpu-hw
 *
 *   # 3. Explicit measured software control (clearly tagged measured-software-control):
 *   node scripts/profile-gpu.mjs --mode=software --out=/tmp/orchard-gpu-sw
 *
 *   # 4. Native island fixtures instead of offline live-map archive:
 *   node scripts/profile-gpu.mjs --mode=software --source=native --out=/tmp/orchard-gpu-native
 *
 * Uses local isolated fixtures only (offline live-map.json archive or native island designs).
 * Never connects to a live world or external network.
 */
import { Buffer } from 'node:buffer';
import { execFileSync } from 'node:child_process';
import console from 'node:console';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import process from 'node:process';
import { URL } from 'node:url';
import {
  DEFAULT_SHARED_NODE_MODULES,
  HARDWARE_UNSUPPORTED_EXIT_CODE,
  chromiumLaunchOptions,
  longFrameStats,
  normalizeGpuMode,
  probeBrowserGraphics,
  probeHostGraphics,
  resolveDefaultLiveMapPath,
  resolveGeneratedAssetsDir,
  resolvePlaywrightModule,
  resolveSharedNodeModulesDir,
  round2,
  sharedNodeModulesPlugin,
  summarizeSeries,
} from './profile-gpu-capability.mjs';

const SCENARIO_DEFS = {
  'rest-fog': { moving: false, fog: true, description: 'Stationary camera with exploration fog + animated lights' },
  'scroll-fog': { moving: true, fog: true, description: 'Scrolling camera with exploration fog + animated lights' },
  'scroll-nofog': { moving: true, fog: false, description: 'Scrolling camera without exploration fog (fog-culling control)' },
};

function printUsage() {
  console.log(`Usage: node scripts/profile-gpu.mjs [options]

Options:
  --mode=hardware|software|auto   Renderer verification mode (default: hardware)
  --probe-only                    Check host graphics and browser renderer, then exit
  --out=<dir>                     Output directory for JSON reports and profiles
  --source=live-map|native        Fixture source (default: live-map if archive exists, else native)
  --map=<path>                    Path to offline live-map.json archive
  --islands=<list>                Comma-separated islands: cinderwake,willowharbour (default: both)
  --scenarios=<list>              Comma-separated scenarios: rest-fog,scroll-fog,scroll-nofog
  --frames=<n>                    Measured frames per scenario (default: 120)
  --warmup=<n>                    Warmup frames before timing (default: 20)
  --viewport=<WxH>                Canvas viewport size (default: 1920x1080)
  --zoom=<n>                      World zoom level, >= 2 (default: 2)
  --world-scale=1x|2x|native      UnifiedRenderer world scale policy (default: native)
  --software-backend=cpu|swiftshader  Software control backend (default: cpu)
  --backend=canvas|webgl          World pass backend to measure (default: canvas)
  --lighting=dynamic|classic|basic  Client lighting mode (default: dynamic)
  --at=<tileX,tileY>              Player position in tiles instead of the island default
  --compare                       Also diff WebGL against Canvas on the same frames
  --headed                        Launch visible Chrome window (useful on desktop GPU hosts)
  --extra-chrome-arg=<flag>       Pass an extra Chrome flag (repeatable)
  --no-cpuprofile                 Skip CDP V8 CPU profiling pass
  --screenshots                   Capture one PNG per scenario outside the timing loop
  --help                          Show this message
`);
}

function parseArgs(argv) {
  const opts = {
    mode: 'hardware',
    probeOnly: false,
    out: null,
    source: null,
    mapPath: null,
    islands: ['cinderwake', 'willowharbour'],
    scenarios: ['rest-fog', 'scroll-fog', 'scroll-nofog'],
    frames: 120,
    warmup: 20,
    viewportWidth: 1920,
    viewportHeight: 1080,
    zoom: 2,
    worldScale: 'native',
    softwareBackend: 'cpu',
    backend: 'canvas',
    lighting: 'dynamic',
    at: null,
    compare: false,
    headed: false,
    extraChromeArgs: [],
    cpuProfile: true,
    screenshots: false,
    help: false,
  };

  for (const arg of argv) {
    if (arg === '--help' || arg === '-h') opts.help = true;
    else if (arg === '--probe-only') opts.probeOnly = true;
    else if (arg === '--headed') opts.headed = true;
    else if (arg === '--no-cpuprofile') opts.cpuProfile = false;
    else if (arg === '--cpuprofile') opts.cpuProfile = true;
    else if (arg === '--compare') opts.compare = true;
    else if (arg === '--screenshots') opts.screenshots = true;
    else if (arg.startsWith('--mode=')) opts.mode = normalizeGpuMode(arg.slice(7));
    else if (arg.startsWith('--out=')) opts.out = arg.slice(6);
    else if (arg.startsWith('--source=')) opts.source = arg.slice(9);
    else if (arg.startsWith('--map=')) opts.mapPath = arg.slice(6);
    else if (arg.startsWith('--islands=')) {
      opts.islands = arg
        .slice(10)
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
    } else if (arg.startsWith('--scenarios=')) {
      opts.scenarios = arg
        .slice(12)
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
    } else if (arg.startsWith('--frames=')) opts.frames = Number(arg.slice(9));
    else if (arg.startsWith('--warmup=')) opts.warmup = Number(arg.slice(9));
    else if (arg.startsWith('--viewport=')) {
      const [w, h] = arg.slice(11).split('x').map(Number);
      if (!Number.isInteger(w) || !Number.isInteger(h) || w < 320 || h < 240) {
        throw new Error(`Invalid --viewport value "${arg.slice(11)}". Expected WxH (e.g. 1280x720).`);
      }
      opts.viewportWidth = w;
      opts.viewportHeight = h;
    } else if (arg.startsWith('--zoom=')) opts.zoom = Number(arg.slice(7));
    else if (arg.startsWith('--world-scale=')) opts.worldScale = arg.slice(14);
    else if (arg.startsWith('--software-backend=')) opts.softwareBackend = arg.slice(19);
    else if (arg.startsWith('--lighting=')) opts.lighting = arg.slice(11);
    else if (arg.startsWith('--at=')) opts.at = arg.slice(5).split(',').map(Number);
    else if (arg.startsWith('--backend=')) opts.backend = arg.slice(10);
    else if (arg.startsWith('--extra-chrome-arg=')) opts.extraChromeArgs.push(arg.slice(19));
    else throw new Error(`Unknown option: ${arg}`);
  }

  if (!Number.isInteger(opts.frames) || opts.frames < 10) {
    throw new Error(`--frames must be an integer >= 10 (got ${opts.frames})`);
  }
  if (!Number.isInteger(opts.warmup) || opts.warmup < 0) {
    throw new Error(`--warmup must be an integer >= 0 (got ${opts.warmup})`);
  }
  if (opts.backend !== 'canvas' && opts.backend !== 'webgl') {
    throw new Error(`Invalid --backend value "${opts.backend}". Expected canvas or webgl.`);
  }
  if (!['dynamic', 'classic', 'basic'].includes(opts.lighting)) {
    throw new Error(`Invalid --lighting value "${opts.lighting}". Expected dynamic, classic or basic.`);
  }
  if (opts.at && (opts.at.length !== 2 || !opts.at.every(Number.isFinite))) {
    throw new Error('Invalid --at value. Expected tileX,tileY (e.g. 693.5,202).');
  }
  if ((opts.compare || opts.backend === 'webgl') && opts.mode === 'software' && opts.softwareBackend === 'cpu') {
    throw new Error('Software WebGL needs --software-backend=swiftshader.');
  }
  for (const s of opts.scenarios) {
    if (!SCENARIO_DEFS[s]) {
      throw new Error(
        `Unknown scenario "${s}". Valid scenarios: ${Object.keys(SCENARIO_DEFS).join(', ')}`,
      );
    }
  }
  for (const island of opts.islands) {
    if (island !== 'cinderwake' && island !== 'willowharbour') {
      throw new Error(`Unknown island "${island}". Valid islands: cinderwake, willowharbour`);
    }
  }
  return opts;
}

async function importViteBuild() {
  try {
    return (await import('vite')).build;
  } catch {
    const sharedVite = resolve(DEFAULT_SHARED_NODE_MODULES, 'vite/dist/node/index.js');
    if (existsSync(sharedVite)) return (await import(sharedVite)).build;
    throw new Error(
      `Could not load vite. Set NODE_PATH=${DEFAULT_SHARED_NODE_MODULES} or install dependencies.`,
    );
  }
}

async function bundleHarness() {
  const build = await importViteBuild();
  const alias = ['sim', 'engine', 'ui', 'assets', 'auth', 'world-bindings', 'lifecycle-authoring']
    .flatMap((name) => {
      const root = resolve('packages', name);
      return Object.entries(JSON.parse(readFileSync(root + '/package.json', 'utf8')).exports ?? {})
        .filter(([, v]) => typeof v === 'string')
        .map(([key, v]) => ({
          find: '@orchard/' + name + key.slice(1),
          replacement: resolve(root, v),
        }));
    })
    .sort((a, b) => b.find.length - a.find.length);
  alias.unshift({
    find: /^@orchard\/engine\/(.+)$/,
    replacement: resolve('packages/engine/src/$1.ts'),
  });
  const result = await build({
    configFile: false,
    publicDir: false,
    logLevel: 'error',
    resolve: { alias },
    plugins: [sharedNodeModulesPlugin(resolveSharedNodeModulesDir())],
    build: {
      target: 'esnext',
      write: false,
      minify: false,
      rollupOptions: {
        input: 'scripts/profile-gpu-frame.js',
        output: { codeSplitting: false },
      },
    },
  });
  return result.output.find((chunk) => chunk.isEntry).code;
}

function summarizeWork(workSeries) {
  const summary = {};
  for (const [key, values] of Object.entries(workSeries)) {
    const stats = summarizeSeries(values);
    summary[key] = { mean: stats.mean, p95: stats.p95, max: stats.max };
  }
  return summary;
}

function summarizeStages(stageSeries, totalCostMean) {
  const stages = {};
  for (const [key, values] of Object.entries(stageSeries)) {
    const stats = summarizeSeries(values);
    stages[key] = {
      ...stats,
      sharePct: totalCostMean > 0 ? round2((stats.mean / totalCostMean) * 100) : 0,
    };
  }
  return stages;
}

const TOP_LEVEL_STAGE_KEYS = [
  'explorationObserve',
  'lightsAndOcclusion',
  'lightmapPrepare',
  'celestialPrepare',
  'groundAndAnimated',
  'groundLighting',
  'flatLighting',
  'painterBuild',
  'painterSort',
  'painterDraw',
  'explorationFog',
  'worldComposite',
];

function topBottlenecks(stageSummary, limit = 4) {
  return TOP_LEVEL_STAGE_KEYS.filter((k) => stageSummary[k])
    .map((k) => ({ stage: k, ...stageSummary[k] }))
    .sort((a, b) => b.mean - a.mean)
    .slice(0, limit);
}

async function sampleHardwareCdpGpuTrace(page, cdp, scenarioArgs) {
  const chunks = [];
  const onData = (event) => {
    if (Array.isArray(event.value)) chunks.push(...event.value);
  };
  cdp.on('Tracing.dataCollected', onData);
  const donePromise = new Promise((resolveDone) => {
    cdp.once('Tracing.tracingComplete', () => resolveDone());
  });
  await cdp.send('Tracing.start', {
    categories: 'gpu,viz,disabled-by-default-gpu.service',
    options: 'sampling-frequency=10000',
  });
  try {
    await page.evaluate((args) => window.runFramesOnly(args), { ...scenarioArgs, count: 30 });
  } finally {
    await cdp.send('Tracing.end');
    await donePromise;
    cdp.off('Tracing.dataCollected', onData);
  }
  const gpuDurationsMs = chunks
    .filter(
      (ev) =>
        ev &&
        ev.ph === 'X' &&
        typeof ev.dur === 'number' &&
        ev.dur > 0 &&
        /gpu|viz/i.test(String(ev.cat ?? '')) &&
        /SwapBuffers|DrawAndSwap|SubmitCompositorFrame|RasterTask|Flush/i.test(String(ev.name ?? '')),
    )
    .map((ev) => ev.dur / 1000);
  if (gpuDurationsMs.length === 0) {
    return { supported: false, reason: 'no_hardware_gpu_trace_events_recorded', eventsCollected: chunks.length };
  }
  return {
    supported: true,
    eventsCollected: chunks.length,
    gpuEventCount: gpuDurationsMs.length,
    gpuEventMs: summarizeSeries(gpuDurationsMs),
  };
}

function gitHeadCommit() {
  try {
    return execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  } catch {
    return null;
  }
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    printUsage();
    return;
  }

  const hostGraphics = probeHostGraphics();
  const playwrightModule = resolvePlaywrightModule();
  const { chromium } = await import(playwrightModule);
  const launchOpts = chromiumLaunchOptions(opts.mode, {
    headed: opts.headed,
    softwareBackend: opts.softwareBackend,
    extraArgs: opts.extraChromeArgs,
  });

  if (opts.out) mkdirSync(resolve(opts.out), { recursive: true });

  const browser = await chromium.launch(launchOpts);
  try {
    const browserVersion = browser.version();
    const verification = await probeBrowserGraphics(browser, { mode: opts.mode, hostGraphics });

    console.log('=== Graphics Verification ===');
    console.log('Status:   ', verification.summary);
    console.log('Chrome:   ', browserVersion);
    console.log('Host DRM: ', {
      platform: hostGraphics.platform,
      virtualization: hostGraphics.virtualization,
      drmNodes: hostGraphics.drmNodes,
      pciGpus: hostGraphics.pciGpus,
    });
    console.log('GPU Timer:', verification.gpuTimingSupport);
    if (verification.reasons.length > 0) {
      for (const reason of verification.reasons) console.log('  note:', reason);
    }

    const baseReport = {
      schemaVersion: 1,
      timestamp: new Date().toISOString(),
      commit: gitHeadCommit(),
      chrome: browserVersion,
      launchArgs: launchOpts.args,
      headed: opts.headed,
      hostGraphics,
      verification,
    };

    if (opts.mode === 'hardware' && !verification.hardwareVerified) {
      const refusalReport = {
        ...baseReport,
        refused: true,
        exitCode: HARDWARE_UNSUPPORTED_EXIT_CODE,
        remediation:
          'Hardware GPU verification refused software fallback. Run on a host with a physical GPU and accessible DRM/Metal/D3D11 driver, or run an explicit software control with: node scripts/profile-gpu.mjs --mode=software --out=/tmp/orchard-gpu-sw',
      };
      if (opts.out) {
        writeFileSync(
          resolve(opts.out, 'summary.json'),
          JSON.stringify(refusalReport, null, 2) + '\n',
        );
      }
      console.error(
        `\nREFUSED: Hardware GPU verification failed (${verification.verificationStatus}). Software fallback is forbidden in --mode=hardware.`,
      );
      console.error(refusalReport.remediation);
      process.exitCode = HARDWARE_UNSUPPORTED_EXIT_CODE;
      return;
    }

    if (opts.mode === 'software' && verification.verificationStatus === 'unexpected-hardware') {
      throw new Error(
        'Software control mode requested, but Chrome reported hardware acceleration. Refusing ambiguous control run.',
      );
    }

    if (opts.probeOnly) {
      if (opts.out) {
        writeFileSync(resolve(opts.out, 'probe.json'), JSON.stringify(baseReport, null, 2) + '\n');
      }
      return;
    }

    const assetsDir = resolveGeneratedAssetsDir();
    const resolvedMapPath = resolveDefaultLiveMapPath(opts.mapPath);
    const sourceKind =
      opts.source ?? (resolvedMapPath && existsSync(resolvedMapPath) ? 'live-map' : 'native');
    if (sourceKind === 'live-map' && (!resolvedMapPath || !existsSync(resolvedMapPath))) {
      throw new Error(
        `Offline live-map archive not found at "${opts.mapPath || resolvedMapPath}". Pass --map=<path> or --source=native.`,
      );
    }

    console.log(
      `\nBundling gameplay harness (source=${sourceKind}, assets=${assetsDir}, viewport=${opts.viewportWidth}x${opts.viewportHeight}, zoom=${opts.zoom}, frames=${opts.frames})...`,
    );
    const harnessCode = await bundleHarness();

    const page = await browser.newPage({
      viewport: { width: opts.viewportWidth, height: opts.viewportHeight },
      serviceWorkers: 'block',
    });
    const pageErrors = [];
    page.on('pageerror', (err) => {
      console.error('PAGE ERROR:', err);
      pageErrors.push(err.message);
    });

    await page.route('**/*', (route) => {
      const url = new URL(route.request().url());
      if (url.origin === 'https://fixture.invalid') {
        if (url.pathname === '/') {
          return route.fulfill({
            contentType: 'text/html',
            body: `<!doctype html><html style="margin:0;padding:0;background:#000"><body style="margin:0;padding:0;overflow:hidden"><canvas width="${opts.viewportWidth}" height="${opts.viewportHeight}"></canvas></body></html>`,
          });
        }
        if (/^\/generated\/[\w.-]+$/.test(url.pathname)) {
          return route.fulfill({
            path: resolve(assetsDir, url.pathname.slice(11)),
          });
        }
        if (url.pathname === '/fixtures/live-map.json' && resolvedMapPath) {
          return route.fulfill({
            contentType: 'application/json',
            path: resolvedMapPath,
          });
        }
      }
      pageErrors.push(`Blocked external request: ${url.href}`);
      return route.abort();
    });

    await page.goto('https://fixture.invalid/');
    await page.evaluate(async (code) => {
      await import(URL.createObjectURL(new Blob([code], { type: 'text/javascript' })));
    }, harnessCode);

    const cdp = await page.context().newCDPSession(page);
    if (opts.cpuProfile) await cdp.send('Profiler.enable');

    // Only collect hardware WebGL2 GPU timer probe when hardware verification succeeded
    // AND EXT_disjoint_timer_query_webgl2 is genuinely available on hardware.
    let hardwareWebglGpuTimer = {
      supported: false,
      reason: verification.gpuTimingSupport.webgl2DisjointTimerQuery.reason,
    };
    if (
      verification.hardwareVerified &&
      verification.gpuTimingSupport.webgl2DisjointTimerQuery.supported
    ) {
      const rawTimer = await page.evaluate(
        (args) => window.sampleWebglGpuTimer(args),
        { frames: 30, width: opts.viewportWidth, height: opts.viewportHeight },
      );
      hardwareWebglGpuTimer = rawTimer.supported
        ? {
            supported: true,
            completedSamples: rawTimer.completedSamples,
            disjointSamples: rawTimer.disjointSamples,
            gpuFrameMs: summarizeSeries(rawTimer.samples),
          }
        : rawTimer;
    }

    const results = [];
    for (const islandId of opts.islands) {
      const islandMeta = await page.evaluate(
        (args) => window.setupIsland(args),
        {
          islandId,
          source: sourceKind,
          viewportWidth: opts.viewportWidth,
          viewportHeight: opts.viewportHeight,
          zoom: opts.zoom,
          worldScale: opts.worldScale,
          backend: opts.backend,
          lighting: opts.lighting,
          at: opts.at,
        },
      );
      if (islandMeta.activeLayoutWidth < 320 || islandMeta.activeLayoutHeight < 240) {
        throw new Error(
          `World pass active layout (${islandMeta.activeLayoutWidth}x${islandMeta.activeLayoutHeight}) is unexpectedly small for viewport (${opts.viewportWidth}x${opts.viewportHeight}, zoom=${opts.zoom}).`,
        );
      }
      console.log(
        `\n=== Island: ${islandMeta.label} (${islandMeta.islandObjects} island objects / ${islandMeta.totalObjects} total, ${islandMeta.terrainWidth}x${islandMeta.terrainHeight}, layout=${islandMeta.activeLayoutWidth}x${islandMeta.activeLayoutHeight}@${islandMeta.integerScale}x, pass=${islandMeta.worldPassWidth}x${islandMeta.worldPassHeight}) ===`,
      );

      for (const scenarioName of opts.scenarios) {
        const scenarioDef = SCENARIO_DEFS[scenarioName];
        const raw = await page.evaluate(
          (args) => window.runScenario(args),
          {
            moving: scenarioDef.moving,
            fog: scenarioDef.fog,
            warmup: opts.warmup,
            count: opts.frames,
          },
        );

        const intervalStats = summarizeSeries(raw.intervals);
        const costStats = summarizeSeries(raw.costs);
        const longFrames = longFrameStats(raw.intervals, raw.costs);
        const stageSummary = summarizeStages(raw.stageSeries, costStats.mean);
        const workSummary = summarizeWork(raw.workSeries);
        const bottlenecks = topBottlenecks(stageSummary, 4);

        let topCpuFunctions = null;
        if (opts.cpuProfile) {
          await cdp.send('Profiler.start');
          await page.evaluate(
            (args) => window.runFramesOnly(args),
            {
              moving: scenarioDef.moving,
              fog: scenarioDef.fog,
              count: Math.max(30, Math.ceil(opts.frames / 2)),
            },
          );
          const { profile } = await cdp.send('Profiler.stop');
          topCpuFunctions = profile.nodes
            .filter((n) => n.hitCount > 0)
            .sort((a, b) => b.hitCount - a.hitCount)
            .slice(0, 10)
            .map((n) => ({
              functionName: n.callFrame.functionName || '(anonymous)',
              hitCount: n.hitCount,
            }));
          if (opts.out) {
            writeFileSync(
              resolve(opts.out, `${islandId}-${scenarioName}.cpuprofile`),
              JSON.stringify(profile),
            );
          }
        }

        // Only collect CDP GPU trace timings on verified hardware runs.
        let gpuTimings = {
          supported: false,
          reason: verification.gpuTimingSupport.cdpGpuTrace.reason,
        };
        if (verification.hardwareVerified && verification.gpuTimingSupport.cdpGpuTrace.supported) {
          gpuTimings = await sampleHardwareCdpGpuTrace(page, cdp, {
            moving: scenarioDef.moving,
            fog: scenarioDef.fog,
          });
        }

        if (opts.screenshots && opts.out) {
          const dataUrl = await page.evaluate(
            (args) => window.captureScenarioPng(args),
            { i: 24, moving: scenarioDef.moving, fog: scenarioDef.fog },
          );
          writeFileSync(
            resolve(opts.out, `${islandId}-${scenarioName}.png`),
            Buffer.from(dataUrl.split(',')[1], 'base64'),
          );
        }

        let backendComparison = null;
        if (opts.compare) {
          const frames = await page.evaluate(
            (args) => window.compareBackends(args),
            { moving: scenarioDef.moving, fog: scenarioDef.fog, png: opts.screenshots },
          );
          backendComparison = frames.map(({ images, ...frame }) => {
            for (const [kind, url] of Object.entries(images ?? {})) {
              if (!opts.out) continue;
              writeFileSync(
                resolve(opts.out, `${islandId}-${scenarioName}-f${frame.frame}-${kind}.png`),
                Buffer.from(url.split(',')[1], 'base64'),
              );
            }
            return frame;
          });
          await page.evaluate((args) => window.setupIsland(args), {
            islandId, source: sourceKind, viewportWidth: opts.viewportWidth, viewportHeight: opts.viewportHeight,
            zoom: opts.zoom, worldScale: opts.worldScale, backend: opts.backend, lighting: opts.lighting, at: opts.at,
          });
        }

        const scenarioRecord = {
          islandId,
          scenario: scenarioName,
          description: scenarioDef.description,
          moving: scenarioDef.moving,
          fog: scenarioDef.fog,
          frames: opts.frames,
          warmup: opts.warmup,
          verificationStatus: verification.verificationStatus,
          actualRendererClass: verification.actualRendererClass,
          hardwareVerified: verification.hardwareVerified,
          intervalMs: intervalStats,
          renderCostMs: costStats,
          longFrames,
          longTasks: {
            supported: raw.longTasksSupported,
            count: raw.longTasks.length,
            stats: summarizeSeries(raw.longTasks),
          },
          gpuTimings,
          stages: stageSummary,
          topBottlenecks: bottlenecks,
          work: workSummary,
          totals: raw.deltaTotals,
          topCpuFunctions,
          backend: opts.backend,
          lighting: opts.lighting,
          at: opts.at,
          backendComparison,
        };
        results.push(scenarioRecord);

        if (opts.out) {
          writeFileSync(
            resolve(opts.out, `${islandId}-${scenarioName}.json`),
            JSON.stringify(
              {
                ...scenarioRecord,
                rawIntervals: raw.intervals,
                rawCosts: raw.costs,
              },
              null,
              2,
            ) + '\n',
          );
        }

        const topStr = bottlenecks
          .slice(0, 3)
          .map((b) => `${b.stage}=${b.mean}ms(${b.sharePct}%)`)
          .join(', ');
        console.log(
          `  [${scenarioName}] interval p50/p95/p99/max=${intervalStats.p50}/${intervalStats.p95}/${intervalStats.p99}/${intervalStats.max}ms | cost p50/p95/p99/max=${costStats.p50}/${costStats.p95}/${costStats.p99}/${costStats.max}ms | longInt(>20/>25/>33.3/>50)=${longFrames.intervalOver20ms}/${longFrames.intervalOver25ms}/${longFrames.intervalOver33_3ms}/${longFrames.intervalOver50ms} | longCost(>16.7)=${longFrames.costOver16_7ms}`,
        );
        console.log(
          `    work: queue=${workSummary.depthQueueItems?.mean ?? 0}, mapObjs=${workSummary.mapObjectItems?.mean ?? 0}, lights=${workSummary.lightsTotal?.mean ?? 0} (flame=${workSummary.lightsFlame?.mean ?? 0}), drawImage=${round2((raw.deltaTotals.renderOperationCountersTotal.drawImageCalls ?? 0) / opts.frames)}/f, fogCrop=${workSummary.sightCropAreaRatio?.mean ?? 1}, lightRebuilds=${raw.deltaTotals.lightmapFieldRebuilds}, rgbMerges=${raw.deltaTotals.rgbMerges}`,
        );
        console.log(`    top stages: ${topStr}`);
        if (opts.backend === 'webgl') {
          console.log(
            `    gpu: draws=${workSummary.gpuDrawCalls.mean}/f, quads=${workSummary.gpuQuads.mean}/f, textures=${round2(workSummary.gpuTextureBytes.max / 1048576)} MiB, uploads/f=${round2((raw.workSeries.gpuTextureUploadsTotal.at(-1) - raw.workSeries.gpuTextureUploadsTotal[0]) / Math.max(1, opts.frames - 1))}`,
          );
        }
        for (const frame of backendComparison ?? []) {
          console.log(
            `    webgl vs canvas f${frame.frame}: mean=${round2(frame.mean)}, max=${frame.max}, pixels >2=${round2(frame.percentOver[2])}% >8=${round2(frame.percentOver[8])}% >32=${round2(frame.percentOver[32])}%`,
          );
        }
        if (topCpuFunctions?.length) {
          console.log(
            `    top CPU: ${topCpuFunctions
              .slice(0, 5)
              .map((f) => `${f.functionName}:${f.hitCount}`)
              .join(', ')}`,
          );
        }
      }
    }

    if (pageErrors.length > 0) {
      throw new Error(`Browser page errors encountered:\n${pageErrors.join('\n')}`);
    }

    const fullReport = {
      ...baseReport,
      fixture: {
        sourceKind,
        mapPath: sourceKind === 'live-map' ? resolvedMapPath : null,
        assetsDir,
        viewport: { width: opts.viewportWidth, height: opts.viewportHeight },
        zoom: opts.zoom,
        worldScale: opts.worldScale,
        frames: opts.frames,
        warmup: opts.warmup,
      },
      hardwareWebglGpuTimer,
      results,
    };
    if (opts.out) {
      writeFileSync(resolve(opts.out, 'summary.json'), JSON.stringify(fullReport, null, 2) + '\n');
      console.log(`\nWrote benchmark report to ${resolve(opts.out, 'summary.json')}`);
    }
  } finally {
    await browser.close();
  }
}

await main();
