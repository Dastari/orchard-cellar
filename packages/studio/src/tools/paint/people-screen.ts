import { gameCanOpen } from './embedded-tools.js';
import { AUTHORITY_HZ, NPC_DAY_HOURS, parseContentDefinition, type ContentRegistry, type MapPoint, type NpcFishingCycleContentDefinition, type SupportedContentDefinition } from '@orchard/sim';
import { islandDoors, workHours } from '@orchard/sim/living/harbour';
import { CanvasTextEditor, studioShelfRun, uiStudioLook, ui, uiFixed, UI_STUDIO_JOBS, UI_STUDIO_SHELF, UI_STUDIO_TOP, type UiElement, type UiStudioPictureSource } from '@orchard/ui/studio';
import type { DefinitionDiff } from '../items/contracts.js';
import type { StudioFrameApp } from './app.js';
import { changeSubject, contentBeforeWindow, ContentGoLive, contentPublishWindow, contentNews, type ContentPage } from './content-publish.js';
import { without } from './content-session.js';
import { DraftFields } from './draft-fields.js';
import { PeopleStage } from './people-stage.js';
import { bareheaded, bedOf, bedsOf, besides, clock, colourRows, dressed, everybody, FAR_WALK, hasVillageBed, HELD_GROUPS, heldKind, homeless, LOOK_PARTS, lookChoices, newPerson, personFaults, placeName, placesToStand, plainOutfit, READY_OUTFITS, renamed, roomBlocked, spaceOf, standsThere, wayToWork, withBed, withHours, withPeople, type HeldKind, type LookPart, type Person, type PersonFault, type WayStep } from './people-session.js';
import type { PersonStanding } from './room-picture.js';
import type { TalkSession } from './talk-session.js';

const JOBS = [['looks', 'Looks', 'bag'], ['place', 'Place', 'dot'], ['day', 'Day', 'hourglass'], ['walk', 'Walk', 'right'], ['check', 'Check', 'check']] as const;
type PeopleJob = typeof JOBS[number][0];
const wide = { width: 'grow' } as const, SHELF_CHOICE = 58, TILE = 56;
/** The middle of Willowharbour. */
const SQUARE = { tileX: 143, tileY: 400 } as const;
const FACINGS = [['down', 'Front'], ['left', 'Left'], ['up', 'Back'], ['right', 'Right']] as const, TURN = ['down', 'right', 'up', 'left'] as const;
/** What people can wear without the wardrobe: one finished drawing. */
const DRAWINGS = ['farmer_bob', 'farmer_buba', 'fisherman_fin', 'miner_mike', 'lumberjack_jack', 'bartender_bruno', 'bartender_katy', 'chef_chloe', 'witch', 'pharaoh', 'santa_claus', 'santa_helper', 'desert_trader_01', 'desert_trader_02', 'desert_trader_03', 'desert_person_01', 'desert_person_02', 'desert_person_03', 'desert_person_04'].map(name => ({ asset: `npc_cf_${name}`, name: ({ farmer_bob: 'Farmer', farmer_buba: 'Farmhand', fisherman_fin: 'Fisherman', miner_mike: 'Miner', lumberjack_jack: 'Woodcutter', bartender_bruno: 'Host', bartender_katy: 'Hostess', chef_chloe: 'Cook', witch: 'Witch', pharaoh: 'Pharaoh', santa_claus: 'Old Frost', santa_helper: 'Elf' } as Record<string, string>)[name] ?? `${name.includes('trader') ? 'Trader' : 'Villager'} ${Number(name.slice(-2))}` }));
/** What the fisher does, with the times a fishing person has at first. */
const FISHING: NpcFishingCycleContentDefinition = { kind: 'fishing_cycle', castTicks: 12, waitTicks: { minimum: 160, maximum: 420, step: 20 }, reelTicks: 16, restTicks: { minimum: 80, maximum: 200, step: 20 }, initialRestTicks: { minimum: 40, maximum: 160, step: 20 }, barkChanceOneIn: 3, barks: [] };
const row = (children: UiElement[], gap: 2 | 4 | 8 = 4): UiElement => ui.flex({ direction: 'row', gap, width: 'grow', align: 'center', shrink: 0 }, children);
const said = (name: string, field: UiElement, width = 52): UiElement => row([ui.text(name, { layout: { width: uiFixed(width) } }), field]);
const text = (words: string): UiElement => ui.text(words, { wrap: true, layout: wide });

/** The people: how they look, where they stand, when they work and sleep, and how they get there. */
export class PeopleScreen implements ContentPage {
  readonly name = 'people'; readonly about = 'the people';
  job: PeopleJob = 'looks'; panel: 'publish' | 'before' | null = null; news: ContentPage['news'] = null; part: LookPart = 'head'; turn: typeof TURN[number] = 'down';
  readonly goLive: ContentGoLive; readonly note: CanvasTextEditor; readonly stage: PeopleStage;
  #who = 'npc:farmer_bob'; #colour = 0; #held: HeldKind = 'magic'; #asking: 'person' | 'new' | null = null; #sure = false; #search: CanvasTextEditor; #next: { readonly registry: ContentRegistry; readonly list: unknown; readonly made: ContentRegistry } | null = null; readonly #fields = new DraftFields();
  constructor(readonly app: StudioFrameApp) { this.goLive = new ContentGoLive(this); this.note = new CanvasTextEditor({ maxLength: 120 }); this.#search = this.#empty(); this.stage = new PeopleStage(app, tile => { this.#put(tile); }); }
  #empty(): CanvasTextEditor { return new CanvasTextEditor({ maxLength: 40, onChange: () => this.app.refresh() }); }

  /** People and what they say are one draft, so the two pages work on the same one, with the same steps to take back. */
  get session(): TalkSession | null { return this.app.talk.session; }
  get writable(): boolean { const { controller } = this.app; return this.session?.model.snapshot().access === 'write' && controller.tools.resolve('/author/npcs', controller.session.snapshot().role)?.access === 'write'; }
  live(): void { this.goLive.arrived(); }
  /** The world with the draft in it. */
  get next(): ContentRegistry | null {
    const { registry } = this.app, { session } = this; if (!registry || !session) return null; const list = session.definitions;
    if (this.#next?.registry !== registry || this.#next.list !== list) this.#next = { registry, list, made: withPeople(registry, session) }; return this.#next.made;
  }
  get person(): Person | null { const { session } = this; if (!session) return null; const people = everybody(session); return people.find(({ id }) => id === this.#who) ?? people[0] ?? null; }

  show(id: string, job?: PeopleJob): void { this.settle(); if (id !== this.#who) { this.#sure = false; this.turn = 'down'; this.#who = id; } if (job) this.job = job; this.#asking = null; this.app.refresh(); }
  opens(diff: DefinitionDiff): (() => void) | null { const { id, kind } = changeSubject(this.session!, diff); if (kind !== 'person') return null; return diff.id.startsWith('dialogue:') ? () => { this.app.talk.show(id, 'talk'); this.app.go('talk'); } : () => this.show(id, 'looks'); }
  toggle(panel: 'publish' | 'before'): void { this.settle(); this.panel = this.panel === panel ? null : panel; this.goLive.sure = false; this.app.refresh(); }
  settle(): void { this.#fields.settle(); }
  #open(job: PeopleJob): void { this.settle(); this.job = job; this.#asking = null; this.#sure = false; this.news = null; this.app.refresh(); }
  key(event: KeyboardEvent): boolean {
    const key = event.key.toLowerCase(), { session } = this; if (!session) return false;
    if (event.ctrlKey || event.metaKey) { if (key === 'z') { this.settle(); if (event.shiftKey) session.redo(); else session.undo(); return true; } if (key === 'y') { session.redo(); return true; } return false; }
    if (event.key === 'Escape') { if (this.#asking) this.#asking = null; else this.panel = null; this.app.refresh(); return true; }
    if (/^[1-5]$/u.test(key)) { this.#open(JOBS[Number(key) - 1]![0]); return true; }
    const step = ({ arrowleft: [-1, 0], arrowright: [1, 0], arrowup: [0, -1], arrowdown: [0, 1] } as Record<string, readonly [number, number]>)[key], { person } = this;
    if (step && person && this.job === 'place' && this.writable) { this.#put({ tileX: person.home.tileX + step[0], tileY: person.home.tileY + step[1] }, true); return true; } return false;
  }
  /** Changes that the game would not read are not taken, and say why. */
  #change(name: string, values: readonly SupportedContentDefinition[], more = false): boolean {
    const session = this.session!; try { return session.change(name, values.map(value => parseContentDefinition(value.kind, value)), { more }); } catch (error: unknown) { session.error = error instanceof Error ? error.message : String(error); this.app.refresh(); return false; }
  }

  // ---------- the page ----------
  page(): UiElement {
    const { app, session, person, next } = this, { studio } = ui, { width, height } = app.root.viewport;
    if (!session || !person || !next) return ui.flex({ width: 'grow', height: 'grow', align: 'center', justify: 'center' }, [ui.text('The people are on their way.')]);
    this.#who = person.id; const people = everybody(session), room = width - UI_STUDIO_JOBS, deep = height - UI_STUDIO_TOP - UI_STUDIO_SHELF, all = Math.min(room - 16, 780), body = Math.min(deep - 64, 380), faults = personFaults(next, person, app.pictures.wardrobe);
    const face: UiStudioPictureSource = () => app.pictures.somebody(person), placing = this.job === 'place';
    const jobs = studio.band({ id: 'people.jobs', edge: 'left', layout: { width: uiFixed(UI_STUDIO_JOBS), height: 'grow', padding: { left: 2, right: 6, top: 4, bottom: 4 }, gap: 2 }, children: JOBS.map(([id, name, icon]) => studio.job({ id: `people.job.${id}`, label: name, picture: id === 'looks' ? face : { icon }, chosen: this.job === id, ...(id === 'check' && faults.length > 0 ? { mark: { text: String(faults.length), tone: 'needs' as const } } : {}), onPress: () => this.#open(id) })) });
    const beside = this.#asking ? this.#askWindow(session, people, person, next, Math.min(300, all - 60), body) : null, center = ui.flex({ direction: 'row', width: 'grow', height: 'grow', align: 'center', justify: 'center', gap: 8 }, beside ? [beside] : placing ? [] : this.#windows(session, person, next, faults, all, uiStudioLook() !== 'now' ? body : Math.min(body, this.job === 'looks' ? 380 : this.job === 'day' ? 320 : 280)));
    const behind = placing ? this.stage.page(person, this.#company(people, person), this.writable, { position: 'absolute', inset: { left: 0, right: 0, top: 0, bottom: 0 } }) : app.backdrop(person.home.spaceId === 0 ? person.home : SQUARE, .55);
    return ui.flex({ direction: 'row', width: 'grow', height: 'grow' }, [jobs, ui.flex({ width: 'grow', height: 'grow' }, [ui.stack({ width: 'grow', height: 'grow' }, [behind, ...(placing && !beside ? [] : [center]), ...(placing && !beside && this.panel === null ? [this.#placeWindow(person, next)] : []), ...this.#floats(session, room)]), this.#shelf(people, person, room)])]);
  }
  #scroll(children: UiElement[], gap: 2 | 4 = 4): UiElement { return ui.scrollArea({ width: 'grow', height: 'grow', gap }, children); }
  #window(id: string, title: string, frame: 'window' | 'letter' | 'notice' | 'crate', width: number, body: number, children: UiElement[], onClose?: () => void): UiElement { return ui.studio.pane({ id: `people.${id}`, title, frame, ...(onClose ? { onClose } : {}), layout: { width: uiFixed(width - 50), height: uiFixed(body), gap: 4 }, children }); }
  /** Who else belongs into this room. Outside the map shows everybody where they are now. */
  #company(people: readonly Person[], person: Person): readonly PersonStanding[] { return person.home.spaceId === 0 ? [] : people.filter(({ id, home }) => id !== person.id && home.spaceId === person.home.spaceId).map(other => ({ person: other, facing: other.facing, at: other.home, key: other.id })); }

  #windows(session: TalkSession, person: Person, next: ContentRegistry, faults: readonly PersonFault[], all: number, body: number): UiElement[] {
    const left = Math.round(all * (uiStudioLook() !== 'now' ? .42 : this.job === 'looks' ? .38 : .52)), right = all - left - 8;
    switch (this.job) {
      case 'day': return [this.#dayWindow(person, next, left, body), this.#bedWindow(person, next, right, body)];
      case 'walk': return [this.#wayWindow(person, next, left, body), this.#workWindow(person, right, body)];
      case 'check': return [this.#window('check', 'Check', 'notice', Math.min(all, 420), uiStudioLook() !== 'now' ? body : Math.min(body, 104 + faults.length * 34), [this.#scroll([...(faults.length === 0 ? [ui.fact({ icon: 'check', name: 'Nothing to stumble over', value: 'Good', tone: 'good' })] : faults.map(({ job, words }, index) => ui.studio.row({ id: `people.fault.${index}`, label: words, picture: { icon: 'warn' }, after: 'Show', onPress: () => this.#open(job) }))),
        ...homeless(next, person.id).map(other => ui.studio.row({ id: `people.homeless.${other.id}`, label: `${other.displayName} has no home`, words: 'Their bed or their cupboard is not theirs', picture: () => this.app.pictures.somebody(other), after: 'Show', onPress: () => this.show(other.id, 'day') })),
        ...session.model.snapshot().validation.errors.filter(({ definitionId }) => definitionId === person.id).map(({ message }) => text(message)), ui.fact({ icon: 'info', name: 'Works', value: `${clock(workHours(next, person).from)} to ${clock(workHours(next, person).to)}` }), ui.fact({ icon: 'info', name: 'Stands in', value: placeName(next, person.home.spaceId) }), ui.fact({ icon: 'info', name: 'Sleeps in', value: bedOf(next, person.id)?.house ?? 'No bed' })])])];
      default: return [this.#personWindow(session, person, left, body), this.#looksWindow(person, right, body)];
    }
  }

  // ---------- looks ----------
  #personWindow(session: TalkSession, person: Person, width: number, body: number): UiElement {
    const { app } = this, { pictures } = app, locked = !this.writable, talk = session.talk(person.dialogue), small = body < 260, { wardrobe } = pictures, turned = (by: 1 | 3) => { this.turn = TURN[(TURN.indexOf(this.turn) + by) % 4]!; app.refresh(); };
    const name = this.#fields.field(`${person.id}.name`, person.displayName, value => { const now = this.session?.person(person.id), next = value.trim(); if (now && next !== '' && next !== now.displayName) this.#change('name', renamed(now, this.session!.talk(now.dialogue), next), true); }, { most: 32 });
    const called = this.#fields.field(`${person.id}.short`, person.shortName ?? '', value => { const now = this.session?.person(person.id), next = value.trim(); if (now?.shortName !== undefined && next !== '' && next !== now.shortName) this.#change('short name', [{ ...now, shortName: next }], true); }, { most: 24 });
    const chosen = person.outfit === undefined ? 'drawing' : 'wardrobe';
    return this.#window('person', person.displayName, 'letter', width, body, [
      ui.studio.picture({ id: 'people.figure', label: person.displayName, picture: () => pictures.somebody(person, 'whole', this.turn), well: true, layout: { width: 'grow', height: uiFixed(Math.max(56, Math.min(250, body - (small ? 104 : 128) - (person.shortName === undefined ? 0 : 24)))) } }),
      row([ui.button({ id: 'people.turn.left', label: '', ariaLabel: 'Turn to the left', icon: 'left', size: 'sm', onPress: () => turned(3) }), ui.text(FACINGS.find(([facing]) => facing === this.turn)![1], { align: 'center', layout: wide }), ui.button({ id: 'people.turn.right', label: '', ariaLabel: 'Turn to the right', icon: 'right', size: 'sm', onPress: () => turned(1) })]),
      said('Name', ui.input({ id: 'people.name', label: 'Name', editor: name, readOnly: locked, size: 'sm', layout: wide }), 36),
      ...(person.shortName === undefined ? [] : [said('Called', ui.input({ id: 'people.short', label: 'What people call them', editor: called, readOnly: locked, size: 'sm', layout: wide }), 36)]),
      said('Looks', ui.select({ id: 'people.kind', label: 'Looks', value: chosen, disabled: locked || !wardrobe, options: [{ value: 'drawing', label: 'One drawing' }, { value: 'wardrobe', label: 'From the wardrobe' }], layout: wide, onChange: value => { if (value === chosen || !wardrobe) return; this.#change('looks', [value === 'drawing' ? without(person, 'outfit') as unknown as Person : { ...person, outfit: plainOutfit(wardrobe) }]); } }), 36),
      row([...(talk && gameCanOpen(app, '/author/dialogue') ? [ui.button({ id: 'people.talk', label: small ? 'Talk' : 'What they say', icon: 'list', size: 'sm', onPress: () => { app.talk.show(person.id, 'talk'); app.go('talk'); } })] : []), ui.flex({ width: 'grow' }), ...(locked ? [] : [ui.button({ id: 'people.away', label: this.#sure ? 'Yes, take away' : 'Take away', icon: 'cross', size: 'sm', tone: this.#sure ? 'danger' : 'neutral', onPress: () => this.#takeAway(session, person) })])]),
    ]);
  }
  #looksWindow(person: Person, width: number, body: number): UiElement {
    const view = this.part === 'holds' ? 'whole' as const : ['skin', 'eyes', 'hair', 'beard', 'head'].includes(this.part) ? 'face' as const : 'clothes' as const;
    const { pictures } = this.app, locked = !this.writable, { outfit } = person, { wardrobe } = pictures, tile = { width: uiFixed(TILE), height: uiFixed(outfit ? 68 : TILE) }, grid = (children: UiElement[]) => this.#scroll([ui.flex({ direction: 'row', wrap: true, gap: 2, width: 'grow', shrink: 0 }, children)]);
    if (!outfit) return this.#window('looks', 'One drawing', 'crate', width, body, [grid(DRAWINGS.map(({ asset, name }) => ui.studio.choice({ id: `people.drawing.${asset}`, label: name, fit: 'contain', picture: () => pictures.person(asset), chosen: person.actorAsset === asset, disabled: locked, layout: tile, onPress: () => { this.#change('drawing', [{ ...person, actorAsset: asset }]); } }))), ui.studio.quiet('To choose clothes and colours, set Looks to "From the wardrobe".', { layout: wide })]);
    if (!wardrobe) return this.#window('looks', 'The wardrobe', 'crate', width, body, [ui.text('The clothes are on their way.')]);
    const choices = lookChoices(outfit, this.part, wardrobe, this.#held), rows = colourRows(outfit, this.part, wardrobe), at = Math.min(this.#colour, Math.max(0, rows.length - 1)), colours = rows[at];
    return this.#window('looks', 'The wardrobe', 'crate', width, body, [ui.flex({ direction: 'row', gap: 4, width: 'grow', height: 'grow' }, [
      ui.scrollArea({ width: uiFixed(62), height: 'grow', shrink: 0 }, LOOK_PARTS.map(({ id, name }) => ui.studio.row({ id: `people.part.${id}`, label: name, chosen: this.part === id, onPress: () => { this.part = id; this.#colour = 0; if (id === 'holds' && outfit.holds) this.#held = heldKind(outfit.holds.piece); this.app.refresh(); } }))),
      ui.flex({ width: 'grow', height: 'grow', gap: 4 }, [
        ...(this.part === 'holds' ? [ui.select({ id: 'people.held', label: 'What kind of thing', value: this.#held, options: HELD_GROUPS.map(({ id, name }) => ({ value: id, label: name })), layout: wide, onChange: value => { this.#held = value as HeldKind; this.app.refresh(); } })]
          : [ui.select({ id: 'people.ready', label: 'Clothes that go together', value: 'own', disabled: locked, options: [{ value: 'own', label: 'Clothes that go together' }, ...READY_OUTFITS.map(({ name }) => ({ value: name, label: name }))], layout: wide, onChange: value => { const ready = READY_OUTFITS.find(({ name }) => name === value); if (ready) this.#change(`clothes: ${ready.name.toLowerCase()}`, [{ ...person, outfit: dressed(outfit, ready) }]); } })]),
        grid(choices.map(({ id, name, outfit: made, chosen }) => ui.studio.choice({ id: `people.look.${id}`, label: name, fit: 'contain', picture: () => pictures.somebody({ actorAsset: person.actorAsset, outfit: view === 'clothes' ? bareheaded(made) : made }, view), chosen, disabled: locked, layout: tile, onPress: () => { this.#change(LOOK_PARTS.find(part => part.id === this.part)!.name.toLowerCase(), [{ ...person, outfit: made }]); } }))),
        ...(colours ? [...(rows.length > 1 ? [row(rows.map(({ name }, index) => ui.studio.word({ id: `people.colour.${index}`, label: name, chosen: index === at, onPress: () => { this.#colour = index; this.app.refresh(); } })), 2)] : []),
          ui.flex({ direction: 'row', wrap: true, width: 'grow', shrink: 0 }, colours.choices.map(({ id, name, inks, chosen, outfit: made }) => ui.studio.swatch({ id: `people.ink.${id}`, label: name, inks, chosen, disabled: locked, onPress: () => { this.#change('colour', [{ ...person, outfit: made }]); } }))), ui.studio.quiet(colours.choices.find(({ chosen }) => chosen)?.name ?? 'Its own colour', { layout: wide })] : []),
      ])])]);
  }
  #takeAway(session: TalkSession, person: Person): void {
    if (!this.#sure) { this.#sure = true; this.app.refresh(); return; } this.#sure = false;
    const own = person.dialogue && !everybody(session).some(({ id, dialogue }) => id !== person.id && dialogue === person.dialogue) ? [person.dialogue] : [];
    if (session.change(`${person.displayName} gone`, [], { removed: [person.id, ...own] })) this.news = { state: 'ready', title: `${person.displayName} is taken away`, words: 'They leave the world when this goes live. Undo brings them back.' }; this.app.refresh();
  }

  // ---------- place ----------
  #blocked(next: ContentRegistry, spaceId: number, tile: MapPoint): boolean { return spaceId === 0 ? this.stage.blocked(tile) : roomBlocked(next, spaceId, tile) === true; }
  #put(tile: MapPoint, more = false): void {
    const { person, next, session } = this; if (!person || !next || !session || !this.writable || (tile.tileX === person.home.tileX && tile.tileY === person.home.tileY)) return; const { spaceId } = person.home, other = standsThere(everybody(session), person.id, spaceId, tile);
    if (this.#blocked(next, spaceId, tile) || other) { this.news = { state: 'needs', title: other ? `${other.displayName} stands there` : 'Nobody can stand there', words: 'Something is in the way. Choose the tile beside it.' }; this.app.refresh(); return; }
    this.news = null; this.#change('place', [{ ...person, home: { spaceId, ...tile } }], more);
  }
  #placeWindow(person: Person, next: ContentRegistry): UiElement {
    const locked = !this.writable, { home } = person, fire = workHours(next, person).fire, places = placesToStand(next), gone = places.some(({ spaceId }) => spaceId === home.spaceId) ? [] : [{ spaceId: home.spaceId, name: placeName(next, home.spaceId) }];
    const go = (value: string) => { const spaceId = Number(value), space = spaceOf(next, spaceId), door = spaceId === 0 ? null : (space?.portals ?? []).map(portal => portal).at(0), arrive = [...next.spaces.values()].flatMap(entry => entry.portals ?? []).find(portal => portal.toSpace === space?.id), tile = arrive ? { tileX: arrive.toTileX, tileY: arrive.toTileY } : door ? { tileX: door.fromTileX, tileY: door.fromTileY - 1 } : { tileX: 0, tileY: 0 };
      const people = everybody(this.session!), front = islandDoors(next, home.spaceId)?.exit, to = spaceId === 0 ? besides(next, people, { ...person, home: { spaceId: 0, tileX: front?.toTileX ?? SQUARE.tileX, tileY: front?.toTileY ?? SQUARE.tileY } }, at => this.stage.blocked(at)) : besides(next, people, { ...person, home: { spaceId, ...tile } }, () => false); this.stage.reset(); if (this.#change('place', [{ ...person, home: to }])) this.news = { state: 'ready', title: `${person.displayName} works in ${placeName(next, spaceId)}`, words: 'Press where they shall stand.' }; };
    return ui.flex({ position: 'absolute', inset: { right: uiFixed(4), top: uiFixed(6) } }, [ui.studio.pane({ id: 'people.place', title: `Where ${person.displayName} stands`, frame: 'notice', layout: { width: uiFixed(176), gap: 4 }, children: [
      ui.select({ id: 'people.where', label: 'Where', value: String(home.spaceId), disabled: locked || fire, options: [...gone, ...places].map(({ spaceId, name }) => ({ value: String(spaceId), label: name })), layout: wide, onChange: go }),
      row(FACINGS.map(([facing, name]) => ui.studio.hand({ id: `people.facing.${facing}`, label: name, picture: () => this.app.pictures.somebody(person, 'whole', facing), chosen: person.facing === facing, disabled: locked, layout: { width: 'grow' }, onPress: () => { this.#change('facing', [{ ...person, facing }]); } })), 2),
      text(fire ? 'They stand at the fire they look after. Move the fire on the map to move them.' : locked ? 'You may look at everything. To change it you need the right for it.' : 'Press a tile to put them there, or carry them. Hold beside them to move the view, and turn the wheel to go nearer.'),
      ...(this.#blocked(next, home.spaceId, home) ? [ui.studio.note({ id: 'people.blocked', state: 'needs', width: 176, title: 'Something stands there', words: 'Put them one tile farther, so people can come to them.' })] : []),
    ] })]);
  }

  // ---------- day and bed ----------
  #dayWindow(person: Person, next: ContentRegistry, width: number, body: number): UiElement {
    const hours = workHours(next, person), own = person.day?.hours !== undefined, locked = !this.writable || hours.fire, { first, last, shortest } = NPC_DAY_HOURS, set = (value: { from: number; to: number; rest?: number }) => { this.#change('hours', [withHours(person, value)]); }, options = (from: number, to: number) => Array.from({ length: Math.max(0, to - from) + 1 }, (_, index) => ({ value: String(from + index), label: clock(from + index) }));
    return this.#window('day', `A day of ${person.displayName}`, 'letter', width, body, [this.#scroll([
      ui.studio.day({ id: 'people.hours', label: 'Their day', hours: { from: hours.from, to: hours.to, rest: hours.rest }, up: [first, last], shortest, ...(locked ? {} : { onChange: ({ from, to, rest }) => set({ from, to, ...(rest === undefined ? {} : { rest }) }) }) }),
      said('Begins', ui.select({ id: 'people.from', label: 'Work begins', value: String(hours.from), disabled: locked, options: options(first, hours.to - shortest), layout: wide, onChange: value => set({ ...hours, from: Number(value) }) })),
      said('Ends', ui.select({ id: 'people.to', label: 'Work ends', value: String(hours.to), disabled: locked, options: options(hours.from + shortest, last), layout: wide, onChange: value => set({ ...hours, to: Number(value) }) })),
      said('Break', ui.select({ id: 'people.rest', label: 'The break', value: String(hours.rest), disabled: locked, options: options(hours.from + 1, hours.to - 1), layout: wide, onChange: value => set({ ...hours, rest: Number(value) }) })),
      text(hours.fire ? 'They look after a fire, and the fire decides: it is lit at 6:00 and goes out at 19:00.' : `They sleep from ${clock(last)} to ${clock(first)}. In the time that is left they eat, walk and meet others.`),
      ...(person.shop ? [text('Their shop is open while they are at their place.')] : []), ...(person.id === 'npc:willow_cook' ? [text('The kitchen is warm from 14:00 to 18:00. Supper is cooked while the cook is there.')] : []),
    ]), row([ui.studio.quiet(own ? 'Their own hours' : 'As the village keeps it', { layout: wide }), ui.button({ id: 'people.usual', label: 'As usual', icon: 'turn', size: 'sm', disabled: locked || !own, onPress: () => { this.#change('hours', [withHours(person, null)]); } })])]);
  }
  #bedWindow(person: Person, next: ContentRegistry, width: number, body: number): UiElement {
    const { app } = this, locked = !this.writable, beds = bedsOf(next, person.id), now = bedOf(next, person.id), own = person.day?.bed !== undefined, tall = Math.max(54, Math.min(130, Math.round(body * .36))), order = [...beds].sort((a, b) => Number(b === now) - Number(a === now) || Number(a.sleeper !== null) - Number(b.sleeper !== null) || a.house.localeCompare(b.house));
    const room = now ? ui.studio.stage({ id: 'people.room', label: `The bed in ${now.house}`, coordinateScale: app.root.scale, layout: { width: 'grow', height: uiFixed(tall), shrink: 0 }, hand: { press: () => false, drag: () => undefined, release: () => undefined, cancel: () => undefined },
      render: (context, bounds) => { app.rooms.draw(context, bounds, now.spaceId, app.rooms.around(bounds, app.rooms.middle(now.spaceId, now), Math.max(2, Math.floor(bounds.height / 80))), [{ person, facing: 'down', at: { tileX: now.tileX, tileY: now.tileY + 2 }, key: person.id }]); } }) : null;
    return this.#window('bed', now ? `Sleeps in ${now.house}` : 'No bed', 'window', width, body, [...(room ? [room] : [text('Without a bed they stand at their place day and night.')]), this.#scroll(order.map(bed => { const mine = bed.sleeper?.id === person.id;
      return ui.studio.row({ id: `people.bed.${bed.spaceId}.${bed.tileX}.${bed.tileY}`, label: bed.house, words: mine ? 'Their bed' : bed.sleeper ? `${bed.sleeper.displayName} sleeps here` : bed.cupboard ? 'Free, with a cupboard' : 'Free, no cupboard left', picture: bed.sleeper ? () => app.pictures.somebody(bed.sleeper!) : { icon: 'plus' }, chosen: mine, disabled: locked || mine || bed.sleeper !== null || (hasVillageBed(person) && !bed.cupboard), onPress: () => { this.#change('bed', [withBed(person, bed)]); } }); })),
      ...(own ? [ui.button({ id: 'people.bed.usual', label: hasVillageBed(person) ? 'Their old bed' : 'No bed', icon: 'turn', size: 'sm', disabled: locked, layout: wide, onPress: () => { this.#change('bed', [withBed(person, null)]); } })] : [])]);
  }

  // ---------- the walk and the work ----------
  #wayWindow(person: Person, next: ContentRegistry, width: number, body: number): UiElement {
    const { from, to, rest } = workHours(next, person), { steps, fault, tiles } = wayToWork(next, person), home = steps.length > 1, early = Math.max(0, from * 60 - 48), icons: Readonly<Record<WayStep['icon'], UiStudioPictureSource>> = { home: { icon: 'box' }, walk: { icon: 'right' }, ferry: { icon: 'load' }, work: () => this.app.pictures.somebody(person) };
    return this.#window('way', `The way of ${person.displayName}`, 'letter', width, body, [this.#scroll([...steps.map(({ icon, words }, index) => ui.studio.row({ id: `people.way.${index}`, label: words, words: index === 0 && home ? `Leaves at ${Math.floor(early / 60)}:${String(early % 60).padStart(2, '0')}` : icon === 'work' ? home ? `From ${clock(from)} to ${clock(to)}, break at ${clock(rest)}` : 'All day and all night' : 'They walk by themselves', picture: icons[icon], ...(icon === 'work' ? { onPress: () => this.#open('place') } : index === 0 && home ? { onPress: () => this.#open('day') } : {}) })),
      ...(fault ? [ui.studio.note({ id: 'people.way.fault', state: 'needs', width: width - 58, title: 'They cannot get there', words: fault })] : []), ...(tiles > FAR_WALK ? [ui.studio.note({ id: 'people.way.far', state: 'needs', width: width - 58, title: 'That is a long way', words: 'The world may not find it around lakes and cliffs. Look in the game whether they arrive, or give them a bed nearer by.' })] : []),
      ...(home ? [text('Doors, stairs and the ferry are found by themselves. When something is in the way they go around it.')] : [text('Give them a bed under Day, and they walk between it and their place.')])]),
      row([ui.button({ id: 'people.way.bed', label: 'Another bed', icon: 'box', size: 'sm', onPress: () => this.#open('day') }), ui.button({ id: 'people.way.place', label: 'Another place', icon: 'dot', size: 'sm', onPress: () => this.#open('place') })])]);
  }
  #workWindow(person: Person, width: number, body: number): UiElement {
    const locked = !this.writable, { ai } = person, fishing = ai.kind === 'fishing_cycle' ? ai : null, set = (name: string, next: Partial<NpcFishingCycleContentDefinition>, more = false) => { const now = this.session?.person(person.id); if (now?.ai.kind === 'fishing_cycle') this.#change(name, [{ ...now, ai: { ...now.ai, ...next } }], more); };
    const barks = fishing ? this.#fields.field(`${person.id}.barks`, fishing.barks.join('\n'), value => set('words', { barks: value.split('\n').map(line => line.trim()).filter(Boolean) }, true), { most: 600, lines: true }) : null, spans = (values: readonly number[]) => values.map(value => ({ value: String(value), label: `Up to ${value / AUTHORITY_HZ} seconds` }));
    const near = (value: number, values: readonly number[]) => values.includes(value) ? values : [...values, value].sort((a, b) => a - b), waits = fishing ? near(fishing.waitTicks.maximum, [200, 300, 420, 600, 1200]) : [], rests = fishing ? near(fishing.restTicks.maximum, [100, 200, 400, 800]) : [];
    return this.#window('work', 'At their place', 'window', width, body, [this.stage.still(person, this.#company(everybody(this.session!), person), { width: 'grow', height: uiFixed(Math.max(48, Math.round(body * .42))), shrink: 0 }), said('They', ui.select({ id: 'people.does', label: 'What they do', value: ai.kind, disabled: locked, options: [{ value: 'stationary', label: 'Stand and work' }, { value: 'fishing_cycle', label: 'Fish' }], layout: wide, onChange: value => { if (value !== ai.kind) this.#change('work', [{ ...person, ai: value === 'fishing_cycle' ? FISHING : { kind: 'stationary' } }]); } }), 40),
      ...(fishing && barks ? [said('Wait', ui.select({ id: 'people.waits', label: 'How long the line is out', value: String(fishing.waitTicks.maximum), disabled: locked, options: spans(waits), layout: wide, onChange: value => { const maximum = Number(value); set('times', { waitTicks: { ...fishing.waitTicks, maximum, minimum: Math.min(fishing.waitTicks.minimum, maximum) } }); } }), 40), said('Rest', ui.select({ id: 'people.rests', label: 'How long they rest', value: String(fishing.restTicks.maximum), disabled: locked, options: spans(rests), layout: wide, onChange: value => { const maximum = Number(value); set('times', { restTicks: { ...fishing.restTicks, maximum, minimum: Math.min(fishing.restTicks.minimum, maximum) } }); } }), 40),
        ui.textArea({ id: 'people.barks', label: 'What they call out, one line each', editor: barks, readOnly: locked, rows: 4, layout: { width: 'grow', grow: 1 } }), ui.studio.quiet('What they call out, one line each.', { layout: wide })] : [text('They look the way you turned them under Place, and answer whoever speaks to them.'), ui.flex({ height: 'grow' })])]);
  }

  // ---------- around it ----------
  #askWindow(session: TalkSession, people: readonly Person[], person: Person, next: ContentRegistry, width: number, body: number): UiElement {
    const close = () => { this.#asking = null; this.app.refresh(); }, typed = this.#search.snapshot().value;
    if (this.#asking === 'new') {
      const make = () => { const name = typed.trim(); if (name === '') return; const made = newPerson(session, next, name, person, besides(next, people, person, at => this.stage.blocked(at))); if (!this.#change(name, [made.person, made.talk])) return; this.#asking = null; this.show(made.person.id, 'looks'); this.news = { state: 'ready', title: `${name} is here`, words: `They look like ${person.displayName} and stand beside them. Change what you like.` }; };
      return ui.studio.pane({ id: 'people.new', title: 'Somebody new', frame: 'letter', onClose: close, layout: { width: uiFixed(width), gap: 6 }, children: [ui.input({ id: 'people.new.name', label: 'Their name', placeholder: 'Their name', editor: this.#search, layout: wide }), text(`They begin beside ${person.displayName}, look the same, and say good day.`), ui.button({ id: 'people.new.make', label: 'Bring them in', icon: 'plus', tone: 'success', size: 'lg', layout: wide, disabled: typed.trim() === '', onPress: make })] });
    }
    const words = typed.toLowerCase().split(/\s+/u).filter(Boolean), found = people.filter(({ displayName }) => words.every(word => displayName.toLowerCase().includes(word)));
    return this.#window('find', 'Who?', 'window', width + 50, body, [ui.input({ id: 'people.who.search', label: 'Find', placeholder: 'A name', editor: this.#search, layout: wide }), this.#scroll(found.length === 0 ? [ui.text('Nobody has that name.')] : found.map(entry => ui.studio.row({ id: `people.who.${entry.id}`, label: entry.displayName, words: `${placeName(next, entry.home.spaceId)}, ${clock(workHours(next, entry).from)} to ${clock(workHours(next, entry).to)}`, picture: () => this.app.pictures.somebody(entry), chosen: entry.id === person.id, onPress: () => this.show(entry.id) })))], close);
  }
  #ask(what: 'person' | 'new'): void { this.settle(); this.#search = this.#empty(); this.#asking = what; this.app.refresh(); setTimeout(() => { this.app.root.arrange(); const field = this.app.root.entries().find(({ element }) => element.props['editor'] === this.#search)?.element; if (field) this.app.root.focus.set(field, 'pointer'); }, 0); }
  #shelf(people: readonly Person[], person: Person, room: number): UiElement {
    const { studio } = ui, extra = this.writable ? 1 : 0, tile = room > 1200 ? 72 : 56, places = Math.floor((room - 16) / (SHELF_CHOICE - 56 + tile)) - extra, fit = Math.max(2, places - (people.length > places ? 1 : 0)), at = Math.max(0, Math.min(people.indexOf(person) - Math.floor(fit / 2), people.length - fit)), layout = uiStudioLook() === 'now' ? { width: uiFixed(tile) } : {}, run = uiStudioLook() === 'now' ? people.slice(at, at + fit) : studioShelfRun(people, people.indexOf(person), ({ displayName }) => displayName, room - 72 - extra * 50);
    return studio.band({ id: 'people.shelf', edge: 'bottom', layout: { width: 'grow', height: uiFixed(UI_STUDIO_SHELF), padding: { left: 6, right: 6, top: 4 }, gap: 2, overflow: 'clip', ...(room > 900 ? { justify: 'center' as const } : {}) }, children: [
      ...run.map(entry => studio.choice({ id: `people.person.${entry.id}`, label: entry.displayName, picture: () => this.app.pictures.somebody(entry), fit: 'contain', layout, chosen: entry.id === person.id, onPress: () => this.show(entry.id) })),
      ...(people.length > fit ? [studio.choice({ id: 'people.who', label: `All ${people.length}`, picture: { icon: 'list' }, layout, chosen: this.#asking === 'person', onPress: () => this.#ask('person') })] : []),
      ...(extra ? [studio.choice({ id: 'people.add', label: 'New', picture: { icon: 'plus' }, layout, chosen: this.#asking === 'new', onPress: () => this.#ask('new') })] : [])] });
  }
  #floats(session: TalkSession, room: number): UiElement[] {
    const floats: UiElement[] = [], corner = (window: UiElement) => ui.flex({ position: 'absolute', inset: { right: uiFixed(4), top: uiFixed(6) } }, [window]);
    if (this.panel === 'publish') floats.push(corner(contentPublishWindow(this, session))); if (this.panel === 'before') floats.push(corner(contentBeforeWindow(this, session)));
    const news = session.error ? { state: 'needs' as const, title: 'That cannot be', words: session.error } : this.news; if (news) floats.push(ui.flex({ position: 'absolute', inset: { left: uiFixed(Math.max(4, Math.round((room - 260) / 2))), bottom: uiFixed(6) } }, [contentNews(this, news)]));
    return floats;
  }
}
