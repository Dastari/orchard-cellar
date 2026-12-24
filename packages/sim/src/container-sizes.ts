/**
 * Storage inside storage (owner decision Craft-D5). Every container has a size, and a container with things in it only
 * goes into a bigger one: a filled bag into a chest, a filled chest onto a cart, never the other way round and never
 * into its own size. An empty container holds nothing, so it is an ordinary item and goes wherever items go.
 *
 * The size of an item is content (`containerSize` on the item row). The size of a place that is not an item, such as
 * the hotbar or a ship's hold, is given here or by the code that owns the place.
 */

/** From small to big. */
export const CONTAINER_SIZES = ['small', 'large', 'vehicle'] as const;
export type ContainerSize = (typeof CONTAINER_SIZES)[number];

export function isContainerSize(value: string): value is ContainerSize {
  return (CONTAINER_SIZES as readonly string[]).includes(value);
}

/** The one rule. `size` is null for a thing or a place without a size: such a thing may not be filled, and such a place
 * (a crafting grid, an oven, the hands of somebody else in a trade) takes nothing filled. */
export function mayGoInto(
  thing: { readonly size: ContainerSize | null; readonly filled: boolean }, place: ContainerSize | null,
): boolean {
  if (!thing.filled) return true;
  if (thing.size === null || place === null) return false;
  return CONTAINER_SIZES.indexOf(thing.size) < CONTAINER_SIZES.indexOf(place);
}

/** Which goods a container takes, by their tags. An item with several tags fits as soon as one of them is on the list,
 * so a herb that is also a reagent goes into both kinds of pouch. A refused tag always wins. */
export interface GoodsRule {
  /** Any one of these is enough. Missing: everything that is not refused. */
  readonly takes?: readonly string[];
  readonly refuses?: readonly string[];
  /** A container with parts, such as a book with places for chapters and a pocket for pages. Its places are numbered
   * through, part after part, and each part takes its own goods. What the whole container refuses, every part refuses. */
  readonly parts?: readonly GoodsPart[];
}

/** Some of the places of a container, with goods of their own. */
export interface GoodsPart {
  readonly places: number;
  readonly takes: readonly string[];
  readonly refuses?: readonly string[];
}

/** The part a place belongs to and the number of its first place, or null for a container without parts and for a place
 * past the last one. */
export function goodsPartAt<Part extends GoodsPart>(parts: readonly Part[] | undefined, index: number): { readonly part: Part; readonly first: number } | null {
  let first = 0;
  for (const part of parts ?? []) {
    if (index < first + part.places) return { part, first };
    first += part.places;
  }
  return null;
}

/** Without `index` the question is whether the goods go in anywhere. */
export function goodsRuleAccepts(rule: GoodsRule, hasTag: (tag: string) => boolean, index?: number): boolean {
  if (rule.refuses?.some(hasTag) === true) return false;
  if (rule.parts === undefined) return rule.takes === undefined || rule.takes.some(hasTag);
  const parts = index === undefined ? rule.parts : [goodsPartAt(rule.parts, index)?.part].filter(part => part !== undefined);
  return parts.some(part => part.refuses?.some(hasTag) !== true && part.takes.some(hasTag));
}

/** Everything somebody has with them takes filled pouches, as a chest does, because a pouch only takes what its tags
 * allow. A filled chest never lies there: it is carried in the arms. */
const PLAYER_PLACE_SIZES: Readonly<Record<string, ContainerSize>> = Object.freeze({
  hotbar: 'large', equipment: 'large', stash: 'large', backpack: 'large',
});

/** The size of one of a player's own containers, or null for one that takes nothing filled. */
export function playerPlaceSize(container: string): ContainerSize | null {
  return Object.hasOwn(PLAYER_PLACE_SIZES, container) ? PLAYER_PLACE_SIZES[container]! : null;
}

/** The stack on the cursor is in somebody's hand. */
export const CURSOR_SIZE: ContainerSize = 'large';
