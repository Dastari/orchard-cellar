import { COMBAT_STATUS_KINDS, parseAbilityIds, type CombatAbilityDefinitionId, type CombatStatusKind } from './combat-ability-definition.js';
import { refuse, StrictReader } from './strict-reader.js';

/** How an enemy fights beyond its old `pattern`. Everything may be left out: then it fights as it always did. */
export interface EnemyFightFields {
  /** What it can do, in this order when two are equally likely. */
  readonly abilities?: readonly CombatAbilityDefinitionId[];
  /** For a boss. They only go forward. */
  readonly phases?: readonly EnemyPhase[];
  /** `common` when it is left out. */
  readonly rank?: EnemyRank;
  /** Its own level, wherever it stands. Left out: that of its camp or its zone. */
  readonly level?: number;
  readonly group?: EnemyGroup;
  /** Permille taken off a status; 1000 is immune. */
  readonly resist?: Partial<Readonly<Record<CombatStatusKind, number>>>;
  /** Happens where it falls. */
  readonly onDeath?: CombatAbilityDefinitionId;
}
export const ENEMY_RANKS = ['common', 'strong', 'elite', 'boss'] as const;
export type EnemyRank = typeof ENEMY_RANKS[number];
export const PHASE_MOVEMENTS = ['pursue', 'circle', 'hold', 'keep_away'] as const;
export type PhaseMovement = typeof PHASE_MOVEMENTS[number];
export interface EnemyPhase {
  readonly name: string;
  /** What begins it: the first of these that comes true. The first phase has none. */
  readonly enter?: {
    readonly healthBelowPermille?: number;
    /** Since the phase before began. */
    readonly afterTicks?: number;
    /** Fewer than this many helpers are left. */
    readonly addsBelow?: number;
  };
  readonly abilities: readonly CombatAbilityDefinitionId[];
  /** The first thing it does in this phase. */
  readonly opens?: CombatAbilityDefinitionId;
  readonly speedPermille?: number;
  /** What of a blow comes through in this phase, but not while it stands open. */
  readonly takenPermille?: number;
  readonly movement?: PhaseMovement;
  readonly enterClip?: string;
  /** How long the change lasts, 20 when it is left out. It cannot be hit meanwhile. */
  readonly cueTicks?: number;
}
export const GROUP_ROLES = ['front', 'flank', 'back', 'guard'] as const;
export type GroupRole = typeof GROUP_ROLES[number];
export interface EnemyGroup {
  /** Wakes its friends this near when it wakes. */
  readonly callTiles?: number;
  readonly role?: GroupRole;
  /** How far `back` stays away, how far `guard` leaves its place. */
  readonly keepTiles?: number;
  /** Runs to its friends once it has less Health than this. */
  readonly fleeBelowPermille?: number;
}
export interface EncounterArena {
  /** So long without a player inside, and it is whole again. */
  readonly resetTicks: number;
  /** For each player after the first. */
  readonly healthPermillePerPlayer: number;
  readonly damagePermillePerPlayer: number;
  readonly mostPlayers: number;
}

const SLUG = /^[a-z0-9]+(?:_[a-z0-9]+)*$/u;

function parsePhase(value: unknown, index: number): EnemyPhase {
  const path = `$.phases[${index}]`, row = StrictReader.of(value, path);
  const abilities = row.raw('abilities'), opens = row.raw('opens');
  const phase: EnemyPhase = {
    name: row.text('name', /^\S(?:.{0,38}\S)?$/u, '1 to 40 characters'),
    ...row.maybe('enter', key => row.part(key, enter => ({
      ...enter.maybe('healthBelowPermille', name => enter.whole(name, 1, 999)), ...enter.maybe('afterTicks', name => enter.whole(name, 20, 72_000)),
      ...enter.maybe('addsBelow', name => enter.whole(name, 1, 16)),
    }))),
    abilities: parseAbilityIds(abilities, `${path}.abilities`),
    ...(opens === undefined ? {} : { opens: parseAbilityIds([opens], `${path}.opens`)[0]! }),
    ...row.maybe('speedPermille', key => row.whole(key, 1, 10_000)), ...row.maybe('movement', key => row.one(key, PHASE_MOVEMENTS)),
    ...row.maybe('takenPermille', key => row.whole(key, 100, 3_000)),
    ...row.maybe('enterClip', key => row.text(key, SLUG, 'snake_case name')), ...row.maybe('cueTicks', key => row.whole(key, 10, 200)),
  };
  row.end();
  if (index === 0 ? phase.enter !== undefined : phase.enter === undefined || Object.keys(phase.enter).length === 0) {
    refuse(`${path}.enter`, index === 0 ? 'the first phase begins by itself' : 'names what begins it');
  }
  return phase;
}

export function parseEnemyFightFields(source: Record<string, unknown>): EnemyFightFields {
  const row = StrictReader.of(source, '$'), { abilities, phases, onDeath } = source;
  if (phases !== undefined && (!Array.isArray(phases) || phases.length < 1 || phases.length > 8)) refuse('$.phases', 'expected 1 to 8 phases');
  return {
    ...(abilities === undefined ? {} : { abilities: parseAbilityIds(abilities, '$.abilities') }),
    ...(phases === undefined ? {} : { phases: Object.freeze((phases as unknown[]).map(parsePhase)) }),
    ...row.maybe('rank', key => row.one(key, ENEMY_RANKS)), ...row.maybe('level', key => row.whole(key, 1, 100)),
    ...row.maybe('group', key => row.part(key, group => ({
      ...group.maybe('callTiles', name => group.number(name, 0, 24)), ...group.maybe('role', name => group.one(name, GROUP_ROLES)),
      ...group.maybe('keepTiles', name => group.number(name, 0.5, 16)), ...group.maybe('fleeBelowPermille', name => group.whole(name, 1, 999)),
    }))),
    ...row.maybe('resist', key => row.part(key, resist => Object.assign({}, ...COMBAT_STATUS_KINDS.map(kind => resist.maybe(kind, name => resist.whole(name, 0, 1_000)))) as Partial<Record<CombatStatusKind, number>>)),
    ...(onDeath === undefined ? {} : { onDeath: parseAbilityIds([onDeath], '$.onDeath')[0]! }),
  };
}
/** `[lowest, highest]` of a camp. */
export function parseCampLevels(value: unknown): readonly [number, number] {
  const [lowest, highest] = Array.isArray(value) && value.length === 2 ? value as unknown[] : refuse('$.levels', 'expected the lowest and the highest level');
  return typeof lowest === 'number' && typeof highest === 'number' && Number.isInteger(lowest) && Number.isInteger(highest) && lowest >= 1 && highest <= 100 && lowest <= highest
    ? [lowest, highest] : refuse('$.levels', 'expected whole levels from 1 to 100, the lowest first');
}
export function parseArena(value: unknown): EncounterArena {
  const row = StrictReader.of(value, '$.arena');
  const arena = {
    resetTicks: row.whole('resetTicks', 20, 12_000), healthPermillePerPlayer: row.whole('healthPermillePerPlayer', 0, 5_000),
    damagePermillePerPlayer: row.whole('damagePermillePerPlayer', 0, 2_000), mostPlayers: row.whole('mostPlayers', 1, 16),
  };
  row.end();
  return arena;
}
export const parseEliteId = (value: unknown, path: string): CombatAbilityDefinitionId => parseAbilityIds([value], path)[0]!;

/** Every ability an enemy names, each with the field that names it. */
export function enemyAbilityReferences(enemy: EnemyFightFields): readonly (readonly [path: string, id: CombatAbilityDefinitionId])[] {
  return [
    ...(enemy.abilities ?? []).map((id, index) => [`abilities[${index}]`, id] as const),
    ...(enemy.phases ?? []).flatMap((phase, at) => [
      ...phase.abilities.map((id, index) => [`phases[${at}].abilities[${index}]`, id] as const),
      ...(phase.opens === undefined ? [] : [[`phases[${at}].opens`, phase.opens] as const]),
    ]),
    ...(enemy.onDeath === undefined ? [] : [['onDeath', enemy.onDeath] as const]),
  ];
}
