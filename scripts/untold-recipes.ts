import { readdir, readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { bootstrapContentRegistry, parseRecipeDefinition, untoldRecipeProblems, type RecipeContentDefinition } from '@orchard/sim';
import { privateFolder } from './quest-letters.js';

/**
 * Recipes told to nobody are written on the private wiki, one file for each, in the folder `untold-recipes/` beside the
 * quests. A release hands them to the world; this repository and the content have only the rule. Nothing here ever prints
 * a recipe or the name of a file: a file is called by its place in the list.
 * `npx tsx scripts/untold-recipes.ts check <folder>` says whether the world would take them.
 */
export async function readUntoldRecipes(folder: string): Promise<readonly RecipeContentDefinition[]> {
  const files = (await readdir(folder)).filter((name) => name.endsWith('.json')).sort();
  return Promise.all(files.map(async (name, at) => {
    try { return parseRecipeDefinition(JSON.parse(await readFile(join(folder, name), 'utf8'))); } catch { throw new Error(`untold_recipe_unreadable:${at + 1}`); }
  }));
}

/** Before anything is published, so a release never stops halfway because of them. */
function inOrder(recipes: readonly RecipeContentDefinition[]): readonly RecipeContentDefinition[] {
  const problems = untoldRecipeProblems(bootstrapContentRegistry(), recipes);
  if (problems.length > 0) throw new Error(`untold_recipes_invalid:${problems.join('; ')}`);
  return recipes;
}

/** The recipes beside the quests a release was given. Null without that folder: then the world keeps what it has. */
export async function untoldRecipesBeside(quests: string | undefined): Promise<readonly RecipeContentDefinition[] | null> {
  if (quests === undefined || quests === '') return null;
  const folder = join(dirname(await privateFolder(quests)), 'untold-recipes');
  let recipes: readonly RecipeContentDefinition[];
  try { recipes = await readUntoldRecipes(folder); } catch (error) { if ((error as { code?: string }).code === 'ENOENT') return null; throw error; }
  return inOrder(recipes);
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [mode, folder] = process.argv.slice(2);
  if (mode !== 'check' || folder === undefined) throw new Error('usage: untold-recipes check FOLDER');
  console.log(`${inOrder(await readUntoldRecipes(await privateFolder(folder))).length} recipes, all in order`);
}
