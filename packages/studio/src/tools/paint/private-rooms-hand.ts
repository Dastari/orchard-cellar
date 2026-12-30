import { type ContentRegistry, type MapPoint, type PrivateAreaDefinition, type PrivateAreaPlace, type SpaceContentDefinition, type Welcome } from '@orchard/sim';
import { roomHolds } from '@orchard/sim/room-plan';
import { ui, uiFixed, type UiElement } from '@orchard/ui/studio';
import { without } from './content-session.js';
import { PrivatePanel, privateWelcome, type PrivatePanelHost } from './private-panel.js';
import { doorsOut, privateFloorOf, privateRoomName, roomWithoutWayOut, strokePrivateTiles, wholeSpaces, type PrivateShape } from './private-rooms.js';
import { freshPrivateRow, keepPrivateRow, privateChoices, privateInShort, privateRowsOf, tilesOfRows } from './private-rows.js';
import type { RoomsScreen } from './rooms-screen.js';

const isHouse = (place: PrivateAreaPlace, space: string): boolean => 'space' in place && place.space === space && place.room === undefined && place.area === undefined;
/** The hand of the job "Private" in a room. The plan of the room keeps the painted tiles, the row keeps who may be there; both are one step of one draft,
 * so undo takes back both and one publication carries both. */
export class PrivateRooms {
  readonly panel = new PrivatePanel(() => this.host()); chosen: string | null = null; shape: PrivateShape = 'brush'; size = 1; hover: MapPoint | null = null; /** The next press gives a whole room to the area, or takes it back. */ wholeRoom = false;
  /** A new area is no row yet: a row needs a place. */ #fresh: PrivateAreaDefinition | null = null; #stroke: { readonly from: MapPoint; readonly path: MapPoint[] } | null = null; #laid: { readonly base: ContentRegistry; readonly rows: readonly PrivateAreaDefinition[]; readonly registry: ContentRegistry } | null = null;
  /** Floor nobody gets away from, from the last look. */ caught: readonly MapPoint[] = [];
  constructor(readonly screen: RoomsScreen) {}
  get busy(): boolean { return this.#stroke !== null; }
  rest(): void { this.chosen = null; this.wholeRoom = false; this.#stroke = null; this.#fresh = null; this.caught = []; this.panel.rest(); }
  cancel(): void { this.#stroke = null; }
  choose(id: string | null): void { this.rest(); this.chosen = id; this.screen.app.refresh(); }

  rows(): readonly PrivateAreaDefinition[] { return privateRowsOf(this.screen.session); }
  areas(space: SpaceContentDefinition): readonly PrivateAreaDefinition[] { return this.rows().filter(({ places }) => places.some(place => 'space' in place && place.space === space.id)); }
  row(): PrivateAreaDefinition | null { return this.rows().find(({ id }) => id === this.chosen) ?? (this.#fresh?.id === this.chosen ? this.#fresh : null); }
  /** The registry with the rows of the draft in it, so that the game's own functions answer for what is painted here. */
  lay(base: ContentRegistry): ContentRegistry {
    const rows = this.rows(), old = this.#laid; if (old !== null && old.base === base && old.rows.length === rows.length && rows.every((row, at) => old.rows[at] === row)) return old.registry;
    const registry = { ...base, privateAreas: new Map(rows.map(row => [row.id, row])) as ContentRegistry['privateAreas'] }; this.#laid = { base, rows, registry }; return registry;
  }

  /** "New", then one press on the room: whoever the house belongs to is the first guess, and all other answers are good for a back room. */
  create(): void {
    const { screen } = this, { session } = screen, space = screen.currentSpace(); if (!space?.roomPlan || !session) return;
    const house = this.areas(space).find(({ places }) => places.some(place => isHouse(place, space.id))) ?? this.areas(space)[0], owners = house?.belongs ?? [...session.definitions.values()].flatMap(entry => entry.kind === 'npc' && entry.retired !== true && entry.home?.spaceId === space.spaceId ? [entry.id as `npc:${string}`] : []);
    const fresh = freshPrivateRow(session.definitions, 'the back room', [], owners); this.rest(); this.#fresh = { ...fresh, id: freshPrivateRow(session.definitions, `${space.id.replace(/^space:/u, '')} back room`, [], owners).id }; this.wholeRoom = true; this.chosen = this.#fresh.id; screen.app.refresh();
  }
  press(tile: MapPoint): void {
    const { screen } = this, space = screen.currentSpace(), row = this.row(); if (!space?.roomPlan) return; screen.news = null;
    if (row === null) { // A press on the floor chooses the area there; the one of the whole house only where there is no other.
      const registry = screen.registry(), here = registry ? this.areas(space).filter(({ id }) => privateFloorOf(registry, space, id).some(point => point.tileX === tile.tileX && point.tileY === tile.tileY)) : [], there = here.find(({ places }) => !places.some(place => isHouse(place, space.id))) ?? here[0]; if (there) this.choose(there.id); return; }
    if (!this.wholeRoom) { this.#stroke = { from: tile, path: [tile] }; return; }
    const room = space.roomPlan.rooms.filter(one => roomHolds(one, tile.tileX * 16 + 8, tile.tileY * 16 + 8)).at(-1); if (!room) return; this.wholeRoom = false;
    const own = (place: PrivateAreaPlace) => 'space' in place && place.space === space.id && place.room === room.id, house = row.places.some(place => isHouse(place, space.id)), has = house || row.places.some(own), words = privateRoomName(room.id), rest = row.places.filter(place => !own(place) && !isHouse(place, space.id)); this.#write(has ? `${words} is open` : `${words} is private`, { ...row, name: row === this.#fresh ? words : row.name, // Of a whole house its other rooms stay.
      places: house ? [...rest.filter(place => !('space' in place && place.space === space.id && place.room !== undefined)), ...space.roomPlan.rooms.filter(({ id }) => id !== room.id).map(({ id }) => ({ space: space.id, room: id }))] : has ? rest : [...row.places, { space: space.id, room: room.id }] });
  }
  drag(tile: MapPoint): void { const last = this.#stroke?.path.at(-1); if (last && (last.tileX !== tile.tileX || last.tileY !== tile.tileY)) this.#stroke!.path.push(tile); }
  release(): void {
    const stroke = this.#stroke, { screen } = this, space = screen.currentSpace(), row = this.row(); this.#stroke = null; if (!stroke || !row || !space?.roomPlan) { screen.app.refresh(); return; }
    const word = row.id.replace(/^private_area:/u, ''), { areas = [], ...plan } = space.roomPlan, own = areas.find(({ id }) => id === word);
    let rows = own?.rows ?? []; if (this.shape === 'box') rows = strokePrivateTiles(space, tilesOfRows(rows), stroke.from, stroke.path.at(-1)!, 'box', this.size); else stroke.path.forEach((to, at) => { rows = strokePrivateTiles(space, tilesOfRows(rows), stroke.path[Math.max(0, at - 1)]!, to, this.shape, this.size); });
    const next = [...areas.filter(({ id }) => id !== word), ...(rows.length > 0 ? [{ ...own, id: word, rows }] : [])], places = [...row.places.filter(place => !('space' in place && place.space === space.id && place.area === word)), ...(rows.length > 0 ? [{ space: space.id, area: word }] : [])];
    this.#write(`${this.shape === 'rub' ? 'rubbing out' : 'painting'} ${row.name}`, { ...row, places }, { ...space, roomPlan: { ...plan, ...(next.length > 0 ? { areas: next } : {}) } });
  }
  #write(name: string, wanted: PrivateAreaDefinition, space?: SpaceContentDefinition, more = false): void {
    const { screen } = this, { session } = screen; if (!session || !screen.writable) return; this.caught = [];
    // Its people know of nobody unseen any more once it is no whole house, or nobody lives there.
    const registry = screen.registry(), row = wanted.withoutWitness === true && (wanted.belongs.length === 0 || !registry || wholeSpaces(registry, wanted) === null) ? without(wanted, 'withoutWitness') as unknown as PrivateAreaDefinition : wanted;
    const born = this.#fresh?.id === row.id && !session.definitions.has(row.id), done = keepPrivateRow(session, name, row, more, space ? [space] : []);
    // Without its last tile the rule waits here until it has a place again; so does a new one whose first step is taken back.
    if (done && (born || row.places.length === 0)) this.#fresh = { ...row, places: [] };
    if (!done) screen.news = { state: 'needs', title: 'Could not save', words: session.error ?? '' }; screen.app.refresh();
  }

  look(): { readonly hour: number; readonly welcome: Welcome } | null { const { panel, chosen } = this; return panel.looking && chosen !== null ? { hour: panel.hour, welcome: privateWelcome(panel.eyes, chosen) } : null; }
  hand(): { readonly at: MapPoint; readonly size: number; readonly bad: boolean } | null { return this.hover && this.chosen !== null && !this.wholeRoom ? { at: this.hover, size: this.shape === 'box' ? 1 : this.size, bad: this.shape === 'rub' } : null; }

  host(): PrivatePanelHost {
    const { screen } = this, { studio } = ui, row = this.row(), registry = screen.registry(), spaces = row && row.belongs.length > 0 && registry ? wholeSpaces(registry, row) : null, whole = (on: boolean) => () => { this.wholeRoom = on; this.panel.looking = false; screen.app.refresh(); };
    return { row, writable: screen.writable, tall: screen.app.root.viewport.height - 130, needsOut: !this.#hasDoor(), pointing: false, ...privateChoices(screen.app, screen.session),
      place: [studio.word({ id: 'private.whole', label: 'The whole room', picture: { glyph: 'fill' }, chosen: this.wholeRoom, disabled: !screen.writable, onPress: whole(true) }), studio.word({ id: 'private.part', label: 'Paint a part', picture: { glyph: 'brush' }, chosen: !this.wholeRoom, disabled: !screen.writable, onPress: whole(false) })],
      change: (name, next, more) => this.#write(name, next, undefined, more), leave: () => this.choose(null), pointOut: () => this.#pointOut(), ...(row?.out && this.#hasDoor() ? { noOut: () => this.#write('out of the door again', without(row, 'out') as unknown as PrivateAreaDefinition) } : {}), ...(row && spaces ? { unseen: () => this.#write(row.withoutWitness ? 'they have to see you' : 'they know without seeing you', row.withoutWitness ? without(row, 'withoutWitness') as unknown as PrivateAreaDefinition : { ...row, places: spaces, withoutWitness: true }) } : {}), wayOut: () => this.wayOut(), refresh: () => screen.app.refresh(), remove: () => this.#remove() };
  }
  #hasDoor(): boolean { const { screen } = this, space = screen.currentSpace(), registry = screen.registry(); return !space || !registry || doorsOut(registry, space).length > 0; }
  /** The place lies outside, so one points at it on the map and comes back here. */
  #pointOut(): void {
    const { screen, chosen } = this, { app } = screen, space = screen.currentSpace(), row = this.row(); if (chosen === null || !row || !space || !app.map) return;
    if (row.places.length === 0) { screen.news = { state: 'needs', title: 'Give it a room first', words: 'Press a room, or paint a part of one.' }; app.refresh(); return; }
    app.go('map'); app.map.job('regions'); app.map.privacy.pointFor(chosen, () => { app.map!.privacy.show(false); screen.show(space.id); screen.job = 'private'; this.choose(chosen); app.go('rooms'); });
  }
  /** Whether everybody who stands in the area can walk to a door. */
  wayOut(): void {
    const { screen, chosen } = this, space = screen.currentSpace(), registry = screen.registry(), row = this.row(); this.caught = []; if (!space || !registry || !row || chosen === null) return;
    if (!row.places.some(place => 'space' in place && place.space === space.id)) screen.news = { state: 'needs', title: 'Give it a room first', words: 'Press a room, or paint a part of one.' };
    else if (!this.#hasDoor()) screen.news = { state: 'needs', title: 'No door leads out of here', words: 'Make one under Doors, and say where people end up.' };
    else { const caught = roomWithoutWayOut(registry, space, chosen); this.caught = caught ?? [];
      screen.news = caught === null ? { state: 'needs', title: 'This room cannot be read yet', words: 'Check says what is wrong.' } : caught.length === 0 ? { state: 'ready', title: 'Everybody can get out', words: 'From every spot one can walk to a door.' } : { state: 'needs', title: 'Somebody could be caught', words: 'The red floor has no way to a door. Move what stands in the way, or leave it out.' }; }
    screen.app.refresh();
  }
  #remove(): void {
    const { chosen, screen } = this, { session } = screen, space = screen.currentSpace(); if (chosen === null || !session) return; const word = chosen.replace(/^private_area:/u, '');
    if (session.definitions.has(chosen)) { const own = space?.roomPlan?.areas?.some(({ id }) => id === word) === true, { areas = [], ...plan } = space?.roomPlan ?? { areas: [] }, kept = areas.filter(({ id }) => id !== word); session.change('one private area less', own ? [{ ...space!, roomPlan: { ...plan, ...(kept.length > 0 ? { areas: kept } : {}) } } as SpaceContentDefinition] : [], { removed: [chosen] }); }
    this.choose(null);
  }
  /** What stands in the window on the right. */
  window(space: SpaceContentDefinition, tall: number): UiElement {
    if (this.chosen !== null) return this.panel.window(); const areas = this.areas(space), { studio } = ui;
    return ui.studio.pane({ id: 'rooms.panel', title: 'Private', frame: 'glass', layout: { width: uiFixed(228), gap: 4 }, children: [
      areas.length === 0 ? ui.text('Everybody may be everywhere in here.', { wrap: true, layout: { width: 'grow' } }) : ui.scrollArea({ width: 'grow', height: uiFixed(Math.min(tall, areas.length * 26)) }, areas.map(area => studio.row({ id: `private.area.${area.id}`, label: area.name, words: privateInShort(area), onPress: () => this.choose(area.id) }))),
      ui.button({ id: 'private.new', label: 'New', icon: 'plus', tone: 'success', size: 'md', disabled: !this.screen.writable, layout: { width: 'grow' }, onPress: () => this.create() })] });
  }
}
