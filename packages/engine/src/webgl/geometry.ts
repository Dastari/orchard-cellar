import { cleanupWebGL, collectWebGLCleanup } from './cleanup.js';
import { createWorldProgram, type WorldProgram } from './shaders.js';
import { requireWebGL, WebGLWorldPassError } from './failure.js';
import type { CanvasState } from './canvas-adapter.js';
import type { CanvasFilter } from './canvas-filter.js';

/** Floats per quad instance; the layout below must match the vertex shader. */
export const INSTANCE_STRIDE = 23;
const CAPACITY = 4096;
const LAYOUT = [[0, 4, 0], [1, 2, 4], [2, 4, 6], [3, 4, 10], [4, 2, 14], [5, 4, 16], [6, 3, 20]] as const;
const EMPTY = new Float32Array(0);

/** Light-target coordinates of a quad's origin and its two edges. */
export interface LightBasis { u: number; v: number; ux: number; vx: number; uy: number; vy: number }

/** The dissolve that keeps an actor visible behind raised terrain. */
export interface CutawayField {
  readonly centerX: number; readonly centerY: number; readonly radiusX: number; readonly radiusY: number;
  readonly cameraX: number; readonly cameraY: number; readonly scale: number;
  readonly baseAlpha: number; readonly stippleAlpha: number;
}

/** Batches affine quads as instances. Texture selection travels per instance,
 * so only state changes and unit exhaustion break a batch. */
export class WorldGeometry {
  private readonly program: WorldProgram;
  private readonly buffer: WebGLBuffer;
  private readonly vao: WebGLVertexArrayObject;
  private data = new Float32Array(CAPACITY * INSTANCE_STRIDE);
  private bufferBytes = 0;
  private disposed = false;
  private count = 0;
  draws = 0;
  quads = 0;
  constructor(private readonly gl: WebGL2RenderingContext) {
    this.program = createWorldProgram(gl);
    let buffer: WebGLBuffer | null = null, vao: WebGLVertexArrayObject | null = null;
    try {
      this.buffer = buffer = requireWebGL(gl.createBuffer(), 'webgl_buffer_unavailable');
      this.vao = vao = requireWebGL(gl.createVertexArray(), 'webgl_vertex_array_unavailable');
      gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.bufferData(gl.ARRAY_BUFFER, this.data.byteLength, gl.STREAM_DRAW); this.bufferBytes = this.data.byteLength;
      for (const [location, size, offset] of LAYOUT) {
        gl.enableVertexAttribArray(location);
        gl.vertexAttribPointer(location, size, gl.FLOAT, false, INSTANCE_STRIDE * 4, offset * 4);
        gl.vertexAttribDivisor(location, 1);
      }
      gl.disable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE); gl.disable(gl.DITHER); gl.enable(gl.BLEND);
    } catch (error) {
      this.data = EMPTY; this.bufferBytes = 0; this.disposed = true;
      const failures = collectWebGLCleanup([() => { if (buffer) gl.deleteBuffer(buffer); },
        () => { if (vao) gl.deleteVertexArray(vao); }, () => gl.deleteProgram(this.program.program)]);
      if (failures.length) throw new AggregateError([error, ...failures], 'webgl_geometry_constructor_cleanup_failed', { cause: error });
      throw error;
    }
  }
  /** CPU staging and GPU buffer are separate allocations of equal active size. */
  get cpuBytes(): number { return this.data.byteLength; }
  get gpuBytes(): number { return this.bufferBytes; }
  get bytes(): number { return this.cpuBytes + this.gpuBytes; }
  /** True when the next quad would not fit; the owner flushes with its units. */
  get full(): boolean { return this.count >= CAPACITY; }
  begin(width: number, height: number): void {
    this.count = this.draws = this.quads = 0;
    const gl = this.gl;
    gl.useProgram(this.program.program); gl.bindVertexArray(this.vao); gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
    this.target(width, height, false);
  }
  /** Texture rows start at the top. Rendering into a texture therefore flips
   * clip space, which keeps uploaded and rendered light in one orientation. */
  target(width: number, height: number, texture: boolean): void {
    const gl = this.gl;
    gl.uniform2f(this.program.resolution, width, height);
    gl.uniform1f(this.program.flip, texture ? -1 : 1);
    gl.viewport(0, 0, width, height);
  }
  filter(filter: CanvasFilter): void {
    this.gl.uniform1i(this.program.filterCount, filter.count);
    this.gl.uniformMatrix3fv(this.program.filterSteps, false, filter.matrices);
  }
  cutaway(field: CutawayField): void {
    const gl = this.gl;
    gl.uniform4f(this.program.cutawayFocus, field.centerX, field.centerY, field.radiusX, field.radiusY);
    gl.uniform3f(this.program.cutawayView, field.cameraX, field.cameraY, field.scale);
    gl.uniform2f(this.program.cutawayAlpha, field.baseAlpha, field.stippleAlpha);
  }
  state(state: CanvasState, height: number): void {
    const gl = this.gl, clip = state.clip;
    if (clip) {
      gl.enable(gl.SCISSOR_TEST);
      gl.scissor(Math.ceil(clip[0]), height - Math.floor(clip[3]),
        Math.max(0, Math.floor(clip[2]) - Math.ceil(clip[0])), Math.max(0, Math.floor(clip[3]) - Math.ceil(clip[1])));
    } else gl.disable(gl.SCISSOR_TEST);
    gl.blendEquation(gl.FUNC_ADD);
    switch (state.composite) {
      case 'source-over': gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); break;
      case 'multiply': gl.blendFuncSeparate(gl.DST_COLOR, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA); break;
      case 'lighter': gl.blendFunc(gl.ONE, gl.ONE); break;
      // Only light fields use it, with a picture made for this: what is there, times one plus the picture.
      case 'color-dodge': gl.blendFunc(gl.DST_COLOR, gl.ONE); break;
      case 'copy': gl.blendFunc(gl.ONE, gl.ZERO); break;
      case 'destination-in': gl.blendFunc(gl.ZERO, gl.SRC_ALPHA); break;
      default: throw new WebGLWorldPassError(`webgl_unsupported_composite:${state.composite}`);
    }
  }
  quad(x: number, y: number, width: number, height: number, u: number, v: number, uWidth: number, vHeight: number,
    r: number, g: number, b: number, a: number, light: LightBasis | null,
    operation: number, page: number, lightUnit: number, state: CanvasState): void {
    const m = state.matrix, data = this.data;
    let at = this.count++ * INSTANCE_STRIDE;
    data[at++] = m[0] * x + m[2] * y + m[4]; data[at++] = m[1] * x + m[3] * y + m[5];
    data[at++] = m[0] * width; data[at++] = m[1] * width;
    data[at++] = m[2] * height; data[at++] = m[3] * height;
    data[at++] = u; data[at++] = v; data[at++] = uWidth; data[at++] = vHeight;
    if (light === null) { data.fill(0, at, at + 6); at += 6; }
    else {
      data[at++] = light.u; data[at++] = light.v; data[at++] = light.ux; data[at++] = light.vx;
      data[at++] = light.uy; data[at++] = light.vy;
    }
    data[at++] = r; data[at++] = g; data[at++] = b; data[at++] = a * state.alpha;
    data[at++] = operation; data[at++] = page; data[at] = lightUnit;
  }
  flush(): void {
    if (this.count === 0) return;
    const gl = this.gl;
    // Orphan first: a buffer the GPU still reads must not stall this frame.
    gl.bufferData(gl.ARRAY_BUFFER, this.bufferBytes, gl.STREAM_DRAW);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.data, 0, this.count * INSTANCE_STRIDE);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, this.count);
    this.quads += this.count; this.count = 0; this.draws++;
  }
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true; this.count = 0; this.data = EMPTY; this.bufferBytes = 0;
    cleanupWebGL([() => this.gl.deleteBuffer(this.buffer), () => this.gl.deleteVertexArray(this.vao),
      () => this.gl.deleteProgram(this.program.program)], 'webgl_geometry_dispose_failed');
  }
}
