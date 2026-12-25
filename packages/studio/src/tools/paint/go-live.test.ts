import { MAP_CHANGE_TABLES, type MapChangeRowTables } from '@orchard/engine';
import { createEmptyMapDocument, migrateMapDocumentV2, normalizeMapDocumentV3, serializeMapDocumentV3, TerrainStroke, type ContentRegistry, type MapDocumentV3, type MapPoint } from '@orchard/sim';
import { describe, expect, it, vi } from 'vitest';
import type { StudioPreviousMap } from '../../shell/studio-connection.js';
import type { MapEditorController } from '../map/editor-controller.js';
import type { MapEditorModel } from '../map/model.js';
import type { MapEditorRenderer } from '../map/editor-renderer.js';
import { MapGoLive, wayToTheWorld } from './go-live.js';
import { MapPaintSession } from './session.js';

const box = (x: number, y: number, w: number, h: number): MapPoint[] => Array.from({ length: w * h }, (_, i) => ({ tileX: x + i % w, tileY: y + Math.floor(i / w) }));
const flat = (revision: number): MapDocumentV3 => normalizeMapDocumentV3({ ...migrateMapDocumentV2(createEmptyMapDocument({ width: 96, height: 96, id: 'small-island', title: 'Island' })), revision });
const river = (from: MapDocumentV3, tiles: readonly MapPoint[], revision = from.revision): MapDocumentV3 => { const stroke = new TerrainStroke(from, { kind: 'water', biome: 'freshwater' }); stroke.add(tiles); return { ...stroke.finish(), revision }; };
const EMPTY: MapChangeRowTables = Object.fromEntries(Object.keys(MAP_CHANGE_TABLES).map(table => [table, []]));
const old: StudioPreviousMap = { id: '1', revision: 1, at: 0, by: 'Somebody', words: 'Two ponds', state: 'ready' };

/** A map editor with a world that answers at once. The live map moves when the test says so. */
function table(tables: MapChangeRowTables | null = EMPTY) {
  let live = flat(3), mine = live, base = live, publishing = false; const world = { role: 'admin', scopes: ['map'], explicitScopes: [] as string[] };
  const model = {
    document: () => mine, publishedDocument: () => live, baseRevision: () => base.revision, dirty: () => mine !== base, publishing: () => publishing, terrainIdentity: () => mine,
    conflictRevision: () => (!publishing && live.revision !== base.revision && mine !== base ? live.revision : null),
    acceptDocument: (next: MapDocumentV3) => { mine = next; }, reloadLatest: () => { mine = base = live; }, publish: vi.fn(async () => { publishing = true; }),
  };
  const renderer = { beginTerrainStroke: () => true, stepTerrainStroke: () => undefined, finishTerrainStroke: () => undefined, cancelTerrainStroke: () => undefined, grownPlants: () => [] }, controller = { liveMarkers: () => [] };
  const session = new MapPaintSession(model as unknown as MapEditorModel, controller as unknown as MapEditorController, renderer as unknown as MapEditorRenderer, () => undefined);
  const documents = new Map([['1', flat(1)], ['3', live]]);
  const adapter = {
    view: () => ({ connected: true, ...world, mapDocument: {}, mapPublishProgress: null }), thingsOnTheIsland: vi.fn(async () => { if (tables === null) throw new Error('no answer'); return tables; }),
    previousMaps: vi.fn(async () => ({ live: live.revision, maps: [{ ...old, id: '3', revision: 3 }, old], more: false })), previousMapDocument: vi.fn(async (id: string) => serializeMapDocumentV3(documents.get(id)!)),
    bringBackMap: vi.fn(async () => undefined), nameMap: vi.fn(async () => undefined),
  };
  const go = new MapGoLive(session, () => adapter as never, () => ({ spaces: new Map() }) as unknown as ContentRegistry, () => undefined, () => 0); go.follow();
  return { go, session, model, adapter, world, paint: (tiles: readonly MapPoint[], name = 'river') => { session.lay({ kind: 'water', biome: 'freshwater' }, tiles, name, 'river'); },
    /** What was sent has become the live map. */ arrive: (sent: MapDocumentV3) => { publishing = false; live = { ...sent, revision: live.revision + 1 }; base = live; if (mine === sent) mine = live; }, other: (next: MapDocumentV3) => { live = next; } };
}
const asked = async ({ go }: ReturnType<typeof table>) => { go.look(); await vi.waitFor(() => { expect(go.words().value).not.toBe('Looking'); }); };

describe('from "I am done" to "everybody sees it"', () => {
  it('stays shut until the world has answered, and goes live under the name of what was done', async () => {
    const t = table(); t.paint(box(20, 20, 6, 4)); expect(t.go.ready).toBe(false); expect(await t.go.go('')).toBe(false);
    await asked(t); expect(t.go.words()).toMatchObject({ open: true, tone: 'good' }); expect(t.go.ready).toBe(true);
    const sent = t.session.document; expect(await t.go.go('')).toBe(true); expect(t.go.sending).toMatchObject({ words: 'River', count: 1 }); expect(t.session.undoName).toBeNull();
    t.arrive(sent); expect(t.go.follow()).toBe(true); expect(t.go.sending).toBeNull(); expect(t.session.changes).toEqual([]); expect(t.adapter.nameMap).toHaveBeenCalledWith(4, 'River');
    expect(t.session.news?.title).toBe('Live now. Everybody sees it'); expect(t.go.follow()).toBe(false);
  });

  it('keeps what is painted while a map is on its way for the next time', async () => {
    const t = table(); t.paint(box(20, 20, 6, 4)); await asked(t); const sent = t.session.document; await t.go.go('A pond'); t.paint(box(60, 60, 5, 5), 'second river');
    t.arrive(sent); t.go.follow(); expect(t.session.changes.map(({ name }) => name)).toEqual(['second river']); expect(t.session.undoName).toBe('second river');
  });

  it('never opens over something of a player, when a table is hidden, without an answer, or without the right', async () => {
    const harm = table({ ...EMPTY, world_chest: [{ id: 1n, spaceId: 0, tileX: 22, tileY: 22 }] }); harm.paint(box(20, 20, 6, 6)); await asked(harm);
    expect(harm.go.words()).toMatchObject({ open: false, name: '1 thing is in the way', tone: 'bad' }); expect(await harm.go.go('')).toBe(false); expect(harm.model.publish).not.toHaveBeenCalled();
    const { player_spawn: _hidden, ...seen } = EMPTY; void _hidden; const unseen = table(seen); unseen.paint(box(20, 20, 6, 6)); await asked(unseen); expect(unseen.go.ready).toBe(false);
    const silent = table(null); silent.paint(box(20, 20, 6, 6)); await asked(silent); expect(silent.go.words().value).toBe('No answer'); expect(silent.go.ready).toBe(false);
    const guest = table(); guest.world.role = 'content_editor'; guest.paint(box(20, 20, 6, 6)); await asked(guest); expect(guest.go.words().open).toBe(true); expect(guest.go.ready).toBe(false);
    guest.world.explicitScopes = ['map']; expect(guest.go.ready).toBe(true);
  });

  it('asks a second time when a place only looks wrong, and forgets that yes with the next stroke', async () => {
    const t = table(); t.session.lay({ kind: 'height', change: 1 }, [{ tileX: 40, tileY: 40 }], 'raise', 'raise'); await asked(t);
    expect(t.go.wrong!.length).toBeGreaterThan(0); expect(await t.go.go('')).toBe(false); expect(t.go.sure).toBe(true); expect(t.model.publish).not.toHaveBeenCalled();
    t.paint(box(60, 60, 5, 5)); await asked(t); expect(t.go.sure).toBe(false); expect(await t.go.go('')).toBe(false); expect(await t.go.go('')).toBe(true); expect(t.model.publish).toHaveBeenCalledOnce();
  });

  it('says why the world did not take it, and lets the hand go on', async () => {
    const t = table(); t.paint(box(20, 20, 6, 4)); await asked(t); t.model.publish.mockRejectedValueOnce(new Error('revision_conflict'));
    expect(await t.go.go('')).toBe(false); expect(t.go.sending).toBeNull(); expect(t.go.error).toBeTruthy(); expect(t.go.error).not.toContain('_'); expect(t.session.undoName).toBe('river');
  });

  it('refuses a changed painted forest square in plain words naming the place and keeps the draft', async () => {
    const t = table(); t.paint(box(20, 20, 6, 4)); await asked(t);
    t.model.publish.mockRejectedValueOnce(new Error('terrain_picture_missing_wood:10,6'));
    expect(await t.go.go('')).toBe(false);
    expect(t.go.sending).toBeNull();
    expect(t.go.error).toContain('painted forest around 168, 104');
    expect(t.go.error).toContain('trees have to be painted first');
    expect(t.session.changes).toHaveLength(1);
    expect(t.session.undoName).toBe('river');
  });
});

describe('when somebody else went live first', () => {
  it('puts mine on top of theirs, and asks the world again', async () => {
    const t = table(); t.paint(box(20, 20, 6, 4)); await asked(t); const theirs = river(flat(4), box(60, 60, 5, 5)); t.other(theirs); t.go.follow();
    expect(t.go.overtaken).toBe(true); expect(t.go.ready).toBe(false); await t.go.putOnTop();
    expect(t.go.overtaken).toBe(false); expect(t.session.changes.map(({ name }) => name)).toEqual(['river']); expect(t.session.document.cells['22,22']?.biome).toBe('freshwater'); expect(t.session.document.cells['62,62']?.biome).toBe('freshwater');
    expect(t.go.ready).toBe(false); await asked(t); expect(t.go.ready).toBe(true);
  });
  it('reads the map mine began on from the world after a new visit, and keeps mine when it is gone', async () => {
    const t = table(); t.paint(box(20, 20, 6, 4)); t.other(river(flat(4), box(60, 60, 5, 5)));
    const later = new MapGoLive(t.session, () => t.adapter as never, () => null, () => undefined); await later.putOnTop(); expect(t.adapter.previousMapDocument).toHaveBeenCalledWith('3'); expect(later.error).toBeNull(); expect(t.session.document.cells['62,62']?.biome).toBe('freshwater');
    const lost = table(); lost.paint(box(20, 20, 6, 4)); lost.other(river(flat(4), box(60, 60, 5, 5))); lost.adapter.previousMaps.mockResolvedValue({ live: 4, maps: [], more: false });
    const without = new MapGoLive(lost.session, () => lost.adapter as never, () => null, () => undefined); await without.putOnTop(); expect(without.error).toContain('no longer kept'); expect(lost.session.changes).toHaveLength(1);
  });
});

describe('the maps before', () => {
  it('brings one back at once when the world still has all of it', async () => {
    const t = table(); expect(await t.go.bringBack(old)).toBe('live'); expect(t.adapter.bringBackMap).toHaveBeenCalledWith('1', 3); expect(t.adapter.nameMap).toHaveBeenCalledWith(4, 'Map 1 brought back');
  });
  it('lays an older one out as a change of mine when the pictures have changed since', async () => {
    const t = table(); t.other(t.session.document); expect(await t.go.bringBack({ ...old, state: 'rebuild' })).toBe('waiting'); expect(t.adapter.bringBackMap).not.toHaveBeenCalled(); expect(t.session.changes.map(({ name }) => name)).toEqual(['bring back map 1']);
  });
  it('never throws my own changes away for it', async () => { const t = table(); t.paint(box(20, 20, 6, 4)); expect(await t.go.bringBack(old)).toBe('failed'); expect(t.adapter.bringBackMap).not.toHaveBeenCalled(); });
});

it('tells how far a map is, always onwards', () => {
  const shares = [wayToTheWorld({ phase: 'predicting' } as never, 0), wayToTheWorld({ phase: 'materialising' } as never, 1), wayToTheWorld({ phase: 'materialising' } as never, 60), wayToTheWorld({ phase: 'verifying' } as never, 61), wayToTheWorld({ phase: 'uploading', done: 1, total: 2 } as never, 62), wayToTheWorld({ phase: 'committing' } as never, 63)].map(({ share }) => share);
  expect([...shares].sort((a, b) => a - b)).toEqual(shares); expect(shares.at(-1)).toBeLessThan(1);
});
