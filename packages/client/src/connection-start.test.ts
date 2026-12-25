import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const source = readFileSync(new URL('./overworld-main.ts', import.meta.url), 'utf8');

describe('the way into the world', () => {
  it('begins while the pictures of the windows load, not after them', () => {
    const asked = source.indexOf('const interfacePictures = Promise.all([loadOverworldArt(), loadUiKitArt()]);');
    const connects = source.indexOf('const network = new OverworldConnection('), waits = source.indexOf('await interfacePictures');
    expect(asked).toBeGreaterThan(-1);
    expect(connects).toBeGreaterThan(asked);
    expect(waits).toBeGreaterThan(connects);
    // What the connection may call before the pictures are there has to stand before the wait.
    const between = source.slice(connects, waits);
    expect(between).toContain('network.onSentToCamp =');
    expect(source.indexOf('let networkDirty = true;')).toBeLessThan(connects);
    expect(source.match(/network\.on[A-Z]\w* = /gu)).toHaveLength(1);
  });

  it('leaves the world when the pictures do not come', () => {
    expect(source).toContain('await interfacePictures.catch((error: unknown) => { network.dispose(); throw error; });');
  });
});
