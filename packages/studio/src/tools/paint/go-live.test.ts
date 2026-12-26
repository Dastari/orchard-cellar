import { MAP_CHANGE_TABLES, type MapChangeRowTables } from '@orchard/engine';
import { createEmptyMapDocument, plantedFruitTreeId, migrateMapDocumentV2, normalizeMapDocumentV3, serializeMapDocumentV3, TerrainStroke, type ContentRegistry, type MapDocumentV3, type MapPoint } from '@orchard/sim';
import { describe, expect, it, vi } from 'vitest';
import type { StudioPreviousMap } from '../../shell/studio-connection.js';
import type { MapEditorController } from '../map/editor-controller.js';
import type { MapEditorModel } from '../map/model.js';
import type { MapEditorRenderer } from '../map/editor-renderer.js';
import { LAND_SETS, landPanel } from './land-brush.js';
import { UiRoot } from '@orchard/ui/studio';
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
    undo: () => { mine = base; },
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

describe('painting a land at the desk', () => {
  it('offers the nine outdoor lands and can limit a snow stroke to a single part', () => {
    expect(LAND_SETS.map(set => set.name)).toEqual(['Meadow', 'Forest', 'Heath', 'Snow', 'Swamp', 'Jungle', 'Mushrooms', 'Desert', 'Ash land']);
    const { session } = table();
    session.chooseSet('land-snow');
    const brush = session.land!;
    const root = new UiRoot({ scale: 1, label: 'Test' }); root.resize(640, 360);
    root.mount(landPanel(brush, 'Snow', 360, () => undefined)); root.arrange();
    const controls = root.entries().map(entry => entry.element.id);
    for (const part of brush.enabled) expect(controls).toContain('map.land.tick.' + part);
    expect(controls).toContain('map.land.belt');
    const column = root.entries().filter(({ element }) => element.id?.startsWith('map.land.part.'));
    expect(column).toHaveLength(5);
    expect(new Set(column.map(({ element }) => element.rect.x)).size).toBe(1);
    brush.enabled.clear(); brush.enabled.add('ground'); brush.choices.set('ground', 'snow'); brush.belt = 0;
    const lay = session.brushSettings(session.set!, 0);
    expect(lay).toMatchObject({ kind: 'land', land: 'snow', belt: 0 });
    expect(brush.settings().parts).toEqual({ ground: 'snow' });
    session.lay(lay, box(20, 20, 1, 1), 'snow');
    expect(session.document.cells['20,20']?.parts).toEqual(expect.arrayContaining([{ slot: 'belt', family: '0' }, { slot: 'land', family: 'snow' }]));
    expect(session.document.cells['19,20']?.parts).toContainEqual({ slot: 'belt', family: '0' });
  });
  it('changes wild trees with the ground in one undo, preserving planted trees and trees in the belt', () => {
    const { session } = table(), before = session.document;
    session.chooseSet('land-snow');
    session.known = [
      { id: '7', tileX: 20, tileY: 20, tree: true, kind: 'resource:tree_oak' },
      { id: String(plantedFruitTreeId(0, 21, 20)), tileX: 21, tileY: 20, tree: true, kind: 'tree_apple' },
      { id: '8', tileX: 22, tileY: 20, tree: true, kind: 'tree_oak' },
    ];
    session.lay(session.land!.settings(), box(20, 20, 2, 1), 'snow');
    expect(session.document.resourcePlacements).toMatchObject([{ id: '7', kind: 'tree_spruce' }]);
    expect(session.changes).toHaveLength(1);
    session.undo(); expect(session.document).toBe(before);
    session.chooseSet('land-desert');
    expect(session.land!.options('wood')).toHaveLength(1);
    session.lay(session.land!.settings(), box(20, 20, 2, 1), 'desert');
    expect(session.document.resourcePlacements).toMatchObject([{ id: '7', kind: expect.stringMatching(/^tree_(palm|acacia)$/u) }]);
  });
  it('limits the step brush and can level from a sample or an explicit height', () => {
    const { session } = table();
    session.chooseSet('lower'); session.adjustHeight(12);
    expect(session.brushSettings(session.set!, 3)).toMatchObject({ change: -8 });
    session.chooseSet('level'); expect(session.brushSettings(session.set!, 3)).toMatchObject({ elevation: 3 });
    session.adjustHeight(2); expect(session.brushSettings(session.set!, 3)).toMatchObject({ elevation: 2 });
  });
});

describe('from "I am done" to "everybody sees it"', () => {
  it('stays shut until the world has answered, and goes live under the name of what was done', async () => {
    const t = table(); t.paint(box(20, 20, 6, 4)); expect(t.go.ready).toBe(false); expect(await t.go.go('')).toBe(false);
    await asked(t); expect(t.go.words()).toMatchObject({ open: true, tone: 'good' }); expect(t.go.ready).toBe(true);
    const sent = t.session.document; expect(await t.go.go('')).toBe(true); expect(t.go.sending).toMatchObject({ words: 'River', count: 1 }); expect(t.session.undoName).toBeNull();
    t.arrive(sent); expect(t.go.follow()).toBe(true); expect(t.go.sending).toBeNull(); expect(t.session.changes).toEqual([]); expect(t.adapter.nameMap).toHaveBeenCalledWith(4, 'River');
    expect(t.session.news?.title).toBe('Live now. Everybody sees it'); expect(t.go.follow()).toBe(false);
  });

  it('requires consent to repaint the island and forgets consent when the draft changes', async () => {
    const t = table();
    t.paint(box(20, 20, 6, 4)); await asked(t);
    t.model.publish.mockRejectedValueOnce(new Error('island_new_look_not_confirmed:0,0,31,31,4'));
    expect(await t.go.go('')).toBe(false);
    const shown = t.go.island!;
    expect(shown.at).toEqual({ tileX: 15, tileY: 15 });
    await asked(t); expect(await t.go.go('')).toBe(false);
    expect(t.model.publish).toHaveBeenCalledOnce();
    t.go.approveIsland(shown);
    t.model.publish.mockRejectedValueOnce(new Error('revision_conflict'));
    await t.go.go('');
    expect(t.model.publish).toHaveBeenLastCalledWith([shown.id]);
    t.paint(box(32, 32, 3, 3)); await asked(t); t.go.approveIsland(shown);
    await t.go.go(''); expect(t.model.publish).toHaveBeenLastCalledWith([]);
  });

  it('takes back only the confirmed publication and redoes it as another checked map', async () => {
    const t = table();
    t.paint(box(20, 20, 6, 4)); await asked(t);
    const sent = t.session.document;
    await t.go.go('pond'); t.arrive(sent); t.go.follow();
    const last = t.go.published.map!;
    expect(last).toEqual({ revision: 4, again: false });
    await t.go.undo(last);
    expect(t.adapter.bringBackMap).toHaveBeenCalledWith('3', 4);
    t.arrive(flat(3)); t.model.reloadLatest();
    expect(t.go.published.map).toEqual({ revision: 5, again: true });
    t.adapter.previousMaps.mockResolvedValue({ live: 5, maps: [{ ...old, id: '98', revision: 4 }], more: true });
    await t.go.undo(t.go.published.map!);
    expect(t.adapter.bringBackMap).toHaveBeenLastCalledWith('98', 5);
    expect(t.go.published.map).toEqual({ revision: 6, again: false });
  });

  it('refuses a later head, a draft started during lookup and a new obstruction', async () => {
    const t = table(), last = t.go.published.map = { revision: 3, again: false };
    t.adapter.previousMaps.mockResolvedValueOnce({ live: 4, maps: [old], more: false });
    await t.go.undo(last);
    expect(t.session.news?.words).toContain('Somebody else');
    const listed = { live: 3, maps: [{ ...old, revision: 2 }], more: false };
    t.adapter.previousMaps.mockResolvedValue(listed);
    t.adapter.bringBackMap.mockRejectedValueOnce(new Error('map_player_blocked'));
    await t.go.undo(last);
    expect(t.session.news?.state).toBe('refused');
    expect(t.go.published.map).toBe(last);
    const pending = t.go.undo(last);
    t.paint(box(30, 30, 3, 3));
    await pending;
    expect(t.adapter.bringBackMap).toHaveBeenCalledOnce();
    expect(t.session.news?.words).toContain('draft');
    expect(t.session.changes).toHaveLength(1);
    expect(await t.go.bringBack(old, 2)).toBe('failed');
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
