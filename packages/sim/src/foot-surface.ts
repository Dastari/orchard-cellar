import { HEARTH_INTERIOR_FLOOR_STYLES, type SpaceContentDefinition } from './content/world-definition.js';
import type { ContentRegistry } from './content/registry.js';
import type { CellPart } from './map-cell-parts.js';
import { roomAt, roomShapeDistance } from './room-plan.js';
import { biomeGround } from './noises.js';
import { deckAt } from './deck.js';
import type { CollisionMap } from './state.js';
import type { StepGround } from './watching.js';

type DeckTile = { readonly enabled: boolean; readonly tileX: number; readonly tileY: number; readonly prefabId: string };
const decks = new WeakMap<readonly DeckTile[], Map<string, string>>();

/** Index each resident map window once. Only the walkable deck overrides paving or water. */
export function bridgeSurface(objects: readonly DeckTile[] | undefined, x: number, y: number): string | undefined {
  if (!objects) return;
  let index = decks.get(objects);
  if (!index) {
    index = new Map();
    for (const tile of objects) {
      if (!tile.enabled || !tile.prefabId.startsWith('bridge-deck-')) continue;
      const wood = /^bridge-deck-(oak|palm|burnt)-/u.test(tile.prefabId);
      index.set(tile.tileX + ',' + tile.tileY, wood ? 'oak_bridge' : 'stone_bridge');
    }
    decks.set(objects, index);
  }
  return index.get(x + ',' + y);
}

// A bridge painted on the ground replaces that ground. A raised deck only does so upstairs.
export function deckSurface(objects: readonly DeckTile[] | undefined, collision: Pick<CollisionMap, 'decks'> | undefined, x: number, y: number, up: boolean): string | undefined {
  if (!up && collision?.decks && deckAt(collision, x, y)) return undefined;
  return bridgeSurface(objects, x, y) ?? (up ? 'stone_bridge' : undefined);
}

export function indoorSurface(index?: number): string {
  const floor = index === undefined ? undefined : HEARTH_INTERIOR_FLOOR_STYLES[index];
  if (floor === 'soil') return 'dirt';
  if (floor === 'stone' || floor === 'checker' || floor === 'bluetile') return 'stone';
  return 'wood';
}

/** A painted path lies above its ground. Water beneath a deck still sets the coastal ambience. */
export function footSurface(biome: string, parts?: readonly CellPart[]): string {
  if (!parts?.length) return biome;
  let path: string | undefined;
  for (const part of parts) if (part.slot.startsWith('path:')) path = part.slot.slice(5);
  if (path === 'boards') return 'boardwalk';
  if (path) return /dirt|track|trodden|ashway/u.test(path) ? 'dirt' : 'stone';
  const paving = parts.find(part => part.slot === 'surface')?.family;
  if (paving === 'village_deck') return 'boardwalk';
  if (paving && /village_(yard|soot|trail|crag)/u.test(paving)) return 'dirt';
  if (/water|paving/u.test(biome)) return biome;
  return parts.find(part => part.slot === 'ground')?.family
    ?? (parts.some(part => part.slot === 'land' && part.family === 'snow') ? 'snow' : biome);
}

export function surfaceGround(surface: string): StepGround {
  return biomeGround(surface);
}

const rooms = new WeakMap<ContentRegistry, Map<number, SpaceContentDefinition>>();
export function floorOf(registry: ContentRegistry, spaceId: number, tileX: number, tileY: number): string {
  let spaces = rooms.get(registry);
  if (!spaces) {
    spaces = new Map([...registry.spaces.values()].filter(space => !space.retired).map(space => [space.spaceId, space]));
    rooms.set(registry, spaces);
  }
  return roomSurface(spaces.get(spaceId), tileX, tileY);
}

/** As with the painted map, read the topmost floor at the centre of the tile. */
export function roomSurface(space: Pick<SpaceContentDefinition, 'roomPlan' | 'hearthInteriorFloors'> | undefined, tileX: number, tileY: number): string {
  const x = tileX * 16 + 8, y = tileY * 16 + 8;
  const part = space?.roomPlan && roomAt(space.roomPlan, x, y);
  if (part) {
    const inlay = part.inlays?.find(layer => roomShapeDistance(layer.shape, x, y) < 0);
    if (inlay && /rug|runner|carpet|_mat/u.test(inlay.look)) return 'carpet';
    const patch = 'patches' in part && part.patches?.find(layer => layer.shapes.some(shape => roomShapeDistance(shape, x, y) < 0));
    const floor = patch ? patch.floor : part.floor;
    if (/earth|mud|shavings/u.test(floor)) return 'dirt';
    return /boards|wood|planks|treads/u.test(floor) ? 'wood' : 'stone';
  }
  let index: number | undefined;
  for (const { bounds: [l, t, r, b], style } of space?.hearthInteriorFloors ?? [])
    if (tileX >= l && tileX <= r && tileY >= t && tileY <= b) index = HEARTH_INTERIOR_FLOOR_STYLES.indexOf(style);
  return indoorSurface(index);
}
