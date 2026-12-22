/** Add reviewed catalogue entries after their native crops and shapes exist.
 * Existing items and objects are preserved; every catalogue recipe is (re)written
 * as its shaped pattern and each item's resale is capped at 80% of the sale value
 * of its materials (no craft-and-sell loop). Run content:export afterwards. */
import { readFile, writeFile, access } from 'node:fs/promises';
import { resolve } from 'node:path';
import type { ItemContentDefinition, ObjectContentDefinition,
  RecipeContentDefinition, ShopContentDefinition } from '@orchard/sim';
import { HEARTH_FURNITURE_CATALOGUE, hearthFurniturePattern } from './hearth-furniture-catalogue.js';
import crops from './hearth-furniture-crops.json' with { type: 'json' };
const hearthArtFingerprint = (asset: string) => {
  let hash = 2166136261;
  for (const character of asset) { hash ^= character.charCodeAt(0); hash = Math.imul(hash, 16777619); }
  return (hash >>> 4) % 1296;
};
const root = resolve(import.meta.dirname, '../../..');
const directory = resolve(root, 'packages/assets/content');
async function read<T>(file: string): Promise<T[]> { return JSON.parse(await readFile(resolve(directory, `${file}.json`), 'utf8')) as T[]; }
const items = await read<ItemContentDefinition>('items'), objects = await read<ObjectContentDefinition>('objects');
const recipes = await read<RecipeContentDefinition>('recipes'), shops = await read<ShopContentDefinition>('shops');
const itemIds = new Set(items.map(item => item.id)), objectIds = new Set(objects.map(object => object.id));
const base = (id: string) => objects.find(object => object.id === `object:${id}`)!;
const storage = new Set(['townhouse_wardrobe', 'rustic_bookshelf', 'rustic_cupboard', 'townhouse_bookcase', 'townhouse_cabinet']);
/** Pots, tubs, barrels and table settings are sold by Harbour Provisions; everything else by Thread and Timber. */
const provisions = /_(potted_|climbing_ivy|table_|monstera|.*_tub$|.*_barrel$|hay_|flower_pot|cider_keg|firewood)/;
const crop = (suffix: string) => crops.entries.find(entry => entry.suffix === suffix) as (typeof crops.entries)[number] & {
  readonly base?: { readonly halfWidth: number; readonly depth: number }; readonly seatPoseOffset?: number;
  readonly tabletopSurface?: { readonly insetLeft: number; readonly insetTop: number; readonly width: number; readonly height: number; readonly liftPixels: number };
  readonly light?: { readonly profile: string; readonly offsetY: number; readonly radiusTiles: number }; readonly additionalFrames?: readonly unknown[];
} | undefined;
type Shop = 'shop:willow_furnisher' | 'shop:willow_storekeeper';
const newOffers: Record<Shop, Set<ShopContentDefinition['offers'][number]['item']>> = { 'shop:willow_furnisher': new Set(), 'shop:willow_storekeeper': new Set() };
for (const entry of HEARTH_FURNITURE_CATALOGUE) {
  const kind = `furniture_${entry.suffix}`, itemId = `item:${kind}` as const, objectId = `object:${kind}` as const;
  const recipeId = `recipe:${kind}` as const, planId = `item:${kind}_plan` as const;
  const shape = crop(entry.suffix);
  if (!shape && !objectIds.has(objectId)) throw new Error(`Review native crop first: ${kind}`);
  await access(resolve(root, `packages/assets/props/prop_cf_${kind}.sprite.json`));
  if (!itemIds.has(itemId)) items.push({ id: itemId, kind: 'item', schemaVersion: 1, displayName: entry.displayName,
    icon: { asset: `prop_cf_${kind}` }, maxStack: 16,
    tags: ['item.placeable', 'item.crafted', 'furniture', `furniture.${entry.style}`],
    economy: { buy: entry.priceBronze, sell: Math.floor(entry.priceBronze / 4) } } as unknown as ItemContentDefinition);
  if (shape && !objectIds.has(objectId)) {
    const { light, tabletopSurface: top } = shape, stove = shape.additionalFrames !== undefined;
    const template = storage.has(entry.suffix) ? base('furniture_rustic_chest')
      : light ? base('furniture_townhouse_table_lamp') : base('furniture_rustic_chair');
    const footprint = Array.from({ length: shape.gridHeight }, () => Array.from({ length: shape.gridWidth }, () => 15));
    const components = { ...template.components };
    delete components.furniture;
    const detail = top ? [top.insetLeft, top.insetTop, top.width, top.height, top.liftPixels] as const : shape.seatPoseOffset;
    const furniture = shape.layer === 'tabletop' ? ['t'] : shape.layer === 'wall' ? ['w'] : shape.base
      ? [shape.base.halfWidth, shape.base.depth, ...(detail === undefined ? [] : [detail])] : undefined;
    objects.push({ ...template, id: objectId, displayName: entry.displayName, components: {
      ...components,
      sprite: { asset: `prop_cf_${kind}`, ...(stove ? { animationByState: { default: 'off', lit: 'burn' } } : {}) },
      ...(light && template.components.light ? { light: { ...template.components.light, offsetY: light.offsetY,
        radiusTiles: light.radiusTiles, profile: light.profile === 'flame' ? 'flicker' as const : 'steady' as const } } : {}),
      collision: { footprint, blocksMovement: shape.base !== undefined, occludesLight: false },
      placement: { item: itemId, layer: shape.layer === 'standing' ? 'object' : 'overlay', spaces: ['residence'], facing: false, footprint, requiresRole: 'builder' },
      ...(furniture ? { furniture } : {}),
    } } as unknown as ObjectContentDefinition);
  }
  const pattern = hearthFurniturePattern(entry);
  const recipe: RecipeContentDefinition = { id: recipeId, kind: 'recipe', schemaVersion: 1,
    output: { item: itemId, count: 1 }, stationRequirement: { objectTag: 'station.workbench' }, unlockHint: { book: planId },
    recipeKind: 'shaped', pattern };
  const existing = recipes.findIndex(row => row.id === recipeId);
  if (existing >= 0) recipes[existing] = recipe; else recipes.push(recipe);
  const saleValue = pattern.flat().reduce((sum, cell) => sum + (cell === null ? 0 : items.find(item => item.id === cell)!.economy.sell), 0);
  const itemIndex = items.findIndex(row => row.id === itemId);
  const item = items[itemIndex]!;
  items[itemIndex] = { ...item, economy: { ...item.economy, sell: Math.max(1, Math.floor(saleValue * 0.8)) } };
  if (!itemIds.has(planId)) items.push({ id: planId, kind: 'item', schemaVersion: 1,
    displayName: `${entry.displayName} Plan`, icon: { asset: 'icon_cf_marlow_book' }, maxStack: 1,
    tags: ['item.document', 'furniture.plan'], economy: { buy: Math.ceil(entry.priceBronze / 20) * 10, sell: 0 },
    onUse: [{ id: 'read', verb: 'secondary', prompt: 'LEARN PLAN', conditions: [], effects: [{ learnRecipes: [recipeId] }, { consumeSelected: 1 }] }] } as unknown as ItemContentDefinition);
  const offers = newOffers[provisions.test(entry.suffix) && !itemIds.has(itemId) ? 'shop:willow_storekeeper' : 'shop:willow_furnisher'];
  offers.add(itemId); offers.add(planId);
}
const nextShops = shops.map(shop => {
  const added = newOffers[shop.id as Shop];
  if (!added) return shop;
  const sold = new Set(shops.flatMap(row => row.offers.map(offer => offer.item)));
  return { ...shop, offers: [...shop.offers, ...[...added].filter(item => !sold.has(item)).map(item => ({ item }))] };
});
// Village rooms name furniture by a short fingerprint of its art, so two pieces may not share one.
const fingerprints = new Map<number, string>();
for (const { components } of objects.filter(object => object.retired !== true)) {
  const asset = components.sprite?.asset;
  if (!asset || fingerprints.get(hearthArtFingerprint(asset)) === asset) continue;
  const other = fingerprints.get(hearthArtFingerprint(asset));
  if (other && (asset + other).includes('prop_cf_furniture_')) throw new Error(`Rename one: ${asset} and ${other} share a room fingerprint`);
  fingerprints.set(hearthArtFingerprint(asset), asset);
}
for (const [file, definitions] of [['items', items], ['objects', objects], ['recipes', recipes], ['shops', nextShops]] as const) {
  await writeFile(resolve(directory, `${file}.json`), JSON.stringify([...definitions].sort((a, b) => a.id.localeCompare(b.id)), null, 2) + '\n');
}
console.log('Authored reviewed base furniture catalogue; run content:export and validate before use.');
