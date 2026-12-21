import { readFileSync } from 'node:fs';
import { createCanvas, ImageData } from '@napi-rs/canvas';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { celestialLightingAtCalendar, type CelestialLighting } from '../celestial-lighting.js';
import type { DirectionalCaster } from '../directional-shadows.js';
import { createReceiverCoverage, type ReceiverCoverageChannels } from '../receiver-coverage.js';
import { CelestialReceiverScene, mergeReceiverRgb, receiverMergeTables, type ReceiverComposeInputs, type ReceiverMergeTables } from '../receiver-lighting.js';
import type { TerrainArray } from '../terrain.js';
import { WorldLightingRenderer, type ReceiverPlaneCompositor } from '../world-lighting-renderer.js';
import { packReceiverTables, WebGPUReceiverDevice } from './receiver-compose.js';
import { RECEIVER_COMPOSE_WGSL, RECEIVER_COMPOSE_WORKGROUP, RECEIVER_TABLE_DIFFUSE_CONTACT, RECEIVER_TABLE_MOON, RECEIVER_TABLE_SUN } from './receiver-compose-shader.js';
import { WEBGPU_LIGHTING_KEY, WebGPUReceiverSession, webgpuLightingRequested } from './receiver-session.js';

afterEach(() => vi.unstubAllGlobals());

// ---------------------------------------------------------------------------
// A line-by-line f32 port of RECEIVER_COMPOSE_WGSL. The fake device below
// "executes" dispatches with it, and the exhaustive parity test bounds it.
const f = Math.fround;
const F_018 = f(0.18);
function roundHalfUp(value: number): number { return Math.min(255, Math.floor(f(Math.max(value, 0) + 0.5))); }
function emulateTexel(out: Uint8Array | Uint8ClampedArray, o: number, s: number, m: number, c: number, local: number,
  tables: Uint32Array, sunLight: Float32Array, moonLight: Float32Array): void {
  const diffuse = tables[RECEIVER_TABLE_DIFFUSE_CONTACT + c]!;
  let sunWeight = 0, moonWeight = 0, sun = 0, moon = 0;
  if (c === 0) { sun = tables[RECEIVER_TABLE_SUN + s]!; moon = tables[RECEIVER_TABLE_MOON + m]!; } else {
    const transmission = f(1 - f(f(f(c) / 255) * F_018));
    sunWeight = f(f(1 - f(f(s) / 255)) * transmission); moonWeight = f(f(1 - f(f(m) / 255)) * transmission);
  }
  for (let k = 0; k < 3; k++) {
    const shift = k * 8;
    let value = Math.max((diffuse >>> shift) & 255, (local >>> shift) & 255);
    if (c === 0) value = Math.max(value, (sun >>> shift) & 255, (moon >>> shift) & 255);
    else value = Math.max(value, roundHalfUp(f(sunLight[k]! * sunWeight)), roundHalfUp(f(moonLight[k]! * moonWeight)));
    out[o + k] = value;
  }
  out[o + 3] = 255;
}
function emulateCompose(width: number, height: number, sun: Uint8Array, moon: Uint8Array, contact: Uint8Array, local: Uint8Array,
  tables: Uint32Array, sunLight: Float32Array, moonLight: Float32Array, out: Uint8Array): void {
  const localWords = new Uint32Array(local.buffer, local.byteOffset, width * height);
  for (let i = 0; i < width * height; i++) emulateTexel(out, i * 4, sun[i]!, moon[i]!, contact[i]!, localWords[i]!, tables, sunLight, moonLight);
}

const skies = [
  celestialLightingAtCalendar({ continuousDay: 30, clockHours: 12, lunarProgress: .5, lunarIllumination: 1 }),
  celestialLightingAtCalendar({ continuousDay: 30, clockHours: 18.6, lunarProgress: .5, lunarIllumination: 1 }),
  celestialLightingAtCalendar({ continuousDay: 30, clockHours: 6.2, lunarProgress: .25, lunarIllumination: .6 }),
  celestialLightingAtCalendar({ continuousDay: 3.5, clockHours: 0, lunarProgress: 0, lunarIllumination: 1 }),
  celestialLightingAtCalendar({ continuousDay: 30, clockHours: 9, lunarProgress: .5, lunarIllumination: 1 }),
  // Interior ambient, and a synthetic sky where both sun and moon beat diffuse.
  { diffuse: { r: 255, g: 255, b: 255 }, sun: { illumination: { r: 0, g: 0, b: 0 } }, moon: { illumination: { r: 0, g: 0, b: 0 } } },
  { diffuse: { r: 40, g: 44, b: 52 }, sun: { illumination: { r: 211, g: 150, b: 97.5 } }, moon: { illumination: { r: 60, g: 71, b: 133 } } },
] as const;

describe('receiver compose kernel parity (f32 port of the WGSL)', () => {
  it('is bit-exact without contact and within one step with contact, for every coverage byte pair', () => {
    const width = 256, height = 256, count = width * height;
    const coverage = createReceiverCoverage(count);
    const local = new Uint8ClampedArray(count * 4);
    let offByOne = 0, contactChannels = 0;
    for (let skyIndex = 0; skyIndex < skies.length; skyIndex++) for (const moonSeed of [0, 101, 255]) {
      for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
        const i = y * width + x;
        coverage.sun[i] = x; coverage.contact[i] = y; coverage.moon[i] = (x * 37 + y * 11 + moonSeed) & 255;
        local.set([(x * 7 + y * 3 + moonSeed) & 255, (x * 5 + y * 13) & 127, (y * 9 + x) & 63, 255], i * 4);
      }
      const tables = receiverMergeTables(skies[skyIndex]! as Parameters<typeof receiverMergeTables>[0]);
      const expected = new Uint8ClampedArray(count * 4), actual = new Uint8Array(count * 4);
      mergeReceiverRgb(expected, local, coverage, tables, count);
      const light = (c: { r: number; g: number; b: number }) => new Float32Array([c.r, c.g, c.b]);
      emulateCompose(width, height, coverage.sun, coverage.moon, coverage.contact, new Uint8Array(local.buffer), packReceiverTables(tables),
        light(tables.sunLight), light(tables.moonLight), actual);
      let exactMismatches = 0, contactMax = 0;
      for (let i = 0; i < count; i++) for (let k = 0; k < 4; k++) {
        const delta = Math.abs(actual[i * 4 + k]! - expected[i * 4 + k]!);
        if (coverage.contact[i] === 0 || k === 3) { if (delta) exactMismatches++; } else { contactChannels++; contactMax = Math.max(contactMax, delta); if (delta) offByOne++; }
      }
      expect({ skyIndex, moonSeed, exactMismatches }).toEqual({ skyIndex, moonSeed, exactMismatches: 0 });
      expect(contactMax).toBeLessThanOrEqual(1);
    }
    // Recorded so a reviewer sees how often the f32 contact branch is not exact.
    expect(offByOne / contactChannels).toBeLessThan(0.01);
  });

  it('keeps the shader bindings and table layout in step with the uploader', () => {
    for (const binding of ['params', 'sunCoverage', 'moonCoverage', 'contactCoverage', 'localRgba', 'tables', 'output']) expect(RECEIVER_COMPOSE_WGSL).toContain(binding);
    expect(RECEIVER_COMPOSE_WGSL).toContain(`@workgroup_size(${RECEIVER_COMPOSE_WORKGROUP}, ${RECEIVER_COMPOSE_WORKGROUP})`);
    const tables = receiverMergeTables(skies[0] as Parameters<typeof receiverMergeTables>[0]);
    const packed = packReceiverTables(tables);
    expect(packed[RECEIVER_TABLE_SUN]! & 255).toBe(tables.sun[0]);
    expect(packed[RECEIVER_TABLE_DIFFUSE_CONTACT]! & 255).toBe(Math.round(tables.diffuse.r));
  });
});

// ---------------------------------------------------------------------------
const fixed: DirectionalCaster[] = Array.from({ length: 9 }, (_, index) => ({ owner: `tree-${index}`, worldX: 40 + (index % 3) * 70, worldY: 50 + Math.floor(index / 3) * 60,
  baseHeightSubunits: 0, heightSubunits: 6 + index, footprint: { left: -4, top: -3, right: 4, bottom: 3 }, contact: true }));
const localSource = (x: number, y: number) => ({ r: (x * 3 + y) & 255, g: (y * 2) & 127, b: (x + y * 5) & 63 });

describe('scene compose inputs', () => {
  it('match the Canvas raster exactly when merged on the CPU, without merging themselves', () => {
    let direct = 0;
    for (const sky of skies.slice(0, 5) as readonly CelestialLighting[]) {
      const gpuScene = new CelestialReceiverScene(4), cpuScene = new CelestialReceiverScene(4);
      gpuScene.prepareSplit(sky, fixed, [], 1); cpuScene.prepareSplit(sky, fixed, [], 1);
      const merges = gpuScene.diagnostics.rgbMerges;
      const inputs = gpuScene.composeInputsCached(1, -64, -64, 96, 80, 0, 4, localSource);
      expect(gpuScene.diagnostics.rgbMerges).toBe(merges);
      const reference = cpuScene.rasterizeCached(1, -64, -64, 96, 80, 0, 4, localSource);
      const composed = new Uint8ClampedArray(96 * 80 * 4);
      mergeReceiverRgb(composed, inputs.raster.local, inputs.coverage, inputs.tables, 96 * 80);
      expect(Buffer.from(composed).equals(Buffer.from(reference.pixels))).toBe(true);
      expect(inputs.coverage.contact.some((value) => value > 0)).toBe(true);
      direct += inputs.coverage.sun.filter((value) => value > 0).length + inputs.coverage.moon.filter((value) => value > 0).length;
    }
    expect(direct).toBeGreaterThan(1000);
  });

  it('change the input revision only when coverage, sky RGB or local bytes change, and merge on a later Canvas fallback', () => {
    const scene = new CelestialReceiverScene(4);
    scene.prepareSplit(skies[0], fixed, [], 1);
    const first = scene.composeInputsCached(1, 0, 0, 64, 64, 0, 4, localSource);
    expect(scene.composeInputsCached(1, 0, 0, 64, 64, 0, 4, localSource).inputRevision).toBe(first.inputRevision);
    scene.prepareSplit(skies[1], fixed, [], 1);
    const sky = scene.composeInputsCached(1, 0, 0, 64, 64, 0, 4, localSource), skyLocalVersion = sky.raster.localVersion;
    expect(sky.inputRevision).not.toBe(first.inputRevision); expect(sky.tables.revision).not.toBe(-1);
    const local = scene.composeInputsCached(2, 0, 0, 64, 64, 0, 4, localSource);
    expect(local.inputRevision).not.toBe(sky.inputRevision); expect(local.raster.localVersion).not.toBe(skyLocalVersion);
    // Fallback: the retained entry was never merged, so the Canvas path must merge it now.
    const merges = scene.diagnostics.rgbMerges;
    const raster = scene.rasterizeCached(2, 0, 0, 64, 64, 0, 4, localSource);
    expect(scene.diagnostics.rgbMerges).toBe(merges + 1);
    const expected = new Uint8ClampedArray(64 * 64 * 4);
    mergeReceiverRgb(expected, raster.local, local.coverage, local.tables, 64 * 64);
    expect(Buffer.from(raster.pixels).equals(Buffer.from(expected))).toBe(true);
    scene.rasterizeCached(2, 0, 0, 64, 64, 0, 4, localSource);
    expect(scene.diagnostics.rgbMerges).toBe(merges + 1);
  });

  it('keep the receiver-lighting source free of string keys', () => {
    expect(readFileSync(new URL('../receiver-lighting.ts', import.meta.url), 'utf8')).not.toMatch(/`|\.join\(|\bString\(|\.toString\(/);
  });
});

// ---------------------------------------------------------------------------
// Fake WebGPU: records every call, executes dispatches with the f32 port.
interface FakeBuffer { size: number; data: Uint8Array; destroyed: boolean; label?: string }
interface FakeTexture { width: number; height: number; data: Uint8Array; destroyed: boolean; destroy(): void; createView(): FakeTexture }
function fakeTexture(width: number, height: number): FakeTexture {
  const texture: FakeTexture = { width, height, data: new Uint8Array(width * height * 4), destroyed: false,
    destroy() { texture.destroyed = true; }, createView: () => texture };
  return texture;
}
function fakeGpu(options: { corrupt?: boolean; noAdapter?: boolean; pipelineError?: string; fallback?: boolean } = {}) {
  const calls = { writes: [] as { label?: string; bytes: number }[], dispatches: [] as [number, number][], submits: 0, maps: 0, copiesToCanvas: 0, probeReads: 0 };
  let lose: (info: { reason: string; message: string }) => void = () => undefined;
  const errorListeners: ((event: { error: { message: string } }) => void)[] = [];
  const device = {
    lost: new Promise<{ reason: string; message: string }>((resolve) => { lose = resolve; }),
    addEventListener: (_: string, listener: (event: { error: { message: string } }) => void) => errorListeners.push(listener),
    pushErrorScope: () => undefined,
    popErrorScope: async () => options.pipelineError === undefined ? null : { message: options.pipelineError },
    createShaderModule: ({ code }: { code: string }) => ({ code }),
    createComputePipelineAsync: async () => ({ getBindGroupLayout: () => ({}) }),
    createBuffer: ({ size, label }: { size: number; label?: string }): FakeBuffer & { destroy(): void; mapAsync(): Promise<void>; getMappedRange(): ArrayBuffer; unmap(): void } => {
      const buffer = { size, label, data: new Uint8Array(size), destroyed: false,
        destroy() { buffer.destroyed = true; }, async mapAsync() { calls.maps++; }, getMappedRange: () => buffer.data.slice().buffer, unmap() {} };
      return buffer;
    },
    createTexture: ({ size }: { size: { width: number; height: number } }) => fakeTexture(size.width, size.height),
    createBindGroup: ({ entries }: { entries: { binding: number; resource: { buffer: FakeBuffer } | FakeTexture }[] }) =>
      new Map(entries.map((entry) => [entry.binding, entry.resource])),
    createCommandEncoder: () => {
      let bound: Map<number, unknown> | null = null;
      return {
        beginComputePass: () => ({ setPipeline() {}, setBindGroup: (_: number, group: Map<number, unknown>) => { bound = group; },
          dispatchWorkgroups: (x: number, y: number) => {
            calls.dispatches.push([x, y]);
            const b = (binding: number) => (bound!.get(binding) as { buffer: FakeBuffer }).buffer.data;
            const params = b(0), words = new Uint32Array(params.buffer, 0, 2), floats = new Float32Array(params.buffer);
            const output = bound!.get(6) as FakeTexture;
            emulateCompose(words[0]!, words[1]!, b(1), b(2), b(3), b(4), new Uint32Array(b(5).buffer), floats.subarray(4, 7), floats.subarray(8, 11), output.data);
            if (options.corrupt) output.data[0] = output.data[0]! ^ 4;
          }, end() {} }),
        copyTextureToTexture: ({ texture: from }: { texture: FakeTexture }, { texture: to }: { texture: FakeTexture }) => { to.data.set(from.data); calls.copiesToCanvas++; },
        copyTextureToBuffer: ({ texture }: { texture: FakeTexture }, { buffer, bytesPerRow }: { buffer: FakeBuffer; bytesPerRow: number }) => {
          for (let y = 0; y < texture.height; y++) buffer.data.set(texture.data.subarray(y * texture.width * 4, (y + 1) * texture.width * 4), y * bytesPerRow);
        },
        finish: () => ({}),
      };
    },
    queue: {
      writeBuffer: (buffer: FakeBuffer, offset: number, data: ArrayBuffer, dataOffset: number, size: number) => {
        buffer.data.set(new Uint8Array(data, dataOffset, size), offset); calls.writes.push({ label: buffer.label, bytes: size });
      },
      submit: () => { calls.submits++; },
    },
    destroy: () => undefined,
  };
  const gpu = { requestAdapter: async () => options.noAdapter ? null : ({ info: { vendor: 'fake', architecture: 'test', isFallbackAdapter: options.fallback === true }, features: new Set(), requestDevice: async () => device }) };
  // Canvases: a WebGPU context whose current texture is retained, and a 2D bridge that copies it.
  const createCanvas = () => {
    const canvas = { width: 0, height: 0, texture: null as FakeTexture | null, image: new Uint8Array(0),
      getContext: (kind: string, settings?: CanvasRenderingContext2DSettings) => kind === 'webgpu' ? {
        configure() {}, unconfigure() {},
        getCurrentTexture: () => (canvas.texture?.width === canvas.width && canvas.texture.height === canvas.height ? canvas.texture : canvas.texture = fakeTexture(canvas.width, canvas.height)),
      } : { globalCompositeOperation: 'source-over',
        drawImage: (source: { texture: FakeTexture | null; image: Uint8Array }) => {
          canvas.image = (source.texture?.data ?? source.image).slice();
        },
        getImageData: () => {
          if (!settings?.willReadFrequently) throw new Error('Unexpected bridge readback');
          calls.probeReads++;
          return { data: canvas.image };
        } },
    };
    return canvas as unknown as HTMLCanvasElement;
  };
  return { gpu: gpu as unknown as GPU, calls, createCanvas, lose: (reason = 'unknown') => lose({ reason, message: '' }),
    error: (message: string) => errorListeners.forEach((listener) => listener({ error: { message } })) };
}
function inputsFor(width: number, height: number, tables: ReceiverMergeTables, coverage: ReceiverCoverageChannels, localVersion: number, inputRevision: number, coverageVersion = 1): ReceiverComposeInputs {
  const local = new Uint8ClampedArray(width * height * 4).fill(40);
  return { raster: { left: 0, top: 0, width, height, step: 4, pixels: new Uint8ClampedArray(width * height * 4), local, revision: 0, localVersion }, coverage, coverageVersion, tables, inputRevision };
}

describe('WebGPU receiver device and planes (fake device)', () => {
  it('passes the startup self-test through the bridge and reports why it is unavailable otherwise', async () => {
    const ok = fakeGpu();
    const created = await WebGPUReceiverDevice.create({ gpu: ok.gpu, createCanvas: ok.createCanvas });
    expect(created.reason).toBeNull();
    expect(created.device!.diagnostics.selfTest).toMatchObject({ texels: 4 * 65536, exactMismatches: 0 });
    expect(created.device!.diagnostics.selfTest!.contactMaxDelta).toBeLessThanOrEqual(1);
    expect(ok.calls.maps).toBe(4);
    expect(ok.calls.probeReads).toBe(1);
    expect((await WebGPUReceiverDevice.create({ gpu: undefined })).reason).toBe('webgpu_unsupported');
    expect((await WebGPUReceiverDevice.create({ gpu: fakeGpu({ noAdapter: true }).gpu })).reason).toBe('webgpu_no_adapter');
    // Software adapters are evidence only: refused unless explicitly allowed.
    const software = fakeGpu({ fallback: true });
    expect((await WebGPUReceiverDevice.create({ gpu: software.gpu, createCanvas: software.createCanvas })).reason).toBe('webgpu_fallback_adapter');
    const allowed = await WebGPUReceiverDevice.create({ gpu: software.gpu, createCanvas: software.createCanvas, allowFallbackAdapter: true });
    expect(allowed.reason).toBeNull(); expect(allowed.device!.diagnostics.fallbackAdapter).toBe(true);
    expect((await WebGPUReceiverDevice.create({ gpu: fakeGpu({ pipelineError: 'bad wgsl' }).gpu })).reason).toBe('webgpu_pipeline_invalid:bad wgsl');
    const corrupt = fakeGpu({ corrupt: true });
    expect((await WebGPUReceiverDevice.create({ gpu: corrupt.gpu, createCanvas: corrupt.createCanvas })).reason).toMatch(/^webgpu_parity_failed:exact=/);
  });

  it('uploads only what changed, dispatches the whole plane, never reads back and hands off once per change', async () => {
    const fake = fakeGpu();
    const { device } = await WebGPUReceiverDevice.create({ gpu: fake.gpu, createCanvas: fake.createCanvas, skipSelfTest: true });
    const planes = device!.planes();
    const width = 92, height = 60, coverage = createReceiverCoverage(width * height);
    coverage.sun.fill(30); coverage.contact[5] = 200;
    let tables = receiverMergeTables(skies[0] as Parameters<typeof receiverMergeTables>[0], 1);
    let inputs = inputsFor(width, height, tables, coverage, 1, 1);
    const first = planes.compose(0, inputs) as unknown as { image: Uint8Array };
    expect(fake.calls.dispatches).toEqual([[Math.ceil(width / 8), Math.ceil(height / 8)]]);
    const expected = new Uint8ClampedArray(width * height * 4);
    mergeReceiverRgb(expected, inputs.raster.local, coverage, tables, width * height);
    for (let i = 0; i < expected.length; i++) expect(Math.abs(first.image[i]! - expected[i]!)).toBeLessThanOrEqual(i >= 20 && i < 24 ? 1 : 0);
    const labels = () => fake.calls.writes.splice(0).map((write) => write.label);
    expect(labels().sort()).toEqual(['receiver-contact', 'receiver-local', 'receiver-moon', 'receiver-params', 'receiver-sun', 'receiver-tables']);
    // Unchanged: no GPU work at all.
    expect(planes.compose(0, inputs)).toBe(first);
    expect(fake.calls.submits).toBe(1); expect(device!.diagnostics.skippedUnchanged).toBe(1);
    // Sky only: tables and params, nothing per texel.
    tables = receiverMergeTables(skies[1] as Parameters<typeof receiverMergeTables>[0], 2);
    inputs = { ...inputs, tables, inputRevision: 2 };
    planes.compose(0, inputs);
    expect(labels().sort()).toEqual(['receiver-params', 'receiver-tables']);
    // Local only, changed in place on rows 10..12: only that band uploads.
    inputs.raster.local.fill(200, (10 * width + 3) * 4, (12 * width + 7) * 4);
    inputs = { ...inputs, raster: { ...inputs.raster, localVersion: 2 }, inputRevision: 3 };
    const banded = planes.compose(0, inputs) as unknown as { image: Uint8Array };
    expect(fake.calls.writes.map((write) => [write.label, write.bytes])).toEqual([['receiver-local', 3 * width * 4]]); labels();
    mergeReceiverRgb(expected, inputs.raster.local, coverage, tables, width * height);
    expect(banded.image.slice(10 * width * 4, 13 * width * 4)).toEqual(new Uint8Array(expected.slice(10 * width * 4, 13 * width * 4)));
    // A new local revision with identical bytes: nothing to upload, nothing to dispatch.
    inputs = { ...inputs, raster: { ...inputs.raster, localVersion: 3 }, inputRevision: 4 };
    planes.compose(0, inputs);
    expect(labels()).toEqual([]);
    expect(fake.calls.submits).toBe(3); expect(fake.calls.copiesToCanvas).toBe(3); expect(fake.calls.maps).toBe(0);
    expect(fake.calls.probeReads).toBe(0);
    expect(planes.bytes).toBeGreaterThan(width * height * 4);
    // A size change reallocates and re-uploads everything.
    planes.compose(0, inputsFor(width + 16, height, tables, createReceiverCoverage((width + 16) * height), 3, 4));
    expect(labels()).toHaveLength(6);
    planes.dispose(); expect(planes.usable).toBe(false); expect(planes.compose(0, inputs)).toBeNull();
  });

  it('latches Canvas when the rolling main-thread cost exceeds the budget', async () => {
    const fake = fakeGpu();
    const { device } = await WebGPUReceiverDevice.create({ gpu: fake.gpu, createCanvas: fake.createCanvas, skipSelfTest: true, budget: { milliseconds: -1, window: 3 } });
    const planes = device!.planes(), coverage = createReceiverCoverage(64);
    const tables = receiverMergeTables(skies[0] as Parameters<typeof receiverMergeTables>[0], 1);
    for (let i = 1; i <= 2; i++) expect(planes.compose(0, inputsFor(8, 8, tables, coverage, i, i))).not.toBeNull();
    expect(planes.compose(0, inputsFor(8, 8, tables, coverage, 3, 3))).toBeNull();
    expect(device!.diagnostics).toMatchObject({ state: 'failed', dispatches: 3 });
    expect(device!.diagnostics.reason).toMatch(/^webgpu_compose_over_budget:avg_ms=/);
  });

  it('latches device loss and validation errors so compose returns null for the Canvas merge', async () => {
    for (const trigger of ['lost', 'error'] as const) {
      const fake = fakeGpu();
      const { device } = await WebGPUReceiverDevice.create({ gpu: fake.gpu, createCanvas: fake.createCanvas, skipSelfTest: true });
      const planes = device!.planes(), states: string[] = [];
      device!.onStateChange((state, reason) => states.push(`${state}:${reason}`));
      const coverage = createReceiverCoverage(64);
      const tables = receiverMergeTables(skies[0] as Parameters<typeof receiverMergeTables>[0], 1);
      expect(planes.compose(0, inputsFor(8, 8, tables, coverage, 1, 1))).not.toBeNull();
      if (trigger === 'lost') { fake.lose('destroyed'); await Promise.resolve(); await Promise.resolve(); } else fake.error('out of memory');
      expect(planes.usable).toBe(false);
      expect(planes.compose(0, inputsFor(8, 8, tables, coverage, 2, 2))).toBeNull();
      expect(states).toEqual([trigger === 'lost' ? 'lost:webgpu_device_lost:destroyed' : 'failed:webgpu_error:out of memory']);
    }
  });
});

// ---------------------------------------------------------------------------
describe('world lighting renderer with a receiver compositor', () => {
  const terrain = { width: 40, height: 40, baseDatum: 0 } as TerrainArray;
  const sky = skies[1];
  function stubCompositor(): ReceiverPlaneCompositor & { calls: number; usable: boolean } {
    return { calls: 0, usable: true, bytes: 123, dispose: vi.fn(),
      compose(_level: number, inputs: ReceiverComposeInputs) {
        this.calls++;
        const { width, height } = inputs.raster, canvas = createCanvas(width, height), context = canvas.getContext('2d');
        const image = context.createImageData(width, height);
        mergeReceiverRgb(image.data, inputs.raster.local, inputs.coverage, inputs.tables, width * height);
        context.putImageData(image, 0, 0);
        return canvas as unknown as HTMLCanvasElement;
      } };
  }
  function draw(world: WorldLightingRenderer, lightmap: { receiverRevision: number; receiverRevisionForElevation(): number; writeReceiverPlane(p: Uint8ClampedArray): void }) {
    world.begin(sky, fixed, [], lightmap as never, 0, 0, 320, 180, 1);
    const target = createCanvas(320, 180), context = target.getContext('2d');
    context.fillStyle = '#c0c0c0'; context.fillRect(0, 0, 320, 180);
    world.compositeGround(context as unknown as CanvasRenderingContext2D, 1);
    return Buffer.from(context.getImageData(0, 0, 320, 180).data);
  }
  it('paints the same ground through the compositor, and falls back in place when it stops being usable', () => {
    vi.stubGlobal('document', { createElement: () => createCanvas(1, 1) });
    vi.stubGlobal('ImageData', ImageData);
    const lightmap = { receiverRevision: 1, receiverRevisionForElevation: () => 1,
      writeReceiverPlane: (pixels: Uint8ClampedArray) => { for (let i = 0; i < pixels.length; i += 4) pixels.set([(i >> 4) & 255, 20, 90, 255], i); } };
    const cpu = new WorldLightingRenderer(terrain), gpu = new WorldLightingRenderer(terrain), compositor = stubCompositor();
    gpu.attachReceiverCompositor(compositor);
    const reference = draw(cpu, lightmap);
    expect(draw(gpu, lightmap).equals(reference)).toBe(true);
    expect(compositor.calls).toBe(1); expect(gpu.gpuPlanes).toBe(1); expect(gpu.canvasPlanes).toBe(0);
    expect(gpu.scene.diagnostics.rgbMerges).toBe(0); expect(gpu.bytes).toBeGreaterThanOrEqual(123);
    compositor.usable = false;
    expect(draw(gpu, lightmap).equals(reference)).toBe(true);
    expect(gpu.canvasPlanes).toBe(1); expect(gpu.scene.diagnostics.rgbMerges).toBe(1);
    gpu.reset(); expect(compositor.dispose).toHaveBeenCalledTimes(1); expect(gpu.receiverCompositorActive).toBe(false);
  });
});

describe('WebGPU lighting opt-in', () => {
  it('is off by default and honours storage and the page query', () => {
    const storage = (value: string | null) => ({ getItem: (key: string) => key === WEBGPU_LIGHTING_KEY ? value : null });
    expect(webgpuLightingRequested(storage(null), '')).toBe(false);
    expect(webgpuLightingRequested(storage('1'), '')).toBe(false);
    expect(webgpuLightingRequested(storage('true'), '')).toBe(true);
    expect(webgpuLightingRequested(storage(null), '?webgpu-lighting=1')).toBe(true);
    expect(webgpuLightingRequested(storage('true'), '?webgpu-lighting=0')).toBe(false);
  });

  it('never loads the device module unless requested, and attaches planes once per renderer when ready', async () => {
    const load = vi.fn();
    const off = new WebGPUReceiverSession(() => false, load, vi.fn());
    const renderer = { attachReceiverCompositor: vi.fn() } as unknown as WorldLightingRenderer;
    off.attach(renderer); off.attach(renderer);
    expect(load).not.toHaveBeenCalled(); expect(off.status.state).toBe('off');
    const fake = fakeGpu(), report = vi.fn();
    const on = new WebGPUReceiverSession(() => true, async () => ({ WebGPUReceiverDevice: {
      create: () => WebGPUReceiverDevice.create({ gpu: fake.gpu, createCanvas: fake.createCanvas }) } as unknown as typeof WebGPUReceiverDevice }), report);
    on.attach(renderer);
    expect(on.status.state).toBe('loading');
    await vi.waitFor(() => expect(on.status.state).toBe('ready'));
    on.attach(renderer); on.attach(renderer);
    expect(renderer.attachReceiverCompositor).toHaveBeenCalledTimes(1);
    fake.lose('unknown'); await vi.waitFor(() => expect(on.status.state).toBe('lost'));
    expect(report).toHaveBeenLastCalledWith(expect.objectContaining({ state: 'lost' }));
    const unavailable = new WebGPUReceiverSession(() => true, async () => ({ WebGPUReceiverDevice: { create: async () => ({ device: null, reason: 'webgpu_no_adapter' }) } as unknown as typeof WebGPUReceiverDevice }), vi.fn());
    unavailable.attach(renderer);
    await vi.waitFor(() => expect(unavailable.status).toMatchObject({ state: 'unavailable', reason: 'webgpu_no_adapter' }));
    on.dispose(); expect(on.status.state).toBe('disposed');
  });
});
