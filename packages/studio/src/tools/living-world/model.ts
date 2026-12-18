import type { ContentRegistry } from '@orchard/sim';
import { hearthInteriorCollision } from '@orchard/sim/hearth-interiors';
import {
  innFixture,
  overnightRoute,
  validateTownPackage,
  walkInterior,
  type ProductionTown,
  type TownPackage,
  type TownPlan,
} from '@orchard/sim/living/towns';
import { supplyGraph } from '@orchard/sim/living/supply';
import { applyDelivery, createDeliveryLedger } from '../../../../sim/src/living/ledger.js';
import { rehearseShifts, type WorkplaceShift } from '../../../../sim/src/living/shifts.js';

export const templates = {
  residents: { runtimeId: '', household: '', room: '', walletBronze: 0 },
  rooms: { id: '', site: '', bed: '' },
  sites: { id: '', spaceId: 0, tileX: 0, tileY: 0 },
  services: { id: '', site: '', action: 'cook', start: 0, end: 1 },
  businesses: { id: '', budgetBronze: 0 },
  shifts: {
    id: '',
    role: 'attendant',
    business: '',
    relief: [] as string[],
    resident: '',
    service: '',
    start: 0,
    end: 1,
    payBronze: 0,
  },
  production: {
    id: '',
    station: '',
    input: '',
    inputCount: 1,
    output: '',
    outputCount: 1,
  },
  freight: {
    id: '',
    source: '',
    destination: '',
    item: '',
    quantity: 1,
    wage: 1,
  },
  links: { id: '', job: '', dialogue: '' },
  routes: { id: '', from: '', to: '', enterPortal: '', exitPortal: '' },
};
export type Section = keyof typeof templates;
export const sections = Object.keys(templates) as Section[];
export type DraftTown = ProductionTown & {
  links: (typeof templates.links)[];
  production: (typeof templates.production)[];
  freight: (typeof templates.freight)[];
};
export type Draft = Omit<TownPackage, 'towns'> & {
  towns: DraftTown[];
  expectedRevision?: number | null;
};
export const limit = 128000;

export function example(registry: ContentRegistry): Draft {
  const plan = innFixture(registry);
  return decode(
    JSON.stringify({
      ...plan,
      towns: plan.towns.map((t) => ({
        ...t,
        links: [],
        production:
          t.id === 'willowharbour'
            ? [
                {
                  id: 'supper',
                  station: 'kitchen',
                  input: 'item:raw_fish',
                  inputCount: 1,
                  output: 'item:cooked_fish',
                  outputCount: 1,
                },
              ]
            : [],
        freight:
          t.id === 'willowharbour'
            ? [
                {
                  id: 'fish',
                  source: 'landing',
                  destination: 'kitchen',
                  item: 'item:raw_fish',
                  quantity: 3,
                  wage: 30,
                },
              ]
            : [],
      })),
    }),
  );
}

function record(value: unknown, keys: string[]): asserts value is Record<string, unknown> {
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    keys.some((k) => !Object.hasOwn(value, k))
  )
    throw Error('Expected fields ' + keys.join(', '));
}
function list(value: unknown): unknown[] {
  if (!Array.isArray(value) || value.length > 128) throw Error('Expected a list of up to 128 entries');
  return value;
}
// Structural checks also apply to incomplete local drafts. Semantic checks run separately.
export function decode(raw: string): Draft {
  if (raw.length > limit) throw Error('Draft too large');
  const plan: unknown = JSON.parse(raw);
  record(plan, ['version', 'contentHash']);
  const legacy = plan.version === 1;
  if (legacy && !Object.hasOwn(plan, 'towns') && Object.hasOwn(plan, 'town')) {
    plan.towns = [plan.town];
    delete plan.town;
  }
  const towns = list(plan.towns);
  if ((!legacy && plan.version !== 2) || typeof plan.contentHash !== 'string' || !towns.length)
    throw Error('Expected version 1 or 2 and at least one town');
  if (
    plan.expectedRevision != null &&
    (towns.length !== 1 ||
      typeof plan.expectedRevision !== 'number' ||
      !Number.isSafeInteger(plan.expectedRevision) ||
      plan.expectedRevision < 0)
  )
    throw Error('Expected one town with a valid base revision');
  for (const town of towns) {
    record(town, ['shifts']);
    for (const field of ['links', 'production', 'freight']) if (!Object.hasOwn(town, field)) town[field] = [];
    if (legacy) {
      const shifts = list(town.shifts);
      if (!Object.hasOwn(town, 'businesses'))
        town.businesses = [{ id: 'house', budgetBronze: town.budgetBronze }];
      town.shifts = shifts.map((shift, i) => {
        record(shift, ['resident', 'service']);
        return {
          id: 'shift-' + (i + 1),
          business: 'house',
          role: 'attendant',
          relief: [],
          ...shift,
        };
      });
    }
    record(town, ['id', 'budgetBronze', 'households', ...sections]);
    if (
      typeof town.id !== 'string' ||
      !Number.isSafeInteger(town.budgetBronze) ||
      list(town.households).some((h) => typeof h !== 'string')
    )
      throw Error('Invalid town fields');
    for (const key of sections)
      for (const row of list(town[key])) {
        record(row, Object.keys(templates[key]));
        for (const [field, sample] of Object.entries(templates[key])) {
          const value = row[field];
          if (Array.isArray(sample)) {
            if (list(value).some((id) => typeof id !== 'string' || id.length > 256))
              throw Error('Invalid relief');
            continue;
          }
          if (
            typeof sample === 'number'
              ? !Number.isSafeInteger(value)
              : typeof value !== 'string' || value.length > 256
          )
            throw Error('Invalid ' + key + '.' + field);
        }
      }
  }
  plan.version = 2;
  return plan as unknown as Draft;
}

function requireId(ids: string[], id: string, field: string) {
  if (!ids.includes(id)) throw Error('Missing ' + field + ' ID “' + id + '”');
}

export function validate(registry: ContentRegistry, draft: Draft) {
  for (const t of draft.towns) {
    const sites = t.sites.map((s) => s.id);
    for (const section of sections) {
      const ids = new Set<string>();
      for (const [i, row] of t[section].entries()) {
        for (const [key, value] of Object.entries(row)) {
          if (!Object.hasOwn(templates[section], key) || (section === 'shifts' && key === 'resident'))
            continue;
          if (typeof value === 'string' && !value.trim())
            throw Error(t.id + ' ' + section + ' ' + (i + 1) + ' missing ' + key);
        }
        if ('id' in row && section !== 'shifts' && section !== 'residents') {
          if (ids.has(row.id)) throw Error(t.id + ' duplicate ' + section + ' ID ' + row.id);
          ids.add(row.id);
        }
      }
    }
    for (const p of t.residents) {
      requireId(t.households, p.household, t.id + ' household');
      requireId(
        t.rooms.map((r) => r.id),
        p.room,
        t.id + ' room',
      );
    }
    for (const s of [...t.services, ...t.rooms]) requireId(sites, s.site, t.id + ' site');
    for (const r of t.routes)
      for (const id of [r.from, r.to]) requireId(sites, id, t.id + ' portal endpoint');
    for (const [i, s] of t.shifts.entries()) {
      if (s.resident)
        requireId(
          t.residents.map((p) => p.runtimeId),
          s.resident,
          t.id + ' worker',
        );
      const service = t.services.find((a) => a.id === s.service);
      if (!service) throw Error(t.id + ' missing service ' + s.service);
      if (s.start < service.start || s.end > service.end || s.end <= s.start)
        throw Error(t.id + ' shift outside service hours ' + s.service);
      for (const prior of t.shifts.slice(0, i)) {
        if (prior.start >= s.end || prior.end <= s.start) continue;
        if (s.resident && prior.resident === s.resident) throw Error(t.id + ' worker conflict ' + s.resident);
        if (t.services.find((a) => a.id === prior.service)?.site === service.site)
          throw Error(t.id + ' station conflict ' + service.site);
      }
    }
    for (const link of t.links) {
      requireId(
        t.freight.map((r) => r.id),
        link.job,
        t.id + ' freight job',
      );
      const dialogue = registry.dialogues.get(link.dialogue);
      if (!dialogue || dialogue.retired) throw Error(t.id + ' missing dialogue ' + link.dialogue);
    }
    for (const p of t.production) {
      requireId(sites, p.station, t.id + ' station');
      if (!t.services.some((s) => s.site === p.station)) throw Error('No service at ' + p.station);
      if (p.inputCount < 1 || p.outputCount < 1) throw Error('Invalid production count ' + p.id);
    }
    for (const r of t.freight) {
      for (const site of [r.source, r.destination]) requireId(sites, site, t.id + ' freight endpoint');
      if (r.source === r.destination || r.quantity < 1 || r.wage < 1)
        throw Error('Invalid freight terms ' + r.id);
    }
    for (const item of [
      ...t.production.flatMap((p) => [p.input, p.output]),
      ...t.freight.map((r) => r.item),
    ]) {
      const definition = registry.items.get(item);
      if (!definition || definition.retired) throw Error(t.id + ' missing item ID ' + item);
    }
    if (
      t.shifts.reduce((n, s) => n - s.payBronze, t.budgetBronze) < t.freight.reduce((n, r) => n + r.wage, 0)
    )
      throw Error(t.id + ' unfunded wages');
  }
  validateTownPackage(registry, draft);
}

export function rehearse(
  registry: ContentRegistry,
  draft: Draft,
  index: number,
  fraction = 1,
  requireMethods = false,
) {
  validate(registry, draft);
  const t = draft.towns[index]!;
  const notes: string[] = [];
  const plan: TownPlan = {
    ...draft,
    version: 1,
    towns: draft.towns.map((town) => ({
      ...town,
      shifts: town.shifts.filter((s) => s.resident),
    })),
  };
  const homes = new Map(
    t.residents.map((p) => {
      const route = overnightRoute(registry, plan, t.id, p.runtimeId);
      notes.push(p.runtimeId + ' → ' + route.bed + ' · ' + (route.inbound.length - 1) + ' steps to bed');
      return [p.runtimeId, route.inbound.at(-1)!];
    }),
  );
  const roster: WorkplaceShift[] = t.shifts.flatMap((job): WorkplaceShift[] => {
    const resident = job.resident || job.relief[0];
    if (!resident) return [];
    const s = { ...job, resident };
    const station = t.sites.find((site) => site.id === t.services.find((a) => a.id === s.service)!.site)!;
    const room = t.rooms.find((r) => r.id === t.residents.find((p) => p.runtimeId === s.resident)!.room)!;
    const map = hearthInteriorCollision(registry, station.spaceId);
    if (!station.spaceId) {
      notes.push(s.id + ' · exterior commute not simulated');
      return [];
    }
    if (!map || station.spaceId !== t.sites.find((site) => site.id === room.site)!.spaceId)
      throw Error('Commute preview requires a station inside the home interior');
    const path = walkInterior(map, homes.get(s.resident)!, station).map((tile) => ({
      ...tile,
      spaceId: station.spaceId,
    }));
    return [
      {
        town: t.id,
        id: s.id,
        station,
        start: s.start,
        end: s.end,
        worker: {
          runtimeId: s.resident,
          depart: s.start - path.length + 1,
          path,
        },
      },
    ];
  });
  const until = Math.floor(
    fraction *
      Math.max(0, ...t.services.map((s) => s.end), ...roster.map((s) => s.end + s.worker!.path.length - 1)),
  );
  const result = rehearseShifts(roster, [], until);
  if (fraction !== 1) notes.unshift('Through tick ' + until);
  const warnings = new Set<string>();
  const occupied = new Map<string, string>();
  for (const e of result.transitions) {
    if (!e.position || !e.runtimeId) continue;
    const { spaceId, tileX, tileY } = e.position;
    const key = spaceId + ' / ' + tileX + ',' + tileY + ' at tick ' + e.tick;
    const stationary = result.coverage.find((c) => {
      const site = t.sites.find((s) => s.id === c.station);
      return (
        c.runtimeId !== e.runtimeId &&
        c.start <= e.tick &&
        c.end > e.tick &&
        site?.spaceId === spaceId &&
        site.tileX === tileX &&
        site.tileY === tileY
      );
    });
    const prior = stationary?.runtimeId ?? occupied.get(key);
    if (prior && prior !== e.runtimeId)
      warnings.add('Congestion · ' + prior + ' + ' + e.runtimeId + ' · ' + key);
    occupied.set(key, e.runtimeId);
    if (e.kind !== 'waypoint')
      notes.push(e.tick + ' · ' + e.runtimeId + ' ' + e.kind + ' · ' + tileX + ',' + tileY);
  }
  notes.push(...warnings);
  notes.push(result.coverage.length + ' coverage intervals for ' + roster.length + ' shifts');
  for (const c of result.coverage)
    notes.push(c.runtimeId + ' at ' + c.station + ' · ' + c.start + '–' + c.end);
  const graph = supplyGraph(registry);
  for (const p of t.production) {
    const method = graph.methods.find(
      (m) =>
        m.inputs.length === 1 &&
        m.outputs.length === 1 &&
        m.inputs[0]!.item === p.input &&
        m.inputs[0]!.count === p.inputCount &&
        m.outputs[0]!.item === p.output &&
        m.outputs[0]!.count === p.outputCount,
    );
    if (!method && requireMethods) throw Error('Unsupported production method for ' + p.id);
    notes.push(p.id + ' · ' + (method?.id ?? 'No matching single-batch method'));
  }
  for (const r of t.freight) {
    const bins = [r.source, r.destination].map((id, i) => ({
      id,
      item: r.item,
      units: i ? 0 : r.quantity,
      capacity: r.quantity,
      blocked: false,
    }));
    const ledger = createDeliveryLedger(t.id, bins, [{ id: 'town', bronze: t.budgetBronze, carryLimit: 0 }]);
    const offer = applyDelivery(ledger, 0, {
      town: t.id,
      request: r.id,
      job: r.id,
      kind: 'offer',
      payer: 'town',
      source: r.source,
      destination: r.destination,
      wage: r.wage,
      quantity: r.quantity,
    });
    notes.push(
      r.id +
        ' · ' +
        offer.state.jobs[0]!.phase +
        ' ' +
        r.quantity +
        ' × ' +
        r.item +
        ' → ' +
        r.destination +
        ' (assumes stocked source and free capacity)',
    );
  }
  return notes;
}

export function timeline(town: DraftTown, service: DraftTown['services'][number]) {
  let cursor = service.start;
  const spans: { start: number; end: number; worker: string | null }[] = [];
  for (const shift of town.shifts.filter((s) => s.service === service.id).sort((a, b) => a.start - b.start)) {
    if (cursor < shift.start) spans.push({ start: cursor, end: shift.start, worker: null });
    spans.push({
      start: shift.start,
      end: shift.end,
      worker: shift.resident || shift.relief[0] || null,
    });
    cursor = Math.max(cursor, shift.end);
  }
  if (cursor < service.end) spans.push({ start: cursor, end: service.end, worker: null });
  return spans;
}
