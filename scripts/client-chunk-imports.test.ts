import { expect, it } from 'vitest';
import { staticImports } from './client-chunk-imports.js';

it('traces minified Vite re-exports as eager edges alongside side effects and named imports', () => {
  expect(staticImports('import"./canvas.js";export{t as WebGLWorldPassBackend}from"./webgl.js";')).toEqual(['canvas.js', 'webgl.js']);
  expect(staticImports('export * from "./barrel.js"; import { render } from "./draw.js";')).toEqual(['barrel.js', 'draw.js']);
});

it('keeps lazy imports, comments and strings out of the static graph', () => {
  expect(staticImports(`const loader = () => import("./lazy.js"); /* import"./fake.js" */
    const example = 'export * from "./sample.js"'; export {loader, example};`)).toEqual([]);
});
