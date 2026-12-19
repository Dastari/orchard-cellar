import { expect, it, vi } from 'vitest';

// Vite development loads the entire module graph before tree shaking.
vi.mock('node:crypto', () => {
  throw new Error('Node crypto is unavailable in the Studio browser');
});

it('loads the Items lifecycle editor without the Node compiler dependencies', async () => {
  const model = await import('./model.js');
  expect(model.createLifecycleAuthoringState).toBeTypeOf('function');
});
