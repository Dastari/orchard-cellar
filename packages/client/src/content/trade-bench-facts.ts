import { HOTBAR_SLOT_COUNT, madeItemKinds, placeableObjectDefinition, runtimeItemContainerSize, runtimeItemHolds, type ContentRegistry, type ItemStack } from '@orchard/sim';
import type { HotPiece } from '@orchard/sim/smithing';
import type { HotWork, WorldPlaceable } from '@orchard/world-bindings/types';
import type { TradeBenchFacts } from '@orchard/ui/game';
import type { FilledContainerCells } from '../net/filled-container-cells.js';
import type { ReadonlyPlayerContainerCells } from '../net/player-container-cells.js';

export interface TradeBenchSource {
  readonly registry: ContentRegistry;
  readonly placeable: Pick<WorldPlaceable, 'kind' | 'definitionId'>;
  readonly cells: ReadonlyPlayerContainerCells;
  /** What lies in the filled pouches: a bench takes from them too. */
  readonly filled?: Pick<FilledContainerCells, 'get' | 'revision'>;
  readonly backpackSlots: number;
  /** `player_industry.machineKinds`: the same array until the row changes. */ readonly record: readonly string[];
  readonly knownRecipes: Iterable<{ readonly recipeId: string }> & { readonly revision?: number };
  readonly ranks: Readonly<Record<string, number>>;
  /** Stations near enough for hot work, by the name in their tag. */ readonly near?: ReadonlySet<string>;
  /** The character's own row, the same object until it changes. */ readonly hotWork?: HotWork | null;
}
interface Cell { readonly index: number; readonly itemKind: string; readonly quantity: number; readonly durability: number; readonly contents?: bigint | undefined }
/** The things of a smithy that open what is made at the anvil. */
const WORKS_FOR: Readonly<Record<string, string>> = { forge_hearth: 'anvil', quench_trough: 'anvil' };
const pieceOf = (row: HotWork): HotPiece => ({ recipeId: row.recipeId, pumps: row.pumps, brightTick: row.brightTick ?? null, heats: row.heats, freeTick: row.freeTick,
  done: { draw: row.draw, flatten: row.flatten, bend: row.bend, punch: row.punch } });

/** What the open trade bench is and what the player brings to it. The answer stays the same object while nothing in it
 * changed, so an open bench is worked out again only when it has to be. */
export class TradeBenchFactsMemo {
  private key: readonly unknown[] = [];
  private facts: TradeBenchFacts | null = null;
  read(source: TradeBenchSource | null): TradeBenchFacts | null {
    if (source === null) { this.key = []; return this.facts = null; }
    const { registry, placeable, cells, filled, backpackSlots, record, knownRecipes, ranks, near, hotWork = null } = source;
    const hearth = near?.has('forge_hearth') === true, trough = near?.has('quench_trough') === true;
    const key = [registry, placeable.definitionId, placeable.kind, cells.revision, filled?.revision, backpackSlots, record, knownRecipes.revision, JSON.stringify(ranks), hearth, trough, hotWork];
    if (this.facts !== null && key.length === this.key.length && key.every((part, index) => part === this.key[index])) return this.facts;
    const object = placeableObjectDefinition(registry, placeable);
    const station = object?.components.identity?.tags.find((tag) => tag.startsWith('station.'))?.slice('station.'.length);
    this.key = key;
    if (!object || station === undefined) return this.facts = null;
    const dense = (id: string, capacity: number, rows: Iterable<Cell>) => {
      const slots: (ItemStack | null)[] = Array.from({ length: capacity }, () => null);
      for (const { index, itemKind, quantity, durability, contents } of rows) {
        if (index < capacity && quantity > 0) slots[index] = { itemKind, quantity, ...(durability > 0 ? { durability } : {}), ...(contents === undefined ? {} : { contents }) };
      }
      return { id, capacity, slots };
    };
    const container = (id: 'hotbar' | 'backpack', capacity: number) => dense(id, capacity, cells.container(id));
    const pouches = (['equipment', 'hotbar', 'backpack'] as const).flatMap((id) => [...cells.container(id)]
      .filter(({ index, contents, itemKind }) => contents !== undefined && (id !== 'backpack' || index < backpackSlots) && runtimeItemContainerSize(registry, itemKind) === 'small')
      .sort((left, right) => left.index - right.index)
      .map(({ index, itemKind, contents }) => dense(`pouch:${id}:${index}`, runtimeItemHolds(registry, itemKind)?.places ?? 0, filled?.get(contents!) ?? [])));
    return this.facts = {
      registry, station: WORKS_FOR[station] ?? station, title: object.displayName, made: madeItemKinds(record), ranks, hearth, trough,
      hot: hotWork === null ? null : { piece: pieceOf(hotWork), fuelHeats: hotWork.fuelHeats },
      carried: { hotbar: container('hotbar', HOTBAR_SLOT_COUNT), backpack: container('backpack', backpackSlots), pouches },
      known: new Set([...knownRecipes].map(({ recipeId }) => recipeId)),
    };
  }
}
