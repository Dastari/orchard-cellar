import { table, t } from 'spacetimedb/server';
import { ashguardBedAt, ashguardContracts, type ContractGrade, guildRealDayFromMicros, placeAreas, placeContains, TILE_SIZE_FIXED as T, type ContentRegistry } from '@orchard/sim';
import { accountOf } from './account-characters.js';
import { effectiveGuildNowMicros, guildRowId } from './guilds.js';
import type { WorldReducerContext as Context } from './index.js';

export const ASHGUARD = 'guild:fighters';
type Identity = Context['sender'];
type Position = NonNullable<ReturnType<Context['db']['player_position']['identity']['find']>>;

/** The board uses ordinary repeatable quests. Only the day's pay bands outlive a quest run. */
export const contract_day = table({ name: 'contract_day' }, {
  identity: t.identity().primaryKey(), day: t.u32(), white: t.u32(), yellow: t.u32(),
});

export const gradeOf = (quest: string): ContractGrade | undefined => ashguardContracts.get(quest);
export const payFor = (base: bigint, completed: number): bigint =>
  base / (completed < 2 ? 1n : completed < 4 ? 2n : completed < 6 ? 4n : 10n);

/** Bring the date up to date on opening the board and on payment. Views never read the wall clock. */
export function contractDay(ctx: Context, character: Identity) {
  const identity = accountOf(character);
  const day = guildRealDayFromMicros(effectiveGuildNowMicros(ctx));
  const last = ctx.db.contract_day.identity.find(identity);
  if (last?.day === day) return last;
  const fresh = { identity, day, white: 0, yellow: 0 };
  return last === null ? ctx.db.contract_day.insert(fresh) : ctx.db.contract_day.identity.update(fresh);
}

export function payContract(ctx: Context, identity: Identity, grade: ContractGrade, base: bigint): bigint {
  const row = contractDay(ctx, identity);
  ctx.db.contract_day.identity.update({ ...row, [grade]: row[grade] + 1 });
  return payFor(base, row[grade]);
}

export function boardRows(ctx: Context, registry: ContentRegistry, level: number, tick: bigint) {
  const day = ctx.db.contract_day.identity.find(accountOf(ctx.sender));
  const taken = new Set<string>();
  const rows = [...ashguardContracts].flatMap(([id, grade]) => {
    const quest = registry.quests.get(`quest:${id}`);
    const reward = quest?.endings.find(ending => ending.outcome === 'success')?.reward;
    if (!quest || !reward) return [];
    const run = ctx.db.player_quest_run.id.find(JSON.stringify([ctx.sender.toHexString(), id]));
    const active = run !== null && run.ending === undefined;
    if (active) taken.add(grade);
    const done = run?.ending === 'end' && run.endedTick !== undefined && quest.repeat?.kind === 'afterTicks'
      && tick < run.endedTick + BigInt(quest.repeat.ticks);
    const completed = day?.[grade] ?? 0;
    const amount = payFor(BigInt(reward.bronze), completed);
    const reduced = completed < 4 ? 'Half pay' : completed < 6 ? 'Quarter pay' : 'Tenth pay';
    const band = completed < 2 ? `Full pay, ${2 - completed} left today` : `${reduced} · Full at 00:00 UTC`;
    const receipt = completed < 2 ? 'Done today · Reset at 00:00 UTC' : 'Done · Full pay at 00:00 UTC';
    return [{ id, grade, title: quest.title, amount, active, done, band, receipt }];
  });
  return rows.map(row => {
    const lock = row.active ? undefined : row.grade === 'yellow' && level < 12 ? 'Combat 12'
      : taken.has(row.grade) ? 'Finish your ' + row.grade + ' contract' : undefined;
    return { ...row, lock };
  });
}

export function ashguardRefusal(ctx: Context, identity: Identity, id: string, level: () => number): boolean {
  const grade = gradeOf(id);
  if (grade !== undefined) {
    if (grade === 'yellow' && level() < 12) return true;
    for (const row of ctx.db.player_quest_run.by_identity.filter(identity)) {
      if (gradeOf(row.questId) === grade && row.ending === undefined) return true;
    }
  }
  if (id === 'ashguard_return' || id === 'ashguard_bouts') {
    const rank = ctx.db.player_guild.id.find(guildRowId(identity, ASHGUARD))?.rank ?? 0;
    return (rank > 1) !== (id === 'ashguard_bouts');
  }
  return false;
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
  const id = ring ? 'ashguard_bouts' : 'ashguard_trial';
  const run = ctx.db.player_quest_run.id.find(JSON.stringify([position.identity.toHexString(), id]));
  return run !== null && run.ending === undefined && (ring ? run.stage.startsWith('guard') : run.readyTick === undefined);
}

export function drillStrike(registry: ContentRegistry, position: Position, sword: boolean): string | undefined {
  if (position.spaceId !== 0) return;
  if (at(registry, position, 'post')) return 'ashguard_strike';
  if (sword && at(registry, position, 'ring')) return 'ashguard_reply';
}

/** The bed is part of the room. Keep the player's feet on the clear floor for getting up again. */
export function ownBed(ctx: Context, registry: ContentRegistry, position: Position) {
  const bed = ashguardBedAt(registry, position);
  return bed && ctx.db.player_guild.id.find(guildRowId(position.identity, ASHGUARD))?.state === 'member' ? bed : undefined;
}
