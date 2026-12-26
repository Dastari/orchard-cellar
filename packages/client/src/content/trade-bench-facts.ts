import {
  EMPTY_GRIMOIRE_RECORD, grimoireSpellPagesEnabled, HOTBAR_SLOT_COUNT, madeItemKinds, placeableObjectDefinition,
  runtimeItemContainerSize, runtimeItemHolds, type CharacterGrimoireRecord, type ContentRegistry, type ItemStack,
} from '@orchard/sim';
import { soakPlaces } from '@orchard/sim/bench-work';
import { ALCHEMY_TRACKS, EMPTY_ALCHEMY_KNOWN } from '@orchard/sim/alchemy';
import { alchemyFromJson, EMPTY_ALCHEMY_DESK, type OwnAlchemy } from '@orchard/sim/alchemy-desk';
import type { HotPiece } from '@orchard/sim/smithing';
import type { BenchWork, HotWork, OwnBookbindingJobRecord, OwnGrimoireRecord, WorldPlaceable } from '@orchard/world-bindings/types';
import type { TradeBenchFacts } from '@orchard/ui/game';
import type { FilledContainerCells } from '../net/filled-container-cells.js';
import type { ReadonlyPlayerContainerCells } from '../net/player-container-cells.js';

export interface TradeBenchSource {
  readonly registry: ContentRegistry;
  readonly placeable: Pick<WorldPlaceable, 'kind' | 'definitionId'> & { readonly id?: bigint; readonly stateJson?: string };
  readonly cells: ReadonlyPlayerContainerCells;
  /** What lies in the filled pouches: a bench takes from them too. */
  readonly filled?: Pick<FilledContainerCells, 'get' | 'revision'>;
  readonly backpackSlots: number;
  /** `player_industry.machineKinds`: the same array until the row changes. */ readonly record: readonly string[];
  readonly knownRecipes: Iterable<{ readonly recipeId: string }> & { readonly revision?: number };
  readonly ranks: Readonly<Record<string, number>>;
  /** Stations near enough for hot work, by the name in their tag. */ readonly near?: ReadonlySet<string>;
  /** The character's own row, the same object until it changes. */ readonly hotWork?: HotWork | null;
  /** What this character works on at a bench, the same object until it changes. */ readonly benchWork?: BenchWork | null;
  /** `own_alchemy`: the text of the row, null while the world has none. */ readonly alchemyJson?: string | null;
  /** The level of a skill track. */ readonly level?: (track: string) => number;
  /** The character's grimoire record and any active binding job on this bench. */
  readonly grimoire?: OwnGrimoireRecord | null;
  readonly bookbindingJob?: OwnBookbindingJobRecord | null;
}
interface Cell { readonly index: number; readonly itemKind: string; readonly quantity: number; readonly durability: number; readonly contents?: bigint | undefined }
/** The things of a smithy that open what is made at the anvil. */
const WORKS_FOR: Readonly<Record<string, string>> = { forge_hearth: 'anvil', quench_trough: 'anvil' };
const stateOf = (json: string | undefined): Readonly<Record<string, unknown>> => {
  try { const state: unknown = JSON.parse(json ?? '{}'); return state !== null && typeof state === 'object' ? state as Record<string, unknown> : {}; } catch { return {}; }
};
const pieceOf = (row: HotWork): HotPiece => ({ recipeId: row.recipeId, pumps: row.pumps, brightTick: row.brightTick ?? null, heats: row.heats, freeTick: row.freeTick,
  done: { draw: row.draw, flatten: row.flatten, bend: row.bend, punch: row.punch } });

/** What the open trade bench is and what the player brings to it. The answer stays the same object while nothing in it
 * changed, so an open bench is worked out again only when it has to be. */
export class TradeBenchFactsMemo {
  private key: readonly unknown[] = [];
  private facts: TradeBenchFacts | null = null;
  private alchemy: { readonly json: string; readonly own: OwnAlchemy } | null = null;
  private ownAlchemy(json: string | null): OwnAlchemy | null {
    if (json === null) return this.alchemy = null;
    if (this.alchemy?.json !== json) this.alchemy = { json, own: alchemyFromJson<OwnAlchemy>(json, { desk: EMPTY_ALCHEMY_DESK, known: EMPTY_ALCHEMY_KNOWN, forgiven: [] }) };
    return this.alchemy.own;
  }
  read(source: TradeBenchSource | null): TradeBenchFacts | null {
    if (source === null) { this.key = []; return this.facts = null; }
    const { registry, placeable, cells, filled, backpackSlots, record, knownRecipes, ranks, near, hotWork = null, benchWork = null, grimoire = null, bookbindingJob = null, alchemyJson = null, level } = source;
    const levels = Object.fromEntries(ALCHEMY_TRACKS.map((track) => [track, level?.(track) ?? 1]));
    const hearth = near?.has('forge_hearth') === true, trough = near?.has('quench_trough') === true;
    const key = [registry, placeable.id, placeable.definitionId, placeable.kind, cells.revision, filled?.revision, backpackSlots, record, knownRecipes.revision, JSON.stringify(ranks), hearth, trough, hotWork, benchWork, placeable.stateJson, grimoire, bookbindingJob, alchemyJson, ...Object.values(levels)];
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
    const stationResolved = WORKS_FOR[station] ?? station;
    const bookbindingRecord: CharacterGrimoireRecord = grimoire === null
      ? EMPTY_GRIMOIRE_RECORD
      : {
        claimedSpots: grimoire.claimedSpots,
        foundPages: grimoire.foundPages,
        selfFoundPages: grimoire.selfFoundPages,
        unsealedPages: grimoire.unsealedPages,
        boundChapters: grimoire.boundChapters,
        followedTrail: grimoire.followedTrail,
        earnedHints: Object.fromEntries(grimoire.earnedHints.map(({ key, hint }) => [key, hint])),
        chapterBooks: Object.fromEntries(grimoire.chapterBooks.map(({ chapterKind, bookItemKind }) => [chapterKind, bookItemKind])),
      };
    const bookbinding = stationResolved === 'bookbinding' && placeable.id !== undefined && grimoireSpellPagesEnabled(registry)
      ? {
        placeableId: placeable.id,
        record: bookbindingRecord,
        job: bookbindingJob === null ? null : {
          kind: (bookbindingJob.kind === 'bind' ? 'bind' : 'mend') as 'mend' | 'bind',
          trailSlug: bookbindingJob.trailSlug,
          pageNumber: bookbindingJob.pageNumber,
          outputItemKind: bookbindingJob.outputItemKind,
          startTick: bookbindingJob.startTick,
          endsTick: bookbindingJob.endsTick,
        },
      }
      : null;
    const soaking = soakPlaces(object.components.states, stateOf(placeable.stateJson));
    return this.facts = {
      registry, station: stationResolved, title: object.displayName, made: madeItemKinds(record), ranks, hearth, trough,
      hot: hotWork === null ? null : { piece: pieceOf(hotWork), fuelHeats: hotWork.fuelHeats },
      ...(benchWork === null || benchWork.placeableId !== placeable.id ? {} : { work: benchWork }),
      ...(soaking.length === 0 ? {} : { soaking }),
      ...(bookbinding === null ? {} : { bookbinding }),
      ...(station === 'alchemy' ? { alchemy: { own: this.ownAlchemy(alchemyJson), levels } } : {}),
      carried: { hotbar: container('hotbar', HOTBAR_SLOT_COUNT), backpack: container('backpack', backpackSlots), pouches },
      known: new Set([...knownRecipes].map(({ recipeId }) => recipeId)),
    };
  }
}
