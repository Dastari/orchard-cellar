import { studioToolIcon } from '@orchard/ui/studio';
import { registerBuiltinStudioCanvasTools } from '../../shell/builtin-canvas-tools.js';
import { StudioCanvasToolRegistry } from '../../shell/canvas-tool-registry.js';
import { afterEach, expect, it, vi } from 'vitest';
import { bootstrapContentRegistry } from '@orchard/sim';
import type { CanvasTextEditor } from '@orchard/ui/studio';
import { StudioShellController } from '../../shell/controller.js';
import { kitElement, pressKit, chooseKit } from '../kit-test-driver.js';
import { buildLivingWorld } from './canvas.js';
import { decode, example, rehearse, validate } from './model.js';

const registry = bootstrapContentRegistry();
afterEach(() => vi.unstubAllGlobals());

it('rehearses the authored inn and keeps repeated kitchen IDs local', () => {
  const draft = example(registry);
  expect(decode(JSON.stringify(draft))).toEqual(draft);
  const notes = rehearse(registry, draft, 0).join(' ');
  expect(notes).toContain('process:cook_fish');
  expect(notes).toContain('offered 3');
  expect(notes).toContain('1 coverage');
  expect(rehearse(registry, draft, 1)).toEqual(['0 coverage intervals for 0 shifts']);
  draft.towns[1]!.freight = structuredClone(draft.towns[0]!.freight);
  expect(() => validate(registry, draft)).toThrow(/control freight endpoint.*landing/);
});
it('flags overlapping workers, double-booked stations, beds and missing goods', () => {
  const draft = example(registry),
    t = draft.towns[0]!;
  t.shifts.push({ ...t.shifts[0]! });
  expect(() => validate(registry, draft)).toThrow(/worker conflict/);
  t.shifts[1]!.resident = t.residents[1]!.runtimeId;
  expect(() => validate(registry, draft)).toThrow(/station conflict/);
  t.shifts.pop();
  t.production[0]!.input = 'item:missing';
  expect(() => validate(registry, draft)).toThrow(/item:missing/);
  t.production = [];
  t.residents[1]!.room = t.residents[0]!.room;
  expect(() => validate(registry, draft)).toThrow(/bed assignment/);
});

function mount(locked = false) {
  const controller = new StudioShellController(async () => {
    throw Error('unused');
  }, null);
  expect(controller.navigate('/author/living-world')).toBe(true);
  const bounds = { x: 0, y: 0, width: 740, height: 620 };
  const route = controller.activeRoute();
  const render = () =>
    buildLivingWorld({
      controller,
      route: locked ? { ...route, access: 'read_only' } : route,
      bounds,
      workspaceBounds: bounds,
      controlsBounds: bounds,
      invalidate: vi.fn(),
    });
  const control = (id: string) => kitElement(render(), 'lw-' + id)!;
  const press = (id: string) => pressKit(render(), 'lw-' + id);
  const set = (id: string, value: string) => (control(id).props['setValue'] as (v: string) => void)(value);
  const read = (id: string) => (control(id).props['editor'] as CanvasTextEditor).snapshot().value;
  return { press, set, read, render, control };
}

it('edits via kit controls, recovers on remount and preserves work on bad imports', () => {
  const disk = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => disk.get(k) ?? null,
    setItem: (k: string, v: string) => disk.set(k, v),
  });
  const app = mount();
  app.press('shifts');
  app.set('field-payBronze', '37');
  app.press('production');
  app.set('field-outputCount', '2');
  app.press('freight');
  app.set('field-quantity', '4');
  app.press('export');
  const raw = app.read('json'),
    draft = decode(raw);
  expect(draft.towns[0]!.shifts[0]!.payBronze).toBe(37);
  expect(draft.towns[0]!.production[0]!.outputCount).toBe(2);
  expect(draft.towns[0]!.freight[0]!.quantity).toBe(4);
  const recovered = mount();
  recovered.press('freight');
  expect(recovered.read('field-quantity')).toBe('4');
  recovered.set('json', '{}');
  recovered.press('import');
  expect(recovered.read('field-quantity')).toBe('4');
  recovered.press('example');
  expect(recovered.read('field-quantity')).toBe('3');
  recovered.set('json', raw);
  recovered.press('import');
  expect(recovered.read('field-quantity')).toBe('4');
  chooseKit(recovered.render(), 'lw-town', 'control');
  expect(recovered.control('field-quantity')).toBeUndefined();
  expect(recovered.read('field-budgetBronze')).toBe('100');
  expect(mount(true).control('import').disabled).toBe(true);
});

it('changes home, station, worker and destination using town-local selectors', () => {
  const app = mount();
  const choose = (field: string, label: string) => chooseKit(app.render(), 'lw-field-' + field, label);
  choose('room', 'west');
  app.press('services');
  choose('site', 'store');
  app.press('production');
  choose('station', 'store');
  app.press('shifts');
  choose('resident', example(registry).towns[0]!.residents[1]!.runtimeId);
  app.press('freight');
  choose('destination', 'store');
  app.press('export');
  const t = decode(app.read('json')).towns[0]!;
  expect(t.residents[0]!.room).toBe('west');
  expect(t.services[0]!.site).toBe('store');
  expect(t.shifts[0]!.resident).toBe(t.residents[1]!.runtimeId);
  expect(t.freight[0]!.destination).toBe('store');
  expect(() => validate(registry, { ...example(registry), towns: [t] })).toThrow(/bed assignment/);
});

it('preserves a newer local copy while keeping conflicting edits exportable', () => {
  let disk: string | null = null;
  vi.stubGlobal('localStorage', {
    getItem: () => disk,
    setItem: (_key: string, value: string) => {
      disk = value;
    },
  });
  const a = mount(),
    b = mount();
  b.render();
  a.set('field-budgetBronze', '600');
  b.set('field-budgetBronze', '700');
  b.press('export');
  expect(decode(b.read('json')).towns[0]!.budgetBronze).toBe(700);
  expect(mount().read('field-budgetBronze')).toBe('600');
});

it('rejects stale and malformed transfers before replacing any town', () => {
  const draft = example(registry);
  draft.contentHash = 'old';
  expect(() => validate(registry, draft)).toThrow(/Stale town plan/);
  expect(() => decode(JSON.stringify({ ...draft, towns: [{ ...draft.towns[0], routes: null }] }))).toThrow(/list/);
});

it('resolves the rail icon and lazy authoring surface for the registered route', async () => {
  const tools = new StudioCanvasToolRegistry();
  registerBuiltinStudioCanvasTools(tools);
  expect(studioToolIcon('living-world').label).toBe('Living World');
  expect(await tools.load('living-world')).toBe(buildLivingWorld);
});
