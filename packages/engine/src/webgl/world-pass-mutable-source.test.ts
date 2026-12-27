import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { worldPassLayout } from '../renderer.js';
vi.mock('./shaders.js', async (original) => ({ ...await original<object>(), createWorldProgram: () => ({ program: {} }) }));
import { handOverArt } from '@orchard/ui';
import { markCanvasRevision } from './hooks.js';
import { WebGLWorldPassBackend } from './world-pass-webgl.js';

const events: string[] = [];
let uploaded = '';
const gl = {
  TEXTURE0: 10, TEXTURE1: 11, TEXTURE_2D: 1, RGBA: 2, UNSIGNED_BYTE: 3,
  MAX_TEXTURE_SIZE: 4, NO_ERROR: 0,
  createTexture: () => ({}), createBuffer: () => ({}), createVertexArray: () => ({}),
  getParameter: () => 4096, getExtension: () => null, getError: () => 0,
  isContextLost: () => false,
  texImage2D: (...args: unknown[]) => {
    if (args.length > 6) return; // The backend's own white texel.
    uploaded = (args.at(-1) as TestCanvas).pixels;
    events.push(`upload:${uploaded}`);
  },
  drawArraysInstanced: () => events.push(`draw:${uploaded}`),
};
for (const name of ['deleteTexture', 'activeTexture', 'bindTexture', 'pixelStorei',
  'texParameteri', 'bindVertexArray', 'bindBuffer', 'bufferData', 'enableVertexAttribArray',
  'vertexAttribPointer', 'vertexAttribDivisor', 'disable', 'enable', 'useProgram', 'uniform2f', 'viewport',
  'uniform1i', 'uniform1f', 'blendEquation', 'blendFunc', 'blendFuncSeparate', 'scissor', 'bufferSubData',
  'clearColor', 'clear', 'deleteBuffer', 'deleteVertexArray', 'deleteProgram']) {
  Object.defineProperty(gl, name, { value: () => {} });
}
class TestCanvas {
  width = 32; height = 32; pixels = 'red';
  getContext(kind: string) { return kind === 'webgl2' ? gl : { fillRect() {} }; }
  addEventListener() {}
  removeEventListener() {}
}
class TestOffscreenCanvas { width = 32; height = 32; pixels = 'red'; }
function begin() {
  const backend = new WebGLWorldPassBackend();
  backend.reserve(64, 32, 0, 0);
  backend.begin(worldPassLayout(64, 32, 1, 1, '1x'));
  return backend;
}
beforeEach(() => {
  events.length = 0; uploaded = '';
  vi.stubGlobal('HTMLCanvasElement', TestCanvas);
  vi.stubGlobal('OffscreenCanvas', TestOffscreenCanvas);
  vi.stubGlobal('document', { createElement: () => new TestCanvas() });
});
afterEach(() => vi.unstubAllGlobals());

describe('mutable world source submission', () => {
  it.each([TestCanvas, TestOffscreenCanvas])('flushes old pixels before uploading a rewritten %s', Canvas => {
    const backend = begin(), source = new Canvas();
    try {
      backend.context.drawImage(source as unknown as CanvasImageSource, 0, 0);
      source.pixels = 'blue';
      backend.context.drawImage(source as unknown as CanvasImageSource, 32, 0);
      backend.flush();
      expect(events).toEqual(['upload:red', 'draw:red', 'upload:blue', 'draw:blue']);
      expect(backend.diagnostics.textureUploads).toBe(2);
    } finally { backend.dispose(); }
    expect(backend.bytes).toBe(0);
  });
  it('retains explicitly versioned sources until their producer changes revision', () => {
    const backend = begin(), image = new TestCanvas();
    const source = { image: image as unknown as CanvasImageSource, x: 0, y: 0, width: 32, height: 32 };
    const draw = (revision: number) => {
      backend.associateSource(source, { revision });
      backend.context.drawImage(source.image, 0, 0, 32, 32, 0, 0, 32, 32);
    };
    try {
      draw(1); draw(1); backend.flush();
      image.pixels = 'blue'; draw(2); backend.flush();
      expect(events).toEqual(['upload:red', 'draw:red', 'upload:blue', 'draw:blue']);
      expect(backend.diagnostics.textureUploads).toBe(2);
    } finally { backend.dispose(); }
  });
  it('does not collide with an explicit revision when submission becomes unversioned', () => {
    const backend = begin(), image = new TestCanvas();
    const source = { image: image as unknown as CanvasImageSource, x: 0, y: 0, width: 32, height: 32 };
    try {
      backend.associateSource(source, { revision: 1 });
      backend.context.drawImage(source.image, 0, 0, 32, 32, 0, 0, 32, 32);
      image.pixels = 'blue'; backend.context.drawImage(source.image, 32, 0); backend.flush();
      expect(events).toEqual(['upload:red', 'draw:red', 'upload:blue', 'draw:blue']);
    } finally { backend.dispose(); }
  });
  it('batches twelve art pages per draw and keeps submission order across the split', () => {
    const backend = begin();
    const pages = Array.from({ length: 13 }, () => { const page = new TestCanvas(); markCanvasRevision(page); return page as unknown as CanvasImageSource; });
    try {
      for (const page of pages) backend.context.drawImage(page, 0, 0);
      for (const page of pages.slice(1)) backend.context.drawImage(page, 0, 0);
      backend.flush();
      // Pages 1-12, then page 13 followed by 2-12, which still leaves it bound.
      expect(backend.diagnostics).toMatchObject({ drawCalls: 2, quads: 25, textureUploads: 13 });
    } finally { backend.dispose(); }
  });
  it('breaks a batch for blending and clips but not for alpha, position or fills', () => {
    const backend = begin(), page = new TestCanvas(), c = backend.context; markCanvasRevision(page);
    const draw = () => c.drawImage(page as unknown as CanvasImageSource, 0, 0);
    try {
      draw(); c.globalAlpha = .5; c.translate(3, 4); draw(); c.fillStyle = '#123456'; c.fillRect(0, 0, 5, 5); backend.flush();
      expect(backend.diagnostics.drawCalls).toBe(1);
      draw(); c.globalCompositeOperation = 'multiply'; draw(); c.beginPath(); c.rect(0, 0, 9, 9); c.clip(); draw(); backend.flush();
      expect(backend.diagnostics.drawCalls).toBe(4);
    } finally { backend.dispose(); }
  });
});

describe('pictures that have just come', () => {
  it('go over a few in each frame, before they count as loaded', () => {
    let now = 0; vi.spyOn(performance, 'now').mockImplementation(() => now);
    const backend = begin(), loaded: number[] = [], upload = gl.texImage2D;
    gl.texImage2D = (...args: unknown[]) => { upload(...args); if (args.length <= 6) now += 2; };
    try {
      for (let index = 0; index < 5; index += 1) handOverArt(new TestCanvas() as unknown as CanvasImageSource, () => { loaded.push(index); });
      expect(loaded).toEqual([]);
      const frame = () => { backend.begin(worldPassLayout(64, 32, 1, 1, '1x')); return loaded.length; };
      // Two milliseconds each, and three to spend: two in a frame.
      expect([frame(), frame()]).toEqual([2, 4]);
      backend.dispose(); expect(loaded).toEqual([0, 1, 2, 3, 4]);
      const later = vi.fn(); handOverArt(new TestCanvas() as unknown as CanvasImageSource, later); expect(later).toHaveBeenCalledTimes(1);
    } finally { gl.texImage2D = upload; vi.mocked(performance.now).mockRestore(); }
  });
});
