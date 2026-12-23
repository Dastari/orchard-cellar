import type { ActorShadowStamp } from '../actor-shadow-stamps.js';
import { cleanupWebGL } from './cleanup.js';
import { requireWebGL, WebGLWorldPassError } from './failure.js';
import { bindForUpload, clampTexture, filterTexture, type TextureEntry } from './textures.js';

/** Quarter-tile receiver light for one terrain level, as Canvas resolves it. */
export interface LightPlane {
  readonly pixels: Uint8ClampedArray<ArrayBuffer>;
  readonly width: number; readonly height: number; readonly revision: number;
  /** Logical world origin and world pixels per texel. */
  readonly left: number; readonly top: number; readonly step: number;
}
/** Resolved ground light at one texel per world pixel, actor shadows included. */
export interface WebGLLightField {
  readonly entry: TextureEntry;
  readonly left: number; readonly top: number; readonly width: number; readonly height: number;
}
interface Plane { readonly entry: TextureEntry; pixels: LightPlane['pixels'] | null }
interface Target extends WebGLLightField {
  entry: TextureEntry; left: number; top: number; width: number; height: number;
  framebuffer: WebGLFramebuffer; pixels: LightPlane['pixels'] | null; signature: number[]; frame: number;
}
interface StampTexture { readonly entry: TextureEntry; used: number }
/** Queues one textured quad into the bound target. */
export interface LightTargetSink {
  open(framebuffer: WebGLFramebuffer, width: number, height: number): void;
  draw(entry: TextureEntry, x: number, y: number, width: number, height: number, sourceWidth: number, sourceHeight: number, multiply: boolean): void;
  close(): void;
  beforeWrite(entry: TextureEntry): void;
}
/** Levels kept on the GPU: a mountain of sixteen steps in one view. More are still drawn right, but uploaded again. */
const TARGET_LIMIT = 16, STAMP_LIMIT = 64, STAMP_IDLE_FRAMES = 60;

/** One texture per lit terrain level holds everything that darkens or colours
 * its ground. Ground art then needs one lookup instead of a tinted copy. */
export class LightTargets {
  private readonly targets = new Map<number, Target>();
  private readonly planes = new Map<number, Plane>();
  private readonly stamps = new Map<ActorShadowStamp, StampTexture>();
  private readonly scratch: number[] = [];
  private frame = 0;
  bytes = 0; uploads = 0; renders = 0;
  constructor(private readonly gl: WebGL2RenderingContext, private readonly sink: LightTargetSink) {}
  get count(): number { return this.targets.size + this.planes.size + this.stamps.size; }
  begin(): void {
    this.frame++; this.renders = 0;
    for (const [stamp, texture] of this.stamps) if (this.frame - texture.used > STAMP_IDLE_FRAMES) this.dropStamp(stamp, texture);
  }
  field(level: number, plane: LightPlane, stamps: readonly ActorShadowStamp[]): WebGLLightField {
    const width = plane.width * plane.step, height = plane.height * plane.step;
    let target = this.targets.get(level);
    // Producers may ask per terrain run; the answer is fixed for the frame.
    if (target !== undefined && target.frame === this.frame && target.pixels === plane.pixels) return target;
    if (target !== undefined && (target.width !== width || target.height !== height)) { this.dropTarget(level, target); target = undefined; }
    if (target === undefined) {
      if (this.targets.size >= TARGET_LIMIT) {
        let oldest: [number, Target] | undefined;
        for (const entry of this.targets) if (oldest === undefined || entry[1].frame < oldest[1].frame) oldest = entry;
        this.dropTarget(oldest![0], oldest![1]);
      }
      target = this.createTarget(width, height); this.targets.set(level, target);
    }
    target.frame = this.frame;
    const signature = this.scratch; signature.length = 0;
    signature.push(plane.left, plane.top, plane.revision);
    for (const stamp of stamps) {
      if (stamp.empty === true) continue;
      signature.push(stamp.revision, Math.round(stamp.anchorX) + stamp.offsetX, Math.round(stamp.anchorY) + stamp.offsetY, stamp.width, stamp.height);
    }
    if (target.pixels === plane.pixels && equal(signature, target.signature)) return target;
    const base = this.plane(level, plane);
    target.pixels = plane.pixels; target.left = plane.left; target.top = plane.top;
    target.signature = signature.slice();
    // Anything still queued may sample the previous contents of this target.
    this.sink.beforeWrite(target.entry);
    this.sink.open(target.framebuffer, width, height);
    try {
      this.sink.draw(base, 0, 0, width, height, plane.width, plane.height, false);
      for (const stamp of stamps) {
        if (stamp.empty === true) continue;
        const entry = this.stamp(stamp);
        this.sink.draw(entry, Math.round(stamp.anchorX) + stamp.offsetX - plane.left, Math.round(stamp.anchorY) + stamp.offsetY - plane.top,
          stamp.width, stamp.height, stamp.width, stamp.height, true);
      }
    } finally { this.sink.close(); }
    this.renders++;
    return target;
  }
  /** The quarter-tile plane itself, sampled smoothly. */
  plane(level: number, plane: LightPlane): TextureEntry {
    if (plane.pixels.length !== plane.width * plane.height * 4) throw new WebGLWorldPassError('webgl_light_plane_size');
    let held = this.planes.get(level);
    if (held !== undefined && (held.entry.width !== plane.width || held.entry.height !== plane.height)) { this.release(held.entry); held = undefined; }
    if (held === undefined) {
      if (this.planes.size >= TARGET_LIMIT && !this.planes.has(level)) {
        const [oldest, old] = this.planes.entries().next().value!; this.release(old.entry); this.planes.delete(oldest);
      }
      held = { entry: this.createTexture(plane.width, plane.height, true), pixels: null }; this.planes.set(level, held);
    }
    if (held.pixels !== plane.pixels || held.entry.revision !== plane.revision) {
      this.sink.beforeWrite(held.entry);
      this.write(held.entry, plane.pixels, plane.width, plane.height);
      held.pixels = plane.pixels; held.entry.revision = plane.revision;
    }
    return held.entry;
  }
  private write(entry: TextureEntry, pixels: Uint8ClampedArray<ArrayBuffer>, width: number, height: number): void {
    const { gl } = this;
    bindForUpload(gl, entry.texture);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    this.uploads++;
  }
  /** One actor shadow, sampled at its native pixels. */
  stamp(stamp: ActorShadowStamp): TextureEntry {
    let texture = this.stamps.get(stamp);
    if (texture !== undefined && (texture.entry.width < stamp.width || texture.entry.height < stamp.height)) { this.dropStamp(stamp, texture); texture = undefined; }
    if (texture === undefined) {
      if (this.stamps.size >= STAMP_LIMIT) {
        let oldest: [ActorShadowStamp, StampTexture] | undefined;
        for (const entry of this.stamps) if (oldest === undefined || entry[1].used < oldest[1].used) oldest = entry;
        this.dropStamp(oldest![0], oldest![1]);
      }
      texture = { entry: this.createTexture(stamp.width, stamp.height, false), used: this.frame }; this.stamps.set(stamp, texture);
    }
    texture.used = this.frame;
    if (texture.entry.revision !== stamp.revision) {
      this.sink.beforeWrite(texture.entry);
      this.write(texture.entry, stamp.pixels, stamp.width, stamp.height); texture.entry.revision = stamp.revision;
    }
    return texture.entry;
  }
  private createTexture(width: number, height: number, smooth: boolean): TextureEntry {
    const { gl } = this, texture = requireWebGL(gl.createTexture(), 'webgl_light_texture_unavailable');
    bindForUpload(gl, texture); clampTexture(gl); filterTexture(gl, smooth);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, width, height);
    this.bytes += width * height * 4;
    return { texture, width, height, revision: Number.NaN, smooth, batch: -1, unit: -1 };
  }
  private createTarget(width: number, height: number): Target {
    const { gl } = this, entry = this.createTexture(width, height, false);
    const framebuffer = requireWebGL(gl.createFramebuffer(), 'webgl_light_framebuffer_unavailable');
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, entry.texture, 0);
    const complete = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    if (!complete) throw new WebGLWorldPassError('webgl_light_framebuffer_incomplete');
    return { entry, framebuffer, left: 0, top: 0, width, height, pixels: null, signature: [], frame: this.frame };
  }
  private release(entry: TextureEntry): void { this.sink.beforeWrite(entry); this.gl.deleteTexture(entry.texture); this.bytes -= entry.width * entry.height * 4; }
  private dropStamp(stamp: ActorShadowStamp, texture: StampTexture): void { this.release(texture.entry); this.stamps.delete(stamp); }
  private dropTarget(level: number, target: Target): void {
    this.release(target.entry); this.gl.deleteFramebuffer(target.framebuffer); this.targets.delete(level);
  }
  /** A restored context starts empty; the next frame renders each level again. */
  invalidate(): void { this.targets.clear(); this.planes.clear(); this.stamps.clear(); this.bytes = 0; }
  dispose(): void {
    const { gl } = this, targets = [...this.targets.values()];
    const entries = [...targets, ...this.planes.values(), ...this.stamps.values()].map(({ entry }) => entry);
    this.invalidate();
    cleanupWebGL([...targets.map((target) => () => gl.deleteFramebuffer(target.framebuffer)),
      ...entries.map((entry) => () => gl.deleteTexture(entry.texture))], 'webgl_light_targets_dispose_failed');
  }
}
function equal(a: readonly number[], b: readonly number[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}
