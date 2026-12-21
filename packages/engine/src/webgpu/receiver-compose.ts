import { createReceiverCoverage, type ReceiverCoverageChannels } from '../receiver-coverage.js';
import { mergeReceiverRgb, receiverMergeTables, type ReceiverComposeInputs, type ReceiverMergeTables } from '../receiver-lighting.js';
import type { ReceiverPlaneCompositor } from '../world-lighting-renderer.js';
import {
  RECEIVER_COMPOSE_WGSL, RECEIVER_COMPOSE_WORKGROUP, RECEIVER_TABLE_DIFFUSE_CONTACT, RECEIVER_TABLE_MOON, RECEIVER_TABLE_SUN, RECEIVER_TABLE_WORDS,
} from './receiver-compose-shader.js';

/** Largest plane accepted; matches the scene's raster bound (4,194,304 texels
 * is rejected there, and 16 MiB of RGBA is the raster budget). */
const MAX_TEXELS = 2_097_152;
/** Retained planes per renderer (one per receiver elevation in use). */
const MAX_SLOTS = 8;
const PARAMS_BYTES = 48;
// WebGPU spec flag values; TypeScript's DOM lib declares the types only, and
// node tests run without the browser globals.
const BUFFER = { MAP_READ: 0x1, COPY_DST: 0x8, UNIFORM: 0x40, STORAGE: 0x80 } as const;
const TEXTURE = { COPY_SRC: 0x1, COPY_DST: 0x2, STORAGE_BINDING: 0x8, RENDER_ATTACHMENT: 0x10 } as const;
const MAP_READ = 0x1;

export type WebGPUReceiverState = 'ready' | 'lost' | 'failed' | 'disposed';

export interface WebGPUReceiverDiagnostics {
  state: WebGPUReceiverState;
  reason: string | null;
  adapter: string;
  fallbackAdapter: boolean;
  /** Startup self-test against the Canvas merge (one readback, never per frame). */
  selfTest: { texels: number; exactMismatches: number; contactMaxDelta: number; contactOffByOne: number } | null;
  dispatches: number;
  skippedUnchanged: number;
  coverageUploads: number;
  localUploads: number;
  tableUploads: number;
  uploadedBytes: number;
  /** Main-thread milliseconds spent encoding, uploading and submitting. */
  submitMs: number;
  /** Main-thread milliseconds in the WebGPU canvas -> 2D bridge copy. A large
   * value means the browser waited for GPU work (software adapters do). */
  bridgeMs: number;
}

interface Slot {
  width: number; height: number;
  readonly canvas: HTMLCanvasElement | OffscreenCanvas;
  readonly context: GPUCanvasContext;
  texture: GPUTexture; sun: GPUBuffer; moon: GPUBuffer; contact: GPUBuffer; local: GPUBuffer;
  readonly tables: GPUBuffer; readonly params: GPUBuffer;
  bindGroup: GPUBindGroup;
  coverage: ReceiverCoverageChannels | null; coverageVersion: number;
  localArray: Uint8ClampedArray | null; localVersion: number;
  /** Last uploaded local RGBA words, so a local change uploads only its dirty row band. */
  localShadow: Uint32Array | null;
  tableRevision: number; tableIdentity: ReceiverMergeTables | null;
  inputRevision: number;
  /** Canvas 2D copy of the presented texture, so every later drawImage is an
   * ordinary 2D source (one GPU-side handoff per change, not per draw). */
  readonly bridge: HTMLCanvasElement | OffscreenCanvas;
  readonly bridgeContext: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
  used: number;
}

export interface WebGPUReceiverOptions {
  /** Defaults to globalThis.navigator.gpu. */
  readonly gpu?: GPU | undefined;
  /** Canvas factory (tests); defaults to document.createElement('canvas'). */
  readonly createCanvas?: () => HTMLCanvasElement | OffscreenCanvas;
  /** Skip the startup readback parity check (tests only). */
  readonly skipSelfTest?: boolean;
  /** Software (fallback) adapters such as SwiftShader are refused unless
   * this is set: they are functional evidence only, never a frame-time win. */
  readonly allowFallbackAdapter?: boolean;
  /** Rolling main-thread budget per composed plane; see COMPOSE_BUDGET. */
  readonly budget?: { readonly milliseconds: number; readonly window: number };
}

/** The Canvas merge plus putImageData costs about 1-3 ms per changed
 * zoomed-out plane. If uploads, submission and the bridge average more than
 * this over the window, the GPU path is not paying for itself here (upload
 * backpressure, a starved GPU process) and the session latches Canvas. */
export const COMPOSE_BUDGET = { milliseconds: 2, window: 32 } as const;

function defaultCanvas(): HTMLCanvasElement | OffscreenCanvas {
  if (typeof document !== 'undefined') return document.createElement('canvas');
  return new OffscreenCanvas(1, 1);
}

/** Pack the exact CPU tables into one RGB word per entry (clamped like Uint8ClampedArray). */
export function packReceiverTables(tables: ReceiverMergeTables, out = new Uint32Array(RECEIVER_TABLE_WORDS)): Uint32Array {
  const pack = (source: Float64Array, value: number) => {
    const r = Math.min(255, Math.max(0, source[value * 3]!)), g = Math.min(255, Math.max(0, source[value * 3 + 1]!)), b = Math.min(255, Math.max(0, source[value * 3 + 2]!));
    return (r | (g << 8) | (b << 16)) >>> 0;
  };
  for (let value = 0; value < 256; value++) {
    out[RECEIVER_TABLE_SUN + value] = pack(tables.sun, value);
    out[RECEIVER_TABLE_MOON + value] = pack(tables.moon, value);
    out[RECEIVER_TABLE_DIFFUSE_CONTACT + value] = pack(tables.diffuseContact, value);
  }
  return out;
}

/**
 * One WebGPU device and compute pipeline per session, shared by every
 * renderer's planes. Creation is asynchronous and verifies the kernel once
 * against the Canvas merge; per-frame work is synchronous, write-only and
 * never maps or reads GPU memory.
 */
export class WebGPUReceiverDevice {
  readonly diagnostics: WebGPUReceiverDiagnostics;
  private readonly listeners = new Set<(state: WebGPUReceiverState, reason: string | null) => void>();
  private readonly tableScratch = new Uint32Array(RECEIVER_TABLE_WORDS);
  private readonly paramScratch = new Float32Array(PARAMS_BYTES / 4);
  private readonly paramWords = new Uint32Array(this.paramScratch.buffer);
  private readonly tail = new Uint8Array(4);
  private readonly recentCosts: Float64Array;
  private recentCursor = 0;
  private recentCount = 0;
  private recentTotal = 0;
  private constructor(readonly device: GPUDevice, readonly pipeline: GPUComputePipeline, info: GPUAdapterInfo | undefined,
    readonly createCanvas: () => HTMLCanvasElement | OffscreenCanvas, private readonly budget: { readonly milliseconds: number; readonly window: number }) {
    this.recentCosts = new Float64Array(Math.max(1, budget.window));
    this.diagnostics = { state: 'ready', reason: null, adapter: [info?.vendor, info?.architecture, info?.device].filter(Boolean).join(' ') || 'unknown',
      fallbackAdapter: info?.isFallbackAdapter === true, selfTest: null, dispatches: 0, skippedUnchanged: 0,
      coverageUploads: 0, localUploads: 0, tableUploads: 0, uploadedBytes: 0, submitMs: 0, bridgeMs: 0 };
    device.lost.then((lost) => {
      if (this.diagnostics.state === 'disposed') return;
      this.latch('lost', `webgpu_device_lost:${lost.reason}${lost.message ? ':' + lost.message : ''}`);
    }, () => undefined);
    device.addEventListener('uncapturederror', (event) => {
      const message = (event as GPUUncapturedErrorEvent).error?.message ?? 'unknown';
      this.latch('failed', `webgpu_error:${message}`);
    });
  }
  /** Resolves null (with a reason) whenever WebGPU cannot be used; never throws. */
  static async create(options: WebGPUReceiverOptions = {}): Promise<{ device: WebGPUReceiverDevice | null; reason: string | null }> {
    const gpu = options.gpu ?? (typeof navigator === 'undefined' ? undefined : (navigator as Navigator & { gpu?: GPU }).gpu);
    if (gpu === undefined) return { device: null, reason: 'webgpu_unsupported' };
    let device: GPUDevice | undefined;
    try {
      const adapter = await gpu.requestAdapter({ powerPreference: 'low-power' });
      if (adapter === null) return { device: null, reason: 'webgpu_no_adapter' };
      if (adapter.info?.isFallbackAdapter === true && options.allowFallbackAdapter !== true) return { device: null, reason: 'webgpu_fallback_adapter' };
      device = await adapter.requestDevice();
      device.pushErrorScope('validation');
      const module = device.createShaderModule({ code: RECEIVER_COMPOSE_WGSL, label: 'receiver-compose' });
      const pipeline = await device.createComputePipelineAsync({ layout: 'auto', compute: { module, entryPoint: 'main' }, label: 'receiver-compose' });
      const scopeError = await device.popErrorScope();
      if (scopeError !== null) { device.destroy(); return { device: null, reason: `webgpu_pipeline_invalid:${scopeError.message}` }; }
      const result = new WebGPUReceiverDevice(device, pipeline, adapter.info, options.createCanvas ?? defaultCanvas, options.budget ?? COMPOSE_BUDGET);
      if (options.skipSelfTest !== true) {
        const failure = await result.selfTest();
        if (failure !== null) { result.dispose(); return { device: null, reason: failure }; }
      }
      return { device: result, reason: null };
    } catch (error) {
      try { device?.destroy(); } catch { /* already gone */ }
      return { device: null, reason: `webgpu_init_failed:${error instanceof Error ? error.message : String(error)}` };
    }
  }
  get usable(): boolean { return this.diagnostics.state === 'ready'; }
  onStateChange(listener: (state: WebGPUReceiverState, reason: string | null) => void): () => void {
    this.listeners.add(listener); return () => this.listeners.delete(listener);
  }
  private latch(state: WebGPUReceiverState, reason: string): void {
    if (this.diagnostics.state !== 'ready') return;
    this.diagnostics.state = state; this.diagnostics.reason = reason;
    for (const listener of this.listeners) listener(state, reason);
  }
  /** Failure inside a frame: latch and let the caller use the Canvas merge. */
  fail(error: unknown): void { this.latch('failed', `webgpu_compose_failed:${error instanceof Error ? error.message : String(error)}`); }
  planes(): WebGPUReceiverPlanes { return new WebGPUReceiverPlanes(this); }
  /** @internal Main-thread cost of one composed plane (upload + submit + bridge). */
  recordComposeCost(milliseconds: number): void {
    const costs = this.recentCosts;
    if (this.recentCount === costs.length) this.recentTotal -= costs[this.recentCursor]!; else this.recentCount++;
    costs[this.recentCursor] = milliseconds; this.recentTotal += milliseconds;
    this.recentCursor = (this.recentCursor + 1) % costs.length;
    const average = this.recentTotal / this.recentCount;
    if (this.recentCount === costs.length && average > this.budget.milliseconds) {
      this.latch('failed', 'webgpu_compose_over_budget:avg_ms=' + average.toFixed(2));
    }
  }
  dispose(): void {
    if (this.diagnostics.state === 'disposed') return;
    const previous = this.diagnostics.state;
    this.diagnostics.state = 'disposed';
    if (previous === 'ready') for (const listener of this.listeners) listener('disposed', this.diagnostics.reason);
    this.listeners.clear();
    try { this.device.destroy(); } catch { /* already lost */ }
  }
  /** @internal */ writeBytes(buffer: GPUBuffer, bytes: Uint8Array | Uint8ClampedArray): number {
    const aligned = bytes.byteLength & ~3;
    if (aligned > 0) this.device.queue.writeBuffer(buffer, 0, bytes.buffer as ArrayBuffer, bytes.byteOffset, aligned);
    if (aligned !== bytes.byteLength) {
      this.tail.fill(0); this.tail.set(bytes.subarray(aligned));
      this.device.queue.writeBuffer(buffer, aligned, this.tail.buffer as ArrayBuffer, 0, 4);
    }
    return bytes.byteLength;
  }
  /** @internal */ writeTables(buffer: GPUBuffer, params: GPUBuffer, tables: ReceiverMergeTables, width: number, height: number): number {
    packReceiverTables(tables, this.tableScratch);
    this.device.queue.writeBuffer(buffer, 0, this.tableScratch.buffer as ArrayBuffer, 0, this.tableScratch.byteLength);
    this.paramWords[0] = width; this.paramWords[1] = height; this.paramWords[2] = 0; this.paramWords[3] = 0;
    this.paramScratch[4] = tables.sunLight.r; this.paramScratch[5] = tables.sunLight.g; this.paramScratch[6] = tables.sunLight.b; this.paramScratch[7] = 0;
    this.paramScratch[8] = tables.moonLight.r; this.paramScratch[9] = tables.moonLight.g; this.paramScratch[10] = tables.moonLight.b; this.paramScratch[11] = 0;
    this.device.queue.writeBuffer(params, 0, this.paramScratch.buffer as ArrayBuffer, 0, PARAMS_BYTES);
    return this.tableScratch.byteLength + PARAMS_BYTES;
  }
  /** Compose an exhaustive fixture (every sun and contact byte, varied moon
   * and local) under several skies, read it back once and compare with the
   * Canvas merge: exact without contact, at most one step with contact. */
  private async selfTest(): Promise<string | null> {
    const width = 256, height = 256, count = width * height;
    const coverage = createReceiverCoverage(count);
    const local = new Uint8ClampedArray(new ArrayBuffer(count * 4));
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      const i = y * width + x;
      coverage.sun[i] = x; coverage.contact[i] = y; coverage.moon[i] = (x * 37 + y * 11) & 255;
      local[i * 4] = (x * 7 + y * 3) & 255; local[i * 4 + 1] = (x * 5 + y * 13) & 127; local[i * 4 + 2] = (y * 9 + x) & 63; local[i * 4 + 3] = 255;
    }
    const skies = [
      { diffuse: { r: 118, g: 122, b: 136 }, sun: { illumination: { r: 255, g: 246, b: 226 } }, moon: { illumination: { r: 0, g: 0, b: 0 } } },
      { diffuse: { r: 40, g: 42, b: 64 }, sun: { illumination: { r: 0, g: 0, b: 0 } }, moon: { illumination: { r: 97, g: 104, b: 139 } } },
      { diffuse: { r: 92, g: 70, b: 76 }, sun: { illumination: { r: 233, g: 151, b: 101 } }, moon: { illumination: { r: 61, g: 66, b: 93 } } },
      { diffuse: { r: 255, g: 255, b: 255 }, sun: { illumination: { r: 0, g: 0, b: 0 } }, moon: { illumination: { r: 0, g: 0, b: 0 } } },
    ];
    const planes = this.planes();
    const expected = new Uint8ClampedArray(new ArrayBuffer(count * 4));
    let exactMismatches = 0, contactMaxDelta = 0, contactOffByOne = 0;
    try {
      for (let index = 0; index < skies.length; index++) {
        const tables = receiverMergeTables(skies[index]! as Parameters<typeof receiverMergeTables>[0], index);
        const raster = { left: 0, top: 0, width, height, step: 1, pixels: expected, local, revision: 0, localVersion: index };
        mergeReceiverRgb(expected, local, coverage, tables, count);
        const slot = planes.dispatch(0, { raster, coverage, coverageVersion: 1, tables, inputRevision: index + 1 });
        const actual = await this.readback(slot.texture, width, height);
        for (let i = 0; i < count; i++) for (let channel = 0; channel < 4; channel++) {
          const delta = Math.abs(actual[i * 4 + channel]! - expected[i * 4 + channel]!);
          if (delta === 0) continue;
          if (coverage.contact[i] === 0 || channel === 3) exactMismatches++;
          else { contactMaxDelta = Math.max(contactMaxDelta, delta); contactOffByOne++; }
        }
      }
      this.diagnostics.selfTest = { texels: count * skies.length, exactMismatches, contactMaxDelta, contactOffByOne };
      this.recentCosts.fill(0); this.recentCount = this.recentCursor = this.recentTotal = 0;
      if (exactMismatches > 0 || contactMaxDelta > 1) return `webgpu_parity_failed:exact=${exactMismatches},contactMax=${contactMaxDelta}`;
      // The production handoff: WebGPU canvas -> 2D bridge -> painter. One
      // getImageData here proves colour space, alpha and presentation timing.
      const bridged = this.bridgeReadback(planes, expected, coverage, local);
      if (bridged !== null) return bridged;
    } catch (error) {
      return `webgpu_self_test_failed:${error instanceof Error ? error.message : String(error)}`;
    } finally { planes.dispose(); }
    this.diagnostics.dispatches = this.diagnostics.skippedUnchanged = this.diagnostics.coverageUploads = 0;
    this.diagnostics.localUploads = this.diagnostics.tableUploads = this.diagnostics.uploadedBytes = this.diagnostics.submitMs = this.diagnostics.bridgeMs = 0;
    return this.diagnostics.state === 'ready' ? null : this.diagnostics.reason ?? 'webgpu_self_test_failed';
  }
  private bridgeReadback(planes: WebGPUReceiverPlanes, expected: Uint8ClampedArray<ArrayBuffer>, coverage: ReceiverCoverageChannels, local: Uint8ClampedArray<ArrayBuffer>): string | null {
    const width = 256, height = 256;
    const tables = receiverMergeTables({ diffuse: { r: 96, g: 80, b: 72 }, sun: { illumination: { r: 240, g: 170, b: 120 } } as never,
      moon: { illumination: { r: 50, g: 60, b: 90 } } as never }, 99);
    mergeReceiverRgb(expected, local, coverage, tables, width * height);
    const raster = { left: 0, top: 0, width, height, step: 1, pixels: expected as Uint8ClampedArray<ArrayBuffer>, local: local as Uint8ClampedArray<ArrayBuffer>, revision: 0, localVersion: 99 };
    const source = planes.compose(1, { raster, coverage, coverageVersion: 1, tables, inputRevision: 99 });
    if (source === null) return this.diagnostics.reason ?? 'webgpu_bridge_failed';
    // Sample only a disposable copy of the synthetic fixture at startup.
    // All bridge and gameplay surfaces stay write-only.
    const probe = this.createCanvas();
    probe.width = width;
    probe.height = height;
    const probeContext = probe.getContext('2d', { willReadFrequently: true }) as
      CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null;
    if (probeContext === null) return 'webgpu_bridge_unavailable';
    probeContext.drawImage(source, 0, 0);
    const actual = probeContext.getImageData(0, 0, width, height).data;
    let mismatches = 0;
    for (let i = 0; i < width * height; i++) for (let channel = 0; channel < 4; channel++) {
      const delta = Math.abs(actual[i * 4 + channel]! - expected[i * 4 + channel]!);
      if (delta > (coverage.contact[i] === 0 || channel === 3 ? 0 : 1)) mismatches++;
    }
    return mismatches === 0 ? null : `webgpu_bridge_parity_failed:${mismatches}`;
  }
  private async readback(texture: GPUTexture, width: number, height: number): Promise<Uint8Array> {
    const bytesPerRow = Math.ceil(width * 4 / 256) * 256;
    const buffer = this.device.createBuffer({ size: bytesPerRow * height, usage: BUFFER.COPY_DST | BUFFER.MAP_READ, label: 'receiver-self-test' });
    try {
      const encoder = this.device.createCommandEncoder();
      encoder.copyTextureToBuffer({ texture }, { buffer, bytesPerRow }, { width, height });
      this.device.queue.submit([encoder.finish()]);
      await buffer.mapAsync(MAP_READ);
      const mapped = new Uint8Array(buffer.getMappedRange());
      const out = new Uint8Array(width * height * 4);
      for (let y = 0; y < height; y++) out.set(mapped.subarray(y * bytesPerRow, y * bytesPerRow + width * 4), y * width * 4);
      buffer.unmap();
      return out;
    } finally { buffer.destroy(); }
  }
}

/**
 * Retained GPU receiver planes for one renderer. A plane is recomposed only
 * when its scene input revision changes; coverage, local RGB and sky tables
 * upload independently, so a sky-only change costs a 3 KiB table write and
 * one dispatch instead of a full CPU merge plus an RGBA putImageData.
 */
export class WebGPUReceiverPlanes implements ReceiverPlaneCompositor {
  private readonly slots = new Map<number, Slot>();
  private frame = 0;
  private disposed = false;
  constructor(readonly owner: WebGPUReceiverDevice) {}
  get usable(): boolean { return !this.disposed && this.owner.usable; }
  get bytes(): number {
    let total = 0;
    for (const slot of this.slots.values()) {
      const texels = slot.width * slot.height;
      // texture + canvas texture + bridge + local + three byte planes, plus tables/params.
      // GPU texture + canvas texture + bridge + GPU local + CPU local shadow, three byte planes, tables/params.
      total += texels * 4 * 5 + Math.ceil(texels / 4) * 4 * 3 + RECEIVER_TABLE_WORDS * 4 + PARAMS_BYTES;
    }
    return total;
  }
  /** Returns the composed plane as a drawable source, or null to use Canvas. */
  compose(level: number, inputs: ReceiverComposeInputs): HTMLCanvasElement | OffscreenCanvas | null {
    if (!this.usable) return null;
    try {
      const before = this.owner.diagnostics.dispatches, composeStarted = performance.now();
      const slot = this.dispatch(level, inputs);
      if (this.owner.diagnostics.dispatches !== before) {
        // One handoff per change; the 2D bridge is what the painter samples.
        const started = performance.now();
        slot.bridgeContext.globalCompositeOperation = 'copy';
        slot.bridgeContext.drawImage(slot.canvas, 0, 0);
        const finished = performance.now();
        this.owner.diagnostics.bridgeMs += finished - started;
        this.owner.recordComposeCost(finished - composeStarted);
      }
      return this.owner.usable ? slot.bridge : null;
    } catch (error) { this.owner.fail(error); return null; }
  }
  /** @internal Encode and submit without presenting through the bridge. */
  dispatch(level: number, inputs: ReceiverComposeInputs): Slot {
    if (this.disposed) throw new Error('webgpu_planes_disposed');
    const { raster } = inputs, width = raster.width, height = raster.height, count = width * height;
    if (!Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0 || count > MAX_TEXELS) throw new Error('webgpu_receiver_bounds');
    this.frame++;
    const slot = this.slot(level, width, height);
    slot.used = this.frame;
    const diagnostics = this.owner.diagnostics;
    if (slot.inputRevision === inputs.inputRevision && slot.localArray === raster.local && slot.coverage === inputs.coverage) {
      diagnostics.skippedUnchanged++; return slot;
    }
    const started = performance.now();
    let changed = false;
    if (slot.coverage !== inputs.coverage || slot.coverageVersion !== inputs.coverageVersion) {
      diagnostics.uploadedBytes += this.owner.writeBytes(slot.sun, inputs.coverage.sun)
        + this.owner.writeBytes(slot.moon, inputs.coverage.moon) + this.owner.writeBytes(slot.contact, inputs.coverage.contact);
      slot.coverage = inputs.coverage; slot.coverageVersion = inputs.coverageVersion; diagnostics.coverageUploads++; changed = true;
    }
    if (slot.localArray !== raster.local || slot.localVersion !== raster.localVersion) {
      const bytes = this.uploadLocal(slot, raster.local, width, height);
      if (bytes > 0) { diagnostics.uploadedBytes += bytes; diagnostics.localUploads++; changed = true; }
      slot.localArray = raster.local; slot.localVersion = raster.localVersion;
    }
    if (slot.tableIdentity !== inputs.tables || slot.tableRevision !== inputs.tables.revision) {
      diagnostics.uploadedBytes += this.owner.writeTables(slot.tables, slot.params, inputs.tables, width, height);
      slot.tableIdentity = inputs.tables; slot.tableRevision = inputs.tables.revision; diagnostics.tableUploads++; changed = true;
    }
    slot.inputRevision = inputs.inputRevision;
    // A new revision with identical bytes (a light re-stamped to the same
    // band) leaves the presented plane correct: no dispatch, no handoff.
    if (!changed) { diagnostics.skippedUnchanged++; return slot; }
    const device = this.owner.device;
    const encoder = device.createCommandEncoder({ label: 'receiver-compose' });
    const pass = encoder.beginComputePass({ label: 'receiver-compose' });
    pass.setPipeline(this.owner.pipeline);
    pass.setBindGroup(0, slot.bindGroup);
    pass.dispatchWorkgroups(Math.ceil(width / RECEIVER_COMPOSE_WORKGROUP), Math.ceil(height / RECEIVER_COMPOSE_WORKGROUP));
    pass.end();
    encoder.copyTextureToTexture({ texture: slot.texture }, { texture: slot.context.getCurrentTexture() }, { width, height });
    device.queue.submit([encoder.finish()]);
    diagnostics.dispatches++; diagnostics.submitMs += performance.now() - started;
    return slot;
  }
  /** Upload local RGBA, only the rows that differ from the last upload when
   * the same retained array changed in place. Returns bytes written. */
  private uploadLocal(slot: Slot, local: Uint8ClampedArray, width: number, height: number): number {
    const count = width * height, shadow = slot.localShadow!;
    if (slot.localArray !== local || (local.byteOffset & 3) !== 0) {
      if ((local.byteOffset & 3) === 0) shadow.set(new Uint32Array(local.buffer, local.byteOffset, count));
      else slot.localArray = null;
      return this.owner.writeBytes(slot.local, local.subarray(0, count * 4));
    }
    const words = new Uint32Array(local.buffer, local.byteOffset, count);
    let first = -1, last = -1;
    for (let y = 0; y < height && first < 0; y++) {
      for (let i = y * width, end = i + width; i < end; i++) if (words[i] !== shadow[i]) { first = y; break; }
    }
    if (first < 0) return 0;
    for (let y = height - 1; y >= first && last < 0; y--) {
      for (let i = y * width, end = i + width; i < end; i++) if (words[i] !== shadow[i]) { last = y; break; }
    }
    const start = first * width, end = (last + 1) * width;
    shadow.set(words.subarray(start, end), start);
    this.owner.device.queue.writeBuffer(slot.local, start * 4, local.buffer as ArrayBuffer, local.byteOffset + start * 4, (end - start) * 4);
    return (end - start) * 4;
  }
  private slot(level: number, width: number, height: number): Slot {
    const existing = this.slots.get(level);
    if (existing !== undefined && existing.width === width && existing.height === height) return existing;
    const device = this.owner.device;
    if (existing !== undefined) {
      this.destroySlotResources(existing);
      existing.width = width; existing.height = height;
      existing.canvas.width = width; existing.canvas.height = height; existing.bridge.width = width; existing.bridge.height = height;
      this.configure(existing.context);
      this.allocate(existing);
      return existing;
    }
    if (this.slots.size >= MAX_SLOTS) {
      let oldest: number | undefined;
      for (const [key, value] of this.slots) if (oldest === undefined || value.used < this.slots.get(oldest)!.used) oldest = key;
      this.releaseSlot(oldest!);
    }
    const canvas = this.owner.createCanvas(); canvas.width = width; canvas.height = height;
    const context = canvas.getContext('webgpu') as GPUCanvasContext | null;
    if (context === null) throw new Error('webgpu_canvas_unavailable');
    this.configure(context);
    const bridge = this.owner.createCanvas(); bridge.width = width; bridge.height = height;
    const bridgeContext = bridge.getContext('2d') as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null;
    if (bridgeContext === null) throw new Error('webgpu_bridge_unavailable');
    const slot = { width, height, canvas, context, bridge, bridgeContext,
      tables: device.createBuffer({ size: RECEIVER_TABLE_WORDS * 4, usage: BUFFER.STORAGE | BUFFER.COPY_DST, label: 'receiver-tables' }),
      params: device.createBuffer({ size: PARAMS_BYTES, usage: BUFFER.UNIFORM | BUFFER.COPY_DST, label: 'receiver-params' }),
      coverage: null, coverageVersion: -1, localArray: null, localVersion: -1, localShadow: null, tableRevision: -1, tableIdentity: null, inputRevision: -1, used: this.frame,
    } as unknown as Slot;
    this.allocate(slot);
    this.slots.set(level, slot);
    return slot;
  }
  private configure(context: GPUCanvasContext): void {
    context.configure({ device: this.owner.device, format: 'rgba8unorm', alphaMode: 'opaque',
      usage: TEXTURE.COPY_DST | TEXTURE.RENDER_ATTACHMENT });
  }
  private allocate(slot: Slot): void {
    const device = this.owner.device, count = slot.width * slot.height, coverageBytes = Math.ceil(count / 4) * 4;
    const storage = BUFFER.STORAGE | BUFFER.COPY_DST;
    slot.texture = device.createTexture({ size: { width: slot.width, height: slot.height }, format: 'rgba8unorm',
      usage: TEXTURE.STORAGE_BINDING | TEXTURE.COPY_SRC, label: 'receiver-plane' });
    slot.sun = device.createBuffer({ size: coverageBytes, usage: storage, label: 'receiver-sun' });
    slot.moon = device.createBuffer({ size: coverageBytes, usage: storage, label: 'receiver-moon' });
    slot.contact = device.createBuffer({ size: coverageBytes, usage: storage, label: 'receiver-contact' });
    slot.local = device.createBuffer({ size: count * 4, usage: storage, label: 'receiver-local' });
    slot.localShadow = new Uint32Array(count);
    slot.bindGroup = device.createBindGroup({ layout: this.owner.pipeline.getBindGroupLayout(0), entries: [
      { binding: 0, resource: { buffer: slot.params } }, { binding: 1, resource: { buffer: slot.sun } },
      { binding: 2, resource: { buffer: slot.moon } }, { binding: 3, resource: { buffer: slot.contact } },
      { binding: 4, resource: { buffer: slot.local } }, { binding: 5, resource: { buffer: slot.tables } },
      { binding: 6, resource: slot.texture.createView() },
    ], label: 'receiver-compose' });
    // Size changes rewrite params; every input must upload again.
    slot.coverage = null; slot.coverageVersion = -1; slot.localArray = null; slot.localVersion = -1;
    slot.tableIdentity = null; slot.tableRevision = -1; slot.inputRevision = -1;
  }
  private destroySlotResources(slot: Slot): void {
    for (const resource of [slot.texture, slot.sun, slot.moon, slot.contact, slot.local]) resource?.destroy();
  }
  private releaseSlot(level: number): void {
    const slot = this.slots.get(level);
    if (slot === undefined) return;
    this.destroySlotResources(slot); slot.tables.destroy(); slot.params.destroy();
    try { slot.context.unconfigure(); } catch { /* device lost */ }
    slot.canvas.width = slot.canvas.height = 0; slot.bridge.width = slot.bridge.height = 0; slot.localShadow = null;
    this.slots.delete(level);
  }
  /** Drop GPU planes; the device stays available for other renderers. */
  dispose(): void {
    if (this.disposed) return;
    for (const level of [...this.slots.keys()]) {
      try { this.releaseSlot(level); } catch { this.slots.delete(level); }
    }
    this.disposed = true;
  }
}
