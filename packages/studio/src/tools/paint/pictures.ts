import { resolveObjectAppearance, type MapPrefabDocumentV2 } from '@orchard/sim';
import type { OverworldArt } from '@orchard/engine';
import { loadGeneratedAsset, selectAtlasFrame, type LoadedAsset, type UiStudioImage } from '@orchard/ui/studio';
import { terrainPicture, type TerrainSample } from '../map/terrain-picture.js';

/** The pictures of the editor: real art, fetched when something first shows it. */
export class StudioPictures {
  readonly #assets = new Map<string, LoadedAsset | null>(); readonly #samples = new Map<string, UiStudioImage>(); readonly #waiting = new Set<string>();
  constructor(readonly changed: () => void, readonly terrainArt: () => OverworldArt | null) {}
  /** Pictures that are still on their way. */
  get pending(): number { return this.#waiting.size; }
  asset(name: string): LoadedAsset | undefined {
    const known = this.#assets.get(name); if (known !== undefined) return known ?? undefined;
    this.#assets.set(name, null); this.#waiting.add(name);
    void loadGeneratedAsset(name, 'summer').then(asset => { this.#assets.set(name, asset); }).catch(() => undefined).finally(() => { this.#waiting.delete(name); this.changed(); });
    return undefined;
  }
  /** One frame of an asset: the one that is named, or its first pose. */
  frame(name: string, group?: string, index = 0): UiStudioImage | undefined {
    const asset = this.asset(name); if (!asset) return undefined;
    const meta = asset.metadata, frame = (group === undefined ? null : meta.states?.[group] ?? selectAtlasFrame(meta, group, index)) ?? selectAtlasFrame(meta, 'base', 0) ?? selectAtlasFrame(meta, 'idle', 0)
      ?? Object.values(meta.states ?? {})[0] ?? Object.values(meta.variants ?? {})[0]?.[0] ?? Object.values(meta.animations)[0]?.[0];
    return frame ? { image: asset.image, frame } : undefined;
  }
  prefab(prefab: MapPrefabDocumentV2): UiStudioImage | undefined {
    const base = prefab.placements.reduce<(typeof prefab.placements)[number] | undefined>((best, one) => best ?? one, undefined); if (!base) return undefined;
    const { placement } = resolveObjectAppearance(base, prefab.presentation, undefined), asset = this.asset(placement.assetName); if (!asset) return undefined;
    const { visual } = placement, frame = visual.kind === 'state' ? asset.metadata.states?.[visual.name] : visual.kind === 'variant' ? asset.metadata.variants?.[visual.name]?.[visual.frameIndex] : selectAtlasFrame(asset.metadata, visual.name, 0);
    return frame ? { image: asset.image, frame } : this.frame(placement.assetName);
  }
  terrain(sample: TerrainSample): UiStudioImage | undefined {
    const known = this.#samples.get(sample.id); if (known) return known;
    const art = this.terrainArt(), made = art ? terrainPicture(art, sample) : null; if (made) this.#samples.set(sample.id, made); return made ?? undefined;
  }
  forgetTerrain(): void { this.#samples.clear(); }
}
