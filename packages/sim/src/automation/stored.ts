import type { MachineCatalogue } from './catalogue.js';
import { WORKSHOP_SKILLS } from '../industry-skills.js';
import { fuelBurnTicks } from '../station-fire.js';
import { type Machine, type Stack, type Works, MADE_PART_TICKS, MADE_PARTS, STEP_TICKS, WORK_PER_TICK } from './model.js';
import { MACHINE_STATES, type MachineState } from './view.js';

/**
 * How a workshop is kept in its row. Version 2 leaves out everything that has its usual value, so that a full
 * workshop stays small. A row without a version is from before machines were content; `readWorks` takes it over with
 * all goods and work done, and the next write puts it in the new form.
 */
export const WORKS_VERSION = 2;

/** A machine that was just placed, or has nothing but its place. `long` for a belt with two feet. */
export function emptyMachine(place: Pick<Machine, 'id' | 'kind' | 'spaceId' | 'tileX' | 'tileY' | 'direction' | 'end' | 'drop' | 'by'>, long = false): Machine {
  const { id, kind, spaceId, tileX, tileY, direction, end, drop, by } = place;
  return {
    id, kind, spaceId, tileX, tileY, direction, enabled: true, input: [], output: [], fuel: [], burning: null,
    recipe: null, progress: 0, making: null, cursor: 0, power: 0, state: 'idle', made: null,
    ...(end ? { end: [end[0], end[1]] as const } : {}),
    ...(drop ? { drop } : {}),
    ...(long ? { places: [] } : {}),
    ...(by ? { by } : {}),
  };
}

export function writeWorks(works: Works): string {
  const oldest = Math.floor(works.tick / MADE_PART_TICKS) - MADE_PARTS;
  return JSON.stringify({
    v: WORKS_VERSION, owner: works.owner, revision: works.revision, tick: works.tick,
    ...(works.skills && Object.keys(works.skills).length ? { skills: works.skills } : {}),
    machines: works.machines.map((m) => ({
      id: m.id, kind: m.kind, spaceId: m.spaceId, tileX: m.tileX, tileY: m.tileY, direction: m.direction,
      ...(m.end ? { end: m.end } : {}),
      ...(m.drop ? { drop: m.drop } : {}),
      ...(m.enabled ? {} : { enabled: false }),
      ...(m.input.length ? { input: m.input } : {}),
      ...(m.output.length ? { output: m.output } : {}),
      ...(m.fuel.length ? { fuel: m.fuel } : {}),
      ...(m.burning ? { burning: m.burning } : {}),
      ...(m.recipe === null ? {} : { recipe: m.recipe }),
      ...(m.progress ? { progress: m.progress } : {}),
      ...(m.places ? { places: m.places } : {}),
      ...(m.making === null ? {} : { making: m.making }),
      ...(m.cursor ? { cursor: m.cursor } : {}),
      ...(m.power ? { power: m.power } : {}),
      ...(m.state === 'idle' ? {} : { state: m.state }),
      ...(m.made && m.made.part > oldest ? { made: m.made } : {}),
      ...(m.by ? { by: m.by } : {}),
      ...(m.steam ? { steam: m.steam } : {}),
      ...(m.pick?.length ? { pick: m.pick } : {}),
      ...(m.liquid ? { liquid: m.liquid } : {}),
      ...(m.boostUntil && m.boostUntil > works.tick ? { boostUntil: m.boostUntil } : {}),
    })),
  });
}

type Raw = Record<string, unknown>;
const whole = (value: unknown) => (Number.isSafeInteger(value) && (value as number) > 0 ? value as number : 0);
const text = (value: unknown) => (typeof value === 'string' ? value : null);
/** Goods that make no sense fail the whole row, which then stays as it is; dropping them would lose what a player owns. */
function stacks(value: unknown): Stack[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.some((s: Raw) => typeof s?.kind !== 'string' || whole(s.count) === 0)) throw new Error('workshop_goods');
  return value.map((s: Stack) => ({ ...s }));
}

/** Every piece on a long belt has a place, and none lies before the one in front of it. */
function places(value: unknown, { input }: Machine): number[] {
  if (!Array.isArray(value) || value.length !== input.length || input.some(({ count }) => count !== 1)
    || value.some((place, i) => !Number.isSafeInteger(place) || place < 0 || place > (i ? value[i - 1] : Infinity))) throw new Error('workshop_places');
  return [...value];
}
function ranks(value: Raw): NonNullable<Works['skills']> {
  return Object.fromEntries(Object.entries(value).map(([by, held]) => [by, Object.fromEntries(WORKSHOP_SKILLS.flatMap((skill) => {
    const rank = whole((held as Raw)?.[skill]);
    return rank ? [[skill, rank]] : [];
  }))]));
}
/** Reads a workshop row of any age. `tick` is when a row from before version 2 was last worked out. */
export function readWorks(json: string, catalogue: MachineCatalogue, tick: number): Works {
  const source = JSON.parse(json) as { v?: number; owner: string; revision: number; tick?: number; machines: Raw[]; skills?: Raw };
  if (source.v !== undefined && source.v !== WORKS_VERSION) throw new Error(`workshop_version_${source.v}`);
  const old = source.v === undefined;
  return {
    owner: source.owner, revision: source.revision, tick: old ? tick : whole(source.tick),
    ...(old || !source.skills ? {} : { skills: ranks(source.skills) }),
    machines: source.machines.map((raw): Machine => {
      const m: Machine = {
        ...emptyMachine({ ...raw as unknown as Machine, by: whole(raw.by) }),
        enabled: raw.enabled !== false, input: stacks(raw.input), output: stacks(raw.output),
        progress: whole(raw.progress), cursor: whole(raw.cursor),
      };
      if (old) return takeOver(m, raw, catalogue);
      const burning = raw.burning as Machine['burning'] | undefined;
      const made = raw.made as Machine['made'] | undefined;
      return {
        ...m, fuel: stacks(raw.fuel), burning: burning ?? null, recipe: text(raw.recipe), making: text(raw.making),
        power: typeof raw.power === 'number' ? raw.power : 0,
        state: MACHINE_STATES.includes(raw.state as MachineState) ? raw.state as MachineState : 'idle',
        made: made ?? null,
        ...(raw.places === undefined ? {} : { places: places(raw.places, m) }),
        ...(whole(raw.steam) ? { steam: whole(raw.steam) } : {}),
        ...(Array.isArray(raw.pick) ? { pick: raw.pick.filter((told): told is string => typeof told === 'string') } : {}),
        ...(text(raw.liquid) ? { liquid: text(raw.liquid)! } : {}),
        ...(whole(raw.boostUntil) ? { boostUntil: whole(raw.boostUntil) } : {}),
      };
    }),
  };
}

/** Old rows counted work in steps or strokes, kept coal with the inputs, and steam as steps the lit coal still gives. */
function takeOver(m: Machine, raw: Raw, catalogue: MachineCatalogue): Machine {
  const spec = catalogue.machines.get(m.kind);
  if (!spec) return m;
  const { engine } = spec;
  if (engine.type === 'process') m.progress *= engine.strokeTicks ? engine.strokeTicks * WORK_PER_TICK : STEP_TICKS * engine.speedPermille;
  else if (engine.type === 'belt') m.progress *= STEP_TICKS * WORK_PER_TICK;
  else m.progress = 0;
  if (engine.type === 'boiler') {
    m.fuel = m.input;
    m.input = [];
    const kind = spec.burns[0]!;
    const left = whole(raw.steam) * STEP_TICKS * spec.burnPermille;
    if (left > 0) m.burning = { kind, left: Math.min(left, fuelBurnTicks(kind) * WORK_PER_TICK) };
  }
  if (!m.enabled) m.state = 'off';
  return m;
}
