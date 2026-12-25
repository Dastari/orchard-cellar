import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { bootstrapContentRegistry, footPermille, HUNTERS_STRIDE_PERCENT, runtimeSprintAbilityDefinition, tilesPerSecond, TILE_SIZE_FIXED, travelPace } from '../packages/sim/src/index.js';
import type { Stage, Traveller } from './travel-connected.js';

/** What the player's own screen does with the pace: how fast the figure goes in it, and how often the world sets it back. Needs the content of this checkout (scene `whole`). */
const registry = bootstrapContentRegistry(), pace = travelPace(registry), plain = runtimeSprintAbilityDefinition(registry)!.speedPermille;
/** Every picture for so long: the place in the world, the vigour and whether the world has set the figure back. */
const watch = (ms: number) => `new Promise(done => { const o = window.__orchardOverworld, begun = performance.now(), seen = [];
  const next = () => { const now = o.snapshot(), own = now.players.find(({ identity }) => identity.toHexString() === now.identityHex), net = o.netcodeMetrics();
    seen.push([performance.now() - begun, own.x, own.y, net.reconciliationErrorFixed, now.stats ? now.stats.vigourCenti : null, own.low === true]); if (performance.now() - begun < ${ms}) requestAnimationFrame(next); else done(seen); }; next(); })`;
type Seen = [ms: number, x: number, y: number, error: number, vigour: number | null, low: boolean][];

/** The way against the time, through all pictures: the world tells a place only twenty times a second, so two pictures alone would say little. */
function slope(seen: Seen): number {
  const middle = (at: 0 | 1) => seen.reduce((sum, one) => sum + one[at], 0) / seen.length, ms = middle(0), x = middle(1);
  return seen.reduce((sum, one) => sum + (one[0] - ms) * (one[1] - x), 0) / seen.reduce((sum, one) => sum + (one[0] - ms) ** 2, 0);
}

export const PACE_SCENES: Readonly<Record<string, (stage: Stage) => Promise<void>>> = {
  async pace(stage) {
    const who: Traveller = await stage.join(`Pace${Date.now().toString(36).slice(-4)}`), [tileX, tileY] = (process.env['PACE_AT'] ?? '373,395').split(',').map(Number) as [number, number], told: Record<string, unknown>[] = [];
    const go = async (name: string, permille: number, held: readonly string[]): Promise<void> => {
      for (let nth = 0; ; nth += 1) try { await who.to(tileX, tileY); break; } catch (error) { if (nth > 8 || !String(error).includes('stale')) throw error; }
      await who.settled(); await stage.sleep(500);
      for (const key of held) await who.page.keyboard.down(key); await stage.sleep(400); const seen: Seen = await who.page.evaluate(watch(2000)); for (const key of held) await who.page.keyboard.up(key);
      const [from, to] = [seen[0]!, seen.at(-1)!], speed = slope(seen) / TILE_SIZE_FIXED * 1000, back = seen.filter(([, , , error]) => error > 0);
      told.push({ name, 'tiles a second': Math.round(speed * 100) / 100, planned: Math.round(tilesPerSecond(permille) * 100) / 100, pictures: seen.length, 'set back': back.length, 'at most, parts': Math.round(Math.max(0, ...back.map(([, , , error]) => error))), vigour: [from[4], to[4]], low: to[5] });
      console.log(JSON.stringify(told.at(-1)));
    };
    const feet = (more: Partial<Parameters<typeof footPermille>[1]>) => footPermille(pace, { running: null, low: false, ...more }), run = { permille: plain, plain };
    await go('walk', feet({}), ['KeyD']); await go('run', feet({ running: run }), ['ShiftLeft', 'KeyD']);
    await who.key('KeyT'); await go('low walk', feet({ low: true }), ['KeyD']); await who.key('KeyT');
    await who.lever('spell', 'hunters_stride|', 3); await who.lever('spell', 'soft_step|', 3); const skillPermille = 3 * HUNTERS_STRIDE_PERCENT * 10;
    await go("walk with Hunter's Stride", feet({ skillPermille }), ['KeyD']); await go("run with Hunter's Stride", feet({ skillPermille, running: run }), ['ShiftLeft', 'KeyD']);
    await who.key('KeyT'); await go('low walk with both', feet({ skillPermille, low: true, softStep: 3 }), ['KeyD']);
    await writeFile(join(stage.out, 'pace.json'), JSON.stringify(told, null, 1));
  },
};
