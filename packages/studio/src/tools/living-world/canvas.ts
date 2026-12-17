import { bootstrapContentRegistry, buildContentRegistry, type ContentRegistry } from '@orchard/sim';
import { runtimeHearthInteriorForSpace } from '@orchard/sim/hearth-interiors';
import { CanvasTextEditor, ui, type UiElement } from '@orchard/ui/studio';
import type { StudioCanvasToolContext, StudioCanvasToolSurface } from '../../shell/canvas-tool.js';
import { studioLiveContentSnapshot, studioLiveContentStatusSurface } from '../../shell/live-content-readiness.js';
import { decode, example, limit, rehearse, sections, templates, validate, type Section } from './model.js';

const labels: Record<Section, string> = {
  residents: 'Residents & homes',
  rooms: 'Rooms & beds',
  sites: 'Sites & stations',
  services: 'Services',
  shifts: 'Worker shifts',
  production: 'Production',
  freight: 'Transport',
  routes: 'Portal routes',
};
const message = (error: unknown) => (error instanceof Error ? error.message : String(error));
const text = (value: string) => ui.text(value, { wrap: true, layout: { width: 'grow', shrink: 0 } });
const row = (...children: UiElement[]) =>
  ui.flex({ direction: 'row', width: 'grow', gap: 6, shrink: 0 }, children);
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
  };
}

export function buildLivingWorld(context: StudioCanvasToolContext): StudioCanvasToolSurface {
  const { controller, invalidate, route } = context;
  const adapter = controller.liveAdapter();
  const content = studioLiveContentSnapshot(adapter);
  if (content.mode === 'loading' || content.mode === 'unavailable') return studioLiveContentStatusSurface(content);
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
    return { kit: { workspace: text('Living World unavailable · ' + message(error)) } };
  }
  const { draft, registry, section } = state;
  const town = draft.towns[state.town]!;
  const rows = town[section];
  const current = rows[state.index];
  function select(index = 0) {
    state.fields.clear();
    state.index = index;
    state.notes = [];
    invalidate();
  }
  function save() {
    state.notes = [];
    try {
      const raw = JSON.stringify(draft);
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
  function button(id: string, label: string, action: () => void, disabled = false) {
    return ui.button({
      id: 'lw-' + id,
      label,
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
    draft.towns = next.towns;
    state.town = 0;
    select();
    save();
  }
  const sites = town.sites.map((s) => s.id);
  const choices: Record<string, string[]> = {
    site: sites,
    station: sites,
    from: sites,
    to: sites,
    source: sites,
    destination: sites,
    room: town.rooms.map((r) => r.id),
    resident: town.residents.map((p) => p.runtimeId),
    service: town.services.map((s) => s.id),
    action: ['cook', 'serve', 'carry'],
    runtimeId: [...registry.npcs.values()].filter((n) => !n.mount && !n.retired).map((n) => n.runtimeId),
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
  function field(target: Record<string, string | number>, name: string, label: string) {
    const value = target[name]!;
    const id = 'lw-field-' + name;
    const options = choices[name];
    const change = (next: string | number) => {
      if (locked) return;
      target[name] = next;
      save();
    };
    if (options?.length)
      return ui.select({
        id,
        label,
        value: String(value),
        placeholder: String(value) || 'Choose ' + label,
        options: [...new Set(options)].map((v) => ({ label: v, value: v })),
        disabled: locked,
        onChange: change,
      });
    let editor = state.fields.get(name);
    if (!editor) {
      editor = new CanvasTextEditor({ value: String(value), maxLength: 256 });
      state.fields.set(name, editor);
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
    text('Living World · local only'),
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
    ...sections.map((s) =>
      button(s, labels[s] + ' · ' + town[s].length, () => {
        state.section = s;
        select();
      }),
    ),
  ];
  const workspace = [
    ui.text(town.id + ' / ' + labels[section], { role: 'header' }),
    text(locked ? 'Read only' : state.status),
    text(validation),
    row(
      button('run', 'Rehearse town', () => {
        state.notes = rehearse(registry, draft, state.town);
      }),
      button(
        'undo',
        'Undo remove or import',
        () => {
          const old = decode(state.undo);
          draft.towns = old.towns;
          state.undo = '';
          state.town = 0;
          select();
          save();
        },
        locked || !state.undo,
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
          text('Households · separate IDs with commas'),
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
              label:
                i +
                1 +
                ' · ' +
                ('id' in r ? r.id : 'runtimeId' in r ? r.runtimeId : r.resident + ' / ' + r.service),
            })),
            onChange: (v) => select(Number(v)),
          }),
        ]
      : [text('No records in this town yet.')]),
    row(
      button(
        'add',
        'Add record',
        () => {
          (rows as (typeof current)[]).push({ ...templates[section] });
          select(rows.length - 1);
          save();
        },
        locked || rows.length >= 128,
      ),
      button(
        'remove',
        'Remove record',
        () => {
          state.undo = JSON.stringify(draft);
          rows.splice(state.index, 1);
          select();
          save();
        },
        locked || !current,
      ),
    ),
    ...Object.keys(current ?? {}).flatMap((name) => {
      const label = name.replace(/([A-Z])/gu, ' $1').replace(/^./u, (c) => c.toUpperCase());
      return [text(label), field(current!, name, label)];
    }),
  ];
  const inspector = [
    text('Plan JSON · all towns'),
    text('Export to copy. Paste a valid plan to replace this draft.'),
    button('export', 'Export JSON', () => {
      const raw = JSON.stringify(draft);
      decode(raw);
      state.transfer.setValue(raw);
    }),
    ui.textArea({ id: 'lw-json', label: 'Plan JSON', editor: state.transfer, rows: 12, readOnly: locked }),
    button('import', 'Import JSON', () => replace(state.transfer.snapshot().value), locked),
    button('example', 'Restore example', () => replace(JSON.stringify(example(registry))), locked),
    text('Content ' + registry.contentHash + ' · no publication'),
  ];
  return { kit: { controls: panel(controls), workspace: panel(workspace), inspector: panel(inspector) } };
}
