import { spellBook } from '@orchard/sim/spell-book';
import { readFileSync } from 'node:fs';
import {
  AUTHORED_ITEM_LIFECYCLE_REGISTRATIONS,
  AUTHORED_LIFECYCLE_BUNDLE_SHA256,
} from '@orchard/lifecycle-authoring/generated';
import {
  bootstrapContentDefinitions,
  hearthFurnitureDefinition,
  createReadOnlySnapshot,
  raiseEvent,
  bootstrapContentRows,
  buildContentRegistry,
  compileItemDataGraph,
  createHandlerRegistry,
  type ItemContentDefinition,
} from '@orchard/sim';
import { describe, expect, it } from 'vitest';

import type { CachedContentRegistry } from './cache.js';
import {
  invalidateObjectGraphRegistryCache,
  objectGraphRegistryForContent,
} from './object-runtime.js';

interface LifecycleSourceBundleFixture {
  readonly revision: number;
  readonly handlers: readonly {
    readonly itemId: string;
    readonly event: 'onUse';
    readonly triggers?: readonly string[];
  }[];
}

interface ReviewedInertItemGroup {
  readonly classification: string;
  readonly interactionPolicy: 'inert' | 'presentation_only_pending_decision';
  readonly advertisedCapabilities: readonly string[];
  readonly reason: string;
  readonly itemIds: readonly string[];
}

interface ReviewedInertItemManifest {
  readonly format: 'orchard-reviewed-inert-items-v1';
  readonly reviewedAgainst: {
    readonly bootstrapItemCount: number;
    readonly lifecycleRevision: number;
    readonly lifecycleBundleSha256: string;
    readonly authoredCallbackCount: number;
    readonly inertItemCount: number;
  };
  readonly groups: readonly ReviewedInertItemGroup[];
}

const lifecycleSource = JSON.parse(readFileSync(
  new URL('../../../lifecycle-authoring/source/bootstrap-item-on-use.source.json', import.meta.url),
  'utf8',
)) as LifecycleSourceBundleFixture;

const inertManifest = JSON.parse(readFileSync(
  new URL('../../../lifecycle-authoring/audit/reviewed-inert-items.json', import.meta.url),
  'utf8',
)) as ReviewedInertItemManifest;

const ACTIVE_CAPABILITY_TAGS = Object.freeze([
  'emits.light',
  'item.consumable',
  'item.document',
  'item.equipment',
  'item.food',
  'item.homestead_deed',
  'item.placeable',
  'item.seed',
  'item.tool',
  'item.vehicle',
  'item.weapon',
] as const);

function advertisedCapabilities(item: ItemContentDefinition): readonly string[] {
  const capabilities: string[] = [];
  if (item.onUse.length > 0) capabilities.push('component:onUse');
  if (item.durability !== undefined) capabilities.push('component:durability');
  if (item.equip !== undefined) capabilities.push('component:equip');
  if (item.food !== undefined) capabilities.push('component:food');
  if (item.light !== undefined) capabilities.push('component:light');
  if (item.tool !== undefined) capabilities.push('component:tool');
  if (item.vigour !== undefined) capabilities.push('component:vigour');
  for (const tag of ACTIVE_CAPABILITY_TAGS) {
    if (item.tags.includes(tag)) capabilities.push(`tag:${tag}`);
  }
  return Object.freeze(capabilities.sort());
}

function catalogItems(): readonly ItemContentDefinition[] {
  return bootstrapContentDefinitions().filter(
    (definition): definition is ItemContentDefinition => definition.kind === 'item',
  );
}

function inertItemsById(): ReadonlyMap<string, ReviewedInertItemGroup> {
  return new Map(inertManifest.groups.flatMap((group) => (
    group.itemIds.map((itemId) => [itemId, group] as const)
  )));
}

describe('bootstrap item lifecycle catalog ownership', () => {
  it('partitions every bootstrap item into exactly one generated, data-graph, transaction or reviewed actionless owner', () => {
    const items = catalogItems();
    const catalogIds = items.map(({ id }) => id).sort();
    const catalogIdSet = new Set<string>(catalogIds);
    const callbackCounts = new Map<string, number>();
    for (const handler of lifecycleSource.handlers) {
      callbackCounts.set(handler.itemId, (callbackCounts.get(handler.itemId) ?? 0) + 1);
    }
    const inertIds = inertManifest.groups.flatMap(({ itemIds }) => itemIds).sort();
    const callbackIds = [...callbackCounts.keys()].sort();

    expect(inertManifest.format).toBe('orchard-reviewed-inert-items-v1');
    expect(lifecycleSource.revision).toBe(51);
    expect(items).toHaveLength(1678);
    expect(callbackIds).toHaveLength(356);
    expect(inertIds).toHaveLength(479);
    expect(inertManifest.reviewedAgainst).toEqual({
      bootstrapItemCount: 1678,
      dataGraphItemCount: 284,
      transactionItemCount: actionOwners.furnitureTransactions.itemIds.length + actionOwners.spellTransactions.itemIds.length,
      lifecycleRevision: 51,
      lifecycleBundleSha256: AUTHORED_LIFECYCLE_BUNDLE_SHA256,
      authoredCallbackCount: 356,
      inertItemCount: 479,
    });
    expect([...callbackCounts].filter(([, count]) => count !== 1)).toEqual([]);
    expect(callbackIds.filter((itemId) => !catalogIdSet.has(itemId))).toEqual([]);
    expect(inertIds.filter((itemId, index) => inertIds.indexOf(itemId) !== index)).toEqual([]);
    expect(inertIds.filter((itemId) => callbackCounts.has(itemId))).toEqual([]);
    expect([...callbackIds, ...inertIds, ...actionOwners.dataGraph.itemIds, ...actionOwners.furnitureTransactions.itemIds, ...actionOwners.spellTransactions.itemIds].sort()).toEqual(catalogIds);
  });

  it('requires reviewed capability evidence for every actionless item', () => {
    const inertById = inertItemsById();
    const items = catalogItems();
    const callbackIds = new Set(lifecycleSource.handlers.map(({ itemId }) => itemId));

    for (const item of items) {
      if (callbackIds.has(item.id) || actionOwners.dataGraph.itemIds.includes(item.id) || actionOwners.furnitureTransactions.itemIds.includes(item.id) || actionOwners.spellTransactions.itemIds.includes(item.id)) continue;
      const review = inertById.get(item.id);
      expect(review, `missing inert review for ${item.id}`).toBeDefined();
      expect(review?.reason.length, `${item.id} review reason`).toBeGreaterThan(0);
      expect(review?.advertisedCapabilities, `${item.id} advertised capabilities`)
        .toEqual(advertisedCapabilities(item));
      expect(item.onUse, `${item.id} data graph must remain actionless while inert`).toEqual([]);
    }

    expect(inertManifest.groups.filter(
      ({ interactionPolicy }) => interactionPolicy === 'presentation_only_pending_decision',
    )).toEqual([]);
    expect(callbackIds).toContain('item:torch');
  });

  it('resolves item data graphs without leaving a competing code-owned lane', () => {
    invalidateObjectGraphRegistryCache();
    const built = buildContentRegistry(bootstrapContentRows());
    expect(built.report.valid).toBe(true);
    const content: CachedContentRegistry = {
      key: 'catalog-item-lifecycle-ownership',
      revision: 10n,
      contentHash: built.registry.contentHash,
      registry: built.registry,
    };
    const code = createHandlerRegistry(AUTHORED_ITEM_LIFECYCLE_REGISTRATIONS);
    const runtime = objectGraphRegistryForContent(code, content, 1);

    for (const item of built.registry.items.values()) {
      for (const graph of compileItemDataGraph(item, 1)) {
        const codeLane = code.registrations.filter((registration) => (
          registration.source === 'selectedItem'
          && registration.match.kind === 'definition'
          && registration.match.definitionId === item.id
          && registration.eventType === graph.eventType
        ));
        const graphLane = runtime.registrations.filter(({ id }) => id === graph.id);
        if (codeLane.length > 0) {
          expect(codeLane, `${item.id}:${graph.eventType} must have one code owner`).toHaveLength(1);
          expect(graphLane, `${graph.id} must be suppressed by its code owner`).toEqual([]);
        } else {
          expect(graphLane, `${graph.id} must remain the resolved data-graph owner`).toHaveLength(1);
        }
      }
    }
  });
});

const actionOwners = JSON.parse(readFileSync(new URL('../../../lifecycle-authoring/audit/reviewed-item-action-owners.json', import.meta.url), 'utf8')) as { readonly format: string; readonly dataGraph: { readonly itemIds: readonly string[] }; readonly spellTransactions: { readonly itemIds: readonly string[]; readonly reducers: readonly string[] }; readonly furnitureTransactions: { readonly itemIds: readonly string[]; readonly reducers: readonly string[] } };


const RAW_MUSHROOM=/^item:(?:red|purple|blue)_mushroom$/u;
it('proves the additional action owners against the actual registry and resolved dispatch lane', () => {
  const built = buildContentRegistry(bootstrapContentRows());
  expect(built.report.valid).toBe(true);
  const code = createHandlerRegistry(AUTHORED_ITEM_LIFECYCLE_REGISTRATIONS);
  const runtime = objectGraphRegistryForContent(code, {key:'four-owner-audit',revision:1n,contentHash:built.registry.contentHash,registry:built.registry},1);
  expect(actionOwners.format).toBe('orchard-reviewed-item-action-owners-v1');
  expect(actionOwners.dataGraph.itemIds).toHaveLength(284);
  expect(actionOwners.furnitureTransactions.itemIds).toHaveLength(526);
  // Gem dust gives a piece of furniture another style; the plans for the mage tower, the old house, the three island homes, the sunken court, the wood lodge, the old drains, the houses of the village, the bakery and the school, and the family beds teach a whole room at once.
  const styles: Readonly<Record<string, string>> = {'item:topaz_dust':'tower','item:emerald_dust':'grave','item:sapphire_dust':'frost','item:amethyst_dust':'country'};
  const setRecipes=[...built.registry.recipes.values()].filter(({id,unlockHint})=>/^recipe:furniture_(?:tower|old_house)_/u.test(id)||/^item:(?:garden|tent|farm_kitchen|shore_hut|sunken_court|wood_lodge|old_drains|inn|smithy|store|joiner|loom|yard|bakery|school|family_beds|cottage|square_house|river_house|rope_walk|tide_house|locks|darts)_plans$/u.test(unlockHint?.book??'')).map(({id})=>id as string), learned: string[]=[];
  for(const id of actionOwners.dataGraph.itemIds) {
    const item=built.registry.items.get(id)!, dish=item.tags.includes('food.dish'), food=!dish&&item.tags.includes('item.food');
    expect(item.retired,id).not.toBe(true);
    expect(item.tags,id).toContain(item.tags.includes('item.potion')?'alchemy.mixture':styles[id]!==undefined?'material.gem_dust':id.endsWith('_wine')?'drink.wine':dish?'food.dish':food?'item.food':RAW_MUSHROOM.test(id)?'alchemy.ingredient':'item.document');
    const selected={kind:id.slice(5),definitionId:id,tags:item.tags,count:1,containerId:'hotbar',slot:0};
    const tile={spaceId:'0',x:2,y:3,tags:[]};
    const result=raiseEvent(runtime,{type:'secondary',actor:{entityType:'player',id:'alice'},selectedItem:selected},createReadOnlySnapshot({
      tick:1n,registry:{engineVersion:1,revision:1n,contentHash:built.registry.contentHash,definitions:{}},
      space:{id:'0',kind:'overworld',tags:[]},calendar:{minuteOfDay:360,season:'spring'},selectedItem:selected,
      actor:{entityType:'player',id:'alice',tags:[],tile,bronze:0n,vitals:{hunger:5000,vigour:5000},inventory:[],worldRoles:[],homesteadRoles:{},questStates:{},statistics:{},skillRanks:{}},nearbyObjects:[],
    }));
    // A potion or a draught from the Alchemy Bench: its effect, one vial less, one more in the count.
    if(item.tags.includes('item.potion')){ const kind=id.slice(5); expect(result,id).toEqual({effects:[{applyEffect:{effectId:kind}},{consumeSelected:1},{statistic:{kind:'potions_drunk',subject:kind}}]}); continue; }
    // Each leaflet teaches its mixture. The herbalist’s notes teach two.
    if(item.tags.includes('alchemy.leaflet')){ expect(result,id).toEqual({effects:[{learnRecipes:Array.from({length:id==='item:herbalist_notes'?2:1},()=>expect.stringMatching(/^mixture:/u))},{consumeSelected:1}]}); continue; }
    // A glass of wine: its effect, one bottle less, one more in the count of drunk wines.
    if(id.endsWith('_wine')){ const kind=id.slice(5); expect(result,id).toEqual({effects:[{applyEffect:{effectId:kind}},{consumeSelected:1},{statistic:{kind:'wine_drunk',subject:kind}}]}); continue; }
    // A mushroom for the alchemist, eaten raw: one less, a turned stomach, one more in the count.
    if(RAW_MUSHROOM.test(id)){ expect(result,id).toEqual({effects:[{consumeSelected:1},{applyEffect:{effectId:'queasy'}},{statistic:{kind:'food_eaten',subject:id.slice(5)}}]}); continue; }
    // A good dish: its effect, one dish less, less hunger, one more in the count of eaten food.
    if(dish){ const kind=id.slice(5); expect(result,id).toEqual({effects:[{applyEffect:{effectId:kind}},{consumeSelected:1},{restoreHunger:item.food!.restoreCenti},{statistic:{kind:'food_eaten',subject:kind}}]}); continue; }
    // A tea: its effect, one cup less, one more in the count. It fills nobody.
    if(food&&item.food===undefined){ const kind=id.slice(5); expect(result,id).toEqual({effects:[{applyEffect:{effectId:kind}},{consumeSelected:1},{statistic:{kind:'food_eaten',subject:kind}}]}); continue; }
    if (item.tags.includes('trade.book')) {
      const pages = [...built.registry.recipes.values()].filter(recipe => recipe.unlockHint?.book === id).map(recipe => recipe.id);
      expect(pages.length, id).toBeGreaterThan(0);
      expect(result, id).toEqual({ effects: [{ learnRecipes: expect.arrayContaining(pages) }, { consumeSelected: 1 }] });
      continue;
    }
    // A drawing teaches the recipe that stands on it, so its content names none.
    if(id.startsWith('item:drawing_')) { expect(result,id).toEqual({effects:[{learnDrawing:true},{consumeSelected:1}]}); continue; }
    // Fruit and what an animal gives: eaten as it is, and some of it does good for a while.
    if(food){ const kind=id.slice(5), good=item.onUse.flatMap(({effects})=>effects.filter((effect)=>'applyEffect' in effect)); expect(result,id).toEqual({effects:[{consumeSelected:1},{restoreHunger:item.food!.restoreCenti},{statistic:{kind:'food_eaten',subject:kind}},...good]}); continue; }
    const plans=/^item:(?:(?:tower|old_house)_\w+|garden|tent|farm_kitchen|shore_hut|sunken_court|wood_lodge|old_drains|inn|smithy|store|joiner|loom|yard|bakery|school|family_beds|cottage|square_house|river_house|rope_walk|tide_house|locks|darts)_plans$/u.test(id)?item.onUse.flatMap(({effects})=>effects.flatMap(effect=>'learnRecipes' in effect?effect.learnRecipes:[])):[]; learned.push(...plans);
    expect(result,id).toEqual({effects:[styles[id]!==undefined?{setState:{style:styles[id]}}:{learnRecipes:plans.length>0?plans:[`recipe:${id.slice(5,-5)}`]},{consumeSelected:1}]});
  }
  // Every piece of the sets, of the garden, of the island homes, of the sunken court, of the wood lodge and of the old drains can be learned, from one book only. So can the tools for locks and the blowpipe.
  expect(learned.sort()).toEqual(setRecipes.sort()); expect(learned).toHaveLength(75 + 100 + 12 + 34 + 18 + 30 + 6 + 50 + 10 + 15 + 13 + 11 + 30 + 9 + 4 + 6);
  const world=readFileSync(new URL('../index.ts',import.meta.url),'utf8');
  expect(actionOwners.spellTransactions.reducers).toEqual(['castSpell', 'castSpellAt', 'tendMemoryStone', 'claimSpellPage', 'startPageMend', 'startChapterBind', 'collectBookbindingJob']);
  for (const reducer of actionOwners.spellTransactions.reducers) expect(world).toContain(`export const ${reducer} = spacetimedb.reducer`);
  // Mark and the lodestones work on the memory stones, and nothing else does.
  const stones: string[] = [...built.registry.items.values()].filter(({ tags }) => tags.includes('magic.memory_stone')).map(({ id }) => id);
  // The pages of a trail and the chapter they make: found, mended and bound, never cast.
  const pages = ['item:kindle_page_1', 'item:kindle_page_2_faded', 'item:kindle_page_2', 'item:kindle_page_3', 'item:kindle_chapter'];
  expect(actionOwners.spellTransactions.itemIds).toEqual(['item:aether_primer', 'item:flame_wall_book', 'item:wayfarer_charms', 'item:thunderhead_book', 'item:lamp_charms', 'item:river_charms', 'item:shelter_charms', 'item:ground_charms', 'item:daybreak_book', 'item:mirror_charms', 'item:starfall_book', ...stones.sort(),
    'item:warm_breeze_scroll', 'item:fair_wind_scroll', 'item:arrow_shell_scroll', 'item:root_bridge_scroll', 'item:mist_scroll', 'item:wisp_scroll', 'item:lantern_scroll', 'item:mend_scroll', 'item:ward_scroll', 'item:calm_scroll', ...pages]); expect(stones).toHaveLength(7);
  const { primers, scrolls } = spellBook(built.registry);
  expect([...primers.keys(), ...scrolls.keys()].map(kind => `item:${kind}`)).toEqual(actionOwners.spellTransactions.itemIds.filter(id => !stones.includes(id) && !pages.includes(id)));
  for (const id of actionOwners.spellTransactions.itemIds) {
    expect(compileItemDataGraph(built.registry.items.get(id)!, 1), id).toEqual([]);
    expect(code.registrations.filter(r => r.match.kind === 'definition' && r.match.definitionId === id), id).toEqual([]);
  }
  for(const id of actionOwners.furnitureTransactions.itemIds) {
    const eligible=hearthFurnitureDefinition(built.registry,id.slice(5));
    expect(eligible,id).not.toBeNull();
    expect(eligible!.definition.components.placement?.item,id).toBe(id);
    expect(compileItemDataGraph(built.registry.items.get(id)!,1),id).toEqual([]);
    expect(code.registrations.filter(r=>r.match.kind==='definition'&&r.match.definitionId===id),id).toEqual([]);
  }
  expect(actionOwners.furnitureTransactions.reducers).toEqual(['placeHearthFurniture','moveHearthFurniture','pickupHearthFurniture']);
  for(const reducer of actionOwners.furnitureTransactions.reducers)expect(world).toContain(`export const ${reducer} = spacetimedb.reducer`);
  expect(world).toContain("throw new SenderError('furniture_placement_required')");
});
