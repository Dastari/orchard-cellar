/**
 * What stands where on the usable land of a farm, for the small picture of it on the island. Only what anybody sees from
 * the gate: the kind of a thing and its tile. Never what a chest holds, whose a thing is, or who is at home.
 *
 * One entry a kind, its places behind it, two characters each (column and row, `0` to `9`, `a` to `v`; a farm on the land of the island is 40 tiles wide and
 * goes on with `w` to `z`, `A` to `D`):
 * `object:barn 58;crop:tomato/3 9k9l9m`. A full farm of crops stays below four kilobytes.
 */
import { FARM_SPACE_FIRST_TILE, FARM_SPACE_PLOT_TILES, HOMESTEAD_PLOT_MIN_TILE, HOMESTEAD_SIZE_TILES } from './spaces.js';

export interface FarmSnapshotThing {
  /** `object:<definition>`, `crop:<kind>/<stage>`, `resource:<kind>/<look>`, `machine:<kind>/<direction>`, `rail/<sides>`, `stair:<kind>/<way up>` or `soil`. */
  readonly look: string;
  /** Tile on the farm's land, from its north-west corner. */
  readonly x: number; readonly y: number;
}
export const FARM_SNAPSHOT_MAX_LENGTH = 16_384;
const DIGITS = '0123456789abcdefghijklmnopqrstuvwxyzABCD';
const LOOK = /^[a-z][a-z0-9_:/.-]*$/;

/** Places a thing of a homestead's exterior on the farm's land; null when it stands outside, in the woods around it. */
export function farmSnapshotThing(look: string, tileX: number, tileY: number, onLand = false): FarmSnapshotThing | null {
  const first = onLand ? FARM_SPACE_FIRST_TILE : HOMESTEAD_PLOT_MIN_TILE, size = onLand ? FARM_SPACE_PLOT_TILES : HOMESTEAD_SIZE_TILES, x = tileX - first, y = tileY - first;
  return x < 0 || y < 0 || x >= size || y >= size || !LOOK.test(look) ? null : { look, x, y };
}
/** The same farm gives the same text, in whatever order its rows were read. */
export function encodeFarmSnapshot(things: Iterable<FarmSnapshotThing>): string {
  const places = new Map<string, Set<string>>();
  for (const { look, x, y } of things) {
    let at = places.get(look);
    if (at === undefined) places.set(look, at = new Set());
    at.add(DIGITS[y]! + DIGITS[x]!);
  }
  let text = '';
  for (const look of [...places.keys()].sort()) {
    const entry = `${text === '' ? '' : ';'}${look} ${[...places.get(look)!].sort().map(at => at[1]! + at[0]!).join('')}`;
    if (text.length + entry.length > FARM_SNAPSHOT_MAX_LENGTH) break;
    text += entry;
  }
  return text;
}
/** Unknown or broken entries are left out: the picture shows what is understood. */
export function decodeFarmSnapshot(text: string): readonly FarmSnapshotThing[] {
  const things: FarmSnapshotThing[] = [];
  for (const entry of text.split(';')) {
    const [look, at] = entry.split(' ');
    if (look === undefined || at === undefined || !LOOK.test(look)) continue;
    for (let i = 0; i + 1 < at.length; i += 2) {
      const x = DIGITS.indexOf(at[i]!), y = DIGITS.indexOf(at[i + 1]!);
      if (x >= 0 && y >= 0) things.push({ look, x, y });
    }
  }
  return things;
}
