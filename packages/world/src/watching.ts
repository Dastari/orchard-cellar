import { table, t } from 'spacetimedb/server';
import {
  biomeGround, bridgeSurface, surfaceGround, brightnessOf, casts, coverOf, hearsNoise, hearsPlaced, lookAgain, lureDraws, looksAtTick, mapLamps, mapLampsNear, MOST_COVER, ownReach, placedLamp, plantAt, radiance, RUSTLE_TICKS, shroudStep,
  sightLines, sightShare, aboveStreets, STILL_TICKS, TILE_SIZE_FIXED, tileLight, type CarriedLamp, type CollisionMap, type ContentRegistry, type CreatureSenses, type LureTurn, type MapLampSource,
  type PlacedNoise, type RgbColor, type SightLines, type StepGround, type TileLamp, type WatcherFacing,
} from '@orchard/sim';
import { deckAt } from '@orchard/sim/deck';
import type { WorldReducerContext as Context } from './index.js';
import type { StandingNoise } from './noises.js';
import { inMist } from './spell-guards.js';

/** How well each player is hidden. Private: nobody else learns the number, only one of four steps for the picture. */
export const player_cover = table({ name: 'player_cover' }, {
  identity: t.identity().primaryKey(),
  cover: t.u8(),
  /** Since when the player has been standing still; 0 while walking. */
  stillSince: t.u64(),
  /** The plant the player stands in: 0 none, 1 a bush, 2 tall grass. */
  plant: t.u8(),
  /** Until when the leaves can still be heard after they went in or out. */
  rustlesUntil: t.u64(),
});
/** A watcher in doubt. No row means calm, so a quiet island holds none. */
export const npc_doubt = table({ name: 'npc_doubt' }, {
  npcId: t.u64().primaryKey(),
  /** Whether the last look still saw somebody. */
  seen: t.bool(),
  /** Seen: when the watcher is sure. Not seen: when it calms down. */
  dueTick: t.u64(),
  /** Where the shape or the noise was. */
  x: t.i32(),
  y: t.i32(),
});

type Player = NonNullable<ReturnType<Context['db']['player_position']['identity']['find']>>;
type Npc = NonNullable<ReturnType<Context['db']['world_npc']['id']['find']>>;
type Place = { readonly x: number; readonly y: number };
type Placeable = NonNullable<ReturnType<Context['db']['world_placeable']['id']['find']>>;

/** What a place looks like this tick. Each part is worked out only when somebody asks for it. */
export interface WatchedPlace {
  readonly collision: CollisionMap;
  /** Only what is too tall to look over, where that is known. */
  readonly tall?: () => CollisionMap | null;
  /** The sky, or the fixed light of a room. */
  readonly radiance: number;
  readonly raining: boolean;
  readonly lampsLit: boolean;
  /** The lights that somebody else in the place carries. */
  readonly carried?: () => readonly CarriedLamp[];
  /** The published map, where there is one. */
  readonly map: MapLampSource | null;
  readonly paintedGround?: (tileX: number, tileY: number) => StepGround | undefined;
  readonly biomeAt: ((tileX: number, tileY: number) => string | undefined) | null;
}
export const roomRadiance = (ambient: RgbColor): number => radiance(ambient);

const PLANTS = [undefined, 'bush', 'tall_grass'] as const;
export function stepGround(place: Pick<WatchedPlace, 'biomeAt'> & Partial<WatchedPlace>, tileX: number, tileY: number, up = false): StepGround {
  if (up || !place.collision || !deckAt(place.collision, tileX, tileY)) {
    const deck = bridgeSurface(place.map?.objects, tileX, tileY);
    if (deck || up) return surfaceGround(deck ?? 'stone_bridge');
  }
  return place.paintedGround?.(tileX, tileY) ?? biomeGround(place.biomeAt === null ? null : place.biomeAt(tileX, tileY));
}

/** How far a watcher notices this one, in permille of its senses. */
export type NoticeOf = (player: Player) => number;
export interface Watch {
  /** Works out the cover of the players whose turn it is, a fifth of them each tick. */
  readonly settleCovers: () => void;
  /** One look and one listen of a shy animal. With `behindLow` it goes over counters and tables too, which then hide somebody by that much and no more. `sure` names whom it is sure of. */
  readonly look: (npc: Npc, senses: CreatureSenses, asleep: boolean, among?: readonly Player[], noticeOf?: NoticeOf, behindLow?: number) => { readonly mood: 'calm' | 'doubt'; readonly towards?: Place; /** Something thrown clacked beside it: an animal runs from that. */ readonly lure?: StandingNoise } | { readonly mood: 'sure'; readonly towards: Player };
  /** Noises a camp can hear even from outside its patrol area. */
  readonly campNoises: readonly StandingNoise[];
  /** The noises that began in this tick, each of them once: for those who do not take turns with looking. */
  readonly newNoises: readonly StandingNoise[];
  /** Whether somebody hears one of them, with walls and rain. 1,000 hears like a person awake, 500 like somebody asleep. */
  readonly hears: (npc: Npc, noise: PlacedNoise, hearingPermille: number) => boolean;
  /** Whom a watcher who is awake already sees at this moment, or hears if it sees nobody. */
  readonly notices: (npc: Npc, senses: CreatureSenses, among: readonly Player[], noticeOf?: NoticeOf, behindLow?: number) => { readonly seen?: Player; readonly heard?: Place };
  /** Whether a watcher sees somebody who lies there. Leaves and the dark hide them as they hide a player, but not within `sureTiles`: there only a wall does. */
  readonly finds: (npc: Npc, senses: CreatureSenses, lying: Npc, sureTiles?: number) => boolean;
}
interface Seen { readonly cover: number; readonly lit: boolean; readonly noise: number }

/** What makes a noise and does not stand on the row of the player. Whoever leaves it out hears none of it. */
export interface LoudDeeds {
  readonly castsOf?: (identity: Player['identity']) => Iterable<{ readonly release: bigint }>;
  readonly ridesHorse?: (identity: Player['identity']) => boolean;
  readonly picksLock?: (identity: Player['identity']) => boolean;
  /** The list of noises, those that stand in this tick. */
  readonly noises?: readonly StandingNoise[];
}
/** The watching of one tick. `players` are the ones online, after everybody has moved. */
export function watchTick(ctx: Context, registry: ContentRegistry, tick: bigint, players: readonly Player[], placeOf: (spaceId: number) => WatchedPlace | null,
  loud: LoudDeeds = {}): Watch {
  const places = new Map<number, { readonly place: WatchedPlace; readonly lines: SightLines; readonly over: () => SightLines | null; readonly carried: () => readonly CarriedLamp[] } | null>();
  const placed = new Map<string, readonly TileLamp[]>();
  const known = new Map<string, Seen>();
  const at = (spaceId: number) => {
    let found = places.get(spaceId);
    if (found === undefined) {
      const place = placeOf(spaceId);
      let over: SightLines | null | undefined, carried: readonly CarriedLamp[] | undefined;
      places.set(spaceId, found = place === null ? null : { place, lines: sightLines(place.collision),
        carried: () => carried ??= place.carried?.() ?? [],
        over: () => { if (over === undefined) { const tall = place.tall?.() ?? null; over = tall === null ? null : sightLines(tall); } return over; } });
    }
    return found;
  };
  const lampsIn = (spaceId: number, chunkX: number, chunkY: number): readonly TileLamp[] => {
    const key = `${spaceId}:${chunkX}:${chunkY}`;
    let lamps = placed.get(key);
    if (lamps === undefined) {
      const found: TileLamp[] = [];
      for (const row of ctx.db.world_placeable.by_chunk.filter([spaceId, chunkX, chunkY])) {
        const lamp = row.carriedBy === undefined ? lampOf(registry, row) : null;
        if (lamp !== null) found.push(lamp);
      }
      placed.set(key, lamps = found);
    }
    return lamps;
  };
  const carriesLight = (player: Player): boolean => player.equippedLit
    && registry.items.get(`item:${player.equippedKind}`)?.light !== undefined;
  const lightAt = (player: Pick<Player, 'spaceId' | 'x' | 'y' | 'chunkX' | 'chunkY'>, lit: boolean): number => {
    const here = at(player.spaceId);
    if (here === null) return 1;
    if (lit) return 1;
    // By day no lamp makes a difference worth looking for.
    if (brightnessOf(here.place.radiance) > .85) return 1;
    const lamps = here.place.map === null ? [] : [...mapLampsNear(mapLamps(here.place.map, registry), player.chunkX, player.chunkY)];
    for (let y = player.chunkY - 1; y <= player.chunkY + 1; y += 1) for (let x = player.chunkX - 1; x <= player.chunkX + 1; x += 1) {
      lamps.push(...lampsIn(player.spaceId, x, y));
    }
    // Whoever goes about with a light lights the level they walk on: a guard on a wall not the street below it.
    const above = aboveStreets(player, here.place.collision);
    for (const lamp of here.carried()) if (aboveStreets(lamp, here.place.collision) === above) lamps.push(lamp);
    return tileLight(player, here.place.radiance, lamps, here.place.lampsLit, lamp => here.lines.shaded(player, lamp));
  };
  const seenAs = (player: Player): Seen => {
    const key = player.identity.toHexString();
    let seen = known.get(key);
    if (seen === undefined) {
      const place = at(player.spaceId)?.place, input = ctx.db.player_input.identity.find(player.identity);
      const hidden = ctx.db.player_cover.identity.find(player.identity), rain = place?.raining === true;
      const ground = place === undefined ? 'soft' : stepGround(place, Math.floor(player.x / 256), Math.floor(player.y / 256), player.deck);
      const noise = ownReach(player, {
        running: input?.sprinting === true, ridesHorse: loud.ridesHorse?.(player.identity) === true, casting: casts(loud.castsOf?.(player.identity) ?? [], tick),
        picksLock: loud.picksLock?.(player.identity) === true, rustles: hidden !== null && tick < hidden.rustlesUntil, ground, raining: rain,
      }, tick);
      known.set(key, seen = { cover: hidden?.cover ?? 0, lit: carriesLight(player), noise });
    }
    return seen;
  };
  const misted = new Map<Player, boolean>();
  const inTheMist = (player: Player): boolean => { let hidden = misted.get(player); if (hidden === undefined) misted.set(player, hidden = inMist(ctx.db, player, tick)); return hidden; };
  /** The clearest sight and the first noise, of everybody who is about. */
  const perceive = (npc: Npc, common: CreatureSenses, among: readonly Player[], noticeOf?: NoticeOf, behindLow?: number, alarmed = false) => {
    const watcher = { x: npc.x, y: npc.y, deck: npc.deck, facing: npc.facing as WatcherFacing };
    let share: number | null = null, seen: Player | undefined, heard: Place | undefined, placed: StandingNoise | undefined;
    for (const player of among) {
      if (player.spaceId !== npc.spaceId) continue;
      const notice = noticeOf?.(player) ?? 1000, target = seenAs(player);
      const senses = notice === 1000 ? common : { ...common, sightTiles: common.sightTiles * notice / 1000, hearingPermille: common.hearingPermille * notice / 1000 };
      const sightOf = (cover: number): number | null => inTheMist(player) ? null : sightShare(watcher, senses, player, cover, target.lit);
      let here = sightOf(target.cover);
      if (here !== null && (share === null || here < share) && at(npc.spaceId)?.lines.blocked(watcher, player) === true) {
        // Something low only makes it harder, something tall stops the look.
        const over = behindLow === undefined ? null : at(npc.spaceId)?.over() ?? null;
        here = behindLow === undefined || over === null || over.blocked(watcher, player) ? null : sightOf(Math.min(MOST_COVER, target.cover + behindLow));
      }
      if (here !== null && (share === null || here < share)) { share = here; seen = player; }
      heard ??= hearsNoise(watcher, senses, { x: player.x, y: player.y, reach: target.noise },
        () => at(npc.spaceId)?.lines.blocked(watcher, player) === true) ? player : undefined;
    }
    // Whoever is sure of somebody already does not care for a pebble. A door or a shout counts as made by those it looks out for: whoever is no business of a camp does not wake it. A pebble or a wild chest can be outside the patrol area. Only the place of the noise matters then.
    if (heard === undefined) for (const noise of loud.noises ?? []) if (noise.spaceId === npc.spaceId && !(alarmed && noise.lure > 0) && (noise.lure > 0 || noise.wildLock || among.some(({ identity }) => identity.isEqual(noise.maker)))
      && hearsPlaced(noise, npc, { raining: at(npc.spaceId)?.place.raining === true, hearing: () => common.hearingPermille,
        walled: () => at(npc.spaceId)?.lines.blocked(watcher, noise) === true })) {
        placed = noise; heard = noise.lure === 0 ? noise : lureDraws(npc, { ...noise, turn: noise.lure as LureTurn }); break;
      }
    return { share, seen, heard, placed };
  };
  return {
    campNoises: (loud.noises ?? []).filter(({ lure, wildLock }) => lure > 0 || wildLock),
    settleCovers: () => {
      for (const [index, player] of players.entries()) {
        const before = ctx.db.player_cover.identity.find(player.identity);
        // Whoever walks on or stops is looked at once more straight away: that is when the shroud should answer.
        const still = !player.moving, changed = before === null || still !== (before.stillSince !== 0n);
        if (!changed && !looksAtTick(BigInt(index), tick)) continue;
        const stillSince = !still ? 0n : before === null || changed ? tick : before.stillSince;
        const map = at(player.spaceId)?.place.map ?? null, plant = map === null ? null : plantAt(map, player);
        const planted = plant === null ? 0 : PLANTS.indexOf(plant);
        const rustlesUntil = before !== null && before.plant !== planted ? tick + BigInt(RUSTLE_TICKS) : before?.rustlesUntil ?? 0n;
        const cover = coverOf({
          light: lightAt(player, carriesLight(player)), low: player.low, still: still && tick >= stillSince + BigInt(STILL_TICKS),
          wet: at(player.spaceId)?.place.raining === true, ...(plant === null ? {} : { plant }),
        });
        const next = { identity: player.identity, cover, stillSince, plant: planted, rustlesUntil };
        if (before === null) ctx.db.player_cover.insert(next);
        else if (before.cover !== cover || before.stillSince !== stillSince || before.plant !== planted) ctx.db.player_cover.identity.update(next);
        const shroud = player.low ? shroudStep(cover) : 0;
        if (player.shroud !== shroud) ctx.db.player_position.identity.update({ ...player, shroud });
      }
    },
    look: (npc, senses, asleep, among = players, noticeOf, behindLow) => {
      const before = ctx.db.npc_doubt.npcId.find(npc.id);
      if (!looksAtTick(npc.id, tick)) return { mood: before === null ? 'calm' : 'doubt' };
      const awake = asleep ? { ...senses, sightTiles: 0, hearingPermille: senses.hearingPermille / 2 } : senses;
      const { share, seen, heard, placed } = perceive(npc, awake, among, noticeOf, behindLow);
      const outcome = lookAgain(before, share, heard !== undefined, tick), towards = seen ?? heard;
      if (outcome.mood !== 'doubt') {
        if (before !== null) ctx.db.npc_doubt.npcId.delete(npc.id);
        return outcome.mood === 'sure' ? { mood: 'sure', towards: seen! } : { mood: 'calm' };
      }
      const place = towards ?? before ?? npc;
      if (before === null) ctx.db.npc_doubt.insert({ npcId: npc.id, ...outcome.doubt, x: place.x, y: place.y });
      // A new noise somewhere else draws whoever still wonders about the last one.
      else if (outcome.doubt !== before || seen === undefined && placed !== undefined) ctx.db.npc_doubt.npcId.update({ npcId: npc.id, ...outcome.doubt, x: place.x, y: place.y });
      return towards === undefined ? { mood: 'doubt' } : { mood: 'doubt', towards, ...(seen === undefined && (placed?.lure ?? 0) > 0 ? { lure: placed! } : {}) };
    },
    newNoises: (loud.noises ?? []).filter(({ madeTick }) => tick === madeTick + 1n),
    hears: (npc, noise, hearingPermille) => hearsPlaced(noise, npc, { raining: at(npc.spaceId)?.place.raining === true, hearing: () => hearingPermille, walled: () => at(npc.spaceId)?.lines.blocked(npc, noise) === true }),
    notices: (npc, senses, among, noticeOf, behindLow) => {
      const { seen, heard } = perceive(npc, senses, among, noticeOf, behindLow, true);
      return seen !== undefined ? { seen } : heard !== undefined ? { heard } : {};
    },
    finds: (npc, senses, lying, sureTiles = 0) => {
      const here = at(npc.spaceId);
      if (here === null || lying.spaceId !== npc.spaceId) return false;
      if (Math.hypot(npc.x - lying.x, npc.y - lying.y) <= sureTiles * TILE_SIZE_FIXED) return !here.lines.blocked(npc, lying);
      const plant = here.place.map === null ? null : plantAt(here.place.map, lying);
      const cover = coverOf({ light: lightAt(lying, false), low: true, still: true, wet: here.place.raining, ...(plant === null ? {} : { plant }) });
      return sightShare({ x: npc.x, y: npc.y, facing: npc.facing as WatcherFacing }, senses, lying, cover) !== null && !here.lines.blocked(npc, lying);
    },
  };
}
const lampOf = (registry: ContentRegistry, row: Placeable): TileLamp | null =>
  placedLamp(registry.objects.get(row.definitionId === '' ? `object:${row.kind}` : row.definitionId as `object:${string}`), row);
