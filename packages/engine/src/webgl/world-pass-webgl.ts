import type { ActorShadowStamp } from '../actor-shadow-stamps.js';
import type { GroundSpriteBasis } from '../ground-light-source.js';
import { artHost, onWorldArtDropped, takeArt, worldArt, type AssetFrameSource } from '@orchard/ui';
import type { WorldPassBackend, WorldPassImage, WorldPassSprite, WorldSpriteVariant } from '../world-pass-backend.js';
import type { WorldPassLayout } from '../renderer.js';
import type { RgbColor } from '../lighting.js';
import { CanvasWorldPresent } from '../world-pass-present.js';
import { canvasDensity, setWorldDetail, worldDetailScale } from '../world-detail.js';
import { WebGLCanvasAdapter, type CanvasState } from './canvas-adapter.js';
import { canvasFilter, type CanvasFilter } from './canvas-filter.js';
import { cleanupWebGL, collectWebGLCleanup } from './cleanup.js';
import { WebGLGpuTimer } from './gpu-timer.js';
import { WorldGeometry, type CutawayField, type LightBasis } from './geometry.js';
import { registerWebGLWorldBackend, unregisterWebGLWorldBackend } from './hooks.js';
import { LightTargets, type LightPlane, type WebGLLightField } from './light-targets.js';
import { CUTAWAY_FLAG, FILTER_FLAG, LIGHT_UNITS, OPERATION, PAGE_UNITS } from './shaders.js';
import { DEFAULT_VECTOR_STYLE, type PaintBounds } from './vector-surface.js';
import { WorldTextures, type TextureEntry } from './textures.js';
import { requireWebGL, WebGLWorldPassError } from './failure.js';
export { webglFrameSource, webglWorldBackend } from './hooks.js';
export { WebGLWorldPassError } from './failure.js';
export type { CutawayField } from './geometry.js';
export type { LightPlane, WebGLLightField } from './light-targets.js';

export interface WebGLSourceOptions {
  readonly receiverRgb?: RgbColor;
  readonly ground?: { readonly field: WebGLLightField; readonly worldX: number; readonly worldY: number; readonly basis?: GroundSpriteBasis };
  readonly variant?: WorldSpriteVariant;
  /** Producer revision for a stable source; mutable unversioned canvases refresh on every draw. */
  readonly revision?: number;
}
export interface WebGLWorldPassOptions {
  readonly canvas?: HTMLCanvasElement;
  readonly present?: 'canvas-copy' | 'layer';
  /** Refuse a software renderer: without a GPU, Canvas is several times faster. */
  readonly requireHardware?: boolean;
  readonly onFailure?: (reason: string) => void;
  readonly onRestored?: () => void;
}
/** The filters Canvas applies for the same painter variants. */
const VARIANT_FILTERS: Readonly<Record<WorldSpriteVariant, string>> = { normal: 'none', dim: 'brightness(42%) saturate(55%)',
  'enemy-hit': 'brightness(2.15) saturate(0.25)', 'wildlife-hit': 'brightness(210%) saturate(40%)' };
const IDENTITY = [1, 0, 0, 1, 0, 0] as const;
const targetState = (composite: GlobalCompositeOperation): CanvasState => ({ matrix: IDENTITY, alpha: 1, composite, smooth: false,
  fill: '#000000', clip: null, filter: null, filterText: 'none', vector: DEFAULT_VECTOR_STYLE });
const COPY = targetState('copy'), MULTIPLY = targetState('multiply');
/** New pictures go over in advance for this long in each frame, but always one. */
const HANDOVER_MS = 3;
/** What the pictures may take on the card. A screen needs about half of the smaller number; the rest saves handing them over again on the way back. */
const textureBudget = (): number => { const host = artHost(); return (host.coarse || (host.deviceMemory ?? 8) <= 4 ? 192 : 256) * 1024 * 1024; };
/** `getError` waits for the GPU process, so healthy frames are only sampled. */
const ERROR_CHECK_FRAMES = 240, ERROR_CHECK_WARMUP = 4;

/** Forward-lit world pass. Artwork is uploaded once and lit while it is drawn:
 * bodies by their own receiver colour, ground by its level's light target. */
export class WebGLWorldPassBackend implements WorldPassBackend {
  readonly kind = 'webgl2';
  readonly canvas: HTMLCanvasElement;
  readonly context: CanvasRenderingContext2D;
  readonly gl: WebGL2RenderingContext;
  private readonly adapter: WebGLCanvasAdapter;
  private readonly present: CanvasWorldPresent;
  private readonly textures: WorldTextures;
  private readonly stopDropped: () => void;
  private readonly stopTaking: () => void;
  private readonly arriving: { readonly image: CanvasImageSource; readonly done: () => void }[] = [];
  private readonly lights: LightTargets;
  private geometry: WorldGeometry;
  private readonly gpuTimer: WebGLGpuTimer;
  private white: WebGLTexture;
  private layout: WorldPassLayout | null = null;
  private disposed = false;
  /** The pass has several pixels per native pixel, so redrawn art can show. */
  private detail = false;
  private lost = false;
  private frames = 0;
  private restoreFailure: string | null = null;
  private presentation: unknown;
  private pending: { source: AssetFrameSource; options: WebGLSourceOptions } | null = null;
  // Batch state: which textures sit on which units, and what blending is live.
  private batch = 0;
  private pageCount = 0;
  private lightCount = 0;
  private readonly units: (WebGLTexture | null)[] = new Array<WebGLTexture | null>(PAGE_UNITS + LIGHT_UNITS).fill(null);
  private blend: GlobalCompositeOperation | null = null;
  private clip: CanvasState['clip'] = null;
  private filter: CanvasFilter | null = null;
  private cutaway: CutawayField | null = null;
  private readonly basis: LightBasis = { u: 0, v: 0, ux: 0, vx: 0, uy: 0, vy: 0 };

  constructor(private readonly options: WebGLWorldPassOptions = {}) {
    const cleanup: (() => void)[] = [];
    try {
      this.canvas = options.canvas ?? document.createElement('canvas');
      cleanup.push(() => { this.canvas.width = 0; }, () => { this.canvas.height = 0; });
      this.canvas.width = this.canvas.height = 1;
      const gl = this.gl = requireWebGL(this.canvas.getContext('webgl2', { alpha: false, premultipliedAlpha: true, antialias: false,
        depth: false, stencil: false, preserveDrawingBuffer: false, failIfMajorPerformanceCaveat: options.requireHardware === true }),
      options.requireHardware === true ? 'webgl2_hardware_unavailable' : 'webgl2_unavailable');
      this.present = new CanvasWorldPresent(); cleanup.push(() => this.present.dispose());
      const beforeWrite = (entry: TextureEntry): void => { if (entry.batch === this.batch) this.flush(); };
      this.textures = new WorldTextures(gl, beforeWrite, textureBudget()); cleanup.push(() => this.textures.dispose());
      this.stopDropped = onWorldArtDropped((image) => { if (!this.disposed && !this.lost) this.textures.release(image); }); cleanup.push(() => this.stopDropped());
      this.stopTaking = takeArt((image, done) => { this.arriving.push({ image, done }); }); cleanup.push(() => this.stopTaking());
      this.lights = new LightTargets(gl, { beforeWrite,
        open: (framebuffer, width, height) => this.openTarget(framebuffer, width, height), close: () => this.closeTarget(),
        draw: (entry, x, y, width, height, sourceWidth, sourceHeight, multiply) =>
          this.page(entry, x, y, width, height, sourceWidth, sourceHeight, multiply ? MULTIPLY : COPY) });
      cleanup.push(() => this.lights.dispose());
      this.geometry = new WorldGeometry(gl); cleanup.push(() => this.geometry.dispose());
      this.gpuTimer = new WebGLGpuTimer(gl); cleanup.push(() => this.gpuTimer.dispose());
      this.white = this.createWhite(); cleanup.push(() => gl.deleteTexture(this.white));
      this.adapter = new WebGLCanvasAdapter({ canvas: this.canvas, valid: () => this.requireActive(),
        image: (image, sx, sy, sw, sh, dx, dy, dw, dh, state) => this.image(image, sx, sy, sw, sh, dx, dy, dw, dh, state),
        fill: (x, y, width, height, color, state) => this.fill(x, y, width, height, color, state),
        clear: (x, y, width, height, state) => this.clear(x, y, width, height, state),
        vector: (image, bounds, state) => this.vector(image, bounds, state) });
      cleanup.push(() => this.adapter.dispose());
      this.context = this.adapter.context;
      cleanup.push(() => unregisterWebGLWorldBackend(this.context)); registerWebGLWorldBackend(this.context, this);
      cleanup.push(() => this.canvas.removeEventListener('webglcontextlost', this.onLost));
      this.canvas.addEventListener('webglcontextlost', this.onLost);
      cleanup.push(() => this.canvas.removeEventListener('webglcontextrestored', this.onRestored));
      this.canvas.addEventListener('webglcontextrestored', this.onRestored);
    } catch (error) {
      this.disposed = true; this.layout = null; this.pending = null; this.presentation = undefined;
      const failures = collectWebGLCleanup(cleanup.reverse());
      if (failures.length) throw new AggregateError([error, ...failures], 'webgl_constructor_cleanup_failed', { cause: error });
      throw error;
    }
  }
  get width(): number { return this.canvas.width; }
  get height(): number { return this.canvas.height; }
  get presentBytes(): number { return this.present.bytes; }
  get bytes(): number {
    return this.disposed ? 0 : this.width * this.height * 4 + this.presentBytes + this.textures.bytes + this.lights.bytes
      + this.geometry.bytes + this.adapter.surface.bytes + 4;
  }
  get diagnostics() {
    const live = this.disposed ? 0 : 1;
    return { ...this.gpuTimer.diagnostics, textures: this.textures.count + this.lights.count, textureBytes: this.textures.bytes + this.lights.bytes,
      textureUploads: this.textures.uploads + this.lights.uploads, buffers: live, programs: live, vertexArrays: live,
      drawCalls: this.geometry.draws, quads: this.geometry.quads, lightTargetRenders: this.lights.renders, vectorPaints: this.adapter.surface.paints,
      bytes: this.bytes, contextLost: this.lost, restoreFailure: this.restoreFailure };
  }
  reserve(width: number, height: number, presentWidth: number, presentHeight: number): void {
    this.requireActive(); this.flush();
    if (this.width !== width) this.canvas.width = width;
    if (this.height !== height) this.canvas.height = height;
    if (this.options.present !== 'layer' && presentWidth > 0 && presentHeight > 0) this.present.reserve(presentWidth, presentHeight);
  }
  begin(layout: WorldPassLayout): void {
    this.requireActive();
    if (layout.width > this.width || layout.height > this.height) throw new WebGLWorldPassError('world_pass_capacity_not_reserved');
    this.layout = layout; this.adapter.reset(); this.pending = null; this.cutaway = null;
    this.textures.begin(); setWorldDetail(this.context, layout.integerScale); this.detail = layout.integerScale > 1;
    this.nextBatch(); this.blend = null; this.filter = null;
    this.units.fill(null);
    for (let unit = 0; unit < this.units.length; unit++) this.bind(unit, this.white);
    this.takeArrivals();
    this.geometry.begin(this.width, this.height); this.lights.begin(); this.gpuTimer.begin();
    this.gl.disable(this.gl.SCISSOR_TEST); this.gl.clearColor(0, 0, 0, 1); this.gl.clear(this.gl.COLOR_BUFFER_BIT);
  }
  /** Whatever goes wrong here goes wrong again, and is reported, when the picture is drawn. */
  private takeArrivals(): void {
    const started = performance.now();
    while (this.arriving.length > 0) {
      const { image, done } = this.arriving.shift()!;
      try { this.textures.page(image); } catch { /* See above. */ }
      done();
      if (performance.now() - started >= HANDOVER_MS) break;
    }
  }
  associateSource(source: AssetFrameSource, options: WebGLSourceOptions): AssetFrameSource {
    const previous = this.pending;
    this.pending = { source, options: previous?.source === source ? { ...previous.options, ...options } : options }; return source;
  }
  releasePresentation(revision: unknown): void {
    if (this.presentation === revision) return;
    this.presentation = undefined; this.pending = null;
    cleanupWebGL([() => this.flush(), () => this.textures.dispose(), () => this.lights.dispose()], 'webgl_presentation_release_failed');
    this.presentation = revision;
  }

  /** Resolved ground light for one terrain level, shared by its whole frame. */
  lightField(level: number, plane: LightPlane, stamps: readonly ActorShadowStamp[]): WebGLLightField {
    this.requireFrame(); return this.lights.field(level, plane, stamps);
  }
  /** Multiplies a light plane over ground that is already painted. */
  multiplyLightPlane(level: number, plane: LightPlane, x: number, y: number, width: number, height: number): void {
    this.requireFrame(); this.page(this.lights.plane(level, plane), x, y, width, height, plane.width, plane.height, MULTIPLY);
  }
  multiplyStamp(stamp: ActorShadowStamp, x: number, y: number, width: number, height: number): void {
    this.requireFrame(); this.page(this.lights.stamp(stamp), x, y, width, height, stamp.width, stamp.height, MULTIPLY);
  }
  /** Dissolves everything `draw` submits inside the cutaway ellipse. */
  withCutaway(field: CutawayField, draw: () => void): void {
    this.requireFrame();
    const previous = this.cutaway;
    if (previous !== field) { this.flush(); this.geometry.cutaway(field); }
    this.cutaway = field;
    try { draw(); }
    finally {
      if (previous !== null && previous !== field) { this.flush(); this.geometry.cutaway(previous); }
      this.cutaway = previous;
    }
  }

  sprite(draw: WorldPassSprite): void {
    this.associateSource(draw.source, { receiverRgb: draw.receiverRgb, variant: draw.variant }); this.submit(draw);
  }
  capRun(draw: WorldPassImage): void { this.submit(draw); }
  chunk(draw: WorldPassImage): void { this.submit(draw); }
  multiplyPlane(draw: WorldPassImage): void {
    this.context.save();
    try { this.context.globalCompositeOperation = 'multiply'; this.context.imageSmoothingEnabled = true; this.submit(draw); }
    finally { this.context.restore(); }
  }
  weather(draw: (context: CanvasRenderingContext2D) => void): void { this.requireFrame(); draw(this.context); }
  particles(draw: (context: CanvasRenderingContext2D) => void): void { this.requireFrame(); draw(this.context); }
  composite(target: CanvasRenderingContext2D, width: number, height: number): void {
    this.requireFrame(); this.flush(); this.gpuTimer.end();
    const frame = this.frames++;
    if (frame < ERROR_CHECK_WARMUP || frame % ERROR_CHECK_FRAMES === 0) {
      const error = this.gl.getError();
      if (error !== this.gl.NO_ERROR) throw new WebGLWorldPassError(`webgl_frame_error:${error}`);
    }
    target.setTransform(1, 0, 0, 1, 0, 0); target.globalCompositeOperation = 'source-over'; target.globalAlpha = 1; target.clearRect(0, 0, width, height);
    if (this.options.present === 'layer') {
      // The owner supplies an overflow-hidden wrapper beneath its alpha HUD.
      this.canvas.style.width = `${width * this.width / this.layout!.width}px`; this.canvas.style.height = `${height * this.height / this.layout!.height}px`;
      this.canvas.style.imageRendering = 'pixelated';
    } else this.present.draw(target, this.canvas, this.layout!.width, this.layout!.height, width, height);
    target.imageSmoothingEnabled = false;
  }
  flush(): void {
    if (this.disposed || this.lost) return;
    this.geometry.flush(); this.nextBatch();
  }

  private submit(draw: WorldPassImage): void {
    const source = draw.source, d = draw.destination;
    this.context.save();
    try {
      if (draw.flipX) {
        this.context.translate(d.x + d.width, d.y); this.context.scale(-1, 1);
        this.context.drawImage(source.image, source.x, source.y, source.width, source.height, 0, 0, d.width, d.height);
      } else this.context.drawImage(source.image, source.x, source.y, source.width, source.height, d.x, d.y, d.width, d.height);
    } finally { this.context.restore(); }
  }
  private image(image: CanvasImageSource, sx: number, sy: number, sw: number, sh: number, dx: number, dy: number, dw: number, dh: number, state: CanvasState): void {
    this.requireFrame();
    const pending = this.pending; this.pending = null;
    if (!Number.isFinite(sx + sy + sw + sh + dx + dy + dw + dh) || sw < 0 || sh < 0 || dw < 0 || dh < 0) throw new WebGLWorldPassError('webgl_unsupported_image_rectangle');
    if (sw === 0 || sh === 0 || dw === 0 || dh === 0) return;
    const source = pending !== null && pending.source.image === image && pending.source.x === sx && pending.source.y === sy
      && pending.source.width === sw && pending.source.height === sh ? pending.source : null;
    const options = source === null ? undefined : pending!.options, ground = options?.ground, rgb = options?.receiverRgb;
    const scaleX = dw / sw, scaleY = dh / sh;
    // Coordinates stay native: only the texture and its scale change when a denser copy is drawn.
    let density = 1, top0 = 0, picture = image, revision = options?.revision;
    if (this.detail) {
      density = canvasDensity(image);
      const scale = density === 1 ? worldDetailScale(this.context) : 1;
      if (scale > 1) {
        const shown = scaleX > 1.001 ? scaleX : scaleX * Math.hypot(state.matrix[0], state.matrix[1]);
        const art = worldArt(image, sy, sh, shown);
        if (art !== null && art !== 'pending') { picture = art.image; density = art.density; top0 = art.y; revision = undefined; }
      }
    }
    const texture = this.textures.page(picture, revision, state.smooth);
    const variant = options?.variant;
    const filter = variant !== undefined && variant !== 'normal' ? canvasFilter(VARIANT_FILTERS[variant]) : state.filter;
    this.prepare(state, filter);
    const flags = (filter === null ? 0 : FILTER_FLAG) + (this.cutaway === null ? 0 : CUTAWAY_FLAG);
    const operation = ground !== undefined ? OPERATION.ground : rgb !== undefined && (rgb.r !== 255 || rgb.g !== 255 || rgb.b !== 255) ? OPERATION.tint : OPERATION.plain;
    const r = rgb === undefined ? 1 : rgb.r / 255, g = rgb === undefined ? 1 : rgb.g / 255, b = rgb === undefined ? 1 : rgb.b / 255;
    const textureWidth = texture.width / density, textureHeight = texture.height / density;
    const quad = (left: number, top: number, width: number, height: number, mode: number): void => {
      if (this.geometry.full) this.flush();
      // Binding a light may flush and restart the batch, so units settle first.
      let lightUnit = 0, pageUnit = this.pageUnit(texture);
      if (ground !== undefined) {
        lightUnit = this.lightUnit(ground.field.entry); pageUnit = this.pageUnit(texture);
        if (ground.field.entry.batch !== this.batch) lightUnit = this.lightUnit(ground.field.entry);
      }
      this.geometry.quad(dx + left * scaleX, dy + top * scaleY, width * scaleX, height * scaleY,
        (sx + left) / textureWidth, (sy - top0 + top) / textureHeight, width / textureWidth, height / textureHeight, r, g, b, 1,
        ground === undefined ? null : groundLightBasis(this.basis, ground, left, top, width, height),
        mode + flags, pageUnit, lightUnit, state);
    };
    const emission = source?.emissiveSpans;
    if (operation === OPERATION.plain || emission === undefined || emission.length === 0) { quad(0, 0, sw, sh, operation); return; }
    // Partition the source, rather than overlaying emission after globalAlpha:
    // the reference applies item alpha only after its emissive restoration.
    const parts = emissionPartition(emission, sw, sh);
    for (let i = 0; i < parts.length; i += 5) {
      quad(parts[i]!, parts[i + 1]!, parts[i + 2]!, parts[i + 3]!, parts[i + 4] === 1 ? OPERATION.emission : operation);
    }
  }
  /** Draws the top-left part of one texture without receiver light. */
  private page(entry: TextureEntry, x: number, y: number, width: number, height: number, sourceWidth: number, sourceHeight: number, state: CanvasState): void {
    this.prepare(state, state.filter);
    if (this.geometry.full) this.flush();
    this.geometry.quad(x, y, width, height, 0, 0, sourceWidth / entry.width, sourceHeight / entry.height, 1, 1, 1, 1, null,
      OPERATION.plain + (state.filter === null ? 0 : FILTER_FLAG) + (this.cutaway === null || state === COPY || state === MULTIPLY ? 0 : CUTAWAY_FLAG),
      this.pageUnit(entry), 0, state);
  }
  private fill(x: number, y: number, width: number, height: number, color: readonly number[], state: CanvasState): void {
    this.requireFrame(); this.pending = null; this.prepare(state, state.filter);
    if (this.geometry.full) this.flush();
    this.geometry.quad(x, y, width, height, 0, 0, 0, 0, color[0]!, color[1]!, color[2]!, color[3]!, null,
      OPERATION.fill + (state.filter === null ? 0 : FILTER_FLAG) + (this.cutaway === null ? 0 : CUTAWAY_FLAG), 0, 0, state);
  }
  private clear(x: number, y: number, width: number, height: number, state: CanvasState): void {
    // Opaque world backing has black as the Canvas-cleared presentation value.
    this.fill(x, y, width, height, [0, 0, 0, 1], { ...state, alpha: 1, composite: 'copy', filter: null });
  }
  private vector(image: HTMLCanvasElement, bounds: PaintBounds, state: CanvasState): void {
    this.requireFrame(); this.pending = null;
    this.page(this.textures.page(image, Number.NaN, false), bounds.x, bounds.y, bounds.width, bounds.height, bounds.width, bounds.height,
      { ...state, matrix: IDENTITY });
  }

  /** Only blending, clipping and filters are global; changing one ends a batch. */
  private prepare(state: CanvasState, filter: CanvasFilter | null): void {
    if (state.composite !== this.blend || state.clip !== this.clip) {
      this.flush(); this.geometry.state(state, this.height); this.blend = state.composite; this.clip = state.clip;
    }
    if (filter !== null && filter !== this.filter) { this.flush(); this.geometry.filter(filter); this.filter = filter; }
  }
  private nextBatch(): void { this.batch++; this.pageCount = this.lightCount = 0; }
  private bind(unit: number, texture: WebGLTexture): void {
    if (this.units[unit] === texture) return;
    this.gl.activeTexture(this.gl.TEXTURE0 + unit); this.gl.bindTexture(this.gl.TEXTURE_2D, texture); this.units[unit] = texture;
  }
  private pageUnit(entry: TextureEntry): number {
    if (entry.batch === this.batch && entry.unit < PAGE_UNITS) return entry.unit;
    if (entry.batch === this.batch || this.pageCount >= PAGE_UNITS) this.flush();
    entry.batch = this.batch; entry.unit = this.pageCount++; this.bind(entry.unit, entry.texture); return entry.unit;
  }
  private lightUnit(entry: TextureEntry): number {
    if (entry.batch === this.batch && entry.unit >= PAGE_UNITS) return entry.unit - PAGE_UNITS;
    if (entry.batch === this.batch || this.lightCount >= LIGHT_UNITS) this.flush();
    entry.batch = this.batch; entry.unit = PAGE_UNITS + this.lightCount++; this.bind(entry.unit, entry.texture); return entry.unit - PAGE_UNITS;
  }
  private openTarget(framebuffer: WebGLFramebuffer, width: number, height: number): void {
    this.flush();
    // A texture may not be sampled while it is the render target.
    for (let unit = PAGE_UNITS; unit < this.units.length; unit++) this.bind(unit, this.white);
    this.gl.bindFramebuffer(this.gl.FRAMEBUFFER, framebuffer); this.geometry.target(width, height, true); this.blend = null;
  }
  private closeTarget(): void {
    this.flush(); this.gl.bindFramebuffer(this.gl.FRAMEBUFFER, null);
    this.geometry.target(this.width, this.height, false); this.blend = null;
  }
  private createWhite(): WebGLTexture {
    const { gl } = this, texture = requireWebGL(gl.createTexture(), 'webgl_white_texture_unavailable');
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([255, 255, 255, 255]));
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); return texture;
  }
  private requireFrame(): void { this.requireActive(); if (!this.layout) throw new WebGLWorldPassError('webgl_frame_not_begun'); }
  private requireActive(): void {
    if (this.disposed) throw new WebGLWorldPassError('webgl_disposed');
    if (this.restoreFailure) throw new WebGLWorldPassError(this.restoreFailure);
    // The loss event may arrive after this frame; begin() and composite() ask.
    if (this.lost) throw new WebGLWorldPassError('webgl_context_lost');
  }
  private readonly onLost = (event: Event): void => {
    if (this.disposed) return;
    event.preventDefault(); this.gpuTimer.reset(); this.lost = true; this.layout = null; this.pending = null; this.options.onFailure?.('webgl_context_lost');
  };
  private readonly onRestored = (): void => {
    if (this.disposed) return;
    try {
      this.geometry = new WorldGeometry(this.gl); this.white = this.createWhite(); this.units.fill(null);
      this.gpuTimer.restore(); this.textures.invalidate(); this.lights.invalidate(); this.frames = 0; this.lost = false; this.options.onRestored?.();
    } catch (error) {
      this.restoreFailure = error instanceof Error ? error.message : 'webgl_restore_failed'; this.options.onFailure?.(this.restoreFailure);
    }
  };
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true; this.layout = null; this.pending = null; this.presentation = undefined;
    cleanupWebGL([
      () => this.stopDropped(), () => this.stopTaking(), () => { for (const { done } of this.arriving.splice(0)) done(); },
      () => unregisterWebGLWorldBackend(this.context),
      () => this.canvas.removeEventListener('webglcontextlost', this.onLost),
      () => this.canvas.removeEventListener('webglcontextrestored', this.onRestored),
      () => this.adapter.dispose(),
      () => this.gpuTimer.dispose(), () => this.geometry.dispose(), () => this.textures.dispose(), () => this.lights.dispose(),
      () => this.gl.deleteTexture(this.white), () => this.present.dispose(),
      () => { this.canvas.width = 0; }, () => { this.canvas.height = 0; },
    ], 'webgl_dispose_failed');
  }
}
const partitions = new WeakMap<readonly number[], { readonly width: number; readonly height: number; readonly parts: readonly number[] }>();
/** Splits a frame into lit and emissive rectangles: left, top, width, height,
 * emissive. Equal neighbouring rows merge, so a flame costs a few quads. */
export function emissionPartition(spans: readonly number[], width: number, height: number): readonly number[] {
  const known = partitions.get(spans);
  if (known?.width === width && known.height === height) return known.parts;
  const parts: number[] = [];
  let previous: number[] = [], start = 0, index = 0;
  const close = (row: number): void => {
    for (let i = 0; i < previous.length; i += 3) parts.push(previous[i]!, start, previous[i + 1]!, row - start, previous[i + 2]!);
  };
  for (let row = 0; row < height; row++) {
    const segments: number[] = []; let left = 0;
    while (index < spans.length && spans[index]! <= row) {
      const from = spans[index + 1]!, span = spans[index + 2]!;
      if (spans[index] === row) {
        if (from > left) segments.push(left, from - left, 0);
        segments.push(from, span, 1); left = from + span;
      }
      index += 3;
    }
    if (left < width) segments.push(left, width - left, 0);
    if (segments.length !== previous.length || segments.some((value, i) => value !== previous[i])) { close(row); previous = segments; start = row; }
  }
  close(height);
  partitions.set(spans, { width, height, parts }); return parts;
}
/** Light coordinates for part of a ground sprite. The basis carries rotations
 * and reflections, which are not UV rectangles. */
export function groundLightBasis(out: LightBasis, ground: NonNullable<WebGLSourceOptions['ground']>,
  left: number, top: number, width: number, height: number): LightBasis {
  const { field, basis } = ground, a = basis?.a ?? 1, b = basis?.b ?? 0, c = basis?.c ?? 0, d = basis?.d ?? 1;
  out.u = (ground.worldX + a * left + c * top - field.left) / field.width; out.v = (ground.worldY + b * left + d * top - field.top) / field.height;
  out.ux = a * width / field.width; out.vx = b * width / field.height;
  out.uy = c * height / field.width; out.vy = d * height / field.height;
  return out;
}
