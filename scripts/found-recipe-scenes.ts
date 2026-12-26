import type { Stage, Traveller } from './travel-connected.js';

// An invented pattern for a disposable world. No release data is needed to play this scene.
const sample = { id: 'recipe:sample_untold', kind: 'recipe', schemaVersion: 1, output: { item: 'item:torch', count: 1 }, recipeKind: 'shaped', pattern: [['item:fiber', null, 'item:fiber'], [null, 'item:stone', null]] };
const tag = Date.now().toString(36).slice(-4);
const view = 'window.__orchardOverworld.snapshot()';
const found = `${view}.content.registry.recipes.has('${sample.id}')`;
const unseen = async (who: Traveller) => {
  if (await who.page.evaluate(found)) throw new Error('sample reached somebody who has not found it');
};

export const FOUND_RECIPE_SCENES: Readonly<Record<string, (stage: Stage) => Promise<void>>> = {
  async trygoods(stage) {
    await stage.owner.world.connection.reducers.setUntoldRecipes({ recipes: JSON.stringify([sample]) });
    const maker = await stage.join(`Kim${tag}`);
    await maker.settled();
    await unseen(maker);
    await maker.key('KeyC');
    await maker.settle(700);
    await maker.lever('crafting', 'fiber', 1, 0);
    await maker.lever('crafting', 'fiber', 1, 2);
    await maker.lever('crafting', 'stone', 1, 4);
    await maker.settle(1200);
    await unseen(maker);
    await maker.shot('laid-out');
    await maker.page.mouse.click(840, 530);
    await maker.until('sample-found', `${found} && ${view}.inventoryCursor?.itemKind === 'torch'`);
    await maker.shot('made-one');
    const neighbour = await stage.join(`Bea${tag}`);
    await neighbour.settled();
    await unseen(neighbour);
    console.log('Only the maker has the sample.');
  },
  async drawing(stage) {
    const reader = await stage.join(`Lox${tag}`);
    await reader.settled();
    await reader.lever('drawing', 'recipe:travellers_pack');
    await reader.key('Digit1');
    await reader.settle(900);
    await reader.shot('holding-drawing');
    await reader.key('Space');
    await reader.until('drawing-read', `[...${view}.knownRecipes].some(row => row.recipeId === 'travellers_pack')`);
    await reader.shot('drawing-read');
  },
};
