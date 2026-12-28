import { farmLandRule } from '@orchard/sim/farm-land-rules';
import { SenderError, table, t } from 'spacetimedb/server';
import { type Identity } from 'spacetimedb';
import {
  campAccess, pitchOnPlayer, CAMP_BEDS, CAMP_OFFLINE_MICROS, CAMP_PIECES, campBed, campPieceId, pitchRefusal, treeOverPitch, runtimeResourceDefinition, runtimeNpcDefinition, villageBoards, inPitch, isCampPiece, isLoan, isPublicTool,
  areaIsOpen, anchorTile, newStationFire, isProtectedPlace, placeAreas, placeContains, type PlaceArea, privateAreasAt, PUBLIC_TOOLS, publicToolId, runtimeLandRules, runtimeObjectFootprintTiles,
  SURVIVAL_CHUNK_TILES, TILE_SIZE_FIXED, TOPSIDE_SPACE_ID, type ContentRegistry, type MapRegion,
} from '@orchard/sim';
import { farmGroundFromChunks, type FarmChunkSource } from '@orchard/sim/farm-land-chunks';
import { openQuestScene, openQuestShown, type QuestWords } from '@orchard/sim/quest-engine';
import { campKeepsOff } from '@orchard/sim/farm-places';
import { isScattered } from '@orchard/sim/wild-plants';
import { type IslandTile } from '@orchard/sim/farm-land-plots';
import { stationFireRow } from './behaviour/processors.js';
import { campThingRow } from './camp-things.js';
import { chunksOver, islandChunks } from './farm-land.js';
import type { WorldPlaceableRow, WorldReducerContext as Context } from './index.js';

/** One pitch per character. Only its visible pieces go to other players. */
export const island_camp = table({ name: 'island_camp' }, {
  id: t.u64().primaryKey().autoInc(), identity: t.identity().unique(), tileX: t.i16(), tileY: t.i16(),
});
/** A packed camp still counts. Never send the history of other characters. */
export const camp_history = table({ name: 'camp_history' }, { identity: t.identity().primaryKey() });
/** A failed search is valid only while the publication and the neighbouring tiles agree. */
export const blocked_tool = table({ name: 'blocked_tool' }, { slot: t.u32().primaryKey(), neighbours: t.string() });
/** A stranger can cook on the fire. They cannot help themselves to another cook's dinner. */
export const borrowed_station = table({ name: 'borrowed_station' }, {
  placeableId: t.u64().primaryKey(), identity: t.identity(), touched: t.u64(),
});
type Resource = NonNullable<ReturnType<Context['db']['world_resource']['id']['find']>>;
type Pitch = NonNullable<ReturnType<Context['db']['island_camp']['identity']['find']>>;
type Place = WorldPlaceableRow;
export type CampServices = {
  registry: (ctx: Context) => ContentRegistry;
  ground: (ctx: Context) => FarmChunkSource | null;
  words: (ctx: Context) => QuestWords;
  regions: (ctx: Context) => readonly MapRegion[];
  reserved: (ctx: Context, x: number, y: number) => boolean;
  soilId: (space: number, x: number, y: number) => string;
  returnBed: (ctx: Context, identity: Identity, id: string) => void;
  returnGoods: (ctx: Context, identity: Identity, place: Place, remove: boolean) => void;
};

function companion(ctx: Context, owner: Identity): boolean {
  if (owner.isEqual(ctx.sender)) return true;
  const party = ctx.db.player_party_member.identity.find(owner);
  return party !== null && ctx.db.player_party_member.identity.find(ctx.sender)?.partyId === party.partyId;
}

export function shopToolOpen(registry: ContentRegistry, row: Pick<Place, 'spaceId' | 'tileX' | 'tileY'>, hour: number): boolean {
  return privateAreasAt(registry, [], { spaceId: row.spaceId,
    x: (row.tileX + .5) * TILE_SIZE_FIXED, y: (row.tileY + .5) * TILE_SIZE_FIXED }, 0).every(area => areaIsOpen(area, hour));
}

type Open = (ctx: Context, row: Place) => boolean;
function loanRefusal(ctx: Context, row: Place, open?: Open): string | null {
  if (!isLoan(row.id)) return null;
  if (isCampPiece(row.id) && row.kind !== 'campfire') return companion(ctx, row.placedBy) ? null : 'camp_private';
  if (isPublicTool(row.id) && row.spaceId > TOPSIDE_SPACE_ID && !open?.(ctx, row)) return 'station_closed';
  const batch = ctx.db.borrowed_station.placeableId.find(row.id);
  return batch === null || batch.identity.isEqual(ctx.sender) ? null : 'station_in_use';
}

export function mayWorkHere(ctx: Context, row: Place, open?: Open): boolean {
  return loanRefusal(ctx, row, open) === null;
}

export function requireLoanAccess(ctx: Context, row: Place, open?: Open): void {
  const reason = loanRefusal(ctx, row, open);
  if (reason) throw new SenderError(reason);
}

/** Work on a station with something from the hand. A tool lent to everybody asks who has a batch in it and
 * whether the workshop is open; any other station asks whose land it stands on. */
export function requireStationWork(ctx: Context, row: Place | undefined, open: Open, land: { readonly ready: () => void; readonly own: () => void }): void {
  if (row) requireLoanAccess(ctx, row, open);
  if (row && isPublicTool(row.id)) land.ready(); else land.own();
}

/** Called on changes to the contents, never merely for opening a window. Close any other
 * empty windows in the same transaction before the first stack becomes visible. */
export function reserveBatch(ctx: Context, place: Place, empty: boolean): void {
  if (!isPublicTool(place.id) && !(isCampPiece(place.id) && place.kind === 'campfire')) return;
  const old = ctx.db.borrowed_station.placeableId.find(place.id);
  if (old && !old.identity.isEqual(ctx.sender)) throw new SenderError('station_in_use');
  if (empty) { ctx.db.borrowed_station.placeableId.delete(place.id); return; }
  const next = { placeableId: place.id, identity: ctx.sender, touched: ctx.timestamp.microsSinceUnixEpoch };
  if (old) ctx.db.borrowed_station.placeableId.update(next);
  else ctx.db.borrowed_station.insert(next);
  for (const active of [...ctx.db.active_placeable.by_placeable.filter(place.id)]) {
    if (!active.identity.isEqual(ctx.sender)) ctx.db.active_placeable.identity.delete(active.identity);
  }
}

export function campSoil(ctx: Context, x: number, y: number): Pitch | undefined {
  for (const pitch of ctx.db.island_camp.iter()) if (inPitch(pitch, x, y)) return pitch;
  return undefined;
}

export function campSoilAllowed(ctx: Context, x: number, y: number): boolean {
  const pitch = campSoil(ctx, x, y);
  return !pitch || (campBed(pitch, x, y) && pitch.identity.isEqual(ctx.sender));
}

function pack(ctx: Context, services: CampServices, pitch: Pitch): void {
  for (const [index] of CAMP_PIECES.entries()) {
    const place = ctx.db.world_placeable.id.find(campPieceId(pitch.id, index));
    if (!place) continue;
    if (!place.placedBy.isEqual(pitch.identity)) throw new SenderError('camp_changed');
    const batch = ctx.db.borrowed_station.placeableId.find(place.id);
    services.returnGoods(ctx, batch?.identity ?? pitch.identity, place, true);
    ctx.db.borrowed_station.placeableId.delete(place.id);
  }
  for (const dx of CAMP_BEDS) services.returnBed(ctx, pitch.identity, services.soilId(TOPSIDE_SPACE_ID, pitch.tileX + dx, pitch.tileY + 2));
  ctx.db.island_camp.id.delete(pitch.id);
}

export function expireLoans(ctx: Context, services: CampServices): void {
  const now = ctx.timestamp.microsSinceUnixEpoch;
  for (const pitch of [...ctx.db.island_camp.iter()]) {
    const since = ctx.db.player_rest.identity.find(pitch.identity)?.awaySinceMicros ?? 0n;
    if (since > 0n && now - since >= CAMP_OFFLINE_MICROS) pack(ctx, services, pitch);
  }
  for (const batch of [...ctx.db.borrowed_station.iter()]) {
    if (now - batch.touched < CAMP_OFFLINE_MICROS) continue;
    const place = ctx.db.world_placeable.id.find(batch.placeableId);
    if (place) services.returnGoods(ctx, batch.identity, place, false);
    ctx.db.borrowed_station.placeableId.delete(batch.placeableId);
  }
}

function put(ctx: Context, registry: ContentRegistry, owner: Identity, id: bigint, kind: string, tileX: number, tileY: number, spaceId = TOPSIDE_SPACE_ID): void {
  const object = `object:${kind}` as const, definition = registry.objects.get(object);
  if (!definition || definition.retired) throw new SenderError('placeable_definition_unavailable');
  const state = Object.fromEntries(Object.entries(definition.components.states ?? {}).map(([key, declaration]) => [key, declaration.default]));
  // Who borrows a hearth may use it but not light it, so it has to stand there burning.
  const hearth = kind === 'campfire' || kind === 'cooking_fire';
  ctx.db.world_placeable.insert({ ...campThingRow({ id, object, definition, spaceId, tileX, tileY, lit: hearth }, owner),
    stateJson: JSON.stringify(state) });
  // A free loan cannot supply a fresh log every time somebody moves camp.
  if (hearth) ctx.db.station_fire.insert(stationFireRow(id, 'needs_input',
    newStationFire('campfire', ctx.db.world_clock.id.find(0)?.authorityTick ?? 0n, false)));
}

function occupied(ctx: Context, registry: ContentRegistry, corner: IslandTile, side: number, spaceId = TOPSIDE_SPACE_ID): Set<string> {
  const taken = new Set<string>();
  for (const chunk of chunksOver(spaceId, corner.tileX - 4, corner.tileY - 4, side + 8)) {
    for (const row of ctx.db.world_placeable.by_chunk.filter([...chunk])) if (row.carriedBy === undefined) {
      taken.add(row.tileX + ',' + row.tileY);
      for (const tile of runtimeObjectFootprintTiles(registry, row)) taken.add(tile.tileX + ',' + tile.tileY);
    }
    for (const row of [...ctx.db.world_chest.by_chunk.filter([...chunk]), ...ctx.db.world_soil.by_chunk.filter([...chunk]),
      ...ctx.db.world_hive.by_chunk.filter([...chunk])]) taken.add(row.tileX + ',' + row.tileY);
  }
  return taken;
}

function privateTile(registry: ContentRegistry, regions: readonly MapRegion[], x: number, y: number): boolean {
  const spot = { spaceId: TOPSIDE_SPACE_ID, x: (x + 0.5) * TILE_SIZE_FIXED, y: (y + 0.5) * TILE_SIZE_FIXED };
  return privateAreasAt(registry, regions, spot, 0).length > 0 || privateAreasAt(registry, regions, { ...spot, deck: true }, 0).length > 0;
}

/** Keep paths to story sites clear even for players who cannot see the scene yet. */
export function questGround(registry: ContentRegistry, words: QuestWords): (x: number, y: number) => boolean {
  const resolve = placeAreas(registry), areas: PlaceArea[] = [], spots = new Set<string>();
  const keep = (at: IslandTile & { spaceId: number }) => {
    if (at.spaceId === TOPSIDE_SPACE_ID) spots.add(at.tileX + ',' + at.tileY);
  };
  for (const place of registry.places.values()) {
    const area = resolve(place.id);
    if (!place.retired && area?.spaceId === TOPSIDE_SPACE_ID) areas.push(area);
  }
  for (const quest of registry.quests.values()) if (!quest.retired) for (const stage of quest.stages) {
    for (const goal of stage.goals) {
      if (goal.kind === 'statistic' && goal.ownResource) keep(goal.ownResource);
      if (goal.kind === 'location' && 'spaceId' in goal && goal.spaceId === TOPSIDE_SPACE_ID) areas.push(goal);
    }
    for (const entry of openQuestShown(stage.shows, words)) if ('tileX' in entry) keep(entry);
    const scene = openQuestScene(stage.scene, words);
    if (scene?.spaceId === TOPSIDE_SPACE_ID) {
      areas.push({ spaceId: scene.spaceId, x: (scene.tileX + .5) * TILE_SIZE_FIXED, y: (scene.tileY + .5) * TILE_SIZE_FIXED, radiusFixed: scene.withinTiles * TILE_SIZE_FIXED });
      scene.cast.forEach(keep);
    }
  }
  return (x, y) => spots.has(x + ',' + y) || areas.some(area => placeContains(area, {
    spaceId: TOPSIDE_SPACE_ID, x: (x + .5) * TILE_SIZE_FIXED, y: (y + .5) * TILE_SIZE_FIXED,
  }));
}

export function changeCamp(ctx: Context, services: CampServices, takeDown: boolean, site?: IslandTile): void {
  const registry = services.registry(ctx), previous = ctx.db.island_camp.identity.find(ctx.sender);
  if (takeDown && !previous) throw new SenderError('camp_not_pitched');
  // The reducer rolls this back too if the new site turns out not to fit.
  if (previous) pack(ctx, services, previous);
  if (takeDown) return;
  const position = ctx.db.player_position.identity.find(ctx.sender);
  if (!runtimeLandRules(registry)?.switches.campEnabled || !position || position.spaceId !== TOPSIDE_SPACE_ID || position.deck) throw new SenderError('camp_needs_ground');
  const { tileX, tileY } = site ?? anchorTile(position);
  const centre = { tileX, tileY }, corner = { tileX: tileX - 2, tileY: tileY - 2 }, source = services.ground(ctx);
  const ground = source && farmGroundFromChunks(source, corner, 6, true);
  if (!ground) throw new SenderError('camp_needs_ground');
  const regions = services.regions(ctx), taken = occupied(ctx, registry, corner, 5);
  const quest = questGround(registry, services.words(ctx));
  const off = campKeepsOff(registry, ctx.db.space_portal.iter());
  if (off.doors.some(p => Math.abs(p.tileX - tileX) <= 3 && Math.abs(p.tileY - tileY) <= 3)) throw new SenderError('camp_door');
  if (off.plants.some(p => inPitch(centre, p.tileX, p.tileY))) throw new SenderError('camp_occupied');
  if (villageBoards(registry).some(({ fields }) => inPitch(centre, fields.tileX, fields.tileY))) throw new SenderError('camp_board');
  if ([...ctx.db.island_camp.iter()].some(p => Math.abs(p.tileX - tileX) <= 4 && Math.abs(p.tileY - tileY) <= 4)) throw new SenderError('camp_occupied');
  const refusal = pitchRefusal(centre, ground, (x, y) =>
    isProtectedPlace(registry, TOPSIDE_SPACE_ID, x, y) ? 'camp_village' : quest(x, y) || privateTile(registry, regions, x, y)
      ? 'camp_private_place' : taken.has(x + ',' + y) || services.reserved(ctx, x, y) ? 'camp_occupied' : null);
  if (refusal) throw new SenderError(refusal);
  const under: Resource[] = [];
  for (const chunk of islandChunks({ tileX: tileX - 4, tileY: tileY - 2 }, 10)) {
    for (const npc of ctx.db.world_npc.by_chunk.filter([...chunk])) {
      if (inPitch(centre, Math.floor(npc.x / TILE_SIZE_FIXED), Math.floor(npc.y / TILE_SIZE_FIXED))
        && runtimeNpcDefinition(registry, npc)) throw new SenderError('camp_person');
    }
    for (const item of ctx.db.world_item.by_chunk.filter([...chunk])) {
      if (inPitch(centre, Math.floor(item.x / TILE_SIZE_FIXED), Math.floor(item.y / TILE_SIZE_FIXED))) throw new SenderError('camp_item');
    }
    for (const object of ctx.db.world_placeable.by_chunk.filter([...chunk])) {
      if (object.carriedBy === undefined && treeOverPitch(centre, object.tileX, object.tileY)) throw new SenderError('camp_cover');
    }
    for (const tree of ctx.db.world_resource.by_chunk.filter([...chunk])) {
      if (tree.depleted) continue;
      const definition = runtimeResourceDefinition(registry, tree);
      if (definition?.visual.kind === 'tree') {
        if (treeOverPitch(centre, tree.tileX, tree.tileY)) throw new SenderError('camp_tree');
      } else if (isScattered(definition)) {
        if (inPitch(centre, tree.tileX, tree.tileY)) under.push(tree);
      } else if (inPitch(centre, tree.tileX, tree.tileY)) throw new SenderError('camp_occupied');
    }
  }
  const neighbours: Place[] = [];
  for (const chunk of islandChunks({ tileX: tileX - 9, tileY: tileY - 9 }, 19)) {
    for (const actor of ctx.db.player_position.by_chunk.filter([...chunk])) {
      if (Math.abs(actor.x / TILE_SIZE_FIXED - tileX) > 4 || Math.abs(actor.y / TILE_SIZE_FIXED - tileY) > 4) continue;
      if (ctx.db.player_public.identity.find(actor.identity)?.online !== true) continue;
      // Only the local preview knows which other characters are actually in view.
      if (pitchOnPlayer(registry, centre, actor)) throw new SenderError(actor.identity.isEqual(ctx.sender) ? 'camp_step_back' : 'camp_occupied');
    }
    for (const row of ctx.db.world_placeable.by_chunk.filter([...chunk])) {
      if (row.carriedBy === undefined && Math.abs(row.tileX - tileX) <= 9 && Math.abs(row.tileY - tileY) <= 9) neighbours.push(row);
    }
  }
  const access = campAccess(registry, centre, ground, neighbours);
  if (access) throw new SenderError(access);
  const pitch = ctx.db.island_camp.insert({ id: 0n, identity: ctx.sender, tileX, tileY });
  for (const [index, [kind, dx, dy]] of CAMP_PIECES.entries()) put(ctx, registry, ctx.sender, campPieceId(pitch.id, index), kind, tileX + dx, tileY + dy);
  const now = ctx.db.world_clock.id.find(0)!.authorityTick;
  // Trodden down, for nobody's bag. They come back in their own time.
  for (const plant of under) ctx.db.world_resource.id.update({ ...plant, health: 0, depleted: true,
    respawnAtTick: now + BigInt(runtimeResourceDefinition(registry, plant)?.wild?.regrowTicks ?? 0) });
  for (const dx of CAMP_BEDS) {
    const x = tileX + dx, y = tileY + 2;
    ctx.db.world_soil.insert({ id: services.soilId(TOPSIDE_SPACE_ID, x, y), tileX: x, tileY: y, spaceId: TOPSIDE_SPACE_ID,
      chunkX: Math.floor(x / SURVIVAL_CHUNK_TILES), chunkY: Math.floor(y / SURVIVAL_CHUNK_TILES), watered: false, tilledAtTick: now, wateredAtTick: 0n });
  }
}

/** Room fittings stay with the room. The rope wheel is installed by the existing
 * landmark pass. Never replace an occupied site or an unfinished batch. */
export function lendTools(ctx: Context, services: CampServices): void {
  const registry = services.registry(ctx);
  if (!runtimeLandRules(registry)?.switches.publicVillageStations) return;
  const missing = PUBLIC_TOOLS.filter(([slot, , , , , where]) =>
    where !== 'existing' && ctx.db.world_placeable.id.find(publicToolId(slot)) === null);
  if (!missing.length) return;
  const map = ctx.db.world_chunk_shadow.spaceId.find(BigInt(TOPSIDE_SPACE_ID));
  if (!map) return;
  let source: FarmChunkSource | null | undefined, regions: readonly MapRegion[] | undefined;
  const portals = [...ctx.db.space_portal.iter()].filter(p => p.fromSpace === TOPSIDE_SPACE_ID);
  for (const [slot, name, kind, x, y, where] of missing) {
    const door = portals.find(p => p.kind === name + '_enter');
    if (!door) continue;
    const outside = where === 'outside', spaceId = outside ? TOPSIDE_SPACE_ID : door.toSpace;
    const taken = occupied(ctx, registry, { tileX: x, tileY: y }, 4, spaceId);
    for (const chunk of chunksOver(spaceId, x - 1, y - 1, 6)) {
      for (const player of ctx.db.player_position.by_chunk.filter([...chunk])) {
        const px = Math.floor(player.x / TILE_SIZE_FIXED), py = Math.floor(player.y / TILE_SIZE_FIXED);
        if (Math.abs(px - x) <= 3 && Math.abs(py - y) <= 3
          && ctx.db.player_public.identity.find(player.identity)?.online === true) taken.add(px + ',' + py);
      }
    }
    const tiles = runtimeObjectFootprintTiles(registry, { kind, definitionId: 'object:' + kind, tileX: x, tileY: y });
    const room = tiles.length > 0 && tiles.every(tile => !taken.has(tile.tileX + ',' + tile.tileY));
    if (!outside) {
      if (room) put(ctx, registry, ctx.databaseIdentity, publicToolId(slot), kind, x, y, spaceId);
      continue;
    }
    const near = (px: number, py: number) => Math.abs(px - x) <= 15 && Math.abs(py - y) <= 15;
    const neighbours = JSON.stringify([map.revision, map.contentHash, registry.contentHash, x, y, kind,
      [...taken].sort(),
      portals.filter(p => near(p.fromTileX, p.fromTileY)).map(p => [p.fromTileX, p.fromTileY]),
      [...ctx.db.homestead.iter()].filter(h => near(h.overworldTileX, h.overworldTileY)).map(h => [h.overworldTileX, h.overworldTileY, h.sizeTier]),
      [...ctx.db.island_camp.iter()].filter(c => near(c.tileX, c.tileY)).map(c => [c.tileX, c.tileY])]);
    const blocked = ctx.db.blocked_tool.slot.find(slot);
    if (blocked?.neighbours === neighbours) continue;
    if (source === undefined) source = services.ground(ctx);
    if (!source) continue;
    const ground = farmGroundFromChunks(source, { tileX: x, tileY: y }, 4);
    if (!ground) continue;
    const areas = regions ??= services.regions(ctx);
    const free = (px: number, py: number) => !taken.has(px + ',' + py) && !ground.fixed?.(px, py) && !ground.tree(px, py)
      && !ground.things?.(px, py).length && !ground.places.some(p => p.tileX === px && p.tileY === py)
      && !portals.some(p => Math.abs(px - p.fromTileX) <= 1 && Math.abs(py - p.fromTileY) <= 1)
      && !privateTile(registry, areas, px, py) && !services.reserved(ctx, px, py) && !campSoil(ctx, px, py)
      && ground.level(px, py) === ground.level(x, y) && farmLandRule(ground.kind(px, py))?.walk === true;
    if (room && tiles.every(tile => free(tile.tileX, tile.tileY) && free(tile.tileX, tile.tileY + 1))) {
      put(ctx, registry, ctx.databaseIdentity, publicToolId(slot), kind, x, y);
      if (blocked) ctx.db.blocked_tool.slot.delete(slot);
      continue;
    }
    if (blocked) ctx.db.blocked_tool.slot.update({ slot, neighbours });
    else ctx.db.blocked_tool.insert({ slot, neighbours });
  }
}
