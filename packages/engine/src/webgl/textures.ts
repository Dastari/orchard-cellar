import { cleanupWebGL } from './cleanup.js';
import { requireWebGL, WebGLWorldPassError } from './failure.js';
import { canvasRevision } from './hooks.js';
import { UPLOAD_UNIT } from './shaders.js';

export interface TextureEntry {
  texture: WebGLTexture; readonly width: number; readonly height: number; revision: number; smooth: boolean;
  /** Batch and unit that currently sample this texture. */
  batch: number; unit: number;
}
interface PageEntry extends TextureEntry {
  /** A canvas may be repainted by its producer. */ readonly repaintable: boolean;
  /** Frame that last drew this page. */ used: number;
}
export function imageDimensions(image: CanvasImageSource): { width: number; height: number } {
  if ('naturalWidth' in image) return { width: image.naturalWidth, height: image.naturalHeight };
  if ('videoWidth' in image) return { width: image.videoWidth, height: image.videoHeight };
  if ('displayWidth' in image) return { width: image.displayWidth, height: image.displayHeight };
  return { width: Number(image.width), height: Number(image.height) };
}

function repaintable(image: CanvasImageSource): boolean {
  return (typeof HTMLCanvasElement !== 'undefined' && image instanceof HTMLCanvasElement)
    || (typeof OffscreenCanvas !== 'undefined' && image instanceof OffscreenCanvas);
}

/** Uploads happen on a reserved unit, so they never disturb a batch's bindings. */
export function bindForUpload(gl: WebGL2RenderingContext, texture: WebGLTexture): void {
  gl.activeTexture(gl.TEXTURE0 + UPLOAD_UNIT); gl.bindTexture(gl.TEXTURE_2D, texture);
}
export function filterTexture(gl: WebGL2RenderingContext, smooth: boolean): void {
  const filter = smooth ? gl.LINEAR : gl.NEAREST;
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
}
export function clampTexture(gl: WebGL2RenderingContext): void {
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
}

/** Retains CPU page identities for restoration; presentation reset releases every reference. */
export class WorldTextures {
  private readonly pages = new Map<CanvasImageSource, PageEntry>();
  private readonly limit: number;
  private frame = 0;
  bytes = 0; uploads = 0;
  /** `beforeWrite` runs before a texture that queued quads sample is changed. */
  constructor(private readonly gl: WebGL2RenderingContext, private readonly beforeWrite: (entry: TextureEntry) => void = () => {},
    readonly budget = 192 * 1024 * 1024) {
    this.limit = Number(gl.getParameter(gl.MAX_TEXTURE_SIZE));
  }
  get count(): number { return this.pages.size; }
  begin(): void { this.frame++; }
  /** Without an explicit revision, a canvas uses the one its producer marked.
   * An unmarked canvas may change at any time, so NaN uploads it every draw. */
  page(image: CanvasImageSource, version?: number, smooth = false): TextureEntry {
    const { gl } = this;
    let entry = this.pages.get(image);
    if (entry !== undefined) entry.used = this.frame;
    const revision = version ?? ((entry === undefined ? repaintable(image) : entry.repaintable) ? canvasRevision(image) : 0);
    if (entry !== undefined && entry.revision === revision && entry.smooth === smooth) return entry;
    const size = imageDimensions(image);
    if (entry !== undefined && (entry.width !== size.width || entry.height !== size.height)) {
      this.beforeWrite(entry); this.remove(entry); this.pages.delete(image); entry = undefined;
    }
    const created = entry === undefined;
    if (entry === undefined) { entry = this.create(size.width, size.height, repaintable(image)); this.pages.set(image, entry); }
    else this.beforeWrite(entry);
    bindForUpload(gl, entry.texture);
    if (created || Number.isNaN(entry.revision)) clampTexture(gl);
    filterTexture(gl, smooth); entry.smooth = smooth;
    if (entry.revision !== revision) {
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      try {
        // Allocation and update both use the image's own size and format.
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image as TexImageSource);
      } catch (error) { throw new WebGLWorldPassError('webgl_page_upload_failed', error); }
      this.uploads++; entry.revision = revision;
    }
    return entry;
  }
  private create(width: number, height: number, canvas: boolean): PageEntry {
    if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1
      || width > this.limit || height > this.limit || width * height * 4 > this.budget / 4) throw new WebGLWorldPassError('webgl_texture_size');
    const bytes = width * height * 4;
    // What was not drawn for longest leaves first; map order, which is creation order, settles a tie.
    while (this.bytes + bytes > this.budget && this.pages.size > 0) {
      let oldest: CanvasImageSource | undefined, used = Infinity;
      for (const [image, page] of this.pages) if (page.used < used) { oldest = image; used = page.used; }
      this.release(oldest!);
    }
    const texture = requireWebGL(this.gl.createTexture(), 'webgl_texture_unavailable');
    this.bytes += bytes; return { texture, width, height, revision: Number.NaN, smooth: false, batch: -1, unit: -1, repaintable: canvas, used: this.frame };
  }
  /** Frees the texture of an image that will not be drawn again soon. */
  release(image: CanvasImageSource): void {
    const entry = this.pages.get(image);
    if (entry === undefined) return;
    this.beforeWrite(entry); this.remove(entry); this.pages.delete(image);
  }
  private remove(entry: TextureEntry): void { this.gl.deleteTexture(entry.texture); this.bytes -= entry.width * entry.height * 4; }
  invalidate(): void {
    for (const entry of this.pages.values()) {
      entry.texture = requireWebGL(this.gl.createTexture(), 'webgl_restore_texture_unavailable'); entry.revision = Number.NaN; entry.batch = -1;
    }
  }
  dispose(): void {
    const entries = [...this.pages.values()]; this.pages.clear(); this.bytes = 0;
    cleanupWebGL(entries.map((entry) => () => this.gl.deleteTexture(entry.texture)), 'webgl_textures_dispose_failed');
  }
}
