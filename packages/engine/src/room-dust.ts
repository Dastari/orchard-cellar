import type { RoomPlan } from '@orchard/sim/room-plan';

/** Dust in the light: by day a few specks drift through the light below each window of a village house. They only show the light, and nobody bumps into them. */
export interface RoomMote { readonly x: number; readonly y: number; /** The floor below it, for what stands before it. */ readonly foot: number; readonly alpha: number }
const PER_WINDOW = 7, WINDOW = /_window(?:_|$)/u;
const share = (seed: number) => { const value = Math.sin(seed * 127.1 + 11.7) * 43758.5453; return value - Math.floor(value); };

/** Where the specks are now. Each lives some seconds: it comes out of nothing, sinks and sways, and is gone before it starts anew, so no speck ever jumps. */
export function roomMotes(plan: RoomPlan, now: number, night: boolean): readonly RoomMote[] {
  if (night || plan.house === undefined) return [];
  return (plan.things ?? []).flatMap(({ object, at: [x, y], up = 0 }, index) => !WINDOW.test(object) ? [] : Array.from({ length: PER_WINDOW }, (_, piece): RoomMote => {
    const seed = index * 31 + piece, life = 6500 + share(seed) * 4500, turn = now / life + share(seed + .5), round = Math.floor(turn), at = turn - round;
    // The light falls to the left of the window, and spreads on its way to the floor.
    const down = share(seed + round * 7.3) * .7 + at * .3, across = (share(seed + round * 3.1) - .5) * (14 + down * 16);
    return { x: x + across - down * 14 + Math.sin(at * Math.PI * 2 + piece) * 2, y: y - up - 14 + down * (up + 44), foot: y + 30, alpha: Math.sin(at * Math.PI) * (.3 + share(seed + 2) * .35) };
  }));
}
