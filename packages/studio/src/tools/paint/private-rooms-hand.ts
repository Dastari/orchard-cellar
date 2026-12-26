import { areaIsOpen, parsePrivateAreaDefinition, welcomeTo, type ContentRegistry, type MapPoint, type PrivateAreaDefinition, type SpaceContentDefinition, type Welcome } from '@orchard/sim';
import { roomHolds } from '@orchard/sim/room-plan';
import { ui } from '@orchard/ui/studio';
import { freshWord, definitionName } from './content-session.js';
import type { PrivatePanelHost, PrivateRule } from './private-panel.js';
import { privateRowOf, privateRuleOf, privateFloorOf, strokePrivateTiles, type PrivateShape } from './private-rooms.js';
import type { RoomsScreen } from './rooms-screen.js';

/** What a room is called on the sign until somebody writes better: "the guest room", "the kitchen". */
export const privateRoomName = (id: string): string => { const words = id.replaceAll('_', ' '); return `the ${words}${/(?:room|kitchen|hall|shop|house|store|loft|cellar|pantry|study|parlour|forge|dairy|barn|bakehouse|workshop|archive|library|attic)$/u.test(words) ? '' : ' room'}`; };
const NOBODY: Welcome = { everywhere: false, areas: new Set() };
/** The hand of the job "Private" in a room. The room keeps the tiles, a row of its own keeps who may be there; both are one step of one draft. */
export class PrivateRooms {
  chosen: string | null = null; shape: PrivateShape = 'brush'; size = 1; hover: MapPoint | null = null; /** The next press gives a whole room to the area, or takes it back. */ wholeRoom = false;
  #stroke: { readonly from: MapPoint; to: MapPoint } | null = null; #laid: { readonly base: ReadonlyMap<string, unknown>; readonly spaces: ReadonlyMap<string, unknown>; readonly registry: ContentRegistry } | null = null;
  constructor(readonly screen: RoomsScreen) {}
  get busy(): boolean { return this.#stroke !== null; }
  rest(): void { this.chosen = null; this.wholeRoom = false; this.#stroke = null; this.screen.privatePanel.rest(); }
  cancel(): void { this.#stroke = null; }
  choose(id: string | null): void { this.screen.privatePanel.rest(); this.chosen = id; this.wholeRoom = false; this.screen.app.refresh(); }

  rows(): readonly PrivateAreaDefinition[] { return [...this.screen.session?.definitions.values() ?? []].filter((entry): entry is PrivateAreaDefinition => entry.kind === 'private_area' && entry.retired !== true); }
  areas(space: SpaceContentDefinition): readonly { readonly id: string; readonly rule: PrivateRule; readonly after: string }[] {
    return this.rows().filter(({ places }) => places.some(place => 'space' in place && place.space === space.id)).map(row => { const whole = row.places.some(place => 'space' in place && place.room === undefined && place.area === undefined); return { id: row.id, rule: privateRuleOf(row), after: whole ? 'the house' : `${row.places.length} ${row.places.length === 1 ? 'room' : 'rooms'}` }; });
  }
  /** The registry with the rows of the draft, so that the game's own functions answer for what is painted here. */
  lay(base: ContentRegistry): ContentRegistry {
    const rows = this.rows(), key = new Map(rows.map(row => [row.id, row])), old = this.#laid; if (old && old.spaces.size === base.spaces.size && [...base.spaces].every(([id, space]) => old.spaces.get(id) === space) && old.base.size === key.size && rows.every(row => old.base.get(row.id) === row)) return old.registry;
    const registry = { ...base, privateAreas: key as unknown as ContentRegistry['privateAreas'] }; this.#laid = { base: key, spaces: base.spaces, registry }; return registry;
  }
  #row(): PrivateAreaDefinition | undefined { return this.rows().find(({ id }) => id === this.chosen); }

  create(): void {
    const { screen } = this, space = screen.currentSpace(); if (!space?.roomPlan || !screen.session) return;
    // Whoever the house belongs to already is the first guess: a back room takes a press on "New" and one on the room.
    const house = this.rows().find(({ places }) => places.some(place => 'space' in place && place.space === space.id)), owners = house?.belongs ?? [...screen.session.definitions.values()].flatMap(entry => entry.kind === 'npc' && entry.retired !== true && entry.home?.spaceId === space.spaceId ? [entry.id as `npc:${string}`] : []);
    const name = 'the back room', id = freshWord(`${space.id.replace(/^space:/u, '')}_${name.replace(/^the /u, '')}`, word => screen.session!.definitions.has(`private_area:${word}`), 'private_area:');
    this.#fresh = privateRowOf(id, [], { name, line: 'yellow', guests: [], never: [], owners, answer: 'guard' }); this.wholeRoom = true; this.chosen = id; screen.app.refresh();
  }
  /** A new area is no row yet: a row needs a place. */
  #fresh: PrivateAreaDefinition | null = null;

  press(tile: MapPoint): void {
    const { screen } = this, space = screen.currentSpace(), row = this.#row() ?? (this.#fresh?.id === this.chosen ? this.#fresh : null); if (!space?.roomPlan) return;
    const room = space.roomPlan.rooms.filter(one => roomHolds(one, tile.tileX * 16 + 8, tile.tileY * 16 + 8)).at(-1);
    if (row === null) { const there = this.areas(space).find(({ id }) => privateFloorOf(screen.registry()!, space, id).some(point => point.tileX === tile.tileX && point.tileY === tile.tileY) && !this.rows().find(one => one.id === id)!.places.some(place => 'space' in place && place.room === undefined && place.area === undefined)); if (there) this.choose(there.id); return; }
    if (this.wholeRoom) {
      if (!room) return; const has = row.places.some(place => 'space' in place && place.space === space.id && place.room === room.id), places = has ? row.places.filter(place => !('space' in place && place.space === space.id && place.room === room.id)) : [...row.places, { space: space.id, room: room.id }];
      this.wholeRoom = false; const words = privateRoomName(room.id), name = row === this.#fresh ? words : row.name; this.#write(has ? `${words} is open` : `${words} is private`, { ...row, name, places }); return;
    }
    this.#stroke = { from: tile, to: tile };
  }
  drag(tile: MapPoint): void { if (this.#stroke) this.#stroke.to = tile; }
  release(): void {
    const stroke = this.#stroke, { screen } = this, space = screen.currentSpace(), row = this.#row() ?? this.#fresh; this.#stroke = null; if (!stroke || !row || !space?.roomPlan) { screen.app.refresh(); return; }
    const word = row.id.replace(/^private_area:/u, ''), areas = space.roomPlan.areas ?? [], own = areas.find(({ id }) => id === word), before = own ? own.rows.flatMap(([tileY, ...spans]) => spans.flatMap((from, at) => at % 2 === 1 ? [] : Array.from({ length: spans[at + 1]! - from + 1 }, (_, step) => ({ tileX: from + step, tileY: tileY! })))) : [];
    const rows = strokePrivateTiles(space, before, stroke.from, stroke.to, this.shape, this.size), kept = areas.filter(({ id }) => id !== word), { areas: _areas, ...plan } = space.roomPlan, next = rows.length > 0 ? [...kept, { ...own, id: word, rows }] : kept;
    const places = [...row.places.filter(place => !('space' in place && place.area === word)), ...(rows.length > 0 ? [{ space: space.id, area: word }] : [])]; this.#write('painting', { ...row, places }, { ...space, roomPlan: { ...plan, ...(next.length > 0 ? { areas: next } : {}) } });
  }
  /** The tiles and the rule are one step, so undo takes back both and one publication carries both. */
  #write(name: string, row: PrivateAreaDefinition, space?: SpaceContentDefinition, more = false): void {
    const { screen } = this; if (!screen.session || !screen.writable) return;
    if (row.places.length === 0) { this.#fresh = row; screen.app.refresh(); return; }
    if (!screen.session.change(name, [parsePrivateAreaDefinition(row), ...(space ? [space] : [])], { more })) screen.news = { state: 'needs', title: 'Could not save', words: screen.session.error ?? '' }; else this.#fresh = null; screen.app.refresh();
  }

  look(): { readonly hour: number; readonly welcome: Welcome } | null { const { privatePanel: panel } = this.screen; return panel.looking ? { hour: panel.hour, welcome: panel.eyes === 'member' && this.chosen ? { everywhere: false, areas: new Set([this.chosen]) } : NOBODY } : null; }
  hand(): { readonly at: MapPoint; readonly size: number; readonly bad: boolean } | null { return this.hover && this.chosen !== null && !this.wholeRoom ? { at: this.hover, size: this.shape === 'box' ? 1 : this.size, bad: this.shape === 'rub' } : null; }

  host(): PrivatePanelHost {
    const { screen } = this, { studio } = ui, row = this.#row() ?? (this.#fresh?.id === this.chosen ? this.#fresh : null), registry = screen.registry(), all = [...screen.session?.definitions.values() ?? []];
    return { rule: row ? privateRuleOf(row) : null, writable: screen.writable, tall: screen.app.root.viewport.height - 130, needsOut: false,
      place: [studio.word({ id: 'private.whole', label: 'The whole room', picture: { glyph: 'fill' }, chosen: this.wholeRoom, disabled: !screen.writable, onPress: () => { this.wholeRoom = !this.wholeRoom; screen.app.refresh(); } }), studio.word({ id: 'private.paint', label: 'Paint a part', picture: { glyph: 'brush' }, chosen: !this.wholeRoom, onPress: () => { this.wholeRoom = false; screen.app.refresh(); } })],
      seen: row === null ? '' : areaIsOpen(row, screen.privatePanel.hour) ? 'Open now. Nobody sees a line.' : screen.privatePanel.eyes === 'member' ? 'Whoever is on the list sees no line.' : 'A stranger sees the line and the sign.',
      guilds: () => [...registry?.guilds.values() ?? []].map(({ id, displayName, ranks }) => ({ id, name: displayName, ranks: ranks.map(rank => ({ id: rank.id, name: rank.name })) })), quests: () => all.flatMap(entry => entry.kind === 'quest' ? [{ id: entry.id, name: definitionName(entry, entry.id) }] : []), invitations: () => [],
      people: () => all.flatMap(entry => entry.kind === 'npc' && entry.retired !== true ? [{ id: entry.id, name: definitionName(entry, entry.id) }] : []),
      change: (name, rule, more) => { if (row) this.#write(name, { ...privateRowOf(row.id, row.places, rule), ...(row.minds === 'own' ? {} : { minds: row.minds }) }, undefined, more); },
      leave: () => this.choose(null), pointOut: () => undefined, wayOut: () => undefined, refresh: () => screen.app.refresh(),
      remove: () => { const { chosen } = this; if (!chosen) return; screen.session?.change('open to all', [], { removed: [chosen] }); this.choose(null); } };
  }
}
