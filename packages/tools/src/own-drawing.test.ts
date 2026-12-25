import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { workspaceRoot } from './assets/load.js';
import { decodePng } from './assets/png.js';
import type { AssetSource } from './assets/types.js';
import { isOwnDrawing, ownDrawingFaults } from './own-drawing.js';

const read = (path: string): AssetSource => JSON.parse(readFileSync(new URL(path, workspaceRoot), 'utf8')) as AssetSource;
const sheetOf = (asset: AssetSource) => decodePng(readFileSync(new URL(asset.sourcePath!, workspaceRoot)));

describe('a sprite of our own drawing', () => {
  // More colours than a sprite can name, a shadow, several frames, a movement, an effect without a shadow.
  it.each(['buildings/building_cf_hearth_carpenter', 'props/prop_cf_hearth_fountain', 'props/prop_wild_hive', 'effects/effect_foot_puff'])('is the exact copy of its sheet: %s', path => {
    const asset = read(`packages/assets/${path}.sprite.json`);
    expect(isOwnDrawing(asset)).toBe(true);
    expect(new Set(ownDrawingFaults(asset, sheetOf(asset)))).toEqual(new Set([0]));
  });

  it('counts a changed pixel, a lost shadow and a moved frame', () => {
    const asset = read('packages/assets/props/prop_cf_hearth_fountain.sprite.json'), sheet = sheetOf(asset), [group, frames] = Object.entries(asset.frames)[0]!;
    const row = frames[0]!.findIndex(line => /[^.]/u.test(line)), at = frames[0]![row]!.search(/[^.]/u), line = frames[0]![row]!;
    const changed = [frames[0]!.map((other, index) => index === row ? `${line.slice(0, at)}.${line.slice(at + 1)}` : other), ...frames.slice(1)];
    expect(ownDrawingFaults({ ...asset, frames: { ...asset.frames, [group]: changed } }, sheet)[0]).toBe(1);
    const shadowless = Object.fromEntries(Object.entries(asset.sourcePalette!).filter(([, colour]) => colour !== asset.bakedShadowColor));
    expect(ownDrawingFaults({ ...asset, sourcePalette: shadowless }, sheet)[0]).toBeGreaterThan(0);
    expect(ownDrawingFaults({ ...asset, frames: { ...asset.frames, [group]: [...frames.slice(1), frames[0]!] } }, sheet).some(wrong => wrong > 0)).toBe(true);
  });

  it('refuses a sheet of another size, and knows a purchased crop', () => {
    const asset = read('packages/assets/props/prop_wild_hive.sprite.json');
    expect(() => ownDrawingFaults({ ...asset, size: [16, 32] }, sheetOf(asset))).toThrow('frames need');
    expect(isOwnDrawing({ sourcePath: 'references/art/some-pack/sheet.png' })).toBe(false);
  });
});
