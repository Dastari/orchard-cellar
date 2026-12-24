import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { CASES, run } from './wood/woodgolden.mjs';
import type { WoodSet } from './wood/woodsquare.mjs';
import { readWoodSet, WOOD_KINDS, type WoodSheet } from './index.js';

const file = (name: string): URL => new URL(`./wood/data/${name}`, import.meta.url);
const golden = JSON.parse(readFileSync(new URL('./wood/golden.json', import.meta.url), 'utf8')) as Readonly<Record<string, string>>;

it('has a fixed test square for every kind of forest', () => {
  expect(CASES.map(({ name }) => name)).toEqual(Object.keys(golden));
  for (const kind of WOOD_KINDS) expect(golden).toHaveProperty(`patches of ${kind}`);
});

it.each(CASES.map(square => [square.name, square] as const))('paints "%s" to the byte as the workshop does from the drawn trees', async (name, square) => {
  const sets = new Map<string, WoodSet>();
  for (const kind of WOOD_KINDS) if (name.includes('kinds') || name.endsWith(` ${kind}`) || kind === 'pine') sets.set(kind, await readWoodSet(readFileSync(file(`${kind}.png`)), JSON.parse(readFileSync(file(`${kind}.json`), 'utf8')) as WoodSheet));
  expect(run(square, kind => sets.get(kind)!)).toBe(golden[name]);
});
