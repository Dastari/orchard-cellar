import { readTownRevision, reviewTown, verifyTownPackage, type TownPackage } from './publication.js';
import { measurePixelText, UiRoot, studioToolIcon } from '@orchard/ui/studio';
import { registerBuiltinStudioCanvasTools } from '../../shell/builtin-canvas-tools.js';
import { StudioCanvasToolRegistry } from '../../shell/canvas-tool-registry.js';
import { afterEach, expect, it, vi } from 'vitest';
import { bootstrapContentRegistry } from '@orchard/sim';
import type { CanvasTextEditor } from '@orchard/ui/studio';
import { StudioShellController } from '../../shell/controller.js';
import { kitElement, pressKit, chooseKit } from '../kit-test-driver.js';
import { buildLivingWorld } from './canvas.js';
import { decode, example, rehearse, timeline, validate } from './model.js';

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
  const worker = example(registry).towns[0]!.residents[1]!.runtimeId;
  const name = [...registry.npcs.values()].find(npc => npc.runtimeId === worker)!.displayName;
  choose('resident', name);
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
  expect(() =>
    decode(
      JSON.stringify({
        ...draft,
        towns: [{ ...draft.towns[0], routes: null }],
      }),
    ),
  ).toThrow(/list/);
});

it('resolves the rail icon and lazy authoring surface for the registered route', async () => {
  const tools = new StudioCanvasToolRegistry();
  registerBuiltinStudioCanvasTools(tools);
  expect(studioToolIcon('living-world').label).toBe('Living World');
  expect(await tools.load('living-world')).toBe(buildLivingWorld);
});

it('swaps beds, edits work, links the fish job and stages only the reviewed town', () => {
  const disk = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => disk.get(k) ?? null,
    setItem: (k: string, v: string) => disk.set(k, v),
  });
  const app = mount();
  app.press('bed-1');
  app.press('work-0');
  app.set('field-payBronze', '41');
  expect(app.control('coverage-0-1')).toBeDefined();
  app.press('links');
  app.press('add');
  app.set('field-id', 'offer');
  chooseKit(app.render(), 'lw-field-job', 'fish');
  const dialogue = [...registry.dialogues.values()].find((d) => !d.retired)!.id;
  chooseKit(app.render(), 'lw-field-dialogue', dialogue);
  app.press('skip-75');
  app.press('review');
  app.press('stage');
  const pkg = JSON.parse(app.read('package')) as TownPackage;
  expect(pkg.expectedRevision).toBeNull();
  expect(pkg.towns[0]!.residents.map((p) => p.room)).toEqual(['west', 'east']);
  expect(pkg.towns[0]!.shifts[0]!.payBronze).toBe(41);
  expect(pkg.towns[0]!.links).toEqual([{ id: 'offer', job: 'fish', dialogue }]);
  expect(app.read('package')).not.toContain('control');
  app.set('field-id', 'changed');
  expect(app.control('stage')).toBeUndefined();
  expect(app.control('package')).toBeUndefined();
  expect(mount(true).control('review').disabled).toBe(true);
});

it('rejects stale second author and cross-town submissions at the transaction boundary', () => {
  const draft = example(registry);
  const head = { revision: 8, town: structuredClone(draft.towns[0]!) };
  const siblings = [draft.towns[1]!];
  draft.towns[0]!.budgetBronze = 620;
  const a = reviewTown(registry, draft, 0, head);
  expect(a.changes).toEqual(['budgetBronze · 500 → 620']);
  draft.towns[0]!.budgetBronze = 750;
  const b = reviewTown(registry, draft, 0, head);
  const accepted = verifyTownPackage(registry, head.town.id, JSON.parse(a.raw), head, siblings);
  expect(accepted.town.budgetBronze).toBe(620);
  expect(() =>
    verifyTownPackage(
      registry,
      head.town.id,
      JSON.parse(b.raw),
      { revision: 9, town: accepted.town },
      siblings,
    ),
  ).toThrow(/Stale/);
  expect(() => verifyTownPackage(registry, 'control', JSON.parse(a.raw), null, [])).toThrow(/Wrong town/);
  expect(siblings[0]!.budgetBronze).toBe(100);
  draft.towns[1]!.links = [{ id: 'local', job: 'fish', dialogue: 'missing' }];
  expect(() => validate(registry, draft)).toThrow(/control freight job/);
});

it('reports half-open service gaps and blocks unsupported transformations from review', () => {
  const draft = example(registry),
    town = draft.towns[0]!;
  expect(timeline(town, town.services[0]!)[1]).toEqual({
    start: town.shifts[0]!.end,
    end: town.services[0]!.end,
    worker: null,
  });
  expect(rehearse(registry, draft, 0, 0.25).join(' ')).toContain('0 coverage');
  expect(rehearse(registry, draft, 0).join(' ')).toContain('returned');
  town.production[0]!.outputCount = 999;
  expect(() => reviewTown(registry, draft, 0, null)).toThrow(/Unsupported production/);
});

it('keeps a newer local draft and refuses to stage a superseded review', () => {
  let raw: string | null = null;
  vi.stubGlobal('localStorage', {
    getItem: () => raw,
    setItem: (_: string, v: string) => {
      raw = v;
    },
  });
  const a = mount(),
    b = mount();
  a.press('review');
  b.set('field-budgetBronze', '630');
  a.press('stage');
  expect(a.control('package')).toBeUndefined();
  expect(mount().read('field-budgetBronze')).toBe('630');
});

it('rejects coincident station tiles even with distinct workplace IDs', () => {
  const draft = example(registry),
    t = draft.towns[0]!;
  t.sites.push({ ...t.sites.find((s) => s.id === 'kitchen')!, id: 'counter' });
  t.services.push({
    ...t.services[0]!,
    site: 'counter',
    id: 'serve',
    action: 'serve',
  });
  t.shifts.push({
    ...t.shifts[0]!,
    resident: t.residents[1]!.runtimeId,
    service: 'serve',
    id: 'second',
  });
  expect(() => rehearse(registry, draft, 0)).toThrow(/reservation/);
});

it('migrates v1 plans and staged updates without dropping extensions', () => {
  const town = example(registry).towns[0]!;
  const old = JSON.parse(JSON.stringify(town));
  delete old.businesses;
  old.shifts = [
    {
      resident: town.residents[0]!.runtimeId,
      service: 'supper',
      start: town.shifts[0]!.start,
      end: town.shifts[0]!.end,
      payBronze: 10,
      labels: ['a'],
    },
  ];
  const legacy = {
    version: 1,
    contentHash: registry.contentHash,
    author: { name: 'A' },
  };
  const draft = decode(JSON.stringify({ ...legacy, towns: [old] }));
  expect(draft.version).toBe(2);
  expect(draft.towns[0]!.shifts[0]).toMatchObject({
    business: 'house',
    role: 'attendant',
    relief: [],
    labels: ['a'],
  });
  const staged = decode(JSON.stringify({ ...legacy, town: old, expectedRevision: 7 }));
  expect(JSON.parse(reviewTown(registry, staged, 0, null).raw)).toMatchObject({
    author: legacy.author,
    expectedRevision: 7,
    towns: draft.towns,
  });
});

it('loads, previews, edits and stages the second staffed settlement', () => {
  const disk = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => disk.get(k) ?? null,
    setItem: (k: string, v: string) => disk.set(k, v),
  });
  const app = mount();
  app.press('staffed');
  app.press('preview');
  chooseKit(app.render(), 'lw-town', 'workshop-ward');
  app.press('businesses');
  app.set('field-business-budgetBronze', '95');
  app.press('shifts');
  app.set('field-role', 'smith');
  app.press('review');
  app.press('stage');
  const draft = decode(app.read('package'));
  expect(draft.towns).toHaveLength(1);
  expect(draft.towns[0]!.businesses[0]!.budgetBronze).toBe(95);
  expect(draft.towns[0]!.shifts[0]!.role).toBe('smith');
});

it('verifies the exact shared revision without accepting another editor’s save', () => {
  const draft = example(registry);
  const target = draft.towns[0]!.id;
  const { raw } = reviewTown(registry, draft, 0, null);
  const saved = { ...decode(raw), expectedRevision: 1 };
  expect(readTownRevision(target, JSON.stringify(saved), raw).revision).toBe(1);
  expect(() => readTownRevision('unrelated', JSON.stringify(saved))).toThrow(/Unexpected/);
  expect(() => readTownRevision(target, '')).toThrow(/No shared/);
  expect(() => readTownRevision(target, JSON.stringify({ ...saved, expectedRevision: 2 }), raw)).toThrow(
    /changed/,
  );
  saved.towns[0]!.shifts[0]!.payBronze++;
  expect(() => readTownRevision(target, JSON.stringify(saved), raw)).toThrow(/changed/);
});

it('duplicates a shift as an independent editable record and can undo the copy', () => {
  const app = mount();
  app.press('shifts');
  app.press('copy');
  app.set('field-payBronze', '77');
  app.press('export');
  const [first, copy] = decode(app.read('json')).towns[0]!.shifts;
  expect(copy!.id).not.toBe(first!.id);
  expect(copy!.service).toBe(first!.service);
  expect(copy!.payBronze).toBe(77);
  expect(first!.payBronze).not.toBe(77);
  app.press('undo');
  app.press('export');
  expect(decode(app.read('json')).towns[0]!.shifts).toEqual([first]);
  const locked = mount(true);
  locked.press('shifts');
  expect(locked.control('copy').disabled).toBe(true);
});

it.each([224, 278, 720])('keeps town and record action captions readable in a %ipx workspace', width => {
  const workspace = mount().render().kit!.workspace!;
  const root = new UiRoot({ scale: 2 });
  root.resize(width, 420);
  root.mount(workspace);
  try {
    root.arrange();
    for (const id of ['preview', 'run', 'undo', 'skip-25', 'skip-50', 'skip-75', 'add', 'remove']) {
      const action = root.entries().find(entry => entry.element.id === 'lw-' + id)!.element;
      expect(action.rect.width, id).toBeGreaterThanOrEqual(measurePixelText(action.label) + 12);
      expect(action.rect.x + action.rect.width, id).toBeLessThanOrEqual(width / 2);
    }
  } finally { root.dispose(); }
});
