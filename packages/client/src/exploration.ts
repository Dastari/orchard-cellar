import { FOREST, forestAllows, mappedWood, type ForestSight } from './forest-path.js';
import { WORLD_CHUNK_SIZE } from '@orchard/sim/world-chunk';
import {
  PLAYER_HITBOX_FOOT_OFFSET, TILE_SIZE_FIXED,
  TOPSIDE_SPACE_ID,
  TOWN_ALARM,
  runtimeObjectDefinition,
  runtimeObjectFootprintTiles,
} from '@orchard/sim';
import { webglFrameSource } from '@orchard/engine/webgl/hooks';
import { DEEP_SEA_COLOR, seaPicturesOn } from '@orchard/engine/ground-pictures';
import { terrainIndexAt } from '@orchard/engine/terrain-index';
import {
  BIOME_COLORS, SURVIVAL_BIOMES, terrainElevationCacheRevision, terrainMaximumElevation, terrainMinimumElevation,
  terrainProjectedDepthAtFoot, terrainProjectedDepthForElevation, type TerrainArray,
} from '@orchard/engine/terrain-sampling';
import type { TopsideMapRecords } from './topside-map-records.js';
import type { OverworldView } from './net/overworld-connection.js';
import type { RoomsShown } from './room-sight.js';
import { KeyedStore, type ReadonlyKeyedStore } from './net/keyed-store.js';

import { TOPSIDE_SIGHT_RADIUS_TILES as SIGHT_TILES } from './exploration-policy.js';
export { SIGHT_TILES };
const ROOF = 254,
  WALL = 255,
  UNKNOWN = '#0d1421';
const faded = (color: string) => {
  const rgb = parseInt(color.slice(1), 16);
  return (
    'rgb(' +
    [rgb >> 16, (rgb >> 8) & 255, rgb & 255]
      .map((v, i) => Math.round(v * 0.34 + [10, 19, 34][i]!))
      .join(',') +
    ')'
  );
};
const colors = [UNKNOWN, ...BIOME_COLORS.map(faded)];
/** Full daylight leaves the remembered colours as authored. */
const DAYLIGHT = { r: 255, g: 255, b: 255 };
colors[ROOF] = '#98694e';
colors[WALL] = '#c6a37b';
/** The field map marks buildings in bright colours, to be found on it. In the fog
 * those same colours are lone bright squares, so buildings fade there like the land. */
const fogColors = [...colors];
fogColors[ROOF] = faded(colors[ROOF]);
fogColors[WALL] = faded(colors[WALL]);
/** The value of a cell with sea water in it. */
const SEA = 1 + SURVIVAL_BIOMES.indexOf('water');
/** The painted sea is much darker than the old water. Fog in the colour of the old one lay round it as a pale ring. */
const DEEP_SEA_FOG = faded(DEEP_SEA_COLOR);
/** Remembered ground sinks into the dark over this distance past the sight rim, and
 * keeps a trace of itself beyond it, so that a wide view still shows where you were. */
const FOG_FADE_TILES = 10,
  FOG_FADE_ALPHA = 0.75;

/** Land of the round map that nobody sees and no field map remembers. */
export const UNSEEN_LAND = UNKNOWN;

export interface Sight {
  forest?: ForestSight | undefined;
  x: number;
  y: number;
  /** In a place where rooms stay dark until somebody has been in them. It has no rim: only those rooms hide what is in them. */
  rooms?: Pick<RoomsShown, 'spaceId' | 'hides'>;
  /** The space one looks at, where it is not the island. */
  spaceId?: number;
  /** In tiles, where it is not the usual one: the round of a spyglass. */
  radius?: number;
  projection?: {
    terrain: TerrainArray;
    revision: number;
    minDepth: number;
    maxDepth: number;
  };
}

/** The clear disc is painted around the player's projected feet. Compare
 * terrain and entity anchors in that same plane, retaining logical tile
 * addresses for memory, physics and streaming. A level map needs no samples. */
export function terrainSight(terrain: TerrainArray, px: number, py: number, projectedY: number): Sight {
  const minDepth = terrainProjectedDepthForElevation(terrain, terrainMinimumElevation(terrain)) / 16;
  const maxDepth = terrainProjectedDepthForElevation(terrain, terrainMaximumElevation(terrain)) / 16;
  const spaceId = terrain.spaceId === TOPSIDE_SPACE_ID ? {} : { spaceId: terrain.spaceId };
  if (minDepth === maxDepth) return { x: px / 16, y: py / 16, ...spaceId };
  return {
    ...spaceId,
    x: px / 16, y: projectedY / 16,
    projection: { terrain, revision: terrainElevationCacheRevision(terrain), minDepth, maxDepth },
  };
}

export function within(sight: Sight, x: number, y: number) {
  if (!forestAllows(sight.forest, x, y)) return false;
  if (sight.rooms) return !sight.rooms.hides(x * 16, y * 16);
  const dx2 = (x - sight.x) ** 2, radius2 = (sight.radius ?? SIGHT_TILES) ** 2;
  if (dx2 > radius2) return false;
  const dy = y - sight.y;
  const p = sight.projection;
  if (!p) return dx2 + dy * dy <= radius2;
  // Away from the rim, every possible elevation gives the same answer.
  if (dx2 + Math.max((dy - p.minDepth) ** 2, (dy - p.maxDepth) ** 2) <= radius2) return true;
  const offset = terrainProjectedDepthAtFoot(p.terrain, x * 16, y * 16) / 16;
  return dx2 + (dy - offset) ** 2 <= radius2;
}

// One cached projection per live store. The caller keeps the original stores
// for prediction and collision. No rescans on stationary, unchanged frames.
function selector<K, V>(key: (v: V) => K) {
  let prior: ReadonlyKeyedStore<K, V> | undefined;
  let revision: number | undefined, x: number, y: number, radius: number | undefined;
  let spaceId: number | undefined;
  let projection: Sight['projection'], rooms: Sight['rooms'], forest: Sight['forest'];
  let previousActor: string | null, previousPlayers: unknown, previousNpcs: unknown;
  let result: KeyedStore<K, V>;
  return (
    source: ReadonlyKeyedStore<K, V>,
    sight: Sight,
    actor: string | null,
    visible: (v: V) => boolean,
    players?: OverworldView['players'],
    npcs?: OverworldView['npcs'],
  ) => {
    if (
      prior === source &&
      revision !== undefined &&
      revision === source.revision &&
      x === sight.x &&
      y === sight.y &&
      spaceId === sight.spaceId &&
      forest === sight.forest && rooms === sight.rooms &&
      radius === sight.radius &&
      projection?.terrain === sight.projection?.terrain &&
      projection?.revision === sight.projection?.revision &&
      previousActor === actor &&
      previousPlayers === players &&
      previousNpcs === npcs
    )
      return result;
    const next = new KeyedStore<K, V>();
    for (const row of source) if (visible(row)) next.set(key(row), row);
    prior = source;
    revision = source.revision;
    x = sight.x;
    y = sight.y;
    radius = sight.radius;
    projection = sight.projection;
    spaceId = sight.spaceId;
    rooms = sight.rooms; forest = sight.forest;
    previousActor = actor;
    previousPlayers = players;
    previousNpcs = npcs;
    return (result = next);
  };
}
type Row<T> = T extends Iterable<infer V> ? V : never;
function byId<T extends { id: bigint }>() {
  return selector<bigint, T>((v) => v.id);
}

export class SightProjection {
  private players = selector<string, Row<OverworldView['players']>>((p) => p.identity.toHexString());
  private npcs = byId<Row<OverworldView['npcs']>>();
  private targets = byId<Row<OverworldView['combatTargets']>>();
  private projectiles = byId<Row<OverworldView['projectiles']>>();
  private items = byId<Row<OverworldView['worldItems']>>();
  private speech = byId<Row<OverworldView['worldSpeech']>>();
  private placeables = byId<Row<OverworldView['placeables']>>();
  private chests = byId<Row<OverworldView['chests']>>();
  private resources = byId<Row<OverworldView['resources']>>();
  private surfaces = byId<Row<OverworldView['surfaces']>>();

  /** `still` is the sight for what does not move, where that is remembered longer than people are. */
  project(view: OverworldView, sight: Sight, still = sight): OverworldView {
    const spaceId = sight.rooms?.spaceId ?? sight.spaceId ?? TOPSIDE_SPACE_ID;
    const at = (row: { spaceId: number; x: number; y: number }) =>
      row.spaceId === spaceId && within(sight, row.x / TILE_SIZE_FIXED, row.y / TILE_SIZE_FIXED);
    // Outside rooms, fixed things depend only on the space and the forest opening.
    // Walking between steps or moving the spyglass changes the actor rim, not these tiles.
    const tiles = sight.forest && !still.rooms ? { x: 0, y: 0, spaceId, forest: still.forest } : still;
    const tileVisible = (row: { spaceId: number; tileX: number; tileY: number }) =>
      row.spaceId !== spaceId || (still.rooms ? within(still, row.tileX + 0.5, row.tileY + 0.5) : forestAllows(still.forest, row.tileX, row.tileY));
    const actor = view.identityHex;
    const players = this.players(
      view.players,
      sight,
      actor,
      (p) => p.identity.toHexString() === actor || (sight.forest
        ? at({ ...p, y: p.y - PLAYER_HITBOX_FOOT_OFFSET - 1 }) : at(p)),
    );
    const npcs = this.npcs(
      view.npcs,
      sight,
      actor,
      (n) => at(n) || (actor !== null && n.rider?.toHexString() === actor),
    );
    return {
      ...view,
      players,
      npcs,
      ...((sight.rooms || sight.forest) && {
        placeables: this.placeables(view.placeables, tiles, actor, tileVisible),
        chests: this.chests(view.chests, tiles, actor, tileVisible),
        resources: this.resources(view.resources, tiles, actor, tileVisible),
        surfaces: this.surfaces(view.surfaces, tiles, actor, tileVisible),
        ownShown: view.ownShown.filter((row) => row.kind === 'follower' || tileVisible(row)),
      }),
      combatTargets: this.targets(view.combatTargets, sight, actor, at),
      projectiles: this.projectiles(view.projectiles, sight, actor, at),
      worldItems: this.items(view.worldItems, sight, actor, at),
      worldSpeech: this.speech(
        view.worldSpeech,
        sight,
        actor,
        // The alarm of the town bell comes from no place. Each screen works out whether one hears it.
        (s) =>
          s.kind === TOWN_ALARM.speech ||
          (at(sight.forest && s.speakerNpcId === undefined ? { ...s, y: s.y - PLAYER_HITBOX_FOOT_OFFSET - 1 } : s) &&
            (s.speakerNpcId === undefined
              ? players.get(s.speaker.toHexString()) !== undefined
              : npcs.get(s.speakerNpcId) !== undefined)),
        players,
        npcs,
      ),
    };
  }
}

const side = 32;
const blocks = new WeakMap<TopsideMapRecords, Map<number, number>>();
function buildings(records: TopsideMapRecords) {
  let marks = blocks.get(records);
  if (marks) return marks;
  marks = new Map();
  const prefabs = new Map(records.prefabs.map((p) => [p.id, p]));
  for (const instance of records.objects) {
    if (!instance.enabled) continue;
    const p = prefabs.get(instance.prefabId);
    if (
      !p ||
      !(
        p.tags.some((t) => t.includes('building')) ||
        p.placements.some((row) => row.assetName.startsWith('building_'))
      )
    )
      continue;
    // Remember the facade footprint and roof in map colours, never occupants,
    // transient lights, animations, text or a captured frame.
    const scale = instance.scale ?? 1;
    for (let v = 0; v < p.height * scale; v++)
      for (let u = 0; u < p.width * scale; u++) {
        const dx = (instance.flipX ? -1 : 1) * (u - p.pivot.tileX * scale),
          dy = v - p.pivot.tileY * scale;
        const turn = instance.quarterTurns ?? 0;
        const x = instance.tileX + [dx, -dy, -dx, dy][turn]!;
        const y = instance.tileY + [dy, dx, -dy, -dx][turn]!;
        marks.set(y * 65536 + x, v < p.height * scale * 0.6 ? ROOF : WALL);
      }
  }
  for (const l of records.landmarks)
    if (l.enabled && /house|barn|building|cottage|shop/.test(l.kind))
      marks.set(l.tileY * 65536 + l.tileX, ROOF);
  blocks.set(records, marks);
  return marks;
}

export class Exploration {
  readonly cells: Uint8Array;
  readonly dirty = new Set<number>();
  revision = 0;
  private last = '';
  private source?: TerrainArray;
  private present?: ReadonlySet<string>;
  private records?: TopsideMapRecords;
  private homes?: OverworldView['homesteads'];
  private seenHomes = -1;
  private placed?: OverworldView['placeables'];
  private registry?: OverworldView['content']['registry'];
  private seenPlaced = -1;
  private plots = new Map<number, number>();
  private atlas?: CanvasRenderingContext2D;
  // Until a wide view first needs the overlay, remember just the populated pages.
  private initialPages = new Set<number>();
  private overlay?: CanvasRenderingContext2D;
  private softened?: CanvasRenderingContext2D;
  /** The fog has the colour of the painted sea. */
  private deepSea = false;
  private stamp = '';
  private softStamp = '';
  private textureVersion = 0;
  constructor(
    readonly width: number,
    readonly height: number,
  ) {
    this.cells = new Uint8Array(width * height);
  }
  color(x: number, y: number) {
    return x >= 0 && y >= 0 && x < this.width && y < this.height
      ? (colors[this.cells[y * this.width + x]!] ?? UNKNOWN)
      : UNKNOWN;
  }
  private fogColor(value: number) {
    return value === SEA && this.deepSea ? DEEP_SEA_FOG : (fogColors[value] ?? UNKNOWN);
  }
  /** Chunks inland have no pictures of the sea; that does not turn the fog back. */
  private followSea(terrain: TerrainArray) {
    const deepSea = seaPicturesOn() && (this.deepSea || (terrain.seaPictures?.size ?? 0) > 0);
    if (deepSea === this.deepSea) return;
    this.deepSea = deepSea;
    this.revision++;
    if (!this.atlas) return;
    this.atlas.fillStyle = this.fogColor(SEA);
    for (let y = 0; y < this.height; y++)
      for (let x = 0; x < this.width; x++) {
        const row = y * this.width;
        if (this.cells[row + x] !== SEA) continue;
        const from = x;
        while (x < this.width && this.cells[row + x] === SEA) x++;
        this.atlas.fillRect(from, y, x - from, 1);
      }
  }
  private put(x: number, y: number, value: number) {
    const i = y * this.width + x;
    if (this.cells[i] === value) return false;
    this.cells[i] = value;
    if (this.atlas) {
      this.atlas.fillStyle = this.fogColor(value);
      this.atlas.fillRect(x, y, 1, 1);
    } else this.initialPages.add(Math.floor(y / side) * 65536 + Math.floor(x / side));
    return true;
  }
  observe(
    sight: Sight,
    terrain: TerrainArray,
    records: TopsideMapRecords,
    homes: OverworldView['homesteads'],
    structures?: Pick<OverworldView, 'placeables' | 'content'>,
    present?: ReadonlySet<string>,
  ) {
    // A narrow strip of newly recorded tiles would draw the route on the chart.
    if (sight.forest?.open.size) return;
    const landSight = sight.forest ? { ...sight, forest: undefined } : sight;
    this.followSea(terrain);
    const cx = Math.floor(sight.x),
      cy = Math.floor(sight.y);
    const reach = sight.radius ?? SIGHT_TILES;
    const key = [cx, cy, reach, terrain.version, terrain.originX, terrain.originY, sight.projection?.revision].join('/');
    const placed = structures?.placeables;
    const registry = structures?.content.registry;
    const refreshPlots =
      this.homes !== homes ||
      homes.revision !== this.seenHomes ||
      this.placed !== placed ||
      this.registry !== registry ||
      (placed && placed.revision !== this.seenPlaced);
    if (
      this.last === key &&
      this.source === terrain &&
      this.present === present &&
      this.records === records &&
      !refreshPlots
    )
      return;
    this.last = key;
    this.source = terrain;
    this.present = present;
    this.records = records;
    if (refreshPlots) {
      this.homes = homes;
      this.seenHomes = homes.revision ?? -1;
      this.placed = placed;
      this.registry = registry;
      this.seenPlaced = placed?.revision ?? -1;
      this.plots.clear();
      for (const h of homes) this.plots.set(h.overworldTileY * 65536 + h.overworldTileX, ROOF);
      if (placed && registry)
        for (const row of placed) {
          if (row.spaceId !== terrain.spaceId) continue;
          const def = runtimeObjectDefinition(registry, row);
          if (!def?.components.sprite?.asset.startsWith('building_')) continue;
          for (const tile of runtimeObjectFootprintTiles(registry, row, 'placement'))
            this.plots.set(tile.tileY * 65536 + tile.tileX, tile.tileY === row.tileY ? WALL : ROOF);
        }
    }
    const authored = buildings(records);
    // Missing streamed chunks have zero-filled biome data. Never record them as water.
    // Test chunk presence once per span, including displaced cliff surfaces.
    const minX = Math.max(0, cx - reach),
      maxX = Math.min(this.width - 1, cx + reach);
    const minY = Math.max(0, cy - reach + Math.floor(sight.projection?.minDepth ?? 0)),
      maxY = Math.min(this.height - 1, cy + reach + Math.ceil(sight.projection?.maxDepth ?? 0));
    let changed = false;
    for (let startY = minY; startY <= maxY;) {
      const chunkY = Math.floor(startY / WORLD_CHUNK_SIZE);
      const endY = Math.min(maxY + 1, (chunkY + 1) * WORLD_CHUNK_SIZE);
      for (let startX = minX; startX <= maxX;) {
        const chunkX = Math.floor(startX / WORLD_CHUNK_SIZE);
        const endX = Math.min(maxX + 1, (chunkX + 1) * WORLD_CHUNK_SIZE);
        if (!present || present.has(`${chunkX}:${chunkY}`)) {
          for (let y = startY; y < endY; y++) {
            for (let x = startX; x < endX; x++) {
              if (!within(landSight, x + 0.5, y + 0.5)) continue;
              const i = terrainIndexAt(terrain, x, y);
              if (i < 0 || i >= terrain.biomes.length) continue;
              const pos = y * 65536 + x;
              const value = mappedWood(terrain, x, y) ? 1 + FOREST : this.plots.get(pos) ?? authored.get(pos) ?? 1 + terrain.biomes[i]!;
              if (this.put(x, y, value)) {
                this.dirty.add(Math.floor(y / side) * 65536 + Math.floor(x / side));
                changed = true;
              }
            }
          }
        }
        startX = endX;
      }
      startY = endY;
    }
    if (changed) this.revision++;
  }
  page(id: number) {
    const page = new Uint8Array(side * side);
    const x = (id % 65536) * side,
      y = Math.floor(id / 65536) * side;
    for (let r = 0; r < side && y + r < this.height; r++) {
      const start = (r + y) * this.width + x;
      page.set(this.cells.subarray(start, start + Math.min(side, this.width - x)), r * side);
    }
    return page;
  }
  restore(id: number, data: Uint8Array) {
    if (!Number.isSafeInteger(id) || id < 0 || !(data instanceof Uint8Array) || data.length !== side * side)
      return;
    const x = (id % 65536) * side,
      y = Math.floor(id / 65536) * side;
    let changed = false;
    for (let j = 0; j < side && y + j < this.height; j++)
      for (let i = 0; i < side && x + i < this.width; i++) {
        const value = data[j * side + i]!;
        if (value && colors[value] && !this.cells[(y + j) * this.width + x + i])
          changed = this.put(x + i, y + j, value) || changed;
      }
    if (changed) this.revision++;
  }
  draw(
    ctx: CanvasRenderingContext2D,
    cameraX: number,
    cameraY: number,
    w: number,
    h: number,
    scale: number,
    px: number,
    py: number,
    ambient: { r: number; g: number; b: number } = DAYLIGHT,
  ) {
    const radius = SIGHT_TILES * 16;
    if (
      Math.hypot(
        Math.max(px - cameraX, cameraX + w / scale - px),
        Math.max(py - cameraY, cameraY + h / scale - py),
      ) <
      radius - 32
    )
      return;
    // Four texels per world tile, with a small camera guard band. The world
    // backend only sees one image blit, including on WebGL.
    const left = Math.floor(cameraX / 64) * 64 - 64,
      top = Math.floor(cameraY / 64) * 64 - 64;
    const width = Math.ceil(w / scale / 4) + 48,
      height = Math.ceil(h / scale / 4) + 48;
    // The fog is painted after the scene is lit, so it needs the scene's light itself.
    // Without it, remembered ground stays at daytime brightness all night. Steps of
    // four keep the raster reusable while the light drifts.
    const [red, green, blue] = [ambient.r, ambient.g, ambient.b].map((v) => Math.min(255, Math.round(v / 4) * 4));
    // Where the raster lands on the screen, in whole screen pixels. The circle of sight takes
    // up what that rounding loses, so that it glides with the player and not in raster steps.
    const landX = Math.round((left - cameraX) * scale),
      landY = Math.round((top - cameraY) * scale);
    const x = ((px - cameraX) * scale - landX) / (4 * scale),
      y = ((py - cameraY) * scale - landY) / (4 * scale);
    const softStamp = [this.revision, left, top, width, height].join('/');
    const stamp = [softStamp, x.toFixed(3), y.toFixed(3), red, green, blue].join('/');
    if (!this.atlas) {
      this.atlas = surface(this.width, this.height);
      const atlas = this.atlas;
      if (atlas) {
        atlas.fillStyle = UNKNOWN;
        atlas.fillRect(0, 0, this.width, this.height);
        for (const page of this.initialPages) {
          const startX = (page % 65536) * side,
            startY = Math.floor(page / 65536) * side;
          for (let y = startY; y < Math.min(startY + side, this.height); y++)
            for (let x = startX; x < Math.min(startX + side, this.width); x++) {
              const v = this.cells[y * this.width + x]!;
              if (!v) continue;
              atlas.fillStyle = this.fogColor(v);
              atlas.fillRect(x, y, 1, 1);
            }
        }
        this.initialPages.clear();
      }
    }
    if (!this.overlay || this.overlay.canvas.width !== width || this.overlay.canvas.height !== height)
      this.overlay = surface(width, height);
    const out = this.overlay;
    if (!out || !this.atlas) {
      ctx.fillStyle = UNKNOWN;
      ctx.fillRect(0, 0, w, h);
      return;
    }
    if (stamp !== this.stamp) {
      this.stamp = stamp;
      this.textureVersion++;
      // One flat colour per tile reads as loose squares. Halve the tiles, then stretch
      // them smoothly: neighbours run into each other over about three tiles.
      const softWidth = Math.ceil(width / 8),
        softHeight = Math.ceil(height / 8);
      const resized = this.softened?.canvas.width !== softWidth || this.softened.canvas.height !== softHeight;
      if (resized) this.softened = surface(softWidth, softHeight);
      const soft = this.softened ?? out;
      // The ground below changes only with the map or a new raster place; the circle moves every frame.
      if (resized || soft === out || softStamp !== this.softStamp) {
        this.softStamp = softStamp;
        soft.imageSmoothingEnabled = true;
        soft.fillStyle = UNKNOWN;
        soft.fillRect(0, 0, softWidth, softHeight);
        soft.drawImage(this.atlas.canvas, left / 16, top / 16, softWidth * 2, softHeight * 2, 0, 0, softWidth, softHeight);
      }
      out.imageSmoothingEnabled = true;
      out.drawImage(soft.canvas, 0, 0, softWidth, softHeight, 0, 0, softWidth * 8, softHeight * 8);
      const dusk = out.createRadialGradient(x, y, radius / 4, x, y, radius / 4 + FOG_FADE_TILES * 4);
      dusk.addColorStop(0, 'rgba(13,20,33,0)');
      dusk.addColorStop(1, `rgba(13,20,33,${FOG_FADE_ALPHA})`);
      out.fillStyle = dusk;
      out.fillRect(0, 0, width, height);
      if (red! < 255 || green! < 255 || blue! < 255) {
        out.globalCompositeOperation = 'multiply';
        out.fillStyle = `rgb(${red},${green},${blue})`;
        out.fillRect(0, 0, width, height);
        out.globalCompositeOperation = 'source-over';
      }
      const fade = out.createRadialGradient(x, y, radius / 4 - 8, x, y, radius / 4);
      fade.addColorStop(0, 'black');
      fade.addColorStop(1, 'transparent');
      out.globalCompositeOperation = 'destination-out';
      out.fillStyle = fade;
      out.fillRect(0, 0, width, height);
      out.globalCompositeOperation = 'source-over';
    }
    webglFrameSource(
      ctx,
      { image: out.canvas, x: 0, y: 0, width, height },
      { revision: this.textureVersion },
    );
    // The raster is coarse, four world pixels a texel: smooth it, or its rim shows steps.
    const smooth = ctx.imageSmoothingEnabled;
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(
      out.canvas,
      landX,
      landY,
      width * 4 * scale,
      height * 4 * scale,
    );
    ctx.imageSmoothingEnabled = smooth;
  }
}

function surface(width: number, height: number) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas.getContext('2d') ?? undefined;
}

/** The fog raster rounds its centre to a four-world-pixel grid. Allow two
 * texels for rounding and sampling, plus screen-space sprite snapping. */
export function sightCircle(px: number, projectedY: number, scale: number) {
  return { x: px, y: projectedY, radius: SIGHT_TILES * 16 + 8 + 2 / scale };
}

// The screen-space fog is opaque beyond sight. Restrict ground work to the
// sight bounding box plus two tiles for scrolling and rounding.
// Translate by whole world pixels so a 3x pass never rounds a one-third offset twice.
export function visibleGround(
  cameraX: number,
  cameraY: number,
  width: number,
  height: number,
  scale: number,
  px: number,
  py: number,
  reach: number = SIGHT_TILES,
) {
  const radius = (reach + 2) * 16;
  const left = Math.max(0, Math.floor(px - cameraX - radius) * scale);
  const top = Math.max(0, Math.floor(py - cameraY - radius) * scale);
  const right = Math.min(width, Math.ceil(px - cameraX + radius) * scale);
  const bottom = Math.min(height, Math.ceil(py - cameraY + radius) * scale);
  if (left === 0 && top === 0 && right === width && bottom === height) return null;
  return { left, top, width: Math.max(0, right - left), height: Math.max(0, bottom - top) };
}
