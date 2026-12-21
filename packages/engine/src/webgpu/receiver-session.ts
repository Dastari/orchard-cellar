import type { WorldLightingRenderer } from '../world-lighting-renderer.js';
import type { WebGPUReceiverDevice, WebGPUReceiverDiagnostics } from './receiver-compose.js';

/** Persisted per client; absent or anything but 'true' means off. */
export const WEBGPU_LIGHTING_KEY = 'orchard.video.experimental-webgpu-lighting';
/** `?webgpu-lighting=1` enables and `?webgpu-lighting=0` disables for one page load. */
export const WEBGPU_LIGHTING_QUERY = 'webgpu-lighting';

interface StorageAccess { getItem(key: string): string | null }

/** Off unless explicitly requested: there is no measured hardware parity yet. */
export function webgpuLightingRequested(storage?: StorageAccess, search?: string): boolean {
  try {
    const query = new URLSearchParams(search ?? (typeof location === 'undefined' ? '' : location.search)).get(WEBGPU_LIGHTING_QUERY);
    if (query === '1' || query === 'true') return true;
    if (query === '0' || query === 'false') return false;
  } catch { /* no URL access */ }
  try { return (storage ?? (typeof localStorage === 'undefined' ? undefined : localStorage))?.getItem(WEBGPU_LIGHTING_KEY) === 'true'; }
  catch { return false; }
}

export type WebGPUReceiverSessionState = 'off' | 'loading' | 'ready' | 'unavailable' | 'lost' | 'failed' | 'disposed';
export interface WebGPUReceiverSessionStatus {
  requested: boolean;
  state: WebGPUReceiverSessionState;
  reason: string | null;
  diagnostics: WebGPUReceiverDiagnostics | null;
}
type Loader = () => Promise<Pick<typeof import('./receiver-compose.js'), 'WebGPUReceiverDevice'>>;

/**
 * Session owner for the experimental WebGPU receiver compositor. The module
 * with the device code loads only when requested. Any failure (unsupported,
 * no adapter, self-test mismatch, device loss, validation error) latches the
 * Canvas merge for the rest of the session; the frame that sees it falls back
 * in place, so no frame is dropped.
 */
export class WebGPUReceiverSession {
  readonly status: WebGPUReceiverSessionStatus = { requested: false, state: 'off', reason: null, diagnostics: null };
  private started = false;
  private device: WebGPUReceiverDevice | null = null;
  private readonly attached = new WeakSet<WorldLightingRenderer>();
  private disposed = false;
  constructor(private readonly requested: () => boolean = () => webgpuLightingRequested(),
    private readonly load: Loader = () => import('./receiver-compose.js'),
    private readonly report: (status: WebGPUReceiverSessionStatus) => void = defaultReport) {}
  /** Called every frame with the active renderer; constant time once settled. */
  attach(renderer: WorldLightingRenderer): void {
    if (!this.started) this.start();
    const device = this.device;
    if (device !== null && device.usable && !this.attached.has(renderer)) {
      this.attached.add(renderer); renderer.attachReceiverCompositor(device.planes());
    }
  }
  private start(): void {
    this.started = true;
    if (!this.requested()) return;
    this.status.requested = true; this.status.state = 'loading';
    void this.load().then(({ WebGPUReceiverDevice }) => WebGPUReceiverDevice.create()).then(({ device, reason }) => {
      if (this.disposed) { device?.dispose(); return; }
      if (device === null) { this.settle('unavailable', reason); return; }
      this.device = device; this.status.diagnostics = device.diagnostics;
      device.onStateChange((state, failure) => { if (state === 'lost' || state === 'failed') this.settle(state, failure); });
      this.settle('ready', null);
    }, (error: unknown) => {
      if (!this.disposed) this.settle('unavailable', `webgpu_load_failed:${error instanceof Error ? error.message : String(error)}`);
    });
  }
  private settle(state: WebGPUReceiverSessionState, reason: string | null): void {
    this.status.state = state; this.status.reason = reason; this.report(this.status);
  }
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true; this.device?.dispose(); this.device = null; this.status.state = 'disposed';
  }
}

function defaultReport(status: WebGPUReceiverSessionStatus): void {
  if (typeof console === 'undefined') return;
  const detail = { reason: status.reason, adapter: status.diagnostics?.adapter, selfTest: status.diagnostics?.selfTest };
  if (status.state === 'ready') console.info('[orchard] WebGPU receiver lighting active', detail);
  else console.warn(`[orchard] WebGPU receiver lighting ${status.state}; using Canvas merge`, detail);
}
