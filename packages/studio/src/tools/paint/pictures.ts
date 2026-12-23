import { resolveObjectAppearance, type ContentRegistry, type Direction, type MapPrefabDocumentV2, type NpcContentDefinition } from '@orchard/sim';
import { opaquePortraitFrame, type OverworldArt } from '@orchard/engine';
import { loadGeneratedAsset, selectAtlasFrame, uiSlotArtByNeed, type LoadedAsset, type UiStudioImage, type UiStudioItem } from '@orchard/ui/studio';
import { actorPose, facesLeft, outfitLook, wardrobeArt, wardrobeFigures } from '@orchard/ui/wardrobe';
import { terrainPicture, type TerrainSample } from '../map/terrain-picture.js';

/** What slots call an item: its id without the word before the colon. */
export const itemKindOf = (id: string): string => id.slice(id.indexOf(':') + 1);

/** The pictures of the editor: real art, fetched when something first shows it. */
export class StudioPictures {
  readonly #assets = new Map<string, LoadedAsset | null>(); readonly #samples = new Map<string, UiStudioImage>(); readonly #waiting = new Set<string>();
  /** Dressed figures that wait for the sheets of their clothes. */
  #dressing = false; readonly #unhear: () => void;
  constructor(readonly changed: () => void, readonly terrainArt: () => OverworldArt | null, readonly registry: () => ContentRegistry | null) { this.#unhear = wardrobeArt.onChange(() => { if (this.#dressing) { this.#dressing = false; changed(); } }); }
  dispose(): void { this.#unhear(); }
  /** The pictures of items, for slots and for lists. */
  readonly items = uiSlotArtByNeed(name => this.asset(name), () => this.registry() ?? undefined);
  item(id: string): UiStudioItem { return { item: itemKindOf(id), art: this.items }; }
  /** Pictures that are still on their way. */
  get pending(): number { return this.#waiting.size + (this.#dressing ? 1 : 0); }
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
  /** Somebody as large as the place for them allows: without the empty edges of their frame. */
  person(name: string): UiStudioImage | undefined {
    const asset = this.asset(name), meta = asset?.metadata, frame = meta && (selectAtlasFrame(meta, 'idle_down', 0) ?? selectAtlasFrame(meta, 'idle', 0) ?? selectAtlasFrame(meta, 'base', 0)); return asset && frame ? { image: asset.image, frame: opaquePortraitFrame(asset, frame) } : this.frame(name);
  }
  /** A person as they are now: dressed from the wardrobe, or their one drawing. The face is for lists, the whole figure for the one who is worked on. */
  somebody({ actorAsset, outfit }: Pick<NpcContentDefinition, 'actorAsset' | 'outfit'>, part: 'face' | 'whole' = 'face', facing: Direction = 'down'): UiStudioImage | undefined {
    const flip = facesLeft(facing);
    if (outfit) {
      const look = outfitLook(outfit), figure = wardrobeFigures.figure(look, actorPose(look, { facing, moving: false, frame: 0 }, wardrobeArt.wardrobe)); if (figure === null) { this.#dressing = true; return undefined; }
      return { image: figure.image, frame: part === 'face' ? { x: 18, y: 6, width: 28, height: 28 } : { x: 12, y: 6, width: 40, height: 43 }, ...(flip ? { flip } : {}) };
    }
    const asset = this.asset(actorAsset), frame = asset && facing !== 'down' ? selectAtlasFrame(asset.metadata, `idle_${facing === 'left' ? 'right' : facing}`, 0) : null;
    return asset && frame ? { image: asset.image, frame: opaquePortraitFrame(asset, frame), ...(flip ? { flip } : {}) } : this.person(actorAsset);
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
