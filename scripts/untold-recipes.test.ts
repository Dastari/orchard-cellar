import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, it } from 'vitest';
import { untoldRecipesBeside } from './untold-recipes.js';

const made: string[] = [];
afterEach(async () => { for (const folder of made.splice(0)) await rm(folder, { recursive: true }); });
const wiki = async (files: Readonly<Record<string, string>> | null) => {
  const root = await mkdtemp(join(tmpdir(), 'untold-')); made.push(root); await mkdir(join(root, 'quests'));
  if (files !== null) { await mkdir(join(root, 'untold-recipes')); for (const [name, text] of Object.entries(files)) await writeFile(join(root, 'untold-recipes', name), text); }
  return join(root, 'quests');
};
// Made up: a real one stands only on the private wiki.
const sample = JSON.stringify({ id: 'recipe:sample_untold', kind: 'recipe', schemaVersion: 1, output: { item: 'item:torch', count: 1 }, recipeKind: 'shapeless', inputs: [{ item: 'item:fiber', count: 2 }] });

it('reads the recipes beside the quests, and leaves the world alone where there are none', async () => {
  expect(await untoldRecipesBeside(undefined)).toBeNull(); expect(await untoldRecipesBeside(await wiki(null))).toBeNull();
  expect((await untoldRecipesBeside(await wiki({ 'a.json': sample, 'notes.md': 'x' })))!.map(({ id }) => id)).toEqual(['recipe:sample_untold']);
});
it('stops at a file it cannot read, without a word of what is in it or what it is called', async () => {
  const told = await untoldRecipesBeside(await wiki({ 'a.json': sample, 'secret_name.json': '{ secret words' })).catch((error: unknown) => String(error)); expect(told).toBe('Error: untold_recipe_unreadable:2');
  const lost = await untoldRecipesBeside(await wiki({ 'a.json': sample.replace('item:fiber', 'item:no_such_thing') })).catch((error: unknown) => String(error)); expect(lost).toBe('Error: untold_recipes_invalid:1: names an item that does not exist');
});
