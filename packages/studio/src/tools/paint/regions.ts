import { deckLayer, mapPrivateRegionAt, mapRegionAt, mapRegionTileCount, normalizeMapDocumentV3, settleMapRegions, terrainBrush, type MapDocumentV3, type MapPoint, type MapRegion, type MapRegionKind } from '@orchard/sim';
import { privateLandWithoutWayOut } from '@orchard/engine';
import { deckView } from '@orchard/engine/deck-view';
import { CanvasTextEditor } from '@orchard/ui/studio';
import { drawPaintRegions, drawPaintTiles, paintTileCorner, type PaintView } from '../map/paint-overlays.js';
import { mapPrivateLine } from './regions-panel.js';
import { PRIVATE_LINE_COLOURS, REGION_COLOURS } from '../map/spatial-colours.js';
import { deckOver, eraseRegions, landWithoutRegion, levelOf, mergeRegions, paintRegion, regionFill, REGION_FILL_LIMIT, regionId, regionMiddle, regionNameFault, regionOwners, regionParent, regionsOf, removeRegion, type LandWithoutRegion, type RegionLevel } from './regions-edit.js';
import { paintBox, paintLine, type MapPaintSession } from './session.js';

export const REGION_SHAPES = [
  { id: 'brush', name: 'Brush', key: 'b' }, { id: 'line', name: 'Line', key: 'l' }, { id: 'box', name: 'Box', key: 'r' }, { id: 'fill', name: 'Fill', key: 'f' }, { id: 'pick', name: 'Pick', key: 'i' }, { id: 'rub', name: 'Rub out', key: 'e' },
] as const;
export type RegionShape = typeof REGION_SHAPES[number]['id'];
export const KIND_WORDS: Readonly<Record<MapRegionKind, string>> = { island: 'Island', region: 'Region', place: 'Place', private: 'Private' };

/** The hand that gives the land its names. The map screen lends it the session, and with it undo, compare and publish. */
export class RegionHand {
  chosen: string | null = null; shape: RegionShape = 'brush'; /** Waits for the one that goes into the chosen one. */ merging = false; /** The second yes to taking a name away. */ sure = false;
  naming: { readonly editor: CanvasTextEditor; readonly own: string | null; kind: MapRegionKind; fault: string | null } | null = null;
  #stroke: { readonly level: RegionLevel; readonly tiles: Set<number>; readonly start: MapPoint; last: MapPoint; readonly shown: Uint16Array; readonly ink: number; /** The height of the deck it began on. */ readonly plane: number | undefined } | null = null;
  constructor(readonly session: MapPaintSession, readonly refresh: () => void) {}

  get regions(): readonly MapRegion[] { return regionsOf(this.session.document); }
  get region(): MapRegion | undefined { return this.regions.find(({ id }) => id === this.chosen); }
  get level(): RegionLevel { return (this.region && levelOf(this.region)) ?? 'region'; }
  #at(tile: MapPoint, level?: RegionLevel): MapRegion | null { return level === 'private' || level === 'raised' ? mapPrivateRegionAt(this.regions, tile.tileX, tile.tileY, level === 'raised') : mapRegionAt(this.regions, tile.tileX, tile.tileY, level); }
  get busy(): boolean { return this.#stroke !== null; }
  /** The hand works up on a deck, where the picture of a tile lies higher than on the ground. A stroke stays at the height at which it began. */
  get raised(): boolean { return (this.#stroke?.level ?? this.level) === 'raised'; }
  get plane(): number | undefined { return this.#stroke?.plane; }
  cancel(): void { this.#stroke = null; }
  /** Leaves the tool or a half-done question. */
  rest(): void { this.#stroke = null; this.merging = this.sure = false; this.naming = null; }
  choose(id: string): void {
    if (this.merging && this.chosen !== null && id !== this.chosen) { this.merge(id); return; }
    this.rest(); this.chosen = this.chosen === id ? null : id; if (this.shape === 'pick') this.shape = 'brush'; this.session.news = null; this.refresh();
  }

  // ---------- names ----------
  startNaming(kind: MapRegionKind | null): void { const own = kind === null ? this.region : undefined; if (kind === null && !own) return; this.rest(); this.naming = { editor: new CanvasTextEditor({ value: own?.name ?? '', maxLength: 40, onChange: () => { if (this.naming?.fault) { this.naming.fault = null; this.refresh(); } } }), own: own?.id ?? null, kind: own?.kind ?? kind!, fault: null }; this.refresh(); }
  /** False when the name cannot be used. */
  finishNaming(): boolean {
    const { naming, regions, session } = this; if (!naming) return false; const name = naming.editor.snapshot().value.trim(), fault = regionNameFault(regions, name, naming.own ?? undefined); if (fault) { naming.fault = fault; this.refresh(); return false; }
    if (naming.own !== null) { const own = regions.find(({ id }) => id === naming.own); if (own && own.name !== name) this.#keep(regions.map(region => region === own ? { ...region, name } : region), `new name ${name}`, own); this.rest(); this.refresh(); return true; }
    const parentId = regionParent(regions, this.region, naming.kind); if (naming.kind === 'place' && parentId === undefined) { naming.fault = 'Choose the region it lies in first.'; this.refresh(); return false; }
    const used = new Set(regions.map(({ color }) => color)), color = REGION_COLOURS.find(entry => !used.has(entry)) ?? REGION_COLOURS[regions.length % REGION_COLOURS.length]!, id = regionId(regions, name);
    this.#keep([...regions, { id, name, kind: naming.kind, ...(parentId === undefined ? {} : { parentId }), ...(naming.kind === 'island' ? {} : { color }), rows: [] }], `new ${naming.kind} ${name}`); this.rest(); this.chosen = id; this.shape = 'brush';
    session.news = { state: 'ready', title: `${name} is on the list`, words: naming.kind === 'island' ? 'New regions belong to it while it is chosen.' : naming.kind === 'private' ? 'Paint where it lies. Who may be there, and when, is in World tables under Private areas.' : 'Now paint where it lies.' }; this.refresh(); return true;
  }
  remove(): void {
    const { region, regions } = this; if (!region) return; if (!this.sure) { this.sure = true; this.refresh(); return; }
    this.#keep(removeRegion(regions, region.id), `taking away ${region.name || 'an island'}`, region); this.rest(); this.chosen = null; this.refresh();
  }
  /** A private area is on the ground, or up on the deck over it. */
  lift(up: boolean): void {
    const { region, regions } = this; if (region?.kind !== 'private' || (region.deck === true) === up) return;
    const next: MapRegion = up ? { ...region, deck: true } : (Object.fromEntries(Object.entries(region).filter(([key]) => key !== 'deck')) as unknown as MapRegion);
    this.#keep(settleMapRegions(regions.map(other => other === region ? next : other), new Set([region.id])), `${region.name} ${up ? 'on the deck' : 'on the ground'}`, region); this.refresh();
  }
  /** Whether everybody who stands in the private area can walk out of it. It returns a tile from which nobody can. */
  lookForWaysOut(): MapPoint | null {
    const { region, session } = this; if (region?.kind !== 'private') return null;
    // Whoever paints for a deck may paint past it. Nobody can be there.
    const beside = region.deck !== true ? [] : region.rows.flatMap(([tileY, ...spans]) => spans.flatMap((from, at) => at % 2 === 1 ? [] : Array.from({ length: spans[at + 1]! - from + 1 }, (_, step) => ({ tileX: from + step, tileY: tileY! })))).filter(({ tileX, tileY }) => deckOver(session.document, tileX, tileY) === undefined);
    if (beside.length > 0 && beside.length === mapRegionTileCount(region)) { session.news = { state: 'needs', title: `There is no deck under ${region.name}`, words: 'Build the deck there, or put the area on the ground.' }; this.refresh(); return beside[0]!; }
    const caught = privateLandWithoutWayOut(session.document, region), many = caught.length;
    session.news = many === 0 ? { state: 'ready', title: `Everybody gets out of ${region.name}`, words: `Every tile one can stand on has a way out on foot.${beside.length === 0 ? '' : ` ${beside.length} ${beside.length === 1 ? 'tile lies' : 'tiles lie'} beside the deck, where nobody stands.`}` }
      : { state: 'refused', title: `Nobody gets out of ${many} ${many === 1 ? 'tile' : 'tiles'}`, words: `Give ${region.name} a way out there, or leave those tiles out of it. The map shows the first one.` };
    this.refresh(); return caught[0] ?? null;
  }
  merge(from: string): void {
    const { region, session } = this, other = this.regions.find(({ id }) => id === from); this.merging = false; if (!region || !other) return;
    const next = mergeRegions(session.document, region.id, from);
    if (next === this.regions) session.news = { state: 'refused', title: 'These two do not go together', words: 'An island joins an island, a region a region, and a place another place of the same region.' };
    else { this.#keep(next, `${other.name} into ${region.name}`, other); session.news = { state: 'ready', title: `${other.name} is part of ${region.name} now` }; } this.refresh();
  }
  #keep(regions: readonly MapRegion[], name: string, at?: MapRegion, tiles = 0, spot?: MapPoint): void {
    const { session } = this, from = session.document; if (regions === regionsOf(from)) return;
    session.change(normalizeMapDocumentV3({ ...from, revision: from.revision + 1, regions }), { name, regions: true, tiles, at: spot ?? (at ? regionMiddle(at) : null) ?? session.hover ?? session.changes.at(-1)?.at ?? { tileX: Math.floor(from.width / 2), tileY: Math.floor(from.height / 2) } });
  }

  // ---------- the hand on the map ----------
  press(tile: MapPoint, pick = false): void {
    const { session, region, level, shape } = this, document = session.document; session.news = null; this.sure = false;
    if (pick || shape === 'pick' || this.merging) { const there = this.#at(tile, this.merging || level === 'private' || level === 'raised' ? level : undefined); if (there && this.merging) this.merge(there.id); else if (there) { if (this.chosen !== there.id) this.choose(there.id); this.shape = 'brush'; } else session.news = { state: 'needs', title: 'This land has no name yet' }; this.refresh(); return; }
    if (shape !== 'rub' && (!region || region.kind === 'island')) { session.news = { state: 'needs', title: 'Choose a region first', words: region ? 'An island is only a name. Its regions hold the land.' : 'Press one in the list, or make a new one.' }; this.refresh(); return; }
    if (shape === 'fill') { const tiles = regionFill(document, tile, level); if (tiles) this.#paint(tiles, level, tile); else session.news = { state: 'refused', title: 'That is too much for one go', words: `Fill stops at ${REGION_FILL_LIMIT} tiles. Close the edge with a line first.` }; this.refresh(); return; }
    this.#stroke = { level, tiles: new Set(), start: tile, last: tile, shown: regionOwners(document)[level].slice(), ink: shape === 'rub' ? 0 : this.regions.findIndex(({ id }) => id === region!.id) + 1, plane: level === 'raised' ? deckOver(document, tile.tileX, tile.tileY)?.height : undefined }; this.#add([tile]);
  }
  drag(tile: MapPoint): void {
    const stroke = this.#stroke; if (!stroke || tile.tileX === stroke.last.tileX && tile.tileY === stroke.last.tileY) return; const from = stroke.last; stroke.last = tile;
    if (this.shape === 'brush' || this.shape === 'rub') { this.#add(paintLine(from, tile)); return; }
    // A line or a box is a new shape at every move.
    stroke.tiles.clear(); stroke.shown.set(regionOwners(this.session.document)[stroke.level]); this.#add(this.shape === 'line' ? paintLine(stroke.start, tile) : paintBox(stroke.start, tile), this.shape === 'box');
  }
  #add(points: readonly MapPoint[], exact = false): void {
    const stroke = this.#stroke!, { document, size } = this.session, { region } = regionOwners(document), parent = stroke.level === 'place' && stroke.ink > 0 ? this.regions.findIndex(({ id }) => id === this.region?.parentId) + 1 : 0;
    for (const point of points) for (const { tileX, tileY } of exact ? [point] : terrainBrush(point, size)) {
      if (tileX < 0 || tileY < 0 || tileX >= document.width || tileY >= document.height) continue; const at = tileY * document.width + tileX; if (parent > 0 && region[at] !== parent) continue; stroke.tiles.add(at); stroke.shown[at] = stroke.ink;
    }
  }
  release(): void { const stroke = this.#stroke; this.#stroke = null; if (stroke) this.#paint(stroke.tiles, stroke.level, stroke.start); this.refresh(); }
  #paint(tiles: ReadonlySet<number>, level: RegionLevel, spot: MapPoint): void {
    const { session, region } = this, rub = this.shape === 'rub'; if (tiles.size === 0) { if (region?.kind === 'place') session.news = { state: 'needs', title: 'A place stays inside its region', words: 'Paint the region there first.' }; return; }
    this.#keep(rub ? eraseRegions(session.document, level, tiles) : paintRegion(session.document, region!.id, tiles), rub ? 'rubbing out names' : region!.name, undefined, tiles.size, spot);
  }

  // ---------- how it looks ----------
  draw(context: CanvasRenderingContext2D, view: PaintView, document: MapDocumentV3 = this.session.document, quiet = false): void {
    const regions = regionsOf(document), grids = regionOwners(document), colors = regions.map(({ color, kind, id }) => kind === 'private' ? PRIVATE_LINE_COLOURS[mapPrivateLine((globalThis as { mapTrial?: { frame: { map: never } } }).mapTrial?.frame.map ?? null, id)].line : color), stroke = quiet ? null : this.#stroke, chosen = quiet ? 0 : regions.findIndex(({ id }) => id === this.chosen) + 1, { width, height } = document;
    drawPaintRegions(context, view, { width, height, owner: stroke?.level === 'region' ? stroke.shown : grids.region, colors, chosen });
    drawPaintRegions(context, view, { width, height, owner: stroke?.level === 'place' ? stroke.shown : grids.place, colors, chosen });
    // Both levels show at once, each at its own height. While one of them is painted the other is only an outline.
    const decks = view.terrain === null ? undefined : deckView(view.terrain, deckLayer(document.decks)), up: PaintView = decks === undefined ? view : { ...view, terrain: decks.terrain }, hand = quiet || this.region?.kind !== 'private' ? null : this.level;
    for (const layer of ['private', 'raised'] as const) drawPaintRegions(context, layer === 'raised' ? up : view, { width, height, owner: stroke?.level === layer ? stroke.shown : grids[layer], colors, chosen, wash: hand === null || hand === layer });
    if (quiet || this.session.hover === null || this.shape === 'pick' || this.merging) return;
    drawPaintTiles(context, this.raised ? up : view, this.shape === 'fill' ? [this.session.hover] : terrainBrush(this.session.hover, this.session.size), this.shape === 'rub' ? 'bad' : 'hand');
  }
  names(view: PaintView, document: MapDocumentV3 = this.session.document): { text: string; at: { x: number; y: number }; chosen: boolean }[] {
    // From far away the places would lie on the names of their regions.
    const decks = view.terrain === null ? undefined : deckView(view.terrain, deckLayer(document.decks));
    return regionsOf(document).flatMap(region => { const at = region.kind === 'island' || region.kind === 'place' && view.camera.zoom < 1 ? null : regionMiddle(region); if (!at) return []; const { x, y, size } = paintTileCorner(region.deck === true && decks !== undefined ? { ...view, terrain: decks.terrain } : view, at.tileX, at.tileY); return [{ text: region.name, at: { x: x + size / 2, y: y + size / 2 }, chosen: region.id === this.chosen }]; });
  }
  /** What the tile under the hand is called. */
  words(tile: MapPoint): readonly string[] { const { regions } = this, place = mapRegionAt(regions, tile.tileX, tile.tileY, 'place'), region = mapRegionAt(regions, tile.tileX, tile.tileY, 'region'); const kept = ([[false, 'private'], [true, 'private, up on the deck']] as const).flatMap(([deck, word]) => { const area = mapPrivateRegionAt(regions, tile.tileX, tile.tileY, deck); return area ? [`${area.name}: ${word}`] : []; });
    return [...kept, ...(region ? [...(place ? [place.name] : []), region.name] : ['No name yet'])]; }

  #bare: { readonly cells: MapDocumentV3['cells']; readonly regions: readonly MapRegion[]; readonly found: LandWithoutRegion | null } | null = null; #looking = false;
  /** Land that nobody has named. Looking takes a moment, so it follows a change and never holds a stroke up. */
  bare(): LandWithoutRegion | null {
    const { document } = this.session, { regions } = this; if (this.#bare?.cells === document.cells && this.#bare.regions === regions) return this.#bare.found;
    if (!this.#looking) { this.#looking = true; setTimeout(() => { this.#looking = false; if (this.busy) return; const now = this.session.document; this.#bare = { cells: now.cells, regions: regionsOf(now), found: landWithoutRegion(now) }; this.refresh(); }, 250); } return this.#bare?.found ?? null;
  }
}
