import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { debugKey } from './debug-keys.js';

describe('the keys for looking under the picture', () => {
  it('leaves the world as it is when somebody types a name into the game (BUG-254)', () => {
    for (const letter of 'TESTERGHQWUZ') expect(debugKey(`Key${letter}`, false, false), letter).toBeNull();
  });

  it('knows G and H while the panel is open that names them', () => {
    expect(debugKey('F3', false, false)).toBe('panel');
    expect(debugKey('F3', false, true)).toBe('panel');
    expect(debugKey('KeyG', false, true)).toBe('collision');
    expect(debugKey('KeyH', false, true)).toBe('entities');
    expect(debugKey('KeyH', true, true)).toBeNull();
    expect(debugKey('KeyB', false, true)).toBeNull();
  });

  it('is the only way to them in the game, and closing the panel brings everything back', () => {
    const source = readFileSync(new URL('./overworld-main.ts', import.meta.url), 'utf8');
    expect(source).not.toMatch(/event\.code === '(?:KeyG|KeyH|F3)'/u);
    expect(source).toContain("if (!renderDiagnostics.enabled) { debugEntitiesHidden = false; setCollisionDebug(false); }");
  });
});
