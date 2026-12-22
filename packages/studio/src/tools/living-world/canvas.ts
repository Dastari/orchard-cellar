import { bootstrapContentRegistry, buildContentRegistry, type ContentRegistry } from '@orchard/sim';
import { runtimeHearthInteriorForSpace } from '@orchard/sim/hearth-interiors';
import { CanvasTextEditor, measurePixelText, uiFixed, ui, type UiElement } from '@orchard/ui/studio';
import type { StudioCanvasToolContext, StudioCanvasToolSurface } from '../../shell/canvas-tool.js';
import {
  studioLiveContentSnapshot,
  studioLiveContentStatusSurface,
} from '../../shell/live-content-readiness.js';
import { staffedTownCandidate } from '@orchard/sim/living/towns';
import { applyTownAction, townActions, townStatus, type TownAction, type TownStatus } from './activation.js';
import { readTownRevision, reviewTown } from './publication.js';
import {
  timeline,
  decode,
  example,
  limit,
  rehearse,
  sections,
  templates,
  validate,
  type Section,
} from './model.js';

const labels: Record<Section, string> = {
  residents: 'Residents',
  rooms: 'Rooms',
  sites: 'Workplaces',
  services: 'Services',
  shifts: 'Shifts',
  businesses: 'Businesses',
  production: 'Production',
  freight: 'Transport',
  routes: 'Routes',
  links: 'Dialogue',
};
const message = (error: unknown) => (error instanceof Error ? error.message : String(error));
const text = (value: string) => ui.text(value, { wrap: true, layout: { width: 'grow', shrink: 0 } });
// Wrap at each caption's natural width, including the kit button padding.
const row = (...children: UiElement[]) =>
  ui.flex({ direction: 'row', wrap: true, width: 'grow', gap: 4, shrink: 0 },
    children.map(child => child.setStyle({ basis: uiFixed(measurePixelText(child.label) + 16), shrink: 1 })));
const panel = (children: UiElement[]) =>
  ui.scrollArea({ width: 'grow', height: 'grow', padding: 8, gap: 6 }, children);

function open(registry: ContentRegistry, key: string) {
  let draft = example(registry),
    saved: string | null = null,
    status = 'Example • local only';
  try {
    const raw = localStorage.getItem(key);
    if (raw !== null) {
      draft = decode(raw);
      saved = raw;
      status = 'Recovered local draft';
    }
  } catch (error) {
    status = 'Recovery unavailable · ' + message(error);
  }
  return {
    registry,
    draft,
    saved,
    status,
    town: 0,
    section: 'residents' as Section,
    index: 0,
    fields: new Map<string, CanvasTextEditor>(),
    transfer: new CanvasTextEditor({ multiline: true, maxLength: limit }),
    notes: [] as string[],
    undo: '',
    busy: false,
    schedule: null as TownStatus | null,
    confirm: null as TownAction | null,
    shared: null as ReturnType<typeof readTownRevision> | null,
    review: null as ReturnType<typeof reviewTown> | null,
    staged: new CanvasTextEditor({ multiline: true, maxLength: limit + 256 }),
  };
}

export function buildLivingWorld(context: StudioCanvasToolContext): StudioCanvasToolSurface {
  const { controller, invalidate, route } = context;
  const adapter = controller.liveAdapter();
  const content = studioLiveContentSnapshot(adapter);
  if (content.mode === 'loading' || content.mode === 'unavailable')
    return studioLiveContentStatusSurface(content);
  const view = adapter?.view();
  const key = JSON.stringify([
    'living-world-v1',
    controller.session.snapshot().environment,
    view?.identity ?? 'anonymous',
    content.contentKey,
  ]);
  const locked = route.access !== 'write';
  let state: ReturnType<typeof open>;
  try {
    state = controller.toolState(key + route.access, () =>
      open(view ? buildContentRegistry(view.contentDefinitions!).registry : bootstrapContentRegistry(), key),
    );
  } catch (error) {
    return {
      kit: { workspace: text('Living World unavailable · ' + message(error)) },
    };
  }
  const { draft, registry, section } = state;
  const town = draft.towns[state.town]!;
  const rows = town[section];
  const current = rows[state.index];
  function select(index = 0) {
    state.confirm = null;
    state.fields.clear();
    state.index = index;
    state.notes = [];
    state.review = null;
    state.staged.setValue('');
    invalidate();
  }
  function save() {
    state.notes = [];
    state.review = null;
    state.staged.setValue('');
    try {
      const raw = JSON.stringify(state.draft);
      decode(raw);
      if (localStorage.getItem(key) !== state.saved)
        throw Error('Local copy changed or damaged. Export before reloading.');
      localStorage.setItem(key, raw);
      state.saved = raw;
      state.status = 'Saved locally';
    } catch (error) {
      state.status = 'In memory only · ' + message(error);
    }
    invalidate();
  }
  function button(id: string, label: string, action: () => void, disabled = false, active = false) {
    return ui.button({
      id: 'lw-' + id,
      label,
      tone: active ? 'success' : 'primary',
      disabled,
      layout: { width: 'grow', shrink: 0 },
      onPress: () => {
        if (disabled) return;
        try {
          action();
        } catch (error) {
          state.notes = [message(error)];
        }
        invalidate();
      },
    });
  }
  function replace(raw: string) {
    const next = decode(raw);
    validate(registry, next);
    state.undo = JSON.stringify(draft);
    state.draft = next;
    state.town = 0;
    select();
    save();
  }
  // Keep authored IDs as values. The same person can appear in several
  // selectors, including relief, so disambiguate duplicate display names.
  const names = new Map<string, string>();
  const used = new Set<string>();
  const duplicate = new Set<string>();
  for (const npc of registry.npcs.values()) {
    if (npc.mount || npc.retired) continue;
    if (used.has(npc.displayName)) duplicate.add(npc.displayName);
    used.add(npc.displayName);
    names.set(npc.runtimeId, npc.displayName);
  }
  const residentName = (id: string) => {
    const name = names.get(id);
    return name && duplicate.has(name) ? name + ' (' + id + ')' : name || id || 'New resident';
  };
  const sites = town.sites.map((s) => s.id);
  const choices: Record<string, string[]> = {
    job: town.freight.map((r) => r.id),
    dialogue: [...registry.dialogues.values()].filter((d) => !d.retired).map((d) => d.id),
    site: sites,
    station: sites,
    from: sites,
    to: sites,
    source: sites,
    destination: sites,
    room: town.rooms.map((r) => r.id),
    business: town.businesses.map((b) => b.id),
    resident: ['', ...town.residents.map((p) => p.runtimeId)],
    service: town.services.map((s) => s.id),
    action: ['cook', 'serve', 'carry'],
    runtimeId: [...names.keys()],
  };
  const items = [...registry.items.values()].filter((i) => !i.retired).map((i) => i.id);
  choices.input = choices.output = choices.item = items;
  const room = town.rooms[state.index];
  const site = town.sites.find((s) => s.id === room?.site);
  if (section === 'rooms' && site)
    choices.bed =
      runtimeHearthInteriorForSpace(registry, site.spaceId)
        ?.furniture.filter((f) => f.kind.endsWith('_bed'))
        .map((f) => f.id) ?? [];
  function field(target: Record<string, string | number | string[]>, name: string, label: string) {
    const value = target[name]!;
    const id =
      'lw-field-' +
      (section === 'businesses' && name === 'budgetBronze' && target === current ? 'business-' : '') +
      name;
    const options = choices[name];
    const change = (next: string | number) => {
      if (locked) return;
      target[name] = Array.isArray(value)
        ? String(next)
            .split(',')
            .map((id) => id.trim())
            .filter(Boolean)
        : next;
      save();
    };
    if (options?.length)
      return ui.select({
        id,
        label,
        value: String(value),
        placeholder: String(value) || 'Choose ' + label,
        options: [...new Set(options)].map((v) => ({
          label: v && (name === 'runtimeId' || name === 'resident') ? residentName(v) : v || 'Open shift',
          value: v,
        })),
        disabled: locked,
        onChange: change,
      });
    let editor = state.fields.get(id);
    if (!editor) {
      editor = new CanvasTextEditor({ value: String(value), maxLength: 256 });
      state.fields.set(id, editor);
    }
    return ui.input({
      id,
      label,
      editor,
      readOnly: locked,
      onChange: (raw) => {
        if (typeof value === 'number') {
          const n = Number(raw);
          change(/^\d+$/u.test(raw) && Number.isSafeInteger(n) ? n : -1);
        } else change(raw);
      },
    });
  }
  let validation = 'Plan valid';
  try {
    validate(registry, draft);
  } catch (error) {
    validation = message(error);
  }
  const controls = [
    text('Town plan'),
    ...sections.map((s) =>
      button(s, labels[s], () => {
        state.section = s;
        select();
      }, false, section === s),
    ),
  ];
  const assignment: UiElement[] = [];
  if (section === 'residents' && town.residents[state.index]) {
    const person = town.residents[state.index]!;
    assignment.push(text('Choose a room to move in or swap places.'));
    for (const [i, r] of town.rooms.entries()) {
      const occupant = town.residents.find((p) => p.room === r.id);
      assignment.push(
        button(
          'bed-' + i,
          r.site + ' / ' + r.id + ' · ' + (occupant ? residentName(occupant.runtimeId) : 'Free'),
          () => {
            if (occupant) occupant.room = person.room;
            person.room = r.id;
            save();
          },
          locked || occupant === person,
        ),
      );
    }
    assignment.push(text('Assign a shift or edit its hours and pay.'));
    for (const [i, s] of town.services.entries()) {
      const gap = timeline(town, s).find((span) => !span.worker);
      const shift = town.shifts.findIndex((a) => a.resident === person.runtimeId && a.service === s.id);
      assignment.push(
        button(
          'work-' + i,
          (shift < 0 ? (gap ? 'Assign ' + gap.start + '–' + gap.end : 'Covered') : 'Edit') +
            ' · ' +
            s.site +
            ' / ' +
            s.id,
          () => {
            if (shift < 0 && gap) {
              town.shifts.push({
                id: 'shift-' + (town.shifts.length + 1),
                business: town.businesses[0]?.id ?? '',
                role: 'attendant',
                relief: [],
                resident: person.runtimeId,
                service: s.id,
                start: gap.start,
                end: gap.end,
                payBronze: 0,
              });
              save();
            }
            state.section = 'shifts';
            select(shift < 0 ? town.shifts.length - 1 : shift);
          },
          locked || (shift < 0 && (!gap || town.shifts.length >= 128)),
        ),
      );
    }
  }
  if (section === 'services' || section === 'shifts') {
    for (const [i, service] of town.services.entries()) {
      assignment.push(text(service.id + ' · ' + service.site + ' · planned coverage'));
      const spans = timeline(town, service);
      const duration = service.end - service.start;
      if (duration > 0 && spans.length)
        assignment.push(
          ui.flex(
            { direction: 'row', width: 'grow', gap: 2, shrink: 0 },
            spans.map((span, j) =>
              ui.progress({
                id: 'lw-coverage-' + i + '-' + j,
                value: 1,
                tone: span.worker ? 'success' : 'warning',
                layout: {
                  width: 'grow',
                  grow: Math.max(0, span.end - span.start) / duration,
                  height: uiFixed(10),
                },
              }),
            ),
          ),
        );
      for (const span of spans) {
        assignment.push(text(span.start + '–' + span.end + ' · ' + (span.worker ?? 'Service gap')));
      }
    }
  }
  if (section === 'production' || section === 'freight' || section === 'links') {
    for (const batch of town.production) {
      const inputs = town.freight.filter((f) => f.destination === batch.station && f.item === batch.input);
      const upstream = town.production.filter(
        (p) => p !== batch && p.station === batch.station && p.output === batch.input,
      );
      assignment.push(
        text(
          [
            ...inputs.map((f) => f.source + ' / ' + f.id + ' × ' + f.quantity),
            ...upstream.map((p) => p.id),
          ].join(' + ') || 'No incoming supply',
        ),
        text(
          '→ ' +
            batch.station +
            ' · ' +
            batch.inputCount +
            ' × ' +
            batch.input +
            ' → ' +
            batch.outputCount +
            ' × ' +
            batch.output,
        ),
      );
      for (const link of town.links.filter((l) => inputs.some((f) => f.id === l.job)))
        assignment.push(text(link.job + ' ↔ ' + link.dialogue));
    }
  }
  const workspace = [
    ui.text(labels[section], { role: 'header' }),
    ui.select({
      id: 'lw-town',
      label: 'Town',
      value: String(state.town),
      options: draft.towns.map((t, i) => ({ label: t.id, value: String(i) })),
      onChange: (v) => {
        state.town = Number(v);
        select();
      },
    }),
    text(locked ? 'Read only' : state.status),
    text(validation),
    row(
      button('preview', 'All rosters', () => {
        validate(registry, draft);
        state.notes = draft.towns.flatMap((t, i) => [
          t.id + ' · ' + t.residents.length + ' residents',
          ...t.shifts.map(
            (job) =>
              job.id +
              ' · ' +
              job.role +
              ' · ' +
              job.start +
              '–' +
              job.end +
              ' · ' +
              (job.resident || 'Open') +
              ' · relief ' +
              (job.relief.join(', ') || 'none'),
          ),
          ...rehearse(registry, draft, i),
        ]);
      }),
      button('run', 'Rehearse town', () => {
        state.notes = rehearse(registry, draft, state.town);
      }),
      button(
        'undo',
        'Undo change',
        () => {
          const old = decode(state.undo);
          state.draft = old;
          state.undo = '';
          state.town = 0;
          select();
          save();
        },
        locked || !state.undo,
      ),
    ),
    row(
      ...[0.25, 0.5, 0.75].map((f) =>
        button('skip-' + f * 100, 'Run to ' + f * 100 + '%', () => {
          state.notes = rehearse(registry, draft, state.town, f);
        }),
      ),
    ),
    ...state.notes.map(text),
    text('Town budget (bronze)'),
    field(
      {
        get budgetBronze() {
          return town.budgetBronze;
        },
        set budgetBronze(v: number) {
          town.budgetBronze = v;
        },
      },
      'budgetBronze',
      'Budget',
    ),
    ...(section === 'residents'
      ? [
          text('Households (comma-separated)'),
          field(
            {
              get households() {
                return town.households.join(',');
              },
              set households(v: string) {
                town.households = v ? v.split(',').map((s) => s.trim()) : [];
              },
            },
            'households',
            'Households',
          ),
        ]
      : []),
    ...(['services', 'shifts'].includes(section)
      ? [text('Start and end in authority ticks since dawn. End is exclusive.')]
      : []),
    ...(rows.length
      ? [
          ui.select({
            id: 'lw-record',
            label: 'Record',
            value: String(state.index),
            options: rows.map((r, i) => ({
              value: String(i),
              label: 'id' in r ? r.id || 'New record' : residentName(r.runtimeId),
            })),
            onChange: (v) => select(Number(v)),
          }),
        ]
      : [text('No records in this town yet.')]),
    row(
      button(
        'add',
        'Add',
        () => {
          (rows as (typeof current)[]).push({ ...templates[section] });
          select(rows.length - 1);
          save();
        },
        locked || rows.length >= 128,
      ),
      ...(current && 'id' in current ? [button('copy', 'Duplicate', () => {
        const copy = structuredClone(current);
        const used = new Set(rows.map(record => 'id' in record ? record.id : ''));
        let suffix = 2;
        const stem = (current.id || section).slice(0, 252);
        do { copy.id = `${stem}_${suffix++}`; } while (used.has(copy.id));
        state.undo = JSON.stringify(draft);
        (rows as (typeof current)[]).push(copy);
        select(rows.length - 1);
        save();
      }, locked || rows.length >= 128)] : []),
      button(
        'remove',
        'Remove',
        () => {
          state.undo = JSON.stringify(draft);
          rows.splice(state.index, 1);
          select();
          save();
        },
        locked || !current,
      ),
    ),
    ...assignment,
    ...Object.keys(current ? templates[section] : {}).flatMap((name) => {
      const label = name.replace(/([A-Z])/gu, ' $1').replace(/^./u, (c) => c.toUpperCase());
      return [
        text(name === 'relief' ? 'Ordered relief · comma-separated resident IDs' : label),
        field(current!, name, label),
      ];
    }),
  ];
  const shared = state.shared?.town.id === town.id ? state.shared : null;
  const canShare =
    !locked &&
    adapter?.stageTown &&
    adapter.readStagedTown &&
    view?.scopes?.includes('actors') &&
    view.scopes.includes('items_economy');
  async function syncTown(submit: boolean) {
    if (!canShare || state.busy || !adapter?.readStagedTown || !adapter.stageTown) return;
    state.busy = true;
    state.confirm = null;
    const target = town.id;
    try {
      let raw: string | undefined;
      if (submit) {
        raw = state.staged.snapshot().value;
        if (
          !raw ||
          raw !== state.review?.raw ||
          localStorage.getItem(key) !== state.saved ||
          reviewTown(registry, draft, state.town, null).raw !== raw
        )
          throw Error('Draft changed. Review and stage again.');
        await adapter.stageTown(target, raw);
      }
      const latest = readTownRevision(target, await adapter.readStagedTown(target), raw);
      state.shared = latest;
      state.status = target + ' · verified shared revision ' + latest.revision + ' · schedules unchanged';
    } catch (error) {
      state.status = 'Could not verify shared revision · ' + message(error);
    } finally {
      state.busy = false;
      invalidate();
    }
  }
  const canOperate =
    canShare &&
    (view?.role === 'owner' || view?.role === 'admin') &&
    adapter?.readTownActivation &&
    adapter.setTownActivation;
  async function schedule(request?: TownAction) {
    if (!canOperate || state.busy || !adapter?.readTownActivation || !adapter.setTownActivation) return;
    state.busy = true;
    state.confirm = null;
    state.schedule = null;
    invalidate();
    try {
      state.schedule = request
        ? await applyTownAction(
            request,
            (a) => adapter.setTownActivation!(a),
            () => adapter.readTownActivation!(),
          )
        : townStatus(await adapter.readTownActivation());
      state.status = 'Verified schedule generation ' + state.schedule.generation;
    } catch (error) {
      state.status = 'Could not verify town schedule · ' + message(error);
    } finally {
      state.busy = false;
      invalidate();
    }
  }
  const live = state.schedule;
  const pending = state.confirm;
  const describe = (a: TownAction) =>
    ({ activate: 'Start', resume: 'Resume', deactivate: 'Pause' })[a.action] +
    ' ' +
    a.target +
    ' revision ' +
    a.revision;
  const operations = canOperate
    ? [
        text('Additional town · Willowharbour always runs'),
        button('schedule', 'Live schedule', () => void schedule(), state.busy),
        ...(live
          ? [
              text(
                !live.town
                  ? 'No additional town'
                  : live.town +
                      ' · revision ' +
                      live.revision +
                      (live.running ? ' · running' : live.enabled ? ' · unavailable' : ' · paused'),
              ),
              ...(pending
                ? [
                    text(describe(pending) + '? This changes the shared world. Local drafts are excluded.'),
                    button(
                      'confirm-schedule',
                      'Confirm',
                      () => void schedule(pending),
                      state.busy,
                    ),
                    button(
                      'cancel-schedule',
                      'Cancel',
                      () => {
                        state.confirm = null;
                        invalidate();
                      },
                      state.busy,
                    ),
                  ]
                : townActions(live, shared ?? undefined).map((a) =>
                    button(
                      'review-' + a.action,
                      describe(a),
                      () => {
                        state.confirm = a;
                        invalidate();
                      },
                      state.busy,
                    ),
                  )),
            ]
          : []),
      ]
    : [];
  const inspector = [
    text(draft.expectedRevision == null ? 'New local plan' : 'Based on revision ' + draft.expectedRevision),
    ...operations,
    text('Editing here leaves live schedules unchanged.'),
    ...(canShare
      ? [
          button('fetch', 'Check server', () => void syncTown(false), state.busy),
          ...(shared
            ? [
                text(
                  'Shared revision ' +
                    shared.revision +
                    ' · loading replaces the local draft with this town.',
                ),
                button('load-shared', 'Load shared', () => replace(shared.raw), state.busy),
              ]
            : []),
        ]
      : []),
    button(
      'review',
      'Review town',
      () => {
        state.review = reviewTown(registry, draft, state.town, null);
        state.notes = state.review.notes;
      },
      locked,
    ),
    ...(state.review
      ? [
          text('Content ' + draft.contentHash),
          ...state.review.changes.map(text),
          button(
            'stage',
            'Stage locally',
            () => {
              state.staged.setValue('');
              if (localStorage.getItem(key) !== state.saved)
                throw Error('Local draft changed. Export and reload before staging.');
              const checked = reviewTown(registry, draft, state.town, null);
              if (checked.raw !== state.review?.raw) throw Error('Draft changed. Review again.');
              state.staged.setValue(checked.raw);
            },
            locked,
          ),
        ]
      : []),
    ...(state.staged.snapshot().value
      ? [
          text('Local review copy'),
          ...(canShare
            ? [button('share', 'Save shared', () => void syncTown(true), state.busy)]
            : []),
          ui.textArea({
            id: 'lw-package',
            label: 'Town package',
            editor: state.staged,
            rows: 8,
            readOnly: true,
          }),
        ]
      : []),
    text('All towns'),
    text('Import replaces the draft.'),
    button('export', 'Export JSON', () => {
      const raw = JSON.stringify(state.draft);
      decode(raw);
      state.transfer.setValue(raw);
    }),
    ui.textArea({
      id: 'lw-json',
      label: 'Plan JSON',
      editor: state.transfer,
      rows: 12,
      readOnly: locked,
    }),
    button('import', 'Import JSON', () => replace(state.transfer.snapshot().value), locked),
    text('Examples replace the draft.'),
    button(
      'staffed',
      'Two towns',
      () => replace(JSON.stringify(staffedTownCandidate(registry))),
      locked,
    ),
    button('example', 'Reset example', () => replace(JSON.stringify(example(registry))), locked),
  ];
  return {
    kit: {
      controls: ui.scrollArea({ width: 'grow', height: 'grow', padding: { right: 2 }, gap: 4 }, controls),
      workspace: panel(workspace),
      inspector: ui.flex({ width: 'grow', gap: 6 }, inspector),
    },
  };
}
