import { grownPlantGone, survivalDecorationResource, type ContentRegistry, type GrownPlant } from '@orchard/sim';
import type { WorldChunk } from '@orchard/sim/world-chunk';

/** A small plant or stone that the island grows by itself, without a line in the map. */
export interface GeneratedPlant extends GrownPlant { readonly variant: number; readonly animationOffset: number }

const isPlant = (value: unknown): value is GeneratedPlant => { const plant = value as Partial<Record<keyof GeneratedPlant, unknown>> | null; return typeof plant?.kind === 'string' && [plant.id, plant.tileX, plant.tileY, plant.variant, plant.animationOffset].every(Number.isSafeInteger); };
/** The plants as a published map carries them, which is where the game has them from. Landmarks travel with them, but are lines of the map. */
export const plantsIn = ({ records }: Pick<WorldChunk, 'records'>): readonly GeneratedPlant[] => records.flatMap(({ kind, value }) => {
  if (kind !== 'decoration' || !isPlant(value) || 'landmark' in value) return [];
  const { id, kind: name, tileX, tileY, variant, animationOffset } = value; return [{ id, kind: name, tileX, tileY, variant, animationOffset }];
});

/** The plants a map shows: without those it took away, and without those that are things of the world and come as its rows. */
export class GeneratedPlants {
  #all: readonly GeneratedPlant[] = [];
  #wild: { readonly all: readonly GeneratedPlant[]; readonly resources: unknown; readonly plants: readonly GeneratedPlant[] } | null = null;
  #standing: { readonly wild: readonly GeneratedPlant[]; readonly suppressions: readonly string[]; readonly plants: readonly GeneratedPlant[] } | null = null;
  /** True when these are other plants than before. */
  set(all: readonly GeneratedPlant[]): boolean { if (all === this.#all) return false; this.#all = all; return true; }
  wild(registry: Pick<ContentRegistry, 'resources'> | null): readonly GeneratedPlant[] {
    if (this.#wild === null || this.#wild.all !== this.#all || this.#wild.resources !== registry?.resources) this.#wild = { all: this.#all, resources: registry?.resources, plants: registry === null ? this.#all : this.#all.filter(plant => survivalDecorationResource(plant, registry) === null) };
    return this.#wild.plants;
  }
  standing(registry: Pick<ContentRegistry, 'resources'> | null, suppressions: readonly string[]): readonly GeneratedPlant[] {
    const wild = this.wild(registry);
    if (this.#standing === null || this.#standing.wild !== wild || this.#standing.suppressions !== suppressions) { const gone = new Set(suppressions); this.#standing = { wild, suppressions, plants: wild.filter(({ id }) => !grownPlantGone(gone, id)) }; }
    return this.#standing.plants;
  }
}
