/** Every object a player can meet, with the collision boxes and drawing line the game itself gives it. */
import { readFileSync } from 'node:fs';
import {
  bootstrapContentRegistry, connectedObjectCatalogue, connectedObjectResolvedFrame, hearthInteriorNativePlacements, hearthLobbyFurnitureObstacles,
  activeHearthInteriors, activeHearthLobbyDefinition, hearthFurnitureShapeForPlaceable,
  survivalDecorationObstacle, FIXED_UNITS_PER_PIXEL as U, type CollisionObstacle, type MapDocumentV3, type MapObjectInstance, type MapPrefabDocumentV2,
  type MapLandmarkInstance, objectBounds, fixtureObstacles, hiveObstacles, homesteadTentObstacles, interiorFixtureObstacles, mapLandmarkFeetObstacles, mapObjectCollisionObstacles,
} from '@orchard/sim';
import { NATURAL_OBJECT_ASSET_ALIASES, isNaturalObjectProjection } from '@orchard/sim/content/natural-object';
import { mapObjectConnectionMasks } from '@orchard/sim/connected-objects';
import { clientLiveRowObstacles } from '../packages/engine/src/collision.js';
import { LEGACY_LANDMARK_ASSET_NAMES } from '../packages/engine/src/legacy-landmark-assets.js';
import { overworldPoiDecorationDepthY } from '../packages/engine/src/overworld-art.js';
import type { FrameRef } from '../packages/tools/src/bounds/pixels.js';
import { machineDrawingNames } from '../packages/tools/src/bounds/check.js';

/** Pixels from the object's anchor: x from the tile centre, y from the foot line. Right and bottom are exclusive. */
export type Box = readonly [left: number, top: number, right: number, bottom: number];
export interface Picture extends FrameRef { readonly x: number; readonly y: number; readonly scale: number; readonly turns?: number; readonly flipX?: boolean }
export interface Subject {
  readonly id: string; readonly group: string; readonly label: string;
  readonly pictures: readonly Picture[]; readonly boxes: readonly Box[];
  /** Draws in front of actors whose foot line is less than this, in pixels from the anchor's foot line. Null: always under actors. */
  readonly depth: number | null;
  readonly count?: number;
}
const T = 40, X = T * 16 + 8, Y = (T + 1) * 16;
const box = (o: CollisionObstacle): Box => [o.left / U - X, o.top / U - Y, (o.right + 1) / U - X, (o.bottom + 1) / U - Y];
/** Joins touching boxes of one row and then equal rows, so a list of quarter tiles reads as the shape it makes. */
export function joinBoxes(boxes: readonly Box[]): readonly Box[] {
  const rows: Box[] = [];
  for (const b of [...boxes].sort((p, q) => p[1] - q[1] || p[3] - q[3] || p[0] - q[0])) {
    const last = rows.at(-1);
    if (last && last[1] === b[1] && last[3] === b[3] && last[2] >= b[0]) rows[rows.length - 1] = [last[0], last[1], Math.max(last[2], b[2]), last[3]];
    else rows.push(b);
  }
  const result: Box[] = [];
  for (const b of rows) {
    const index = result.findIndex(r => r[0] === b[0] && r[2] === b[2] && r[3] >= b[1]);
    if (index >= 0) result[index] = [result[index]![0], result[index]![1], b[2], Math.max(result[index]![3], b[3])]; else result.push(b);
  }
  return result;
}
const inTile = (o: CollisionObstacle, x: number, y: number) => Math.floor((o.left + o.right) / 2 / U / 16) === x && Math.floor((o.top + o.bottom) / 2 / U / 16) === y;
const picture = (asset: string, animation = 'base', frame = 0, scale = 1, y = 0): Picture => ({ asset, animation, frame, scale, x: 0, y });

const registry = bootstrapContentRegistry();
const catalogue = connectedObjectCatalogue();

function mapSubjects(document: MapDocumentV3): Subject[] {
  const masks = mapObjectConnectionMasks(document), prefabs = new Map(document.prefabs.map(prefab => [prefab.id, prefab]));
  const seen = new Map<string, { object: MapObjectInstance; prefab: MapPrefabDocumentV2; mask?: number; count: number }>();
  for (const object of document.objects) {
    if (!object.enabled) continue;
    const prefab = prefabs.get(object.prefabId)!, connection = masks.get(object.id);
    if (object.layer === 'ground' && prefab.cells.every(cell => cell.collisionMask === 0)) continue;
    const key = JSON.stringify([object.layer, connection?.mask, prefab.placements.map(p => [p.assetName, p.visual, p.tileX - prefab.pivot.tileX, p.tileY - prefab.pivot.tileY]),
      prefab.cells.filter(c => c.collisionMask).map(c => [c.tileX - prefab.pivot.tileX, c.tileY - prefab.pivot.tileY, c.collisionMask])]);
    const entry = seen.get(key);
    if (entry) entry.count += 1; else seen.set(key, { object, prefab, count: 1, ...(connection ? { mask: connection.mask } : {}) });
  }
  return [...seen.values()].map(({ object, prefab, mask, count }) => {
    const name = prefab.placements.at(-1)!.assetName;
    // The object keeps its neighbours, so a fence piece shows the shape it has in its row.
    const alone = mapObjectCollisionObstacles(document, object);
    const shift = (o: CollisionObstacle): Box => [o.left / U - object.tileX * 16 - 8, o.top / U - (object.tileY + 1) * 16, (o.right + 1) / U - object.tileX * 16 - 8, (o.bottom + 1) / U - (object.tileY + 1) * 16];
    const frame = mask === undefined ? null : connectedObjectResolvedFrame(prefab.placements[0]!.assetName === '' ? '' : masks.get(object.id)!.family, mask, catalogue, 0, 'summer');
    const pictures: Picture[] = frame ? [picture(frame.assetId, 'base', frame.frame)] : prefab.placements.map(p => ({ asset: p.assetName, animation: p.visual.name, frame: p.visual.frameIndex ?? 0, scale: 1,
      x: (p.tileX - prefab.pivot.tileX) * 16, y: (p.tileY - prefab.pivot.tileY) * 16, turns: p.quarterTurns, flipX: p.flipX }));
    const group = /^building|windmill/.test(name) ? 'buildings' : object.layer === 'canopy' || /^tree_|blossom/.test(name) ? 'trees'
      : /willow_boundary|join_|fence|hedge|picket/.test(name) ? 'fences' : /cinder|quay|bridge|skerr/.test(name) ? 'wakes-and-bridges' : 'props';
    return { id: `map:${name}:${prefab.placements.at(-1)!.visual.name}${mask === undefined ? '' : `:${mask}`}:${prefab.id}`, group: `map-${group}`, label: `${name.replace(/^(prop_cf_|building_cf_)/, '')}${mask === undefined ? '' : ` ${mask}`} x${count}`,
      pictures, boxes: joinBoxes(alone.map(shift)), depth: object.layer === 'ground' ? null : (prefab.placements.at(-1)!.tileY - prefab.pivot.tileY) * 16, count };
  });
}

function placeableSubjects(): Subject[] {
  const subjects: Subject[] = [];
  for (const definition of registry.objects.values()) {
    if (definition.retired || isNaturalObjectProjection(definition) || !definition.components.sprite || definition.components.placement === undefined && definition.components.collision === undefined) continue;
    const sprite = definition.components.sprite, kind = definition.id.slice('object:'.length);
    const row = { kind, definitionId: definition.id, tileX: T, tileY: T };
    const shape = hearthFurnitureShapeForPlaceable(registry, row);
    if (shape !== null) {
      if (shape.layer === 'tabletop' || shape.layer === 'wall') continue;
      const x = shape.width % 2 === 0 ? 8 : 0;
      const boxes = clientLiveRowObstacles([], [], [{ ...row, open: false }], undefined, registry).entries.map(e => box(e.obstacle));
      for (const [state, animation] of Object.entries(sprite.animationByState ?? { default: 'base' })) subjects.push({ id: `furniture:${kind}:${state}`, group: `furniture-${shape.layer === 'floor' ? 'floor' : kind.includes('townhouse') ? 'townhouse' : 'rustic'}`,
        label: `${kind.replace('furniture_', '')}${state === 'default' ? '' : ` ${state}`}`, pictures: [{ ...picture(sprite.asset, animation), x }], boxes, depth: shape.layer === 'floor' ? null : 0 });
      continue;
    }
    if (sprite.fenceJoin) {
      for (let mask = 0; mask < 16; mask += 1) {
        const near = [[0, -1, 1], [1, 0, 2], [0, 1, 4], [-1, 0, 8]].filter(([, , bit]) => mask & bit!).map(([dx, dy]) => ({ ...row, tileX: T + dx!, tileY: T + dy!, open: false }));
        const boxes = clientLiveRowObstacles([], [], [{ ...row, open: false }, ...near], undefined, registry).entries.filter(e => inTile(e.obstacle, T, T)).map(e => box(e.obstacle));
        const frame = connectedObjectResolvedFrame('wood_fence', mask, catalogue, 0, 'summer')!;
        subjects.push({ id: `placeable:${kind}:${mask}`, group: 'placeables-fence', label: `player fence ${mask}`, pictures: [picture(frame.assetId, 'base', frame.frame)],
          boxes: joinBoxes(boxes), depth: 0 });
      }
      continue;
    }
    for (const [state, animation] of Object.entries(sprite.animationByState ?? { default: 'base' })) {
      const boxes = clientLiveRowObstacles([], [], [{ ...row, open: state === 'open', lit: state === 'lit', stateJson: JSON.stringify(state === 'default' ? {} : { [state]: true }) }], undefined, registry).entries.map(e => box(e.obstacle));
      subjects.push({ id: `placeable:${kind}:${state}`, group: 'placeables', label: `${kind}${state === 'default' ? '' : ` ${state}`}`, pictures: [picture(sprite.asset, animation, 0, sprite.scale ?? 1)], boxes: joinBoxes(boxes), depth: 0 });
    }
  }
  return subjects;
}

const ORE = ['mixed', 'pure_large', 'pure_medium', 'pure_small', 'pristine'];
function resourceSubjects(): Subject[] {
  const alias = (asset: string) => (NATURAL_OBJECT_ASSET_ALIASES as Readonly<Record<string, string>>)[asset] ?? asset;
  return [...registry.resources.values()].filter(r => !r.retired).flatMap(resource => {
    const kind = resource.id.slice('resource:'.length), visual = resource.visual;
    const boxes = clientLiveRowObstacles([{ id: 1n, kind, definitionId: resource.id, tileX: T, tileY: T, depleted: false }], [], [], undefined, registry).entries.map(e => box(e.obstacle));
    const states: [string, string, number, readonly Box[]][] = visual.kind === 'ore' && visual.variant !== 'fixed'
      ? ORE.map(v => [v, `resource_cf_${visual.asset}${v === 'mixed' ? '' : `_${v}`}`, 1000, boxes]) : [['', alias(visual.asset), 1000, boxes]];
    // A wild herb is drawn as the grown plant of its crop; closed, as the stage before.
    if (resource.wild !== undefined) return ([['open', 3], ['closed', 2]] as const).map(([state, frame]) => ({ id: `resource:${kind}:${state}`, group: 'crops', label: `${kind} ${state}`,
      pictures: [{ ...picture(visual.asset, 'base'), frame }], boxes, depth: 0 }));
    for (const [state, entry] of Object.entries(visual.states ?? {})) if (entry) states.push([state, alias((entry as readonly [string, number])[0]), (entry as readonly [string, number])[1], state.startsWith('depleted') ? [] : boxes]);
    return states.map(([state, asset, scale, own]) => ({ id: `resource:${kind}:${state}`, group: visual.kind === 'tree' ? 'resources-trees' : 'resources-rocks', label: `${kind} ${state}`,
      pictures: [picture(asset, 'base', 0, scale / 1000)], boxes: own, depth: 0 }));
  });
}

/** Every growth stage of what grows in a field. Nothing there stops anybody. */
function cropSubjects(): Subject[] {
  return [...registry.crops.values()].filter(crop => !crop.retired).flatMap(crop => [0, 1, 2, 3].map((frame): Subject => ({
    id: `crop:${crop.id.slice('crop:'.length)}:${frame}`, group: 'crops', label: `${crop.id.slice('crop:'.length)} stage ${frame + 1}`, pictures: [{ ...picture(crop.asset, 'base'), frame }], boxes: [], depth: 0,
  })));
}

function landmarkSubjects(): Subject[] {
  return Object.entries({ ...LEGACY_LANDMARK_ASSET_NAMES, farm_fence: 'prop_cf_willow_boundary_wood_large_connected', farm_tree_oak: 'tree_cf_oak_mature' }).map(([kind, asset]) => {
    const at = (tileX: number, tileY: number) => ({ id: `${tileX}:${tileY}`, kind, tileX, tileY, quarterTurns: 0, flipX: false, enabled: true }) as MapLandmarkInstance;
    // A fence is shown inside its row, joined on both sides.
    const row = [at(T, T), ...kind === 'farm_fence' ? [at(T - 1, T), at(T + 1, T)] : []];
    const obstacle = survivalDecorationObstacle({ kind, tileX: T, tileY: T }, 'ground', registry);
    const boxes = (kind.startsWith('homestead_tent') ? homesteadTentObstacles(T, T, kind.endsWith('large'))
      : mapLandmarkFeetObstacles(row, row[0]!) ?? (obstacle ? [obstacle] : [])).map(box);
    return { id: `landmark:${kind}`, group: 'landmarks', label: kind, pictures: [picture(asset, kind === 'camp_campfire' ? 'burn' : 'base', kind === 'farm_fence' ? 10 : 0)], boxes, depth: overworldPoiDecorationDepthY(kind, Y) - Y };
  });
}

function fixtureSubjects(): Subject[] {
  const subjects: Subject[] = [], names = LEGACY_LANDMARK_ASSET_NAMES as Readonly<Record<string, string>>;
  const lobby = activeHearthLobbyDefinition(registry)!, obstacles = hearthLobbyFurnitureObstacles(registry, lobby.spaceId);
  const seen = new Set<string>();
  lobby.furniture.forEach((item, index) => {
    const asset = item.objectTag === 'container.chest' ? 'prop_cf_chest' : names[item.kind], key = `${asset}:${item.halfWidth}:${item.depth}`;
    if (asset === undefined || seen.has(key)) return;
    seen.add(key);
    const o = obstacles[index]!, x = item.tileX * 16 + 8, y = item.tileY * 16;
    subjects.push({ id: `fixture:lobby:${item.kind}`, group: 'fixtures', label: `delve lobby ${item.kind}`, pictures: [picture(asset, asset === 'prop_cf_chest' ? 'chest' : 'base')], depth: 0,
      boxes: [[o.left / U - x, o.top / U - y, (o.right + 1) / U - x, (o.bottom + 1) / U - y]] });
  });
  for (const interior of activeHearthInteriors(registry)) {
    const native = new Set(hearthInteriorNativePlacements(registry, interior).map(p => p.id));
    for (const item of interior.furniture) {
      if (native.has(item.id)) continue;
      const definition = registry.objects.get(item.definitionId), sprite = definition?.components.sprite;
      const asset = item.objectTag === undefined ? names[item.kind] ?? sprite?.asset : sprite?.asset, key = `${asset}:${item.halfWidth}:${item.depth}`;
      if (asset === undefined || seen.has(key)) continue;
      seen.add(key);
      subjects.push({ id: `fixture:${interior.kind}:${item.kind}`, group: 'fixtures', label: `${interior.kind} ${item.kind}`, pictures: [picture(asset, sprite?.animationByState?.default ?? 'base')], depth: 0,
        boxes: fixtureObstacles(item.kind, T, T + 1)?.map(box) ?? [[-item.halfWidth, -item.depth, item.halfWidth, 0]] });
    }
  }
  // Fixed pieces of the first homestead house and Marlow's tent; their sprites stand on the top edge of their tile.
  const residence = interiorFixtureObstacles('residence');
  const centred = (o: CollisionObstacle): Box => {
    const half = (o.right + 1 - o.left) / U / 2, line = Math.ceil((o.bottom + 1) / U / 16) * 16;
    return [-half, o.top / U - line, half, (o.bottom + 1) / U - line];
  };
  for (const [id, asset, boxes] of [
    ['residence_bed', 'prop_cf_interior_bed', residence.slice(0, 1).map(centred)], ['residence_bookshelf', 'prop_cf_interior_bookshelf', residence.slice(1).map(centred)],
    ['marlow_table', 'prop_cf_interior_table', fixtureObstacles('marlow_tent_table', T, T + 1)?.map(box) ?? []],
    ['bee_nest', 'prop_cf_bee_nest', hiveObstacles({ kind: 'nest', tileX: T, tileY: T }).map(box)], ['bee_hive', 'prop_cf_bee_hive', hiveObstacles({ kind: 'hive', tileX: T, tileY: T }).map(box)],
  ] as const) subjects.push({ id: `fixture:${id}`, group: 'fixtures', label: id.replace('_', ' '), pictures: [picture(asset)], boxes, depth: 0 });
  return subjects;
}

/** Workshop machines, in the first pose of each drawing. */
function machineSubjects(): Subject[] {
  return [...machineDrawingNames(registry)].flatMap(([, assets]) => assets.map((asset): Subject => {
    const bounds = objectBounds(asset);
    return { id: `machine:${asset}`, group: 'machines', label: asset.replace('automation_', ''), pictures: [picture(asset)], boxes: bounds?.feet ?? [], depth: bounds?.line ?? null };
  }));
}

export function objectBoundsSubjects(mapPath: string): readonly Subject[] {
  const document = JSON.parse(readFileSync(mapPath, 'utf8')) as MapDocumentV3;
  return [...mapSubjects(document), ...placeableSubjects(), ...resourceSubjects(), ...cropSubjects(), ...landmarkSubjects(), ...fixtureSubjects(), ...machineSubjects()];
}
