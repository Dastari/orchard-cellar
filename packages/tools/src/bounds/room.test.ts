import { describe, expect, it } from 'vitest';
import { bootstrapContentRegistry, objectBounds, roomWaterBoxes, townLawOf, FIXED_UNITS_PER_PIXEL, PLAYER_HITBOX_FOOT_OFFSET } from '@orchard/sim';
import { SpritePixels } from './pixels.js';
import { PLACE, roomCheck, standingPlaces, type RoomCheck } from './room.js';

const registry = bootstrapContentRegistry(), pictures = new SpritePixels();
const spaces = [...registry.spaces.values()].filter(space => space.roomPlan !== undefined && space.retired !== true);
/** Sizes of the patches of floor nobody can get to. */
function pockets({ size, place }: RoomCheck): readonly number[] {
  const seen = new Uint8Array(place.length), sizes: number[] = [];
  for (let from = 0; from < place.length; from++) if (place[from] === PLACE.shut && seen[from] === 0) {
    const queue = [from]; let count = 0; seen[from] = 1;
    while (queue.length > 0) { const at = queue.pop()!; count++; for (const next of [at + 1, at - 1, at + size, at - size]) if (place[next] === PLACE.shut && seen[next] === 0) { seen[next] = 1; queue.push(next); } }
    sizes.push(count);
  }
  return sizes;
}

describe.each(spaces)('walking in $id', space => {
  const check = roomCheck(registry, space.spaceId, pictures), { size, place, hidden, shown, pieces, slits } = check;
  it('has no slit between furniture and a wall, and no patch of open floor out of reach', () => {
    expect(slits).toEqual([]);
    // Behind a lectern in a corner nobody fits; anything larger would look like a place to go.
    expect(pockets(check).filter(count => count > 80)).toEqual([]);
  });
  it('shows everybody who stands behind something', () => {
    const lost: string[] = [];
    for (let at = 0; at < place.length; at++) {
      if (place[at] === PLACE.reached && shown[at]! < 33) lost.push(`${at % size},${Math.floor(at / size)}: ${hidden[at]} % hidden, ${shown[at]} % shows`);
    }
    expect(lost).toEqual([]);
  });
  it('lets a visitor stand at every piece, and in front of all that is used from there', () => {
    const places = standingPlaces(check), water = roomWaterBoxes(space.roomPlan!);
    for (const { object, feet, x, foot } of pieces) {
      // Water in a floor stops people, but it is ground to walk along and not a piece to come to.
      if (feet.length === 0 || registry.objects.get(object)!.components.identity?.tags?.includes('scenery.water') === true) continue;
      // A pillar that stands in the water is looked at from the bank.
      if (water.some(([left, top, right, bottom]) => x > left && x < right && foot > top && foot < bottom)) continue;
      const own = places.filter(stand => stand.object === object && Math.abs(stand.x - x) < 64 && Math.abs(stand.y - foot) < 64);
      expect(own.length, `${object} at ${x}, ${foot}`).toBeGreaterThan(0);
      if (objectBounds(registry.objects.get(object)!.components.sprite!.asset)?.use?.some(([side]) => side === 'south') === true)
        expect(own.some(({ side }) => side === 'south'), `in front of ${object} at ${x}, ${foot}`).toBe(true);
    }
  });
});
describe('doors and stairs of planned rooms', () => {
  const checks = new Map(spaces.map(space => [space.id as string, roomCheck(registry, space.spaceId, pictures)]));
  const portals = [...registry.spaces.values()].flatMap(space => space.portals ?? []);
  it('can reach the cell floor only from the separate arrival behind the bars', () => {
    const { room, cell } = townLawOf(registry)!.settle;
    if (!cell || !room.space) throw new Error('missing watch room or cell arrival');
    const space = registry.spaces.get(room.space)!;
    const both = checks.get(room.space)!, doorOnly = roomCheck({ ...registry, townLaws: new Map() }, space.spaceId, pictures);
    const feet = (cell.tileY * 16 + 8 + PLAYER_HITBOX_FOOT_OFFSET / FIXED_UNITS_PER_PIXEL) * both.size + cell.tileX * 16 + 8;
    expect(doorOnly.place[feet]).toBe(PLACE.shut);
    expect(both.place[feet]).toBe(PLACE.reached);
  });
  it('can be used from open floor right in front of them, and lead to open floor', () => {
    for (const { portalKind, fromSpace, fromTileX, fromTileY, toSpace, toTileX, toTileY } of portals) {
      const from = checks.get(fromSpace), to = checks.get(toSpace);
      // The game asks for a step within one tile. On the tile itself or the one below, there has to be room for more than one place.
      if (from !== undefined) expect(Array.from({ length: 512 }, (_, at) => from.place[(fromTileY * 16 + (at >> 4)) * from.size + fromTileX * 16 + at % 16]).filter(place => place === PLACE.reached).length, `${portalKind} in ${fromSpace}`).toBeGreaterThan(100);
      if (to !== undefined) expect(to.place[(toTileY * 16 + 8) * to.size + toTileX * 16 + 8], `${portalKind} to ${toSpace}`).toBe(PLACE.reached);
    }
  });
  it('lead back to where they came from, so that every floor can be left', () => {
    const between = (from: string, to: string) => portals.filter(portal => portal.fromSpace === from && portal.toSpace === to).length;
    // A room nobody can enter any more keeps its ways out, for whoever is still in it.
    const entered = (space: string) => portals.some(portal => portal.toSpace === space);
    for (const { portalKind, fromSpace, toSpace } of portals) if (entered(fromSpace) && (checks.has(fromSpace) || checks.has(toSpace))) expect(between(toSpace, fromSpace), `${portalKind} from ${fromSpace}`).toBe(between(fromSpace, toSpace));
  });
});
describe('furniture of planned rooms', () => {
  it('stands on the same ground in its own row and in object-bounds.json', () => {
    for (const { id, components: { sprite, furniture } } of registry.objects.values()) {
      if (sprite?.asset.startsWith('prop_tower_') !== true || typeof furniture?.[0] !== 'number' || typeof furniture[1] !== 'number') continue;
      expect(objectBounds(sprite.asset)?.feet, id).toEqual([[-furniture[0], -furniture[1], furniture[0], 0]]);
    }
  });
});
