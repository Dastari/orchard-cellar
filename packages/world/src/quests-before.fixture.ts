import { SenderError } from 'spacetimedb/server';
import { questAcceptBaselines, questIsComplete, questLocationContains, runtimeQuestDefinition, type QuestDefinition, type QuestProgressSource } from '@orchard/sim';
import type { QuestWorld } from './quest-runs.fixture.js';

/**
 * How the world handled quests before it kept stages (release 0.101.0), line by line, on the small test world. It is only
 * here to compare: every answer of the new code must be the same for the quests of that time.
 */
type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

export class QuestsBefore {
  constructor(private readonly w: QuestWorld) { w.onCount = () => this.refresh(); }
  private readonly table = (name: string) => this.w.db[name]!;
  private readonly questId = (quest: string) => JSON.stringify(['me', quest]);
  private readonly goalId = (quest: string, goal: string) => JSON.stringify(['me', quest, goal]);
  private readonly rows = (name: string): Row[] => this.table(name).by_identity.filter(this.w.me);
  private readonly definition = (quest: string) => runtimeQuestDefinition(this.w.registry, quest);
  private source(): QuestProgressSource {
    const { statistics, bag, worn, furniture } = this.w;
    return { statistic: (kind, subject) => statistics.get(`${kind}:${subject}`) ?? 0n, itemCount: (item) => bag.get(item) ?? 0, equipmentCount: (category) => worn[category], furnishingCount: (category) => furniture.get(category) ?? 0 };
  }
  private readonly baselines = (quest: string): Record<string, bigint> => Object.fromEntries(this.rows('player_quest_baseline').filter((row) => row['questId'] === quest).map((row) => [row['objectiveId'], row['value']]));
  private raise(quest: string, from: string, to: string): void { this.w.events.push(`${quest}: ${from} > ${to}`); }

  refresh(): void {
    const source = this.source();
    for (const row of this.rows('player_quest')) {
      if (row['state'] !== 'active' && row['state'] !== 'complete') continue;
      const definition = this.definition(row['questId']);
      if (definition === null) continue;
      const complete = questIsComplete(definition, this.baselines(row['questId']), source);
      if (complete && row['state'] === 'active') {
        this.table('player_quest').id.update({ ...row, state: 'complete', completedTick: this.w.tick });
        this.raise(row['questId'], 'active', 'complete');
      } else if (!complete && row['state'] === 'complete') {
        this.table('player_quest').id.update({ ...row, state: 'active', completedTick: undefined });
        this.raise(row['questId'], 'complete', 'active');
      }
    }
  }
  accept(quest: string): void {
    const definition = this.definition(quest)!, id = this.questId(quest);
    if (this.table('player_quest').id.find(id) !== null) throw new SenderError('quest_not_available');
    if (definition.prerequisiteQuestIds?.some((before) => this.table('player_quest').id.find(this.questId(before))?.['state'] !== 'turned_in') === true) throw new SenderError('quest_prerequisite_incomplete');
    const baselines = questAcceptBaselines(definition, this.source());
    this.table('player_quest').insert({ id, identity: this.w.me, questId: quest, state: 'active', acceptedTick: this.w.tick, completedTick: undefined, turnedInTick: undefined, pinned: true });
    for (const { id: goal } of definition.objectives) this.table('player_quest_baseline').insert({ id: this.goalId(quest, goal), identity: this.w.me, questId: quest, objectiveId: goal, value: baselines[goal] ?? 0n });
    for (const item of definition.acceptItems ?? []) {
      if (!this.w.put(item.itemKind, item.count)) throw new SenderError('quest_accept_inventory_full');
      this.w.count('items_obtained', item.itemKind, BigInt(item.count));
    }
    for (const { objectiveId, ...item } of definition.world?.surfaceItemsOnAccept ?? []) this.table('quest_world_item').insert({ id: this.goalId(quest, objectiveId), identity: this.w.me, questId: quest, objectiveId, ...item });
    this.raise(quest, 'available', 'active');
    this.w.count('quests_accepted', quest);
  }
  credit(quest: string, npcId: bigint): void {
    const definition = this.definition(quest)!, row = this.table('player_quest').id.find(this.questId(quest));
    if (row?.['state'] !== 'active' || row['acceptedTick'] !== this.w.tick) return;
    const credited = questAcceptBaselines(definition, this.source(), npcId);
    for (const objective of definition.objectives) {
      if (objective.kind !== 'talk') continue;
      const baseline = this.table('player_quest_baseline').id.find(this.goalId(quest, objective.id)), value = credited[objective.id];
      if (baseline !== null && value !== undefined && value < (baseline['value'] as bigint)) this.table('player_quest_baseline').id.update({ ...baseline, value });
    }
    this.places();
    this.refresh();
  }
  private grant({ rewards }: QuestDefinition): void {
    for (const item of rewards.items) if (!this.w.put(item.itemKind, item.count)) throw new SenderError('quest_reward_inventory_full');
    const wallet = this.table('player_wallet').identity.find(this.w.me)!;
    this.table('player_wallet').identity.update({ ...wallet, balanceBronze: (wallet['balanceBronze'] as bigint) + rewards.bronze });
    for (const { track, amount } of rewards.experience) this.w.experience.set(track, (this.w.experience.get(track) ?? 0n) + amount);
    if (rewards.homesteadSizeTier !== undefined) this.w.grow(rewards.homesteadSizeTier);
  }
  turnIn(quest: string): void {
    const definition = this.definition(quest)!;
    this.refresh();
    const row = this.table('player_quest').id.find(this.questId(quest));
    if (row === null || row['state'] !== 'complete' || !questIsComplete(definition, this.baselines(quest), this.source())) throw new SenderError('quest_objectives_incomplete');
    for (const objective of definition.objectives) if (objective.kind === 'collect' && objective.consumeOnTurnIn === true) for (const item of objective.items) this.w.take(item.itemKind, item.count);
    this.grant(definition);
    this.table('player_quest').id.update({ ...row, state: 'turned_in', turnedInTick: this.w.tick });
    this.raise(quest, 'complete', 'turned_in');
    this.w.count('quests_completed', quest);
  }
  abandon(quest: string): void {
    const row = this.table('player_quest').id.find(this.questId(quest));
    if (row === null || (row['state'] !== 'active' && row['state'] !== 'complete')) throw new SenderError('quest_not_active');
    for (const item of this.definition(quest)!.abandonRemovesItems ?? []) {
      const quantity = Math.min(item.count, this.w.bag.get(item.itemKind) ?? 0);
      if (quantity > 0) this.w.take(item.itemKind, quantity);
    }
    for (const name of ['player_quest_baseline', 'quest_world_item', 'player_quest_reach_presence']) for (const part of this.rows(name)) if (part['questId'] === quest) this.table(name).id.delete(part['id']);
    this.table('player_quest').id.delete(row['id']);
    this.w.count('quests_abandoned', quest);
  }
  places(): void {
    const position = this.table('player_position').identity.find(this.w.me) as { spaceId: number; x: number; y: number } | null;
    if (position === null) return;
    for (const row of this.rows('player_quest')) {
      if (row['state'] !== 'active') continue;
      for (const objective of this.definition(row['questId'])?.objectives ?? []) {
        if (objective.kind !== 'location') continue;
        const id = this.goalId(row['questId'], objective.id), present = this.table('player_quest_reach_presence').id.find(id), inside = questLocationContains(objective, position);
        if (inside && present === null) {
          this.table('player_quest_reach_presence').insert({ id, identity: this.w.me, questId: row['questId'], objectiveId: objective.id });
          this.w.count('quest_locations_reached', `${row['questId']}:${objective.id}`);
        } else if (!inside && present !== null) this.table('player_quest_reach_presence').id.delete(id);
      }
    }
  }
  water(cropKind: string): void {
    for (const quest of this.rows('player_quest')) {
      if (quest['state'] !== 'active') continue;
      for (const { id, event, subjectKind, ...thought } of this.definition(quest['questId'])?.world?.narrativeTriggers ?? []) {
        const flag = JSON.stringify(['me', id]);
        if (event !== 'water_crop' || subjectKind !== cropKind || this.table('player_quest_flag').id.find(flag) !== null) continue;
        this.table('player_quest_flag').insert({ id: flag, identity: this.w.me, flag: id });
        this.w.services.think(this.w.ctx, this.w.identity, thought, this.w.tick);
      }
    }
  }
  ownResource(resourceId: bigint) {
    for (const row of this.rows('player_quest')) {
      if (row['state'] !== 'active') continue;
      const definition = this.definition(row['questId']), resource = definition?.world?.personalResource;
      if (definition === null || resource === undefined || resource.resourceId !== resourceId) continue;
      const objective = definition.objectives.find(({ id }) => id === resource.objectiveId);
      if (objective?.kind !== 'statistic') return null;
      const baseline = this.baselines(definition.id)[objective.id] ?? 0n, lifetime = this.source().statistic(objective.statisticKind, objective.subjectKind), caught = lifetime > baseline ? lifetime - baseline : 0n;
      return { ...resource, statisticKind: objective.statisticKind, subjectKind: objective.subjectKind, maximum: objective.count, remaining: Number(objective.count > caught ? objective.count - caught : 0n) };
    }
    return null;
  }
}
