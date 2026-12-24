import { BLINK_PASSAGE, HEARTH_DOOR, homeEffect } from '@orchard/engine/travel-ways';
import { passageEffect, channelEffect, wakingEffect, lodestoneEye, type TravelLand } from '@orchard/engine/travel-effects';
import type { PortalPicture } from '@orchard/engine/portal-art';
import { artSlot } from '@orchard/engine/lazy-art';
import { drawAuthoredOverworldObject } from '@orchard/engine/overworld-art';
import type { PointLight } from '@orchard/engine/lighting';
import type { GameLodestoneModel } from '@orchard/ui/game';
import { FAR_LANDS, showMemoryStones } from '@orchard/ui/game';
import { AUTHORITY_HZ, FIXED_UNITS_PER_PIXEL as U, spellBook, TILE_SIZE_FIXED, type ContentRegistry } from '@orchard/sim';
import { isLodestoneLook, landRound, type MemoryMark } from '@orchard/sim/memory-stones';
import { recallEffect } from '@orchard/engine/travel-memory';
import { journeyEssence, lodestoneArrival, lodestoneFoot, lodestoneNetwork, refuseFreight, TRAVEL, withinTiles, type Lodestone, type LodestoneNetwork } from '@orchard/sim/travel';
import type { MagicCast, TravelCast, TravelPassage, TravelPortal, TravelRecord } from '@orchard/world-bindings/types';
import { LodestoneWindowHost } from './lodestone-window.js';
import { essenceIn, heldStones, markModel, recallModel, stoneNote, tendedStones, type CarriedItem } from './memory-stones.js';
import { SOLES, TravelStage, type TravelAir, type TravelDoor, type TravelSceneInput, type TravelShift } from './travel-stage.js';
import type { WorldInteraction } from './world-interactions.js';

/** What the journeys need of the connection. */
export interface TravelNetwork {
  ownTravel(): TravelRecord | undefined; magicCasts(): Iterable<MagicCast>; travelCasts(): Iterable<TravelCast>; travelPassages(): Iterable<TravelPassage>; travelPortals(): Iterable<TravelPortal>;
  touchLodestone(stone: string, to: string): Promise<void>; tendMemoryStone(stone: string, container: string, index: number, wipe: boolean): Promise<void>; leaveLodestone(): Promise<void>; enterPortal(portal: bigint): Promise<void>;
  travelLandReady(cast: bigint): Promise<void>; prefetchLand(tileX: number, tileY: number): Promise<void>;
}
export interface TravelHost {
  readonly network: TravelNetwork;
  readonly root: HTMLElement;
  tell(message: string, good: boolean): void; fail(error: unknown): void;
  /** The game stops listening to keys that are held while a window opens. */ suspend(): void; resume(): void;
  /** Paints the figure of somebody as it stands now, soles at the point given; false while its clothes are still loading. */
  figure(id: string, context: CanvasRenderingContext2D, solesX: number, solesY: number, scale: number): boolean | void;
}
export interface TravelView {
  readonly registry: ContentRegistry; readonly spaceId: number; readonly own: string | null; readonly tick: number;
  readonly carried: () => Iterable<CarriedItem>; readonly content: () => Parameters<typeof refuseFreight>[1]; readonly itemName: (kind: string) => string;
}
/** The stone opens its eye in this many ticks; the pictures of the waking are 180 ms each. */
const WAKING_TICKS = 22;
/** The traveller begins to come apart this long before the journey, and is together again this long after it. */
const GOING_TICKS = 12, COMING_TICKS = 15;
/** A far land that takes longer than this gets the usual note. */
const LONG_CROSSING_MS = 4_000;
/** Blink is over in the time of two steps: the body where it was, the pictures left behind on the way, the body where it is. */
const BLINK_GOING = 8, BLINK_COMING = 9, BLINK_GHOST = 12;
/** From where on the land behind a door is fetched, so that nobody has to wait on the threshold. */
const FETCH_TILES = 9;
const STONE_LIGHT = { r: 127, g: 240, b: 216 } as const;
const ASSETS: Readonly<Record<TravelLand, string>> = { grass: 'prop_lodestone', falls: 'prop_lodestone', fern: 'prop_lodestone_fern', sand: 'prop_lodestone_sand', ash: 'prop_lodestone_ash' };
const footOf = (stone: Lodestone): { x: number; y: number } => ({ x: (stone.tileX + .5) * 16, y: (stone.tileY + .95) * 16 });
const seconds = (ticks: number): string => { const all = Math.ceil(ticks / AUTHORITY_HZ); return all >= 60 ? `${Math.floor(all / 60)}:${String(all % 60).padStart(2, '0')} minutes` : all === 1 ? '1 second' : `${all} seconds`; };

type Known = Pick<TravelRecord, 'stones' | 'journeyReady' | 'fightReady' | 'marks'>;
/** Why no journey at all is possible now, or null. */
function barredNow(record: Pick<TravelRecord, 'journeyReady' | 'fightReady'>, view: Pick<TravelView, 'tick' | 'carried' | 'content' | 'itemName'>): string | null {
  const load = refuseFreight(view.carried(), view.content()), fight = Number(record.fightReady) - view.tick, rest = Number(record.journeyReady) - view.tick;
  return load !== null ? load.reason === 'cargo' ? `${view.itemName(load.itemKind)} cannot come along. Leave it behind.` : `Too much to carry. Leave ${load.leave} ${view.itemName(load.itemKind)} behind.`
    : fight > 0 ? `Not in a fight. Wait ${seconds(fight)}.` : rest > 0 ? `You have just travelled. Wait ${seconds(rest)}.` : null;
}
/** What the window beside a stone says. The server has the last word; this only spares a walk to it. */
export function lodestoneModel(network: LodestoneNetwork, here: Lodestone, record: Known, view: Pick<TravelView, 'tick' | 'carried' | 'content' | 'itemName'>): GameLodestoneModel {
  const essence = essenceIn(view.carried()), awake = new Set(record.stones), barred = barredNow(record, view), stones = awake.has(here.id) ? tendedStones(heldStones(network, view.carried(), record.marks), essence) : [];
  return { title: here.name, essence, ...(stones.length === 0 ? {} : { stones }), notice: barred ?? 'Stand still for three seconds. You pay when you leave.', warns: barred !== null,
    rows: network.stones.filter(stone => stone.id !== here.id).map(stone => {
      const price = journeyEssence(network, here.land, stone.land), known = awake.has(stone.id);
      return { id: stone.id, name: stone.name, look: stone.look, known, shut: !known || barred !== null || price > essence,
        note: !known ? 'Still asleep. Find it and wake it.' : price > essence ? `Needs ${price} Essence` : `${price} Essence` };
    }) };
}

/** What the caster of a Portal chooses from. */
export function portalModel(network: LodestoneNetwork, record: Pick<TravelRecord, 'stones'>, view: Pick<TravelView, 'carried'>): GameLodestoneModel {
  const { essence: price, stones: least, passengers } = TRAVEL.portal, essence = essenceIn(view.carried()), awake = new Set(record.stones), few = awake.size < least, poor = essence < price;
  return { title: 'Portal', essence, action: 'Open', warns: few || poor,
    notice: few ? `Wake ${least} lodestones first. You have woken ${awake.size}.` : poor ? `A door needs ${price} Essence.` : `The door stands for 30 seconds and lets ${passengers} people through. It costs ${price} Essence.`,
    rows: network.stones.map(stone => { const known = awake.has(stone.id); return { id: stone.id, name: stone.name, look: stone.look, known, shut: !known || few || poor, note: known ? `${price} Essence` : 'Still asleep. Find it and wake it.' }; }) };
}

/** The spells whose target is picked in a window here. */
type ChosenKind = 'portal' | 'mark' | 'recall';
const isChosenKind = (kind: string): kind is ChosenKind => kind === 'portal' || kind === 'mark' || kind === 'recall';
/** What a finished journey is told as good news, and not as a warning. */
const GOOD_WORD = /is awake$|^The stone (?:remembers|is wiped|is full)/u;

/** Lodestones and journeys on this screen: what stands there, what can be done, and what is seen of it. */
export class TravelClient {
  readonly stage = new TravelStage();
  private readonly window: LodestoneWindowHost;
  private known: Set<string> | undefined;
  private readonly wokenAt = new Map<string, number>();
  private word: bigint | undefined;
  private readonly asked = new Set<bigint>();
  /** Doors whose far land has been sent for, and Recalls by their negative number. */ private readonly fetched = new Set<bigint>();
  private readonly views = new Map<string, PortalPicture>();
  /** The window is open to choose where a door or a Recall will lead, or which stone a Mark is for. */ private choosing: ChosenKind | null = null;
  /** Casts seen lately: a finished one still has its light to show. */
  private readonly casts = new Map<bigint, { row: TravelCast; seen: number; done: number }>();
  private readonly passed = new Map<bigint, number>();
  /** Who is about to be taken in by the door of their own hearth. */ private readonly homeward = new Map<bigint, { readonly owner: string; seen: number }>();
  private frame = 0; private tick = 0; private spaceId = -1; private own: string | null = null;
  private pictures: HTMLImageElement | undefined;
  /** When this player last came out somewhere, in the browser's time; the screen clears from light. */ private cameAt = -1e9;
  /** The journey whose far land is awaited now. */ private cross: { readonly id: bigint; readonly since: number } = { id: -1n, since: 0 };
  /** The places in this player's memory stones, as the labels and bars of the bag last heard of them. */ private marks: readonly MemoryMark[] = [];
  private network: LodestoneNetwork | null = null;
  constructor(private readonly host: TravelHost) {
    showMemoryStones({ journeys: number => this.marks.find(mark => mark.number === number)?.journeys ?? null, note: (kind, durability) => stoneNote(kind, durability, this.network, this.marks) });
    this.window = new LodestoneWindowHost(host.root, () => this.farLands(), () => host.resume());
  }
  get modal(): boolean { return this.window.isOpen; }
  closeWindow(): void { this.window.close(); }
  clear(): void { this.stage.clear(); this.casts.clear(); this.passed.clear(); this.asked.clear(); this.known = undefined; this.word = undefined; this.wokenAt.clear(); this.window.close(); }
  farLands(): HTMLImageElement | undefined {
    if (this.pictures === undefined) { this.pictures = new Image(); this.pictures.src = FAR_LANDS.source; }
    return this.pictures.complete && this.pictures.naturalWidth > 0 ? this.pictures : undefined;
  }
  /** What is seen through a door: the land with its lodestone on the way there, the land alone on the way back. */
  private look(land: TravelLand, stone: boolean): PortalPicture | undefined {
    const key = `${land}:${stone}`, kept = this.views.get(key); if (kept !== undefined) return kept; const strip = this.farLands(); if (strip === undefined) return undefined;
    const { width, height, order } = FAR_LANDS, canvas = document.createElement('canvas'); canvas.width = width; canvas.height = height; const context = canvas.getContext('2d', { willReadFrequently: true }); if (context === null) return undefined;
    context.drawImage(strip, -width * (order.indexOf(land) + (stone ? 0 : order.length)), 0); const picture = { width, height, x: width / 2, y: 62, data: context.getImageData(0, 0, width, height).data }; this.views.set(key, picture); return picture;
  }
  private chosenModel(kind: ChosenKind, network: LodestoneNetwork, record: TravelRecord, view: TravelView): GameLodestoneModel {
    if (kind === 'portal') return portalModel(network, record, view); const stones = heldStones(network, view.carried(), record.marks), essence = essenceIn(view.carried());
    return kind === 'mark' ? markModel(stones, essence) : recallModel(stones, essence, barredNow(record, view));
  }
  /** Opens the window in which the caster of a Portal picks a stone, or that of a Mark or Recall one from the bag. */
  choose(kind: string, view: TravelView, cast: (subject: string) => void): void {
    const network = lodestoneNetwork(view.registry), record = this.host.network.ownTravel(); if (network === null || record === undefined || !isChosenKind(kind)) return;
    this.host.suspend(); this.window.open('', this.chosenModel(kind, network, record, view), subject => { this.window.close(); cast(subject); }); this.choosing = kind;
  }
  /** Whether this person is drawn as light now, and not as usual. Players are drawn before the news of the server is read
   * here, so whoever has only just come out is found in the rows. */
  passing(id: string): boolean {
    if (this.stage.replaces(id)) return true;
    for (const row of this.host.network.travelPassages()) if (row.coming && row.spaceId === this.spaceId && !this.passed.has(row.id) && this.tick - Number(row.tick) <= 40 && row.owner.toHexString() === id) return true;
    return false;
  }
  /** This player has just blinked, and the pictures have not shown it yet. */
  blinked(): boolean { const own = this.own; for (const row of this.host.network.travelPassages()) if (row.kind === 'blink' && row.coming && row.spaceId === this.spaceId && !this.passed.has(row.id) && row.owner.toHexString() === own) return true; return false; }
  private ownCast(own: string | null): TravelCast | undefined { for (const cast of this.host.network.travelCasts()) if (cast.owner.toHexString() === own) return cast; return undefined; }

  interactions(view: TravelView, player: { readonly x: number; readonly y: number }): WorldInteraction<never>[] {
    const network = lodestoneNetwork(view.registry); if (network === null) return [];
    const { network: doors } = this.host;
    if (this.ownCast(view.own) === undefined) for (const door of doors.travelPortals()) if (door.entrance && door.spaceId === view.spaceId && door.guests > 0 && view.tick < Number(door.closes) && withinTiles(player, door, TRAVEL.doorTiles)) {
      const stone = network.byId.get(door.stone); if (stone === undefined) continue;
      return [{ kind: 'travel_portal', stableId: `travel_portal:${door.id}`, x: door.x, y: door.y, reachFixed: TRAVEL.doorTiles * TILE_SIZE_FIXED, prompt: `[E] Step through to the ${stone.name}`, activate: () => { doors.enterPortal(door.id).catch(error => this.host.fail(error)); } }];
    }
    if (network.spaceId !== view.spaceId) return [];
    const record = this.host.network.ownTravel(); if (record === undefined) return [];
    const stone = network.stones.find(one => withinTiles(player, lodestoneFoot(one), TRAVEL.reachTiles - .25)); if (stone === undefined) return [];
    const { x, y } = lodestoneFoot(stone), offer = (prompt: string, activate: () => void): WorldInteraction<never>[] => [{ kind: 'lodestone', stableId: `lodestone:${stone.id}`, x, y, reachFixed: TRAVEL.reachTiles * TILE_SIZE_FIXED, prompt: `[E] ${prompt}`, activate }];
    const { network: server } = this.host, call = (promise: Promise<void>): void => { promise.catch(error => this.host.fail(error)); };
    if (this.ownCast(view.own) !== undefined) return offer('Let go of the stone', () => call(server.leaveLodestone()));
    if (!record.stones.includes(stone.id)) return offer(`Wake the ${stone.name}`, () => call(server.touchLodestone(stone.id, '')));
    return offer(`Travel from the ${stone.name}`, () => {
      this.choosing = null; this.host.suspend(); this.window.open(stone.id, lodestoneModel(network, stone, record, view), to => { this.window.close(); call(server.touchLodestone(stone.id, to)); },
        (cell, wipe) => { const [container = '', index = ''] = cell.split(':'); call(server.tendMemoryStone(stone.id, container, Number(index), wipe)); });
    });
  }

  /** Everything that follows from the rows of the server, once a picture. */
  update(view: TravelView, input: Omit<TravelSceneInput, 'doors' | 'airs'>, sceneDoors?: (picture: PortalPicture | undefined) => readonly TravelDoor[]): void {
    if (view.spaceId !== this.spaceId) { this.spaceId = view.spaceId; this.stage.clear(); this.casts.clear(); this.homeward.clear(); this.fetched.clear(); }
    this.frame += 1; this.tick = input.tick; this.own = view.own; const { host } = this, record = host.network.ownTravel(), network = lodestoneNetwork(view.registry), airs: TravelAir[] = []; this.network = network;
    if (record !== undefined) {
      this.marks = record.marks;
      // What was awake before we came shows no waking.
      if (this.known !== undefined) for (const stone of record.stones) if (!this.known.has(stone)) this.wokenAt.set(stone, input.tick);
      this.known = new Set(record.stones);
      if (this.word !== undefined && record.wordTick > this.word && record.word !== '') host.tell(record.word, GOOD_WORD.test(record.word));
      this.word = record.wordTick;
    }
    if (this.window.isOpen && this.choosing !== null) { if (network === null || record === undefined) this.window.close(); else this.window.refresh(this.chosenModel(this.choosing, network, record, view)); }
    else if (this.window.isOpen) {
      const stone = network?.byId.get(this.window.stone); if (network === null || stone === undefined || record === undefined || view.spaceId !== network.spaceId) this.window.close(); else this.window.refresh(lodestoneModel(network, stone, record, view));
    }
    const here = network !== null && network.spaceId === view.spaceId ? network : null;
    for (const row of host.network.travelCasts()) if (row.spaceId === view.spaceId) {
      const cast = this.casts.get(row.id); if (cast === undefined) this.casts.set(row.id, { row, seen: this.frame, done: -1 }); else { cast.row = row; cast.seen = this.frame; }
      const own = row.owner.toHexString() === view.own;
      if (own && !row.ready && !this.asked.has(row.id)) {
        this.asked.add(row.id); const to = network?.byId.get(row.to), ready = (): void => { host.network.travelLandReady(row.id).catch(() => undefined); };
        if (to === undefined) ready(); else { const place = lodestoneArrival(to); void host.network.prefetchLand(place.tileX, place.tileY).then(ready, ready); }
      }
    }
    for (const row of host.network.travelPassages()) if (row.spaceId === view.spaceId) this.pass(row, view, here, airs);
    for (const [id, cast] of this.casts) {
      const { row } = cast, owner = row.owner.toHexString(), stone = here?.byId.get(row.stone);
      if (cast.seen !== this.frame) {
        if (cast.done < 0) {
          const ended = input.tick >= Number(row.ends) - 3; cast.done = input.tick;
          if (row.kind !== 'wake' || !ended) { if (![...host.network.travelPassages()].some(passage => passage.owner.isEqual(row.owner) && passage.tick >= row.start)) this.stage.unshift(owner); this.casts.delete(id); continue; }
        } else if (input.tick - cast.done > 60) { this.casts.delete(id); continue; }
      }
      if (row.kind === 'door') {
        const door = this.doorOf(row.stone); if (cast.done < 0 && door !== undefined) this.stage.shift({ ...this.figure(owner, row.x / U, row.y / U, this.tick, TRAVEL.doorTicks, false), kind: 'door', side: door.x < row.x ? -1 : 1, door: doorKey(door), doorX: door.x / U, doorY: door.y / U - SOLES });
        continue;
      }
      if (stone === undefined) continue; const foot = footOf(stone);
      airs.push({ key: `cast:${id}`, effect: row.kind === 'wake' ? wakingEffect(stone.look) : channelEffect(stone.look), x: foot.x, y: foot.y, soleX: row.x / U, soleY: row.y / U - SOLES, start: Number(row.start), done: cast.done, own: owner === view.own });
      if (row.kind !== 'wake' && row.ready && cast.done < 0 && input.tick >= Number(row.ends) - GOING_TICKS) this.go(owner, row.x / U, row.y / U, input.tick);
    }
    this.home(view); this.recalls(view, network, record?.marks ?? [], airs);
    this.stage.update({ ...input, doors: [...this.doors(view, network, input), ...sceneDoors?.(this.look('grass', false)) ?? []], airs });
  }
  private doorOf(id: string): TravelPortal | undefined { for (const door of this.host.network.travelPortals()) if (String(door.id) === id) return door; return undefined; }
  /** The doors that stand here, and those that are only just being torn. */
  private doors(view: TravelView, network: LodestoneNetwork | null, input: Pick<TravelSceneInput, 'viewerX' | 'viewerY'>): TravelDoor[] {
    const doors: TravelDoor[] = [], land = (space: number, x: number, y: number): TravelLand => landAt(network?.spaceId === space ? network : null, x / TILE_SIZE_FIXED, y / TILE_SIZE_FIXED);
    for (const row of this.host.network.travelPortals()) if (row.spaceId === view.spaceId) {
      const stone = network?.byId.get(row.stone)?.look ?? 'grass', opened = Number(row.opened), here = row.entrance ? land(row.spaceId, row.x, row.y) : stone, there = row.entrance ? stone : land(row.otherSpace, row.otherX, row.otherY);
      doors.push({ id: doorKey(row), x: row.x / U, y: row.y / U - SOLES, begun: opened - PORTAL_CAST_TICKS, opened, closes: Number(row.closes), cast: false, here, there, picture: this.look(there, row.entrance) });
      if (row.entrance && !this.fetched.has(row.id) && Math.hypot(row.x / U - input.viewerX, row.y / U - input.viewerY) < FETCH_TILES * 16) { this.fetched.add(row.id); this.host.network.prefetchLand(Math.floor(row.otherX / TILE_SIZE_FIXED), Math.floor(row.otherY / TILE_SIZE_FIXED)).catch(() => undefined); }
    }
    for (const cast of this.host.network.magicCasts()) if (cast.spaceId === view.spaceId && !cast.release) {
      const spell = spellBook(view.registry).spells.get(cast.spell); if (spell?.spellKind !== 'portal') continue;
      const at = { x: cast.aimX, y: cast.aimY }, there = network?.byId.get(cast.subject)?.look ?? 'grass', begun = Number(cast.start), opened = begun + spell.castTicks;
      if (!doors.some(door => door.id === doorKey(at))) doors.push({ id: doorKey(at), x: at.x / U, y: at.y / U - SOLES, begun, opened, closes: opened + TRAVEL.portal.openTicks, cast: true, here: land(cast.spaceId, at.x, at.y), there, picture: this.look(there, true) });
    }
    return doors;
  }
  /** The ground of the place in the stone comes round the caster like the hand of a clock, for everyone who looks on. */
  private recalls(view: TravelView, network: LodestoneNetwork | null, marks: readonly MemoryMark[], airs: TravelAir[]): void {
    for (const cast of this.host.network.magicCasts()) if (cast.spaceId === view.spaceId && !cast.release && spellBook(view.registry).spells.get(cast.spell)?.spellKind === 'recall') {
      const [number = '', look = ''] = cast.subject.split(':'), own = cast.owner.toHexString() === view.own, x = cast.x / U, y = cast.y / U - SOLES;
      airs.push({ key: `recall:${cast.id}`, effect: recallEffect(isLodestoneLook(look) ? look : 'grass'), x, y, soleX: x, soleY: y, start: Number(cast.start), done: -1, own });
      const mark = own && !this.fetched.has(-cast.id) ? marks.find(one => one.number === Number(number)) : undefined;
      if (mark !== undefined && mark.spaceId === network?.spaceId) { this.fetched.add(-cast.id); this.host.network.prefetchLand(mark.tileX, mark.tileY).catch(() => undefined); }
    }
  }
  /** The door of a hearth takes its caster in during the last moments of the cast, before the server has moved anybody. */
  private home(view: TravelView): void {
    for (const cast of this.host.network.magicCasts()) if (cast.spaceId === view.spaceId && !cast.release && !this.homeward.has(cast.id)) {
      const spell = spellBook(view.registry).spells.get(cast.spell); if (spell?.spellKind !== 'home' && spell?.spellKind !== 'recall' || this.tick < Number(cast.start) + spell.castTicks - GOING_TICKS) continue;
      const owner = cast.owner.toHexString(); this.homeward.set(cast.id, { owner, seen: this.frame });
      this.stage.shift({ ...this.figure(owner, cast.x / U, cast.y / U, this.tick, GOING_TICKS, false), ...(spell.spellKind === 'home' ? { kind: 'blink', warm: true } as const : {}) });
    }
    for (const [id, one] of this.homeward) {
      if ([...this.host.network.magicCasts()].some(cast => cast.id === id)) one.seen = this.frame;
      else if (this.frame - one.seen > 1) { if (![...this.host.network.travelPassages()].some(row => (row.kind === 'hearth' || row.kind === 'recall') && row.owner.toHexString() === one.owner && this.tick - Number(row.tick) < 60)) this.stage.unshift(one.owner); this.homeward.delete(id); }
    }
  }
  private go(owner: string, x: number, y: number, tick: number): void { this.stage.shift(this.figure(owner, x, y, tick, GOING_TICKS, false)); }
  private figure(owner: string, x: number, y: number, start: number, ticks: number, coming: boolean): TravelShift {
    return { id: owner, kind: 'rise', coming, start, ticks, side: 1, x, y, ...(coming ? {} : { stays: 90 }), draw: (context, solesX, solesY, scale) => this.host.figure(owner, context, solesX, solesY, scale) };
  }
  private pass(row: TravelPassage, view: TravelView, network: LodestoneNetwork | null, airs: TravelAir[]): void {
    const owner = row.owner.toHexString(), own = owner === view.own, x = row.x / U, y = row.y / U; let from = this.passed.get(row.id);
    if (from === undefined) {
      if (this.passed.size > 64) this.passed.clear();
      // The smooth clock runs a little behind the rows: whoever has come is shown coming from the first picture on.
      const age = this.tick - Number(row.tick);
      this.passed.set(row.id, from = own || age <= 4 ? this.tick : age > 40 ? -1e6 : Number(row.tick));
      if (from > 0 && row.kind === 'blink') this.blink(row, owner, own, from);
      else if (from > 0 && row.kind === 'door') { if (row.coming) this.comeOut(row, owner, own, from); }
      else if (row.coming && from > 0) {
        this.stage.shift({ ...this.figure(owner, x, y, from, COMING_TICKS, true), own, ...(row.kind === 'hearth' ? { kind: 'blink', warm: true } as const : {}) });
        if (own) this.cameAt = performance.now();
      }
    }
    if (from < 0) return;
    if (row.kind === 'blink') {
      const was = row.coming ? this.otherEnd(row) : undefined; if (row.coming) airs.push({ key: `pass:${row.id}`, effect: BLINK_PASSAGE, x, y: y - SOLES, soleX: (was?.x ?? row.x) / U, soleY: (was?.y ?? row.y) / U - SOLES, start: from, done: from, own });
      return;
    }
    if (row.kind === 'door') return;
    if (row.kind === 'hearth') { airs.push({ key: `pass:${row.id}`, effect: homeEffect(row.coming), x: x + HEARTH_DOOR / 2, y: y - SOLES, soleX: x, soleY: y - SOLES, start: from, done: from, own }); return; }
    airs.push({ key: `pass:${row.id}`, effect: passageEffect(landAt(network, x / 16, y / 16), row.coming), x, y: y - SOLES, soleX: x, soleY: y - SOLES, start: from, done: from, own });
  }
  /** Out of the door that stands nearest. */
  private comeOut(row: TravelPassage, owner: string, own: boolean, start: number): void {
    let door: TravelPortal | undefined, far = (8 * TILE_SIZE_FIXED) ** 2; for (const one of this.host.network.travelPortals()) if (one.spaceId === row.spaceId && !one.entrance) { const d = (one.x - row.x) ** 2 + (one.y - row.y) ** 2; if (d < far) { far = d; door = one; } }
    this.stage.shift({ ...this.figure(owner, row.x / U, row.y / U, start, COMING_TICKS, true), own, ...(door === undefined ? {} : { kind: 'door', side: door.x < row.x ? 1 : -1, door: doorKey(door), doorX: door.x / U, doorY: door.y / U - SOLES } as const) });
    if (own) this.cameAt = performance.now();
  }
  private otherEnd(row: TravelPassage): TravelPassage | undefined { for (const other of this.host.network.travelPassages()) if (other.tick === row.tick && other.coming !== row.coming && other.kind === row.kind && other.owner.isEqual(row.owner)) return other; return undefined; }
  /** The body comes apart where it was, leaves two or three pictures of itself on the way, and closes where it is. */
  private blink(row: TravelPassage, owner: string, own: boolean, start: number): void {
    if (!row.coming) return; const from = this.otherEnd(row) ?? row, dx = (row.x - from.x) / U, dy = (row.y - from.y) / U, far = Math.max(1, Math.hypot(dx, dy)), side = dx / far, down = dy / far;
    const part = (id: string, at: number, kind: 'blink' | 'ghost', after: number, ticks: number): void => this.stage.shift({ ...this.figure(id, from.x / U + dx * at, from.y / U + dy * at, start + after, ticks, false), kind, side, down, stays: 0, draw: this.figure(owner, 0, 0, 0, 0, false).draw });
    part(`${owner}:0`, 0, 'blink', 0, BLINK_GOING); const between = Math.max(1, Math.round(far / 16) - 1); for (let i = 1; i <= between; i += 1) part(`${owner}:${i}`, i / (between + 1), 'ghost', i - 1, BLINK_GHOST);
    this.stage.shift({ ...this.figure(owner, row.x / U, row.y / U, start, BLINK_COMING, true), kind: 'blink', side: -side, down: -down, own });
  }
  /** 1 when this player has just come out, falling to 0: the light that clears from the screen. */
  veil(now: number): number { const p = (now - this.cameAt) / 420; return p >= 1 || p < 0 ? 0 : (1 - p) ** 2; }
  /** This player has gone and the far land is not all there yet: the light that closes over the last picture, 0 to 1.
   * Undefined when no journey explains the wait, or when it lasts so long that a word is due. */
  crossing(now: number, own: string | null): number | undefined {
    for (const row of this.host.network.travelPassages()) if (row.coming && row.kind !== 'blink' && !this.passed.has(row.id) && row.owner.toHexString() === own) {
      if (this.cross.id !== row.id) this.cross = { id: row.id, since: now };
      const age = now - this.cross.since; return age > LONG_CROSSING_MS ? undefined : Math.min(1, age / 260);
    }
    return undefined;
  }

  /** The stones themselves, as this player knows them, and the light of those that are awake. */
  *stones(view: Pick<TravelView, 'registry' | 'spaceId'>): Iterable<{ readonly id: string; readonly x: number; readonly y: number; readonly draw: (context: CanvasRenderingContext2D, cameraX: number, cameraY: number, scale: number) => void; readonly light: PointLight | null }> {
    const network = lodestoneNetwork(view.registry); if (network === null || network.spaceId !== view.spaceId) return;
    for (const stone of network.stones) {
      const { x, y } = footOf(stone), awake = this.known?.has(stone.id) === true, since = awake ? this.tick - (this.wokenAt.get(stone.id) ?? -1e6) : -1, waking = awake && since < WAKING_TICKS, open = !awake ? 0 : waking ? Math.max(0, since) / WAKING_TICKS : 1;
      const state = !awake ? 'asleep' : waking ? 'waking' : 'awake', frame = !awake ? 0 : waking ? Math.min(5, Math.floor(since * 50 / 180)) : Math.floor(this.tick * 50 / 130) % 8;
      yield { id: stone.id, x, y, draw: (context, cameraX, cameraY, scale) => drawAuthoredOverworldObject(context, artSlot(ASSETS[stone.look]).value, state, frame, x, y, cameraX, cameraY, scale),
        light: open === 0 ? null : { worldX: x + lodestoneEye(stone.look).x, worldY: y + lodestoneEye(stone.look).y + 14, receiverDirectionWorldY: y + 6, radiusTiles: 5, color: STONE_LIGHT, strengthPerMille: Math.round(620 * open), profile: 'steady' } };
    }
  }
}
function landAt(network: LodestoneNetwork | null, tileX: number, tileY: number): TravelLand {
  return network === null ? 'grass' : landRound(network, tileX, tileY).look;
}
/** A door has the same number while it is torn and once it stands: there is never more than one on a tile. */
const doorKey = ({ x, y }: { readonly x: number; readonly y: number }): number => Math.floor(x / TILE_SIZE_FIXED) * 4096 + Math.floor(y / TILE_SIZE_FIXED);
/** How long the air had been gathering for a door that stood before we came. */
const PORTAL_CAST_TICKS = 60;
