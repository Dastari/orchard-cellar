import { SenderError } from 'spacetimedb/server';
import { skillLevelForExperience, runtimeProgression, type ContentRegistry, type LifecycleEvent } from '@orchard/sim';
import type { WorldReducerContext as Context } from './index.js';
import {
  advancePlayerGuildRank, changePlayerGuildStanding, finishPlayerGuild, joinPlayerGuild, leavePlayerGuild, playerGuildFacts,
} from './guilds.js';
import { questRowId, type QuestServices } from './quest-runs.js';

/** A small world for one player and their quests: the tables quests write to, and a bag that can be full. */
type Row = Record<string, unknown>;
const plain = (value: unknown): string => JSON.stringify(value, (_key, part: unknown) => typeof part === 'bigint' ? `${part}n` : part);

class Table {
  readonly rows = new Map<string, Row>();
  constructor(private readonly key: string) {}
  private readonly at = (key: unknown): string => typeof key === 'object' && key !== null ? (key as { toHexString(): string }).toHexString() : String(key);
  private readonly unique = {
    find: (key: unknown) => { const row = this.rows.get(this.at(key)); return row === undefined ? null : { ...row }; },
    update: (row: Row) => { if (!this.rows.has(this.at(row[this.key]))) throw new Error('no such row'); this.rows.set(this.at(row[this.key]), { ...row }); return row; },
    delete: (key: unknown) => this.rows.delete(this.at(key)),
  };
  readonly id = this.unique;
  readonly identity = this.unique;
  readonly town = this.unique;
  readonly by_identity = { filter: (identity: unknown) => [...this.rows.values()].filter((row) => this.at(row['identity']) === this.at(identity)).map((row) => ({ ...row })) };
  readonly by_state = { filter: (state: unknown) => [...this.rows.values()].filter((row) => row['state'] === state).map((row) => ({ ...row })) };
  insert(row: Row): Row { if (this.rows.has(this.at(row[this.key]))) throw new Error('row exists already'); this.rows.set(this.at(row[this.key]), { ...row }); return row; }
  list(): string[] { return [...this.rows.values()].map(plain).sort(); }
}

const BY_ID = ['inn_supply', 'player_quest', 'player_quest_run', 'player_quest_baseline', 'quest_world_item', 'player_quest_reach_presence', 'player_quest_flag', 'player_scene', 'player_guild', 'guild_clock', 'player_standing', 'quest_store'] as const;

export class QuestWorld {
  readonly me = { __identity__: 0xc200n << 240n, toHexString: () => 'me', isEqual: (other: unknown) => other === this.me };
  readonly db = Object.fromEntries([...BY_ID.map((name) => [name, new Table('id')]), ...['contract_day', 'local_standing', 'player_wallet', 'player_position', 'player_thought', 'account_character', 'scene_trial'].map((name) => [name, new Table('identity')])]) as Record<string, Table>;
  nowMicros = 1_000_000_000_000n;
  readonly ctx: Context;
  readonly identity = this.me as unknown as Context['sender'];
  readonly statistics = new Map<string, bigint>();
  readonly bag = new Map<string, number>();
  readonly kept: string[] = [];
  readonly experience = new Map<string, bigint>();
  readonly learned: string[] = [];
  readonly worn = { weapon: 0, body: 0 };
  readonly furniture = new Map<string, number>();
  events: string[] = [];
  homestead = 0;
  room = Infinity;
  tick = 100n;
  /** What the world does when a quest has moved on. */
  onStage: (tick: bigint) => void = () => undefined;
  /** What the world looks at after every count. */
  onCount: (kind: string, subject: string, amount: bigint) => void = () => undefined;

  /** The words of sealed quests. */
  readonly letters = new Map<string, readonly string[]>();
  constructor(readonly registry: ContentRegistry) {
    this.ctx = { sender: this.me, db: this.db, timestamp: { microsSinceUnixEpoch: this.nowMicros } } as unknown as Context;
    Object.defineProperty(this.ctx, 'timestamp', { get: () => ({ microsSinceUnixEpoch: this.nowMicros }) });
    this.db['player_wallet']!.insert({ identity: this.me, balanceBronze: 0n });
    this.db['player_position']!.insert({ identity: this.me, spaceId: 0, x: 0, y: 0 });
  }
  count(kind: string, subject = '', amount = 1n): void {
    const key = `${kind}:${subject}`;
    this.statistics.set(key, (this.statistics.get(key) ?? 0n) + amount);
    this.onCount(kind, subject, amount);
  }
  put(itemKind: string, count: number): boolean {
    if ([...this.bag.values()].reduce((sum, value) => sum + value, 0) + count > this.room) return false;
    this.bag.set(itemKind, (this.bag.get(itemKind) ?? 0) + count);
    return true;
  }
  take(itemKind: string, count: number): void {
    const has = this.bag.get(itemKind) ?? 0;
    if (has < count) throw new SenderError('quest_delivery_items_missing');
    this.bag.set(itemKind, has - count);
  }
  stand(spaceId: number, x: number, y: number): void { this.db['player_position']!.identity.update({ identity: this.me, spaceId, x, y }); }
  quest(id: string): Row | null { return this.db['player_quest']!.id.find(JSON.stringify(['me', id])); }
  run(id: string): Row | null { return this.db['player_quest_run']!.id.find(JSON.stringify(['me', id])); }
  get bronze(): bigint { return this.db['player_wallet']!.identity.find(this.me)!['balanceBronze'] as bigint; }
  grow(tier: number): boolean { this.homestead = Math.max(this.homestead, tier); return true; }
  /** Runs an action the way the database does: refused means nothing happened. */
  attempt(action: () => void): string | null {
    const tables = Object.fromEntries(Object.entries(this.db).map(([name, table]) => [name, new Map(table.rows)]));
    const maps = [this.statistics, this.bag, this.experience] as Map<string, unknown>[], copies = maps.map((map) => new Map(map)), { homestead } = this, lists = [this.kept.length, this.learned.length, this.events.length];
    try { action(); return null; } catch (error) {
      if (!(error instanceof SenderError)) throw error;
      for (const [name, rows] of Object.entries(tables)) { this.db[name]!.rows.clear(); for (const [key, row] of rows) this.db[name]!.rows.set(key, row); }
      maps.forEach((map, index) => { map.clear(); for (const [key, value] of copies[index]!) map.set(key, value); });
      this.homestead = homestead; this.kept.length = lists[0]!; this.learned.length = lists[1]!; this.events.length = lists[2]!;
      return error.message;
    }
  }
  readonly services: QuestServices = {
    registry: () => this.registry, words: () => (seal) => this.letters.get(seal), calendarTick: () => this.tick,
    statisticValue: (_ctx, _identity, kind, subject) => this.statistics.get(`${kind}:${subject}`) ?? 0n,
    counts: () => ({ itemCount: (item) => this.bag.get(item) ?? 0, equipmentCount: (category) => this.worn[category], furnishingCount: (category) => this.furniture.get(category) ?? 0 }),
    skillRank: () => 0, knowsSpell: (_ctx, _identity, spell) => this.learned.includes(spell), knowsRecipe: (_ctx, _identity, recipe) => this.learned.includes(recipe),
    record: (_ctx, _identity, kind, amount, _tick, subject) => this.count(kind, subject, amount),
    raise: (_ctx, event: LifecycleEvent) => { if (event.type === 'questState') this.events.push(`${event.questId}: ${event.from} > ${event.to}`); },
    give: (_ctx, _identity, item, count) => this.put(item, count),
    giveOrKeep: (_ctx, _identity, item, count) => { if (!this.put(item, count)) this.kept.push(`${count} ${item}`); },
    take: (_ctx, _identity, item, count) => this.take(item, count),
    experience: (_ctx, _identity, track, amount) => { this.experience.set(track, (this.experience.get(track) ?? 0n) + amount); },
    growHomestead: (_ctx, _identity, tier) => this.grow(tier),
    learnSpell: (_ctx, _identity, spell) => { this.learned.push(spell); }, learnRecipe: (_ctx, _identity, recipe) => { this.learned.push(recipe); }, learnMixture: (_ctx, _identity, mixture) => { this.learned.push(mixture); },
    staged: (_ctx, _identity, tick) => this.onStage(tick),
    think: (_ctx, _identity, { body, tone, durationTicks }, tick) => {
      const row = { identity: this.me, body, tone, issuedTick: tick, expiresTick: tick + BigInt(durationTicks) }, table = this.db['player_thought']!;
      if (table.identity.find(this.me) === null) table.insert(row); else table.identity.update(row);
    },
    guildFacts: (ctx, identity) => playerGuildFacts(ctx, this.registry, identity),
    trackLevel: (_ctx, _identity, track) => skillLevelForExperience(this.experience.get(track) ?? 0n, runtimeProgression(this.registry)),
    joinGuild: (ctx, identity, guildId, _tick, throwOnRefusal) => { joinPlayerGuild(ctx, this.registry, identity, guildId, throwOnRefusal); },
    leaveGuild: (ctx, identity, guildId, _tick, throwOnRefusal) => { leavePlayerGuild(ctx, identity, guildId, throwOnRefusal); },
    setGuildRank: (ctx, identity, guildId, rank, _tick, throwOnRefusal) => {
      const guild = this.registry.guilds.get(guildId);
      const trackExp = guild === undefined ? 0n : this.experience.get(guild.skillTrack) ?? 0n;
      const skillLevel = skillLevelForExperience(trackExp, runtimeProgression(this.registry));
      advancePlayerGuildRank(ctx, this.registry, identity, guildId, rank, {
        skillLevel,
        trialQuestDone: (questId) => ctx.db.player_quest.id.find(questRowId(identity, questId.replace(/^quest:/u, '')))?.state === 'turned_in',
      }, throwOnRefusal);
    },
    finishGuild: (ctx, identity, guildId, _tick, throwOnRefusal) => { finishPlayerGuild(ctx, this.registry, identity, guildId, throwOnRefusal); },
    changeStanding: (ctx, identity, holder, amount, duty, throwOnRefusal) => { changePlayerGuildStanding(ctx, this.registry, identity, holder, amount, { duty, throwOnRefusal }); },
  };
  /** Everything a player could notice. */
  seen(): Record<string, unknown> {
    const won = new Set([...this.db['player_quest']!.rows.values()].filter(({ state }) => state === 'turned_in').map(({ questId }) => questId));
    const open = (name: string) => [...this.db[name]!.rows.values()].filter(({ questId }) => !won.has(questId)).map(plain).sort();
    const filled = (map: ReadonlyMap<string, unknown>) => [...map].filter(([, value]) => value !== 0).map(plain).sort();
    return {
      quests: this.db['player_quest']!.list(), counts: this.db['player_quest_baseline']!.list(), laid: open('quest_world_item'), places: open('player_quest_reach_presence'),
      flags: this.db['player_quest_flag']!.list(), thought: this.db['player_thought']!.list(), bronze: this.bronze, bag: filled(this.bag), experience: filled(this.experience),
      homestead: this.homestead, statistics: filled(this.statistics), events: [...this.events].sort(),
    };
  }
}
