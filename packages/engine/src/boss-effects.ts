import { abilityLines, abilityPlaces, FIXED_UNITS_PER_PIXEL, TILE_SIZE_FIXED, type AbilityCast, type CombatAbilityFields } from '@orchard/sim';
import { BOSS_EFFECTS, type BossArt } from './boss-art.js';

/**
 * What flies, falls and breaks out of the ground when an enemy uses an ability whose `projectile` names one of our drawings
 * (`boss_effects.boss.json`). Places and lines are those of `combat-ability.ts`, so a stone comes down where the server hits.
 *
 * A name draws what it does by the form of the ability: what is thrown flies in an arc and then plays `<name>_land`, what runs
 * along a line leaves its picture behind it or is one thing that moves, and a ring or a cone is filled with it.
 */
export interface EffectPiece {
  readonly clip: string;
  readonly frame: number;
  /** On the ground, in pixels of the world; the depth goes by this. */
  readonly x: number;
  readonly y: number;
  /** Above the ground. */
  readonly lift: number;
  readonly flip: boolean;
}
const TICKS_PER_SECOND = 20, TILE = TILE_SIZE_FIXED / FIXED_UNITS_PER_PIXEL;
/** How long what is thrown is under way before it strikes, from how high it leaves, and how much higher it goes. */
const FLIGHT: Readonly<Record<string, { readonly ticks: number; readonly from: number; readonly rise: number; readonly falls?: true }>> = {
  bridge_stone: { ticks: 12, from: 96, rise: 46 }, small_cap: { ticks: 14, from: 84, rise: 74 }, icicle: { ticks: 8, from: 170, rise: 0, falls: true },
  castle_stone: { ticks: 14, from: 150, rise: 52 },
};
/** What is one thing that runs along its line, and how it ends. Everything else on a line breaks out of the ground behind the blow. */
const RUNS: Readonly<Record<string, string>> = { wave: 'wave_end', ice_shard: 'icicle_land', fire_arrow: 'fire_arrow_land', storm_feather: 'storm_feather_land', crystal_shard: 'crystal_shard_land' };
/** What breaks out round something that comes up again from under the ground. */
const SURFACES: Readonly<Record<string, string>> = { sink_mound: 'root_burst', crystal_mound: 'crystal_spike' };

/** The part of the wind-up after which the body lets go, so that a throw is seen before the stone lands. */
export const flightTicks = (ability: CombatAbilityFields): number =>
  ability.form === 'lob' ? Math.min(FLIGHT[ability.projectile ?? '']?.ticks ?? 0, Math.floor(ability.windUpTicks / 2)) : 0;
/** Whether one of our drawings shows this ability. */
export const hasBlowEffect = (ability: CombatAbilityFields, art: BossArt = BOSS_EFFECTS): boolean => ability.projectile !== undefined
  && [ability.projectile, `${ability.projectile}_front`].some(clip => art.clips[clip] !== undefined);

/** A share between 0 and 1 that is the same for everybody. */
const share = (a: number, b: number): number => { const v = Math.sin(a * 127.1 + b * 311.7) * 43_758.5453; return v - Math.floor(v); };

/** All that is seen of an ability `elapsed` ticks after it began. */
export function blowEffects(ability: CombatAbilityFields, cast: AbilityCast, elapsed: number, art: BossArt = BOSS_EFFECTS): readonly EffectPiece[] {
  const name = ability.projectile;
  if (name === undefined || !hasBlowEffect(ability, art)) return [];
  const pieces: EffectPiece[] = [], strikes = cast.tellTicks, fromX = cast.originX / FIXED_UNITS_PER_PIXEL, fromY = cast.originY / FIXED_UNITS_PER_PIXEL;
  /** Plays a clip once from `since`; nothing before it and nothing after it. */
  const once = (clip: string, since: number, x: number, y: number, flip = false): void => {
    const played = art.clips[clip], frame = Math.floor((elapsed - since) * (played?.fps ?? 12) / TICKS_PER_SECOND);
    if (played !== undefined && elapsed >= since && frame < played.frames.length) pieces.push({ clip, frame, x, y, lift: 0, flip });
  };
  const loops = (clip: string, x: number, y: number, lift = 0, flip = false): void => {
    pieces.push({ clip, frame: Math.floor(elapsed * (art.clips[clip]?.fps ?? 8) / TICKS_PER_SECOND), x, y, lift, flip });
  };
  /** Wind that blows to the side has a drawing of its own. */
  const aside = name === 'wind_gust' && Math.abs(cast.targetX - cast.originX) >= Math.abs(cast.targetY - cast.originY);
  const land = aside ? 'wind_side' : art.clips[`${name}_land`] === undefined ? name : `${name}_land`;

  if (ability.form === 'lob' || ability.form === 'patch') {
    const flight = FLIGHT[name], ticks = flightTicks(ability);
    abilityPlaces(ability, cast).forEach((place, index) => {
      const lands = strikes + index * (ability.everyTicks ?? 0), x = place.x / FIXED_UNITS_PER_PIXEL, y = place.y / FIXED_UNITS_PER_PIXEL;
      once(land, lands, x, y, index % 2 === 1);
      if (flight === undefined || elapsed >= lands || elapsed < lands - ticks) return;
      const way = 1 - (lands - elapsed) / ticks;
      if (flight.falls) loops(name, x, y, flight.from * (1 - way * way));
      else loops(name, fromX + (x - fromX) * way, fromY + (y - fromY) * way, flight.from * (1 - way) + flight.rise * 4 * way * (1 - way));
    });
    return pieces;
  }
  if (ability.form === 'leap') {
    const x = cast.targetX / FIXED_UNITS_PER_PIXEL, y = cast.targetY / FIXED_UNITS_PER_PIXEL, lands = strikes + cast.activeTicks - 1;
    // Under the ground: the earth moves where it goes.
    if (ability.hidden === true && elapsed >= strikes && elapsed < lands) {
      const way = (elapsed - strikes) / Math.max(1, cast.activeTicks - 1);
      loops(name, fromX + (x - fromX) * way, fromY + (y - fromY) * way);
    }
    const around = ability.hidden === true ? SURFACES[name] ?? land : land;
    for (let index = 0; index < 8; index += 1) { const turn = index / 8 * Math.PI * 2, far = (ability.widthTiles ?? 1) * TILE * 0.72; once(around, lands + index % 3, x + Math.cos(turn) * far, y + Math.sin(turn) * far, index % 2 === 1); }
    return pieces;
  }
  if (ability.form === 'ring' || ability.form === 'cone' || ability.form === 'arc') {
    const inner = (ability.innerTiles ?? 0) * TILE, reach = ability.reachTiles * TILE, middle = Math.atan2(cast.targetY - cast.originY, cast.targetX - cast.originX);
    const half = ability.form === 'ring' ? Math.PI : (ability.degrees ?? 90) * Math.PI / 360;
    for (let row = 0, far = inner + TILE * 0.7; far < reach; row += 1, far += TILE * 1.35) {
      const count = Math.max(1, Math.round(half * 2 * far / (TILE * 1.7)));
      for (let index = 0; index < count; index += 1) {
        const turn = middle - half + (index + 0.5 + (share(row, index) - 0.5) * 0.5) / count * half * 2, away = far + (share(index, row) - 0.5) * TILE * 0.5;
        once(land, strikes + (far - inner) / (reach - inner) * Math.min(6, cast.activeTicks), fromX + Math.cos(turn) * away, fromY + Math.sin(turn) * away, aside ? cast.targetX < cast.originX : share(row, index + 9) > 0.5);
      }
    }
    return pieces.sort((a, b) => a.y - b.y);
  }
  if (ability.form === 'self') return pieces;
  // Along a line: a charge, missiles, a band that strikes.
  for (const line of abilityLines(ability, cast)) {
    const toX = line.to.x / FIXED_UNITS_PER_PIXEL, toY = line.to.y / FIXED_UNITS_PER_PIXEL, dx = toX - fromX, dy = toY - fromY, length = Math.hypot(dx, dy);
    const way = (elapsed - strikes) / Math.max(1, cast.activeTicks);
    if (RUNS[name] !== undefined) {
      const sideways = Math.abs(dx) >= Math.abs(dy), at = [fromX + dx * way, fromY + dy * way] as const;
      if (way >= 0 && way < 1) {
        if (name === 'wave') loops(sideways ? 'wave_side' : 'wave_front', at[0], at[1], 0, sideways && dx < 0);
        // Eight headings are drawn, clockwise from the right.
        else pieces.push({ clip: name, frame: (Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) + 8) % 8, x: at[0], y: at[1], lift: 12, flip: false });
      }
      once(RUNS[name], strikes + cast.activeTicks, toX, toY);
      continue;
    }
    const step = TILE * 1.05, count = Math.max(1, Math.floor(length / step));
    for (let index = 1; index <= count; index += 1) {
      const far = index / count, along = ability.form === 'line' ? 0 : far;
      once(land, strikes + along * cast.activeTicks, fromX + dx * far + (share(index, 3) - 0.5) * 5, fromY + dy * far + (share(index, 5) - 0.5) * 4, index % 2 === 1);
    }
  }
  return pieces.sort((a, b) => a.y - b.y);
}

/** What the client knows of a blow: a row of `enemy_attack`. */
export interface BlowRow extends AbilityCast { readonly npcId: bigint; readonly ability: string; readonly spaceId: number; readonly elevation: number }
export interface RememberedBlow { readonly key: string; readonly ability: CombatAbilityFields; readonly cast: AbilityCast; readonly spaceId: number; readonly elevation: number }
/** How long pictures may go on after the last strike. */
const AFTER_TICKS = 16;
/**
 * Blows go on being drawn after the server has put them away: its row is gone, or begins again for the rest, as soon as the
 * enemy stands open, while stones still break and water still runs off.
 */
export class BlowStage {
  private readonly blows = new Map<string, RememberedBlow>();
  update(rows: Iterable<BlowRow>, tick: bigint, abilityOf: (slug: string) => CombatAbilityFields | undefined): readonly RememberedBlow[] {
    for (const row of rows) {
      const key = `${row.npcId}:${row.sequence}`;
      if (this.blows.has(key)) continue;
      const ability = row.ability === '' ? undefined : abilityOf(row.ability);
      // A row met only in its rest says nothing of where the blow began.
      if (ability === undefined || row.activeTicks === 0 || !hasBlowEffect(ability)) continue;
      this.blows.set(key, { key, ability, spaceId: row.spaceId, elevation: row.elevation, cast: { sequence: row.sequence, startedTick: row.startedTick, originX: row.originX, originY: row.originY,
        targetX: row.targetX, targetY: row.targetY, tellTicks: row.tellTicks, activeTicks: row.activeTicks, recoveryTicks: row.recoveryTicks } });
    }
    for (const [key, { cast }] of this.blows) if (Number(tick - cast.startedTick) > cast.tellTicks + cast.activeTicks + AFTER_TICKS) this.blows.delete(key);
    return [...this.blows.values()];
  }
}
