import { describe, expect, it } from 'vitest';
import { bootstrapContentRegistry } from './content/bootstrap-registry.js';
import { listedHouses } from './listed-houses.fixture.js';
import { FORECAST_TAG, roomHasClock, roomHasInstrument, type RoomClockRow, type RoomClockSpace } from './room-clock.js';

const registry = bootstrapContentRegistry();
const HOME = 30_000;
const home = (extra: Partial<RoomClockSpace> = {}): RoomClockSpace => ({ spaceId: HOME, generator: 'residence', ...extra });
const placed = (kind: string, tileX: number, tileY: number, extra: Partial<RoomClockRow> = {}): RoomClockRow =>
  ({ kind, definitionId: `object:${kind}`, spaceId: HOME, tileX, tileY, ...extra });
const wallClock = placed('furniture_rustic_round_clock', 6, 2);
const longClock = placed('furniture_townhouse_longcase_clock', 5, 6);
const at = (tileX: number, tileY: number) => ({ tileX, tileY });

describe('a clock in the room', () => {
  it('tells the time on the wall and on the floor, wherever one stands in the room', () => {
    for (const clock of [wallClock, longClock]) for (const spot of [at(3, 3), at(12, 12), at(8, 11)]) {
      expect(roomHasClock(registry, home(), spot, [clock]), `${clock.kind} from ${spot.tileX},${spot.tileY}`).toBe(true);
    }
  });

  it('needs a clock that hangs or stands in this house', () => {
    expect(roomHasClock(registry, home(), at(8, 8), [])).toBe(false);
    expect(roomHasClock(registry, home(), at(8, 8), [placed('furniture_rustic_chair', 6, 6)])).toBe(false);
    expect(roomHasClock(registry, home(), at(8, 8), [{ ...longClock, spaceId: HOME + 1 }])).toBe(false);
    expect(roomHasClock(registry, home(), at(8, 8), [{ ...longClock, carriedBy: 'somebody' }])).toBe(false);
    expect(roomHasClock(registry, home({ generator: 'homestead' }), at(8, 8), [longClock])).toBe(false);
  });

  it('is one thing, a weather glass another', () => {
    const glass = placed('weather_glass', 6, 2);
    expect(roomHasInstrument(registry, home(), at(8, 8), [glass], FORECAST_TAG)).toBe(true);
    expect(roomHasInstrument(registry, home(), at(8, 8), [wallClock], FORECAST_TAG)).toBe(false);
    expect(roomHasClock(registry, home(), at(8, 8), [glass])).toBe(false);
  });

  it('is not seen from the next room, but from the hall between them', () => {
    const large = home({ residenceExpansionRank: 2 });
    expect(roomHasClock(registry, large, at(20, 6), [longClock])).toBe(false);
    expect(roomHasClock(registry, large, at(14, 9), [longClock])).toBe(true);
    expect(roomHasClock(registry, large, at(21, 14), [longClock])).toBe(false);
    expect(roomHasClock(registry, large, at(20, 20), [placed('furniture_rustic_round_clock', 18, 15)])).toBe(true);
  });

  it('stops at the walls and doorways the owner built', () => {
    const cells = Array.from({ length: 10 }, (_, index) => ({ tileX: 7, tileY: 3 + index, partition: index === 5 ? 'doorway' : 'wall' }));
    const divided = home({ residenceArchitectureJson: JSON.stringify({ recipeVersion: 1, revision: '1', cells }) });
    expect(roomHasClock(registry, divided, at(4, 10), [longClock])).toBe(true);
    expect(roomHasClock(registry, divided, at(10, 10), [longClock])).toBe(false);
    expect(roomHasClock(registry, divided, at(7, 8), [longClock])).toBe(true);
  });

  it('works for the clocks of the village, room by room', () => {
    const { registry: listed, interiors } = listedHouses();
    const seen = (kind: string) => {
      const interior = interiors.find(entry => entry.kind === kind)!;
      const space: RoomClockSpace = { spaceId: interior.spaceId, generator: 'village_interior' };
      const [main, other] = [interior.rooms[0]!, interior.rooms[1]!];
      return [main, other].map(([left, top]) => roomHasClock(listed, space, at(left, top), []));
    };
    // The common room of the inn has the clock; the room behind it has none.
    expect(seen('inn')).toEqual([true, false]);
    expect(seen('carpenter')[0]).toBe(true);
    expect(seen('furnisher')[0]).toBe(true);
    expect(seen('smith')).toEqual([false, false]);
  });
});
