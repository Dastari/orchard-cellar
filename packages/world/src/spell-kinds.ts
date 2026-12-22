import {
  combatSegmentObstructed, cropGrowthAt, CROP_WATERING_TICKS, FIXED_UNITS_PER_PIXEL as U, TILE_SIZE_FIXED as T, TOPSIDE_SPACE_ID,
  type SpellContentDefinition, type SpellKind, type SpellNumbers,
} from '@orchard/sim';
import { distance, WIDE_RAIN, type Point } from '@orchard/sim/pixel-magic';
import { sameAccount } from './account-characters.js';
import type { MagicServices, WorldReducerContext as Context } from './index.js';
import { strikeEnemy, type Refusal } from './spell-targets.js';

export type SpellCast = NonNullable<ReturnType<Context['db']['magic_cast']['id']['find']>>;
type Player = NonNullable<ReturnType<Context['db']['player_position']['identity']['find']>>;

/** One cast at one tick, with all that a kind of spell may need. */
export interface SpellMoment {
  readonly ctx: Context;
  readonly s: MagicServices;
  readonly tick: bigint;
  readonly cast: SpellCast;
  /** The caster now. */
  readonly player: Player;
  readonly row: SpellContentDefinition;
  /** The row's numbers with the caster's training; a scroll has none. A release keeps what must not change later in
   * `power` or `cells`. */
  readonly numbers: SpellNumbers;
  /** Magic experience for these targets, each once a day. */
  readonly practise: (targets?: readonly string[]) => void;
}
export interface SpellRelease {
  /** How long the spell stays after its impact. */
  readonly stayTicks: number;
  /** From the release to the impact; from distance and speed when it is not said. */
  readonly flightTicks?: number;
  readonly power?: number;
  readonly cells?: number;
}
/** What a kind of spell does. The common path (`overworld-magic.ts`) has checked the caster, the price and the aim. */
export interface SpellBehaviour {
  /** Why it cannot be cast now. Asked when the cast begins and again before the price is paid. */
  readonly refuse?: (moment: SpellMoment) => Refusal | null;
  /** Lets it go: the price is paid. */
  readonly release: (moment: SpellMoment) => SpellRelease;
  /** Every tick from the release until it is over. */
  readonly tick?: (moment: SpellMoment) => void;
  /** A caster has one of these at a time: a new one ends the old. */
  readonly single?: boolean;
}

const aimOf = (cast: SpellCast): Point => ({ x: cast.aimX, y: cast.aimY });

const bolt: SpellBehaviour = {
  release: ({ ctx, s, tick, cast, numbers }) => ({
    stayTicks: numbers.burns * numbers.burnEveryTicks + 2,
    power: numbers.damageCenti + numbers.damagePerIntCenti
      * (numbers.damagePerIntCenti ? s.resolvedStatsForRow(ctx, s.advancePlayerStats(ctx, cast.owner, tick), cast.owner, tick).attributes.int : 0),
  }),
  /** `cells` is 1 once it has struck: only then does it burn. */
  tick(moment) {
    const { ctx, tick, cast, numbers, practise } = moment, since = Number(tick - cast.impact);
    if (since < 0) return;
    const hit = since === 0;
    if (!hit && (!cast.cells || !numbers.burnEveryTicks || since % numbers.burnEveryTicks || since > numbers.burns * numbers.burnEveryTicks)) return;
    const npc = ctx.db.world_npc.id.find(cast.target);
    if (!npc || hit && distance(npc, aimOf(cast)) > 12 * U) return;
    if (strikeEnemy(moment, npc, hit ? cast.power : numbers.burnCenti, cast) <= 0 || !hit) return;
    practise([String(npc.id)]);
    ctx.db.magic_cast.id.update({ ...cast, cells: 1 });
  },
};

/** The bit order is shared with the painter. Eligibility is worked out again at the impact, so that a harvest, water or
 * a change of rights during the flight is not overwritten. */
function water({ ctx, s, cast, player, tick, practise }: SpellMoment, radius: number, apply: boolean): number {
  const aim = aimOf(cast), collision = s.collisionForSpace(ctx, player.spaceId), watered: string[] = [];
  if (combatSegmentObstructed(cast, aim, collision)) return 0;
  let mask = 0;
  const width = radius * 2 + 1;
  for (let i = 0; i < width * width; i++) {
    const tileX = Math.floor(aim.x / T) + (i % width) - radius, tileY = Math.floor(aim.y / T) + Math.floor(i / width) - radius;
    const id = s.worldSoilId(player.spaceId, tileX, tileY), crop = ctx.db.world_crop.id.find(id), soil = ctx.db.world_soil.id.find(id);
    if (!crop || !soil || !s.mutableFarmTileAuthorized(ctx, player, tileX, tileY)
      || (player.spaceId === TOPSIDE_SPACE_ID && !sameAccount(crop.owner, player.identity))
      || s.cropAutomaticallyWatered(ctx, player.spaceId, tileX, tileY)
      || combatSegmentObstructed(cast, { x: tileX * T + T / 2, y: tileY * T + T / 2 }, collision)) continue;
    const definition = s.cropDefinitionForHomestead(ctx, player.spaceId, crop.cropKind);
    if (!definition || (soil.watered && soil.wateredAtTick + (definition.wateringTicks ?? CROP_WATERING_TICKS) > tick)) continue;
    mask |= 1 << i;
    if (!apply) return mask;
    const grown = cropGrowthAt(definition, crop.growthTicks, crop.growthUpdatedAtTick, soil.wateredAtTick, tick, soil.watered,
      false, s.cropCalendarOffset(ctx), s.cropGreenhouseProtected(ctx, player.spaceId));
    ctx.db.world_crop.id.update({ ...crop, growthTicks: grown.growthTicks, growthUpdatedAtTick: tick });
    ctx.db.world_soil.id.update({ ...soil, watered: true, wateredAtTick: tick });
    watered.push(id);
  }
  practise(watered);
  return mask;
}
/** 5 x 5 tiles at most: the mask of the wide kind fills `power`. */
const rainRadius = (numbers: SpellNumbers) => Math.min(2, Math.max(1, numbers.radiusTiles));
const rain: SpellBehaviour = {
  refuse: moment => water(moment, rainRadius(moment.numbers), false) ? null : 'Rain needs dry crops of yours in reach',
  release: ({ numbers }) => ({ stayTicks: 32, cells: rainRadius(numbers) === 2 ? WIDE_RAIN : 0 }),
  tick(moment) {
    const { ctx, tick, cast } = moment;
    if (tick !== cast.impact) return;
    const wide = cast.cells === WIDE_RAIN, mask = water(moment, wide ? 2 : 1, true);
    ctx.db.magic_cast.id.update(wide ? { ...cast, power: mask } : { ...cast, cells: mask });
  },
};

const light: SpellBehaviour = {
  single: true,
  release({ numbers, practise }) {
    practise();
    return { flightTicks: 0, stayTicks: numbers.durationTicks };
  },
  /** It goes with its caster, so viewers find it where they are. */
  tick({ ctx, cast, player }) {
    if (cast.chunkX !== player.chunkX || cast.chunkY !== player.chunkY) {
      ctx.db.magic_cast.id.update({ ...cast, chunkX: player.chunkX, chunkY: player.chunkY });
    }
  },
};

/** One behaviour for each kind in `SPELL_KINDS`. */
export const SPELL_BEHAVIOURS: Readonly<Record<SpellKind, SpellBehaviour>> = { bolt, rain, light };
