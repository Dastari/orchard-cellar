// Browser page for scripts/webgpu-receiver-compose-browser.ts. Real WebGPU
// dispatch: startup self-test, scene-level parity through the production
// bridge, and a per-update cost comparison against the Canvas merge path.
// Readbacks here are measurement only; the frame path never reads back.
import { celestialLightingAtCalendar, type CelestialLighting } from '../packages/engine/src/celestial-lighting.js';
import type { DirectionalCaster } from '../packages/engine/src/directional-shadows.js';
import { CelestialReceiverScene } from '../packages/engine/src/receiver-lighting.js';
import { WebGPUReceiverDevice, type WebGPUReceiverDiagnostics } from '../packages/engine/src/webgpu/receiver-compose.js';

const STEP = 4;
/** Receiver planes at minimum zoom (2) for common CSS viewports, using the
 * renderer's window rule: (ceil(view / 64) + 3) * 64 / 4. */
export const ZOOMED_OUT_PLANES = [
  { name: '1920x1080 css @ zoom 2', width: 288, height: 192 },
  { name: '2560x1440 css @ zoom 2', width: 368, height: 240 },
  { name: '3840x2160 css @ zoom 2', width: 528, height: 320 },
] as const;

function casters(width: number, height: number): DirectionalCaster[] {
  const result: DirectionalCaster[] = [];
  for (let y = 40; y < height * STEP - 40; y += 72) for (let x = 30; x < width * STEP - 30; x += 64) {
    const index = result.length;
    result.push({ owner: `tree-${index}`, worldX: x + (index * 17) % 23, worldY: y + (index * 29) % 19, baseHeightSubunits: 0,
      heightSubunits: 5 + (index % 7), footprint: { left: -4, top: -3, right: 4, bottom: 3 }, contact: index % 3 !== 0 });
  }
  return result;
}
function localWriter(width: number, height: number, seed: number, flicker = 1) {
  const source = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const i = (y * width + x) * 4, dx = x - width / 2 - seed, dy = y - height / 2;
    // A campfire-sized glow (12 tiles = 48 texels at four pixels each).
    const glow = Math.max(0, 255 - Math.hypot(dx, dy) * 3) * (Math.abs(dy) < 24 && Math.abs(dx) < 48 ? flicker : 1);
    source[i] = glow; source[i + 1] = glow * 0.72; source[i + 2] = glow * 0.4; source[i + 3] = 255;
  }
  return { write: (pixels: Uint8ClampedArray) => pixels.set(source) };
}
const skies: CelestialLighting[] = [
  celestialLightingAtCalendar({ continuousDay: 30, clockHours: 9, lunarProgress: .5, lunarIllumination: 1 }),
  celestialLightingAtCalendar({ continuousDay: 30, clockHours: 17.2, lunarProgress: .5, lunarIllumination: 1 }),
  celestialLightingAtCalendar({ continuousDay: 30, clockHours: 6.2, lunarProgress: .25, lunarIllumination: .6 }),
  celestialLightingAtCalendar({ continuousDay: 30, clockHours: 21, lunarProgress: .5, lunarIllumination: 1 }),
];
const nudged = (sky: CelestialLighting, delta: number): CelestialLighting => ({ ...sky, diffuse: { ...sky.diffuse, r: Math.max(0, Math.min(255, sky.diffuse.r + delta)) } });

function percentile(values: number[], p: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))] ?? 0;
}

export interface ParityResult { plane: string; sky: number; texels: number; exactMismatches: number; contactMaxDelta: number; contactOffByOne: number; contactTexels: number }
export interface CostResult {
  /** sky: one RGB step; local: the whole local field moves; flicker: one light's 48-row band changes. */
  plane: string; update: 'sky' | 'local' | 'flicker'; iterations: number;
  canvas: { mainMedianMs: number; mainP95Ms: number; endToEndMsPerUpdate: number };
  webgpu: { mainMedianMs: number; mainP95Ms: number; endToEndMsPerUpdate: number; submitMsPerUpdate: number; bridgeMsPerUpdate: number };
}
export interface BrowserReport {
  userAgent: string; reason: string | null; diagnostics: WebGPUReceiverDiagnostics | null;
  parity: ParityResult[]; cost: CostResult[]; passed: boolean;
  /** What the shipped session would do on this browser (no overrides). */
  productionDefaults?: { usable: boolean; reason: string | null };
}
async function productionDefaults(): Promise<{ usable: boolean; reason: string | null }> {
  const created = await WebGPUReceiverDevice.create();
  const result = { usable: created.device?.usable === true, reason: created.reason };
  created.device?.dispose();
  return result;
}

function target(width: number, height: number) {
  const canvas = document.createElement('canvas'); canvas.width = width * STEP; canvas.height = height * STEP;
  const context = canvas.getContext('2d')!;
  context.fillStyle = '#9a9a9a'; context.fillRect(0, 0, canvas.width, canvas.height);
  return { canvas, context };
}

/** Startup only: does the device come up, or fail closed with a reason? */
export async function startupOnly(): Promise<{ usable: boolean; reason: string | null; selfTest: WebGPUReceiverDiagnostics['selfTest'] }> {
  const created = await WebGPUReceiverDevice.create({ allowFallbackAdapter: true });
  const result = { usable: created.device?.usable === true, reason: created.reason, selfTest: created.device?.diagnostics.selfTest ?? null };
  created.device?.dispose();
  return result;
}

export async function run(options: { iterations?: number } = {}): Promise<BrowserReport> {
  const iterations = options.iterations ?? 120;
  // Software adapter allowed for evidence; the budget guard is disabled so the
  // whole matrix is measured even where the GPU path would latch Canvas.
  const created = await WebGPUReceiverDevice.create({ allowFallbackAdapter: true, budget: { milliseconds: Infinity, window: 1 } });
  const report: BrowserReport = { userAgent: navigator.userAgent, reason: created.reason, diagnostics: created.device?.diagnostics ?? null, parity: [], cost: [], passed: false };
  const device = created.device;
  if (device === null) return report;
  // Scene-level parity through the production path (compose -> bridge).
  for (const plane of ZOOMED_OUT_PLANES) {
    const scene = new CelestialReceiverScene(4), planes = device.planes(), bodies = casters(plane.width, plane.height);
    for (let index = 0; index < skies.length; index++) {
      scene.prepareSplit(skies[index]!, bodies, [], 1);
      const local = localWriter(plane.width, plane.height, index * 9);
      const inputs = scene.composeInputsCached(index, 0, 0, plane.width, plane.height, 0, STEP, local);
      const bridge = planes.compose(0, inputs);
      if (bridge === null) { report.reason = device.diagnostics.reason; return report; }
      const actual = (bridge.getContext('2d') as CanvasRenderingContext2D).getImageData(0, 0, plane.width, plane.height).data;
      const expected = scene.rasterizeCached(index, 0, 0, plane.width, plane.height, 0, STEP, local).pixels;
      const result: ParityResult = { plane: plane.name, sky: index, texels: plane.width * plane.height, exactMismatches: 0, contactMaxDelta: 0, contactOffByOne: 0, contactTexels: 0 };
      for (let i = 0; i < result.texels; i++) {
        const contact = inputs.coverage.contact[i]! > 0;
        if (contact) result.contactTexels++;
        for (let k = 0; k < 4; k++) {
          const delta = Math.abs(actual[i * 4 + k]! - expected[i * 4 + k]!);
          if (delta === 0) continue;
          if (!contact || k === 3) result.exactMismatches++; else { result.contactOffByOne++; result.contactMaxDelta = Math.max(result.contactMaxDelta, delta); }
        }
      }
      report.parity.push(result);
    }
    planes.dispose();
  }
  // Per-update cost. Each iteration changes one input so both paths must redo
  // the plane, then multiplies it into a world-sized 2D target as the painter does.
  for (const plane of ZOOMED_OUT_PLANES) for (const update of ['sky', 'local', 'flicker'] as const) {
    const bodies = casters(plane.width, plane.height);
    const measure = async (gpu: boolean) => {
      const scene = new CelestialReceiverScene(4), planes = device.planes(), { context } = target(plane.width, plane.height);
      const upload = document.createElement('canvas'); upload.width = plane.width; upload.height = plane.height;
      const uploadContext = upload.getContext('2d')!, image = new ImageData(plane.width, plane.height);
      const locals = update === 'flicker' ? [localWriter(plane.width, plane.height, 0, 1), localWriter(plane.width, plane.height, 0, 0.82)]
        : [localWriter(plane.width, plane.height, 0), localWriter(plane.width, plane.height, 12)];
      const times: number[] = [];
      const diagnostics = device.diagnostics;
      const step = (i: number) => {
        scene.prepareSplit(update === 'sky' ? nudged(skies[0]!, i % 2) : skies[0]!, bodies, [], 1);
        const revision = update === 'sky' ? 0 : i, local = locals[update === 'sky' ? 0 : i % 2]!;
        const started = performance.now();
        let source: CanvasImageSource;
        if (gpu) {
          const inputs = scene.composeInputsCached(revision, 0, 0, plane.width, plane.height, 0, STEP, local);
          const bridge = planes.compose(0, inputs);
          if (bridge === null) throw new Error(device.diagnostics.reason ?? 'webgpu_compose_failed');
          source = bridge;
        } else {
          const raster = scene.rasterizeCached(revision, 0, 0, plane.width, plane.height, 0, STEP, local);
          image.data.set(raster.pixels); uploadContext.putImageData(image, 0, 0); source = upload;
        }
        context.globalCompositeOperation = 'multiply'; context.imageSmoothingEnabled = true;
        context.drawImage(source, 0, 0, plane.width * STEP, plane.height * STEP);
        return performance.now() - started;
      };
      for (let i = 0; i < 10; i++) step(i);
      context.getImageData(0, 0, 1, 1);
      await device.device.queue.onSubmittedWorkDone();
      const started = performance.now(), submitBefore = diagnostics.submitMs, bridgeBefore = diagnostics.bridgeMs;
      for (let i = 10; i < iterations + 10; i++) times.push(step(i));
      const submitMsPerUpdate = (diagnostics.submitMs - submitBefore) / iterations, bridgeMsPerUpdate = (diagnostics.bridgeMs - bridgeBefore) / iterations;
      // Benchmark-only sync point: drain GPU work and the 2D canvas.
      if (gpu) await device.device.queue.onSubmittedWorkDone();
      context.getImageData(0, 0, 1, 1);
      const endToEnd = (performance.now() - started) / iterations;
      planes.dispose();
      return { mainMedianMs: percentile(times, .5), mainP95Ms: percentile(times, .95), endToEndMsPerUpdate: endToEnd, submitMsPerUpdate, bridgeMsPerUpdate };
    };
    const { submitMsPerUpdate: _s, bridgeMsPerUpdate: _b, ...canvas } = await measure(false);
    void _s; void _b;
    const webgpu = await measure(true);
    report.cost.push({ plane: plane.name, update, iterations, canvas, webgpu });
  }
  report.diagnostics = device.diagnostics;
  report.productionDefaults = await productionDefaults();
  report.passed = device.usable && report.parity.every((result) => result.exactMismatches === 0 && result.contactMaxDelta <= 1);
  device.dispose();
  return report;
}
