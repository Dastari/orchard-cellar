import { WebGLWorldPassError } from './failure.js';

/** CSS filter functions the painter uses are 3×3 colour matrices. Each step
 * clamps before the next, as the Canvas filter chain does. */
export const FILTER_STEPS = 4;
export interface CanvasFilter { readonly count: number; /** Column-major mat3 per step. */ readonly matrices: Float32Array }

const cache = new Map<string, CanvasFilter | null>();
/** Row-major matrices from the Filter Effects specification. */
function matrix(name: string, amount: number): readonly number[] | null {
  const s = amount, i = 1 - Math.min(1, amount);
  switch (name) {
    case 'brightness': return [s, 0, 0, 0, s, 0, 0, 0, s];
    case 'saturate': return [.213 + .787 * s, .715 - .715 * s, .072 - .072 * s, .213 - .213 * s, .715 + .285 * s, .072 - .072 * s,
      .213 - .213 * s, .715 - .715 * s, .072 + .928 * s];
    case 'grayscale': return [.2126 + .7874 * i, .7152 - .7152 * i, .0722 - .0722 * i, .2126 - .2126 * i, .7152 + .2848 * i, .0722 - .0722 * i,
      .2126 - .2126 * i, .7152 - .7152 * i, .0722 + .9278 * i];
    case 'sepia': return [.393 + .607 * i, .769 - .769 * i, .189 - .189 * i, .349 - .349 * i, .686 + .314 * i, .168 - .168 * i,
      .272 - .272 * i, .534 - .534 * i, .131 + .869 * i];
    case 'hue-rotate': {
      const c = Math.cos(s * Math.PI / 180), n = Math.sin(s * Math.PI / 180);
      return [.213 + c * .787 - n * .213, .715 - c * .715 - n * .715, .072 - c * .072 + n * .928,
        .213 - c * .213 + n * .143, .715 + c * .285 + n * .140, .072 - c * .072 - n * .283,
        .213 - c * .213 - n * .787, .715 - c * .715 + n * .715, .072 + c * .928 + n * .072];
    }
    default: return null;
  }
}
/** Null means no filter. Unknown functions fail so the client can use Canvas. */
export function canvasFilter(value: string): CanvasFilter | null {
  const known = cache.get(value);
  if (known !== undefined) return known;
  let result: CanvasFilter | null = null;
  if (value !== 'none' && value !== '') {
    const steps = [...value.matchAll(/([a-z-]+)\(\s*(-?[\d.]+)(%|deg)?\s*\)/g)];
    if (steps.length === 0 || steps.length > FILTER_STEPS || steps.map((step) => step[0]).join(' ') !== value.trim().replace(/\s+/g, ' ')) {
      throw new WebGLWorldPassError(`webgl_unsupported_filter:${value}`);
    }
    const matrices = new Float32Array(FILTER_STEPS * 9);
    steps.forEach((step, index) => {
      const row = matrix(step[1]!, Number(step[2]) / (step[3] === '%' ? 100 : 1));
      if (row === null) throw new WebGLWorldPassError(`webgl_unsupported_filter:${value}`);
      for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) matrices[index * 9 + c * 3 + r] = row[r * 3 + c]!;
    });
    result = { count: steps.length, matrices };
  }
  if (cache.size >= 32) cache.clear();
  cache.set(value, result); return result;
}
