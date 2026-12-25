import {
  WalkCover, clientLiveRowObstacles, terrainBaseDatum, terrainElevationAt, terrainMaximumElevation, terrainMinimumElevation, terrainProjectedDepthAtFoot, terrainProjectedDepthForElevation,
  terrainContactWorldYForPlayer, terrainProjectedElevationAtFoot, terrainProjectedSortOffset, terrainStandingMapY, walkAreas, layWalkAreas, walkDrawnBefore, walkRim, WALK_AREAS, WALK_BLOCKED, type TerrainArray, type WalkArea, type WorldDepthItem,
} from '@orchard/engine';
import {
  activeSpaceGroundWalkableTiles, authoredMapObstacles, compiledMapTerrainPlaneCollisionBytes, homesteadTentObstacles, mapObjectUnderBoxes, standingObjectObstacles, TILE_SIZE_PIXELS, TOPSIDE_SPACE_ID,
  type CollisionMap, type CollisionObstacle, type CompiledMapDocument, type ContentRegistry, type MapDocumentV3,
} from '@orchard/sim';
import { collisionOnLevel, deckLayer, type DeckLayer } from '@orchard/sim/deck';
import { deckTileKey, deckTiles } from '@orchard/sim/map-decks';
import { deckView } from '@orchard/engine/deck-view';
import type { UiRect } from '@orchard/ui/studio';
import type { MapEditorLiveMarker } from './editor-controller.js';
import { WALK_COLOURS } from './spatial-colours.js';

/** A piece of the view, in world pixels. */
const PIECE = 16 * TILE_SIZE_PIXELS;
/** A person reaches so far beyond the pixel they stand on. */
const BODY = { side: 8, up: 24, down: 4 } as const;
/** How long one picture may work on the view before the rest waits for the next one. */
const PATIENCE = 14;

type Drawings = { readonly sorted: readonly WorldDepthItem[]; readonly terrain: TerrainArray };
export interface WalkSource {
  readonly terrain: TerrainArray; readonly document: MapDocumentV3; readonly markers: readonly MapEditorLiveMarker[]; readonly registry: ContentRegistry | null;
  /** The drawings of a part of the map, which draw themselves into `context` at their own size. Null: not all of them are here. */
  readonly drawings: (context: CanvasRenderingContext2D, part: UiRect) => Drawings | null;
}

const still = ({ entityKind }: MapEditorLiveMarker): boolean => entityKind !== 'npc' && entityKind !== 'player';
/** What the things of the living world block: trees, rocks, chests, and what players built. */
export function liveWalkObstacles(markers: readonly MapEditorLiveMarker[], suppressed: ReadonlySet<string>, registry: ContentRegistry | null): readonly CollisionObstacle[] {
  const of = (kind: MapEditorLiveMarker['entityKind']) => markers.filter(marker => marker.entityKind === kind && marker.spaceId === TOPSIDE_SPACE_ID);
  const row = ({ kind, definitionId, tileX, tileY }: MapEditorLiveMarker) => ({ kind, tileX, tileY, ...(definitionId === undefined ? {} : { definitionId }) });
  const { entries } = clientLiveRowObstacles(of('resource').map((marker, index) => ({ ...row(marker), id: /^\d+$/.test(marker.id) ? BigInt(marker.id) : BigInt(-1 - index), depleted: marker.depleted === true })), of('chest'),
    of('placeable').map(marker => ({ ...row(marker), open: marker.open === true, lit: marker.lit === true, stateJson: JSON.stringify(marker.state ?? {}) })), suppressed, registry ?? undefined);
  return [...entries.map(({ obstacle }) => obstacle), ...of('homestead').flatMap(({ tileX, tileY }) => homesteadTentObstacles(tileX, tileY, false)), ...of('combat-target').flatMap(({ kind, definitionId, tileX, tileY }) => standingObjectObstacles(registry?.objects.get(definitionId ?? `object:${kind}`)?.components.sprite?.asset, tileX, tileY))];
}
/** The ground of a map as the game's collision sees it, without the things on it. Which cliffs stop somebody is worked out for a
 * place when it is asked for: `reach` does that for a part of the map, in tiles. */
export interface WalkGround { readonly map: CollisionMap; readonly reach: (left: number, top: number, right: number, bottom: number) => void }
export function walkGroundCollision(terrain: TerrainArray, document: MapDocumentV3, registry: ContentRegistry | null): WalkGround {
  const { width, height, elevations } = terrain, planks = registry ? activeSpaceGroundWalkableTiles(registry, TOPSIDE_SPACE_ID, document.landmarks) : [], blocked = planks.length > 0 ? terrain.blocked.slice() : terrain.blocked;
  for (const { tileX, tileY } of planks) if (tileX >= 0 && tileY >= 0 && tileX < width && tileY < height) blocked[tileY * width + tileX] = 0;
  const datum = terrainBaseDatum(terrain), none = new Uint8Array(0);
  const compiled = { id: document.id, width, height, revision: 0, baseElevation: datum, defaultCliffFamily: terrain.defaultCliffFamily ?? 'stone_1', cliffFamilyIds: terrain.cliffFamilyIds ?? [], elevations, cliffFamilies: terrain.cliffFamilies ?? new Uint8Array(width * height),
    surfaceFamilies: none, terrainOverrides: [], ledges: none, surfaces: [], features: [], blocked, transitions: terrain.terrainTransitions ?? [], ...(terrain.tilesets ? { tilesets: terrain.tilesets } : {}) } as unknown as CompiledMapDocument;
  const known = new Set<number>(), planes = terrain.terrainPlaneBlocked ?? compiledMapTerrainPlaneCollisionBytes(compiled, { left: 0, top: 0, right: 0, bottom: 0, into: null });
  // The wall under an edge is worked out from the row it is drawn in, a few rows further south.
  const tall = 4;
  return { map: { width, height, blocked, elevations, terrainTransitions: compiled.transitions, terrainMinimumElevation: terrainMinimumElevation(terrain), terrainPlaneBlocked: planes, obstacles: [] }, reach: (left, top, right, bottom) => {
    if (terrain.terrainPlaneBlocked) return;
    for (let y = Math.max(0, Math.floor(top / GROUND)); y * GROUND < Math.min(height, bottom + tall); y++) for (let x = Math.max(0, Math.floor(left / GROUND)); x * GROUND < Math.min(width, right); x++) {
      const key = y * width + x; if (known.has(key)) continue; known.add(key); compiledMapTerrainPlaneCollisionBytes(compiled, { left: x * GROUND, top: y * GROUND, right: (x + 1) * GROUND, bottom: (y + 1) * GROUND, into: planes });
    }
  } };
}
/** Cliffs are worked out in squares of this many tiles. */
const GROUND = 8;

interface Piece { readonly canvas: HTMLCanvasElement; readonly areas: Uint8Array; readonly made: number }
/** Where people can walk, over the map: what is blocked, where something covers them, and where they are under something. Every piece of it
 * comes from the game itself: its collision says where somebody fits, its drawing order says what is drawn over them. */
export class WalkView {
  readonly #pieces = new Map<string, Piece>(); #seen: readonly unknown[] = []; #marks = ''; #version = 0; #ground: { readonly terrain: TerrainArray; readonly landmarks: unknown; readonly walk: WalkGround } | null = null; #collision: CollisionMap | null = null;
  #stage: CanvasRenderingContext2D | null = null; #box: { left: number; top: number; right: number; bottom: number } | null = null;
  #asked = 0; #layer: DeckLayer | undefined;
  constructor(readonly repaint: () => void) {}
  /** The page is being painted now: ask for the next picture only when this one is done. */
  #later(): void { cancelAnimationFrame(this.#asked); this.#asked = requestAnimationFrame(this.repaint); }
  dispose(): void { cancelAnimationFrame(this.#asked); for (const { canvas } of this.#pieces.values()) canvas.width = canvas.height = 0; this.#pieces.clear(); this.#stage = null; }

  /** Follows the map: after a change every piece is made anew, and the old one stays until then. */
  #follow({ terrain, document, markers, registry }: WalkSource): void {
    const now = [terrain, document, registry]; if (this.#seen.length > 0 && this.#seen[3] === markers && now.every((entry, index) => entry === this.#seen[index])) return;
    let marks = ''; for (const marker of markers) if (still(marker)) marks += `${marker.id} ${marker.tileX} ${marker.tileY} ${marker.depleted ? 1 : 0}${marker.open ? 1 : 0}${marker.growthStage ?? ''};`;
    const same = now.every((entry, index) => entry === this.#seen[index]) && marks === this.#marks; this.#seen = [...now, markers]; if (same) return; this.#marks = marks;
    if (this.#ground?.terrain !== terrain || this.#ground.landmarks !== document.landmarks) this.#ground = { terrain, landmarks: document.landmarks, walk: walkGroundCollision(terrain, document, registry) };
    this.#collision = { ...this.#ground.walk.map, obstacles: [...authoredMapObstacles(document, 'ground', registry ?? undefined).map(({ obstacle }) => obstacle), ...liveWalkObstacles(markers, new Set(document.generatedSuppressions), registry)] }; this.#version++;
    // A deck is walked on where its floor is drawn; all else that one sees is the ground, also below it.
    this.#layer = deckLayer(document.decks); if (this.#layer !== undefined) this.#collision = { ...this.#collision, decks: this.#layer };
  }
  /** Draws what is ready, and works on the rest for a moment. True: all of it is there. */
  draw(context: CanvasRenderingContext2D, viewport: UiRect, camera: { readonly x: number; readonly y: number; readonly zoom: number }, source: WalkSource): boolean {
    this.#follow(source); const { zoom } = camera, start = performance.now(), size = PIECE * zoom, missing: [number, number, number][] = [], shown = new Set<string>();
    const middle = [(camera.x + viewport.width / 2 / zoom) / PIECE - .5, (camera.y + viewport.height / 2 / zoom) / PIECE - .5] as const;
    context.save(); context.beginPath(); context.rect(viewport.x, viewport.y, viewport.width, viewport.height); context.clip(); context.imageSmoothingEnabled = false;
    for (let y = Math.floor(camera.y / PIECE); y * PIECE < camera.y + viewport.height / zoom; y++) for (let x = Math.floor(camera.x / PIECE); x * PIECE < camera.x + viewport.width / zoom; x++) {
      if (x < 0 || y < -1 || x * PIECE >= source.terrain.width * TILE_SIZE_PIXELS || y * PIECE >= source.terrain.height * TILE_SIZE_PIXELS) continue;
      const key = `${x},${y}`, piece = this.#pieces.get(key); shown.add(key); if (piece?.made !== this.#version) missing.push([x, y, Math.hypot(x - middle[0], y - middle[1])]);
      if (piece) context.drawImage(piece.canvas, Math.round(viewport.x + (x * PIECE - camera.x) * zoom), Math.round(viewport.y + (y * PIECE - camera.y) * zoom), Math.ceil(size), Math.ceil(size));
    }
    context.restore(); let made = 0;
    for (const [x, y] of missing.sort((a, b) => a[2] - b[2])) { if (made > 0 && performance.now() - start > PATIENCE) break; if (!this.#make(x, y, source)) break; made++; }
    if (this.#pieces.size > 160) for (const [key, { canvas }] of this.#pieces) if (!shown.has(key)) { canvas.width = canvas.height = 0; this.#pieces.delete(key); if (this.#pieces.size <= 120) break; }
    if (missing.length > 0) this.#later(); return missing.length === 0;
  }
  /** What the ground is at a pixel of the picture, as far as the view knows it. */
  areaAt(x: number, y: number): WalkArea | null {
    const piece = this.#pieces.get(`${Math.floor(x / PIECE)},${Math.floor(y / PIECE)}`); if (!piece) return null; const within = (at: number) => Math.floor(at) - Math.floor(at / PIECE) * PIECE;
    return WALK_AREAS[piece.areas[within(y) * PIECE + within(x)]!]!;
  }
  /** A canvas that remembers where the last drawing went, so that only this much of it is read. */
  #stageOf(width: number, height: number): CanvasRenderingContext2D | null {
    if (this.#stage?.canvas.width === width && this.#stage.canvas.height === height) return this.#stage;
    const canvas = document.createElement('canvas'); canvas.width = width; canvas.height = height; const context = canvas.getContext('2d', { willReadFrequently: true }); if (!context) return null;
    const draw = context.drawImage.bind(context) as (...all: unknown[]) => void;
    context.drawImage = ((...all: unknown[]) => {
      const [image, ...at] = all as [HTMLCanvasElement, ...number[]], [x, y, wide, tall] = at.length === 8 ? at.slice(4) as [number, number, number, number] : [at[0]!, at[1]!, at[2] ?? image.width, at[3] ?? image.height], turn = context.getTransform();
      for (const [cx, cy] of [[x, y], [x + wide, y], [x, y + tall], [x + wide, y + tall]] as const) { const px = turn.a * cx + turn.c * cy + turn.e, py = turn.b * cx + turn.d * cy + turn.f, box = this.#box ??= { left: px, top: py, right: px, bottom: py }; box.left = Math.min(box.left, px); box.right = Math.max(box.right, px); box.top = Math.min(box.top, py); box.bottom = Math.max(box.bottom, py); }
      draw(...all);
    }) as CanvasRenderingContext2D['drawImage'];
    return this.#stage = context;
  }
  /** The tiles of decks whose picture lies in this part. */
  #deckTiles({ left, top, width, height }: { readonly left: number; readonly top: number; readonly width: number; readonly height: number }, ground: TerrainArray): { readonly tileX: number; readonly tileY: number; readonly lift: number }[] {
    const T = TILE_SIZE_PIXELS, tiles: { tileX: number; tileY: number; lift: number }[] = [];
    for (const deck of this.#layer?.decks ?? []) {
      const lift = terrainProjectedDepthForElevation(ground, deck.height);
      for (const { tileX, tileY } of deckTiles(deck)) if (tileX * T < left + width && (tileX + 1) * T > left && tileY * T - lift < top + height && (tileY + 1) * T - lift > top) tiles.push({ tileX, tileY, lift });
    }
    return tiles;
  }
  /** Where somebody stands on this land, and what is drawn behind them there. */
  #footing(terrain: TerrainArray, collision: CollisionMap, sorted: readonly WorldDepthItem[]): Parameters<typeof walkAreas>[2] {
    const ranks = new Map<string, number>(), tileLift = (tileX: number, tileY: number) => terrainProjectedDepthForElevation(terrain, terrainElevationAt(terrain, tileX, tileY));
    return {
      collision, plane: (tileX, tileY) => terrainElevationAt(terrain, tileX, tileY), lift: (at, footY) => terrainProjectedDepthAtFoot(terrain, at, terrainContactWorldYForPlayer(footY)), tileLift, highest: Math.max(0, terrainProjectedDepthForElevation(terrain, terrainMaximumElevation(terrain))),
      before: (at, footY) => {
        // As the game's painter does it for a player.
        const contactY = terrainContactWorldYForPlayer(footY), elevation = terrainProjectedElevationAtFoot(terrain, at, contactY), depth = { footY: footY - terrainProjectedDepthAtFoot(terrain, at, contactY), mapY: terrainStandingMapY(terrain, at, footY, contactY), depthOffset: terrainProjectedSortOffset(elevation), elevationLayer: Math.ceil(Math.max(0, elevation - .001)), tie: 'player:' };
        const key = `${depth.footY} ${depth.mapY} ${depth.elevationLayer}`; let rank = ranks.get(key); if (rank === undefined) { rank = walkDrawnBefore(sorted, depth); ranks.set(key, rank); } return rank;
      },
    };
  }
  #make(x: number, y: number, source: WalkSource): boolean {
    const part = { x: x * PIECE - BODY.side, y: y * PIECE - BODY.up, width: PIECE + BODY.side * 2, height: PIECE + BODY.up + BODY.down }, stage = this.#stageOf(part.width, part.height); if (!stage || !this.#collision) return false;
    const drawings = source.drawings(stage, part); if (!drawings) return false; const { sorted } = drawings, ground = drawings.terrain, above = deckView(ground, this.#layer)?.terrain, terrain = above ?? ground, cover = new WalkCover(part.x, part.y, part.width, part.height);
    stage.clearRect(0, 0, part.width, part.height);
    sorted.forEach((item, rank) => {
      this.#box = null; item.draw(); const box = this.#box as { left: number; top: number; right: number; bottom: number } | null; if (!box) return;
      const left = Math.max(0, Math.floor(box.left)), top = Math.max(0, Math.floor(box.top)), wide = Math.min(part.width, Math.ceil(box.right)) - left, tall = Math.min(part.height, Math.ceil(box.bottom)) - top; if (wide <= 0 || tall <= 0) return;
      // Only what was drawn is read and wiped: a wood has a hundred trees in one piece.
      const { data } = stage.getImageData(left, top, wide, tall); stage.clearRect(left - 1, top - 1, wide + 2, tall + 2);
      cover.add(rank, item.over ? 'over' : 'thing', { left: part.x + left, top: part.y + top, right: part.x + left + wide, bottom: part.y + top + tall }, (px, py) => data[((py - part.y - top) * wide + px - part.x - left) * 4 + 3]!);
    });
    for (const object of source.document.objects) if (Math.abs(object.tileX * TILE_SIZE_PIXELS - part.x) < PIECE * 2 && Math.abs(object.tileY * TILE_SIZE_PIXELS - part.y) < PIECE * 2) for (const [left, top, right, bottom] of mapObjectUnderBoxes(source.document, object)) {
      const lift = terrainProjectedDepthAtFoot(terrain, object.tileX * TILE_SIZE_PIXELS + 8, (object.tileY + 1) * TILE_SIZE_PIXELS); cover.add(0, 'over', { left, top: top - lift, right, bottom: bottom - lift }, () => 255);
    }
    const high = Math.ceil(terrainProjectedDepthForElevation(terrain, terrainMaximumElevation(terrain)) / TILE_SIZE_PIXELS) + 2, tileOf = (at: number) => Math.floor(at / TILE_SIZE_PIXELS);
    this.#ground?.walk.reach(tileOf(part.x), tileOf(part.y), tileOf(part.x + part.width) + 1, tileOf(part.y + part.height) + high);
    const own = { left: x * PIECE, top: y * PIECE, width: PIECE, height: PIECE }, onGround = walkAreas(own, cover, this.#footing(ground, this.#collision, sorted)), seen = this.#deckTiles(own, ground), layer = this.#layer;
    const areas = layer === undefined || above === undefined || seen.length === 0 ? onGround
      : layWalkAreas(own, onGround, walkAreas(own, cover, { ...this.#footing(above, collisionOnLevel(this.#collision, true), sorted), counts: (tileX, tileY) => layer.tiles.has(deckTileKey(tileX, tileY)) }), seen);
    const old = this.#pieces.get(`${x},${y}`), canvas = old?.canvas ?? document.createElement('canvas'); canvas.width = canvas.height = PIECE; const paint = canvas.getContext('2d'); if (!paint) return false;
    paint.putImageData(walkImage(areas, PIECE, PIECE), 0, 0); this.#pieces.set(`${x},${y}`, { canvas, areas, made: this.#version }); return true;
  }
}
/** The areas in their colours: a light wash, and a line around what is blocked. */
export function walkImage(areas: Uint8Array, width: number, height: number): ImageData {
  const image = new ImageData(width, height); areas.forEach((area, at) => { if (area) image.data.set(area === WALK_BLOCKED && walkRim(areas, width, at) ? WALK_COLOURS.rim : WALK_COLOURS.areas[area]!, at * 4); }); return image;
}
const swatches = new Map<WalkArea, HTMLCanvasElement>();
/** One colour of the view, for the list that says what they mean. */
export function walkSwatch(area: WalkArea): { readonly image: HTMLCanvasElement; readonly frame: { readonly x: number; readonly y: number; readonly width: number; readonly height: number } } {
  const width = 14, height = 12; let image = swatches.get(area);
  if (!image) { image = document.createElement('canvas'); image.width = width; image.height = height; const kind = WALK_AREAS.indexOf(area), pixels = new Uint8Array(width * height); for (let y = 1; y < height - 1; y++) pixels.fill(kind, y * width + 1, (y + 1) * width - 1); image.getContext('2d')?.putImageData(walkImage(pixels, width, height), 0, 0); swatches.set(area, image); }
  return { image, frame: { x: 0, y: 0, width, height } };
}
