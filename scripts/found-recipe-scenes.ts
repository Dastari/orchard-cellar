import { bootstrapContentRegistry, townLawOf } from '../packages/sim/src/index.js';
import type { Stage, Traveller } from './travel-connected.js';

// An invented pattern for a disposable world. No release data is needed to play this scene.
const sample = { id: 'recipe:sample_untold', kind: 'recipe', schemaVersion: 1, output: { item: 'item:torch', count: 1 }, recipeKind: 'shaped', pattern: [['item:fiber', null, 'item:fiber'], [null, 'item:stone', null]] };
const tag = Date.now().toString(36).slice(-4);
const view = 'window.__orchardOverworld.snapshot()';
const found = `${view}.content.registry.recipes.has('${sample.id}')`;
const unseen = async (who: Traveller) => {
  if (await who.page.evaluate(found)) throw new Error('sample reached somebody who has not found it');
};
const openCrafting = async (who: Traveller) => {
  // A key pressed during arrival can be lost. Check the window before laying out goods.
  for (let press = 0; press < 3; press++) {
    await who.key('KeyC');
    await who.settle(800);
    if (await who.page.evaluate("window.__orchardOverworld.uiWindow() === 'crafting'")) return;
  }
  throw new Error('crafting window did not open');
};

export const FOUND_RECIPE_SCENES: Readonly<Record<string, (stage: Stage) => Promise<void>>> = {
  async trygoods(stage) {
    await stage.owner.world.connection.reducers.setUntoldRecipes({ recipes: JSON.stringify([sample]) });
    const maker = await stage.join(`Kim${tag}`);
    await maker.settled();
    await unseen(maker);
    await openCrafting(maker);
    await maker.lever('crafting', 'fiber', 1, 0);
    await maker.lever('crafting', 'fiber', 1, 2);
    // The Try it button at the default desktop size. A miss leaves every ingredient in place.
    const attempt = () => maker.page.mouse.click(778, 593, { delay: 90 });
    await maker.settle(700);
    await attempt();
    await maker.settle(700);
    await unseen(maker);
    await maker.until('kept-goods', `[...${view}.playerCells].filter(row => row.container === 'crafting' && row.itemKind === 'fiber').length === 2`);
    await maker.shot('missed');
    await maker.settle(3200);
    await maker.lever('crafting', 'stone', 1, 4);
    await maker.settle(1200);
    await unseen(maker);
    await maker.shot('laid-out');
    await attempt();
    await maker.until('sample-found', `${found} && ${view}.inventoryCursor?.itemKind === 'torch'`);
    await maker.shot('made-one');
    const neighbour = await stage.join(`Bea${tag}`);
    await neighbour.settled();
    await unseen(neighbour);
    console.log('Only the maker has the sample.');
  },
  async discover(stage) {
    const maker = await stage.join(`Kim${tag}`);
    await maker.settled();
    // Make the first roll certain for this scene, then give the disposable world its odds back.
    const id = 'balance:trade_discovery_first_per_mille';
    const before = await maker.page.evaluate(`${view}.content.registry.balances.get('${id}')`) as { value: number };
    const odds = async (value: number) => {
      const expectedRevision = BigInt(await maker.page.evaluate(`String(${view}.content.head.revision)`) as string);
      await stage.owner.world.connection.reducers.publishContentChangeSet({
        packId: 'live', expectedRevision, clientMutationId: `discover-${tag}-${value}`, deletes: '[]', note: 'Test learning a recipe by hand',
        upserts: JSON.stringify([{ id, kind: 'balance', json: JSON.stringify({ ...before, value }) }]),
      });
      await maker.until('odds', `${view}.content.registry.balances.get('${id}').value === ${value}`);
    };
    await odds(1000);
    try {
      await openCrafting(maker);
      for (const slot of [0, 1, 3, 4]) await maker.lever('crafting', 'plank', 1, slot);
      await maker.settle(800);
      await maker.shot('ready-to-make');
      await maker.page.mouse.click(798, 534, { delay: 90 });
      await maker.until('worked-out', `[...${view}.knownRecipes].some(row => row.sourceKind === 'discovery')`);
      await maker.page.mouse.move(850, 462);
      await maker.settle(350);
      await maker.shot('worked-out');
    } finally { await odds(before.value); }
  },
  /** Stage one of the sheets this chest really carries, then open it, take the sheet and read it. */
  async finddrawing(stage) {
    const reader = await stage.join(`Lox${tag}`), registry = bootstrapContentRegistry();
    const chest = townLawOf(registry)!.locked.find(({ id }) => id === 'wild_west_wood')!;
    const loot = registry.loots.get(chest.loot!)!;
    const sheet = loot.groups.find(group => group.id === 'drawing')!.entries.find(entry => entry.id === 'travellers_pack')!;
    await reader.look(3);
    await reader.light(14);
    await reader.to(Math.floor(chest.x / 16), Math.floor(chest.y / 16) + 1);
    await reader.settled();
    await reader.lever('bag', chest.key!.slice('item:'.length), 1);
    const publish = async (definition: unknown, phase: string) => {
      const expectedRevision = BigInt(await reader.page.evaluate(`String(${view}.content.head.revision)`) as string);
      await stage.owner.world.connection.reducers.publishContentChangeSet({
        packId: 'live', expectedRevision, clientMutationId: `sheet-${tag}-${phase}`, deletes: '[]', note: 'Look at a drawing in a chest',
        upserts: JSON.stringify([{ id: loot.id, kind: 'loot', json: JSON.stringify(definition) }]),
      });
      await reader.until('sheet-table', `BigInt(${view}.content.head.revision) > ${expectedRevision}n`);
    };
    await publish({ ...loot, groups: [{ id: 'drawing', entries: [sheet] }] }, 'place');
    try {
      await reader.settle(4500);
      await reader.key('KeyE');
      await reader.settle(1400);
      await reader.shot('drawing-found');
      await reader.key('KeyE');
      const cell = await reader.until('taken', `[...${view}.playerCells].find(row => row.label === 'recipe:travellers_pack')`) as { container: string; index: number };
      if (cell.container !== 'hotbar') throw new Error('drawing did not go to the hotbar');
      await reader.key(`Digit${(cell.index + 1) % 10}`);
      await reader.settle(650);
      await reader.key('KeyI');
      await reader.settle(750);
      await reader.page.mouse.move(368 + cell.index * 60, 545);
      await reader.settle(1000);
      await reader.shot('drawing-inspected');
      await reader.key('Escape');
      await reader.settle(600);
      await reader.key('KeyF');
      await reader.until('read-sheet', `[...${view}.knownRecipes].some(row => row.recipeId === 'travellers_pack')`);
      await reader.settle(350);
      await reader.shot('drawing-opened');
    } finally { await publish(loot, 'restore'); }
  },
  async drawing(stage) {
    const reader = await stage.join(`Lox${tag}`);
    await reader.settled();
    await reader.lever('drawing', 'recipe:travellers_pack');
    await reader.key('Digit1');
    await reader.settle(900);
    await reader.shot('holding-drawing');
    await reader.key('KeyF');
    await reader.until('drawing-read', `[...${view}.knownRecipes].some(row => row.recipeId === 'travellers_pack')`);
    await reader.shot('drawing-read');
  },
};
