import { answerTo, areaLine, deckLayer, mapRegionAt, mapRegionTileCount, terrainBrush, type LandAreaEdge, type MapPoint, type MapRegion, type PrivateAreaDefinition } from '@orchard/sim';
import { privateLandWithoutWayOut } from '@orchard/engine';
import { deckView } from '@orchard/engine/deck-view';
import { ui, uiFixed, type UiElement } from '@orchard/ui/studio';
import { drawPaintRegions, drawPaintTiles, drawPrivateEdge, paintTileCorner, type PaintView } from '../map/paint-overlays.js';
import { PRIVATE_LINE_COLOURS } from '../map/spatial-colours.js';
import { freshWord } from './content-session.js';
import { gameCanOpen } from './embedded-tools.js';
import { landLook, landOf, landWalker, onLand, rowsOfTiles, strokeLand, withLand, withWayOut, type LandRows, type LandShape } from './private-land.js';
import { PRIVATE_ANSWERS, PrivatePanel, privateWelcome, type PrivatePanelHost } from './private-panel.js';
import { freshPrivateRow, keepPrivateRow, privateChoices, privateInShort, privateRowsOf, tilesOfRows } from './private-rows.js';
import { deckOver, REGION_FILL_LIMIT, regionMiddle } from './regions-edit.js';
import type { MapScreen } from './map-screen.js';

const wide = { width: 'grow' } as const;
/** The hand that makes a part of the land private. The tiles are kept in the rule itself, which is content: so tiles and rule are one step of one draft,
 * they go live together or not at all, and undo takes back both. The map is not touched. */
export class PrivateLand {
  readonly panel: PrivatePanel = new PrivatePanel(() => this.host()); /** The Regions tool shows the private areas instead of the names. */ open = false;
  chosen: string | null = null; shape: LandShape = 'brush'; /** Paints up on a deck. */ up = false; /** The next press takes the shape of the region there. */ taking = false; /** The next press is where people end up. */ pointing = false;
  /** Tiles nobody gets out of, from the last look. */ caught: readonly MapPoint[] = [];
  /** Where to go when the place has been pointed at: a room asked for it. */ #after: (() => void) | null = null;
  #fresh: PrivateAreaDefinition | null = null; #stroke: { readonly path: MapPoint[]; readonly plane: number | undefined; shown: LandRows } | null = null;
  #others: { readonly key: readonly unknown[]; readonly grids: readonly [Uint16Array, Uint16Array] } | null = null; #seen: { readonly key: readonly unknown[]; readonly edges: readonly LandAreaEdge<PrivateAreaDefinition>[] } | null = null;
  constructor(readonly screen: MapScreen) {}

  get #session() { return this.screen.app.talk.session; }
  get writable(): boolean { const { app } = this.screen; return app.roomEditor.writable && gameCanOpen(app, '/author/rooms'); }
  get busy(): boolean { return this.#stroke !== null; }
  get raised(): boolean { return this.up && !this.pointing && !this.taking; }
  get plane(): number | undefined { return this.#stroke?.plane; }
  cancel(): void { this.#stroke = null; }
  rest(): void { this.#stroke = null; this.#fresh = null; this.chosen = null; this.taking = this.pointing = this.up = false; this.caught = []; this.#after = null; this.panel.rest(); }
  /** One step back, as Escape does it. False: there was nothing to leave. */
  back(): boolean { if (this.busy) this.cancel(); else if (this.pointing || this.taking) this.pointing = this.taking = false; else if (this.chosen !== null) this.rest(); else return false; return true; }
  show(on: boolean): void { this.rest(); this.open = on; if (on) setTimeout(() => { landWalker(this.screen.session.document); }, 60); this.screen.session.news = null; this.screen.app.refresh(); }
  choose(id: string | null): void {
    this.rest(); this.chosen = id; const row = this.row(), { document } = this.screen.session; this.up = row !== null && landOf(document, row, false).length === 0 && landOf(document, row, true).length > 0;
    if (this.shape === 'pick') this.shape = 'brush'; this.screen.session.news = null; this.screen.app.refresh();
  }
  /** A room has no place of its own to lead people to: one points at it here. */
  pointFor(id: string, after: () => void): void { this.open = true; this.choose(id); this.pointing = true; this.#after = after; }

  rows(): readonly PrivateAreaDefinition[] { return privateRowsOf(this.#session).filter(onLand); }
  row(): PrivateAreaDefinition | null { return privateRowsOf(this.#session).find(({ id }) => id === this.chosen) ?? (this.#fresh?.id === this.chosen ? this.#fresh : null); }

  /** A new area, and with a region whose shape it takes: the region stays on the map as it was. */
  create(from?: MapRegion): void {
    const session = this.#session; if (!session) return; this.rest(); this.open = true; const fresh = freshPrivateRow(session.definitions, from?.name.slice(0, 40) || 'the yard', [], []); this.#fresh = fresh; this.chosen = fresh.id;
    if (from) { this.up = from.deck === true; this.#take(fresh, from); } else this.screen.session.news = { state: 'needs', title: 'Paint where it lies', words: 'Or take the shape of a region that is there.' }; this.shape = this.shape === 'rub' || this.shape === 'pick' ? 'brush' : this.shape; this.screen.app.refresh();
  }
  #take(row: PrivateAreaDefinition, { rows, name }: MapRegion): void {
    const { document } = this.screen.session, held = new Set([...tilesOfRows(landOf(document, row, this.up)), ...tilesOfRows(rows)].map(({ tileX, tileY }) => tileY * document.width + tileX));
    this.taking = false; if (held.size > 0) this.#write(`the shape of ${name}`, withLand(document, row, this.up, rowsOfTiles(document, held)));
  }
  #write(name: string, row: PrivateAreaDefinition, more = false): void {
    const { session, app } = this.screen, content = this.#session; if (!content || !this.writable) return; this.caught = []; let next = withWayOut(session.document, row);
    // A new one is called in the list of the world as its owner is called: by the name it has when it gets its first tile.
    const born = this.#fresh?.id === row.id && !content.definitions.has(row.id); if (born && next.places.length > 0) { next = { ...next, id: freshWord(next.name.replace(/^the /iu, ''), word => content.definitions.has(`private_area:${word}`), 'private_area:') as PrivateAreaDefinition['id'] }; this.chosen = next.id; }
    if (keepPrivateRow(content, name, next, more)) { if (born || next.places.length === 0) this.#fresh = { ...next, places: [] }; } else session.news = { state: 'refused', title: 'That cannot be', words: content.error ?? '' };
    app.refresh();
  }

  // ---------- the hand on the map ----------
  press(tile: MapPoint, pick = false): void {
    const { session, app } = this.screen, { document } = session, row = this.row(); session.news = null; this.caught = [];
    if (this.pointing && row) {
      if ([false, true].some(up => tilesOfRows(landOf(document, row, up)).some(({ tileX, tileY }) => tileX === tile.tileX && tileY === tile.tileY))) { session.news = { state: 'needs', title: 'That is inside again', words: 'Press a tile outside of it.' }; app.refresh(); return; }
      this.pointing = false; const after = this.#after; this.#after = null; this.#write('where one ends up', { ...row, out: { tileX: tile.tileX, tileY: tile.tileY } }); after?.(); return;
    }
    if (this.taking && row) { const regions = document.regions ?? [], there = mapRegionAt(regions, tile.tileX, tile.tileY, 'place') ?? mapRegionAt(regions, tile.tileX, tile.tileY, 'region'); if (there) this.#take(row, there); else { session.news = { state: 'needs', title: 'This land has no name yet', words: 'Press a region or a place.' }; app.refresh(); } return; }
    if (row === null || pick || this.shape === 'pick') { const there = this.at(tile); if (there) this.choose(there.id); else { session.news = { state: 'needs', title: 'Everybody may be here', words: 'Choose an area in the list, or make a new one.' }; app.refresh(); } return; }
    if (!this.writable) return; this.panel.looking = false;
    if (this.shape === 'fill') { this.#paint(row, [tile]); return; }
    this.#stroke = { path: [tile], plane: this.up ? deckOver(document, tile.tileX, tile.tileY)?.height : undefined, shown: [] }; this.#show();
  }
  drag(tile: MapPoint): void { const last = this.#stroke?.path.at(-1); if (!last || last.tileX === tile.tileX && last.tileY === tile.tileY) return; this.#stroke!.path.push(tile); this.#show(); }
  release(): void { const stroke = this.#stroke, row = this.row(); this.#stroke = null; if (stroke && row) this.#paint(row, stroke.path); this.screen.app.refresh(); }
  /** The tiles as they will be while the stroke is under way. */
  #show(): void { const stroke = this.#stroke!, { document, size } = this.screen.session, row = this.row(), tiles = row && strokeLand(document, landOf(document, row, this.up), this.up, stroke.path, this.shape, size); if (tiles) stroke.shown = rowsOfTiles(document, tiles); }
  #paint(row: PrivateAreaDefinition, path: readonly MapPoint[]): void {
    const { session, app } = this.screen, { document, size } = session, before = landOf(document, row, this.up), tiles = strokeLand(document, before, this.up, path, this.shape, size);
    if (tiles === null) { session.news = { state: 'refused', title: 'That is too much for one go', words: `Fill stops at ${REGION_FILL_LIMIT} tiles. Close the edge with a line first.` }; app.refresh(); return; }
    const rows = rowsOfTiles(document, tiles); if (JSON.stringify(rows) !== JSON.stringify(before)) this.#write(`${this.shape === 'rub' ? 'rubbing out' : 'painting'} ${row.name}`, withLand(document, row, this.up, rows)); else app.refresh();
  }
  /** The area on a tile: of several the smallest, for a store room lies in a yard. */
  at({ tileX, tileY }: MapPoint, up = this.up): PrivateAreaDefinition | null {
    const { document } = this.screen.session, size = (row: PrivateAreaDefinition) => mapRegionTileCount({ rows: landOf(document, row, up) });
    return this.rows().filter(row => landOf(document, row, up).some(([y, ...spans]) => y === tileY && spans.some((from, at) => at % 2 === 0 && tileX >= from && tileX <= spans[at + 1]!))).sort((a, b) => size(a) - size(b))[0] ?? null;
  }
  words(tile: MapPoint): readonly string[] { return [false, true].flatMap(up => { const area = this.at(tile, up); return area ? [`${area.name}: ${PRIVATE_ANSWERS.find(({ id }) => id === area.answer)!.name.toLowerCase()}${up ? ', up on the deck' : ''}`] : []; }); }

  /** Whether everybody who stands in the area can walk out of it. The map goes to the first tile from which nobody can. */
  wayOut(): void {
    const { session, app } = this.screen, row = this.row(), { document } = session; if (!row) return; this.caught = [];
    const ground = landOf(document, row, false), deck = landOf(document, row, true), beside = tilesOfRows(deck).filter(({ tileX, tileY }) => deckOver(document, tileX, tileY) === undefined);
    if (ground.length + deck.length === 0) session.news = { state: 'needs', title: 'Paint where it lies first' };
    else if (deck.length > 0 && beside.length === tilesOfRows(deck).length) { session.news = { state: 'needs', title: `There is no deck under ${row.name}`, words: 'Build the deck there, or paint it on the ground.' }; this.screen.goTo(beside[0]!); }
    else {
      this.caught = [...ground.length > 0 ? privateLandWithoutWayOut(document, { rows: ground }) : [], ...deck.length > 0 ? privateLandWithoutWayOut(document, { rows: deck, deck: true }) : []]; const many = this.caught.length;
      session.news = many === 0 ? { state: 'ready', title: 'Everybody can get out', words: `Every tile one can stand on has a way out on foot.${beside.length === 0 ? '' : ` ${beside.length} ${beside.length === 1 ? 'tile lies' : 'tiles lie'} beside the deck, where nobody stands.`}` }
        : { state: 'refused', title: `Nobody gets out of ${many} ${many === 1 ? 'tile' : 'tiles'}`, words: 'Make a way out there, or rub those tiles out. The map shows the first one.' }; if (many > 0) this.screen.goTo(this.caught[0]!);
    }
    app.refresh();
  }

  // ---------- how it looks ----------
  /** Everybody else's areas in one grid for each level; the chosen one is drawn over them. */
  #grids(): readonly [Uint16Array, Uint16Array] {
    const { document } = this.screen.session, rows = this.rows(), key = [document, this.chosen, ...rows]; if (this.#others && this.#others.key.length === key.length && key.every((part, at) => part === this.#others!.key[at])) return this.#others.grids;
    const grids = [false, true].map(up => { const grid = new Uint16Array(document.width * document.height); rows.forEach((row, index) => { if (row.id !== this.chosen) this.#fill(grid, landOf(document, row, up), index + 1); }); return grid; }) as [Uint16Array, Uint16Array]; this.#others = { key, grids }; return grids;
  }
  #fill(grid: Uint16Array, rows: LandRows, ink: number): Uint16Array { const { width } = this.screen.session.document; for (const row of rows) for (let at = 1; at < row.length; at += 2) grid.fill(ink, row[0]! * width + row[at]!, row[0]! * width + row[at + 1]! + 1); return grid; }
  #own: { readonly rows: LandRows; readonly grid: Uint16Array } | null = null;
  #grid(rows: LandRows): Uint16Array { const { width, height } = this.screen.session.document; if (this.#own?.rows !== rows) this.#own = { rows, grid: this.#fill(new Uint16Array(width * height), rows, 1) }; return this.#own.grid; }
  #edges(row: PrivateAreaDefinition): readonly LandAreaEdge<PrivateAreaDefinition>[] {
    const { screen, panel } = this, registry = screen.app.roomEditor.registry(), { document } = screen.session, key = [registry, document, row, this.up, panel.eyes, panel.hour]; if (!registry) return [];
    if (this.#seen === null || key.some((part, at) => part !== this.#seen!.key[at])) this.#seen = { key, edges: landLook(registry, document, row, this.up, panel.hour, privateWelcome(panel.eyes, row.id)) }; return this.#seen.edges;
  }
  draw(context: CanvasRenderingContext2D, view: PaintView): void {
    const { session } = this.screen, { document } = session, { width, height } = document, row = this.row(), decks = view.terrain === null ? undefined : deckView(view.terrain, deckLayer(document.decks)), high: PaintView = decks === undefined ? view : { ...view, terrain: decks.terrain }, here = this.up ? high : view;
    if (row && this.panel.looking) { for (const edge of this.#edges(row)) drawPrivateEdge(context, edge.up ? high : view, areaLine(answerTo(edge.area, privateWelcome(this.panel.eyes, row.id))), edge); }
    else {
      const colors = this.rows().map(({ answer }) => PRIVATE_LINE_COLOURS[areaLine(answer)].line), grids = this.#grids();
      [view, high].forEach((level, up) => { drawPaintRegions(context, level, { width, height, owner: grids[up]!, colors, chosen: 0, wash: row === null || (up === 1) === this.up }); });
      if (row) { const other = landOf(document, row, !this.up), ink = [PRIVATE_LINE_COLOURS[areaLine(row.answer)].line]; if (other.length > 0) drawPaintTiles(context, this.up ? view : high, tilesOfRows(other), 'known', { dash: true }); drawPaintRegions(context, here, { width, height, owner: this.#grid(this.#stroke?.shown ?? landOf(document, row, this.up)), colors: ink, chosen: 1 }); }
    }
    if (row?.out && (row.out.space === undefined || row.out.space === 'space:island')) drawPaintTiles(context, view, [row.out], 'good'); if (this.caught.length > 0) drawPaintTiles(context, here, this.caught, 'bad');
    const { hover } = session; if (hover === null || row === null || this.panel.looking && !this.pointing && !this.taking || this.shape === 'pick' && !this.pointing) return;
    drawPaintTiles(context, this.raised ? high : view, this.pointing || this.taking || this.shape === 'fill' || this.shape === 'box' ? [hover] : terrainBrush(hover, session.size), this.shape === 'rub' && !this.pointing && !this.taking ? 'bad' : 'hand');
  }
  names(view: PaintView): { text: string; at: { x: number; y: number }; chosen: boolean }[] {
    const { document } = this.screen.session, decks = view.terrain === null ? undefined : deckView(view.terrain, deckLayer(document.decks));
    return [false, true].flatMap(up => this.rows().flatMap(row => { const at = regionMiddle({ rows: landOf(document, row, up) }); if (!at) return []; const { x, y, size } = paintTileCorner(up && decks !== undefined ? { ...view, terrain: decks.terrain } : view, at.tileX, at.tileY); return [{ text: row.name, at: { x: x + size / 2, y: y + size / 2 }, chosen: row.id === this.chosen }]; }));
  }

  // ---------- the window ----------
  host(): PrivatePanelHost {
    const { screen } = this, { app, session } = screen, { studio } = ui, row = this.row(), layer = (up: boolean) => () => { this.up = up; this.taking = false; app.refresh(); };
    return { row, writable: this.writable, tall: app.root.viewport.height - 130, ...(app.root.viewport.height < 420 ? { height: app.root.viewport.height - 110 } : {}), needsOut: true, pointing: this.pointing, ...privateChoices(app, this.#session),
      place: [studio.word({ id: 'private.ground', label: 'On the ground', chosen: !this.up, onPress: layer(false) }), studio.word({ id: 'private.deck', label: 'On a deck', chosen: this.up, onPress: layer(true) }),
        studio.word({ id: 'private.take', label: "A region's shape", chosen: this.taking, disabled: !this.writable || !session.document.regions?.length, onPress: () => { this.taking = !this.taking; this.pointing = false; app.refresh(); } })],
      change: (name, next, more) => this.#write(name, next, more), leave: () => this.choose(null), pointOut: () => { this.pointing = !this.pointing; this.taking = false; app.refresh(); }, wayOut: () => this.wayOut(), refresh: () => app.refresh(),
      remove: () => { const id = this.chosen; if (id !== null && this.#session?.definitions.has(id)) this.#session.change('one private area less', [], { removed: [id] }); this.choose(null); } };
  }
  /** The list, or the panel of the chosen one. `tabs`: the way back to the names of the land. */
  window(tabs: UiElement): UiElement {
    const { app, session } = this.screen, { studio } = ui; if (this.chosen !== null) return this.panel.window();
    const rows = [...this.rows()].sort((a, b) => a.name.localeCompare(b.name)), most = Math.max(2, Math.floor((app.root.viewport.height - 210) / 26));
    return ui.studio.pane({ id: 'map.private', title: 'Private', width: 244, onClose: () => this.screen.job('look'), children: [tabs,
      rows.length === 0 ? ui.text('Everybody may be everywhere on this land.', { wrap: true, layout: wide }) : ui.scrollArea({ width: 'grow', height: uiFixed(Math.min(most, rows.length) * 26) }, rows.map(row => studio.row({ id: `private.area.${row.id}`, label: row.name, words: privateInShort(row), onPress: () => { this.choose(row.id); const at = regionMiddle({ rows: landOf(session.document, row, this.up) }); if (at) this.screen.goTo(at); } }))),
      ui.button({ id: 'private.new', label: 'New', icon: 'plus', tone: 'success', size: 'md', disabled: !this.writable, layout: wide, onPress: () => this.create() })] });
  }
  /** What the shelf says beside the hands. */
  say(): readonly [string, string] {
    const row = this.row(); return this.pointing ? ['Press the place where people end up.', 'Somewhere outside, on the ground.'] : this.taking ? ['Press a region or a place.', 'Its shape is copied. The region stays as it is.'] : row ? [row.name, this.shape === 'fill' ? this.up ? 'Fills the floor of the deck.' : 'Fills up to water, a cliff or its own edge.' : 'Paint where strangers should not be.'] : ['Choose an area, or make a new one.', 'A press on the map chooses the one there.'];
  }
}
