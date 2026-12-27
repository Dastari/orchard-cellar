import { expect, it } from 'vitest';
import { HeldLightHint, LIGHT_HINT_MS } from './held-light-hint.js';

it('names the key of a light for a moment after it came to hand, and again only for another or a new one', () => {
  const hint = new HeldLightHint();
  expect(hint.shown(null, 0)).toBe(false);
  expect(hint.shown('lantern', 1_000)).toBe(true);
  expect(hint.shown('lantern', 1_000 + LIGHT_HINT_MS - 1)).toBe(true);
  expect(hint.shown('lantern', 1_000 + LIGHT_HINT_MS)).toBe(false);
  expect(hint.shown('lantern', 900_000)).toBe(false);
  expect(hint.shown('torch', 900_001)).toBe(true);
  expect(hint.shown(null, 900_002)).toBe(false);
  expect(hint.shown('torch', 900_003)).toBe(true);
});
