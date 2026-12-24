import { WorldLightingRenderer, celestialCastersFromOcclusion } from '@orchard/engine/world-lighting-renderer';
import { MAX_DIRECTIONAL_SHADOW_PIXELS, type DirectionalCaster } from '@orchard/engine/directional-shadows';
import { stageCasters } from '@orchard/engine/static-casters';
import type { CelestialLighting } from '@orchard/engine/celestial-lighting';
import type { LightOcclusionMap } from '@orchard/engine/light-occlusion';
import type { TileLightmap } from '@orchard/engine/lighting';
import type { TerrainArray } from '@orchard/engine/terrain-sampling';

const EMPTY_CASTERS: readonly DirectionalCaster[] = [];
/** Casters outside the reach of the view that come or go in one frame. A new column of them on a large screen takes some frames. */
const CASTERS_A_FRAME = 8;
/** Keep occlusion-derived casters and owner membership until the terrain or
 * 128-pixel window changes. Only moving contacts are refreshed each frame. */
export class GameplayCelestialPass {
  renderer: WorldLightingRenderer | null = null;
  private staticSource: LightOcclusionMap | undefined;
  private boundsX = Number.NaN;
  private boundsY = Number.NaN;
  private boundsWidth = 0;
  private boundsHeight = 0;
  private staticRevision = 0;
  private staticCasters: readonly DirectionalCaster[] = EMPTY_CASTERS;
  /** All that belong to the window; `staticCasters` is on its way there. */
  private wantedCasters: readonly DirectionalCaster[] = EMPTY_CASTERS;
  private readonly staticOwners = new Set<string | number>();
  private readonly moving: DirectionalCaster[] = [];
  resetRenderer(): void { this.renderer?.reset(); this.renderer = null; }
  clearStatic(): void {
    this.staticSource = undefined; this.staticCasters = this.wantedCasters = EMPTY_CASTERS;
    this.boundsX = this.boundsY = Number.NaN; this.staticOwners.clear(); this.moving.length = 0;
    this.staticRevision++;
  }
  private show(casters: readonly DirectionalCaster[]): void {
    this.staticCasters = casters; this.staticRevision++;
    this.staticOwners.clear();
    for (const caster of casters) this.staticOwners.add(caster.owner);
  }
  prepare(terrain: TerrainArray, lightOcclusion: LightOcclusionMap | undefined,
    movingCelestialCasters: readonly DirectionalCaster[], frameSky: CelestialLighting, lightmap: TileLightmap,
    cameraX: number, cameraY: number, viewportWidth: number, viewportHeight: number,
    terrainProjectionMargin: number, _collisionKey: string, debugEntitiesHidden: boolean): void {
    if (this.renderer?.terrain !== terrain) {
      this.resetRenderer(); this.renderer = new WorldLightingRenderer(terrain); this.clearStatic();
    }
    const x = Math.floor(cameraX / 128), y = Math.floor(cameraY / 128);
    const width = Math.ceil(viewportWidth / 128), height = Math.ceil(viewportHeight / 128);
    if (this.staticSource !== lightOcclusion || this.boundsX !== x || this.boundsY !== y
      || this.boundsWidth !== width || this.boundsHeight !== height) {
      // The next window along the way; anywhere else everything is there at once.
      const beside = Math.abs(this.boundsX - x) <= 1 && Math.abs(this.boundsY - y) <= 1 && this.boundsWidth === width && this.boundsHeight === height;
      this.wantedCasters = celestialCastersFromOcclusion(lightOcclusion, this.renderer.mapper,
        cameraX - 128, cameraY - 128 - terrainProjectionMargin,
        cameraX + viewportWidth + 128, cameraY + viewportHeight + 128 + terrainProjectionMargin);
      this.staticSource = lightOcclusion; this.boundsX = x; this.boundsY = y;
      this.boundsWidth = width; this.boundsHeight = height;
      if (!beside) this.show(this.wantedCasters);
    }
    // A caster that did not change stays the same one, and with it its shadow, whatever else on the map moved meanwhile.
    if (this.staticCasters !== this.wantedCasters) {
      const reach = MAX_DIRECTIONAL_SHADOW_PIXELS + 16;
      const next = stageCasters(this.staticCasters, this.wantedCasters, { left: cameraX - reach, right: cameraX + viewportWidth + reach,
        top: cameraY - reach - terrainProjectionMargin, bottom: cameraY + viewportHeight + reach + terrainProjectionMargin }, CASTERS_A_FRAME);
      if (next === this.staticCasters) this.wantedCasters = next; else this.show(next);
    }
    this.moving.length = 0;
    if (!debugEntitiesHidden) for (const caster of movingCelestialCasters) {
      if (!this.staticOwners.has(caster.owner)) this.moving.push(caster);
    }
    this.renderer.begin(frameSky, debugEntitiesHidden ? EMPTY_CASTERS : this.staticCasters,
      this.moving, lightmap, cameraX, cameraY, viewportWidth, viewportHeight,
      debugEntitiesHidden ? 0 : this.staticRevision);
  }
}
