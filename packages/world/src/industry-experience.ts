import {
  characterNumber, fireRates, firstHarvestOfDay, industrySkillEffects, runtimeActivityExperience, runtimeObjectProcessor,
  type ContentRegistry, type IndustrySkillEffects, type ObjectContentReference, type SkillTrack,
} from '@orchard/sim';
import type { Made, MachineCatalogue, Works } from '@orchard/sim/automation';

import { accountOf, characterOf, playedCharacter } from './account-characters.js';
import type { WorldReducerContext } from './index.js';
import { loadWorkshop, stepWorkshop, workshopRow, type WorkshopStore } from './workshop.js';

/** Industry experience and the skills machines work with.
 *
 * Experience comes from goods, never from running time: a workshop reports the units it finished whenever it is worked
 * out, also for the time nobody was there, and the row that says how far it was worked out is written with them. So
 * nothing counts twice and no timer is needed. */

type Actor = WorldReducerContext['sender'];
type IndustryDb = Pick<WorldReducerContext['db'], 'player_industry' | 'account_character' | 'account_active_character' | 'world_clock'>;
export interface IndustryDependencies {
  readonly contentRegistry: (ctx: WorldReducerContext) => ContentRegistry;
  readonly ranks: (ctx: WorldReducerContext, identity: Actor) => Readonly<Record<string, number>>;
  readonly grantSkillExperience: (ctx: WorldReducerContext, identity: Actor, track: SkillTrack, amount: bigint) => void;
}

/** Who gets the experience of a machine: the character who built or started it, whichever one the account plays now.
 * When that one was deleted, the character the account plays, or played last. */
export function machineCharacter(db: Pick<IndustryDb, 'account_character' | 'account_active_character'>, builder: Actor): Actor {
  return db.account_character.identity.find(builder)?.deletedAt === undefined ? builder : playedCharacter(db, accountOf(builder));
}

export function industrySkills(deps: IndustryDependencies, ctx: WorldReducerContext, identity: Actor): IndustrySkillEffects {
  return industrySkillEffects(deps.contentRegistry(ctx), deps.ranks(ctx, identity));
}

/** Experience for the goods of a workshop, in one write per character. */
export function creditMade(deps: IndustryDependencies, ctx: WorldReducerContext, account: Actor, made: readonly Made[]): void {
  const { processes } = deps.contentRegistry(ctx);
  const earned = new Map<number, bigint>();
  for (const { by, process, units } of made) {
    const amount = BigInt(processes.get(process)?.machineExperience ?? 0) * BigInt(units);
    if (amount > 0n) earned.set(by, (earned.get(by) ?? 0n) + amount);
  }
  for (const [number, amount] of earned) {
    deps.grantSkillExperience(ctx, machineCharacter(ctx.db, characterOf(account, number)), 'industry', amount);
  }
}

/** The bonus for the first machine of a kind. Each character gets it once for every kind; taking a machine down and
 * building it again earns nothing. */
export function creditBuiltMachines(deps: IndustryDependencies, ctx: WorldReducerContext, builder: Actor, kinds: readonly string[]): void {
  if (kinds.length === 0) return;
  const row = ctx.db.player_industry.identity.find(builder);
  const known = new Set(row?.machineKinds), before = known.size;
  for (const kind of kinds) known.add(kind);
  if (known.size === before) return;
  const next = { identity: builder, machineKinds: [...known], boostTick: row?.boostTick };
  if (row === null) ctx.db.player_industry.insert(next);
  else ctx.db.player_industry.identity.update(next);
  deps.grantSkillExperience(ctx, builder, 'industry',
    runtimeActivityExperience(deps.contentRegistry(ctx), 'build_machine') * BigInt(known.size - before));
}

/** Whether something in a workshop is a machine to learn from: it makes goods, or it gives power. */
export function workshopMachineCounts(machines: MachineCatalogue, kind: string): boolean {
  const engine = machines.machines.get(kind)?.engine.type;
  return engine === 'process' || engine === 'wheel' || engine === 'boiler' || engine === 'steam_engine' || engine === 'jar';
}

/** Furnaces and presses stand in the open like furniture, but they are machines too. */
export function placeableIsMachine(registry: ContentRegistry, reference: ObjectContentReference): boolean {
  return runtimeObjectProcessor(registry, reference)?.definitions.some((process) => process.machineExperience !== undefined) === true;
}

/** Master Engineer: one machine a day. */
export function engineerBoostReady(ctx: WorldReducerContext, identity: Actor): boolean {
  return firstHarvestOfDay(ctx.db.world_clock.id.find(0)?.authorityTick ?? 0n, ctx.db.player_industry.identity.find(identity)?.boostTick);
}
export function spendEngineerBoost(ctx: WorldReducerContext, identity: Actor): void {
  const row = ctx.db.player_industry.identity.find(identity);
  const boostTick = ctx.db.world_clock.id.find(0)?.authorityTick ?? 0n;
  if (row === null) ctx.db.player_industry.insert({ identity, machineKinds: [], boostTick });
  else ctx.db.player_industry.identity.update({ ...row, boostTick });
}

/** Works with the skills somebody has now. A workshop keeps them, so running it reads no skills. */
export function withSkills(works: Works, identity: Actor, skills: IndustrySkillEffects): Works {
  const number = characterNumber(identity.__identity__);
  const { [number]: held, ...others } = works.skills ?? {};
  const has = Object.keys(skills.workshop).length > 0;
  if (!has && held === undefined) return works;
  return { ...works, skills: has ? { ...others, [number]: skills.workshop } : others };
}

/** After learning or unlearning: the workshops of the account go on with the new skills. What they made until now is
 * worked out first at the old ones, as far as one turn reaches. */
export function refreshWorkshopSkills(
  deps: IndustryDependencies, ctx: WorldReducerContext, identity: Actor,
  spaces: readonly number[], storeOf: (spaceId: number) => WorkshopStore | null | undefined,
): void {
  const skills = industrySkills(deps, ctx, identity);
  for (const spaceId of spaces) {
    if (ctx.db.workshop.spaceId.find(spaceId) === null) continue;
    const behind = storeOf(spaceId);
    if (!behind) continue;
    stepWorkshop(behind);
    // That may have written the row, so read it again. A workshop that slept for want of power may run now.
    const store = storeOf(spaceId)!, saved = loadWorkshop(store);
    const works = store.row!.sleeping ? { ...saved, tick: Number(store.tick) } : saved, next = withSkills(works, identity, skills);
    if (next !== works) store.commit(workshopRow(next, store.row!.receipt), next);
  }
}

/** The rates a furnace or campfire goes on with, for whoever it works for. */
export function stationFireRates(
  deps: IndustryDependencies, ctx: WorldReducerContext, kind: 'furnace' | 'campfire', owner: Actor | undefined,
) {
  return owner === undefined ? undefined : fireRates(kind, industrySkills(deps, ctx, owner));
}
