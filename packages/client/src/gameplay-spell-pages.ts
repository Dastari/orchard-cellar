import { drawAuthoredOverworldObject, type WorldVisualBounds } from '@orchard/engine/overworld-art';
import { worldPointVisible } from '@orchard/engine/camera';
import type { PointLight } from '@orchard/engine/lighting';
import type { WorldDepthItem } from '@orchard/engine/renderer';
import { TILE_SIZE_FIXED, TILE_SIZE_PIXELS as TILE } from '@orchard/sim';
import { loadGeneratedAsset, type LoadedAsset } from '@orchard/ui';
import type { OwnNearbySpellPage } from '@orchard/world-bindings/types';
import type { WorldInteraction } from './world-interactions.js';

/**
 * Unclaimed spell pages lying in the world (wiki: Roadmap/Grimoire and Spell Pages; mock-up 10).
 *
 * The client only receives unclaimed spots within a small radius via `own_nearby_spell_pages`.
 * A small glint runs over each page (4 frames, then at least 3 seconds of rest); with
 * "reduced flashes" or reduced motion, the still frame stands steady instead. At night the page
 * keeps a soft warm glow of its own so a hero with a lantern does not walk past it.
 */

export type NearbySpellPageSpot = Pick<OwnNearbySpellPage, 'trailSlug' | 'spotId' | 'road' | 'kind' | 'tileX' | 'tileY' | 'reachTiles'>;

const KNOWN_ROADS = new Set(['fire', 'storm', 'rain', 'light', 'ways', 'ichor']);
/** 4 glint frames at 160 ms each (640 ms) followed by 3,200 ms of quiet rest = 3,840 ms cycle. */
const GLINT_FRAME_MS = 160;
const GLINT_ACTIVE_MS = 4 * GLINT_FRAME_MS;
const GLINT_CYCLE_MS = GLINT_ACTIVE_MS + 3_200;

export function spellPageAssetName(road: string): string {
  const normalized = road === 'dark' ? 'ichor' : road;
  return `prop_spell_page_${KNOWN_ROADS.has(normalized) ? normalized : 'light'}`;
}

/** Chooses the animation & frame for a world page glint: 4 pictures then ≥3s of rest, or steady `still` for reduced flashes. */
export function spellPageGlintFrame(nowMs: number, still: boolean): { readonly animation: 'glint' | 'still'; readonly frame: number } {
  if (still) return { animation: 'still', frame: 0 };
  const phase = ((nowMs % GLINT_CYCLE_MS) + GLINT_CYCLE_MS) % GLINT_CYCLE_MS;
  if (phase >= GLINT_ACTIVE_MS) return { animation: 'glint', frame: 0 };
  return { animation: 'glint', frame: Math.min(3, Math.floor(phase / GLINT_FRAME_MS)) };
}

/** Usual interact key (`[E]`) pickup for nearby unclaimed world page spots. Generic wording leaks no secret trail name. */
export function spellPageInteractions(
  spots: readonly NearbySpellPageSpot[],
  claim: (spot: NearbySpellPageSpot) => void,
): WorldInteraction<never>[] {
  return spots.map((spot) => ({
    kind: 'spell-page',
    stableId: `spell-page:${spot.trailSlug}:${spot.spotId}`,
    x: spot.tileX * TILE_SIZE_FIXED + TILE_SIZE_FIXED / 2,
    y: (spot.tileY + 1) * TILE_SIZE_FIXED,
    reachFixed: Math.max(1, spot.reachTiles) * TILE_SIZE_FIXED,
    prompt: '[E] Pick up loose page',
    activate: () => claim(spot),
  }));
}

export interface SpellPageScene {
  readonly context: CanvasRenderingContext2D;
  readonly visible: WorldVisualBounds;
  readonly lightVisible: WorldVisualBounds;
  readonly collectLights: boolean;
  readonly pointLights: PointLight[];
  readonly projectedLight: (light: PointLight) => PointLight;
  readonly cameraX: number;
  readonly cameraY: number;
  readonly scale: number;
  readonly nowMs: number;
  readonly still: boolean;
  readonly enqueueWorldDepth: (x: number, footY: number, item: WorldDepthItem) => void;
}

export class WorldSpellPages {
  private readonly loaded = new Map<string, LoadedAsset>();
  private readonly requested = new Set<string>();

  constructor(private readonly load: (name: string) => Promise<LoadedAsset> = loadGeneratedAsset) {}

  private assetFor(road: string): LoadedAsset | undefined {
    const name = spellPageAssetName(road);
    const cached = this.loaded.get(name);
    if (cached !== undefined) return cached;
    if (!this.requested.has(name)) {
      this.requested.add(name);
      this.load(name).then((art) => { this.loaded.set(name, art); }).catch(() => { this.requested.delete(name); });
    }
    return undefined;
  }

  enqueue(spots: readonly NearbySpellPageSpot[], scene: SpellPageScene): void {
    const { animation, frame } = spellPageGlintFrame(scene.nowMs, scene.still);
    for (const spot of spots) {
      const x = spot.tileX * TILE + TILE / 2;
      const footY = (spot.tileY + 1) * TILE;
      if (scene.collectLights && worldPointVisible(x, footY, scene.lightVisible)) {
        scene.pointLights.push(scene.projectedLight({
          worldX: x,
          worldY: footY - 6,
          radiusTiles: 2.2,
          color: { r: 255, g: 240, b: 174 },
          intensityPerMille: 420,
        }));
      }
      if (!worldPointVisible(x, footY, scene.visible)) continue;
      const art = this.assetFor(spot.road);
      if (art === undefined) continue;
      scene.enqueueWorldDepth(x, footY, {
        footY: footY - 2,
        tie: `spell-page:${spot.trailSlug}:${spot.spotId}`,
        draw: () => {
          drawAuthoredOverworldObject(scene.context, art, animation, frame, x, footY - 2, scene.cameraX, scene.cameraY, scene.scale);
        },
      });
    }
  }
}
