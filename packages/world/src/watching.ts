import { table, t } from 'spacetimedb/server';
import {
  brightnessOf, coverOf, hearsNoise, lookAgain, looksAtTick, mapLamps, mapLampsNear, MOST_COVER, noiseReach, placedLamp, plantAt, radiance, RUSTLE_TICKS, shroudStep,
  sightLines, sightShare, aboveStreets, STILL_TICKS, TILE_SIZE_FIXED, tileLight, type CarriedLamp, type CollisionMap, type ContentRegistry, type CreatureSenses, type Gait, type MapLampSource,
  type NoiseKind, type RgbColor, type SightLines, type StepGround, type TileLamp, type WatcherFacing,
} from '@orchard/sim';
import type { WorldReducerContext as Context } from './index.js';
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
  readonly biomeAt: ((tileX: number, tileY: number) => string | undefined) | null;
}
export const roomRadiance = (ambient: RgbColor): number => radiance(ambient);

const PLANTS = [undefined, 'bush', 'tall_grass'] as const;
const HARD_GROUND: ReadonlySet<string> = new Set(['paving', 'highland', 'ridge', 'coastal_cliff', 'dirt_ridge']);
const HUSHED_GROUND: ReadonlySet<string> = new Set(['beach', 'desert', 'desert_shore', 'oasis', 'volcanic_ash', 'black_beach']);
export function stepGround(place: Pick<WatchedPlace, 'biomeAt'>, tileX: number, tileY: number): StepGround {
  if (place.biomeAt === null) return 'boards';
  const biome = place.biomeAt(tileX, tileY) ?? '';
  return HARD_GROUND.has(biome) ? 'hard' : HUSHED_GROUND.has(biome) ? 'hushed' : 'soft';
}

/** How long a blow or a jump can be heard. The last action stays on the row of a player long after it is over. */
export const DEED_TICKS = 10n;
/** What hands and feet are doing, as the loudest noise of the moment. */
export function noiseOf(player: Pick<Player, 'moving' | 'low' | 'actionKind' | 'actionStartedTick'>, running: boolean, tick: bigint): NoiseKind {
  const gait: Gait = !player.moving ? 'still' : player.low ? 'low' : running ? 'run' : 'walk';
  if (player.actionKind === 'quiet_drag' && player.moving) return 'drag';
  if (tick >= player.actionStartedTick + DEED_TICKS) return gait;
  if (player.actionKind === 'quiet_pipe' || player.actionKind === 'quiet_cloth' || player.actionKind === 'quiet_line') return gait === 'still' ? 'dart' : gait;
  if (player.actionKind === 'quiet_cosh') return 'cosh';
  if (player.actionKind === 'swing_axe' || player.actionKind === 'swing_pickaxe') return 'work';
  if (player.actionKind === 'swing_sword') return 'fight';
  if (player.actionKind === 'ranged_weapon') return gait === 'run' ? gait : 'arrow';
  if (player.actionKind === 'jump') return 'jump';
  return gait;
}

/** How far a watcher notices this one, in permille of its senses. */
export type NoticeOf = (player: Player) => number;
export interface Watch {
  /** Works out the cover of the players whose turn it is, a fifth of them each tick. */
  readonly settleCovers: () => void;
  /** One look and one listen of a shy animal. With `behindLow` it goes over counters and tables too, which then hide somebody by that much and no more. `sure` names whom it is sure of. */
  readonly look: (npc: Npc, senses: CreatureSenses, asleep: boolean, among?: readonly Player[], noticeOf?: NoticeOf, behindLow?: number) => { readonly mood: 'calm' | 'doubt'; readonly towards?: Player } | { readonly mood: 'sure'; readonly towards: Player };
  /** Whom a watcher who is awake already sees at this moment, or hears if it sees nobody. */
  readonly notices: (npc: Npc, senses: CreatureSenses, among: readonly Player[], noticeOf?: NoticeOf, behindLow?: number) => { readonly seen?: Player; readonly heard?: Player };
  /** Whether a watcher sees somebody who lies there. Leaves and the dark hide them as they hide a player, but not within `sureTiles`: there only a wall does. */
  readonly finds: (npc: Npc, senses: CreatureSenses, lying: Npc, sureTiles?: number) => boolean;
}
interface Seen { readonly cover: number; readonly lit: boolean; readonly noise: number }

/** The watching of one tick. `players` are the ones online, after everybody has moved. */
export function watchTick(ctx: Context, registry: ContentRegistry, tick: bigint, players: readonly Player[], placeOf: (spaceId: number) => WatchedPlace | null): Watch {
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
      const steps = noiseReach(noiseOf(player, input?.sprinting === true, tick), {
        ground: place === undefined ? 'soft' : stepGround(place, Math.floor(player.x / 256), Math.floor(player.y / 256)), rain,
      });
      known.set(key, seen = {
        cover: hidden?.cover ?? 0, lit: carriesLight(player),
        noise: hidden !== null && tick < hidden.rustlesUntil ? Math.max(steps, noiseReach('rustle', { rain })) : steps,
      });
    }
    return seen;
  };
  const misted = new Map<Player, boolean>();
  const inTheMist = (player: Player): boolean => { let hidden = misted.get(player); if (hidden === undefined) misted.set(player, hidden = inMist(ctx.db, player, tick)); return hidden; };
  /** The clearest sight and the first noise, of everybody who is about. */
  const perceive = (npc: Npc, common: CreatureSenses, among: readonly Player[], noticeOf?: NoticeOf, behindLow?: number) => {
    const watcher = { x: npc.x, y: npc.y, deck: npc.deck, facing: npc.facing as WatcherFacing };
    let share: number | null = null, seen: Player | undefined, heard: Player | undefined;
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
    return { share, seen, heard };
  };
  return {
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
      const { share, seen, heard } = perceive(npc, awake, among, noticeOf, behindLow);
      const outcome = lookAgain(before, share, heard !== undefined, tick), towards = seen ?? heard;
      if (outcome.mood !== 'doubt') {
        if (before !== null) ctx.db.npc_doubt.npcId.delete(npc.id);
        return outcome.mood === 'sure' ? { mood: 'sure', towards: seen! } : { mood: 'calm' };
      }
      const place = towards ?? before ?? npc;
      if (before === null) ctx.db.npc_doubt.insert({ npcId: npc.id, ...outcome.doubt, x: place.x, y: place.y });
      else if (outcome.doubt !== before) ctx.db.npc_doubt.npcId.update({ npcId: npc.id, ...outcome.doubt, x: place.x, y: place.y });
      return towards === undefined ? { mood: 'doubt' } : { mood: 'doubt', towards };
    },
    notices: (npc, senses, among, noticeOf, behindLow) => {
      const { seen, heard } = perceive(npc, senses, among, noticeOf, behindLow);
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
