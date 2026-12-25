import { describe, expect, it } from 'vitest';
import { abilityAreas, commitAbility, shapeHolds } from './combat-ability.js';
import type { CombatAbilityDefinition } from './content/combat-ability-definition.js';
import { bootstrapContentRegistry } from './content/bootstrap-registry.js';
import { TILE_SIZE_FIXED as T } from './state.js';

/** Somebody who walks, never rolls and never blocks: 1 px in each of 60 steps a second. The warning is up for a quarter of a second before they move. */
const STEP = 4, TILES_PER_STEP = 3 / 16 * STEP, SEES = 5, CELL = 0.25, HALF = 72, SIDE = HALF * 2 + 1;
const around: number[] = []; for (let y = -3; y <= 3; y++) for (let x = -3; x <= 3; x++) if (Math.hypot(x, y) * CELL <= TILES_PER_STEP + 1e-9) around.push(y * SIDE + x);

/** The places from which one can still walk away unhurt when the warning is seen, as a share of the places it will strike. */
function awayOnFoot(ability: CombatAbilityDefinition, distance: number, sequence: bigint): { readonly target: boolean; readonly share: number } {
  const to = { x: Math.round(distance * T), y: 0 }, cast = commitAbility(ability, sequence, 0n, { x: 0, y: 0 }, to), areas = abilityAreas(ability, cast), end = Math.max(...areas.map(area => area.until));
  const middle = Math.round(distance / CELL / 2), place = (at: number) => ({ x: ((at % SIDE) - HALF + middle) * CELL * T, y: (Math.floor(at / SIDE) - HALF) * CELL * T });
  const struck = areas.map(area => { const cells = new Uint8Array(SIDE * SIDE); for (let at = 0; at < cells.length; at++) if (shapeHolds(area.shape, place(at))) cells[at] = 1; return cells; });
  let safe = new Uint8Array(SIDE * SIDE).fill(1);
  // Backwards from the end: a place is safe now when nothing strikes it and a safe one is within a step.
  for (let tick = end; tick >= SEES; tick -= STEP) { const now = new Uint8Array(safe.length);
    for (let y = 3; y < SIDE - 3; y++) for (let x = 3; x < SIDE - 3; x++) { const at = y * SIDE + x; if (areas.some((area, i) => area.from < tick + STEP && area.until > tick && struck[i]![at] === 1)) continue; for (const by of around) if (safe[at + by] === 1) { now[at] = 1; break; } }
    safe = now; }
  let all = 0, out = 0; for (let at = 0; at < safe.length; at++) if (struck.some(cells => cells[at] === 1)) { all++; out += safe[at]!; }
  return { target: safe[HALF * SIDE + HALF - middle + Math.round(distance / CELL)] === 1, share: all === 0 ? 1 : out / all };
}

const registry = bootstrapContentRegistry();
const GREAT = ['river_giant', 'parasol_queen', 'storm_bird', 'rime_stag', 'crystal_wyrm', 'walking_ruin'];
describe('a great foe is fair to somebody alone', () => {
  it('shows its one idea to somebody who stays at its feet with a sword as well', () => {
    for (const id of ['giant_wave', 'queen_sink', 'bird_dive', 'stag_charge', 'wyrm_dive', 'ruin_fall']) expect(registry.combatAbilities.get(`combat_ability:${id}`)!.use?.minTiles ?? 0, id).toBeLessThanOrEqual(1.5);
  });
  for (const kind of GREAT) it(`${kind}: whoever sees the warning can walk out of it`, () => {
    const enemy = registry.enemies.get(`enemy:${kind}`)!, told: string[] = [];
    for (const id of new Set(enemy.phases!.flatMap(phase => phase.abilities))) { const ability = registry.combatAbilities.get(id)!; if (ability.hit === undefined) continue;
      for (const distance of [ability.use?.minTiles ?? 1.5, Math.min(ability.reachTiles, ability.use?.maxTiles ?? 99) * 0.75]) { const { target, share } = awayOnFoot(ability, distance, 3n); if (share < 0.9) told.push(`${id.slice(15)} at ${distance} strikes one in ten places too soon: HIT`); told.push(`${id.slice(15)} at ${distance}: ${target ? 'away' : 'HIT'}, ${Math.round(share * 100)} % of the ground`); } }
    expect(told.filter(line => line.includes('HIT')), told.join('\n')).toEqual([]);
  });
});
