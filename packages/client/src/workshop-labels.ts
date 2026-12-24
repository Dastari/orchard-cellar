import type { IndustrySkillEffects } from '@orchard/sim';
import { nearestInReach, tilesAway } from './content/station-labels.js';
import { type LandHeights, MADE_PART_TICKS, feet, footprint, key, machineView, type Machine, type MachineCatalogue, type Tile, type Works } from '@orchard/sim/automation';

/** Workshop Eye and Flow Reader: one short line over the machine under the pointer, or over the nearest one. */

const TICKS_PER_SECOND = 20;
const number = (value: number) => String(Math.round(value * 10) / 10);

/** Where the machine is nearest, for one that stands in two places. */
function nearestFoot(machine: Machine, from: { readonly x: number; readonly y: number }): Machine {
  return feet(machine).reduce((best, foot) => (tilesAway(foot, from) < tilesAway(best, from) ? foot : best));
}

/** What the line says, or null when the skills of the reader do not cover this machine. */
export function machineLabel(works: Works, machine: Machine, catalogue: MachineCatalogue, skills: Pick<IndustrySkillEffects, 'eye' | 'flow'>, now: number): string | null {
  const spec = catalogue.machines.get(machine.kind);
  const view = spec && machineView(works, machine.id, catalogue, now);
  if (!spec || !view) return null;
  if (spec.engine.type === 'belt') return skills.flow ? `${view.name} · ${number(view.production.perMinute)} a minute` : null;
  const power = skills.flow && view.power !== null && view.power.gives > 0
    ? ` · Power ${number(view.power.others + view.power.need)} of ${number(view.power.gives)}` : '';
  if (!skills.eye || spec.engine.type !== 'process') return power === '' ? null : view.name + power;
  const queue = view.recipe === null || view.inputs.length === 0 ? 0
    : Math.min(...view.inputs.filter(({ perUnit }) => perUnit > 0).map(({ stock, perUnit }) => Math.floor(stock / perUnit)));
  const speed = view.production.perMinute > 0 ? `${number(view.production.perMinute)} a minute` : `${number(view.production.lastMinute)} last minute`;
  return `${view.name} · ${speed} · ${Number.isFinite(queue) ? queue : 0} waiting${idle(view.state, view.production.parts)}${power}`;
}

/** How long nothing was finished, as far as the last minute tells. */
function idle(state: string, parts: readonly number[]): string {
  if (state === 'working' || state === 'low_power') return '';
  const last = parts.findIndex((count) => count > 0);
  return last < 0 ? ' · Idle for over a minute' : ` · Idle for ${Math.max(1, last) * MADE_PART_TICKS / TICKS_PER_SECOND} seconds`;
}

export function labelledMachine(works: Works, catalogue: MachineCatalogue, pointed: Tile | null, player: { readonly tileX: number; readonly tileY: number }): Machine | undefined {
  const at = pointed && key(pointed);
  const under = at === null ? undefined : works.machines.find((m) => footprint(m, catalogue).some((tile) => key(tile) === at));
  if (under) return under;
  const from = { x: player.tileX, y: player.tileY };
  return nearestInReach(works.machines, (machine) => {
    // Belts are everywhere. Without a pointer only the machines between them speak, unless a belt is right here.
    const belt = catalogue.machines.get(machine.kind)?.engine.type === 'belt' ? 1.5 : 0;
    return tilesAway(nearestFoot(machine, from), from) + belt;
  }) ?? undefined;
}

/** Keeps the last line, because the workshop changes ten times a second and the screen sixty. */
export class WorkshopLabels {
  private last: { works: Works; id: number; second: number; eye: boolean; flow: boolean; text: string | null } | undefined;
  read(works: Works, catalogue: MachineCatalogue, skills: Pick<IndustrySkillEffects, 'eye' | 'flow'>,
    pointed: Tile | null, player: { readonly tileX: number; readonly tileY: number }, now: number, heights?: LandHeights | null) {
    if (!skills.eye && !skills.flow) return null;
    const machine = labelledMachine(works, catalogue, pointed, player);
    if (!machine) return null;
    const second = Math.floor(now / TICKS_PER_SECOND);
    const { last } = this;
    if (last?.works !== works || last.id !== machine.id || last.second !== second || last.eye !== skills.eye || last.flow !== skills.flow) {
      this.last = { works, id: machine.id, second, eye: skills.eye, flow: skills.flow,
        text: machineLabel(works, machine, catalogue, skills, Math.max(now, works.tick)) };
    }
    const { text } = this.last!;
    if (text === null) return null;
    const from = { x: player.tileX, y: player.tileY }, under = pointed !== null && footprint(machine, catalogue).some((tile) => key(tile) === key(pointed));
    const foot = nearestFoot(machine, under ? { x: pointed.tileX + 0.5, y: pointed.tileY + 0.5 } : from);
    return { away: tilesAway(foot, from), pointed: under, x: foot.tileX * 16 + 8, y: (foot.tileY - (heights?.level(foot) ?? 0)) * 16 - 4, name: text };
  }
}
