import { HOTBAR_SLOT_COUNT, madeItemKinds, placeableObjectDefinition, type ContentRegistry, type ItemStack } from '@orchard/sim';
import type { WorldPlaceable } from '@orchard/world-bindings/types';
import type { TradeBenchFacts } from '@orchard/ui/game';
import type { ReadonlyPlayerContainerCells } from '../net/player-container-cells.js';

export interface TradeBenchSource {
  readonly registry: ContentRegistry;
  readonly placeable: Pick<WorldPlaceable, 'kind' | 'definitionId'>;
  readonly cells: ReadonlyPlayerContainerCells;
  readonly backpackSlots: number;
  /** `player_industry.machineKinds`: the same array until the row changes. */ readonly record: readonly string[];
  readonly knownRecipes: Iterable<{ readonly recipeId: string }> & { readonly revision?: number };
  readonly ranks: Readonly<Record<string, number>>;
}

/** What the open trade bench is and what the player brings to it. The answer stays the same object while nothing in it
 * changed, so an open bench is worked out again only when it has to be. */
export class TradeBenchFactsMemo {
  private key: readonly unknown[] = [];
  private facts: TradeBenchFacts | null = null;
  read(source: TradeBenchSource | null): TradeBenchFacts | null {
    if (source === null) { this.key = []; return this.facts = null; }
    const { registry, placeable, cells, backpackSlots, record, knownRecipes, ranks } = source;
    const key = [registry, placeable.definitionId, placeable.kind, cells.revision, backpackSlots, record, knownRecipes.revision, JSON.stringify(ranks)];
    if (this.facts !== null && key.length === this.key.length && key.every((part, index) => part === this.key[index])) return this.facts;
    const object = placeableObjectDefinition(registry, placeable);
    const station = object?.components.identity?.tags.find((tag) => tag.startsWith('station.'))?.slice('station.'.length);
    this.key = key;
    if (!object || station === undefined) return this.facts = null;
    const container = (id: 'hotbar' | 'backpack', capacity: number) => {
      const slots: (ItemStack | null)[] = Array.from({ length: capacity }, () => null);
      for (const { index, itemKind, quantity, durability } of cells.container(id)) {
        if (index < capacity && quantity > 0) slots[index] = { itemKind, quantity, ...(durability > 0 ? { durability } : {}) };
      }
      return { id, capacity, slots };
    };
    return this.facts = {
      registry, station, title: object.displayName, made: madeItemKinds(record), ranks,
      carried: { hotbar: container('hotbar', HOTBAR_SLOT_COUNT), backpack: container('backpack', backpackSlots) },
      known: new Set([...knownRecipes].map(({ recipeId }) => recipeId)),
    };
  }
}
