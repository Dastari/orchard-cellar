import {
  campAccess, pitchOnPlayer, PITCH_WORDS, runtimeNpcDefinition, villageBoards, activeSurvivalLandmarks, inPitch, isCampPiece, isProtectedPlace, pitchRefusal, privateAreasAt, SITE_REACH_FIXED,
  runtimeObjectFootprintTiles, runtimeResourceDefinition, survivalLandmarkRoleReservedAt, tileTargetWithinFixedReach,
  TILE_SIZE_FIXED, TOPSIDE_SPACE_ID, treeOverPitch, type MapRegion, type PitchRefusal,
} from '@orchard/sim';
import { farmGroundFromChunks, type FarmChunkSource } from '@orchard/sim/farm-land-chunks';
import type { IslandTile } from '@orchard/sim/farm-land-plots';
import { campKeepsOff } from '@orchard/sim/farm-places';
import { isScattered } from '@orchard/sim/wild-plants';
import { farmPlotRound } from './farm-deed-preview.js';
import type { OverworldView } from './net/overworld-connection.js';

export const needsCampHint = (camped: boolean, ownsLand: boolean): boolean => !camped && !ownsLand;

/** A bedroll has three cloth variants. The pitch number and the animation clock both change. */
export const campBedrollFrame = (ownerHex: string): number => Number.parseInt(ownerHex.slice(-8), 16) % 3;

/** The held pack owns F even on unsuitable ground. Never fall through to a nearby fire or door. */
export function campPackAction(item: string, pitched: boolean) {
  if (item !== 'camp_pack') return null;
  return {
    prompt(nearby: string | null, reason: PitchRefusal | null) {
      const interaction = nearby?.match(/\[E\][^\n]*?(?=\s+\[[A-Z]+\]|\n|$)/u)?.[0];
      const offer = reason ? PITCH_WORDS[reason] : pitched ? '[F] Move camp and bring your goods back' : '[F] Pitch camp';
      return interaction ? `${interaction}  ${offer}` : offer;
    },
    use(site: IslandTile, reason: PitchRefusal | null, send: (site: IslandTile, message: string) => void, refuse: (message: string) => void) {
      if (reason) refuse(PITCH_WORDS[reason]);
      else send(site, pitched ? 'Camp moved. Your goods come back as room opens in your bag.' : 'Camp pitched. Face the bedroll to sleep or pack up.');
    },
  };
}

/** The visible ground only. The world also keeps undisclosed places clear. */
export class CampPreview {
  #last = '';
  #reason: PitchRefusal | null = null;
  at(tile: IslandTile, position: { x: number; y: number }, source: FarmChunkSource,
    view: OverworldView, regions: readonly MapRegion[], visible: (id: string) => boolean): PitchRefusal | null {
    if (!tileTargetWithinFixedReach(position.x, position.y, tile, SITE_REACH_FIXED)) return 'camp_out_of_reach';
    const { registry } = view.content, { tileX, tileY } = tile;
    if (pitchOnPlayer(registry, tile, position)) return 'camp_step_back';
    for (const other of view.players) {
      if (other.spaceId !== TOPSIDE_SPACE_ID || Math.abs(other.x / TILE_SIZE_FIXED - tileX) > 4
        || Math.abs(other.y / TILE_SIZE_FIXED - tileY) > 4) continue;
      const id = other.identity.toHexString();
      if (id === view.identityHex || view.profiles.get(id)?.online !== true) continue;
      if (pitchOnPlayer(registry, tile, other)) return !other.shroud && !other.deck && visible(id) ? 'camp_player' : 'camp_occupied';
    }
    const stamp = [source.manifest.sourceHash, registry.contentHash, view.identityHex, tileX, tileY,
      view.npcs.revision, view.portals.revision, view.homesteads.revision, view.placeables.revision, view.chests.revision,
      view.soil.revision, view.hives.revision, view.resources.revision, view.worldItems.revision].join('/');
    if (this.#last === stamp) return this.#reason;
    const ground = farmGroundFromChunks(source, farmPlotRound(tileX, tileY), 6, true);
    if (!ground) return 'camp_needs_ground';
    this.#last = stamp;
    const near = (x: number, y: number, r: number) => Math.abs(x - tileX) <= r && Math.abs(y - tileY) <= r;
    const off = campKeepsOff(registry, view.portals);
    if (off.doors.some(p => near(p.tileX, p.tileY, 3))) return this.#reason = 'camp_door';
    if (off.plants.some(p => inPitch(tile, p.tileX, p.tileY))) return this.#reason = 'camp_occupied';
    if (villageBoards(registry).some(({ fields }) => inPitch(tile, fields.tileX, fields.tileY))) return this.#reason = 'camp_board';
    for (const npc of view.npcs) if (inPitch(tile, Math.floor(npc.x / TILE_SIZE_FIXED), Math.floor(npc.y / TILE_SIZE_FIXED))
      && runtimeNpcDefinition(registry, npc)) return this.#reason = 'camp_person';
    for (const home of view.homesteads) if (near(home.overworldTileX, home.overworldTileY, 4)) return this.#reason = 'camp_occupied';
    const own = [...view.placeables].find(row => row.kind === 'camp_bedroll' && isCampPiece(row.id) && row.placedBy.toHexString() === view.identityHex);
    for (const row of view.placeables) {
      if (row.carriedBy !== undefined || !near(row.tileX, row.tileY, 8) || (isCampPiece(row.id) && row.placedBy.toHexString() === view.identityHex)) continue;
      if ((row.kind === 'camp_bedroll' && isCampPiece(row.id) && near(row.tileX, row.tileY, 4))
        || inPitch(tile, row.tileX, row.tileY) || runtimeObjectFootprintTiles(registry, row).some(p => inPitch(tile, p.tileX, p.tileY))) return this.#reason = 'camp_occupied';
      if (treeOverPitch(tile, row.tileX, row.tileY)) return this.#reason = 'camp_cover';
    }
    for (const item of view.worldItems) if (inPitch(tile, Math.floor(item.x / TILE_SIZE_FIXED),
      Math.floor(item.y / TILE_SIZE_FIXED))) return this.#reason = 'camp_item';
    for (const row of view.chests) if (!(own && isCampPiece(row.id) && inPitch(own, row.tileX, row.tileY))
      && inPitch(tile, row.tileX, row.tileY)) return this.#reason = 'camp_occupied';
    for (const row of view.soil) if ((!own || !inPitch(own, row.tileX, row.tileY)) && inPitch(tile, row.tileX, row.tileY)) return this.#reason = 'camp_occupied';
    for (const row of view.hives) if (inPitch(tile, row.tileX, row.tileY)) return this.#reason = 'camp_occupied';
    const landmarks = activeSurvivalLandmarks(registry, TOPSIDE_SPACE_ID);
    this.#reason = pitchRefusal(tile, ground, (x, y) => {
      const spot = { spaceId: TOPSIDE_SPACE_ID, x: (x + .5) * TILE_SIZE_FIXED, y: (y + .5) * TILE_SIZE_FIXED };
      if (isProtectedPlace(registry, TOPSIDE_SPACE_ID, x, y)) return 'camp_village';
      return survivalLandmarkRoleReservedAt(landmarks, 'wildlife_feed', x, y)
        || privateAreasAt(registry, regions, spot, 0).length || privateAreasAt(registry, regions, { ...spot, deck: true }, 0).length
        ? 'camp_private_place' : null;
    });
    if (this.#reason) return this.#reason;
    for (const tree of view.resources) {
      if (tree.depleted) continue;
      const definition = runtimeResourceDefinition(registry, tree);
      if (definition?.visual.kind === 'tree') {
        if (treeOverPitch(tile, tree.tileX, tree.tileY)) return this.#reason = 'camp_tree';
      } else if (!isScattered(definition) && inPitch(tile, tree.tileX, tree.tileY)) return this.#reason = 'camp_occupied';
    }
    const neighbours = [...view.placeables].filter(row => row.carriedBy === undefined && near(row.tileX, row.tileY, 9)
      && !(isCampPiece(row.id) && row.placedBy.toHexString() === view.identityHex));
    return this.#reason = campAccess(registry, tile, ground, neighbours);
  }
}
