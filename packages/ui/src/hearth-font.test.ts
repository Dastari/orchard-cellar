import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { HEARTH_FACE_DATA } from './hearth-font-data.js';
import { hearthKnows, hearthWidth, type HearthFace } from './hearth-font.js';

const FACES = Object.keys(HEARTH_FACE_DATA) as HearthFace[];
const packages = fileURLToPath(new URL('../../', import.meta.url));

/** Every character inside the texts of a content file. */
function charactersIn(value: unknown, found: Set<string>): Set<string> {
  if (typeof value === 'string') for (const character of value) found.add(character);
  else if (Array.isArray(value)) for (const entry of value) charactersIn(entry, found);
  else if (value !== null && typeof value === 'object') for (const entry of Object.values(value)) charactersIn(entry, found);
  return found;
}

describe('Hearth letters', () => {
  it.each(FACES)('draws every character the game content uses in %s', (face) => {
    const folder = join(packages, 'assets/content'), found = new Set<string>();
    for (const file of readdirSync(folder)) {
      if (file.endsWith('.json')) charactersIn(JSON.parse(readFileSync(join(folder, file), 'utf8')), found);
    }
    expect([...found].filter(character => character >= ' ' && !hearthKnows(character, face))).toEqual([]);
  });

  it.each(FACES)('draws the marks the interface writes itself in %s', (face) => {
    expect([..."·•—–…×÷→←↑↓✓°‘’“”%+=#&@"].filter(character => !hearthKnows(character, face))).toEqual([]);
  });

  it.each(FACES)('writes a foreign accent as the plain letter in %s', (face) => {
    expect(hearthWidth('Zoë Kőrösi', face)).toBeGreaterThan(0);
    expect(hearthWidth('ő', face)).toBe(hearthWidth('o', face));
    expect(hearthKnows('ő', face)).toBe(true);
    expect(hearthKnows('漢', face)).toBe(false);
  });
});
