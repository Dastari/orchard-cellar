import { table, t } from 'spacetimedb/server';
import { guildBedAt, GUILD_REAL_DAY_MICROS, guildRealDayFromMicros, placeAreas, placeContains, TILE_SIZE_FIXED as T, type ContentRegistry, type ContractBoard, type GuildSkillTrack } from '@orchard/sim';
import { accountOf } from './account-characters.js';
import { effectiveGuildNowMicros, guildRowId } from './guilds.js';
import type { WorldReducerContext as Context } from './index.js';

export const ASHGUARD = 'guild:fighters';
type Identity = Context['sender'];
type Position = NonNullable<ReturnType<Context['db']['player_position']['identity']['find']>>;
type Level = (track: GuildSkillTrack) => number;

/** Private UTC counters. Pay is per account and grade, timed service per character and quest. */
export const contract_day = table({ name: 'contract_day' }, {
  id: t.string().primaryKey(), identity: t.identity(), day: t.u32(), completed: t.u32(),
});

const counter = (identity: Identity, board: ContractBoard, grade: string) =>
  JSON.stringify([accountOf(identity).toHexString(), board.npc, grade]);

export function contractFor(registry: ContentRegistry, id: string) {
  const quest = registry.quests.get(`quest:${id}`);
  const slip = quest?.contract;
  if (!quest || !slip) return;
  for (const guild of registry.guilds.values()) {
    const board = guild.board;
    if (!guild.retired && board?.npc === slip.board) {
      const grade = board.grades.find(row => row.id === slip.grade);
      if (!grade) continue;
      // Use the same membership condition as the offer, so the board can explain a closed tally.
      const membership = quest.offerWhen?.find(condition => 'guild' in condition
        && condition.guild.id === guild.id && condition.guild.membership === 'member');
      const rankId = membership && 'guild' in membership ? membership.guild.rankAtLeast ?? guild.ranks[0]?.id : undefined;
      return { guild, board, grade, rankId };
    }
  }
}

const payBand = (board: ContractBoard, completed: number) =>
  board.bands.reduce((band, next) => completed >= next.after ? next : band);
export const payFor = (board: ContractBoard, base: bigint, completed: number): bigint =>
  base / BigInt(payBand(board, completed).divisor);

/** Refresh on opening and paying. Views never read the wall clock. */
export function contractDay(ctx: Context, character: Identity, board: ContractBoard, grade: string) {
  const identity = accountOf(character), id = counter(identity, board, grade);
  const day = guildRealDayFromMicros(effectiveGuildNowMicros(ctx));
  const last = ctx.db.contract_day.id.find(id);
  if (last?.day === day) return last;
  const fresh = { id, identity, day, completed: 0 };
  return last === null ? ctx.db.contract_day.insert(fresh) : ctx.db.contract_day.id.update(fresh);
}

export function openBoard(ctx: Context, registry: ContentRegistry, npc: string): void {
  for (const { retired, board } of registry.guilds.values()) {
    if (!retired && board?.npc === npc) for (const grade of board.grades) contractDay(ctx, ctx.sender, board, grade.id);
  }
}

export function payContract(ctx: Context, identity: Identity, board: ContractBoard, grade: string, base: bigint): bigint {
  const row = contractDay(ctx, identity, board, grade);
  ctx.db.contract_day.id.update({ ...row, completed: row.completed + 1 });
  return payFor(board, base, row.completed);
}

function lockFor(ctx: Context, registry: ContentRegistry, identity: Identity, contract: NonNullable<ReturnType<typeof contractFor>>, level: Level) {
  const { board, grade, guild: { skillTrack } } = contract;
  if (contract.rankId) {
    const member = ctx.db.player_guild.id.find(guildRowId(identity, contract.guild.id));
    const index = contract.guild.ranks.findIndex(rank => rank.id === contract.rankId);
    if (member?.state !== 'member' || member.rank <= index) return contract.guild.ranks[index]?.name ?? contract.guild.displayName;
  }
  if (level(skillTrack) < grade.level) {
    const name = skillTrack === 'explorer' ? 'Journeyman' : skillTrack[0]!.toUpperCase() + skillTrack.slice(1);
    return name + ' ' + grade.level;
  }
  for (const row of ctx.db.player_quest_run.by_identity.filter(identity)) {
    if (row.ending !== undefined) continue;
    const other = registry.quests.get(`quest:${row.questId}`)?.contract;
    if (other?.board === board.npc && other.grade === grade.id) return 'Finish your ' + grade.id + ' contract';
  }
}

export function contractRefusal(ctx: Context, registry: ContentRegistry, identity: Identity, id: string, level: Level) {
  const contract = contractFor(registry, id);
  return contract && lockFor(ctx, registry, identity, contract, level);
}

export function boardRows(ctx: Context, registry: ContentRegistry, npcId: bigint, level: Level, tick: () => bigint) {
  const board = [...registry.guilds.values()].find(g => !g.retired && g.board && registry.npcs.get(g.board.npc)?.runtimeId === String(npcId))?.board;
  if (!board) return [];
  return [...registry.quests.values()].flatMap(quest => {
    if (quest.retired || quest.contract?.board !== board.npc) return [];
    const { order, grade } = quest.contract, id = quest.id.slice(6);
    const reward = quest.endings.find(ending => ending.outcome === 'success')?.reward;
    if (!reward) return [];
    const run = ctx.db.player_quest_run.id.find(JSON.stringify([ctx.sender.toHexString(), id]));
    const active = run !== null && run.ending === undefined;
    const done = run?.ending !== undefined && run.endedTick !== undefined && quest.repeat?.kind === 'afterTicks'
      && tick() < run.endedTick + BigInt(quest.repeat.ticks);
    const day = ctx.db.contract_day.id.find(counter(ctx.sender, board, grade));
    const completed = day?.completed ?? 0, band = payBand(board, completed);
    const amount = payFor(board, BigInt(reward.bronze), completed);
    const next = board.bands.find(b => b.after > completed);
    const note = band.divisor === 1 && next ? `${band.label}, ${next.after - completed} left today` : band.label;
    const resetMicros = day && band.divisor > 1 ? BigInt(day.day + 1) * GUILD_REAL_DAY_MICROS - (ctx.db.guild_clock?.id.find(0)?.offsetMicros ?? 0n) : undefined;
    const lock = active ? undefined : contractRefusal(ctx, registry, ctx.sender, id, level);
    return [{ id, order, title: quest.title, amount, done, note, resetMicros, lock }];
  }).sort((a, b) => a.order - b.order);
}

function at(registry: ContentRegistry, position: Position, place: string): boolean {
  const area = placeAreas(registry)(`place:ashguard_${place}`);
  return area !== undefined && placeContains(area, position);
}

/** A practice blow is resolved against the real shield hold, including its usual lease and Vigour cost. */
export function drillSecond(ctx: Context, registry: ContentRegistry, position: Position, tick: bigint): boolean {
  if (position.spaceId !== 0) return false;
  const shield = ctx.db.player_combat_state?.identity.find(position.identity);
  if (shield?.kind !== 'block' || tick < shield.startedTick + 60n) return false;
  const ring = shield.facingY < 0 && at(registry, position, 'ring');
  const trainer = registry.npcs.get('npc:ashguard_brigida')?.home;
  const figure = trainer && at(registry, position, 'post')
    && (trainer.tileX + 0.5 - position.x / T) * shield.facingX + (trainer.tileY + 0.5 - position.y / T) * shield.facingY > 0;
  if (!ring && !figure) return false;
  const place = ring ? 'place:ashguard_ring' : 'place:ashguard_post';
  for (const run of ctx.db.player_quest_run.by_identity.filter(position.identity)) {
    if (run.ending !== undefined || run.readyTick !== undefined) continue;
    const stage = registry.quests.get(`quest:${run.questId}`)?.stages.find(step => step.id === run.stage);
    if (stage?.goals.some(goal => goal.kind === 'statistic' && goal.statisticKind === 'quest_actions'
      && goal.subjectKind === 'ashguard_block' && goal.place === place)) return true;
  }
  return false;
}

export function drillStrike(registry: ContentRegistry, position: Position, sword: boolean): string | undefined {
  if (position.spaceId !== 0) return;
  if (at(registry, position, 'post')) return 'ashguard_strike';
  if (sword && at(registry, position, 'ring')) return 'ashguard_reply';
}

/** The bed is part of the room. Keep the player's feet on the clear floor for getting up again. */
export function ownBed(ctx: Context, registry: ContentRegistry, position: Position) {
  const bed = guildBedAt(registry, position);
  return bed && ctx.db.player_guild.id.find(guildRowId(position.identity, bed.guildId))?.state === 'member' ? bed : undefined;
}
