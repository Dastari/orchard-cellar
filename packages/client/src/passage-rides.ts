import type { SeaSight } from '@orchard/engine/sea-life';
import { passageTrack, type PassageNow, type SeaPassage } from '@orchard/sim/sea-passage';

/** The crafts of the high lands as one sees them: baskets on a level rope, the cage of a lift, the seat on a rope slide, the train of the old mine. Heights in world pixels over the ground
 * that the passage is level with (`PassageNow.high`). The ropes and posts of a line stand on the map; what moves is drawn here. */
export interface PassagePart {
  readonly sight: SeaSight; /** Drawn after the riders. */ readonly before: boolean; /** The height of the ground it goes with. */ readonly high: number;
}
type Craft = Pick<SeaPassage, 'craft' | 'look' | 'legs' | 'long'>;
type Now = Pick<PassageNow, 'waiting' | 'x' | 'y' | 'high' | 'way'>;
const PIXELS = 16;
/** The rope of a slide hangs so high over the ground at its upper and at its lower post, counted from the middle of a tile. */
const ROPE_ABOVE = 28, ROPE_BELOW = 24;
/** The feet of whoever sits in the seat are so far under the rope. */
const SEAT = 38;
/** Rows a cage covers with its own ropes. It hangs before the wall: its line is the tile at the foot, its floor the upper edge of that tile. */
const CAGE = 48, CAGE_LOW = 32, FLOOR = PIXELS;
/** Tiles from the car with the seats to the engine before it and the tubs behind it. */
const TRAIN = [['mine_engine', 2.5], ['seat_car', 0], ['tub_ore', -2], ['tub_stone', -3.6]] as const;

/** A rope slide falls steeply at first and flatter below. So much lower than a straight line it hangs here. */
function slack({ legs, long }: Craft, { way }: Now): number {
  const { line, high = [] } = legs[0]!, [, top] = line[0]!, [, foot] = line.at(-1)!, part = long === 0 ? 0 : way / long;
  return ((foot - top + (high[0] ?? 0) - (high.at(-1) ?? 0)) * PIXELS + ROPE_ABOVE - ROPE_BELOW) * .5 * part * (1 - part);
}
/** How high the rope of a slide is over the craft's place. */
const ropeAt = (craft: Craft, now: Now): number => { const part = craft.long === 0 ? 0 : now.way / craft.long; return ROPE_ABOVE + (ROPE_BELOW - ROPE_ABOVE) * part - slack(craft, now); };
/** How high the feet of riders are, over the ground the passage is level with. */
export function rideHeight(craft: Craft, now: Now): number {
  return craft.craft === 'basket' ? -6 : craft.craft === 'cage' ? FLOOR - PIXELS / 2 + 3 : craft.craft === 'slide' ? ropeAt(craft, now) - SEAT : craft.craft === 'train' ? 4 : 0;
}
/** All pictures of a craft, the farthest first. `lit`: by night the engine has its lamp on. */
export function passageParts(craft: Craft, now: Now, seconds: number, lit: boolean): readonly PassagePart[] {
  // The pictures stand on the lower edge of a tile.
  const part = (asset: string, group: string, rate: number, more: { readonly x?: number; readonly y?: number; readonly up?: number; readonly before?: boolean; readonly high?: number } = {}): PassagePart => ({
    before: more.before === true, high: more.high ?? now.high,
    sight: { asset: `prop_north_${asset}`, group, frame: Math.floor(seconds * rate), x: more.x ?? now.x, y: (more.y ?? now.y) + .5, up: more.up ?? 0, alpha: 1 } });
  switch (craft.craft) {
    case 'basket': return [part('basket', 'base', 1.5), part('basket_front', 'base', 1.5, { before: true })];
    case 'cage': {
      const { high = [] } = craft.legs[0]!, [least, most] = [Math.min(...high, now.high), Math.max(...high, now.high)], low = craft.look === 'low', name = low ? 'lift_cage_low' : 'lift_cage', tall = low ? CAGE_LOW : CAGE;
      // Ropes are laid from the edge above downwards; what is too long hangs behind the cage and the weight.
      const still = now.waiting ? 0 : 4, rope = (asset: string, x: number, from: number, to: number) => Array.from({ length: Math.max(0, Math.ceil((to - from) / PIXELS)) }, (_, at) => part(asset, 'base', still, { x, high: least, up: FLOOR + to - (at + 1) * PIXELS }));
      const up = (now.high - least) * PIXELS, wall = (most - least) * PIXELS, weight = Math.max(0, wall - up - 2 * PIXELS);
      return [...rope('lift_rope', now.x, up + tall, wall), ...rope('zip_down', now.x + 2, weight + 30, wall), part('lift_weight', 'base', 1.5, { x: now.x + 2, high: least, up: FLOOR + weight }), part(name, 'base', 1.5, { up: FLOOR }), part(`${name}_front`, 'base', 1.5, { up: FLOOR, before: true })];
    }
    case 'slide': {
      // These four hang from the rope: their anchor is the rope itself, not the edge of a tile.
      const up = ropeAt(craft, now) + PIXELS / 2, rate = now.waiting ? 0 : 8;
      return [part('zip_seat', 'base', rate, { up }), part('zip_handle', 'base', rate, { up }), part('zip_seat_ropes', 'base', rate, { up, before: true }), part('zip_grip', 'base', rate, { up, before: true })];
    }
    case 'train': return TRAIN.map(([asset, ahead]) => {
      const { x, y, high, dir } = passageTrack(craft, now.way, ahead), engine = asset === 'mine_engine', rate = now.waiting ? engine ? 1 : 0 : engine ? 8 : 6;
      return part(engine && lit ? 'mine_engine_lit' : asset, engine && (lit || !now.waiting) ? `run_${dir}` : dir, engine && lit && now.waiting ? 0 : rate, { x, y, high });
    });
    default: return [];
  }
}
