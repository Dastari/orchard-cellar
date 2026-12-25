import { FIXED_UNITS_PER_PIXEL as U, TILE_SIZE_FIXED as T } from '@orchard/sim';
import { distance, type Point } from '@orchard/sim/pixel-magic';
import { inRing } from './spell-fields.js';
import type { SpellBehaviour } from './spell-kinds.js';
import { hitCenti, strikeEnemy } from './spell-targets.js';

/** The spirit stands where its cast is aimed: `aimX` and `aimY` go with it, `cells` counts its bites and `target` is
 * the enemy it goes for. It takes a step every fifth of a second; the client draws the way between. */
const STEP_TICKS = 4n, STEP = 13 * U, BITE = 1.4 * T, HEEL: Point = { x: -20 * U, y: 6 * U }, FETCH_TICKS = 60n;
export const servant: SpellBehaviour = {
  single: true,
  release: moment => ({ flightTicks: 10, stayTicks: moment.numbers.durationTicks, power: hitCenti(moment) }),
  tick(moment) {
    const { ctx, s, tick, cast, player, numbers, practise } = moment, since = tick - cast.impact;
    if (since < 0n || since % STEP_TICKS !== 0n) return;
    const at: Point = { x: cast.aimX, y: cast.aimY }, reach = numbers.radiusTiles * T;
    // It keeps to its enemy while that one stands near its master.
    const near = inRing(moment, player, reach), enemy = near.find(({ id }) => id === cast.target) ?? near[0];
    const side = player.facing === 'left' ? -1 : 1, heel = { x: player.x + HEEL.x * side, y: player.y + HEEL.y };
    const goal = enemy ? { x: enemy.x + (at.x < enemy.x ? -1 : 1) * 14 * U, y: enemy.y } : heel;
    const away = distance(at, goal);
    // Left far behind, by a door or a spell, it comes out beside its master again.
    const step = away > reach * 2 ? away : Math.min(away, STEP);
    const to = away === 0 ? at : { x: Math.round(at.x + (goal.x - at.x) / away * step), y: Math.round(at.y + (goal.y - at.y) / away * step) };
    let bites = cast.cells;
    if (enemy && since % BigInt(numbers.strikeEveryTicks) === 0n && distance(to, enemy) <= BITE && strikeEnemy(moment, enemy, cast.power, to) > 0) {
      bites += 1; practise([String(enemy.id)]);
    }
    if (!enemy && since % FETCH_TICKS === 0n) s.drawGoods(ctx, player, player, reach, 1, true);
    const target = enemy?.id ?? 0n;
    if (to.x === at.x && to.y === at.y && bites === cast.cells && target === cast.target) return;
    ctx.db.magic_cast.id.update({ ...cast, aimX: to.x, aimY: to.y, cells: bites, target, chunkX: player.chunkX, chunkY: player.chunkY });
  },
};
