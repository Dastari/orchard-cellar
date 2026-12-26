import type { EnemyDefinitionId } from './outdoor-encounter-definition.js';
import { refuse as fail, StrictReader as Reader } from './strict-reader.js';

/**
 * What an enemy or a fighting person can do: one row is one ability. The server decides from it who is hit, the client
 * draws its warning from the same row (`combat-ability.ts` holds the shapes for both). Enemies name their abilities in
 * `enemies.json`; one that names none fights by its old `pattern`. Wiki: Systems/Enemy Abilities.
 */
export type CombatAbilityDefinitionId = `combat_ability:${string}`;

export const ABILITY_FORMS = ['arc', 'cone', 'charge', 'leap', 'shot', 'volley', 'lob', 'line', 'ring', 'patch', 'self'] as const;
export type AbilityForm = typeof ABILITY_FORMS[number];
export const COMBAT_STATUS_KINDS = ['burning', 'poisoned', 'chilled', 'slowed', 'rooted', 'afraid'] as const;
export type CombatStatusKind = typeof COMBAT_STATUS_KINDS[number];
export const PATCH_GROUNDS = ['frost', 'spores', 'water', 'rubble', 'fire', 'smoke'] as const;
export type PatchGround = typeof PATCH_GROUNDS[number];

/** Half a second: with 150 ms of delay a player still has 350 ms to see a blow and step out of it. */
export const LEAST_WIND_UP_TICKS = 10;
export const MOST_SHOVE_TILES = 4;

export interface AbilityStatus {
  readonly kind: CombatStatusKind;
  readonly ticks: number;
}
/** When it may be chosen. All that is given must hold. */
export interface AbilityUse {
  readonly minTiles?: number;
  /** `reachTiles` when it is left out. */
  readonly maxTiles?: number;
  readonly healthBelowPermille?: number;
  readonly healthAbovePermille?: number;
  /** Fewer than this many helpers it has called are alive. */
  readonly addsBelow?: number;
  /** A friend within reach has less Health than this. */
  readonly friendHurtBelowPermille?: number;
  /** At least this many players within reach. */
  readonly playersWithin?: number;
  /** How often it is chosen among those possible, 100 when it is left out. */
  readonly weight?: number;
}
/** What happens to each player it touches, once for each use. */
export interface AbilityHit {
  /** Part of the enemy's `damageCenti`: 1000 is the whole. */
  readonly damagePermille?: number;
  readonly pushTiles?: number;
  readonly pullTiles?: number;
  readonly status?: AbilityStatus;
  /** Whether a shield helps, true when it is left out. */
  readonly blockable?: boolean;
}
/** Ground that stays dangerous. */
export interface AbilityPatch {
  readonly ground: PatchGround;
  readonly ticks: number;
  readonly everyTicks: number;
  readonly damagePermille?: number;
  readonly status?: AbilityStatus;
  /** A thing that lies there and does no harm: whoever stands behind it is safe from all that does not fall from above,
   * and a charge ends at it. */
  readonly shelter?: boolean;
}
/** What it does for itself, and for friends within `friendsTiles`. */
export interface AbilitySelf {
  readonly healPermille?: number;
  readonly shieldPermille?: number;
  readonly shieldTicks?: number;
  /** Cannot be seen or aimed at. Never for friends. */
  readonly vanishTicks?: number;
  readonly hastePermille?: number;
  readonly hasteTicks?: number;
  readonly powerPermille?: number;
  readonly powerTicks?: number;
  /** Arrows bounce off. */
  readonly reflectTicks?: number;
  readonly friendsTiles?: number;
}
export interface AbilitySummon {
  readonly enemy: EnemyDefinitionId;
  readonly count: number;
  readonly radiusTiles: number;
  /** Never more than this alive at once. */
  readonly maximum: number;
}
/** The moment to strike back after the blow. */
export interface AbilityOpening {
  /** `blocked`: only when it ran into a wall, a rock or a tree. */
  readonly when: 'always' | 'blocked';
  readonly ticks: number;
  readonly damageTakenPermille: number;
}

/** It may make an ordinary enemy an elite. */
export interface AbilityElite {
  /** The word before the name of the enemy. */
  readonly title: string;
  /** The kinds of land where it may happen, all when it is left out. */
  readonly biomes?: readonly string[];
}

export interface CombatAbilityFields {
  readonly name: string;
  readonly form: AbilityForm;
  /** Fixed when the wind-up begins, never follows. */
  readonly aim: 'self' | 'target';
  /** Radius, length or distance of flight. */
  readonly reachTiles: number;
  /** Width of a band; radius of a landing place. */
  readonly widthTiles?: number;
  /** Opening of an arc or cone, or the fan of a volley. */
  readonly degrees?: number;
  /** Safe middle of a ring. */
  readonly innerTiles?: number;
  /** Shots of a volley, places of a lob or patch. */
  readonly count?: number;
  /** How far apart several places lie. */
  readonly spreadTiles?: number;
  /** How long after one another several places strike. */
  readonly everyTicks?: number;
  /** A charge that runs its whole reach, past the target. */
  readonly beyond?: boolean;
  /** A leap below the ground: not seen, not hit. */
  readonly hidden?: boolean;
  /** The warning. */
  readonly windUpTicks: number;
  readonly activeTicks: number;
  /** It stands open: the player's turn. */
  readonly recoveryTicks: number;
  /** From the start of one use until it may be used again. */
  readonly cooldownTicks: number;
  readonly use?: AbilityUse;
  readonly hit?: AbilityHit;
  readonly patch?: AbilityPatch;
  readonly self?: AbilitySelf;
  readonly summon?: AbilitySummon;
  readonly opening?: AbilityOpening;
  /** The picture: `<clip>_tell_`, `<clip>_act_` and `<clip>_end_`. `attack` when it is left out. */
  readonly clip?: string;
  /** Sprite of what flies. */
  readonly projectile?: string;
  /** Whether a Power Swing stops the wind-up, true when it is left out. */
  readonly stoppable?: boolean;
  readonly elite?: AbilityElite;
}
export interface CombatAbilityContentDefinition extends CombatAbilityFields {
  readonly id: CombatAbilityDefinitionId;
  readonly kind: 'combat_ability';
  readonly schemaVersion: 1;
  readonly retired?: boolean;
  readonly replacement?: CombatAbilityDefinitionId;
}

/** Which measures each form needs beyond its reach. */
const NEEDS: Readonly<Record<AbilityForm, readonly (keyof CombatAbilityFields)[]>> = {
  arc: ['degrees'], cone: ['degrees'], charge: ['widthTiles'], leap: ['widthTiles'], shot: ['widthTiles'],
  volley: ['widthTiles', 'degrees', 'count'], lob: ['widthTiles'], line: ['widthTiles'], ring: [], patch: ['widthTiles', 'patch'], self: [],
};
const BASE_KEYS = ['id', 'kind', 'schemaVersion', 'retired', 'replacement'];
const SLUG = /^[a-z0-9]+(?:_[a-z0-9]+)*$/u;
const ABILITY_ID = /^combat_ability:[a-z0-9]+(?:_[a-z0-9]+)*$/u;
const ENEMY_ID = /^enemy:[a-z0-9]+(?:_[a-z0-9]+)*$/u;

const TICKS = 72_000;
const status = (part: Reader): AbilityStatus => ({ kind: part.one('kind', COMBAT_STATUS_KINDS), ticks: part.whole('ticks', 1, 1_200) });
const permille = (part: Reader, key: string, most = 10_000) => part.maybe(key, name => part.whole(name, 1, most));

function parseUse(part: Reader): AbilityUse {
  const use: AbilityUse = {
    ...part.maybe('minTiles', key => part.number(key, 0, 32)), ...part.maybe('maxTiles', key => part.number(key, 0, 32)),
    ...part.maybe('healthBelowPermille', key => part.whole(key, 1, 1_000)), ...part.maybe('healthAbovePermille', key => part.whole(key, 0, 999)),
    ...part.maybe('addsBelow', key => part.whole(key, 1, 16)), ...part.maybe('friendHurtBelowPermille', key => part.whole(key, 1, 1_000)),
    ...part.maybe('playersWithin', key => part.whole(key, 1, 16)), ...part.maybe('weight', key => part.whole(key, 1, 10_000)),
  };
  if ((use.minTiles ?? 0) > (use.maxTiles ?? Infinity)) fail('$.use.minTiles', 'must not be greater than maxTiles');
  return use;
}
const parseHit = (part: Reader): AbilityHit => ({
  ...permille(part, 'damagePermille'),
  ...part.maybe('pushTiles', key => part.number(key, 0.25, MOST_SHOVE_TILES)), ...part.maybe('pullTiles', key => part.number(key, 0.25, MOST_SHOVE_TILES)),
  ...part.maybe('status', key => part.part(key, status)), ...part.maybe('blockable', key => part.bool(key)),
});
const parsePatch = (part: Reader): AbilityPatch => ({
  ground: part.one('ground', PATCH_GROUNDS), ticks: part.whole('ticks', 20, 1_200), everyTicks: part.whole('everyTicks', 10, 200),
  ...permille(part, 'damagePermille'), ...part.maybe('status', key => part.part(key, status)), ...part.maybe('shelter', key => part.bool(key)),
});
function parseSelf(part: Reader): AbilitySelf {
  const self: AbilitySelf = {
    ...permille(part, 'healPermille', 1_000), ...permille(part, 'shieldPermille', 1_000), ...part.maybe('shieldTicks', key => part.whole(key, 1, 1_200)),
    ...part.maybe('vanishTicks', key => part.whole(key, 1, 200)),
    ...part.maybe('hastePermille', key => part.whole(key, 1_001, 2_000)), ...part.maybe('hasteTicks', key => part.whole(key, 1, 1_200)),
    ...part.maybe('powerPermille', key => part.whole(key, 1_001, 3_000)), ...part.maybe('powerTicks', key => part.whole(key, 1, 1_200)),
    ...part.maybe('reflectTicks', key => part.whole(key, 1, 400)), ...part.maybe('friendsTiles', key => part.number(key, 0.5, 24)),
  };
  for (const [amount, ticks] of [['shieldPermille', 'shieldTicks'], ['hastePermille', 'hasteTicks'], ['powerPermille', 'powerTicks']] as const) {
    if ((self[amount] === undefined) !== (self[ticks] === undefined)) fail(`$.self.${amount}`, `${amount} and ${ticks} belong together`);
  }
  return self;
}
const parseSummon = (part: Reader): AbilitySummon => ({
  enemy: part.text('enemy', ENEMY_ID, 'enemy: slug') as EnemyDefinitionId, count: part.whole('count', 1, 6),
  radiusTiles: part.number('radiusTiles', 1, 12), maximum: part.whole('maximum', 1, 12),
});
const parseOpening = (part: Reader): AbilityOpening => ({
  when: part.one('when', ['always', 'blocked']), ticks: part.whole('ticks', 1, 400), damageTakenPermille: part.whole('damageTakenPermille', 1_000, 5_000),
});

const parseElite = (part: Reader): AbilityElite => ({
  title: part.text('title', /^\S(?:.{0,18}\S)?$/u, '1 to 20 characters'),
  ...part.maybe('biomes', key => {
    const biomes = part.raw(key);
    return Array.isArray(biomes) && biomes.length > 0 && biomes.every((biome): biome is string => typeof biome === 'string' && SLUG.test(biome)) ? biomes : fail('$.elite.biomes', 'expected a list of slugs');
  }),
});

export function parseCombatAbilityFields(source: Record<string, unknown>): CombatAbilityFields {
  const row = Reader.of(source, '$');
  row.allow(BASE_KEYS);
  const form = row.one('form', ABILITY_FORMS);
  for (const need of NEEDS[form]) if (!row.has(need)) fail(`$.${need}`, `a ${form} needs ${need}`);
  const ability: CombatAbilityFields = {
    name: row.text('name', /^\S(?:.{0,38}\S)?$/u, '1 to 40 characters'), form,
    aim: row.has('aim') ? row.one('aim', ['self', 'target']) : form === 'self' || form === 'ring' ? 'self' : 'target',
    reachTiles: row.number('reachTiles', 0.5, 24),
    ...row.maybe('widthTiles', key => row.number(key, 0.25, 12)), ...row.maybe('degrees', key => row.number(key, 5, 360)),
    ...row.maybe('innerTiles', key => row.number(key, 0.25, 23)), ...row.maybe('count', key => row.whole(key, 1, 16)),
    ...row.maybe('spreadTiles', key => row.number(key, 0, 12)), ...row.maybe('everyTicks', key => row.whole(key, 1, 40)),
    ...row.maybe('beyond', key => row.bool(key)), ...row.maybe('hidden', key => row.bool(key)),
    windUpTicks: row.whole('windUpTicks', 0, 200), activeTicks: row.whole('activeTicks', 1, 400),
    recoveryTicks: row.whole('recoveryTicks', 0, 400), cooldownTicks: row.whole('cooldownTicks', 0, TICKS),
    ...row.maybe('use', key => row.part(key, parseUse)), ...row.maybe('hit', key => row.part(key, parseHit)),
    ...row.maybe('patch', key => row.part(key, parsePatch)), ...row.maybe('self', key => row.part(key, parseSelf)),
    ...row.maybe('summon', key => row.part(key, parseSummon)), ...row.maybe('opening', key => row.part(key, parseOpening)),
    ...row.maybe('clip', key => row.text(key, SLUG, 'snake_case name')), ...row.maybe('projectile', key => row.text(key, SLUG, 'snake_case name')),
    ...row.maybe('stoppable', key => row.bool(key)), ...row.maybe('elite', key => row.part(key, parseElite)),
  };
  row.end();
  if ((ability.hit !== undefined || ability.patch !== undefined) && ability.windUpTicks < LEAST_WIND_UP_TICKS) {
    fail('$.windUpTicks', `what does harm warns at least ${LEAST_WIND_UP_TICKS} ticks`);
  }
  if (ability.patch?.shelter === true && (ability.patch.damagePermille !== undefined || ability.patch.status !== undefined)) {
    fail('$.patch.shelter', 'a shelter does no harm: leave out damagePermille and status');
  }
  if ((ability.innerTiles ?? 0) >= ability.reachTiles) fail('$.innerTiles', 'must be smaller than reachTiles');
  if (form === 'self' && ability.self === undefined && ability.summon === undefined) fail('$.self', 'a self ability needs self or summon');
  if (form === 'self' && ability.hit !== undefined) fail('$.hit', 'a self ability touches no player');
  // Several places strike one after another: the last one must still fall into the blow.
  if (((ability.count ?? 1) - 1) * (ability.everyTicks ?? 0) >= ability.activeTicks) fail('$.activeTicks', 'too short for all places to strike');
  return ability;
}

/** For the lists of an enemy and its phases. */
export function parseAbilityIds(value: unknown, path: string): readonly CombatAbilityDefinitionId[] {
  if (!Array.isArray(value) || value.length < 1 || value.length > 12) return fail(path, 'expected 1 to 12 abilities');
  const ids = value.map((id, index) => typeof id === 'string' && ABILITY_ID.test(id)
    ? id as CombatAbilityDefinitionId : fail(`${path}[${index}]`, 'expected combat_ability: slug'));
  return new Set(ids).size === ids.length ? Object.freeze(ids) : fail(path, 'names an ability twice');
}
