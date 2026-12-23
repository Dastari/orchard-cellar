import { describe, expect, it } from 'vitest';
import { bootstrapContentRegistry, objectBounds } from '@orchard/sim';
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
    const places = standingPlaces(check);
    for (const { object, feet, x, foot } of pieces) {
      if (feet.length === 0) continue;
      const own = places.filter(stand => stand.object === object && Math.abs(stand.x - x) < 64 && Math.abs(stand.y - foot) < 64);
      expect(own.length, `${object} at ${x}, ${foot}`).toBeGreaterThan(0);
      if (objectBounds(registry.objects.get(object)!.components.sprite!.asset)?.use?.some(([side]) => side === 'south') === true)
        expect(own.some(({ side }) => side === 'south'), `in front of ${object} at ${x}, ${foot}`).toBe(true);
    }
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
