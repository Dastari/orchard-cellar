import { kitElements } from './kit-test-driver.js';
import { describe, expect, it, vi } from 'vitest';
import { Identity, Timestamp } from 'spacetimedb';
import { contentDefinitionRowsHash, type ContentDefinitionRow } from '@orchard/sim';
import { bootstrapContentRows } from '../../../sim/src/content/bootstrap-registry.js';
import type { CanvasTextEditor } from '@orchard/ui/studio';
import type { StudioCanvasToolContext } from '../shell/canvas-tool.js';
import { StudioShellController } from '../shell/controller.js';
import type { StudioConnectionView, StudioLiveAdapter } from '../shell/studio-connection.js';
import { buildNarrativeCanvasTool } from './narrative/canvas.js';
import { buildWorldAuthoringCanvasTool } from './world-tables/canvas.js';
import { buildTilesCanvasTool } from './tiles/canvas.js';
import type { NarrativeWorkspaceModel } from './narrative/model.js';
import type { WorldAuthoringModel } from './world-tables/model.js';
import type { TileEditorModel } from './tiles/model.js';

const baselineRows = bootstrapContentRows();
const actor = Identity.fromString('08'.repeat(32));
const metadata = { updatedBy: actor, updatedAt: new Timestamp(0n) };

function content(rows: readonly ContentDefinitionRow[], revision: bigint) {
  const source = rows.map(row => ({ id: row.id, kind: row.kind, slug: row.slug ?? row.id.split(':')[1]!,
    json: typeof row.json === 'string' ? row.json : JSON.stringify(row.json) }));
  return {
    contentRevision: revision,
    contentHead: { packId: 'live', revision, contentHash: contentDefinitionRowsHash(source),
      definitionCount: rows.length, engineVersion: 1, clientMutationId: `fixture.${revision}`, ...metadata },
    contentDefinitions: source.map(row => ({ ...row, revision, hash: contentDefinitionRowsHash([row]), ...metadata })),
  };
}

function renamed(id: string, displayName: string): readonly ContentDefinitionRow[] {
  return baselineRows.map(row => row.id === id
    ? { ...row, json: JSON.stringify({ ...JSON.parse(String(row.json)), displayName }) } : row);
}

const routes = {
  '/author/npcs': buildNarrativeCanvasTool,
  '/author/world-tables': buildWorldAuthoringCanvasTool,
  '/author/pack': buildWorldAuthoringCanvasTool,
  '/build/tiles': buildTilesCanvasTool,
};
type Route = keyof typeof routes;
interface Workspace {
  model: NarrativeWorkspaceModel | WorldAuthoringModel | TileEditorModel;
  selectedId?: string;
  definition?: CanvasTextEditor;
  pack?: CanvasTextEditor;
  json?: CanvasTextEditor;
}
async function setup(route: Route) {
  let changed = () => {};
  let view: StudioConnectionView = {
    connected: true, synchronizing: false, identity: actor.toHexString(), role: 'owner',
    scopes: ['items_economy', 'actors', 'tilesets'], error: null, ...content(baselineRows, 1n),
    contentRevisions: [], mapRevision: null, mapDocument: null, publishingMap: false, worldMutating: false,
    rows: { placeables: [], npcs: [], homesteads: [], players: [] },
  };
  const publish = vi.fn<NonNullable<StudioLiveAdapter['publishContentChangeSet']>>(async () => undefined);
  const adapter: StudioLiveAdapter = {
    view: () => view, connect: () => changed(), disconnect: vi.fn(),
    publishContentChangeSet: publish, restoreContentRevision: vi.fn(async () => undefined),
  };

  const controller = new StudioShellController(async (_environment, onChanged) => {
    changed = onChanged; return adapter;
  });
  controller.chooseEnvironment('local');
  await controller.connectExplicit();
  expect(controller.navigate(route)).toBe(true);
  const states = vi.spyOn(controller, 'toolState');
  const bounds = { x: 0, y: 0, width: 1000, height: 700 };
  const render = () => {
    const context: StudioCanvasToolContext = { controller, route: controller.activeRoute(), bounds,
      controlsBounds: bounds, workspaceBounds: bounds, invalidate: vi.fn() };
    return routes[route](context);
  };
  const observed = (): Workspace => {
    const index = states.mock.calls.findLastIndex(([key]) => /^(narrative|world-authoring|tiles)-canvas:/.test(key));
    return states.mock.results[index]!.value as Workspace;
  };
  const update = (patch: Partial<StudioConnectionView>) => { view = { ...view, ...patch }; changed(); };
  render();
  return { render, observed, update, publish };
}

describe.each(Object.keys(routes) as Route[])('%s verified content transitions', route => {
  it('keeps staged edits and uses the rebased revision for CAS', async () => {
    const fixture = await setup(route);
    const state = fixture.observed();
    const { model, selectedId } = state;
    if ('setProjection' in model) {
      const tile = model.snapshot().definition;
      model.setProjection(tile.projectionStyle, tile.baseDatum - 1, tile.faceClearanceRows);
    } else {
      const row = model.snapshot().definitions.find(entry => entry.kind === ('upsert' in model ? 'resource' : 'npc'));
      const edit = { ...row, displayName: 'Local draft' };
      if ('upsert' in model) model.upsert(edit);
      else model.upsertDefinition(edit);
    }
    expect(model.snapshot().dirty).toBe(true);
    fixture.update(content(renamed('item:apple', 'Remote apple'), 2n));
    fixture.render();
    expect(fixture.observed() === state).toBe(true);
    expect(state.selectedId).toBe(selectedId);
    expect(model.snapshot()).toMatchObject({ dirty: true, conflict: true, canPublish: false });
    expect(() => model.buildPublishRequest('draft', '')).toThrow('content_revision_conflict');
    model.rebase();
    const request = model.buildPublishRequest('draft', '');
    expect(request.expectedRevision).toBe(2n);
    expect(request.upserts).not.toContain('item:apple');
    fixture.update({ identity: 'different-author' });
    await expect(model.publish('draft', '')).rejects.toThrow('content_publish_unavailable');
    expect(fixture.publish).not.toHaveBeenCalled();
  });

  it('keeps incomplete editor input on its original base', async () => {
    const fixture = await setup(route);
    const state = fixture.observed();
    const editor = route === '/author/pack' ? state.pack! : state.json ?? state.definition!;
    editor.setValue('{"unfinished":');
    fixture.update(content(renamed('item:apple', 'Another apple'), 2n));
    fixture.render();
    expect(fixture.observed() === state).toBe(true);
    expect(editor.snapshot().value).toBe('{"unfinished":');
    expect(state.model.snapshot()).toMatchObject({ baseRevision: 1n, headRevision: 2n, conflict: true });
  });
});

it('refreshes clean NPC fields but refuses to rebase a pending edit over the same NPC', async () => {
  const fixture = await setup('/author/npcs');
  const state = fixture.observed();
  const model = state.model as NarrativeWorkspaceModel;
  fixture.update(content(renamed(state.selectedId!, 'Remote NPC'), 2n));
  fixture.render();
  const editor = state.definition!;
  const npc = JSON.parse(editor.snapshot().value);
  expect(npc.displayName).toBe('Remote NPC');
  editor.setValue(JSON.stringify({ ...npc, displayName: 'Local NPC' }));
  fixture.update(content(renamed(state.selectedId!, 'Remote NPC again'), 3n));
  fixture.render();
  model.upsertDefinition(JSON.parse(editor.snapshot().value));
  expect(() => model.rebase()).toThrow('content_rebase_conflict');
  expect(model.snapshot()).toMatchObject({ dirty: true, conflict: true, canPublish: false });
});

it('blocks overlapping Tiles changes and acknowledges a matching verified publication', async () => {
  const fixture = await setup('/build/tiles');
  const model = fixture.observed().model as TileEditorModel;
  const tile = model.snapshot().definition;
  const rows = (baseDatum: number) => baselineRows.map(row => row.id !== tile.id ? row
    : { ...row, json: JSON.stringify({ ...tile, baseDatum }) });
  model.setProjection(tile.projectionStyle, tile.baseDatum - 1, tile.faceClearanceRows);
  fixture.update(content(rows(tile.baseDatum - 2), 2n));
  fixture.render();
  expect(() => model.rebase()).toThrow('content_rebase_conflict');
  fixture.update(content(rows(tile.baseDatum - 1), 3n));
  fixture.render();
  expect(model.snapshot()).toMatchObject({ dirty: false, conflict: false, baseRevision: 3n });
});

it('retains unapplied form input across a partial head and isolates it from a new identity', async () => {
  const fixture = await setup('/author/npcs');
  const field = () => kitElements(fixture.render()).find(element =>
    element.id.endsWith('field:displayName'))!.props['editor'] as CanvasTextEditor;
  field().setValue('Pending NPC name');
  const state = fixture.observed();
  const next = content(renamed(state.selectedId!, 'Remote NPC name'), 2n);
  fixture.update({ ...next, contentDefinitions: next.contentDefinitions.slice(1) });
  expect(kitElements(fixture.render()).some(element => element.id === 'live-content-loading-controls')).toBe(true);
  fixture.update(next);
  expect(field().snapshot().value).toBe('Pending NPC name');
  expect(state.model.snapshot().conflict).toBe(true);
  fixture.update({ identity: 'second-author' });
  expect(field().snapshot().value).toBe('Remote NPC name');
});
