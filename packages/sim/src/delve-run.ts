import { statelessRoll } from './checks.js';
import type { CombatAbilityContentDefinition } from './content/combat-ability-definition.js';
import { createRng, nextRng } from './rng.js';
import { DELVE_THEMES, generateDelveRoom, type DelveRoomKind, type DelveTheme } from './delve-rooms.js';
import { delveNumber } from './delve-traps.js';
import type { ContentRegistry } from './content/registry.js';
import { activeRogueEnemyPools, type RogueDirection, type RogueEnemyRegistry, type RogueEnemySpec, type RogueRoomExit } from './roguelike.js';

/** Rooms to a floor; the last one holds its guardian and the stair. */
export const DELVE_FLOOR_ROOMS = 4;
/** Whoever beats the guardian of this floor has been through the Delve, however far they still go. */
export const DELVE_GOAL_FLOORS = 3;
export const DELVE_FLOORS = 6;
export const DELVE_ROOMS = DELVE_FLOOR_ROOMS * DELVE_FLOORS;
export const DELVE_MEMBERS_MAXIMUM = 6;

export const delveFloor = (roomNumber: number): number => Math.floor(Math.max(0, roomNumber) / DELVE_FLOOR_ROOMS);
export const delveRoomIsBoss = (roomNumber: number): boolean => roomNumber % DELVE_FLOOR_ROOMS === DELVE_FLOOR_ROOMS - 1;
export const delveThemeKnown = (theme: string): theme is DelveTheme => (DELVE_THEMES as readonly string[]).includes(theme);

function roller(seed: number, salt: number): (limit: number) => number {
  let state = createRng((seed ^ salt) >>> 0);
  return (limit) => { const next = nextRng(state); state = next.state; return limit <= 1 ? 0 : next.value % limit; };
}

/** What each floor of a run lies in. Near the top it is rock and roots; what a chart shows comes first. */
export function delveThemePlan(seed: number, charted?: DelveTheme): readonly DelveTheme[] {
  const roll = roller(seed, 0x3f84d5b5);
  const plan: DelveTheme[] = [];
  const take = (from: readonly DelveTheme[]): void => {
    const left = from.filter((theme) => !plan.includes(theme));
    const pool = left.length > 0 ? left : DELVE_THEMES.filter((theme) => !plan.includes(theme));
    plan.push(pool[roll(pool.length)]!);
  };
  if (charted === undefined) take(['cave', 'roots']); else plan.push(charted);
  take(['ice', 'drowned', 'volcanic', 'caps', 'sands']);
  take(['dungeon', 'volcanic', 'ice', 'drowned', 'caps', 'sands']);
  while (plan.length < DELVE_FLOORS) take(DELVE_THEMES);
  return plan;
}
export function delveThemeFor(seed: number, roomNumber: number, charted?: DelveTheme): DelveTheme {
  return delveThemePlan(seed, charted)[Math.min(DELVE_FLOORS - 1, delveFloor(roomNumber))]!;
}

export type DelveExitKind = DelveRoomKind | 'stair' | 'home';
export const DELVE_EXIT_LABELS: Readonly<Record<DelveExitKind, string>> = {
  landing: 'Landing', combat: 'Battle', elite: 'Elite', trap: 'Traps', puzzle: 'Riddle', shop: 'Trader', recovery: 'Rest',
  treasure: 'Treasure', vein: 'Ore', vault: 'Locked vault', boss: 'Guardian', stair: 'Deeper', home: 'Way home',
};
export interface DelveExit extends Omit<RogueRoomExit, 'destinationKind'> { readonly destinationKind: DelveExitKind }

/** Where one can go from a room: three different doors, one before a guardian, and the stair behind it. */
export function generateDelveExits(seed: number, roomNumber: number, kind: DelveRoomKind, theme: DelveTheme): readonly DelveExit[] {
  const { doorTiles } = generateDelveRoom(seed, roomNumber, kind, theme);
  const exit = (slot: number, direction: RogueDirection, destinationKind: DelveExitKind): DelveExit => (
    { slot, direction, destinationKind, label: DELVE_EXIT_LABELS[destinationKind], ...doorTiles[direction] });
  if (delveRoomIsBoss(roomNumber)) return roomNumber >= DELVE_ROOMS - 1 ? [exit(1, 'west', 'home')] : [exit(0, 'north', 'stair'), exit(1, 'west', 'home')];
  if (delveRoomIsBoss(roomNumber + 1)) return [exit(0, 'north', 'boss')];
  const roll = roller(seed, Math.imul(roomNumber + 1, 0x632be5ab));
  const draw = (from: DelveExitKind[]): DelveExitKind => from.splice(roll(from.length), 1)[0]!;
  // One way always leads to a fight and one to something else. The third may be anything, and may ask for a price.
  const fights: DelveExitKind[] = roomNumber < 1 ? ['combat'] : ['combat', 'combat', 'elite'];
  const quiet: DelveExitKind[] = ['trap', 'puzzle', 'vein', 'trap', 'puzzle'];
  const kinds = [draw(fights), draw(quiet)];
  const rest = (roomNumber < 1 ? ['treasure', 'recovery', 'vein', 'puzzle'] : ['treasure', 'recovery', 'shop', 'vault', 'shop', 'vault', 'vein'] as DelveExitKind[])
    .filter((other) => !kinds.includes(other as DelveExitKind)) as DelveExitKind[];
  kinds.push(draw(rest));
  const directions: RogueDirection[] = ['north', 'east', 'west'];
  return kinds.map((destination, slot) => exit(slot, directions.splice(roll(directions.length), 1)[0]!, destination));
}

type DelveBalances = Pick<ContentRegistry, 'balances'>;
/** What the locked vault asks: a key, or embers from whoever has none. */
export const delveVaultEmbers = (registry: DelveBalances, roomNumber: number): number => delveNumber(registry, 'delve_vault_embers', 10) + roomNumber * delveNumber(registry, 'delve_vault_embers_per_room', 2);
/** Embers for a way through traps, or for a solved riddle. */
export const delveEmberReward = (registry: DelveBalances, what: 'trap' | 'riddle', roomNumber: number): number => what === 'trap'
  ? delveNumber(registry, 'delve_trap_embers', 6) + delveFloor(roomNumber) * delveNumber(registry, 'delve_trap_embers_per_floor', 2)
  : delveNumber(registry, 'delve_riddle_embers', 10) + delveFloor(roomNumber) * delveNumber(registry, 'delve_riddle_embers_per_floor', 3);

export function delveWaveCount(roomNumber: number, kind: DelveRoomKind): number {
  if (kind === 'boss') return 3;
  if (kind === 'elite') return 2;
  if (kind === 'treasure') return 1;
  return kind === 'combat' ? 1 + Math.min(2, delveFloor(roomNumber)) : 0;
}

const GUARDIANS: Readonly<Record<DelveTheme, string>> = {
  cave: 'Cavern Guardian', volcanic: 'Caldera Guardian', dungeon: 'Crypt Guardian',
  roots: 'Hollow Guardian', ice: 'Rime Guardian', drowned: 'Drowned Guardian', caps: 'Threadbound Guardian', sands: 'Buried Guardian',
};
/** Whose creatures live where nobody has written a list yet. */
const KIN: Readonly<Partial<Record<DelveTheme, 'cave' | 'volcanic' | 'dungeon'>>> = { roots: 'cave', ice: 'cave', drowned: 'dungeon', caps: 'cave', sands: 'dungeon' };
/** Every ground can lie on every floor, so its creatures are as strong as the floor asks: on the first like those of the
 * cavern, on the second like those of the caldera, from the third on like those of the crypt. */
const FLOOR_MEASURE = ['cave', 'volcanic', 'dungeon'] as const;
const middle = (pool: readonly RogueEnemySpec[], what: 'health' | 'damage'): number => pool.reduce((sum, spec) => sum + spec[what], 0) / pool.length;

/** Strength of the enemies of a room in thousandths, before the size of the group. It keeps rising all the way down. */
export function delveDifficulty(registry: DelveBalances, roomNumber: number, kind: DelveRoomKind): number {
  const harder = kind === 'elite' ? delveNumber(registry, 'delve_elite_permille', 260) : kind === 'boss' ? delveNumber(registry, 'delve_boss_permille', 520) : kind === 'treasure' ? delveNumber(registry, 'delve_keeper_permille', 400) : 0;
  return 1_000 + roomNumber * delveNumber(registry, 'delve_room_permille', 65) + delveFloor(roomNumber) * delveNumber(registry, 'delve_floor_permille', 40) + harder;
}
/** More people meet stronger and a few more enemies: as much for each of them as for one alone, or a little less. */
const companions = (members: number): number => Math.max(1, Math.min(DELVE_MEMBERS_MAXIMUM, members)) - 1;
export const delveGroupHealthPermille = (registry: DelveBalances, members: number): number => 1_000 + companions(members) * delveNumber(registry, 'delve_member_health_permille', 550);
export const delveGroupDamagePermille = (registry: DelveBalances, members: number): number => 1_000 + companions(members) * delveNumber(registry, 'delve_member_damage_permille', 60);

export function generateDelveWave(
  seed: number, roomNumber: number, kind: DelveRoomKind, theme: DelveTheme, wave: number, members: number, registry: RogueEnemyRegistry & DelveBalances,
): readonly RogueEnemySpec[] {
  const pools = activeRogueEnemyPools(registry), pool = pools?.get(theme) ?? pools?.get(KIN[theme] ?? 'cave');
  if (pool === undefined || pool.length === 0) throw new Error('rogue_enemy_pool_unavailable');
  const roll = roller(seed, Math.imul(roomNumber + 1, 0x94d049bb) ^ Math.imul(wave + 1, 0x45d9f3b));
  const extra = Math.floor((Math.max(1, members) - 1) / 2);
  const alone = kind === 'treasure' ? 1 : kind === 'boss' ? 1 + wave : kind === 'elite' ? 2 + wave : 3 + Math.floor(roomNumber / 3) + wave;
  const measure = pools?.get(FLOOR_MEASURE[Math.min(FLOOR_MEASURE.length - 1, delveFloor(roomNumber))]!) ?? pool;
  const body = middle(measure, 'health') / middle(pool, 'health'), blow = middle(measure, 'damage') / middle(pool, 'damage');
  const count = Math.min(8, alone + (kind === 'treasure' ? 0 : extra));
  const strength = delveDifficulty(registry, roomNumber, kind), health = delveGroupHealthPermille(registry, members), damage = delveGroupDamagePermille(registry, members);
  const tough = delveNumber(registry, 'delve_creature_permille', 3_000);
  // The strongest of a pool leads: it is the body of the guardian, which gets up in every wave, and of whoever keeps a treasure.
  const strongest = pool.reduce((best, spec) => spec.health > best.health ? spec : best);
  return Array.from({ length: count }, (_, index) => {
    const leads = index === 0 && (kind === 'treasure' || kind === 'boss');
    const base = leads ? strongest : pool[roll(pool.length)]!;
    return {
      ...base,
      displayName: leads ? kind === 'boss' ? GUARDIANS[theme] : 'Keeper of the Hoard' : base.displayName,
      health: Math.max(1, Math.round(base.health * body * strength / 1_000 * health / 1_000 * tough / 1_000 * (leads ? 3 : 1))),
      damage: Math.max(1, Math.round(base.damage * blow * strength / 1_000 * damage / 1_000)),
    };
  });
}

/** The trick of an elite, or of whoever keeps a hoard (one of the abilities an elite of the island may have): the same for
 * everybody who asks, another in the next room. */
export function delveTrick(registry: Pick<ContentRegistry, 'combatAbilities'>, run: { readonly seed: number; readonly roomNumber: number; readonly roomKind: string }, wave: number): CombatAbilityContentDefinition | null {
  if (run.roomKind !== 'elite' && run.roomKind !== 'treasure') return null;
  const tricks = [...registry.combatAbilities.values()].filter((ability) => ability.elite !== undefined && ability.retired !== true).sort((a, b) => a.id < b.id ? -1 : 1);
  return tricks[statelessRoll(['delve_trick', run.seed, run.roomNumber, wave], Math.max(1, tricks.length))] ?? null;
}

/** The loot table a place of the Delve draws from. */
export const delveLootId = (theme: DelveTheme, what: 'vein' | 'chest' | 'guardian'): `loot:${string}` => `loot:delve_${theme}_${what}`;
/** How often everybody draws from it: once, twice in a vault, and once more for every few floors one has come down. */
export function delveFindRolls(registry: DelveBalances, what: 'vein' | 'chest' | 'guardian', kind: DelveRoomKind, roomNumber: number): number {
  if (what === 'vein') return 1;
  return (kind === 'vault' ? 2 : 1) + Math.floor(delveFloor(roomNumber) / Math.max(1, delveNumber(registry, 'delve_floors_per_find', 2)));
}
/** What only the vaults far below hold, besides the rest. */
export const DELVE_DEEP_LOOT_ID = 'loot:delve_deep_vault';
export const delveIsDeep = (registry: DelveBalances, roomNumber: number): boolean => delveFloor(roomNumber) + 1 >= delveNumber(registry, 'delve_deep_floor', 4);
